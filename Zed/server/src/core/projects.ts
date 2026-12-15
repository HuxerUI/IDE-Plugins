import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { isSameOrInside, realpathOrSame } from './util';

export const targets = ['windows', 'macos', 'linux', 'android', 'ios', 'web'] as const;
export type Target = typeof targets[number];
export type MobileTarget = 'android' | 'ios';
export type DesktopTarget = 'windows' | 'macos' | 'linux';
export type BuildSystem = 'cmake' | 'mcpp';

export interface Project {
  workspaceRoot: string;
  root: string;
  buildSystem: BuildSystem;
  platforms: Target[];
  preview?: string;
  runnable: boolean;
}

const hostTargets: Partial<Record<NodeJS.Platform, DesktopTarget>> = {
  win32: 'windows',
  darwin: 'macos',
  linux: 'linux',
};

export const hostTarget: DesktopTarget | undefined = hostTargets[process.platform];

export function isTarget(value: unknown): value is Target {
  return typeof value === 'string' && (targets as readonly string[]).includes(value);
}

export function isMobile(target: unknown): target is MobileTarget {
  return target === 'android' || target === 'ios';
}

export function canBuild(target: Target): boolean {
  return target === hostTarget ||
    (hostTarget !== undefined && (target === 'android' || target === 'web')) ||
    (hostTarget === 'macos' && target === 'ios');
}

export function debugTargets(project: Project): Exclude<Target, 'web'>[] {
  if (project.buildSystem !== 'cmake') return [];
  return project.platforms.filter((target): target is Exclude<Target, 'web'> =>
    target !== 'web' && (target === hostTarget || (isMobile(target) && canBuild(target))));
}

export const ignoredDirectoryNames = new Set([
  '.git', '.huxerui', '.zed', '.vscode', 'build', 'dist', 'node_modules', '_deps', 'out', 'target',
]);

export function isIgnoredDirectoryName(name: string): boolean {
  return ignoredDirectoryNames.has(name) ||
    name.startsWith('build-') ||
    name.startsWith('cmake-build-');
}

async function readText(directory: string, filename: string): Promise<string> {
  return fs.readFile(path.join(directory, filename), 'utf8').catch(() => '');
}

async function readPlatforms(directory: string): Promise<Target[]> {
  const entries = await fs.readdir(path.join(directory, 'platform'), { withFileTypes: true }).catch(() => []);
  return entries
    .filter(entry => entry.isDirectory() || entry.isSymbolicLink())
    .map(entry => entry.name)
    .filter(isTarget)
    .sort();
}

export async function inspectProjects(workspaceRoot: string, root = workspaceRoot): Promise<Project[]> {
  const [cmake, cmakeProject, manifest, rules] = await Promise.all([
    readText(root, 'CMakeLists.txt'),
    readText(root, 'HuxerUIProject.cmake'),
    readText(root, 'mcpp.toml'),
    readText(root, 'build.mcpp'),
  ]);
  const projects: Project[] = [];
  if (cmake && (cmakeProject || /\b(?:huxerui_add_(?:app|library)|find_package\s*\(\s*HuxerUI|HuxerUI::)/i.test(cmake))) {
    const previewRoot = path.join(root, 'examples', 'preview');
    const preview = (await readText(previewRoot, 'CMakeLists.txt')) ? previewRoot : undefined;
    const platforms = await readPlatforms(preview ?? root);
    projects.push({
      workspaceRoot,
      root,
      buildSystem: 'cmake',
      platforms,
      preview,
      runnable: platforms.length > 0,
    });
  }
  if (manifest && (
    /\bhuxerui\.huxerui\b/.test(manifest) ||
    /\bhuxerui\s*=\s*\{\s*path\s*=/.test(manifest) ||
    /\bimport\s+huxerui\.rules\s*;/.test(rules)
  )) {
    const runnable = /^\s*(?:kind|type)\s*=\s*["'](?:app|bin|exe)["']/m.test(manifest);
    projects.push({
      workspaceRoot,
      root,
      buildSystem: 'mcpp',
      platforms: runnable ? await readPlatforms(root) : [],
      runnable,
    });
  }
  return projects;
}

const markerFiles = new Set(['HuxerUIProject.cmake', 'CMakeLists.txt', 'mcpp.toml', 'build.mcpp']);

async function collectCandidateDirs(workspaceRoot: string, maxDepth = 5): Promise<string[]> {
  const roots = new Set<string>([path.resolve(workspaceRoot)]);
  const queue: { dir: string; depth: number }[] = [{ dir: path.resolve(workspaceRoot), depth: 0 }];
  while (queue.length) {
    const { dir, depth } = queue.shift()!;
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.isFile() && markerFiles.has(entry.name)) {
        roots.add(dir);
      } else if (entry.isDirectory() && depth < maxDepth && !isIgnoredDirectoryName(entry.name)) {
        queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
      }
    }
  }
  return [...roots];
}

export async function discoverProjects(workspaceRoots: string[]): Promise<Project[]> {
  const found: Project[] = [];
  for (const workspaceRoot of workspaceRoots) {
    const resolvedRoot = path.resolve(workspaceRoot);
    const candidates = await collectCandidateDirs(resolvedRoot);
    const batches = await Promise.all(candidates.map(dir => inspectProjects(resolvedRoot, dir)));
    found.push(...batches.flat());
  }
  const previews = new Set(found.map(project => project.preview && realpathOrSame(project.preview)).filter(Boolean));
  return found
    .filter(project => !previews.has(realpathOrSame(project.root)))
    .sort((a, b) => a.root.localeCompare(b.root));
}

export function findOwnerProject(projects: Project[], filePath: string): Project | undefined {
  const target = realpathOrSame(filePath);
  const matches = projects.filter(project => isSameOrInside(realpathOrSame(project.root), target));
  if (!matches.length) return undefined;
  matches.sort((a, b) => b.root.length - a.root.length);
  return matches[0];
}
