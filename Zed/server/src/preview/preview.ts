import { ChildProcessWithoutNullStreams, execFile, spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import { Duplex } from 'node:stream';
import { hostname } from 'node:os';
import * as path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import previewCmake from '../../assets/preview/preview.cmake';
import previewIndexHtml from '../../assets/preview/index.html';
import previewRunnerCpp from '../../assets/preview/runner.cpp';
import { matchPreviewFunction, parsePreviewFunctions, PreviewFunction } from '../editor/cpp';
import { hostTarget, Project } from '../core/projects';
import { Sdk, sdkEnvironment, supportsLivePreview } from '../core/sdk';
import { isPathInside, openUrlInBrowser } from '../core/util';

export function renderPreviewHtml(token: string, title: string): string {
  const safeTitle = title.replace(/[<>&"]/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[ch]!));
  return previewIndexHtml
    .replaceAll('__TITLE__', safeTitle)
    .replaceAll('__TOKEN_JSON__', JSON.stringify(token));
}

const execFileAsync = promisify(execFile);

export interface Frame {
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  rawPacket: Buffer; // 16-byte header + RGBA pixels for zero-copy WebSocket send
}

// --- Minimal RFC 6455 WebSocket Implementation (Zero External Dependencies) ---

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export function encodeWsFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

class WsClient {
  private buffer: Buffer = Buffer.alloc(0);
  private closed = false;

  constructor(
    private readonly socket: Duplex,
    private readonly onText: (text: string) => void,
    private readonly onClose: () => void,
  ) {
    socket.on('data', chunk => this.onData(chunk));
    socket.on('error', () => this.close());
    socket.on('close', () => {
      if (!this.closed) {
        this.closed = true;
        this.onClose();
      }
    });
  }

  sendText(text: string): void {
    if (!this.closed && !this.socket.destroyed) {
      this.socket.write(encodeWsFrame(0x1, Buffer.from(text, 'utf8')));
    }
  }

  sendBinary(data: Buffer): void {
    if (!this.closed && !this.socket.destroyed) {
      this.socket.write(encodeWsFrame(0x2, data));
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.socket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
    } catch {
      // Ignore write errors during close.
    }
    this.socket.destroy();
    this.onClose();
  }

  private onData(chunk: Buffer): void {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    while (this.buffer.length >= 2) {
      const first = this.buffer[0];
      const second = this.buffer[1];
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        length = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskSize = masked ? 4 : 0;
      if (this.buffer.length < offset + maskSize + length) return;

      let payload = Buffer.from(this.buffer.subarray(offset + maskSize, offset + maskSize + length));
      if (masked) {
        const mask = this.buffer.subarray(offset, offset + 4);
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= mask[i & 3];
        }
      }
      this.buffer = this.buffer.subarray(offset + maskSize + length);

      if (opcode === 0x8) {
        this.close();
        return;
      }
      if (opcode === 0x9) {
        this.socket.write(encodeWsFrame(0xa, payload));
        continue;
      }
      if (opcode === 0x1) {
        this.onText(payload.toString('utf8'));
      }
    }
  }
}

// --- Native Frame Reader & Preview Runner ---

export class FrameReader {
  private readonly header = Buffer.alloc(16);
  private buffer = this.header;
  private offset = 0;

  read(chunk: Buffer, publish: (frame: Frame) => void): void {
    while (chunk.length) {
      const copied = chunk.copy(this.buffer, this.offset);
      this.offset += copied;
      chunk = chunk.subarray(copied);
      if (this.offset < this.buffer.length) return;
      this.offset = 0;
      const width = this.header.readUInt32LE(0);
      const height = this.header.readUInt32LE(4);
      if (this.buffer === this.header) {
        if (!width || !height || width * height > 8 * 1024 * 1024) {
          throw new Error('Invalid Live Preview frame dimensions.');
        }
        this.buffer = Buffer.allocUnsafe(width * height * 4);
      } else {
        const rawPacket = Buffer.concat([Buffer.from(this.header), this.buffer]);
        publish({
          width,
          height,
          viewportWidth: this.header.readUInt32LE(8),
          viewportHeight: this.header.readUInt32LE(12),
          rawPacket,
        });
        this.buffer = this.header;
      }
    }
  }
}

interface PreviewProgram {
  directory: string;
  executable: string;
  env: NodeJS.ProcessEnv;
  dispose(): Promise<void>;
}

class PreviewRunner {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly closed: Promise<void>;
  private stopping = false;
  readonly firstFrame: Promise<Frame>;

  constructor(
    program: PreviewProgram,
    initialResize: string,
    onFrame: (frame: Frame) => void,
    onFailure: (error: Error) => void,
    log: (line: string) => void,
  ) {
    const child = this.child = spawn(program.executable, [], {
      cwd: program.directory,
      env: program.env,
      windowsHide: true,
    });
    this.closed = new Promise<void>(resolve => child.once('close', () => resolve()))
      .then(() => program.dispose())
      .catch(error => log(`Preview cleanup failed: ${error}\n`));

    this.firstFrame = new Promise((resolve, reject) => {
      const reader = new FrameReader();
      let started = false;
      const fail = (error: Error) => {
        if (!started) reject(error);
        else if (!this.stopping) onFailure(error);
        void this.stop();
      };
      const timeout = setTimeout(() => fail(new Error('Timed out waiting for the first preview frame.')), 30_000);
      child.on('error', fail);
      child.stdin.on('error', fail);
      child.stderr.setEncoding('utf8').on('data', chunk => log(chunk)).on('error', fail);
      child.stdout.on('error', fail).on('data', (chunk: Buffer) => {
        if (this.stopping) return;
        try {
          reader.read(chunk, frame => {
            if (started) return onFrame(frame);
            clearTimeout(timeout);
            started = true;
            resolve(frame);
          });
        } catch (error) {
          fail(error as Error);
        }
      });
      child.once('close', (code, signal) => {
        clearTimeout(timeout);
        fail(new Error(`Live Preview exited (${signal ?? code}).`));
      });
      this.send(initialResize);
    });
  }

  send(line: string): void {
    if (!this.stopping && !this.child.stdin.destroyed) {
      this.child.stdin.write(line + '\n');
    }
  }

  stop(): Promise<void> {
    if (!this.stopping) {
      this.stopping = true;
      this.child.stdin.end();
      const timer = setTimeout(() => this.child.kill('SIGKILL'), 2000);
      void this.closed.then(() => clearTimeout(timer));
    }
    return this.closed;
  }
}

// --- Isolated CMake Build for Preview ---

async function findPreviewToolchain(sdk: Sdk): Promise<{ cmake: string; generator: string; env: NodeJS.ProcessEnv }> {
  const env = sdkEnvironment(sdk);
  const cmake = env.HUXERUI_CMAKE_EXECUTABLE || 'cmake';
  let generator = env.CMAKE_GENERATOR;
  if (!generator) {
    const hasNinja = await execFileAsync('ninja', ['--version'], { env, windowsHide: true, timeout: 3000 })
      .then(() => true, () => false);
    generator = hasNinja ? 'Ninja' : (process.platform === 'win32' ? 'NMake Makefiles' : 'Unix Makefiles');
  }
  return { cmake, generator, env };
}

async function claimBuildLock(directory: string): Promise<string> {
  const host = createHash('sha256').update(hostname()).digest('hex').slice(0, 16);
  const claim = `${host}.${process.pid}.${randomUUID()}.lock`;
  const lock = path.join(directory, claim);
  await fs.writeFile(lock, '', { flag: 'wx' });
  try {
    for (const entry of await fs.readdir(directory)) {
      if (entry === claim || !entry.endsWith('.lock')) continue;
      const owner = /^([a-f0-9]{16})\.(\d+)\.[\da-f-]+\.lock$/.exec(entry);
      if (owner?.[1] === host && Number(owner[2]) > 0) {
        try {
          process.kill(Number(owner[2]), 0);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ESRCH') {
            await fs.rm(path.join(directory, entry), { force: true });
            continue;
          }
        }
      }
      throw new Error('Another Live Preview owns build/zed-live-preview. Stop the other preview first.');
    }
    return lock;
  } catch (error) {
    await fs.unlink(lock).catch(() => undefined);
    throw error;
  }
}

function runProcess(
  executable: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
): Promise<{ code: number; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd, env, windowsHide: true });
    let output = '';
    const append = (chunk: string) => { output = (output + chunk).slice(-32_768); };
    child.stdout.setEncoding('utf8').on('data', append);
    child.stderr.setEncoding('utf8').on('data', append);
    const onAbort = () => child.kill();
    signal.addEventListener('abort', onAbort, { once: true });
    child.on('error', err => {
      signal.removeEventListener('abort', onAbort);
      reject(err);
    });
    child.on('close', code => {
      signal.removeEventListener('abort', onAbort);
      resolve({ code: code ?? 1, output });
    });
  });
}

// --- Browser Live Preview Session & Manager ---

export interface PreviewSessionInfo {
  projectRoot: string;
  url: string;
  file: string;
  fn: PreviewFunction;
}

class LivePreviewSession {
  private readonly token = randomBytes(16).toString('hex');
  private readonly clients = new Set<WsClient>();
  private server?: http.Server;
  private runner?: PreviewRunner;
  private lockFile?: string;
  private buildDir?: string;
  private templatesDir?: string;
  private configuredFile?: string;
  private lastFingerprint?: string;
  private lastFrame?: Frame;
  private buildController?: AbortController;
  private building = false;
  private pendingRebuild = false;
  private resizeCommand = 'resize 390 844 1';
  private customCall?: string;
  private fn: PreviewFunction;
  private file: string;
  private disposed = false;
  url = '';

  constructor(
    private readonly project: Project,
    private readonly sdk: Sdk,
    file: string,
    fn: PreviewFunction,
    private readonly log: (message: string) => void,
    private readonly onDisposed: () => void,
  ) {
    this.file = file;
    this.fn = fn;
  }

  async start(): Promise<PreviewSessionInfo> {
    if (!hostTarget) {
      throw new Error('Live Preview requires a supported desktop host (macOS, Linux, or Windows).');
    }
    if (this.sdk.type === 'installed' && !supportsLivePreview(this.sdk.version)) {
      throw new Error(`Live Preview requires HuxerUI SDK 0.6.0 or newer (found ${this.sdk.version}).`);
    }

    const root = await fs.realpath(this.project.root);
    const baseBuild = path.join(root, 'build', 'zed-live-preview');
    await fs.mkdir(baseBuild, { recursive: true });
    this.lockFile = await claimBuildLock(baseBuild);

    const templatesDir = path.join(baseBuild, 'templates');
    await fs.mkdir(templatesDir, { recursive: true });
    await Promise.all([
      fs.writeFile(path.join(templatesDir, 'preview.cmake'), previewCmake, 'utf8'),
      fs.writeFile(path.join(templatesDir, 'runner.cpp'), previewRunnerCpp, 'utf8'),
    ]);
    this.templatesDir = templatesDir;

    const tools = await findPreviewToolchain(this.sdk);
    const key = createHash('sha256')
      .update(JSON.stringify([this.sdk.root, this.sdk.version, tools.generator, process.platform, process.arch, this.project.preview]))
      .digest('hex')
      .slice(0, 12);
    this.buildDir = path.join(baseBuild, 'native-' + key);
    await fs.mkdir(this.buildDir, { recursive: true });

    await this.startHttpServer();
    openUrlInBrowser(this.url);
    void this.scheduleRebuild(true);
    return { projectRoot: this.project.root, url: this.url, file: this.file, fn: this.fn };
  }

  updateTarget(file: string, fn: PreviewFunction): void {
    this.file = file;
    this.fn = fn;
    this.customCall = undefined;
    this.broadcast({
      type: 'target',
      name: fn.name,
      call: fn.call,
      defaultCall: fn.call,
      expand: fn.needsInput,
      clear: true,
    });
    void this.scheduleRebuild(true);
  }

  async onFileSaved(savedFile: string, text?: string): Promise<void> {
    if (this.disposed) return;
    if (!isPathInside(this.project.root, savedFile)) return;
    if (/[\\/](?:build|\.huxerui|dist|node_modules)[\\/]/.test(savedFile)) return;
    if (path.resolve(savedFile) === path.resolve(this.file)) {
      const content = text ?? (await fs.readFile(savedFile, 'utf8').catch(() => ''));
      const updated = matchPreviewFunction(parsePreviewFunctions(content), this.fn);
      if (updated) {
        this.fn = updated;
        if (!this.customCall) {
          this.broadcast({
            type: 'target',
            name: updated.name,
            call: updated.call,
            defaultCall: updated.call,
            expand: updated.needsInput,
            clear: false,
          });
        }
      }
    }
    void this.scheduleRebuild(false);
  }

  private startHttpServer(): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = this.server = http.createServer((req, res) => {
        const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (reqUrl.pathname === '/' && reqUrl.searchParams.get('token') === this.token) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(renderPreviewHtml(this.token, this.fn.name));
          return;
        }
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden');
      });

      server.on('upgrade', (req, socket) => {
        const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
        const key = req.headers['sec-websocket-key'];
        if (reqUrl.pathname !== '/ws' || reqUrl.searchParams.get('token') !== this.token || typeof key !== 'string') {
          socket.destroy();
          return;
        }
        const accept = createHash('sha1').update(key + WS_GUID).digest('base64');
        socket.write(
          'HTTP/1.1 101 Switching Protocols\r\n' +
          'Upgrade: websocket\r\n' +
          'Connection: Upgrade\r\n' +
          `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
        );
        const client = new WsClient(
          socket,
          text => this.onClientMessage(text),
          () => { this.clients.delete(client); },
        );
        this.clients.add(client);
        client.sendText(JSON.stringify({
          type: 'target',
          name: this.fn.name,
          call: this.customCall ?? this.fn.call,
          defaultCall: this.fn.call,
          expand: this.fn.needsInput || Boolean(this.customCall),
          clear: false,
        }));
        client.sendText(JSON.stringify({
          type: 'status',
          message: this.building ? 'Building preview…' : 'Preview ready',
          sdk: `${this.sdk.version} · ${this.sdk.root}`,
        }));
        if (this.lastFrame) {
          client.sendBinary(this.lastFrame.rawPacket);
        }
      });

      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (!addr || typeof addr === 'string') {
          reject(new Error('Could not bind Live Preview server port.'));
          return;
        }
        this.url = `http://127.0.0.1:${addr.port}/?token=${this.token}`;
        resolve();
      });
    });
  }

  private onClientMessage(raw: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    if (msg.type === 'ack') {
      this.runner?.send('ack');
    } else if (msg.type === 'resize' && typeof msg.width === 'number' && typeof msg.height === 'number' && typeof msg.scale === 'number') {
      this.resizeCommand = `resize ${Math.round(msg.width)} ${Math.round(msg.height)} ${msg.scale}`;
      this.runner?.send(this.resizeCommand);
    } else if (msg.type === 'input' && typeof msg.line === 'string') {
      this.runner?.send(msg.line);
    } else if (msg.type === 'call' && typeof msg.call === 'string') {
      this.customCall = msg.call.trim() || undefined;
      void this.scheduleRebuild(true);
    } else if (msg.type === 'refresh') {
      void this.scheduleRebuild(true);
    } else if (msg.type === 'stop') {
      void this.dispose();
    }
  }

  private broadcast(payload: Record<string, unknown>): void {
    const serialized = JSON.stringify(payload);
    for (const client of this.clients) {
      client.sendText(serialized);
    }
  }

  private broadcastFrame(frame: Frame): void {
    this.lastFrame = frame;
    for (const client of this.clients) {
      client.sendBinary(frame.rawPacket);
    }
  }

  private async scheduleRebuild(forceRestart: boolean): Promise<void> {
    if (this.disposed) return;
    if (this.building) {
      this.pendingRebuild = true;
      return;
    }
    this.building = true;
    try {
      await this.rebuildOnce(forceRestart);
    } finally {
      this.building = false;
      if (this.pendingRebuild && !this.disposed) {
        this.pendingRebuild = false;
        void this.scheduleRebuild(false);
      }
    }
  }

  private async rebuildOnce(forceRestart: boolean): Promise<void> {
    const call = this.customCall ?? this.fn.call;
    if (!this.customCall && this.fn.needsInput) {
      this.broadcast({
        type: 'status',
        message: 'Complete Sample call and press Apply to render.',
        sdk: `${this.sdk.version} · ${this.sdk.root}`,
        clearError: true,
      });
      return;
    }

    this.buildController?.abort();
    const controller = this.buildController = new AbortController();
    const signal = controller.signal;
    const directory = this.buildDir!;
    const cwd = this.project.preview ?? this.project.root;
    const owner = isPathInside(cwd, this.file) ? cwd : this.project.root;
    const selected = this.file.replaceAll('\\', '/');
    const hook = path.join(this.templatesDir!, 'preview.cmake').replaceAll('\\', '/');

    this.broadcast({
      type: 'status',
      message: `Building ${this.fn.name}…`,
      sdk: `${this.sdk.version} · ${this.sdk.root}`,
    });

    try {
      const sampleFile = path.join(directory, 'sample.inc');
      const sampleContent = `#include <huxerui/huxerui.h>\nnamespace huxerui_zed_preview {\nhuxerui::View Render() {\n  return (\n    ${call}\n  );\n}\n}\n`;
      if ((await fs.readFile(sampleFile, 'utf8').catch(() => '')) !== sampleContent) {
        await fs.writeFile(sampleFile, sampleContent, 'utf8');
      }

      const tools = await findPreviewToolchain(this.sdk);
      if (this.configuredFile !== selected) {
        const cfg = await runProcess(
          tools.cmake,
          [
            '-S', cwd, '-B', directory, '-G', tools.generator,
            '-DCMAKE_BUILD_TYPE=Debug',
            '-DHUXERUI_PREVIEW_FILE:FILEPATH=' + selected,
            '-DHUXERUI_PREVIEW_OWNER:PATH=' + owner.replaceAll('\\', '/'),
            '-DHUXERUI_HOME=' + this.sdk.root,
            '-DHUXERUI_ENABLE_LTO=OFF',
            '-DCMAKE_EXPORT_COMPILE_COMMANDS=ON',
            '-DCMAKE_PROJECT_INCLUDE:FILEPATH=' + hook,
          ],
          cwd,
          tools.env,
          signal,
        );
        if (cfg.code !== 0) {
          this.configuredFile = undefined;
          throw new Error(cfg.output.trim() || 'CMake configure failed.');
        }
        this.configuredFile = selected;
      }

      const buildArgs = ['--build', directory, '--target', 'huxerui_zed_preview'];
      if (tools.generator !== 'NMake Makefiles') buildArgs.push('--parallel');
      const built = await runProcess(tools.cmake, buildArgs, cwd, tools.env, signal);
      if (built.code !== 0) {
        this.configuredFile = undefined;
        throw new Error(built.output.trim() || 'Live Preview compilation failed.');
      }

      const [artifact, resources] = (await fs.readFile(path.join(directory, 'preview.txt'), 'utf8')).split(/\r?\n/);
      if (!artifact || !resources) {
        throw new Error('Preview build did not emit preview.txt.');
      }

      const stat = await fs.stat(artifact);
      const fingerprint = `${artifact}:${stat.size}:${stat.mtimeMs}:${call}`;
      if (!forceRestart && this.runner && fingerprint === this.lastFingerprint) {
        this.broadcast({ type: 'status', message: `Up to date · ${this.fn.name}`, clearError: true });
        return;
      }

      const stageDir = await fs.mkdtemp(path.join(directory, 'run-'));
      const disposeStage = async () => {
        await fs.rm(stageDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 }).catch(() => undefined);
      };
      const stagedExe = path.join(stageDir, path.basename(artifact));
      await fs.copyFile(artifact, stagedExe);
      await fs.cp(resources, path.join(stageDir, 'resources'), { recursive: true });
      if (process.platform === 'win32') {
        for (const name of await fs.readdir(path.dirname(artifact))) {
          if (/\.dll$/i.test(name)) {
            await fs.copyFile(path.join(path.dirname(artifact), name), path.join(stageDir, name));
          }
        }
      }

      const nextRunner = new PreviewRunner(
        { directory: stageDir, executable: stagedExe, env: tools.env, dispose: disposeStage },
        this.resizeCommand,
        frame => this.broadcastFrame(frame),
        error => {
          this.broadcast({ type: 'status', message: 'Preview process exited', error: error.message });
        },
        line => this.log(line),
      );
      const firstFrame = await nextRunner.firstFrame;
      const previous = this.runner;
      this.runner = nextRunner;
      this.lastFingerprint = fingerprint;
      this.broadcastFrame(firstFrame);
      this.broadcast({
        type: 'status',
        message: `Live · ${this.fn.name}`,
        sdk: `${this.sdk.version} · ${this.sdk.root}`,
        clearError: true,
      });
      if (previous) {
        await previous.stop();
      }
    } catch (error) {
      if (signal.aborted || this.disposed) return;
      const message = error instanceof Error ? error.message : String(error);
      this.log(`Live Preview build error:\n${message}\n`);
      this.broadcast({
        type: 'status',
        message: 'Build failed (showing last good frame)',
        error: message,
      });
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.buildController?.abort();
    for (const client of [...this.clients]) {
      client.close();
    }
    if (this.runner) {
      await this.runner.stop().catch(() => undefined);
      this.runner = undefined;
    }
    if (this.server) {
      await new Promise<void>(resolve => this.server!.close(() => resolve()));
      this.server = undefined;
    }
    if (this.lockFile) {
      await fs.unlink(this.lockFile).catch(() => undefined);
      this.lockFile = undefined;
    }
    await delay(0);
    this.onDisposed();
  }
}

export class PreviewManager {
  private readonly sessions = new Map<string, LivePreviewSession>();

  constructor(private readonly log: (message: string) => void) {}

  has(projectRoot: string): boolean {
    return this.sessions.has(path.resolve(projectRoot));
  }

  async open(project: Project, sdk: Sdk, file: string, fn: PreviewFunction): Promise<PreviewSessionInfo> {
    const key = path.resolve(project.root);
    const existing = this.sessions.get(key);
    if (existing) {
      existing.updateTarget(file, fn);
      openUrlInBrowser(existing.url);
      return { projectRoot: project.root, url: existing.url, file, fn };
    }
    const session = new LivePreviewSession(project, sdk, file, fn, this.log, () => {
      if (this.sessions.get(key) === session) {
        this.sessions.delete(key);
      }
    });
    this.sessions.set(key, session);
    try {
      return await session.start();
    } catch (error) {
      this.sessions.delete(key);
      await session.dispose();
      throw error;
    }
  }

  async onFileSaved(filePath: string, text?: string): Promise<void> {
    await Promise.all([...this.sessions.values()].map(session => session.onFileSaved(filePath, text)));
  }

  async stop(projectRoot?: string): Promise<void> {
    if (projectRoot) {
      const session = this.sessions.get(path.resolve(projectRoot));
      if (session) await session.dispose();
      return;
    }
    await Promise.all([...this.sessions.values()].map(session => session.dispose()));
  }
}
