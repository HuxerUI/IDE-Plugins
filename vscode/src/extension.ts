import * as vscode from 'vscode';
import { debugging, debugProject, registerDebugConfigurations, stopDesktopDebug } from './debug';
import { androidDeviceAbis, deviceHelp, isMobile, MobileTarget, readyDevices } from './devices';
import { ResourceIndex } from './resources';
import { registerEditorFeatures } from './editor';
import { compilationDatabase, registerIntelliSense } from './intellisense';
import { disposeMobileDebug, registerMobileDebug, stopMobileDebug } from './mobileDebug';
import { defaults, readPreferences } from './preferences';
import { hostTarget, isDirectory, Project, ProjectStore } from './projects';
import { Sdk, SdkSelection } from './sdk';
import { registerSidebar } from './sidebar';
import { actions, canRun, HuxerTasks } from './tasks';
import { prepareToolchain, showEnvironment, toolchainOperation } from './toolchain';
import { LivePreviews } from './preview';
import { registerPreviewLenses } from './previewSelection';
import { selectableAbis } from './abi';

let previews: LivePreviews | undefined;

async function chooseDevice(sdk: Sdk, project: Project, target: MobileTarget, preferred?: string) {
  while (true) {
    const unavailable: string[] = [];
    const devices = await vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification, title: 'Finding ' + target + ' devices…',
    }, () => readyDevices(sdk, project, target, unavailable));
    const saved = devices.find(device => device.id === preferred);
    if (saved) return { device: saved, automatic: false };
    if (devices.length === 1 && !preferred) return { device: devices[0], automatic: true };
    if (devices.length) {
      const picked = await vscode.window.showQuickPick(devices.map(device => ({
        label: device.label, description: device.id, device,
      })), { placeHolder: preferred ? 'Saved device unavailable. Choose another device.' : 'Choose a device' });
      return picked && { device: picked.device, automatic: false };
    }
    const refresh = await vscode.window.showWarningMessage('No ready ' + target + ' device.', {
      modal: true, detail: [...unavailable, deviceHelp(target)].join('\n'),
    }, 'Refresh Devices');
    if (!refresh) return;
  }
}

async function reveal(folder: vscode.Uri): Promise<void> {
  if (!await isDirectory(folder)) throw new Error('No artifacts found. Run HuxerUI: Package first.');
  await vscode.commands.executeCommand('revealInExplorer', folder);
}

export function activate(context: vscode.ExtensionContext): void {
  const store = new ProjectStore(context.workspaceState);
  const sdks = new SdkSelection(context.globalState, context.globalStorageUri.fsPath);
  const tasks = new HuxerTasks(sdks, store, context.globalState);
  const index = new ResourceIndex();
  context.subscriptions.push(index, store.onRefresh(() => index.clear()));
  const live = new LivePreviews(sdks, tasks, index, store, vscode.Uri.joinPath(context.extensionUri, 'media', 'preview'));
  previews = live;
  registerPreviewLenses(context, store, (project, target) => live.open(project, target));
  context.subscriptions.push(store, sdks, tasks, live, vscode.tasks.registerTaskProvider('huxerui', tasks));
  registerIntelliSense(context, sdks, store, tasks);
  registerEditorFeatures(context, store, index);
  registerMobileDebug(context);

  const artifacts = new Map<string, vscode.Uri>();
  context.subscriptions.push(tasks.onStatus(async event => {
    if (!event.artifacts) return;
    const folder = await isDirectory(event.artifacts) ? event.artifacts : vscode.Uri.joinPath(event.artifacts, '..');
    artifacts.set(event.root.toString(), folder);
    const open = await vscode.window.showInformationMessage('Package ready · ' + folder.fsPath, 'Open Artifacts');
    if (open) await reveal(folder).catch(error => vscode.window.showErrorMessage(String(error)));
  }));

  function stops(root: string) {
    const options: { label: string; stop: () => void | Promise<void> }[] = [];
    if (tasks.runningProjects().includes(root)) options.push({ label: 'Stop Task', stop: () => tasks.stop(root) });
    if (debugging().includes(root)) options.push({ label: 'Stop Debugging', stop: async () => {
      await stopDesktopDebug(root);
      await stopMobileDebug(root);
    } });
    if (live.has(root)) options.push({ label: 'Close Preview', stop: () => live.close(root) });
    return options;
  }

  async function stop(project?: Project): Promise<void> {
    const roots = project ? [project.root.toString()] : [...new Set([
      ...tasks.runningProjects(), ...debugging(), ...live.roots(),
    ])];
    const choices = roots.flatMap(root => stops(root).map(item => ({ ...item, detail: vscode.Uri.parse(root).fsPath })));
    if (!choices.length) {
      void vscode.window.showInformationMessage('No active HuxerUI session. Close detached apps in their own window.');
      return;
    }
    const choice = choices.length === 1 ? choices[0] : await vscode.window.showQuickPick(choices, {
      placeHolder: 'Choose the HuxerUI session to stop',
    });
    await choice?.stop();
  }

  async function run(project: Project, action: string): Promise<void> {
    const key = project.root.toString();
    if (action === 'stop') return stop(project);
    if (action === 'preview') return live.open(project);
    if (action === 'artifacts') return reveal(artifacts.get(key) ?? vscode.Uri.joinPath(project.preview ?? project.root, 'dist'));
    const prefs = readPreferences(context.globalState, project);
    const target = prefs.target;
    if (action === 'debug') return debugProject(project, { target });
    const operation = actions.find(item => item === action);
    if ((!operation && action !== 'setup') || !canRun(project, operation ?? 'build')) {
      throw new Error('This operation is unavailable for the selected project and host.');
    }
    const sdk = await tasks.selectSdk(project);
    if (!sdk && project.buildSystem === 'cmake') return;
    if (action === 'doctor' && sdk && (target ?? hostTarget)) {
      if (!await showEnvironment(project, sdk, (target ?? hostTarget)!)) return;
      action = 'setup';
    }
    if (action === 'setup') {
      if (!sdk || !target) throw new Error('Select a current HuxerUI CLI and a supported target.');
      if (await prepareToolchain(tasks, project, sdk, { target, operation: 'run' }, true)) {
        const ready = !isMobile(target) || (await readyDevices(sdk, project, target)).length > 0;
        void vscode.window.showInformationMessage('Toolchain ready.' + (ready ? '' : ' No connected device is ready.'));
      }
      return;
    }
    if (!operation) return;
    const options = defaults(context.globalState, project, operation);
    if (operation === 'package' && target === 'windows' && project.buildSystem === 'cmake' && options.configuration === 'debug') {
      const choice = await vscode.window.showWarningMessage(
        'The Windows Debug runtime cannot be redistributed. Use Release for this package?', 'Package Release');
      if (!choice) return;
      options.configuration = 'release';
    }
    if (sdk && target && operation !== 'doctor') {
      const mode = toolchainOperation(operation);
      const follow = target === 'android' && operation === 'build' && prefs.abiByTarget?.android === 'device';
      if (!selectableAbis(sdk.type === 'source')[target]) options.abis = undefined;
      if (!await prepareToolchain(tasks, project, sdk, { target, operation: follow ? 'run' : mode, abis: options.abis })) return;
      if (isMobile(target) && (mode === 'run' || follow || options.device)) {
        const selected = await chooseDevice(sdk, project, target, prefs.devices?.[target]);
        if (!selected) return;
        if (target === 'ios' && selected.device.kind === 'physical' && options.abis?.some(abi => abi !== 'arm64')) {
          throw new Error('Choose arm64 or Auto for a physical iOS device.');
        }
        options.device = target === 'ios' && selected.automatic ? undefined : selected.device.id;
        if (target === 'android') options.abis = androidDeviceAbis(selected.device, options.abis, follow);
        if (!await prepareToolchain(tasks, project, sdk, {
          target, operation: mode, device: options.device, abis: options.abis,
        })) return;
      }
    }
    await vscode.tasks.executeTask(tasks.makeTask(project, options, { sdk }));
  }

  const sidebar = registerSidebar(context, sdks, tasks, store, run, root => stops(root).map(item => item.label));
  registerDebugConfigurations(context, sdks, tasks, store, () => sidebar.updateSessions());
  context.subscriptions.push(live.onChange(() => sidebar.updateSessions()));

  function command(id: string, handler: () => Promise<void>): void {
    context.subscriptions.push(vscode.commands.registerCommand('huxerui.' + id, async () => {
      try {
        if (!vscode.workspace.isTrusted) throw new Error('Trust this workspace before running a HuxerUI command.');
        await handler();
      } catch (error) {
        void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
      }
    }));
  }

  for (const action of [...actions, 'setup', 'debug', 'preview', 'openArtifacts']) {
    command(action, async () => {
      const project = await store.select();
      if (project) await run(project, action === 'openArtifacts' ? 'artifacts' : action);
    });
  }
  command('create', () => sidebar.createForm());
  command('exportCompileCommands', async () => {
    const project = await store.select();
    if (!project) return;
    if (project.buildSystem !== 'cmake') throw new Error('Select a CMake project to export compiler commands.');
    const { commands } = await compilationDatabase(project, sdks, context.globalState);
    if (!commands.length) throw new Error('Build the selected target with compile_commands.json enabled first.');
    const output = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.joinPath(project.root, 'compile_commands.json'),
      filters: { 'Compilation database': ['json'] }, saveLabel: 'Export Compilation Database',
    });
    if (output) await vscode.workspace.fs.writeFile(output, Buffer.from(JSON.stringify(commands, null, 2) + '\n'));
  });
  command('selectSdk', async () => {
    await store.all();
    const sdk = await sdks.select(store.active?.root);
    if (sdk) void vscode.window.showInformationMessage('Selected HuxerUI SDK at ' + sdk.root);
  });
  command('rebuildSourceCli', async () => {
    const project = await store.select();
    if (!project) return;
    const sdk = await sdks.rebuildSourceCli(project.root);
    void vscode.window.showInformationMessage('Rebuilt the HuxerUI CLI from ' + sdk.root + '.');
  });
  command('stop', () => stop());
}

export async function deactivate(): Promise<void> {
  await Promise.all([previews?.dispose(), disposeMobileDebug()]);
}
