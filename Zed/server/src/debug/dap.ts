import { ChildProcessWithoutNullStreams, execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import { createConnection, createServer, Server, Socket } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { SourceFiles } from '../core/generated';
import { debugTargets, DesktopTarget, discoverProjects, hostTarget, inspectProjects, isMobile, isTarget, MobileTarget, Project, Target } from '../core/projects';
import { Device, readyDevices, resolveSdk, Sdk, sdkEnvironment, targetAbis } from '../core/sdk';
import { ContentLengthReader, encodeContentLengthMessage } from '../core/util';

const execFileAsync = promisify(execFile);

interface DapMessage {
  seq: number;
  type: 'request' | 'response' | 'event';
  command?: string;
  request_seq?: number;
  success?: boolean;
  message?: string;
  event?: string;
  arguments?: Record<string, unknown>;
  body?: Record<string, unknown>;
}

interface HuxerDebugArguments {
  request?: 'launch' | 'attach';
  target?: Target;
  project?: string;
  sdk?: string;
  sdkVersion?: string;
  device?: string;
  abis?: string[];
  args?: string[];
  adapter?: string;
  program?: string;
  cwd?: string;
  pid?: number;
  stopOnEntry?: boolean;
}

interface NativeAdapterCommand {
  kind: 'lldb-dap' | 'codelldb' | 'gdb';
  command: string;
  args: string[];
}

type ToolRunner = (args: string[], options?: { timeout?: number; finishOnCancel?: boolean; input?: string }) => Promise<string>;

function makeTool(executable: string, cwd: string, env: NodeJS.ProcessEnv, signal: AbortSignal, prefix: string[] = []): ToolRunner {
  return async (args, { timeout = 15_000, finishOnCancel, input } = {}) => {
    const result = execFileAsync(executable, [...prefix, ...args], {
      cwd,
      env,
      timeout,
      signal: finishOnCancel ? undefined : signal,
      windowsHide: true,
    });
    try {
      if (input) {
        const upload = pipeline(createReadStream(input), result.child.stdin!, { signal });
        await Promise.all([upload, result]);
      }
      return (await result).stdout.trim();
    } catch (error) {
      if (input) result.child.kill();
      const failure = error as { stderr?: string; stdout?: string; message?: string };
      throw new Error(
        `${[path.basename(executable), ...args].join(' ')}: ` +
        (failure.stderr?.trim() || failure.stdout?.trim() || failure.message || String(error)),
      );
    }
  };
}

function cacheValue(cache: string, key: string): string | undefined {
  return new RegExp('^' + key + ':[^=]+=(.*)$', 'm').exec(cache)?.[1];
}

function quoteLldb(value: string): string {
  return '"' + value.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"';
}

export function fnv1a64Hex(input: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const byte of Buffer.from(input, 'utf8')) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, '0');
}

async function isExecutable(filePath: string): Promise<boolean> {
  try {
    if (!(await fs.stat(filePath)).isFile()) return false;
    await fs.access(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function findInPath(names: string[], env: NodeJS.ProcessEnv): Promise<string | undefined> {
  const pathKey = Object.keys(env).find(key => key.toUpperCase() === 'PATH') ?? 'PATH';
  const dirs = (env[pathKey] ?? '').split(path.delimiter).filter(path.isAbsolute);
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const name of names) {
    for (const dir of dirs) {
      for (const ext of exts) {
        const candidate = path.join(dir, name.endsWith(ext) ? name : name + ext);
        if (await isExecutable(candidate)) return candidate;
      }
    }
  }
  return undefined;
}

export async function findNativeDebugAdapter(
  explicit: string | undefined,
  target: Exclude<Target, 'web'>,
  env: NodeJS.ProcessEnv,
): Promise<NativeAdapterCommand> {
  if (explicit) {
    const base = path.basename(explicit).toLowerCase();
    if (base.includes('gdb')) {
      return { kind: 'gdb', command: explicit, args: ['--interpreter=dap'] };
    }
    if (base.includes('codelldb')) {
      return { kind: 'codelldb', command: explicit, args: [] };
    }
    return { kind: 'lldb-dap', command: explicit, args: [] };
  }

  // Prefer lldb-dap / lldb-vscode (ships with Xcode & LLVM, natively supports macOS, Linux, Windows, iOS & Android).
  const lldbDap = await findInPath(['lldb-dap', 'lldb-vscode'], env);
  if (lldbDap) {
    return { kind: 'lldb-dap', command: lldbDap, args: [] };
  }
  if (process.platform === 'darwin') {
    const xcrunLldbDap = await execFileAsync('xcrun', ['--find', 'lldb-dap'], { timeout: 5_000 })
      .then(result => result.stdout.trim())
      .catch(() => '');
    if (xcrunLldbDap && await isExecutable(xcrunLldbDap)) {
      return { kind: 'lldb-dap', command: xcrunLldbDap, args: [] };
    }
  }
  const codelldb = await findInPath(['codelldb'], env);
  if (codelldb) {
    return { kind: 'codelldb', command: codelldb, args: [] };
  }
  if (target === 'linux' || target === 'windows') {
    const gdb = await findInPath(['gdb'], env);
    if (gdb) {
      return { kind: 'gdb', command: gdb, args: ['--interpreter=dap'] };
    }
  }
  throw new Error(
    `No native DAP debugger found for ${target}. Install lldb-dap (Xcode / LLVM), codelldb, or gdb, or set "adapter" in debug.json.`,
  );
}

async function findDesktopDebugApp(projectRoot: string, sdkRoot: string, target: DesktopTarget): Promise<{
  program: string;
  name: string;
  sourceDirectory: string;
  realProjectRoot: string;
  directory: string;
}> {
  const [realProjectRoot, realSdkRoot] = await Promise.all([fs.realpath(projectRoot), fs.realpath(sdkRoot)]);
  const buildRoot = path.join(projectRoot, '.huxerui', 'build');
  const builds = await fs.readdir(buildRoot, { withFileTypes: true }).catch(() => []);
  const matching: { directory: string; sourceDirectory: string }[] = [];

  for (const entry of builds.filter(item => item.isDirectory() && item.name.startsWith('home-'))) {
    const directory = path.join(buildRoot, entry.name, target, 'debug');
    const cache = await fs.readFile(path.join(directory, 'CMakeCache.txt'), 'utf8').catch(() => '');
    const sourceDirectory = cacheValue(cache, 'CMAKE_HOME_DIRECTORY');
    const sdkDirectory = cacheValue(cache, 'HUXERUI_HOME');
    if (sourceDirectory && sdkDirectory && cacheValue(cache, 'CMAKE_BUILD_TYPE') === 'Debug') {
      const [source, sdk] = await Promise.all([
        fs.realpath(sourceDirectory).catch(() => undefined),
        fs.realpath(sdkDirectory).catch(() => undefined),
      ]);
      if (source === realProjectRoot && sdk === realSdkRoot) {
        matching.push({ directory, sourceDirectory });
      }
    }
  }
  if (matching.length !== 1) {
    throw new Error(
      matching.length
        ? 'Multiple Debug build directories match this project and SDK. Keep one matching build directory.'
        : 'Could not find a Debug build directory for the selected project and SDK.',
    );
  }

  const { directory, sourceDirectory } = matching[0];
  const integration = path.join(directory, 'huxerui-integration');
  const entries = await fs.readdir(integration, { withFileTypes: true }).catch(() => []);
  const plans = await Promise.all(
    entries.filter(item => item.isDirectory()).map(async item =>
      fs.readFile(path.join(integration, item.name, 'Debug', 'app.json'), 'utf8').catch(() => undefined)),
  );
  const available = plans.filter((raw): raw is string => {
    if (!raw) return false;
    const { target: planTarget, artifact } = JSON.parse(raw);
    return !(typeof planTarget === 'string' && planTarget.endsWith('_installer') && /-Installer\.exe$/i.test(artifact) &&
      entries.some(item => item.name === planTarget.slice(0, -'_installer'.length)));
  });
  if (available.length !== 1) {
    throw new Error(
      available.length
        ? 'The Debug build produced more than one HuxerUI application plan.'
        : 'The Debug build did not produce a HuxerUI application plan.',
    );
  }

  const plan = JSON.parse(available[0]);
  if (plan?.schema !== 1 || typeof plan.artifact !== 'string' || !path.isAbsolute(plan.artifact)) {
    throw new Error('The HuxerUI application plan does not identify a Debug executable.');
  }
  const program: string = plan.artifact;
  if (!(await isExecutable(program))) {
    throw new Error(`The HuxerUI Debug executable is missing or not executable: ${program}`);
  }
  const name = typeof plan.name === 'string' && plan.name ? plan.name : path.basename(program);
  return { program, name, sourceDirectory, realProjectRoot, directory };
}

async function readMobilePlan(file: string): Promise<{ artifact: string; bundle?: string; bundleIdentifier?: string }> {
  const plan = JSON.parse(await fs.readFile(file, 'utf8').catch(() => 'null'));
  if (plan?.schema !== 1 || typeof plan.artifact !== 'string' || !path.isAbsolute(plan.artifact) ||
      !(await fs.stat(plan.artifact).then(stat => stat.isFile(), () => false))) {
    throw new Error(`The mobile Debug build did not produce a valid application plan at ${file}.`);
  }
  return plan;
}

function mobileSourceMap(source: string, canonical: string, artifact: string): Record<string, string> {
  const from = [canonical];
  for (let dir = path.dirname(artifact); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    if (path.basename(dir) === '.huxerui' ||
        path.relative(dir, artifact).startsWith(path.join('platform', 'android') + path.sep)) {
      from.push(path.basename(dir) === '.huxerui' ? path.dirname(dir) : dir);
      break;
    }
  }
  return Object.fromEntries(from.filter(root => root !== source).map(root => [root, source]));
}

async function findNdkLldbServer(ndkRoot: string, abi: string): Promise<string> {
  const prebuilt = path.join(path.resolve(ndkRoot, '../../..'), 'toolchains', 'llvm', 'prebuilt');
  const arch = abi === 'arm64-v8a' ? 'aarch64' : 'x86_64';
  for (const host of await fs.readdir(prebuilt).catch(() => [])) {
    const clang = path.join(prebuilt, host, 'lib', 'clang');
    for (const version of await fs.readdir(clang).catch(() => [])) {
      const file = path.join(clang, version, 'lib', 'linux', arch, 'lldb-server');
      if (await fs.stat(file).then(stat => stat.isFile(), () => false)) {
        return file;
      }
    }
  }
  throw new Error(`The Android NDK has no lldb-server for ${abi}.`);
}

async function waitForAndroidPid(adb: ToolRunner, packageId: string, signal: AbortSignal): Promise<string> {
  for (let attempt = 0; attempt < 30; attempt++) {
    signal.throwIfAborted();
    const pid = await adb(['shell', 'pidof', packageId], { timeout: 3_000 }).catch(() => '');
    if (/^[1-9]\d*$/.test(pid)) return pid;
    await delay(200, undefined, { signal });
  }
  throw new Error(`The Android application process did not start: ${packageId}.`);
}

function formatSourceMapEntries(sourceMap: Record<string, string>, kind: NativeAdapterCommand['kind']): Record<string, unknown> {
  const entries = Object.entries(sourceMap);
  if (!entries.length) return {};
  if (kind === 'lldb-dap') {
    return { sourceMap: entries };
  }
  return { sourceMap };
}

class HuxerDapProxy {
  private seq = 1;
  private initRequest?: DapMessage;
  private backend?: ChildProcessWithoutNullStreams;
  private backendKind?: NativeAdapterCommand['kind'];
  private backendInitialized = false;
  private pendingBackendRequests = new Map<number, (response: DapMessage) => void>();
  private queuedClientMessages: DapMessage[] = [];
  private cleanups: (() => Promise<void>)[] = [];
  private controller = new AbortController();
  private target?: Exclude<Target, 'web'>;
  private isAndroid = false;
  private restartAndroid = false;
  private androidStopRevision = 0;
  private closing = false;

  constructor(
    private readonly worktreeRoot: string,
    private readonly cliAdapterOverride?: string,
  ) {}

  start(): void {
    const reader = new ContentLengthReader(msg => {
      void this.onClientMessage(msg as DapMessage).catch(err => this.logOutput(`HuxerUI DAP error: ${err}\n`, 'stderr'));
    });
    process.stdin.on('data', chunk => reader.feed(chunk));
    process.stdin.on('end', () => void this.cleanup());
  }

  private sendToClient(message: Omit<DapMessage, 'seq'>): void {
    const full = { seq: this.seq++, ...message };
    process.stdout.write(encodeContentLengthMessage(full));
  }

  private logOutput(output: string, category: 'console' | 'stdout' | 'stderr' = 'console'): void {
    this.sendToClient({
      type: 'event',
      event: 'output',
      body: { category, output },
    });
  }

  private sendToBackend(message: DapMessage): void {
    if (!this.backend || this.backend.stdin.destroyed) return;
    this.backend.stdin.write(encodeContentLengthMessage(message));
  }

  private sendBackendRequest(command: string, args?: Record<string, unknown>): Promise<DapMessage> {
    return new Promise((resolve, reject) => {
      if (!this.backend || this.backend.stdin.destroyed) {
        reject(new Error('Native debug adapter is not running.'));
        return;
      }
      const reqSeq = 1_000_000 + this.seq++;
      this.pendingBackendRequests.set(reqSeq, resolve);
      this.sendToBackend({ seq: reqSeq, type: 'request', command, arguments: args });
    });
  }

  private async runCliBuild(sdk: Sdk, cwd: string, args: string[]): Promise<void> {
    this.logOutput(`$ ${sdk.cli} ${args.join(' ')}\n`);
    await new Promise<void>((resolve, reject) => {
      const child = spawn(sdk.cli, args, {
        cwd,
        env: sdkEnvironment(sdk),
        windowsHide: true,
      });
      const onAbort = () => child.kill();
      this.controller.signal.addEventListener('abort', onAbort, { once: true });
      child.stdout.setEncoding('utf8').on('data', chunk => this.logOutput(chunk, 'stdout'));
      child.stderr.setEncoding('utf8').on('data', chunk => this.logOutput(chunk, 'stderr'));
      child.on('error', err => {
        this.controller.signal.removeEventListener('abort', onAbort);
        reject(err);
      });
      child.on('close', code => {
        this.controller.signal.removeEventListener('abort', onAbort);
        if (code === 0) resolve();
        else reject(new Error(`HuxerUI CLI exited with code ${code}.`));
      });
    });
  }

  private async resolveProject(args: HuxerDebugArguments): Promise<Project> {
    if (args.project) {
      const candidate = path.isAbsolute(args.project)
        ? args.project
        : path.resolve(this.worktreeRoot, args.project);
      const found = (await inspectProjects(this.worktreeRoot, candidate)).find(p => p.buildSystem === 'cmake');
      if (found) return found;
      throw new Error(`No HuxerUI CMake project found at ${candidate}.`);
    }
    const all = (await discoverProjects([this.worktreeRoot])).filter(p => p.buildSystem === 'cmake');
    if (!all.length) {
      throw new Error(`No HuxerUI CMake project found under ${this.worktreeRoot}.`);
    }
    return all[0];
  }

  private async prepareDesktop(
    project: Project,
    sdk: Sdk,
    target: DesktopTarget,
    adapter: NativeAdapterCommand,
    args: HuxerDebugArguments,
  ): Promise<{ request: 'launch'; launchArgs: Record<string, unknown> }> {
    const projectDir = project.preview ?? project.root;
    await this.runCliBuild(sdk, projectDir, ['build', target, '--config', 'debug', '--sdk', sdk.root]);
    const app = await findDesktopDebugApp(projectDir, sdk.root, target);
    const sourceMap: Record<string, string> = {};
    for (const dir of [app.sourceDirectory, app.realProjectRoot]) {
      if (dir !== projectDir) sourceMap[dir] = projectDir;
    }
    Object.assign(sourceMap, await new SourceFiles(project.root).debuggerMappings(app.directory));

    const envEntries: Record<string, string> = {};
    for (const [key, value] of Object.entries(sdkEnvironment(sdk))) {
      if (value !== undefined && (key === 'HUXERUI_HOME' || key.toUpperCase() === 'PATH')) {
        envEntries[key] = value;
      }
    }

    const launchArgs: Record<string, unknown> = {
      name: `HuxerUI: ${app.name}`,
      program: app.program,
      cwd: target === 'macos' ? projectDir : path.dirname(app.program),
      args: args.args ?? [],
      stopOnEntry: Boolean(args.stopOnEntry),
      ...formatSourceMapEntries(sourceMap, adapter.kind),
    };
    if (adapter.kind === 'lldb-dap') {
      launchArgs.env = Object.entries(envEntries).map(([k, v]) => `${k}=${v}`);
    } else {
      launchArgs.env = envEntries;
    }
    return { request: 'launch', launchArgs };
  }

  private async prepareIos(
    project: Project,
    sdk: Sdk,
    adapter: NativeAdapterCommand,
    args: HuxerDebugArguments,
  ): Promise<{ request: 'attach'; launchArgs: Record<string, unknown> }> {
    const projectDir = project.preview ?? project.root;
    const devices = (await readyDevices(sdk, projectDir, 'ios')).filter(device => device.kind === 'simulator');
    if (!devices.length) {
      throw new Error('Boot an iOS simulator before starting iOS debugging.');
    }
    const device: Device | undefined = args.device
      ? devices.find(item => item.id === args.device)
      : devices[0];
    if (!device) {
      throw new Error(`Booted iOS simulator ${args.device} was not found.`);
    }

    const cliArgs = ['build', 'ios', '--config', 'debug', '--lto', 'off', '--sdk', sdk.root, '--device', device.id];
    if (args.abis?.length) cliArgs.push('--abi', args.abis.join(','));
    await this.runCliBuild(sdk, projectDir, cliArgs);

    const [canonical, home] = await Promise.all([fs.realpath(projectDir), fs.realpath(sdk.root)]);
    const variant = 'ios-simulator' + (args.abis?.length ? '-' + args.abis.join('+') : '');
    const plan = await readMobilePlan(path.join(
      projectDir, '.huxerui', 'build', 'home-' + fnv1a64Hex(home),
      variant, 'debug-no-lto', 'huxerui-integration', 'app.json',
    ));
    const { artifact, bundle, bundleIdentifier } = plan;
    if (typeof bundle !== 'string' || typeof bundleIdentifier !== 'string') {
      throw new Error('The iOS Debug build did not produce a valid simulator app bundle.');
    }

    const simctl = makeTool('xcrun', projectDir, sdkEnvironment(sdk), this.controller.signal, ['simctl']);
    this.logOutput(`Installing ${path.basename(bundle)} on ${device.label}…\n`);
    await simctl(['install', device.id, bundle], { timeout: 120_000 });
    this.cleanups.push(async () => {
      await simctl(['terminate', device.id, bundleIdentifier], { timeout: 5_000, finishOnCancel: true }).catch(() => undefined);
    });
    const output = await simctl(
      ['launch', '--terminate-running-process', '--wait-for-debugger', device.id, bundleIdentifier],
      { finishOnCancel: true },
    );
    const match = /^(.+): ([1-9]\d*)$/.exec(output);
    if (match?.[1] !== bundleIdentifier) {
      throw new Error(`Could not identify the iOS simulator process for ${bundleIdentifier}.`);
    }

    const sm = mobileSourceMap(projectDir, canonical, artifact);
    return {
      request: 'attach',
      launchArgs: {
        name: `HuxerUI: ${path.basename(bundle, '.app')} (iOS)`,
        program: artifact,
        pid: Number(match[2]),
        stopOnEntry: Boolean(args.stopOnEntry),
        ...formatSourceMapEntries(sm, adapter.kind),
      },
    };
  }

  private async prepareAndroid(
    project: Project,
    sdk: Sdk,
    adapter: NativeAdapterCommand,
    args: HuxerDebugArguments,
  ): Promise<{ request: 'attach'; launchArgs: Record<string, unknown> }> {
    const projectDir = project.preview ?? project.root;
    const devices = await readyDevices(sdk, projectDir, 'android');
    if (!devices.length) {
      throw new Error('Connect an authorized Android device or start an emulator before debugging.');
    }
    const device = args.device ? devices.find(item => item.id === args.device) : devices[0];
    if (!device) {
      throw new Error(`Android device ${args.device} was not found or is not ready.`);
    }
    const abi = device.abis?.find(item => (args.abis ?? targetAbis.android).includes(item)) ?? args.abis?.[0] ?? 'arm64-v8a';

    await this.runCliBuild(sdk, projectDir, [
      'run', 'android', '--config', 'debug', '--lto', 'off', '--sdk', sdk.root, '--device', device.id, '--abi', abi,
    ]);

    const env = sdkEnvironment(sdk);
    const doctor = makeTool(sdk.cli, projectDir, env, this.controller.signal);
    const doctorOut = await doctor(
      ['doctor', 'android', '--operation', 'run', '--sdk', sdk.root, '--device', device.id, '--abi', abi, '--json'],
      { timeout: 60_000 },
    );
    const diagnostics = JSON.parse(doctorOut) as { schema?: number; checks?: { id: string; status: string; path?: string }[] };
    const findTool = (id: string) => diagnostics.schema === 1
      ? diagnostics.checks?.find(check => check.id === id && check.status === 'ready')?.path
      : undefined;
    const adbPath = findTool('android.platform_tools');
    const ndkPath = findTool('android.android_ndk');
    if (!adbPath || !ndkPath) {
      throw new Error('Android debugging requires ADB and the project’s Android NDK.');
    }

    const adb = makeTool(adbPath, projectDir, env, this.controller.signal, ['-s', device.id]);
    const androidBuild = path.join(projectDir, 'platform', 'android', 'app', 'build');
    const plan = await readMobilePlan(path.join(androidBuild, 'generated', 'huxerui', 'integration', 'debug', abi, 'app.json'));
    const metadata = JSON.parse(await fs.readFile(path.join(androidBuild, 'outputs', 'apk', 'debug', 'output-metadata.json'), 'utf8'));
    const packageId = metadata?.applicationId;
    if (typeof packageId !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/.test(packageId)) {
      throw new Error('The Android Debug build did not produce valid application metadata.');
    }

    const serverBin = await findNdkLldbServer(ndkPath, abi);
    const pid = await waitForAndroidPid(adb, packageId, this.controller.signal);
    const work = await fs.mkdtemp(path.join(os.tmpdir(), 'huxerui-zed-android-'));
    const remoteServer = 'code_cache/huxerui-zed-' + randomUUID();
    const cleanupOpts = { timeout: 4_000, finishOnCancel: true };
    const clients = new Set<Socket>();
    let relay: Server | undefined;
    let connections = Promise.resolve();

    this.cleanups.push(async () => {
      this.controller.abort();
      if (relay) await new Promise<void>(resolve => relay!.close(() => resolve()));
      for (const client of clients) client.destroy();
      await connections.catch(() => undefined);
      await Promise.all([
        adb(['shell', 'run-as', packageId, 'rm', '-f', remoteServer], cleanupOpts).catch(() => undefined),
        fs.rm(work, { recursive: true, force: true }).catch(() => undefined),
      ]);
    });

    const program = path.join(work, 'app_process64');
    const processFile = await adb(['shell', 'run-as', packageId, 'readlink', `/proc/${pid}/exe`]);
    await Promise.all([
      adb(['pull', processFile, program]),
      adb(['pull', '/system/bin/linker64', path.join(work, 'linker64')]),
      adb(['shell', '-T', 'run-as', packageId, 'sh', '-c',
        `'mkdir -p code_cache && cat > ${remoteServer} && chmod 700 ${remoteServer}'`],
      { input: serverBin, timeout: 60_000 }),
    ]);

    const listener = relay = createServer({ pauseOnConnect: true }, client => {
      clients.add(client);
      const disconnected = new Promise<void>(resolve => client.once('close', () => {
        clients.delete(client);
        resolve();
      }));
      client.on('error', () => client.destroy());
      connections = connections.then(async () => {
        if (client.destroyed || this.controller.signal.aborted) {
          client.destroy();
          return;
        }
        if (this.restartAndroid) {
          this.restartAndroid = false;
          await adb(['shell', 'am', 'start', '-S', '-n', `${packageId}/.MainActivity`]);
        }
        const targetPid = await waitForAndroidPid(adb, packageId, this.controller.signal);
        const socketName = 'huxerui-zed-' + randomUUID();
        let deviceServer: ReturnType<typeof spawn> | undefined;
        let upstream: Socket | undefined;
        try {
          const port = await adb(['forward', 'tcp:0', `localabstract:${socketName}`], { finishOnCancel: true });
          deviceServer = spawn(adbPath, [
            '-s', device.id, 'shell', '-T', '-n', 'run-as', packageId,
            `./${remoteServer}`, 'gdbserver', `unix-abstract://${socketName}`, '--attach', targetPid,
          ], { cwd: projectDir, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
          const deadline = Date.now() + 10_000;
          while (!client.destroyed && deviceServer.exitCode === null && Date.now() < deadline) {
            const status = await adb(['shell', 'run-as', packageId, 'cat', `/proc/${targetPid}/status`], { timeout: 3_000 }).catch(() => '');
            if (/^TracerPid:\s+[1-9]\d*/m.test(status) && !client.destroyed) {
              upstream = createConnection(Number(port), '127.0.0.1');
              upstream.on('error', () => client.destroy());
              upstream.once('close', () => client.end());
              client.pipe(upstream).pipe(client);
              await disconnected;
              return;
            }
            await delay(150, undefined, { signal: this.controller.signal });
          }
        } finally {
          upstream?.destroy();
          deviceServer?.kill();
          const forwards = await adb(['forward', '--list'], cleanupOpts).catch(() => '');
          for (const line of forwards.split(/\r?\n/)) {
            const [serial, portSpec, targetSpec] = line.trim().split(/\s+/);
            if (serial === device.id && targetSpec === `localabstract:${socketName}` && /^tcp:\d+$/.test(portSpec)) {
              await adb(['forward', '--remove', portSpec], cleanupOpts).catch(() => undefined);
            }
          }
        }
      }).catch(err => {
        this.logOutput(`Android debug relay error: ${err}\n`, 'stderr');
        client.destroy();
      });
    });

    await new Promise<void>((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(0, '127.0.0.1', resolve);
    });
    const addr = listener.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Could not bind local Android debug relay.');
    }

    const canonical = await fs.realpath(projectDir);
    const sm = mobileSourceMap(projectDir, canonical, plan.artifact);
    const initCommands = ['platform select remote-android'];
    const attachCommands = [
      'target create ' + quoteLldb(program),
      'settings set target.exec-search-paths ' + quoteLldb(work) + ' ' + quoteLldb(path.dirname(plan.artifact)),
      'target modules add ' + quoteLldb(plan.artifact),
      'settings set plugin.process.gdb-remote.packet-timeout 30',
      'process handle -s false -n false -p false SIGSTOP',
      `gdb-remote 127.0.0.1:${addr.port}`,
    ];

    this.isAndroid = true;
    const launchArgs: Record<string, unknown> = {
      name: `HuxerUI: ${packageId} (Android)`,
      program,
      ...formatSourceMapEntries(sm, adapter.kind),
      initCommands,
    };
    if (adapter.kind === 'codelldb') {
      launchArgs.targetCreateCommands = attachCommands.slice(0, 3);
      launchArgs.processCreateCommands = attachCommands.slice(3);
    } else {
      launchArgs.attachCommands = attachCommands;
    }
    return { request: 'attach', launchArgs };
  }

  private spawnBackend(adapter: NativeAdapterCommand, cwd: string, env: NodeJS.ProcessEnv): void {
    this.backendKind = adapter.kind;
    const child = this.backend = spawn(adapter.command, adapter.args, { cwd, env, windowsHide: true });
    const reader = new ContentLengthReader(msg => this.onBackendMessage(msg as DapMessage));
    child.stdout.on('data', chunk => reader.feed(chunk));
    child.stderr.setEncoding('utf8').on('data', chunk => this.logOutput(chunk, 'stderr'));
    child.on('error', err => {
      this.logOutput(`Native debugger error: ${err.message}\n`, 'stderr');
      this.sendToClient({ type: 'event', event: 'terminated' });
    });
    child.on('close', () => {
      this.sendToClient({ type: 'event', event: 'terminated' });
      void this.cleanup();
    });
  }

  private onBackendMessage(msg: DapMessage): void {
    if (msg.type === 'response' && msg.request_seq !== undefined) {
      const waiter = this.pendingBackendRequests.get(msg.request_seq);
      if (waiter) {
        this.pendingBackendRequests.delete(msg.request_seq);
        waiter(msg);
        return;
      }
    }

    // Filter out Android ART JIT implicit null-check SIGSEGV stops.
    if (this.isAndroid && msg.type === 'event') {
      if (msg.event === 'continued') this.androidStopRevision++;
      if (msg.event === 'stopped') {
        const stop = msg.body ?? {};
        const rev = ++this.androidStopRevision;
        const hitIds = Array.isArray(stop.hitBreakpointIds) ? stop.hitBreakpointIds : [];
        const internal = stop.reason === 'breakpoint' && hitIds.length > 0 &&
          hitIds.every(id => typeof id === 'number' && Number.isInteger(id) && id < 0);
        const nullFault = stop.reason === 'exception' &&
          /^signal SIGSEGV:.*\bfault address=0x0\)/.test(String(stop.description ?? ''));
        const threadId = typeof stop.threadId === 'number' ? stop.threadId : 0;
        if ((internal || nullFault) && threadId > 0) {
          void this.maybeAutoContinueAndroidStop(rev, threadId, internal, msg);
          return;
        }
      }
    }

    // Do not duplicate the initialized event we already sent to Zed.
    if (msg.type === 'event' && msg.event === 'initialized') {
      return;
    }

    process.stdout.write(encodeContentLengthMessage(msg));
  }

  private async maybeAutoContinueAndroidStop(
    revision: number,
    threadId: number,
    internal: boolean,
    originalEvent: DapMessage,
  ): Promise<void> {
    try {
      const stack = await this.sendBackendRequest('stackTrace', { threadId, levels: 1 });
      const frames = (stack.body?.stackFrames as { moduleId?: unknown; name?: string }[] | undefined) ?? [];
      const top = frames[0];
      const managed = typeof top?.moduleId === 'string' && top.moduleId.startsWith('JIT(') &&
        /^(?:java|android)\.[\w.$]+$/.test(top.name ?? '');
      if (revision === this.androidStopRevision && (internal || managed)) {
        await this.sendBackendRequest('continue', { threadId });
        return;
      }
    } catch {
      // Fall through and surface the stop event to Zed.
    }
    process.stdout.write(encodeContentLengthMessage(originalEvent));
  }

  private async onClientMessage(msg: DapMessage): Promise<void> {
    if (msg.type === 'request' && msg.command === 'initialize') {
      this.initRequest = msg;
      this.sendToClient({
        type: 'response',
        request_seq: msg.seq,
        command: 'initialize',
        success: true,
        body: {
          supportsConfigurationDoneRequest: true,
          supportsFunctionBreakpoints: true,
          supportsConditionalBreakpoints: true,
          supportsTerminateRequest: true,
          supportsRestartRequest: true,
        },
      });
      this.sendToClient({ type: 'event', event: 'initialized' });
      return;
    }

    if (msg.type === 'request' && (msg.command === 'launch' || msg.command === 'attach')) {
      const args = (msg.arguments ?? {}) as HuxerDebugArguments;
      try {
        await this.handleStartDebug(msg, args);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logOutput(`HuxerUI Debug failed: ${message}\n`, 'stderr');
        this.sendToClient({
          type: 'response',
          request_seq: msg.seq,
          command: msg.command,
          success: false,
          message,
        });
        await this.cleanup();
      }
      return;
    }

    if (msg.type === 'request' && msg.command === 'restart' && this.isAndroid) {
      this.restartAndroid = true;
    }

    if (msg.type === 'request' && (msg.command === 'disconnect' || msg.command === 'terminate')) {
      if (this.backend && this.backendInitialized) {
        this.sendToBackend(msg);
      } else {
        this.sendToClient({ type: 'response', request_seq: msg.seq, command: msg.command, success: true });
      }
      await this.cleanup();
      return;
    }

    if (!this.backendInitialized) {
      this.queuedClientMessages.push(msg);
      return;
    }
    this.sendToBackend(msg);
  }

  private async handleStartDebug(startMsg: DapMessage, args: HuxerDebugArguments): Promise<void> {
    // Allow direct program launch / PID attach when user specifies them without HuxerUI build.
    if (args.program && !args.target) {
      const adapter = await findNativeDebugAdapter(args.adapter ?? this.cliAdapterOverride, hostTarget ?? 'macos', process.env);
      this.spawnBackend(adapter, args.cwd ?? this.worktreeRoot, process.env);
      await this.initializeBackend();
      this.sendToBackend({ ...startMsg, arguments: args as Record<string, unknown> });
      this.flushQueuedMessages();
      return;
    }

    const project = await this.resolveProject(args);
    const available = debugTargets(project);
    const target = isTarget(args.target) && args.target !== 'web'
      ? args.target
      : (hostTarget && available.includes(hostTarget) ? hostTarget : available[0]);
    if (!target || !available.includes(target)) {
      throw new Error(`Target "${args.target ?? 'default'}" is not debuggable for this project on this host.`);
    }
    this.target = target;

    const sdk = await resolveSdk(project.root, { sdk: args.sdk, sdkVersion: args.sdkVersion });
    if (!sdk) {
      throw new Error('Could not locate a HuxerUI SDK (0.5.0+). Set HUXERUI_HOME or configure "sdk" in .zed/debug.json.');
    }

    const env = sdkEnvironment(sdk);
    const adapter = await findNativeDebugAdapter(args.adapter ?? this.cliAdapterOverride, target, env);
    let prepared: { request: 'launch' | 'attach'; launchArgs: Record<string, unknown> };
    if (target === 'ios') {
      prepared = await this.prepareIos(project, sdk, adapter, args);
    } else if (target === 'android') {
      prepared = await this.prepareAndroid(project, sdk, adapter, args);
    } else {
      prepared = await this.prepareDesktop(project, sdk, target, adapter, args);
    }

    this.spawnBackend(adapter, project.preview ?? project.root, env);
    await this.initializeBackend();
    this.sendToBackend({
      seq: startMsg.seq,
      type: 'request',
      command: prepared.request,
      arguments: prepared.launchArgs,
    });
    this.flushQueuedMessages();
  }

  private async initializeBackend(): Promise<void> {
    const initArgs = this.initRequest?.arguments ?? { adapterID: 'huxerui', pathFormat: 'path', linesStartAt1: true, columnsStartAt1: true };
    const resp = await this.sendBackendRequest('initialize', initArgs);
    if (resp.success === false) {
      throw new Error(resp.message ?? 'Native debug adapter failed to initialize.');
    }
    this.backendInitialized = true;
  }

  private flushQueuedMessages(): void {
    const pending = this.queuedClientMessages.splice(0);
    for (const msg of pending) {
      this.sendToBackend(msg);
    }
  }

  private async cleanup(): Promise<void> {
    if (this.closing) return;
    this.closing = true;
    this.controller.abort();
    const tasks = this.cleanups.splice(0);
    await Promise.allSettled(tasks.map(fn => fn()));
    if (this.backend && this.backend.exitCode === null) {
      this.backend.kill();
    }
  }
}

export function runDapServer(worktreeRoot: string, adapterOverride?: string): void {
  const proxy = new HuxerDapProxy(worktreeRoot, adapterOverride);
  proxy.start();
}
