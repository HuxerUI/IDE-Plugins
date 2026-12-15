import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { isIgnoredDirectoryName, Project } from '../core/projects';
import { isSameOrInside, Location, pathToFileUri } from '../core/util';

export type ResourceKind = 'images' | 'raw' | 'strings';

const cppKeywords = new Set((
  'alignas alignof and and_eq asm atomic_cancel atomic_commit atomic_noexcept auto bitand bitor bool break case catch ' +
  'char char8_t char16_t char32_t class compl concept const consteval constexpr constinit const_cast continue co_await ' +
  'co_return co_yield decltype default delete do double dynamic_cast else enum explicit export extern false float for ' +
  'friend goto if inline int long mutable namespace new noexcept not not_eq nullptr operator or or_eq private protected ' +
  'public reflexpr register reinterpret_cast requires return short signed sizeof static static_assert static_cast struct ' +
  'switch synchronized template this thread_local throw true try typedef typeid typename union unsigned using virtual ' +
  'void volatile wchar_t while xor xor_eq'
).split(' '));

// Match the identifiers emitted by the HuxerUI SDK resource compiler.
export function resourceIdentifier(key: string): string {
  const normalized = key.replace(/[^A-Za-z0-9]+/g, '_');
  const identifier = !normalized || /^\d/.test(normalized) ? '_' + normalized : normalized;
  return /^_[A-Z]/.test(identifier) || cppKeywords.has(identifier) ? 'resource_' + identifier : identifier;
}

export interface Resource {
  namespace: string;
  kind: ResourceKind;
  identifier: string;
  key: string;
  value?: string;
  filePath: string;
  location: Location;
  density?: number;
}

export interface ResourceRoot {
  namespace: string;
  directory: string;
}

async function findCMakeLists(root: string): Promise<string[]> {
  const results: string[] = [];
  const queue = [root];
  while (queue.length) {
    const dir = queue.shift()!;
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.isFile() && entry.name === 'CMakeLists.txt') {
        results.push(path.join(dir, entry.name));
      } else if (entry.isDirectory() && !isIgnoredDirectoryName(entry.name)) {
        queue.push(path.join(dir, entry.name));
      }
    }
  }
  return results;
}

export async function resourceRoots(project: Project): Promise<ResourceRoot[]> {
  const roots = new Map<string, ResourceRoot>();
  const add = (namespace: string, directory: string) => {
    const resolved = path.resolve(directory);
    if (/^[A-Za-z_]\w*$/.test(namespace) && isSameOrInside(path.resolve(project.root), resolved)) {
      roots.set(`${namespace}:${resolved}`, { namespace, directory: resolved });
    }
  };
  if (project.buildSystem === 'mcpp') {
    add('app', path.join(project.root, 'resources'));
    return [...roots.values()];
  }
  const files = await findCMakeLists(project.root);
  for (const file of files) {
    const dir = path.dirname(file);
    const text = await fs.readFile(file, 'utf8').catch(() => '');
    const cmake = text.replace(/^[ \t]*#.*$/gm, '');
    for (const match of cmake.matchAll(/\bRESOURCE_NAMESPACE\s+"?([A-Za-z_]\w*)"?\s*(?=\s|\))/g)) {
      add(match[1], path.join(dir, 'resources'));
    }
    for (const match of cmake.matchAll(/\bhuxerui_add_resources\s*\(([^)]*)\)/gi)) {
      const namespace = /\bNAMESPACE\s+"?([A-Za-z_]\w*)/.exec(match[1])?.[1];
      const location = /\bROOT\s+(?:"([^"]+)"|(\S+))/.exec(match[1]);
      if (!namespace || !location) continue;
      const rawDir = (location[1] ?? location[2]).replace(/^\$\{CMAKE_CURRENT_(?:SOURCE|LIST)_DIR\}\//, '');
      if (rawDir.includes('$')) continue;
      add(namespace, path.isAbsolute(rawDir) ? rawDir : path.join(dir, rawDir));
    }
  }
  return [...roots.values()];
}

async function readResources({ namespace, directory }: ResourceRoot): Promise<Resource[]> {
  const entries: Resource[] = [];
  const stringsFile = path.join(directory, 'strings', 'default.properties');
  const stringsUri = pathToFileUri(stringsFile);
  const data = await fs.readFile(stringsFile, 'utf8').catch(() => '');
  for (const [line, text] of data.split(/\r?\n/).entries()) {
    const match = /^([ \t]*)([^#=\s][^=]*?)\s*=\s*(.*?)\s*$/.exec(text);
    if (!match) continue;
    const [, indent, key, raw] = match;
    entries.push({
      namespace,
      kind: 'strings',
      identifier: resourceIdentifier(key),
      key,
      value: raw.replace(/^"(.*)"$/, '$1'),
      filePath: stringsFile,
      location: {
        uri: stringsUri,
        range: {
          start: { line, character: indent.length },
          end: { line, character: indent.length + key.length },
        },
      },
    });
  }

  for (const kind of ['images', 'raw'] as const) {
    const base = path.join(directory, kind);
    const dirs = [base];
    while (dirs.length) {
      const dir = dirs.shift()!;
      const files = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of files) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          dirs.push(fullPath);
          continue;
        }
        if (!entry.isFile() || entry.name.startsWith('.')) continue;
        const relative = path.relative(base, fullPath).split(path.sep).join('/');
        if (kind === 'images' && !/\.(?:png|jpe?g|svg)$/i.test(relative)) continue;
        const stem = kind === 'images' ? relative.replace(/\.[^.]+$/, '') : relative;
        const scale = kind === 'images' ? /@(\d+)x$/.exec(stem) : null;
        const key = scale ? stem.slice(0, scale.index) : stem;
        entries.push({
          namespace,
          kind,
          identifier: resourceIdentifier(key),
          key,
          density: scale ? Number(scale[1]) : 1,
          filePath: fullPath,
          location: {
            uri: pathToFileUri(fullPath),
            range: {
              start: { line: 0, character: 0 },
              end: { line: 0, character: 0 },
            },
          },
        });
      }
    }
  }
  return entries;
}

export interface ProjectResources {
  roots: ResourceRoot[];
  items: Resource[];
}

export class ResourceIndex {
  private readonly cache = new Map<string, Promise<ProjectResources>>();

  get(project: Project): Promise<ProjectResources> {
    const key = path.resolve(project.root);
    const cached = this.cache.get(key);
    if (cached) return cached;
    const loading = resourceRoots(project).then(async roots => {
      const items = (await Promise.all(roots.map(readResources))).flat();
      items.sort((a, b) => (a.density ?? 1) - (b.density ?? 1) || a.filePath.localeCompare(b.filePath));
      return { roots, items };
    });
    this.cache.set(key, loading);
    void loading.catch(() => {
      if (this.cache.get(key) === loading) this.cache.delete(key);
    });
    return loading;
  }

  clear(projectRoot?: string): void {
    if (projectRoot) {
      this.cache.delete(path.resolve(projectRoot));
    } else {
      this.cache.clear();
    }
  }
}
