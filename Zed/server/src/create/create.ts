import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as path from 'node:path';
import { promisify } from 'node:util';
import createWizardHtml from '../../assets/create/wizard.html';
import { BuildSystem, discoverProjects, isTarget, Target, targets } from '../core/projects';
import { resolveSdk, Sdk, sdkCommand, sdkEnvironment, SdkSettings } from '../core/sdk';
import { writeZedWorkspaceConfigs } from '../editor/tasks';
import { openUrlInBrowser } from '../core/util';

const execFileAsync = promisify(execFile);

export interface ProjectInput {
  kind: 'app' | 'library';
  name: string;
  projectId: string;
  parent: string;
  buildSystem: BuildSystem;
  platforms: Target[];
  template?: 'app' | 'navigation';
  includeAgentSkills?: boolean;
}

export interface CreateProjectResult {
  root: string;
  kind: 'app' | 'library';
  buildSystem: BuildSystem;
  platforms: Target[];
  projectId: string;
  sdk: string;
  tasksPath?: string;
  debugPath?: string;
  output: string;
}

export const defaultAppPlatforms: readonly Target[] = targets.filter(target => target !== 'web');

export function isProjectName(name: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_-]*$/.test(name);
}

export function defaultProjectId(name: string): string {
  const cleaned = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const segment = cleaned && /^[a-z]/.test(cleaned) ? cleaned : 'app' + cleaned;
  return `com.example.${segment}`;
}

export function projectIdError(id: string): string | undefined {
  if (!id) return 'Enter a project ID.';
  if (!/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/.test(id)) {
    return 'Use a lowercase reverse-domain project ID such as com.example.myapp. Start each segment with a letter.';
  }
  return undefined;
}

export function createArguments(input: ProjectInput, help: string): string[] {
  const flag = help.includes('--build-system') ? '--build-system' : '--build';
  const args = ['create', input.kind, input.name, flag, input.buildSystem];
  if (input.includeAgentSkills === false) args.push('--agent', 'none');
  if (help.includes('--yes')) args.push('--yes');
  if (input.buildSystem === 'cmake') {
    args.push('--id', input.projectId);
    if (input.kind === 'app' && !input.platforms.length) {
      throw new Error('Select at least one application platform.');
    }
    if (input.platforms.length) {
      args.push('--platform', input.platforms.join(','));
    }
  }
  if (input.kind === 'app' && input.buildSystem === 'mcpp' && input.template) {
    args.push('--template', input.template);
  }
  return args;
}

export async function validateProjectInput(input: ProjectInput): Promise<string> {
  if (!isProjectName(input.name)) {
    throw new Error('Start the project name with a letter and use only letters, digits, underscores, or hyphens.');
  }
  if (input.kind === 'library' && /[-_](?:[-_]|$)/.test(input.name)) {
    throw new Error('Use single separators between words in a library name.');
  }
  if (input.buildSystem === 'cmake') {
    const idErr = projectIdError(input.projectId);
    if (idErr) throw new Error(idErr);
  }
  const parent = path.resolve(input.parent);
  const parentStat = await fs.stat(parent).catch(() => undefined);
  if (!parentStat?.isDirectory()) {
    throw new Error(`Parent directory does not exist: ${parent}`);
  }
  const destination = path.join(parent, input.name);
  const existing = await fs.stat(destination).catch(() => undefined);
  if (existing) {
    throw new Error(`Target path already exists: ${destination}`);
  }
  return destination;
}

export async function createProject(
  partial: {
    kind?: 'app' | 'library';
    name: string;
    parent: string;
    buildSystem?: BuildSystem;
    platforms?: Target[];
    projectId?: string;
    template?: 'app' | 'navigation';
    includeAgentSkills?: boolean;
    sdk?: Sdk;
  },
  sdkSettings: SdkSettings = {},
): Promise<CreateProjectResult> {
  const kind = partial.kind ?? 'app';
  const buildSystem: BuildSystem = partial.buildSystem ?? 'cmake';
  const platforms: Target[] = partial.platforms
    ? partial.platforms.filter(isTarget)
    : (kind === 'app' && buildSystem === 'cmake' ? [...defaultAppPlatforms] : []);
  const projectId = (partial.projectId?.trim() || defaultProjectId(partial.name)).toLowerCase();

  const input: ProjectInput = {
    kind,
    name: partial.name.trim(),
    projectId,
    parent: path.resolve(partial.parent),
    buildSystem,
    platforms,
    template: partial.template,
    includeAgentSkills: partial.includeAgentSkills ?? true,
  };

  const destination = await validateProjectInput(input);
  const sdk = partial.sdk ?? (await resolveSdk(input.parent, sdkSettings));
  if (!sdk) {
    throw new Error(
      'Could not find a HuxerUI SDK (0.5.0+). Install the HuxerUI SDK or set HUXERUI_HOME / lsp.huxerui.settings.sdk.',
    );
  }

  const help = await sdkCommand(sdk, ['--help'], sdk.root);
  const args = createArguments(input, help);
  const { stdout, stderr } = await execFileAsync(sdk.cli, args, {
    cwd: input.parent,
    env: sdkEnvironment(sdk),
    timeout: 120_000,
    windowsHide: true,
  }).catch(error => {
    const failure = error as { stdout?: string; stderr?: string; message?: string };
    throw new Error(
      `HuxerUI project creation failed: ${failure.stderr?.trim() || failure.stdout?.trim() || failure.message || String(error)}`,
    );
  });

  if (input.kind === 'library' && input.buildSystem === 'cmake' && input.platforms.includes('web')) {
    const webSources = path.join(destination, 'platform', 'web', 'src');
    const exists = await fs.stat(webSources).then(stat => stat.isDirectory(), () => false);
    if (!exists) {
      await fs.mkdir(webSources, { recursive: true });
      await fs.writeFile(path.join(webSources, '.gitkeep'), '', 'utf8');
    }
  }

  // Generate .zed/tasks.json & .zed/debug.json inside the newly created project.
  let tasksPath: string | undefined;
  let debugPath: string | undefined;
  const discovered = await discoverProjects([destination]);
  if (discovered.length) {
    const configs = await writeZedWorkspaceConfigs(destination, discovered, sdk, sdkSettings);
    tasksPath = configs.tasksPath;
    debugPath = configs.debugPath;
  }

  return {
    root: destination,
    kind,
    buildSystem,
    platforms,
    projectId,
    sdk: `${sdk.version} (${sdk.root})`,
    tasksPath,
    debugPath,
    output: [stdout.trim(), stderr.trim()].filter(Boolean).join('\n'),
  };
}

export type ParsedCreateCommand =
  | { mode: 'wizard'; parent: string; sdk?: string }
  | {
      mode: 'create';
      kind: 'app' | 'library';
      name: string;
      parent: string;
      buildSystem: BuildSystem;
      platforms?: Target[];
      projectId?: string;
      template?: 'app' | 'navigation';
      includeAgentSkills: boolean;
      sdk?: string;
    };

export function parseCreateCliArgs(args: string[], defaultParent: string): ParsedCreateCommand {
  let parent = defaultParent;
  let sdk: string | undefined;
  let buildSystem: BuildSystem = 'cmake';
  let platforms: Target[] | undefined;
  let projectId: string | undefined;
  let template: 'app' | 'navigation' | undefined;
  let includeAgentSkills = true;
  const positional: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === '--parent' && i + 1 < args.length) {
      parent = args[++i];
    } else if (token === '--sdk' && i + 1 < args.length) {
      sdk = args[++i];
    } else if ((token === '--build-system' || token === '--build') && i + 1 < args.length) {
      const value = args[++i].toLowerCase();
      if (value !== 'cmake' && value !== 'mcpp') {
        throw new Error(`Invalid build system "${value}": expected cmake or mcpp.`);
      }
      buildSystem = value;
    } else if ((token === '--platform' || token === '--platforms') && i + 1 < args.length) {
      const list = args[++i].split(',').map(item => item.trim().toLowerCase()).filter(Boolean);
      for (const item of list) {
        if (!isTarget(item)) throw new Error(`Unknown platform "${item}". Valid: ${targets.join(', ')}`);
      }
      platforms = list as Target[];
    } else if (token === '--id' && i + 1 < args.length) {
      projectId = args[++i];
    } else if (token === '--template' && i + 1 < args.length) {
      const value = args[++i].toLowerCase();
      if (value !== 'app' && value !== 'navigation') {
        throw new Error(`Invalid mcpp template "${value}": expected app or navigation.`);
      }
      template = value;
    } else if (token === '--no-agent' || token === '--no-skills') {
      includeAgentSkills = false;
    } else if (token === '--agent' && i + 1 < args.length) {
      const value = args[++i].toLowerCase();
      includeAgentSkills = value !== 'none';
    } else if (!token.startsWith('-')) {
      positional.push(token);
    }
  }

  if (!positional.length || positional[0] === 'wizard' || positional[0] === 'ui') {
    return { mode: 'wizard', parent, sdk };
  }

  let kind: 'app' | 'library' = 'app';
  let name: string | undefined;
  if (positional[0] === 'app' || positional[0] === 'library') {
    kind = positional[0];
    name = positional[1];
  } else {
    name = positional[0];
  }
  if (!name) {
    throw new Error('Specify a project name, e.g. `/huxerui-create app MyApp` or `/huxerui-create` to open the wizard.');
  }

  return { mode: 'create', kind, name, parent, buildSystem, platforms, projectId, template, includeAgentSkills, sdk };
}

// --- Browser-Based Project Creation Wizard (Zero External Dependencies) ---

function escapeHtml(text: string): string {
  return text.replace(/[<>&"]/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[ch]!));
}

export function renderCreateWizardHtml(token: string, defaultParent: string, detectedSdk?: Sdk): string {
  const defaultChecked = new Set<Target>(defaultAppPlatforms);
  const platformCheckboxes = targets.map(t => {
    const checked = defaultChecked.has(t) ? ' checked' : '';
    return `<label class="chip"><input type="checkbox" name="platforms" value="${t}"${checked} /> ${t}</label>`;
  }).join('\n          ');

  const sdkHint = detectedSdk
    ? `Detected SDK ${escapeHtml(detectedSdk.version)} (${escapeHtml(detectedSdk.root)})`
    : 'No SDK auto-detected; enter an SDK path below or install the HuxerUI SDK first.';
  const sdkPlaceholder = detectedSdk ? escapeHtml(detectedSdk.root) : '/path/to/HuxerUI';

  return createWizardHtml
    .replaceAll('__SDK_HINT__', sdkHint)
    .replaceAll('__DEFAULT_PARENT__', escapeHtml(defaultParent))
    .replaceAll('__PLATFORM_CHECKBOXES__', platformCheckboxes)
    .replaceAll('__SDK_PLACEHOLDER__', sdkPlaceholder)
    .replaceAll('__TOKEN_JSON__', JSON.stringify(token));
}

export async function runCreateWizardServer(defaultParent: string, sdkSettings: SdkSettings = {}): Promise<void> {
  const token = randomBytes(16).toString('hex');
  const detectedSdk = await resolveSdk(defaultParent, sdkSettings).catch(() => undefined);

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (reqUrl.searchParams.get('token') !== token) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Forbidden');
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(renderCreateWizardHtml(token, defaultParent, detectedSdk));
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/close') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"closed":true}');
      setTimeout(() => { server.close(); process.exit(0); }, 50);
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/create') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          kind?: 'app' | 'library';
          buildSystem?: BuildSystem;
          name: string;
          parent: string;
          projectId?: string;
          platforms?: Target[];
          template?: 'app' | 'navigation';
          includeAgentSkills?: boolean;
          sdk?: string;
        };
        const { sdk: sdkPath, ...projectFields } = body;
        const created = await createProject(projectFields, { ...sdkSettings, ...(sdkPath ? { sdk: sdkPath } : {}) });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(created));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Could not bind HuxerUI project wizard port.');
  }
  const url = `http://127.0.0.1:${addr.port}/?token=${token}`;
  // Signal parent launcher and open browser.
  process.stdout.write(`READY ${url}\n`);
  openUrlInBrowser(url);

  // Auto-shutdown after 15 minutes of inactivity.
  const idle = setTimeout(() => { server.close(); process.exit(0); }, 15 * 60_000);
  idle.unref();
}

export async function spawnCreateWizard(scriptPath: string, defaultParent: string, sdk?: string): Promise<string> {
  const args = [scriptPath, 'create-wizard-daemon', '--parent', defaultParent];
  if (sdk) args.push('--sdk', sdk);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Timed out starting HuxerUI project creation wizard. ${stderr}`.trim()));
    }, 10_000);
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.stdout.setEncoding('utf8').on('data', chunk => {
      const match = /READY (http:\/\/127\.0\.0\.1:\d+\/\?token=[a-f0-9]+)/.exec(chunk);
      if (match) {
        clearTimeout(timer);
        child.stdout.destroy();
        child.stderr.destroy();
        child.unref();
        resolve(match[1]);
      }
    });
    child.once('error', err => {
      clearTimeout(timer);
      reject(err);
    });
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`Project creation wizard exited early (${code}): ${stderr.trim()}`));
    });
  });
}
