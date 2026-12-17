import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { spawnCreateWizard } from '../create/create';
import {
  attributeCompletion,
  findAllResourceReferences,
  parsePreviewFunctions,
  previewFilePattern,
  resourceCompletionContext,
  resourceReferenceAt,
} from './cpp';
import { PreviewManager } from '../preview/preview';
import { discoverProjects, findOwnerProject, hostTarget, Project } from '../core/projects';
import { Resource, ResourceIndex, ResourceKind } from './resources';
import {
  discoverIosSigning,
  formatIosSigningSummary,
  iosSigningArgs,
  isIosPackageFormat,
  readEffectiveBundleId,
  resolveSdk,
  sdkCommand,
  SdkSettings,
} from '../core/sdk';
import { exportCompileCommands, writeZedWorkspaceConfigs } from './tasks';
import {
  ContentLengthReader,
  encodeContentLengthMessage,
  fileUriToPath,
  offsetAt,
  Position,
  positionAt,
  Range,
} from '../core/util';

interface LspRequest {
  jsonrpc: '2.0';
  id?: number | string;
  method: string;
  params?: Record<string, unknown>;
}

interface OpenDocument {
  uri: string;
  filePath: string;
  text: string;
  version: number;
}

const COMMAND_PREVIEW_VIEW = 'huxerui.previewView';
const COMMAND_STOP_PREVIEW = 'huxerui.stopPreview';
const COMMAND_GENERATE_ZED_CONFIGS = 'huxerui.generateZedConfigs';
const COMMAND_EXPORT_COMPILE_COMMANDS = 'huxerui.exportCompileCommands';
const COMMAND_CREATE_PROJECT_WIZARD = 'huxerui.createProjectWizard';
const COMMAND_INSPECT_IOS_SIGNING = 'huxerui.inspectIosSigning';
const COMMAND_OPEN_IOS_XCODE = 'huxerui.openIosXcode';

function matchResources(items: Resource[], namespace: string | undefined, kind: ResourceKind, identifier: string): Resource[] {
  return items.filter(item =>
    (!namespace || item.namespace === namespace) &&
    item.kind === kind &&
    item.identifier === identifier);
}

function resourceMarkdown(item: Resource, projectRoot: string): string {
  const parts = ['```cpp\n' + `${item.namespace}::${item.kind}::${item.identifier}\n` + '```'];
  if (item.value !== undefined) {
    parts.push(item.value);
  }
  const relPath = path.relative(projectRoot, item.filePath).split(path.sep).join('/');
  parts.push(`Source: \`${relPath}\``);
  return parts.join('\n\n');
}

export class HuxerLspServer {
  private workspaceRoots: string[] = [];
  private projects: Project[] = [];
  private settings: SdkSettings = {};
  private readonly documents = new Map<string, OpenDocument>();
  private readonly resources = new ResourceIndex();
  private readonly previews: PreviewManager;
  private initialized = false;
  private shutdownRequested = false;

  constructor(private readonly write: (payload: unknown) => void) {
    this.previews = new PreviewManager(message => this.logMessage(message));
  }

  async handleMessage(raw: unknown): Promise<void> {
    const msg = raw as LspRequest;
    if (!msg || typeof msg.method !== 'string') return;
    try {
      if (msg.id !== undefined) {
        const result = await this.handleRequest(msg.method, msg.params ?? {});
        this.write({ jsonrpc: '2.0', id: msg.id, result });
      } else {
        await this.handleNotification(msg.method, msg.params ?? {});
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (msg.id !== undefined) {
        this.write({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message } });
      } else {
        this.logMessage(`Error handling ${msg.method}: ${message}`);
      }
    }
  }

  private logMessage(message: string, type: 1 | 2 | 3 | 4 = 3): void {
    this.write({
      jsonrpc: '2.0',
      method: 'window/logMessage',
      params: { type, message },
    });
  }

  private showMessage(message: string, type: 1 | 2 | 3 | 4 = 3): void {
    this.write({
      jsonrpc: '2.0',
      method: 'window/showMessage',
      params: { type, message },
    });
  }

  private async refreshProjects(): Promise<void> {
    this.projects = await discoverProjects(this.workspaceRoots);
    this.resources.clear();
  }

  private applySettings(raw: unknown): void {
    if (!raw || typeof raw !== 'object') return;
    const obj = raw as Record<string, unknown>;
    const candidate = (obj.huxerui && typeof obj.huxerui === 'object' ? obj.huxerui : obj) as Record<string, unknown>;
    const next: SdkSettings = {};
    if (typeof candidate.sdk === 'string' && candidate.sdk.trim()) next.sdk = candidate.sdk;
    if (typeof candidate.sdkVersion === 'string' && candidate.sdkVersion.trim()) next.sdkVersion = candidate.sdkVersion;
    if (Array.isArray(candidate.sdkPaths)) {
      next.sdkPaths = candidate.sdkPaths.filter((item): item is string => typeof item === 'string');
    }
    if (typeof candidate.sourceCheckout === 'string' && candidate.sourceCheckout.trim()) {
      next.sourceCheckout = candidate.sourceCheckout;
    }
    if (typeof candidate.sourceCli === 'string' && candidate.sourceCli.trim()) next.sourceCli = candidate.sourceCli;
    if (typeof candidate.iosTeam === 'string' && candidate.iosTeam.trim()) next.iosTeam = candidate.iosTeam;
    if (typeof candidate.iosSignIdentity === 'string' && candidate.iosSignIdentity.trim()) {
      next.iosSignIdentity = candidate.iosSignIdentity;
    }
    if (typeof candidate.iosProvisioningProfile === 'string' && candidate.iosProvisioningProfile.trim()) {
      next.iosProvisioningProfile = candidate.iosProvisioningProfile;
    }
    if (isIosPackageFormat(candidate.iosPackageFormat)) {
      next.iosPackageFormat = candidate.iosPackageFormat;
    }
    if (typeof candidate.iosExportOptions === 'string' && candidate.iosExportOptions.trim()) {
      next.iosExportOptions = candidate.iosExportOptions;
    }
    this.settings = next;
  }

  private async handleRequest(method: string, params: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case 'initialize': {
        const folders = params.workspaceFolders as { uri: string }[] | undefined;
        if (Array.isArray(folders) && folders.length) {
          this.workspaceRoots = folders
            .map(folder => fileUriToPath(folder.uri))
            .filter((dir): dir is string => Boolean(dir));
        } else if (typeof params.rootUri === 'string') {
          const root = fileUriToPath(params.rootUri);
          if (root) this.workspaceRoots = [root];
        } else if (typeof params.rootPath === 'string') {
          this.workspaceRoots = [params.rootPath];
        }
        this.applySettings(params.initializationOptions);
        await this.refreshProjects();
        this.initialized = true;
        return {
          capabilities: {
            textDocumentSync: {
              openClose: true,
              change: 1, // Full document sync
              save: { includeText: true },
            },
            completionProvider: {
              triggerCharacters: ['[', ':'],
            },
            hoverProvider: true,
            definitionProvider: true,
            codeActionProvider: true,
            executeCommandProvider: {
              commands: [
                COMMAND_PREVIEW_VIEW,
                COMMAND_STOP_PREVIEW,
                COMMAND_GENERATE_ZED_CONFIGS,
                COMMAND_EXPORT_COMPILE_COMMANDS,
                COMMAND_CREATE_PROJECT_WIZARD,
                COMMAND_INSPECT_IOS_SIGNING,
                COMMAND_OPEN_IOS_XCODE,
              ],
            },
          },
          serverInfo: { name: 'huxerui-zed-lsp', version: '0.1.0' },
        };
      }
      case 'shutdown': {
        this.shutdownRequested = true;
        await this.previews.stop();
        return null;
      }
      case 'textDocument/completion':
        return this.onCompletion(params);
      case 'textDocument/hover':
        return this.onHover(params);
      case 'textDocument/definition':
        return this.onDefinition(params);
      case 'textDocument/codeAction':
        return this.onCodeAction(params);
      case 'workspace/executeCommand':
        return this.onExecuteCommand(params);
      default:
        return null;
    }
  }

  private async handleNotification(method: string, params: Record<string, unknown>): Promise<void> {
    switch (method) {
      case 'initialized':
        return;
      case 'exit':
        await this.previews.stop();
        process.exit(this.shutdownRequested ? 0 : 1);
      case 'workspace/didChangeConfiguration':
        this.applySettings(params.settings);
        return;
      case 'workspace/didChangeWatchedFiles': {
        const changes = (params.changes as { uri: string }[] | undefined) ?? [];
        const paths = changes.map(change => fileUriToPath(change.uri)).filter((p): p is string => Boolean(p));
        if (paths.some(file => /(?:CMakeLists\.txt|HuxerUIProject\.cmake|mcpp\.toml|build\.mcpp)$/.test(file))) {
          await this.refreshProjects();
        } else if (paths.some(file => /[\\/]resources[\\/]/.test(file))) {
          this.resources.clear();
        }
        await Promise.all([...this.documents.values()].map(doc => this.publishDiagnostics(doc)));
        return;
      }
      case 'textDocument/didOpen': {
        const td = params.textDocument as { uri: string; text: string; version: number };
        const filePath = fileUriToPath(td.uri);
        if (!filePath) return;
        const doc: OpenDocument = { uri: td.uri, filePath, text: td.text, version: td.version };
        this.documents.set(td.uri, doc);
        await this.publishDiagnostics(doc);
        return;
      }
      case 'textDocument/didChange': {
        const td = params.textDocument as { uri: string; version: number };
        const changes = params.contentChanges as { text: string }[];
        const existing = this.documents.get(td.uri);
        if (!existing || !changes?.length) return;
        existing.text = changes[changes.length - 1].text;
        existing.version = td.version;
        await this.publishDiagnostics(existing);
        return;
      }
      case 'textDocument/didSave': {
        const td = params.textDocument as { uri: string };
        const filePath = fileUriToPath(td.uri);
        if (!filePath) return;
        const text = typeof params.text === 'string' ? params.text : this.documents.get(td.uri)?.text;
        if (/(?:CMakeLists\.txt|HuxerUIProject\.cmake|mcpp\.toml|build\.mcpp)$/.test(filePath)) {
          await this.refreshProjects();
        } else if (/[\\/]resources[\\/]/.test(filePath)) {
          this.resources.clear();
        }
        const doc = this.documents.get(td.uri);
        if (doc) await this.publishDiagnostics(doc);
        await this.previews.onFileSaved(filePath, text);
        return;
      }
      case 'textDocument/didClose': {
        const td = params.textDocument as { uri: string };
        this.documents.delete(td.uri);
        this.write({
          jsonrpc: '2.0',
          method: 'textDocument/publishDiagnostics',
          params: { uri: td.uri, diagnostics: [] },
        });
        return;
      }
    }
  }

  private async getDocument(uri: string): Promise<OpenDocument | undefined> {
    const open = this.documents.get(uri);
    if (open) return open;
    const filePath = fileUriToPath(uri);
    if (!filePath) return undefined;
    const text = await fs.readFile(filePath, 'utf8').catch(() => undefined);
    if (text === undefined) return undefined;
    return { uri, filePath, text, version: 0 };
  }

  private async onCompletion(params: Record<string, unknown>): Promise<unknown> {
    const td = params.textDocument as { uri: string };
    const position = params.position as Position;
    const doc = await this.getDocument(td.uri);
    if (!doc) return [];
    const project = findOwnerProject(this.projects, doc.filePath);
    if (!project) return [];

    const attr = attributeCompletion(doc.text, position);
    if (attr) {
      return [{
        label: attr.label,
        kind: 14, // Keyword
        filterText: attr.filterText,
        textEdit: { range: attr.range, newText: attr.insertText },
      }];
    }

    const resCtx = resourceCompletionContext(doc.text, position);
    if (!resCtx) return [];

    const { items } = await this.resources.get(project);
    const seen = new Set<string>();
    const completions: unknown[] = [];
    for (const item of items) {
      if (item.kind !== resCtx.kind) continue;
      if (resCtx.namespace && item.namespace !== resCtx.namespace) continue;
      if (!item.identifier.startsWith(resCtx.typed) || seen.has(item.identifier)) continue;
      seen.add(item.identifier);
      completions.push({
        label: item.identifier,
        kind: 21, // Constant
        detail: item.value ?? item.key,
        documentation: { kind: 'markdown', value: resourceMarkdown(item, project.root) },
        textEdit: { range: resCtx.range, newText: item.identifier },
      });
    }
    return completions;
  }

  private async onHover(params: Record<string, unknown>): Promise<unknown> {
    const td = params.textDocument as { uri: string };
    const position = params.position as Position;
    const doc = await this.getDocument(td.uri);
    if (!doc) return null;
    const project = findOwnerProject(this.projects, doc.filePath);
    if (!project) return null;

    const ref = resourceReferenceAt(doc.text, position);
    if (!ref) return null;
    const { items } = await this.resources.get(project);
    const found = matchResources(items, ref.namespace || undefined, ref.kind, ref.identifier);
    if (!found.length) return null;

    return {
      range: ref.range,
      contents: { kind: 'markdown', value: resourceMarkdown(found[0], project.root) },
    };
  }

  private async onDefinition(params: Record<string, unknown>): Promise<unknown> {
    const td = params.textDocument as { uri: string };
    const position = params.position as Position;
    const doc = await this.getDocument(td.uri);
    if (!doc) return null;
    const project = findOwnerProject(this.projects, doc.filePath);
    if (!project) return null;

    const ref = resourceReferenceAt(doc.text, position);
    if (!ref) return null;
    const { items } = await this.resources.get(project);
    const found = matchResources(items, ref.namespace || undefined, ref.kind, ref.identifier);
    if (!found.length) return null;

    const target = found[0].location;
    return [{
      originSelectionRange: ref.range,
      targetUri: target.uri,
      targetRange: target.range,
      targetSelectionRange: target.range,
    }];
  }

  private async publishDiagnostics(doc: OpenDocument): Promise<void> {
    if (!this.initialized) return;
    const project = findOwnerProject(this.projects, doc.filePath);
    if (!project) {
      this.write({
        jsonrpc: '2.0',
        method: 'textDocument/publishDiagnostics',
        params: { uri: doc.uri, diagnostics: [] },
      });
      return;
    }

    const { items, roots } = await this.resources.get(project);
    const refs = findAllResourceReferences(doc.text);
    const diagnostics: unknown[] = [];

    for (const ref of refs) {
      if (!ref.namespace || !roots.some(root => root.namespace === ref.namespace)) continue;
      const found = matchResources(items, ref.namespace, ref.kind, ref.identifier);
      const ambiguous = new Set(found.map(item => item.key)).size > 1 ||
        new Set(found.map(item => item.density)).size < found.length;
      if (!found.length || ambiguous) {
        diagnostics.push({
          range: ref.range,
          severity: 2, // Warning
          source: 'HuxerUI',
          message: `${ambiguous ? 'Ambiguous resource ' : 'Unknown resource '}${ref.fullText}`,
          ...(ambiguous
            ? {
                relatedInformation: found.map(item => ({
                  location: item.location,
                  message: item.key,
                })),
              }
            : {}),
        });
      }
    }

    this.write({
      jsonrpc: '2.0',
      method: 'textDocument/publishDiagnostics',
      params: { uri: doc.uri, diagnostics },
    });
  }

  private async onCodeAction(params: Record<string, unknown>): Promise<unknown[]> {
    const td = params.textDocument as { uri: string };
    const range = params.range as Range;
    const doc = await this.getDocument(td.uri);
    if (!doc) return [];
    const project = findOwnerProject(this.projects, doc.filePath);
    if (!project) return [];

    const actions: unknown[] = [];

    if (project.buildSystem === 'cmake' && previewFilePattern.test(doc.filePath)) {
      const cursor = offsetAt(doc.text, range.start);
      const functions = parsePreviewFunctions(doc.text);
      const atCursor = functions.find(fn => cursor >= fn.start && cursor <= fn.end);
      if (atCursor) {
        actions.push({
          title: `HuxerUI: Preview ${atCursor.name} in Browser`,
          kind: 'source',
          command: {
            title: `Preview ${atCursor.name}`,
            command: COMMAND_PREVIEW_VIEW,
            arguments: [doc.uri, atCursor],
          },
        });
      }
      if (this.previews.has(project.root)) {
        actions.push({
          title: 'HuxerUI: Stop Live Preview',
          kind: 'source',
          command: {
            title: 'Stop Live Preview',
            command: COMMAND_STOP_PREVIEW,
            arguments: [project.root],
          },
        });
      }
    }

    actions.push({
      title: 'HuxerUI: Generate .zed/tasks.json & .zed/debug.json',
      kind: 'source',
      command: {
        title: 'Generate Zed Tasks & Debug Configs',
        command: COMMAND_GENERATE_ZED_CONFIGS,
        arguments: [project.workspaceRoot],
      },
    });

    if (project.buildSystem === 'cmake') {
      actions.push({
        title: 'HuxerUI: Export compile_commands.json for clangd',
        kind: 'source',
        command: {
          title: 'Export Compilation Database',
          command: COMMAND_EXPORT_COMPILE_COMMANDS,
          arguments: [project.root],
        },
      });
    }

    if (hostTarget === 'macos' && project.platforms.includes('ios')) {
      actions.push(
        {
          title: 'HuxerUI: Inspect iOS Signing (Teams, Certificates & Profiles)',
          kind: 'source',
          command: {
            title: 'Inspect iOS Signing',
            command: COMMAND_INSPECT_IOS_SIGNING,
            arguments: [project.root],
          },
        },
        {
          title: 'HuxerUI: Open iOS Project in Xcode',
          kind: 'source',
          command: {
            title: 'Open iOS Project in Xcode',
            command: COMMAND_OPEN_IOS_XCODE,
            arguments: [project.root],
          },
        },
      );
    }

    actions.push({
      title: 'HuxerUI: Create New Project (Browser Wizard)',
      kind: 'source',
      command: {
        title: 'Create New HuxerUI Project',
        command: COMMAND_CREATE_PROJECT_WIZARD,
        arguments: [project.workspaceRoot],
      },
    });

    return actions;
  }

  private async onExecuteCommand(params: Record<string, unknown>): Promise<unknown> {
    const command = String(params.command ?? '');
    const args = (params.arguments as unknown[] | undefined) ?? [];

    if (command === COMMAND_PREVIEW_VIEW) {
      const uri = String(args[0] ?? '');
      const doc = await this.getDocument(uri);
      if (!doc) throw new Error('Open a C++ file containing a HuxerUI View function first.');
      const project = findOwnerProject(this.projects, doc.filePath);
      if (!project || project.buildSystem !== 'cmake') {
        throw new Error('Live Preview requires a HuxerUI CMake project.');
      }
      const sdk = await resolveSdk(project.root, this.settings);
      if (!sdk) {
        throw new Error('Could not find a HuxerUI SDK (0.6.0+ required for Live Preview). Set HUXERUI_HOME or lsp.huxerui.settings.sdk.');
      }
      const fn = (args[1] as ReturnType<typeof parsePreviewFunctions>[number] | undefined) ??
        parsePreviewFunctions(doc.text).find(item => item.view) ??
        parsePreviewFunctions(doc.text)[0];
      if (!fn) throw new Error('No previewable C++ View function found in this file.');
      const info = await this.previews.open(project, sdk, doc.filePath, fn);
      this.showMessage(`HuxerUI Live Preview opened for ${fn.name}: ${info.url}`);
      return info;
    }

    if (command === COMMAND_STOP_PREVIEW) {
      const projectRoot = typeof args[0] === 'string' ? args[0] : undefined;
      await this.previews.stop(projectRoot);
      this.showMessage('HuxerUI Live Preview stopped.');
      return { stopped: true };
    }

    if (command === COMMAND_GENERATE_ZED_CONFIGS) {
      const workspaceRoot = (typeof args[0] === 'string' ? args[0] : this.workspaceRoots[0]) ?? '';
      if (!workspaceRoot) throw new Error('No workspace root available.');
      const projects = this.projects.filter(p => path.resolve(p.workspaceRoot) === path.resolve(workspaceRoot));
      const sdk = projects[0] ? await resolveSdk(projects[0].root, this.settings) : undefined;
      const result = await writeZedWorkspaceConfigs(
        workspaceRoot,
        projects.length ? projects : this.projects,
        sdk,
        this.settings,
      );
      this.showMessage(`Generated ${result.taskCount} tasks and ${result.debugCount} debug scenarios in .zed/.`);
      return result;
    }

    if (command === COMMAND_INSPECT_IOS_SIGNING) {
      const targetRoot = typeof args[0] === 'string' ? args[0] : undefined;
      const project = (targetRoot ? this.projects.find(p => path.resolve(p.root) === path.resolve(targetRoot)) : undefined) ??
        this.projects.find(p => p.platforms.includes('ios'));
      const cwd = project ? (project.preview ?? project.root) : (this.workspaceRoots[0] ?? process.cwd());
      const sdk = await resolveSdk(project?.root ?? cwd, this.settings);
      if (!sdk) throw new Error('Could not find a HuxerUI SDK.');
      const catalog = await discoverIosSigning(sdk, cwd);
      const effectiveBundleId = (await readEffectiveBundleId(cwd)) ?? catalog.bundleIdentifier;
      const enriched = effectiveBundleId ? { ...catalog, bundleIdentifier: effectiveBundleId } : catalog;
      const summary = formatIosSigningSummary(enriched);
      this.logMessage(`iOS signing catalog:\n${JSON.stringify(enriched, null, 2)}`);
      this.showMessage(summary);
      return enriched;
    }

    if (command === COMMAND_OPEN_IOS_XCODE) {
      const targetRoot = typeof args[0] === 'string' ? args[0] : undefined;
      const project = (targetRoot ? this.projects.find(p => path.resolve(p.root) === path.resolve(targetRoot)) : undefined) ??
        this.projects.find(p => p.platforms.includes('ios'));
      if (!project || !project.platforms.includes('ios')) {
        throw new Error('No HuxerUI iOS project found.');
      }
      const sdk = await resolveSdk(project.root, this.settings);
      if (!sdk) throw new Error('Could not find a HuxerUI SDK.');
      const openArgs = [
        'open',
        'ios',
        ...(project.buildSystem === 'cmake' ? ['--sdk', sdk.root] : ['--build-system', 'mcpp']),
        ...iosSigningArgs(this.settings, { forPackage: false }),
      ];
      await sdkCommand(sdk, openArgs, project.preview ?? project.root, 30_000);
      this.showMessage('Opened iOS project in Xcode.');
      return { opened: true };
    }

    if (command === COMMAND_EXPORT_COMPILE_COMMANDS) {
      const targetRoot = typeof args[0] === 'string' ? args[0] : undefined;
      const project = (targetRoot ? this.projects.find(p => path.resolve(p.root) === path.resolve(targetRoot)) : undefined) ??
        this.projects.find(p => p.buildSystem === 'cmake');
      if (!project) throw new Error('No HuxerUI CMake project found.');
      const result = await exportCompileCommands(project);
      this.showMessage(`Exported ${result.count} remapped entries to ${result.outputPath}`);
      return result;
    }

    if (command === COMMAND_CREATE_PROJECT_WIZARD) {
      const parent = (typeof args[0] === 'string' ? args[0] : this.workspaceRoots[0]) ?? process.cwd();
      const url = await spawnCreateWizard(process.argv[1], parent, this.settings.sdk);
      this.showMessage(`Opened HuxerUI Create Project Wizard: ${url}`);
      return { url };
    }

    throw new Error(`Unknown HuxerUI command: ${command}`);
  }
}

export function runLspServer(): void {
  const server = new HuxerLspServer(payload => {
    process.stdout.write(encodeContentLengthMessage(payload));
  });
  const reader = new ContentLengthReader(message => {
    void server.handleMessage(message);
  });
  process.stdin.on('data', chunk => reader.feed(chunk));
}

export { positionAt };
