import * as vscode from 'vscode';
import { excludeGenerated, Project } from './projects';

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

// Match the identifiers emitted by the SDK resource compiler.
function resourceIdentifier(key: string): string {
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
  location: vscode.Location;
  density?: number;
}

export interface ResourceRoot {
  namespace: string;
  directory: vscode.Uri;
}

function inside(root: vscode.Uri, file: vscode.Uri): boolean {
  return file.scheme === root.scheme && file.authority === root.authority && file.path.startsWith(root.path + '/');
}

export async function resourceRoots(project: Project): Promise<ResourceRoot[]> {
  const roots = new Map<string, ResourceRoot>();
  const add = (namespace: string, directory: vscode.Uri) => {
    if (/^[A-Za-z_]\w*$/.test(namespace) && inside(project.root, directory)) {
      roots.set(namespace + ':' + directory.toString(), { namespace, directory });
    }
  };
  if (project.buildSystem === 'mcpp') {
    add('app', vscode.Uri.joinPath(project.root, 'resources'));
    return [...roots.values()];
  }
  const files = await vscode.workspace.findFiles(new vscode.RelativePattern(project.root, '**/CMakeLists.txt'), excludeGenerated);
  for (const file of files) {
    const root = vscode.Uri.joinPath(file, '..');
    const text = await vscode.workspace.fs.readFile(file).then(data => Buffer.from(data).toString('utf8'), () => '');
    const cmake = text.replace(/^[ \t]*#.*$/gm, '');
    for (const match of cmake.matchAll(/\bRESOURCE_NAMESPACE\s+"?([A-Za-z_]\w*)"?\s*(?=\s|\))/g)) {
      add(match[1], vscode.Uri.joinPath(root, 'resources'));
    }
    for (const match of cmake.matchAll(/\bhuxerui_add_resources\s*\(([^)]*)\)/gi)) {
      const namespace = /\bNAMESPACE\s+"?([A-Za-z_]\w*)/.exec(match[1])?.[1];
      const location = /\bROOT\s+(?:"([^"]+)"|(\S+))/.exec(match[1]);
      if (!namespace || !location) continue;
      const dir = (location[1] ?? location[2]).replace(/^\$\{CMAKE_CURRENT_(?:SOURCE|LIST)_DIR\}\//, '');
      if (!dir.includes('$')) add(namespace, /^(?:[A-Za-z]:[\\/]|\/)/.test(dir)
        ? root.with({ path: vscode.Uri.file(dir).path }) : vscode.Uri.joinPath(root, dir));
    }
  }
  return [...roots.values()];
}

async function readResources({ namespace, directory }: ResourceRoot): Promise<Resource[]> {
  const entries: Resource[] = [];
  const strings = vscode.Uri.joinPath(directory, 'strings', 'default.properties');
  const data = await vscode.workspace.fs.readFile(strings).then(bytes => Buffer.from(bytes).toString('utf8'), () => '');
  for (const [line, text] of data.split(/\r?\n/).entries()) {
    const match = /^([ \t]*)([^#=\s][^=]*?)\s*=\s*(.*?)\s*$/.exec(text);
    if (!match) continue;
    const [, indent, key, raw] = match;
    const location = new vscode.Location(strings,
      new vscode.Range(line, indent.length, line, indent.length + key.length));
    entries.push({ namespace, kind: 'strings', identifier: resourceIdentifier(key), key,
      value: raw.replace(/^"(.*)"$/, '$1'), location });
  }
  for (const kind of ['images', 'raw'] as const) {
    const base = vscode.Uri.joinPath(directory, kind);
    const dirs = [base];
    for (const dir of dirs) {
      const files = await vscode.workspace.fs.readDirectory(dir).then(undefined, () => []);
      for (const [name, type] of files) {
        const uri = vscode.Uri.joinPath(dir, name);
        if (type === vscode.FileType.Directory) {
          dirs.push(uri);
          continue;
        }
        if (type !== vscode.FileType.File || name.startsWith('.')) continue;
        const relative = uri.path.slice(base.path.length + 1);
        if (kind === 'images' && !/\.(?:png|jpe?g|svg)$/i.test(relative)) continue;
        const stem = kind === 'images' ? relative.replace(/\.[^.]+$/, '') : relative;
        const scale = kind === 'images' ? /@(\d+)x$/.exec(stem) : null;
        const key = scale ? stem.slice(0, scale.index) : stem;
        entries.push({ namespace, kind, identifier: resourceIdentifier(key), key,
          density: scale ? Number(scale[1]) : 1, location: new vscode.Location(uri, new vscode.Position(0, 0)) });
      }
    }
  }
  return entries;
}

export class ResourceIndex implements vscode.Disposable {
  private readonly cache = new Map<string, Promise<{ roots: ResourceRoot[]; items: Resource[] }>>();
  private readonly watchers = new Map<string, vscode.Disposable[]>();
  private readonly changed = new vscode.EventEmitter<string>();
  readonly onChange = this.changed.event;

  get(project: Project) {
    const id = project.root.toString();
    const existing = this.cache.get(id);
    if (existing) return existing;
    const result = resourceRoots(project).then(async roots => {
      if (this.cache.get(id) === result) {
        const watchers = roots.map(({ directory }) => {
          const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(directory, '**/*'));
          const invalidate = () => this.clear(id);
          watcher.onDidChange(invalidate);
          watcher.onDidCreate(invalidate);
          watcher.onDidDelete(invalidate);
          return watcher;
        });
        this.watchers.set(id, watchers);
      }
      const items = (await Promise.all(roots.map(readResources))).flat();
      items.sort((a, b) => (a.density ?? 1) - (b.density ?? 1) || a.location.uri.path.localeCompare(b.location.uri.path));
      return { roots, items };
    });
    this.cache.set(id, result);
    void result.catch(() => {
      if (this.cache.get(id) === result) this.cache.delete(id);
    });
    return result;
  }

  clear(id?: string): void {
    for (const key of id ? [id] : [...this.cache.keys()]) {
      this.watchers.get(key)?.forEach(watcher => watcher.dispose());
      this.watchers.delete(key);
      if (this.cache.delete(key) && !this.disposed) this.changed.fire(key);
    }
  }

  private disposed = false;

  dispose(): void {
    this.disposed = true;
    this.changed.dispose();
    this.clear();
  }
}
