import { randomBytes } from 'node:crypto';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { selectableAbis } from './abi';
import { defaultAppPlatforms, ExistingProjectDirectory, generateProject, ProjectInput, projectDestination } from './create';
import { debugTargets } from './debug';
import { deviceHelp, isMobile, readyDevices, UnavailableDevice } from './devices';
import { canBuild, hostTarget, isTarget, Project, projectId, ProjectStore, targets } from './projects';
import { preferences, readPreferences } from './preferences';
import { Sdk, SdkChoice, SdkSelection, staleSourceCli } from './sdk';
import {
  discoverIosSigning,
  extractProjectIdPrefix,
  readBaseBundleId,
  readLocalBundleId,
  suggestUniqueBundleId,
  writeLocalBundleId,
} from './signing';
import { actions, canRun, HuxerTasks } from './tasks';

const viewId = 'huxerui.projects';
type Message = Record<string, unknown>;

class Sidebar implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private projects: Project[] = [];
  private parent?: vscode.Uri;
  private creationSdk?: Sdk;
  private existing?: vscode.Uri;
  private readonly sdkChoices = new Map<string, SdkChoice[]>();
  private readonly status = new Map<string, { message: string; error?: boolean }>();
  private readonly generations = new Map<string, number>();
  private pendingForm = false;
  private readonly starting = new Set<string>();

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly sdks: SdkSelection,
    private readonly tasks: HuxerTasks,
    private readonly store: ProjectStore,
    private readonly run: (project: Project, action: string) => Promise<void>,
    private readonly stops: (root: string) => string[],
  ) {
    context.subscriptions.push(tasks.onStatus(({ root, message, error }) => {
      this.status.set(root.toString(), { message, error });
      this.updateSessions();
    }), store.onChange(() => void this.sendState()), sdks.onDidChangeSelection(() => {
      this.creationSdk = undefined;
      void this.post({ type: 'reloadSdk' });
    }));
  }

  async createForm(): Promise<void> {
    this.pendingForm = true;
    await vscode.commands.executeCommand(viewId + '.focus');
    if (await this.post({ type: 'showCreate' })) this.pendingForm = false;
  }

  updateSessions(): void {
    for (const project of this.projects) {
      const key = project.root.toString();
      void this.post({ type: 'sessions', project: projectId(project), stops: this.stops(key), status: this.status.get(key) });
    }
  }

  syncIosSigning(project: Project): void {
    const key = projectId(project);
    void this.post({
      type: 'syncSigning',
      project: key,
      settings: readPreferences(this.context.globalState, project),
    });
  }

  async resolveWebviewView(view: vscode.WebviewView): Promise<void> {
    this.view = view;
    const media = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    const resource = (file: string) => view.webview.asWebviewUri(vscode.Uri.joinPath(media, file)).toString();
    view.webview.options = { enableScripts: true, localResourceRoots: [media] };
    const messages = view.webview.onDidReceiveMessage(message => {
      if (typeof message === 'object' && message !== null) {
        void this.handle(message).catch(error => {
          void this.post({ type: 'error', area: message.area, message: error instanceof Error ? error.message : String(error),
            restoreSdk: message.type === 'sdkSelect' || message.type === 'sdkRebuild',
            project: message.project, target: message.type === 'action' ? message.target : undefined,
            existing: error instanceof ExistingProjectDirectory });
        });
      }
    });
    view.onDidDispose(() => {
      messages.dispose();
      if (this.view === view) {
        this.view = undefined;
      }
    });
    const page = Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(media, 'sidebar.html'))).toString('utf8');
    view.webview.html = page
      .replaceAll('{{nonce}}', randomBytes(16).toString('hex'))
      .replaceAll('{{cspSource}}', view.webview.cspSource)
      .replaceAll('{{logo}}', resource('huxerui.png'))
      .replaceAll('{{style}}', resource('sidebar.css'))
      .replaceAll('{{script}}', resource('sidebar.js'));
  }

  private post(message: Message): Thenable<boolean> | undefined {
    return this.view?.webview.postMessage(message);
  }

  private async sendState(): Promise<void> {
    if (!this.view) {
      return;
    }
    this.projects = await this.store.all();
    const active = this.store.active;
    const create = this.pendingForm;
    this.pendingForm = false;
    await this.post({
      type: 'state',
      project: active && projectId(active),
      pinned: this.store.fixed, create,
      projects: this.projects.map(project => ({
        id: projectId(project),
        name: path.basename(project.root.fsPath),
        detail: project.root.fsPath,
        buildSystem: project.buildSystem,
        targets: project.platforms.filter(canBuild),
        settings: readPreferences(this.context.globalState, project),
        stops: this.stops(project.root.toString()),
        status: this.status.get(project.root.toString()),
        preview: project.buildSystem === 'cmake' && !!hostTarget,
        actions: actions.filter(action => canRun(project, action)),
        debugTargets: debugTargets(project),
      })),
      platforms: targets,
      defaultAppPlatforms,
      projectIdPrefix: this.context.globalState.get<string>('huxerui.projectIdPrefix', ''),
      parent: this.parent?.fsPath,
      trusted: vscode.workspace.isTrusted,
    });
  }

  private async handle(message: Message): Promise<void> {
    if (message.type === 'ready') {
      await this.sendState();
      return;
    }
    if (!vscode.workspace.isTrusted) {
      if (message.type !== 'sdkList' && message.type !== 'devices' && message.type !== 'signing') {
        throw new Error('Trust this workspace before running a HuxerUI command.');
      }
      return;
    }
    const project = this.projects.find(project => projectId(project) === message.project);
    if (message.type === 'problems') {
      await vscode.commands.executeCommand('workbench.actions.view.problems');
      return;
    }
    if (message.type === 'browseParent') {
      const [parent] = await vscode.window.showOpenDialog({
        canSelectFiles: false, canSelectFolders: true, openLabel: 'Choose Parent Folder',
        defaultUri: this.parent ?? project?.root,
      }) ?? [];
      if (parent) {
        this.parent = parent;
        this.sdkChoices.delete('create');
        await this.post({ type: 'parent', value: parent.fsPath });
      }
      return;
    }
    if (message.type === 'create') {
      await this.create(message);
      return;
    }
    if (message.type === 'openExisting' && this.existing) {
      await vscode.commands.executeCommand('vscode.openFolder', this.existing);
      return;
    }
    if (message.type === 'sdkList' || message.type === 'sdkSelect') {
      if (message.area === 'create' || project) {
        await this.sdk(message, project);
      }
      return;
    }
    if (!project) {
      return;
    }
    const key = projectId(project);
    if (message.type === 'sdkRebuild') {
      await this.sdks.rebuildSourceCli(project.root);
      await this.sdk({ area: 'project' }, project);
      await this.post({ type: 'projectStatus', project: key, message: 'Source CLI rebuilt.' });
    } else if (message.type === 'selectProject') {
      await this.store.pin(message.follow ? undefined : project);
    } else if (message.type === 'preferences') {
      await this.context.globalState.update('sidebar.options:' + key, preferences(message, project, readPreferences(this.context.globalState, project)));
      this.store.optionsChanged();
    } else if (message.type === 'devices') {
      const target = preferences(message, project, readPreferences(this.context.globalState, project)).target;
      if (isMobile(target)) {
        try {
          const sdk = await this.tasks.selectSdk(project, false);
          const unavailable: UnavailableDevice[] = [];
          const devices = sdk ? await readyDevices(sdk, project, target, unavailable) : [];
          await this.post({ type: 'devices', project: key, target, devices, unavailable, request: message.request,
            help: sdk ? deviceHelp(target) : 'Select a current HuxerUI CLI to list devices.' });
        } catch {
          await this.post({ type: 'devices', project: key, target, devices: [], request: message.request,
            help: 'Device discovery is unavailable. Use Set Up Toolchain to check the environment.' });
        }
      }
    } else if (message.type === 'signing') {
      await this.sendSigning(project, key, message.request);
    } else if (message.type === 'setIosBundleId') {
      const appRoot = (project.preview ?? project.root).fsPath;
      const value = typeof message.value === 'string' ? message.value.trim() : '';
      const base = await readBaseBundleId(appRoot);
      await writeLocalBundleId(appRoot, value && value !== base ? value : '');
      await this.sendSigning(project, key, undefined, true);
      await this.post({
        type: 'projectStatus', project: key, target: 'ios',
        message: value && value !== base
          ? 'Saved local Bundle ID to platform/ios/Config/Local.xcconfig.'
          : 'Reset Bundle ID to Base.xcconfig default.',
      });
    } else if (message.type === 'browseExportOptions') {
      const [file] = await vscode.window.showOpenDialog({
        canSelectFiles: true, canSelectFolders: false, openLabel: 'Choose ExportOptions.plist',
        defaultUri: project.preview ?? project.root,
        filters: { 'Property List': ['plist'] },
      }) ?? [];
      if (file) {
        const next = preferences(
          { ...readPreferences(this.context.globalState, project), iosExportOptions: file.fsPath },
          project,
          readPreferences(this.context.globalState, project),
        );
        await this.context.globalState.update('sidebar.options:' + key, next);
        this.store.optionsChanged();
        await this.post({ type: 'exportOptions', project: key, value: file.fsPath });
      }
    } else if (message.type === 'action') {
      const action = String(message.action);
      if (action === 'stop') return this.run(project, action);
      if (this.starting.has(key)) return;
      this.starting.add(key);
      try {
        await this.run(project, action);
      } finally {
        this.starting.delete(key);
        await this.post({ type: 'idle', project: key });
      }
    }
  }

  private async sendSigning(project: Project, key: string, requestId: unknown, force = false): Promise<void> {
    const appRoot = (project.preview ?? project.root).fsPath;
    const [localBundleId, baseBundleId] = await Promise.all([
      readLocalBundleId(appRoot),
      readBaseBundleId(appRoot),
    ]);
    const savedTeam = readPreferences(this.context.globalState, project).iosTeam;
    const probe = suggestUniqueBundleId('com.example.x', undefined);
    const suggestUserPrefix = probe !== 'com.local.x' ? probe.slice(0, -2) : '';
    try {
      const sdk = await this.tasks.selectSdk(project, false);
      const catalog = sdk ? await discoverIosSigning(sdk, project) : { teams: [], certificates: [], profiles: [] };
      const effectiveBundleId = localBundleId ?? catalog.bundleIdentifier ?? baseBundleId;
      await this.post({
        type: 'signing', project: key, catalog, request: requestId, force,
        localBundleId: localBundleId ?? '',
        baseBundleId: baseBundleId ?? '',
        suggestedBundleId: suggestUniqueBundleId(effectiveBundleId, savedTeam),
        suggestUserPrefix,
        help: sdk ? '' : 'Select a HuxerUI SDK to discover iOS signing teams, certificates, and profiles.',
      });
    } catch (error) {
      await this.post({
        type: 'signing', project: key, catalog: { teams: [], certificates: [], profiles: [] }, request: requestId, force,
        localBundleId: localBundleId ?? '',
        baseBundleId: baseBundleId ?? '',
        suggestedBundleId: suggestUniqueBundleId(localBundleId ?? baseBundleId, savedTeam),
        suggestUserPrefix,
        help: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private async sdk(message: Message, project?: Project): Promise<void> {
    const creating = message.area === 'create';
    if (!creating && !project) {
      return;
    }
    const root = creating ? this.parent : project?.root;
    const key = creating || !project ? 'create' : projectId(project);
    const generation = (this.generations.get(key) ?? 0) + 1;
    this.generations.set(key, generation);
    if (message.type === 'sdkSelect') {
      const choice = typeof message.index === 'number' && this.sdkChoices.get(key)?.[message.index];
      if (!choice) {
        return;
      }
      const sdk = await this.sdks.useChoice(root, choice, !creating);
      if (creating && sdk && root?.toString() === this.parent?.toString()) {
        this.creationSdk = sdk;
      }
    }
    const current = (creating && this.creationSdk) || await this.sdks.resolve(root, false).catch(() => undefined);
    const choices = await this.sdks.choices(root);
    const stale = current && await staleSourceCli(current);
    if (this.generations.get(key) !== generation || (creating && root?.toString() !== this.parent?.toString())) {
      return;
    }
    if (current && !choices.some(item => item.sdk?.root === current.root)) {
      choices.unshift({ label: (current.type === 'source' ? 'Source' : 'Installed') + ' · ' + current.version,
        detail: current.root, sdk: current });
    }
    this.sdkChoices.set(key, choices);
    await this.post({
      type: 'sdk', area: creating ? 'create' : 'project', project: key, current: current?.root,
      choices: choices.map(choice => ({ label: choice.label, detail: choice.detail, root: choice.sdk?.root })),
      source: current?.type === 'source', stale,
      abiChoices: !creating && current ? selectableAbis(current.type === 'source') : undefined,
      rebuildSource: !creating && current?.type === 'source' && !current.externalCli,
    });
  }

  private async create(message: Message): Promise<void> {
    this.existing = undefined;
    if (!this.parent || typeof message.name !== 'string') {
      throw new Error('Enter a name and choose a parent folder.');
    }
    const savedPrefix = this.context.globalState.get<string>('huxerui.projectIdPrefix') || 'com.example';
    const input: ProjectInput = {
      name: message.name.trim(),
      projectId: (typeof message.projectId === 'string' && message.projectId.trim()) ||
        savedPrefix + '.' + message.name.toLowerCase().replace(/[^a-z0-9]/g, ''),
      parent: this.parent,
      kind: message.kind === 'library' ? 'library' : 'app',
      buildSystem: message.buildSystem === 'mcpp' ? 'mcpp' : 'cmake',
      platforms: Array.isArray(message.platforms) ? [...new Set(message.platforms.filter(isTarget))] : [],
      template: message.template === 'navigation' ? 'navigation' : 'app',
      includeAgentSkills: message.includeAgentSkills !== false,
    };
    let root: vscode.Uri;
    try {
      root = await projectDestination(input);
    } catch (error) {
      if (error instanceof ExistingProjectDirectory) {
        this.existing = error.root;
      }
      throw error;
    }
    const sdk = this.creationSdk ?? await this.sdks.resolve(input.parent, false);
    if (!sdk) {
      throw new Error('Select an SDK for the new project.');
    }
    await generateProject(input, root, sdk, this.sdks, this.tasks);
    if (input.buildSystem === 'cmake') {
      const prefix = extractProjectIdPrefix(input.projectId);
      if (prefix) {
        await this.context.globalState.update('huxerui.projectIdPrefix', prefix);
      }
    }
    const updatedPrefix = this.context.globalState.get<string>('huxerui.projectIdPrefix') ?? '';
    const count = vscode.workspace.workspaceFolders?.length ?? 0;
    const choice = await vscode.window.showInformationMessage('Created ' + input.name, 'Open Folder',
      ...(count ? ['Add to Workspace'] : []));
    await this.post({ type: 'created', projectIdPrefix: updatedPrefix });
    if (!choice) return;
    await this.store.pin();
    await this.context.globalState.update('huxerui.openSource:' + root.toString(), true);
    if (choice === 'Add to Workspace' && vscode.workspace.updateWorkspaceFolders(count, 0, { uri: root })) return;
    await vscode.commands.executeCommand('vscode.openFolder', root, count > 0);
  }
}

async function openCreatedSource(context: vscode.ExtensionContext, store: ProjectStore): Promise<void> {
  for (const project of await store.all()) {
    const key = 'huxerui.openSource:' + project.root.toString();
    if (!context.globalState.get(key)) continue;
    await context.globalState.update(key, undefined);
    for (const file of ['src/app.cpp', 'src/app.cppm', 'examples/preview/src/app.cpp', 'CMakeLists.txt', 'mcpp.toml']) {
      const uri = vscode.Uri.joinPath(project.root, file);
      if (await vscode.workspace.fs.stat(uri).then(() => true, () => false)) {
        await vscode.window.showTextDocument(uri);
        break;
      }
    }
  }
}

export function registerSidebar(
  context: vscode.ExtensionContext, sdks: SdkSelection, tasks: HuxerTasks, store: ProjectStore,
  run: (project: Project, action: string) => Promise<void>, stops: (root: string) => string[],
): Sidebar {
  const sidebar = new Sidebar(context, sdks, tasks, store, run, stops);
  const open = () => void openCreatedSource(context, store).catch(error => console.warn(error));
  context.subscriptions.push(vscode.window.registerWebviewViewProvider(viewId, sidebar), store.onChange(open));
  open();
  return sidebar;
}
