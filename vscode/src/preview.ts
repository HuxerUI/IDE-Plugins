import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { PreviewBuild } from './previewBuild';
import { matchFunction, previewFunctions, PreviewTarget } from './previewFunctions';
import { Frame, PreviewRunner } from './previewRunner';
import { selectFunction } from './previewSelection';
import { hostTarget, Project, ProjectStore } from './projects';
import { ResourceIndex } from './resources';
import { SdkSelection } from './sdk';
import { HuxerTasks } from './tasks';
import { preparePreviewToolchain } from './toolchain';

function projectRelative(root: vscode.Uri, file: vscode.Uri): string | undefined {
  if (root.scheme !== file.scheme || root.authority !== file.authority) return;
  const relative = path.relative(root.fsPath, file.fsPath);
  const parts = relative.split(path.sep);
  if (!relative || path.isAbsolute(relative) || ['..', '.git', '.huxerui', 'dist'].includes(parts[0]) ||
      parts.some(part => ['build', 'out', 'node_modules', '_deps'].includes(part))) return;
  return parts.join('/');
}

function previewPage(webview: vscode.Webview, templates: vscode.Uri): string {
  const nonce = randomBytes(16).toString('hex');
  const script = webview.asWebviewUri(vscode.Uri.joinPath(templates, 'canvas.js'));
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'">
  <style nonce="${nonce}">
    html, body { margin: 0; height: 100%; overflow: hidden; padding: 0; }
    body { display: flex; flex-direction: column; }
    header { display: flex; gap: 5px; align-items: center; flex-wrap: wrap; padding: 5px 8px;
      background: var(--vscode-editorWidget-background); }
    select, button, input { color: var(--vscode-input-foreground); background: var(--vscode-input-background);
      border: 1px solid var(--vscode-input-border, transparent); padding: 3px; font: inherit; }
    button { cursor: pointer; }
    input { width: 58px; }
    form:not([hidden]) { display: flex; gap: 5px; align-items: center; padding: 5px 8px; }
    #sample { flex: 1; min-width: 50px; font-family: var(--vscode-editor-font-family); }
    #apply { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
    small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 90px; }
    main { flex: 1; min-height: 0; overflow: auto; display: flex; background: var(--vscode-editor-background); }
    canvas { margin: auto; flex: none; touch-action: none; background: white; }
    textarea { position: fixed; width: 1px; height: 1px; padding: 0; opacity: 0; pointer-events: none; }
    output {
      position: fixed;
      inset: auto 10px 10px;
      background: var(--vscode-editorWidget-background);
      color: var(--vscode-editorWidget-foreground);
      padding: 8px;
      pointer-events: none;
    }
    output:empty { display: none; }
  </style>
</head>
<body>
  <header>
    <select id="preset" aria-label="Viewport">
      <option value="auto">Responsive</option><option value="390x844">Phone · 390 × 844</option>
      <option value="768x1024">Tablet · 768 × 1024</option><option value="1280x720">Desktop · 1280 × 720</option>
      <option value="custom">Custom</option>
    </select>
    <span hidden><input aria-label="Width" type="number" min="1" max="4096" value="390"> ×
      <input aria-label="Height" type="number" min="1" max="4096" value="844"></span>
    <select id="zoom" aria-label="Zoom"><option value="fit">Fit</option><option value="0.5">50%</option>
      <option value="0.75">75%</option><option value="1">100%</option><option value="1.5">150%</option>
      <option value="2">200%</option></select>
    <button id="edit" type="button" aria-controls="call">Edit Call</button>
    <button id="refresh" type="button">Refresh</button>
    <small></small>
  </header>
  <form id="call" hidden>
    <label for="sample">Sample call</label>
    <input id="sample" spellcheck="false" autocomplete="off" required>
    <button id="apply" type="submit">Apply</button>
    <button id="reset" type="button">Reset</button>
  </form>
  <main><canvas></canvas></main>
  <textarea aria-label="Preview input" spellcheck="false"></textarea>
  <output>Building preview…</output>
  <script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
}

class PreviewSession {
  private readonly controller = new AbortController();
  private readonly subscriptions: vscode.Disposable[];
  private requested = 0;
  private attempted = 0;
  private running?: Promise<void>;
  private active?: PreviewRunner;
  private starting?: PreviewRunner;
  private size = 'resize 800 600 1';
  private message = '';
  private frame?: Frame;
  private sequence = 0;
  private sdkRevision = 0;
  private configuredRevision = 0;
  private fingerprint?: string;
  private reload = false;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly project: Project,
    private target: PreviewTarget,
    private readonly tasks: HuxerTasks,
    private readonly log: vscode.OutputChannel,
    private build: PreviewBuild,
    private readonly sdks: SdkSelection,
    index: ResourceIndex,
    store: ProjectStore,
    private readonly panel: vscode.WebviewPanel,
    templates: vscode.Uri,
    onClose: () => void,
  ) {
    const watch = () => void index.get(project).catch(error => log.appendLine(String(error)));
    watch();
    let visible = panel.visible;
    const saved = (uri: vscode.Uri) => {
      if (!store.owners(uri).some(owner => owner.root.toString() === project.root.toString())) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.requestBuild(), 150);
    };
    this.subscriptions = [
      sdks.onDidChangeSelection(root => {
        if (root && root.toString() !== project.root.toString()) return;
        this.sdkRevision++;
        this.requestBuild();
      }),
      index.onChange(id => {
        if (id === project.root.toString()) {
          watch();
          this.requestBuild();
        }
      }),
      panel.webview.onDidReceiveMessage(message => this.receive(message)),
      panel.onDidDispose(onClose),
      panel.onDidChangeViewState(() => {
        if (panel.visible && !visible) this.restore();
        visible = panel.visible;
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        if (!vscode.workspace.getWorkspaceFolder(project.root)) panel.dispose();
      }),
      vscode.workspace.onDidSaveTextDocument(document => {
        const relative = projectRelative(project.root, document.uri);
        // The resource watcher also handles binary files changed by external editors.
        if (relative && /(?:\.(?:c|cc|cpp|cxx|c\+\+|m|mm|h|hh|hpp|hxx|inc|inl|ipp|cmake|in)|(?:^|\/)CMakeLists\.txt)$/i.test(relative)) {
          saved(document.uri);
        }
      }),
    ];
    panel.webview.html = previewPage(panel.webview, templates);
    this.requestBuild();
  }

  reveal(target = this.target): void {
    if (target.file !== this.target.file || target.fn.name !== this.target.fn.name ||
        target.fn.signature !== this.target.fn.signature) {
      this.target = target;
      void this.active?.stop();
      this.active = undefined;
      this.frame = undefined;
      this.fingerprint = undefined;
      this.showCall(true);
    }
    this.panel.reveal(vscode.ViewColumn.Beside, true);
    this.requestBuild();
  }

  private showCall(clear = false): void {
    const { fn, customCall } = this.target;
    void this.panel.webview.postMessage({ type: 'target', call: customCall ?? fn.call,
      expand: fn.needsInput || !!customCall || !fn.call.endsWith('()'), clear });
  }

  private receive(message: Record<string, unknown>): void {
    if (message?.type === 'ready') {
      this.restore();
    } else if (message?.type === 'call' && typeof message.call === 'string' && !/[\r\n\0]/.test(message.call)) {
      this.target.customCall = message.call.trim() || undefined;
      this.showCall();
      this.requestBuild();
    } else if (message?.type === 'refresh') {
      this.reload = true;
      this.requestBuild();
    } else if (message?.type === 'resize') {
      const { width, height, scale } = message;
      if (typeof width !== 'number' || typeof height !== 'number' || typeof scale !== 'number' ||
          !Number.isFinite(width + height + scale) || width < 1 || height < 1 || scale <= 0) return;
      const density = Math.min(scale, 4096 / Math.max(width, height), Math.sqrt(8_000_000 / (width * height)));
      const size = ['resize', width, height, density].join(' ');
      if (size !== this.size) {
        this.size = size;
        this.active?.send(size);
        this.starting?.send(size);
      }
    } else if (message?.type === 'ack' && message.id === this.sequence) {
      this.active?.send('ack');
    } else if (message?.type === 'input' && typeof message.line === 'string' &&
               /^(pointer|scroll|key|text) /.test(message.line) && !/[\r\n]/.test(message.line)) {
      this.active?.send(message.line);
    }
  }

  private restore(): void {
    this.showCall();
    void this.panel.webview.postMessage({ type: 'status', message: this.message, sdk: hostTarget + ' · ' + this.build.description });
    if (this.frame) this.display(this.frame);
  }

  private display(frame: Frame): void {
    this.frame = frame;
    if (this.panel.visible) {
      void this.panel.webview.postMessage({ type: 'frame', id: ++this.sequence, ...frame });
    }
  }

  private status(title: string, message: string): void {
    this.message = message;
    const name = this.target.fn.name.slice(2) + ' · Preview';
    this.panel.title = title ? name + ' (' + title + ')' : name;
    void this.panel.webview.postMessage({ type: 'status', message, sdk: hostTarget + ' · ' + this.build.description });
  }

  private requestBuild(): void {
    if (this.controller.signal.aborted) return;
    ++this.requested;
    void this.starting?.stop();
    this.schedule();
  }

  private schedule(): void {
    this.running ??= this.run().finally(() => {
      this.running = undefined;
      if (!this.controller.signal.aborted && this.attempted < this.requested) this.schedule();
    });
  }

  private async run(): Promise<void> {
    const { signal } = this.controller;
    while (!signal.aborted && this.attempted < this.requested) {
      const revision = this.attempted = this.requested;
      const stale = () => signal.aborted || revision !== this.requested;
      const started = Date.now();
      try {
        const target = this.target;
        const functions = await previewFunctions(await fs.readFile(target.file, 'utf8'));
        if (stale()) continue;
        const fn = matchFunction(functions, target.fn);
        if (!fn) throw new Error('Could not find ' + target.fn.name + '. Select a View function again.');
        const changed = fn.call !== target.fn.call || fn.needsInput !== target.fn.needsInput;
        target.fn = fn;
        if (changed) this.showCall();
        if (fn.needsInput && !target.customCall) {
          this.status('Sample needed', 'Complete the sample call and press Enter to preview this function.');
          continue;
        }
        this.status('Building', this.frame ? '' : 'Building preview…');
        if (this.sdkRevision !== this.configuredRevision) {
          const next = this.sdkRevision;
          const sdk = await this.sdks.resolve(this.project.root, false);
          const tools = sdk && await preparePreviewToolchain(this.tasks, this.project, sdk);
          if (stale()) continue;
          if (!sdk || !tools) throw new Error('Select a compatible SDK to refresh this preview.');
          this.build = await this.build.reconfigure(sdk, tools);
          this.configuredRevision = next;
          this.fingerprint = undefined;
        }
        await this.build.compile(this.tasks, signal, target.file, target.customCall ?? fn.call);
        if (stale()) continue;
        const fingerprint = await this.build.fingerprint();
        if (this.active && !this.reload && fingerprint === this.fingerprint && !stale()) {
          this.status('', '');
          continue;
        }
        if (stale()) continue;
        const program = await this.build.stage();
        if (stale()) {
          await program.dispose();
          continue;
        }
        const runner: PreviewRunner = this.starting = new PreviewRunner(program, this.size, frame => {
          if (this.active === runner) this.display(frame);
        }, error => {
          if (this.active !== runner) return;
          this.log.appendLine(error.message);
          this.fingerprint = undefined;
          this.status('Stopped', error.message);
        }, line => this.log.append(line));
        const frame = await runner.firstFrame;
        if (stale()) continue;

        const previous = this.active;
        this.active = runner;
        this.fingerprint = fingerprint;
        this.reload = false;
        this.starting = undefined;
        this.display(frame);
        this.status('', '');
        this.log.appendLine('Preview #' + revision + ' ready in ' + (Date.now() - started) + ' ms.');
        await previous?.stop();
      } catch (error) {
        if (!stale()) {
          const message = error instanceof Error ? error.message : String(error);
          this.log.appendLine(message);
          this.status('Failed', (this.frame ? 'Showing last successful preview. ' : '') + message);
        }
      } finally {
        await this.starting?.stop();
        this.starting = undefined;
      }
    }
  }

  async close(): Promise<void> {
    this.controller.abort();
    clearTimeout(this.timer);
    this.subscriptions.forEach(subscription => subscription.dispose());
    this.panel.dispose();
    const active = this.active;
    this.active = undefined;
    await Promise.all([this.running, this.starting?.stop(), active?.stop()]);
    await this.build.close();
  }
}

export class LivePreviews implements vscode.Disposable {
  private readonly log = vscode.window.createOutputChannel('HuxerUI Live Preview');
  private readonly sessions = new Map<string, PreviewSession>();
  private readonly opening = new Map<string, Promise<void>>();
  private readonly closing = new Map<string, Promise<void>>();
  private disposed = false;
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onChange = this.changed.event;

  has(key: string): boolean { return this.sessions.has(key); }
  roots(): string[] { return [...this.sessions.keys()]; }

  constructor(private readonly sdks: SdkSelection, private readonly tasks: HuxerTasks,
              private readonly index: ResourceIndex, private readonly store: ProjectStore,
              private readonly templates: vscode.Uri) {}

  async open(project: Project, selection?: PreviewTarget): Promise<void> {
    if (project.buildSystem !== 'cmake' || !hostTarget) {
      throw new Error('Open a HuxerUI CMake application or library preview on a desktop host.');
    }
    if (this.disposed || !vscode.workspace.isTrusted) return;
    const target = selection ?? await selectFunction(project, this.store);
    if (!target || this.disposed) return;
    const key = project.root.toString();
    const pending = this.opening.get(key);
    if (pending) await pending;
    if (this.disposed) return;
    const session = this.sessions.get(key);
    if (session) {
      session.reveal(target);
      return;
    }
    const opening = this.start(project, key, target).finally(() => this.opening.delete(key));
    this.opening.set(key, opening);
    await opening;
  }

  private async start(project: Project, key: string, target: PreviewTarget): Promise<void> {
    await this.closing.get(key);
    const sdk = await this.sdks.resolve(project.root);
    const tools = sdk && await preparePreviewToolchain(this.tasks, project, sdk);
    if (!sdk || !tools || this.disposed || !vscode.workspace.getWorkspaceFolder(project.root)) {
      return;
    }
    const build = await PreviewBuild.open(project, sdk, tools, this.templates.fsPath);
    if (this.disposed || !vscode.workspace.getWorkspaceFolder(project.root)) {
      await build.close();
      return;
    }
    let panel: vscode.WebviewPanel | undefined;
    try {
      panel = vscode.window.createWebviewPanel('huxerui.preview', 'HuxerUI Preview',
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
        { enableScripts: true, localResourceRoots: [this.templates], retainContextWhenHidden: true });
      panel.iconPath = vscode.Uri.joinPath(this.templates, '..', 'huxerui.png');
      const session = new PreviewSession(project, target, this.tasks, this.log, build, this.sdks, this.index, this.store,
        panel, this.templates, () => this.close(key));
      this.sessions.set(key, session);
      this.changed.fire();
    } catch (error) {
      panel?.dispose();
      await build.close();
      throw error;
    }
  }

  close(key: string): void {
    const session = this.sessions.get(key);
    if (session) {
      this.sessions.delete(key);
      this.changed.fire();
      const cleanup = session.close().catch(error => console.error(error)).finally(() => this.closing.delete(key));
      this.closing.set(key, cleanup);
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    for (const key of this.sessions.keys()) {
      this.close(key);
    }
    await Promise.allSettled([...this.opening.values(), ...this.closing.values()]);
    this.log.dispose();
    this.changed.dispose();
  }
}
