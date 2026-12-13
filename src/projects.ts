import { realpathSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';

export const targets = ['windows', 'macos', 'linux', 'android', 'ios', 'web'] as const;
export type Target = typeof targets[number];
export type BuildSystem = 'cmake' | 'mcpp';

export interface Project {
  folder: vscode.WorkspaceFolder;
  root: vscode.Uri;
  buildSystem: BuildSystem;
  platforms: Target[];
  preview?: vscode.Uri;
  runnable: boolean;
}

const hostTargets: Partial<Record<NodeJS.Platform, Target>> = {
  win32: 'windows',
  darwin: 'macos',
  linux: 'linux',
};
export const hostTarget = hostTargets[process.platform];

export function canBuild(target: Target): boolean {
  return target === hostTarget ||
    (hostTarget !== undefined && (target === 'android' || target === 'web')) ||
    (hostTarget === 'macos' && target === 'ios');
}

export function isTarget(value: unknown): value is Target {
  return typeof value === 'string' && (targets as readonly string[]).includes(value);
}

export function pathInProject(root: vscode.Uri, file: string): vscode.Uri {
  if (!path.isAbsolute(file)) {
    return vscode.Uri.joinPath(root, file.replaceAll(path.sep, '/'));
  }
  // The compiler may report a different spelling of the workspace path through a symlink.
  // Compare the real paths, then use the workspace URI so Problems opens the same file as the editor.
  try {
    const relative = path.relative(realpathSync.native(root.fsPath), realpathSync.native(file));
    if (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) {
      return vscode.Uri.joinPath(root, relative.replaceAll(path.sep, '/'));
    }
  } catch {
    // A generated or deleted file can still carry a useful diagnostic path.
  }
  // Preserve the workspace's scheme and authority for absolute paths on a remote host.
  return root.with({ path: vscode.Uri.file(file).path });
}

export async function isDirectory(uri: vscode.Uri): Promise<boolean> {
  try {
    return Boolean((await vscode.workspace.fs.stat(uri)).type & vscode.FileType.Directory);
  } catch {
    return false;
  }
}

async function readText(root: vscode.Uri, name: string): Promise<string> {
  try {
    return Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(root, name))).toString('utf8');
  } catch {
    return '';
  }
}

async function readPlatforms(root: vscode.Uri): Promise<Target[]> {
  try {
    const entries = await vscode.workspace.fs.readDirectory(vscode.Uri.joinPath(root, 'platform'));
    return entries.filter(([, type]) => type & (vscode.FileType.Directory | vscode.FileType.SymbolicLink))
      .map(([name]) => name).filter(isTarget).sort();
  } catch {
    return [];
  }
}

export async function inspectProjects(folder: vscode.WorkspaceFolder, root = folder.uri): Promise<Project[]> {
  const [cmake, cmakeProject, manifest, rules] = await Promise.all([
    readText(root, 'CMakeLists.txt'),
    readText(root, 'HuxerUIProject.cmake'),
    readText(root, 'mcpp.toml'),
    readText(root, 'build.mcpp'),
  ]);
  const projects: Project[] = [];
  if (cmake && (cmakeProject || /\b(?:huxerui_add_(?:app|library)|find_package\s*\(\s*HuxerUI|HuxerUI::)/i.test(cmake))) {
    const previewRoot = vscode.Uri.joinPath(root, 'examples', 'preview');
    const preview = await readText(previewRoot, 'CMakeLists.txt') ? previewRoot : undefined;
    const platforms = await readPlatforms(preview ?? root);
    projects.push({ folder, root, buildSystem: 'cmake', platforms, preview, runnable: platforms.length > 0 });
  }
  if (manifest && (/\bhuxerui\.huxerui\b/.test(manifest) ||
      /\bhuxerui\s*=\s*\{\s*path\s*=/.test(manifest) ||
      /\bimport\s+huxerui\.rules\s*;/.test(rules))) {
    const runnable = /^\s*(?:kind|type)\s*=\s*["'](?:app|bin|exe)["']/m.test(manifest);
    projects.push({ folder, root, buildSystem: 'mcpp', platforms: runnable ? await readPlatforms(root) : [], runnable });
  }
  return projects;
}

export async function chooseProject(projects: Project[]): Promise<Project | undefined> {
  if (projects.length <= 1) {
    return projects[0];
  }
  return (await vscode.window.showQuickPick(projects.map(project => ({
    label: path.basename(project.root.fsPath),
    description: project.buildSystem,
    detail: project.root.fsPath,
    project,
  })), { placeHolder: 'Choose a HuxerUI project' }))?.project;
}

export function projectId(project: Project): string {
  return project.buildSystem + ':' + project.root.toString();
}

export const excludeGenerated = '**/{.git,.huxerui,build,build-*,cmake-build-*,dist,node_modules,_deps,out}/**';

export class ProjectStore implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onChange = this.changed.event;
  private readonly refreshed = new vscode.EventEmitter<void>();
  readonly onRefresh = this.refreshed.event;
  private readonly options = new vscode.EventEmitter<void>();
  readonly onOptions = this.options.event;
  optionsChanged(): void { this.options.fire(); }
  private readonly subscriptions: vscode.Disposable[];
  private timer?: NodeJS.Timeout;
  private scan?: vscode.CancellationTokenSource;
  private pinned?: string;
  private current?: string;
  private projects: Project[] = [];
  private initial: Promise<void>;

  constructor(private readonly state: vscode.Memento) {
    this.pinned = state.get<string>('huxerui.pinned');
    const watcher = vscode.workspace.createFileSystemWatcher(
      '**/{HuxerUIProject.cmake,CMakeLists.txt,mcpp.toml,build.mcpp,platform/*}');
    const refresh = (uri?: vscode.Uri) => {
      if (uri && /\/(?:\.huxerui|build|dist|node_modules|_deps|out)\//.test(uri.path)) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => { this.initial = this.refresh(); }, 250);
    };
    this.subscriptions = [
      watcher, watcher.onDidCreate(refresh), watcher.onDidDelete(refresh), watcher.onDidChange(refresh),
      vscode.workspace.onDidChangeWorkspaceFolders(() => refresh()),
      vscode.workspace.onDidGrantWorkspaceTrust(() => refresh()),
      vscode.window.onDidChangeActiveTextEditor(() => this.follow()),
    ];
    this.initial = this.refresh();
  }

  private async refresh(): Promise<void> {
    this.scan?.cancel();
    this.scan?.dispose();
    const scan = this.scan = new vscode.CancellationTokenSource();
    try {
      const folders = vscode.workspace.workspaceFolders ?? [];
      const roots = new Map(folders.map(folder => [folder.uri.toString(), folder.uri]));
      const markers = await vscode.workspace.findFiles('**/{HuxerUIProject.cmake,CMakeLists.txt,mcpp.toml,build.mcpp}',
        excludeGenerated, undefined, scan.token);
      for (const file of markers) {
        const root = vscode.Uri.joinPath(file, '..');
        roots.set(root.toString(), root);
      }
      const projects: Project[] = [];
      const candidates = [...roots.values()];
      for (let i = 0; i < candidates.length && !scan.token.isCancellationRequested; i += 16) {
        const batch = await Promise.all(candidates.slice(i, i + 16).map(root => {
          const folder = vscode.workspace.getWorkspaceFolder(root);
          return folder ? inspectProjects(folder, root) : [];
        }));
        projects.push(...batch.flat());
      }
      if (scan.token.isCancellationRequested) return;
      const previews = new Set(projects.map(p => p.preview?.toString()));
      this.projects = projects.filter(p => !previews.has(p.root.toString()))
        .sort((a, b) => a.root.path.localeCompare(b.root.path));
      if (!this.projects.some(p => projectId(p) === this.pinned)) this.pinned = undefined;
      this.follow(true);
      this.refreshed.fire();
    } catch (error) {
      if (!scan.token.isCancellationRequested) console.warn('Unable to discover HuxerUI projects', error);
    }
  }

  private follow(force = false): void {
    const uri = vscode.window.activeTextEditor?.document.uri;
    const owner = uri && this.owners(uri)[0];
    const previous = this.current;
    const project = this.projects.find(p => projectId(p) === this.pinned) ?? owner ??
      this.projects.find(p => projectId(p) === previous) ?? this.projects[0];
    this.current = project && projectId(project);
    void vscode.commands.executeCommand('setContext', 'huxerui.canPreview', !!hostTarget && !!uri && project?.buildSystem === 'cmake' &&
      this.owners(uri).includes(project));
    if (force || previous !== this.current) this.changed.fire();
  }

  owners(uri: vscode.Uri): Project[] {
    const matches = this.projects.filter(({ root }) => {
      if (uri.scheme !== root.scheme) return false;
      if (uri.scheme !== 'file') return uri.authority === root.authority && uri.path.startsWith(root.path + '/');
      // Microsoft C/C++ can request configurations with the entire Windows path uppercased.
      const relative = path.relative(root.fsPath, uri.fsPath);
      return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
    });
    const depth = Math.max(...matches.map(p => p.root.path.length));
    return matches.filter(p => p.root.path.length === depth);
  }

  get fixed(): boolean { return !!this.pinned; }
  get active(): Project | undefined { return this.projects.find(p => projectId(p) === this.current); }

  async pin(project?: Project): Promise<void> {
    this.pinned = project && projectId(project);
    this.follow(true);
    await this.state.update('huxerui.pinned', this.pinned);
  }

  async all(): Promise<Project[]> {
    await this.initial;
    return this.projects;
  }

  async select(): Promise<Project | undefined> {
    await this.initial;
    if (this.active) return this.active;
    return browseProject();
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.scan?.cancel();
    this.scan?.dispose();
    this.changed.dispose();
    this.refreshed.dispose();
    this.options.dispose();
    this.subscriptions.forEach(s => s.dispose());
  }
}

async function browseProject(): Promise<Project | undefined> {
  const [selected] = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    openLabel: 'Select HuxerUI Project',
  }) ?? [];
  if (!selected) {
    return undefined;
  }
  const owner = vscode.workspace.getWorkspaceFolder(selected);
  if (!owner) {
    const open = await vscode.window.showInformationMessage(
      'Open the project as a workspace folder to run HuxerUI tasks.', 'Open Folder');
    if (open) {
      await vscode.commands.executeCommand('vscode.openFolder', selected);
    }
    return undefined;
  }
  const projects = await inspectProjects(owner, selected);
  if (!projects.length) {
    throw new Error('The selected directory does not contain a recognized HuxerUI project.');
  }
  return chooseProject(projects);
}
