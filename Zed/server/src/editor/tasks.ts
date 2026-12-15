import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { SourceFiles } from '../core/generated';
import { canBuild, debugTargets, hostTarget, Project, Target } from '../core/projects';
import { Sdk } from '../core/sdk';

export interface ZedTaskTemplate {
  label: string;
  command: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  use_new_terminal?: boolean;
  allow_concurrent_runs?: boolean;
  reveal?: 'always' | 'no_focus' | 'never';
  tags?: string[];
}

export interface ZedDebugScenarioEntry {
  label: string;
  adapter: string;
  request: 'launch' | 'attach';
  target: Exclude<Target, 'web'>;
  project?: string;
  sdk?: string;
}

const targetLabels: Record<Target, string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
  android: 'Android',
  ios: 'iOS Simulator',
  web: 'Web',
};

export function buildZedTasks(project: Project, sdk?: Sdk): ZedTaskTemplate[] {
  const cwd = project.preview ?? project.root;
  const relCwd = path.relative(project.workspaceRoot, cwd).split(path.sep).join('/');
  const zedCwd = relCwd ? `$ZED_WORKTREE_ROOT/${relCwd}` : '$ZED_WORKTREE_ROOT';
  const cli = sdk?.cli ?? 'huxerui';
  const env = sdk ? { HUXERUI_HOME: sdk.root } : undefined;
  const sdkArgs = sdk ? ['--sdk', sdk.root] : [];
  const projectLabel = path.basename(project.root);

  const tasks: ZedTaskTemplate[] = [];

  if (project.buildSystem === 'mcpp' && !project.platforms.length) {
    tasks.push(
      {
        label: `HuxerUI (${projectLabel}): Build (mcpp)`,
        command: 'mcpp',
        args: ['build'],
        cwd: zedCwd,
        env,
        use_new_terminal: false,
      },
      {
        label: `HuxerUI (${projectLabel}): Run (mcpp)`,
        command: 'mcpp',
        args: ['run'],
        cwd: zedCwd,
        env,
        use_new_terminal: false,
      },
    );
    return tasks;
  }

  const buildable = project.platforms.filter(canBuild);
  const orderedTargets = hostTarget && buildable.includes(hostTarget)
    ? [hostTarget, ...buildable.filter(t => t !== hostTarget)]
    : buildable;

  const extraBuildSystem = project.buildSystem === 'mcpp' ? ['--build-system', 'mcpp'] : [];

  for (const target of orderedTargets) {
    const label = targetLabels[target];
    tasks.push(
      {
        label: `HuxerUI (${projectLabel}): Build ${label} (Debug)`,
        command: cli,
        args: ['build', target, '--config', 'debug', ...extraBuildSystem, ...sdkArgs],
        cwd: zedCwd,
        env,
        use_new_terminal: false,
      },
      {
        label: `HuxerUI (${projectLabel}): Run ${label} (Debug)`,
        command: cli,
        args: ['run', target, '--config', 'debug', ...extraBuildSystem, ...sdkArgs],
        cwd: zedCwd,
        env,
        use_new_terminal: false,
      },
      {
        label: `HuxerUI (${projectLabel}): Run ${label} with Watch`,
        command: cli,
        args: ['run', target, '--config', 'debug', '--watch', ...extraBuildSystem, ...sdkArgs],
        cwd: zedCwd,
        env,
        use_new_terminal: true,
        allow_concurrent_runs: false,
      },
      {
        label: `HuxerUI (${projectLabel}): Package ${label} (Release)`,
        command: cli,
        args: ['package', target, '--config', 'release', ...extraBuildSystem, ...sdkArgs],
        cwd: zedCwd,
        env,
        use_new_terminal: false,
      },
      {
        label: `HuxerUI (${projectLabel}): Diagnose ${label}`,
        command: cli,
        args: ['doctor', target, ...sdkArgs],
        cwd: zedCwd,
        env,
        use_new_terminal: false,
      },
    );
  }
  return tasks;
}

export function buildZedDebugScenarios(project: Project, sdk?: Sdk): ZedDebugScenarioEntry[] {
  const relProject = path.relative(project.workspaceRoot, project.root).split(path.sep).join('/');
  const projectLabel = path.basename(project.root);
  const targets = debugTargets(project);
  const ordered = hostTarget && targets.includes(hostTarget)
    ? [hostTarget, ...targets.filter(t => t !== hostTarget)]
    : targets;

  return ordered.map(target => ({
    label: `HuxerUI (${projectLabel}): Debug ${targetLabels[target]}`,
    adapter: 'huxerui',
    request: 'launch',
    target,
    ...(relProject ? { project: relProject } : {}),
    ...(sdk ? { sdk: sdk.root } : {}),
  }));
}

function mergeByLabel<T extends { label?: string }>(existing: T[], incoming: T[]): T[] {
  const incomingLabels = new Set(incoming.map(item => item.label).filter(Boolean));
  const preserved = existing.filter(item => !item.label || !incomingLabels.has(item.label));
  return [...preserved, ...incoming];
}

export async function writeZedWorkspaceConfigs(
  workspaceRoot: string,
  projects: Project[],
  sdk?: Sdk,
): Promise<{ tasksPath: string; debugPath: string; taskCount: number; debugCount: number }> {
  const zedDir = path.join(workspaceRoot, '.zed');
  await fs.mkdir(zedDir, { recursive: true });

  const tasksPath = path.join(zedDir, 'tasks.json');
  const debugPath = path.join(zedDir, 'debug.json');

  const newTasks = projects.flatMap(project => buildZedTasks(project, sdk));
  const newDebug = projects.flatMap(project => buildZedDebugScenarios(project, sdk));

  const existingTasks = await fs.readFile(tasksPath, 'utf8')
    .then(text => JSON.parse(text) as ZedTaskTemplate[])
    .catch(() => []);
  const existingDebug = await fs.readFile(debugPath, 'utf8')
    .then(text => JSON.parse(text) as ZedDebugScenarioEntry[])
    .catch(() => []);

  const mergedTasks = mergeByLabel(Array.isArray(existingTasks) ? existingTasks : [], newTasks);
  const mergedDebug = mergeByLabel(Array.isArray(existingDebug) ? existingDebug : [], newDebug);

  await fs.writeFile(tasksPath, JSON.stringify(mergedTasks, null, 2) + '\n', 'utf8');
  await fs.writeFile(debugPath, JSON.stringify(mergedDebug, null, 2) + '\n', 'utf8');

  return {
    tasksPath,
    debugPath,
    taskCount: newTasks.length,
    debugCount: newDebug.length,
  };
}

export interface CompileCommandEntry {
  directory: string;
  file: string;
  arguments?: string[];
  command?: string;
  output?: string;
}

async function findCompileCommandsFiles(buildRoot: string): Promise<{ file: string; mtimeMs: number }[]> {
  const found: { file: string; mtimeMs: number }[] = [];
  const queue = [buildRoot];
  while (queue.length) {
    const dir = queue.shift()!;
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        queue.push(fullPath);
      } else if (entry.isFile() && entry.name === 'compile_commands.json') {
        const stat = await fs.stat(fullPath).catch(() => undefined);
        if (stat) found.push({ file: fullPath, mtimeMs: stat.mtimeMs });
      }
    }
  }
  found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return found;
}

export async function exportCompileCommands(project: Project): Promise<{ outputPath: string; count: number }> {
  const baseRoot = project.preview ?? project.root;
  const searchDirs = [
    path.join(baseRoot, '.huxerui', 'build'),
    path.join(project.root, 'build', 'zed-live-preview'),
    path.join(baseRoot, 'build'),
  ];
  const candidates = (await Promise.all(searchDirs.map(findCompileCommandsFiles))).flat();
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  if (!candidates.length) {
    throw new Error('No compile_commands.json found in build output. Run a HuxerUI CMake build first.');
  }

  const raw = JSON.parse(await fs.readFile(candidates[0].file, 'utf8')) as CompileCommandEntry[];
  const sources = new SourceFiles(project.root);
  const remapped: CompileCommandEntry[] = [];

  for (const entry of raw) {
    const absoluteFile = path.isAbsolute(entry.file)
      ? entry.file
      : path.resolve(entry.directory, entry.file);
    const original = await sources.original(absoluteFile);
    if (!original) {
      remapped.push(entry);
      continue;
    }
    const updated: CompileCommandEntry = { ...entry, file: original };
    if (Array.isArray(entry.arguments)) {
      updated.arguments = entry.arguments.map(arg => (arg === entry.file || arg === absoluteFile ? original : arg));
    }
    if (typeof entry.command === 'string') {
      updated.command = entry.command.replaceAll(entry.file, original);
    }
    remapped.push(updated);
  }

  const outputPath = path.join(project.root, 'compile_commands.json');
  await fs.writeFile(outputPath, JSON.stringify(remapped, null, 2) + '\n', 'utf8');
  return { outputPath, count: remapped.length };
}
