import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { promisify } from 'node:util';
import * as vscode from 'vscode';
import { isMobile } from './devices';
import { hostTarget, Project, Target } from './projects';
import { Sdk, sdkEnvironment } from './sdk';
import { msvcEnvironment } from './sourceSdk';
import { Action, HuxerTasks } from './tasks';

const execFileAsync = promisify(execFile);
type Operation = 'build' | 'run' | 'package';

interface ToolchainRequest {
  target: Target;
  operation: Operation;
  device?: string;
  abis?: string[];
  hostOnly?: boolean;
}

interface Check {
  id: string;
  status: string;
  label: string;
  detail?: string;
  path?: string;
}

interface Plan {
  schema: 1;
  operation: Operation;
  targets: { platform: Target; ready: boolean; requires: string[] }[];
  checks: Check[];
  actions: { kind: 'automatic' | 'manual'; description: string }[];
  projectErrors: string[];
}

export function toolchainOperation(action: Action): Operation {
  return action === 'run' || action === 'watch' ? 'run' : action === 'package' ? 'package' : 'build';
}

function requireProject(project: Project): void {
  if (!vscode.workspace.isTrusted || !vscode.workspace.getWorkspaceFolder(project.root)) {
    throw new Error('Open the project in a trusted workspace to prepare its toolchain.');
  }
}

async function diagnose(project: Project, sdk: Sdk, request: ToolchainRequest, flags: string[]): Promise<Plan> {
  requireProject(project);
  let output: string;
  try {
    ({ stdout: output } = await execFileAsync(sdk.cli, ['doctor', ...flags, '--json'], {
      cwd: project.root.fsPath, env: sdkEnvironment(sdk), windowsHide: true, timeout: 60_000,
    }));
  } catch (error) {
    const failure = error as { code?: number; stdout?: string; stderr?: string };
    if (failure.code !== 1 || !failure.stdout) {
      throw new Error('HuxerUI could not check the toolchain. ' + (failure.stderr?.trim() || String(error)));
    }
    // Missing tools and invalid projects still produce a complete plan.
    output = failure.stdout;
  }

  try {
    const plan = JSON.parse(output) as Plan;
    if (plan.schema === 1 && plan.operation === request.operation && Array.isArray(plan.targets) &&
        plan.targets.length === 1 && plan.targets[0].platform === request.target &&
        typeof plan.targets[0].ready === 'boolean' && Array.isArray(plan.targets[0].requires) &&
        Array.isArray(plan.checks) && Array.isArray(plan.actions) && Array.isArray(plan.projectErrors)) {
      return plan;
    }
  } catch {
    // An unexpected CLI response cannot authorize installing any tools.
  }
  throw new Error('The selected SDK CLI returned an invalid toolchain plan. Update the SDK or rebuild its source CLI.');
}

function outstanding(plan: Plan): Check[] {
  return plan.checks.filter(check => check.status !== 'ready' && plan.targets[0].requires.includes(check.id));
}

function toolsReady(plan: Plan, request: ToolchainRequest): boolean {
  if (!request.hostOnly && plan.projectErrors.length) {
    throw new Error(plan.projectErrors.join('\n'));
  }
  if (plan.targets[0].ready) {
    return true;
  }
  const missing = outstanding(plan);
  // Device selection can finish after installation, even when setup reports an incomplete run environment.
  return request.operation === 'run' && isMobile(request.target) &&
    missing.length === 1 && missing[0].id === request.target + '.device';
}

function remediation(plan: Plan): string {
  const details = plan.actions.filter(action => action.kind === 'manual').map(action => action.description);
  return (details.length ? details : outstanding(plan).map(check =>
    check.label + (check.detail ? ': ' + check.detail : ''))).join('\n');
}

function toolchainFlags(project: Project, sdk: Sdk, target: Target, operation: Operation): string[] {
  const flags = [target, '--operation', operation];
  if (project.buildSystem === 'cmake') flags.push('--sdk', sdk.root);
  return flags;
}

export async function showEnvironment(project: Project, sdk: Sdk, target: Target): Promise<boolean> {
  const operation = 'run';
  const plan = await diagnose(project, sdk, { target, operation }, toolchainFlags(project, sdk, target, operation));
  const checks = plan.checks.filter(check => plan.targets[0].requires.includes(check.id));
  const items = [
    ...plan.projectErrors.map(label => ({ label: '$(error) ' + label })),
    ...checks.map(check => ({
      label: (check.status === 'ready' ? '$(pass) ' : '$(warning) ') + check.label,
      description: check.status, detail: check.detail || check.path,
    })),
    ...plan.actions.map(action => ({ label: '$(tools) ' + action.description, description: action.kind })),
  ];
  const setup = { label: '$(gear) Set Up Toolchain' };
  if (plan.actions.length) items.push(setup);
  const chosen = await vscode.window.showQuickPick(items, {
    title: 'HuxerUI · ' + target + ' · ' + (plan.targets[0].ready ? 'Ready' : 'Needs attention'),
    placeHolder: 'Environment for Run · ' + sdk.version, matchOnDetail: true,
  });
  return chosen === setup;
}

async function prepareToolchainPlan(
  tasks: HuxerTasks, project: Project, sdk: Sdk, request: ToolchainRequest, standalone = false,
): Promise<Plan | undefined> {
  const flags = toolchainFlags(project, sdk, request.target, request.operation);
  if (request.device) {
    flags.push('--device', request.device);
  }
  if (request.abis?.length) {
    flags.push('--abi', request.abis.join(','));
  }
  let plan = await diagnose(project, sdk, request, flags);
  if (toolsReady(plan, request)) {
    return plan;
  }

  if (!plan.actions.some(action => action.kind === 'automatic')) {
    throw new Error(remediation(plan) || 'The selected toolchain is unavailable.');
  }
  const confirmLabel = standalone ? 'Install' : 'Install and Continue';
  const detail = plan.actions.map(action => action.description).join('\n');
  const code = await tasks.installToolchain(project, {
    executable: sdk.cli, args: ['setup', ...flags, '--yes'], cwd: project.root.fsPath, env: sdkEnvironment(sdk),
  }, request.target, async () => {
    const selected = await vscode.window.showInformationMessage(
      'Prepare the ' + request.target + ' toolchain for ' + path.basename(project.root.fsPath) + '?',
      { modal: true, detail }, confirmLabel);
    if (selected === confirmLabel) {
      requireProject(project);
      return true;
    }
    return false;
  });
  if (code === undefined || code === 3 || code === 130) {
    return undefined;
  }
  if (code === 4) {
    throw new Error('Restart this host to finish installing the HuxerUI toolchain, then try again.');
  }
  if (code !== 0 && code !== 1) {
    throw new Error('HuxerUI toolchain setup exited with code ' + code + '. See the task terminal.');
  }
  plan = await diagnose(project, sdk, request, flags);
  if (!toolsReady(plan, request)) {
    throw new Error([remediation(plan), 'See the toolchain task terminal for installation details.'].filter(Boolean).join('\n'));
  }
  return plan;
}

export async function prepareToolchain(
  tasks: HuxerTasks, project: Project, sdk: Sdk, request: ToolchainRequest, standalone = false,
): Promise<boolean> {
  return Boolean(await prepareToolchainPlan(tasks, project, sdk, request, standalone));
}

export interface PreviewToolchain {
  cmake: string;
  generator: string;
  env: NodeJS.ProcessEnv;
}

export async function preparePreviewToolchain(tasks: HuxerTasks, project: Project, sdk: Sdk):
  Promise<PreviewToolchain | undefined> {
  if (!hostTarget) throw new Error('Live Preview needs a desktop C++ toolchain.');
  const header = await fs.readFile(path.join(sdk.root, 'include', 'huxerui', 'app.h'), 'utf8').catch(() => '');
  if (!header.includes('CreateOffscreenSession(')) {
    throw new Error('Live Preview requires a HuxerUI SDK with offscreen rendering (0.6.0 or newer).');
  }
  // The preview supplies the desktop entry point even for mobile-only projects.
  const plan = await prepareToolchainPlan(tasks, project, sdk, { target: hostTarget, operation: 'build', hostOnly: true });
  if (!plan) return;
  const cmake = plan.checks.find(check => check.id === 'cmake' && check.status === 'ready')?.path;
  if (!cmake || !path.isAbsolute(cmake)) {
    throw new Error('The selected SDK did not identify the CMake executable.');
  }
  const windows = hostTarget === 'windows';
  let env = sdkEnvironment(sdk);
  if (windows && !env.VCToolsInstallDir) env = await msvcEnvironment(env);
  const pathKey = Object.keys(env).find(key => key.toUpperCase() === 'PATH') ?? 'PATH';
  env[pathKey] = [path.dirname(cmake), env[pathKey]].filter(Boolean).join(path.delimiter);
  const ninja = windows ? 'ninja.exe' : 'ninja';
  const dirs = env[pathKey].split(path.delimiter).filter(path.isAbsolute);
  const found = await Promise.all(dirs.map(dir => fs.stat(path.join(dir, ninja)).then(stat => stat.isFile(), () => false)));
  const generator = found.includes(true) ? 'Ninja' : windows ? 'NMake Makefiles' : 'Unix Makefiles';
  return { cmake, generator, env };
}
