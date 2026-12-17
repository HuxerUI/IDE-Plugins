import { ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { readAbis } from './abi';
import { androidDeviceAbis, readyDevices } from './devices';
import { Diagnostics } from './diagnostics';
import { canBuild, hostTarget, inspectProjects, isTarget, Project, ProjectStore, Target } from './projects';
import { windowsPackageEnvironment } from './sourceSdk';
import { defaults, isOptimization, isLto } from './preferences';
import { Sdk, sdkCommand, sdkEnvironment, SdkSelection } from './sdk';
import { IosSigningOptions, iosSigningArguments, isPackageFormat, PackageFormat } from './signing';

export const actions = ['doctor', 'build', 'run', 'watch', 'package'] as const;
export type Action = typeof actions[number];
export type Configuration = 'debug' | 'release';
export type Optimization = 'default' | 'size' | 'minsize';
export type Lto = 'on' | 'off';

const labels: Record<Action, string> = {
  doctor: 'Diagnose Environment',
  build: 'Build',
  run: 'Run',
  watch: 'Run with Watch',
  package: 'Package',
};

export interface RunOptions extends IosSigningOptions {
  action: Action;
  target?: Target;
  configuration?: Configuration;
  device?: string;
  abis?: string[];
  optimization?: Optimization;
  lto?: Lto;
  format?: PackageFormat;
}

export interface Invocation {
  executable: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}

interface ToolchainTask {
  project: string;
  execution?: vscode.TaskExecution;
  cancelled: boolean;
}

function isAction(action: unknown): action is Action {
  return typeof action === 'string' && (actions as readonly string[]).includes(action);
}

export function canRun(project: Project, action: Action): boolean {
  if (action === 'doctor') {
    return true;
  }
  if (project.buildSystem === 'mcpp' && !project.platforms.length) {
    return action === 'build' || (action === 'run' && project.runnable);
  }
  return project.platforms.some(canBuild);
}

interface Definition extends vscode.TaskDefinition, RunOptions {
  type: 'huxerui';
  project: string;
  buildSystem: Project['buildSystem'];
}

interface TaskOverrides {
  sdk?: Sdk;
  definition?: vscode.TaskDefinition;
  name?: string;
  completed?: (code: number) => void;
}

export async function supportsMcpp(sdk: Sdk): Promise<boolean> {
  return /build \[platform-list\].*--build-system cmake\|mcpp/.test(await sdkCommand(sdk, ['--help'], sdk.root));
}

export function invocationFor(project: Project, options: RunOptions, sdk?: Sdk): Invocation {
  const { action, target, device, abis, optimization, lto, team, signIdentity, provisioningProfile, exportOptions } = options;
  const configuration = options.configuration ?? (action === 'package' ? 'release' : 'debug');
  const cwd = (project.preview ?? project.root).fsPath;
  if (!canRun(project, action)) {
    throw new Error('This action is unavailable for the selected project. Check its enabled targets and build system.');
  }
  if (project.buildSystem === 'mcpp' && (!sdk || !project.platforms.length)) {
    if (action === 'watch' || action === 'package' || (target && target !== hostTarget)) {
      throw new Error('Use a current HuxerUI CLI and a platform-enabled mcpp app for this operation.');
    }
    // mcpp resolves the framework dependency through the project's manifest and lockfile.
    const args = action === 'doctor' ? ['--version'] : [action];
    if (action !== 'doctor' && configuration === 'release') {
      args.push('--release');
    }
    return { executable: 'mcpp', args, cwd, env: process.env };
  }
  if (!sdk) {
    throw new Error('Choose an SDK before running a CMake project.');
  }
  const executable = sdk.cli;
  const env = sdkEnvironment(sdk);
  if (project.buildSystem === 'cmake') env.CMAKE_EXPORT_COMPILE_COMMANDS ??= 'ON';
  if (action === 'doctor') {
    const args = target ? ['doctor', target] : ['doctor'];
    if (project.buildSystem === 'cmake') args.push('--sdk', sdk.root);
    return { executable, args, cwd, env };
  }
  if (!target || !canBuild(target) || !project.platforms.includes(target)) {
    throw new Error('Select a project target supported by this execution host.');
  }
  if (device && target !== 'android' && target !== 'ios') {
    throw new Error('Device selection is available for Android and iOS targets.');
  }
  const args = [action === 'watch' ? 'run' : action, target, '--config', configuration];
  if (project.buildSystem === 'cmake') args.push('--sdk', sdk.root);
  else args.push('--build-system', 'mcpp');
  if (action === 'watch') {
    args.push('--watch');
  }
  if (device) {
    args.push('--device', device);
  }
  if (abis?.length) {
    if (!readAbis(target, abis)) {
      throw new Error('Choose a supported ABI for ' + target + '.');
    }
    if (target === 'linux' && (action === 'run' || action === 'watch') && abis.length > 1) {
      throw new Error('Choose one ABI to run a Linux application.');
    }
    args.push('--abi', abis.join(','));
  }
  if (optimization) {
    args.push('--optimization', optimization);
  }
  if (lto) {
    args.push('--lto', lto);
  }
  args.push(...iosSigningArguments({
    action, target, format: options.format, team, signIdentity, provisioningProfile, exportOptions,
  }));
  return { executable, args, cwd, env };
}

export function openIosInvocation(
  project: Project,
  options: Pick<IosSigningOptions, 'team' | 'signIdentity' | 'provisioningProfile'>,
  sdk: Sdk,
): Invocation {
  if (!project.platforms.includes('ios') || !canBuild('ios')) {
    throw new Error('Open in Xcode is available for iOS projects on macOS.');
  }
  const args = ['open', 'ios'];
  if (project.buildSystem === 'cmake') args.push('--sdk', sdk.root);
  else args.push('--build-system', 'mcpp');
  if (options.team) args.push('--team', options.team);
  if (options.provisioningProfile) {
    if (options.signIdentity) args.push('--sign-identity', options.signIdentity);
    args.push('--provisioning-profile', options.provisioningProfile);
  }
  return {
    executable: sdk.cli,
    args,
    cwd: (project.preview ?? project.root).fsPath,
    env: sdkEnvironment(sdk),
  };
}

class CommandTerminal implements vscode.Pseudoterminal {
  private readonly writes = new vscode.EventEmitter<string>();
  private readonly closes = new vscode.EventEmitter<number>();
  readonly onDidWrite = this.writes.event;
  readonly onDidClose = this.closes.event;

  private child?: ChildProcess;
  private stopped = false;
  private finished = false;
  private timers: NodeJS.Timeout[] = [];

  constructor(
    private readonly claim: () => boolean,
    private readonly prepare: () => Promise<Invocation>,
    private readonly outputLine: (line: string) => void,
    private readonly completed: (code: number) => void,
  ) {}

  open(): void {
    if (!vscode.workspace.isTrusted) {
      this.fail('Trust this workspace before running HuxerUI tasks.');
      return;
    }
    if (!this.claim()) {
      this.fail('A HuxerUI task is already running for this project. Stop it before starting another.');
      return;
    }
    void this.prepare().then(invocation => {
      if (!this.finished) {
        this.start(invocation);
      }
    }).catch(error => this.fail(error instanceof Error ? error.message : String(error)));
  }

  private start({ executable, args, cwd, env }: Invocation): void {
    this.write('Working directory: ' + cwd + '\n');
    this.write('> ' + [executable, ...args].map(arg => /\s/.test(arg) ? JSON.stringify(arg) : arg).join(' ') + '\n');
    // A separate POSIX process group lets Stop signal the CLI and its build tools together.
    const child = spawn(executable, args, {
      cwd, env, detached: process.platform !== 'win32', windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.child = child;
    // Buffer each stream separately so a diagnostic split across chunks is parsed as one line.
    const flush = [child.stdout, child.stderr].map(stream => {
      let pending = '';
      stream.setEncoding('utf8').on('data', (chunk: string) => {
        pending += chunk;
        const lines = pending.split('\n');
        pending = lines.pop() ?? '';
        for (const line of lines) {
          this.write(line + '\n');
          this.outputLine(line);
        }
      });
      return () => {
        if (pending) {
          this.write(pending + '\n');
          this.outputLine(pending);
        }
      };
    });
    child.once('error', error => this.fail(error.message));
    child.once('close', (code, signal) => {
      flush.forEach(writePending => writePending());
      this.finish(code ?? (signal ? 130 : 1));
    });
  }

  handleInput(data: string): void {
    if (data === '\x03') {
      this.close();
    }
  }

  close(): void {
    if (this.stopped || this.finished) {
      return;
    }
    this.stopped = true;
    const child = this.child;
    const pid = child?.pid;
    if (!child || !pid) {
      this.finish(130);
      return;
    }

    this.write('Stopping HuxerUI task…\n');
    if (process.platform === 'win32') {
      const taskkill = spawn('taskkill.exe', ['/pid', String(pid), '/t', '/f'], {
        windowsHide: true, stdio: 'ignore',
      });
      taskkill.once('error', () => child.kill());
      taskkill.once('close', code => {
        if (code !== 0 && !this.finished) {
          child.kill();
        }
      });
      return;
    }
    const signalGroup = (signal: NodeJS.Signals) => {
      try {
        process.kill(-pid, signal);
      } catch {
        child.kill(signal);
      }
    };
    // Let the watch CLI stop its app and remove its staging directory before escalating.
    signalGroup('SIGINT');
    this.timers = [
      setTimeout(() => signalGroup('SIGTERM'), 2_000),
      setTimeout(() => signalGroup('SIGKILL'), 5_000),
    ];
  }

  private write(text: string): void {
    this.writes.fire(text.replace(/\r?\n/g, '\r\n'));
  }

  private fail(message: string): void {
    this.write('HuxerUI: ' + message + '\n');
    this.finish(1);
  }

  private finish(code: number): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    this.timers.forEach(timer => clearTimeout(timer));
    this.completed(this.stopped ? 130 : code);
    this.closes.fire(code);
    this.writes.dispose();
    this.closes.dispose();
  }
}

export class HuxerTasks implements vscode.TaskProvider, vscode.Disposable {
  private readonly active = new Map<string, CommandTerminal>();
  private readonly diagnostics = new Diagnostics();
  private readonly previewDiagnostics = new Diagnostics();
  private readonly previewTasks = new Map<string, CommandTerminal>();
  private readonly status = new vscode.EventEmitter<{ root: vscode.Uri; message: string; error?: boolean; artifacts?: vscode.Uri }>();
  readonly onStatus = this.status.event;
  private toolchainTask?: ToolchainTask;

  constructor(private readonly sdkSelection: SdkSelection, private readonly store: ProjectStore,
              private readonly state: vscode.Memento) {}

  async selectSdk(project: Project, prompt = true): Promise<Sdk | undefined> {
    if (project.buildSystem === 'cmake') return this.sdkSelection.resolve(project.root, prompt);
    if (!project.platforms.length) return;
    const sdk = await this.sdkSelection.resolve(project.root, false).catch(() => undefined);
    return sdk && await supportsMcpp(sdk) ? sdk : undefined;
  }

  async provideTasks(): Promise<vscode.Task[]> {
    if (!vscode.workspace.isTrusted) {
      return [];
    }
    const projects = await this.store.all();
    return projects.flatMap(project => actions.filter(action => canRun(project, action)).flatMap(action => {
      const options = defaults(this.state, project, action);
      const target = options.target;
      if (project.buildSystem === 'cmake' && action !== 'doctor' && !target) {
        return [];
      }
      return [this.makeTask(project, options)];
    }));
  }

  async resolveTask(task: vscode.Task): Promise<vscode.Task | undefined> {
    const folder = task.scope;
    const value = task.definition as Partial<Definition>;
    if (!vscode.workspace.isTrusted || !folder || typeof folder === 'number' || !isAction(value.action)) {
      return undefined;
    }
    await this.store.all();
    const current = this.store.active;
    const projectPath = value.project ?? (current?.folder.uri.toString() === folder.uri.toString()
      ? path.relative(folder.uri.fsPath, current.root.fsPath) : '.');
    if (typeof projectPath !== 'string' || path.isAbsolute(projectPath) ||
        projectPath.split(/[\\/]/).includes('..')) {
      return undefined;
    }
    const root = vscode.Uri.joinPath(folder.uri, projectPath);
    const projects = await inspectProjects(folder, root);
    const system = value.buildSystem ?? (current?.root.toString() === root.toString() ? current.buildSystem : undefined);
    const project = projects.find(project => !system || project.buildSystem === system);
    if (!project || (value.target && !isTarget(value.target)) ||
        (value.configuration && value.configuration !== 'debug' && value.configuration !== 'release')) {
      return undefined;
    }
    if (value.format !== undefined && !isPackageFormat(value.format)) {
      return undefined;
    }
    const preferred = defaults(this.state, project, value.action, value.target, value.format);
    const target = value.target ?? preferred.target;
    const abis = readAbis(target, value.abis);
    if (value.abis !== undefined && !abis) {
      return undefined;
    }
    const format = value.format ?? preferred.format;
    const explicitTeam = typeof value.team === 'string' ? value.team.trim() : undefined;
    const explicitProfile = typeof value.provisioningProfile === 'string' ? value.provisioningProfile.trim() : undefined;
    const explicitIdentity = typeof value.signIdentity === 'string' ? value.signIdentity.trim() : undefined;
    const explicitExport = typeof value.exportOptions === 'string' ? value.exportOptions.trim() : undefined;
    const team = explicitTeam !== undefined ? (explicitTeam || undefined) : preferred.team;
    const teamOverridden = Boolean(explicitTeam && explicitTeam !== preferred.team);
    const provisioningProfile = explicitProfile !== undefined
      ? (explicitProfile || undefined)
      : (teamOverridden ? undefined : preferred.provisioningProfile);
    const signIdentity = !provisioningProfile
      ? (explicitIdentity || undefined)
      : (explicitIdentity !== undefined
          ? (explicitIdentity || undefined)
          : ((explicitProfile !== undefined || teamOverridden) ? undefined : preferred.signIdentity));
    const exportOptions = explicitExport !== undefined ? (explicitExport || undefined) : preferred.exportOptions;
    return this.makeTask(project, {
      action: value.action,
      target,
      configuration: value.configuration ?? preferred.configuration,
      device: typeof value.device === 'string' ? value.device : preferred.device,
      abis: abis ?? preferred.abis,
      optimization: isOptimization(value.optimization) ? value.optimization : preferred.optimization,
      lto: isLto(value.lto) ? value.lto : preferred.lto,
      format,
      team,
      signIdentity,
      provisioningProfile,
      exportOptions,
    }, { definition: task.definition, name: task.name });
  }

  makeTask(project: Project, options: RunOptions,
           { sdk, definition, name, completed }: TaskOverrides = {}): vscode.Task {
    const taskDefinition: Definition = {
      type: 'huxerui',
      action: options.action,
      project: path.relative(project.folder.uri.fsPath, project.root.fsPath).split(path.sep).join('/') || '.',
      buildSystem: project.buildSystem,
    };
    if (options.target) {
      taskDefinition.target = options.target;
    }
    if (options.configuration) {
      taskDefinition.configuration = options.configuration;
    }
    if (options.device) {
      taskDefinition.device = options.device;
    }
    if (options.abis?.length) {
      taskDefinition.abis = options.abis;
    }
    if (options.optimization) {
      taskDefinition.optimization = options.optimization;
    }
    if (options.lto) {
      taskDefinition.lto = options.lto;
    }
    if (options.format) taskDefinition.format = options.format;
    if (options.team) taskDefinition.team = options.team;
    if (options.signIdentity) taskDefinition.signIdentity = options.signIdentity;
    if (options.provisioningProfile) taskDefinition.provisioningProfile = options.provisioningProfile;
    if (options.exportOptions) taskDefinition.exportOptions = options.exportOptions;
    const label = labels[options.action] + (project.preview && options.action !== 'doctor' ? ' Preview' : '');
    const targetLabel = options.target ? ' (' + options.target + ')' : '';
    const task = new vscode.Task(definition ?? taskDefinition, project.folder,
      name ?? label + targetLabel + ' · ' + path.basename(project.root.fsPath) + ' · ' + project.buildSystem, 'HuxerUI', new vscode.CustomExecution(async () =>
        this.terminal(project.root, async () => {
          // Tasks discovered by VS Code resolve the project's current SDK when they start.
          const selected = sdk ?? await this.selectSdk(project, false);
          if (!sdk && selected && options.target === 'android' && (options.action === 'run' || options.action === 'watch')) {
            const devices = await readyDevices(selected, project, 'android');
            const device = options.device ? devices.find(item => item.id === options.device)
              : devices.length === 1 ? devices[0] : undefined;
            if (device) {
              return invocationFor(project, { ...options, device: device.id, abis: androidDeviceAbis(device, options.abis) }, selected);
            }
          }
          const invocation = invocationFor(project, options, selected);
          if (options.target === 'windows' && options.action === 'package' && project.buildSystem === 'cmake' && selected) {
            if (options.configuration === 'debug') {
              throw new Error('Windows cannot redistribute the Debug VC++ runtime. Package with Release.');
            }
            // The installer generates a second app.json. Keep it out of the CLI's normal run directory.
            if (!options.abis?.length && process.arch === 'x64' && (await sdkCommand(selected, ['--help'], selected.root)).includes('--abi')) {
              invocation.args.push('--abi', 'x86_64');
            }
            await windowsPackageEnvironment(invocation.env);
          }
          return invocation;
        }, options.action, completed, project.preview, undefined, options.target)));
    if (options.action === 'build') {
      task.group = vscode.TaskGroup.Build;
    }
    return task;
  }

  async create(folder: vscode.WorkspaceFolder | undefined, root: vscode.Uri,
               invocation: Invocation): Promise<number> {
    return this.executeAndWait(completed => new vscode.Task({ type: 'huxerui-create', path: root.toString() },
      folder ?? vscode.TaskScope.Global, 'Create Project', 'HuxerUI',
      new vscode.CustomExecution(async () => this.terminal(root, async () => invocation, undefined, completed))));
  }

  async buildForDebug(project: Project, sdk: Sdk, target: Target,
                      options: Pick<RunOptions, 'device' | 'abis' | 'lto'> = {}, signal?: AbortSignal): Promise<number> {
    const android = target === 'android';
    return this.executeAndWait(completed => this.makeTask(
      project, { ...options, action: android ? 'run' : 'build', target, configuration: 'debug' }, {
        sdk,
        definition: { type: 'huxerui-debug-build', project: project.root.toString() },
        name: (android ? 'Build and Deploy for Debugging' : 'Build for Debugging') + ' (' + target + ')',
        completed,
      },
    ), signal);
  }

  async buildForPreview(project: Project, invocation: Invocation, signal: AbortSignal,
                        onOutput: (line: string) => void): Promise<number> {
    return this.executeAndWait(completed => {
      const task = new vscode.Task({ type: 'huxerui-preview-build', project: project.root.toString() },
        project.folder, 'Build Live Preview', 'HuxerUI', new vscode.CustomExecution(async () =>
          this.terminal(project.root, async () => invocation, 'build', completed, project.preview, onOutput)));
      task.presentationOptions = {
        reveal: vscode.TaskRevealKind.Silent, focus: false, panel: vscode.TaskPanelKind.Dedicated,
      };
      return task;
    }, signal);
  }

  private async executeAndWait(makeTask: (completed: (code: number) => void) => vscode.Task,
                               signal?: AbortSignal): Promise<number> {
    if (signal?.aborted) {
      return 130;
    }
    let completed: (code: number) => void = () => {};
    const result = new Promise<number>(resolve => { completed = resolve; });
    const execution = await vscode.tasks.executeTask(makeTask(completed));
    const cancel = () => execution.terminate();
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) {
      cancel();
    }
    try {
      return await result;
    } finally {
      signal?.removeEventListener('abort', cancel);
    }
  }

  async installToolchain(project: Project, invocation: Invocation, target: Target,
                         confirm: () => Promise<boolean>): Promise<number | undefined> {
    const key = project.root.toString();
    if (this.toolchainTask) {
      throw new Error('Finish the current HuxerUI toolchain installation before starting another.');
    }
    if (this.active.has(key)) {
      throw new Error('Stop the active HuxerUI task before installing tools for this project.');
    }

    const request: ToolchainTask = { project: key, cancelled: false };
    this.toolchainTask = request;
    this.status.fire({ root: project.root, message: 'Preparing toolchain…' });
    const subscriptions: vscode.Disposable[] = [];
    try {
      if (!await confirm() || request.cancelled) {
        return undefined;
      }
      const id = randomUUID();
      const { executable, args, cwd, env } = invocation;
      const environment = Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] =>
        entry[1] !== undefined));
      const task = new vscode.Task({ type: 'huxerui-toolchain-setup', id }, project.folder,
        'Set Up Toolchain (' + target + ')', 'HuxerUI', new vscode.ProcessExecution(executable, args, { cwd, env: environment }));
      task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, focus: true, panel: vscode.TaskPanelKind.Dedicated };

      const matches = (execution: vscode.TaskExecution) => execution.task.definition.id === id;
      let started = false;
      const completed = new Promise<number | undefined>(resolve => {
        subscriptions.push(vscode.tasks.onDidStartTaskProcess(event => {
          if (matches(event.execution)) {
            started = true;
          }
        }), vscode.tasks.onDidEndTaskProcess(event => {
          if (matches(event.execution)) {
            resolve(event.exitCode);
          }
        }), vscode.tasks.onDidEndTask(event => {
          if (matches(event.execution) && !started) {
            resolve(undefined);
          }
        }));
      });
      request.execution = await vscode.tasks.executeTask(task);
      if (request.cancelled) {
        request.execution.terminate();
      }
      const code = await completed;
      return request.cancelled ? undefined : code;
    } finally {
      for (const subscription of subscriptions) {
        subscription.dispose();
      }
      this.toolchainTask = undefined;
      this.status.fire({ root: project.root, message: 'Toolchain setup finished.' });
    }
  }

  runningProjects(): string[] {
    const projects = Array.from(this.active.keys());
    return this.toolchainTask ? [...projects, this.toolchainTask.project] : projects;
  }

  stop(project: string): void {
    this.active.get(project)?.close();
    if (this.toolchainTask?.project === project) {
      this.toolchainTask.cancelled = true;
      this.toolchainTask.execution?.terminate();
    }
  }

  private terminal(root: vscode.Uri, prepare: () => Promise<Invocation>, action?: Action,
                   callback?: (code: number) => void, sourceRoot = root, onOutput?: (line: string) => void,
                   target?: Target): CommandTerminal {
    const id = root.toString();
    // Live Preview owns a separate CMake tree and never writes the CLI's build or dist directories.
    const active = onOutput ? this.previewTasks : this.active;
    const diagnostics = onOutput ? this.previewDiagnostics : this.diagnostics;
    const start = Date.now();
    const label = action ? labels[action] : 'Create';
    const hasBuildOutput = action !== undefined && action !== 'doctor';
    const terminal = new CommandTerminal(
      () => {
        if (active.has(id) || (!onOutput && this.toolchainTask?.project === id)) {
          return false;
        }
        active.set(id, terminal);
        if (!onOutput) this.status.fire({ root, message: label + '…' });
        if (hasBuildOutput) {
          diagnostics.clear(root);
        }
        return true;
      },
      prepare,
      line => {
        onOutput?.(line);
        // A watch session keeps its terminal open between builds. Clear stale Problems on each new build.
        if (action === 'watch' && /^Building \S+ \((debug|release)\)/.test(line)) {
          diagnostics.clear(root);
        }
        if (hasBuildOutput) {
          diagnostics.add(root, line, sourceRoot);
        }
      },
      code => {
        if (active.get(id) === terminal) {
          active.delete(id);
          if (!onOutput) {
            const elapsed = ((Date.now() - start) / 1000).toFixed(1);
            const result = code === 130 ? 'stopped' : code ? 'failed' : 'succeeded';
            const artifacts = !code && action === 'package' && target ? vscode.Uri.joinPath(sourceRoot, 'dist', target) : undefined;
            this.status.fire({ root, message: label + ' ' + result + ' · ' + elapsed + 's',
              error: !!code && code !== 130, artifacts });
          }
        } else if (!onOutput) {
          this.status.fire({ root, message: 'A task is already running in this project.', error: true });
        }
        callback?.(code);
      },
    );
    return terminal;
  }

  dispose(): void {
    for (const project of this.runningProjects()) {
      this.stop(project);
    }
    for (const task of this.previewTasks.values()) task.close();
    this.previewDiagnostics.dispose();
    this.status.dispose();
    this.diagnostics.dispose();
  }
}
