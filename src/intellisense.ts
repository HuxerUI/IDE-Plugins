import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { CustomConfigurationProvider, getCppToolsApi, SourceFileConfiguration, Version } from 'vscode-cpptools';
import { SourceFiles } from './generated';
import { readPreferences } from './preferences';
import { hostTarget, Project, ProjectStore } from './projects';
import { SdkSelection } from './sdk';
import { findVisualStudioFile } from './sourceSdk';
import { HuxerTasks } from './tasks';

interface Command {
  directory: string;
  file: string;
  command?: string;
  arguments?: string[];
}

function filename(file: string): string {
  return process.platform === 'win32' ? path.normalize(file).toLowerCase() : path.normalize(file);
}

export function flags(entry: Command): SourceFileConfiguration {
  const args = entry.arguments ?? (entry.command?.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [])
    .map(arg => arg.replace(/["']/g, ''));
  const includePath: string[] = [];
  const defines: string[] = [];
  const forcedInclude: string[] = [];
  const compilerArgs: string[] = [];
  let standard: SourceFileConfiguration['standard'] = 'c++20';
  for (let i = 1; i < args.length; i++) {
    const arg = args[i];
    const flag = /^(?:-isystem|-iquote|-include|[-/]external:I|\/FI|[-/]I|[-/]D)/.exec(arg)?.[0];
    if (flag) {
      const value = arg.slice(flag.length) || args[++i];
      if (!value) continue;
      if (flag.endsWith('D')) defines.push(value);
      else if (flag === '/FI' || flag === '-include') forcedInclude.push(path.resolve(entry.directory, value));
      else includePath.push(path.resolve(entry.directory, value));
    } else if (/^[-/]std[=:](?:gnu|c)\+\+(?:17|20|23|26)$/.test(arg)) {
      standard = arg.slice(5) as SourceFileConfiguration['standard'];
    } else if (/^--(?:target|sysroot)=|^-m(?:32|64)$/.test(arg)) compilerArgs.push(arg);
  }
  return { includePath, defines, forcedInclude, standard, compilerArgs,
    compilerPath: args[0] && path.isAbsolute(args[0]) ? args[0] : undefined };
}

export async function compilationDatabase(project: Project, sdks: SdkSelection, state: vscode.Memento) {
  const commands: Command[] = [];
  const headerRoot = await sdks.headerRoot(project.root).catch(() => undefined);
  const fallback = [project.root.fsPath, path.join(project.root.fsPath, 'src'), path.join(project.root.fsPath, 'include')];
  if (headerRoot) fallback.push(path.join(headerRoot, 'include'));
  const { target, configuration } = readPreferences(state, project);
  const host = !target || target === hostTarget;
  const build = project.preview ?? project.root;
  const files = await vscode.workspace.findFiles(new vscode.RelativePattern(build,
    '{compile_commands.json,build/**/compile_commands.json,cmake-build-*/compile_commands.json,out/**/compile_commands.json,.huxerui/build/**/compile_commands.json}'),
    null, 64);
  const candidates = await Promise.all(files.map(async file => {
    const dir = path.dirname(file.fsPath);
    const cache = await fs.readFile(path.join(dir, 'CMakeCache.txt'), 'utf8').catch(() => '');
    const home = /^HUXERUI_HOME:[^=]+=(.+)$/m.exec(cache)?.[1];
    if (home && headerRoot && filename(home) !== filename(headerRoot)) return;
    if (file.path.includes('/.huxerui/build/') && target && !file.path.includes('/' + target + '/')) return;
    if (!host && file.path.includes('/live-preview/')) return;
    const score = (file.path.includes('/' + target + '/') ? 4 : 0) +
      (file.path.includes('/' + (configuration ?? 'debug') + '/') ? 2 : 0) + (home ? 1 : 0);
    const mtime = await vscode.workspace.fs.stat(file).then(stat => stat.mtime, () => 0);
    const selected = /^HUXERUI_PREVIEW_FILE:FILEPATH=(.+)$/m.exec(cache)?.[1];
    return { file, score, mtime, selected };
  }));
  const sources = new SourceFiles(project.root);
  const sorted = candidates.filter(item => item !== undefined).sort((a, b) => b.score - a.score || b.mtime - a.mtime);
  for (const { file, selected } of sorted) {
    try {
      const entries: Command[] = JSON.parse(await fs.readFile(file.fsPath, 'utf8'));
      for (const entry of entries) {
        const absolute = path.resolve(entry.directory, entry.file);
        const wrapper = path.join(path.dirname(file.fsPath), 'huxerui-view.cpp');
        const source = selected && filename(absolute) === filename(wrapper) ? path.normalize(selected) :
          (await sources.original(absolute))?.fsPath ?? absolute;
        const relative = path.relative(project.root.fsPath, source);
        if (relative.startsWith('..') || path.isAbsolute(relative) || /^(?:build|\.huxerui|out)[\\/]/.test(relative)) continue;
        if (source === absolute) {
          commands.push({ ...entry, file: absolute });
          continue;
        }
        const rewrite = (arg: string) => arg.replaceAll(entry.file, source)
          .replaceAll(absolute, source).replaceAll(absolute.replaceAll('\\', '/'), source.replaceAll('\\', '/'));
        commands.push({ ...entry, file: source, command: entry.command && rewrite(entry.command),
          arguments: entry.arguments?.map(rewrite) });
      }
      if (commands.length) break;
    } catch {
      // CMake may be replacing the database. A file watcher retries after generation.
    }
  }
  return { commands, fallback };
}

async function defaultCompiler(root: vscode.Uri): Promise<string | undefined> {
  const configured = vscode.workspace.getConfiguration('C_Cpp', root).get<string>('default.compilerPath');
  if (configured != null) return configured;
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(path.isAbsolute);
  const find = async (name: string) => {
    const paths = path.isAbsolute(name) ? [name] : dirs.map(dir => path.join(dir, name));
    const available = await Promise.all(paths.map(file => fs.access(file, fs.constants.X_OK).then(() => true, () => false)));
    return paths.find((_, i) => available[i]);
  };
  if (process.env.CXX) {
    const compiler = await find(process.env.CXX);
    if (compiler) return compiler;
  }
  if (process.platform === 'win32') {
    const msvc = await find('cl.exe') ??
      await findVisualStudioFile('VC\\Tools\\MSVC\\*\\bin\\Hostx64\\x64\\cl.exe').catch(() => undefined);
    return msvc ?? await find('clang++.exe') ?? await find('g++.exe');
  }
  return await find('c++') ?? await find('clang++') ?? await find('g++');
}

export async function configure(project: Project, sdks: SdkSelection, state: vscode.Memento) {
  const result = new Map<string, SourceFileConfiguration>();
  const { commands, fallback } = await compilationDatabase(project, sdks, state);
  // A custom configuration needs a compiler for C/C++ to discover the standard library.
  const files = commands.map(entry => ({ file: entry.file, config: flags(entry) }));
  const compilerPath = !files.length || files.some(({ config }) => !config.compilerPath)
    ? await defaultCompiler(project.root) : undefined;
  for (const { file, config } of files) {
    result.set(filename(file), { ...config, compilerPath: config.compilerPath ?? compilerPath,
      includePath: [...new Set([...config.includePath, ...fallback])] });
  }
  const base: SourceFileConfiguration = result.values().next().value ??
    { includePath: fallback, defines: [], standard: 'c++20', compilerPath };
  return (uri: vscode.Uri): SourceFileConfiguration => {
    const name = filename(uri.fsPath);
    const exact = result.get(name);
    if (exact) return exact;
    const neighbor = [...result].find(([file]) => path.dirname(file) === path.dirname(name));
    return neighbor?.[1] ?? base;
  };
}

export function registerIntelliSense(context: vscode.ExtensionContext, sdks: SdkSelection, store: ProjectStore,
                                    tasks: HuxerTasks): void {
  let api: Awaited<ReturnType<typeof getCppToolsApi>>;
  const configurations = new Map<string, ReturnType<typeof configure>>();
  const configurationFor = (project: Project) => {
    const id = project.root.toString();
    const config = configurations.get(id) ?? configure(project, sdks, context.globalState);
    configurations.set(id, config);
    return config;
  };
  const owner = (uri: vscode.Uri) => store.owners(uri).find(p => p.buildSystem === 'cmake');
  const provider: CustomConfigurationProvider = {
    name: 'HuxerUI',
    extensionId: context.extension.id,
    async canProvideConfiguration(uri) { return vscode.workspace.isTrusted && !!owner(uri); },
    async provideConfigurations(uris, token) {
      const items = [];
      for (const uri of uris) {
        if (token?.isCancellationRequested || !vscode.workspace.isTrusted) break;
        const project = owner(uri);
        if (!project) continue;
        const config = configurationFor(project);
        const lookup = await config;
        if (configurations.get(project.root.toString()) !== config) continue;
        // C/C++ cancels slow requests. Ask again now that the project configuration is cached.
        if (token?.isCancellationRequested) {
          api?.didChangeCustomConfiguration(provider);
          break;
        }
        items.push({ uri, configuration: lookup(uri) });
      }
      return items;
    },
    async canProvideBrowseConfiguration() { return false; },
    async provideBrowseConfiguration() { return null; },
    async canProvideBrowseConfigurationsPerFolder() { return vscode.workspace.isTrusted; },
    async provideFolderBrowseConfiguration(folder) {
      if (!vscode.workspace.isTrusted) return null;
      const projects = (await store.all()).filter(p => p.buildSystem === 'cmake' &&
        filename(p.folder.uri.fsPath) === filename(folder.fsPath));
      if (!projects.length) return null;
      const configs = await Promise.all(projects.map(async project => (await configurationFor(project))(project.root)));
      const { compilerPath, compilerArgs, standard } = configs[0];
      const browsePath = [...new Set(configs.flatMap(config => config.includePath))];
      return { browsePath, compilerPath, compilerArgs, standard };
    },
    dispose() { configurations.clear(); },
  };

  let timer: NodeJS.Timeout | undefined;
  let disposed = false;
  let registering = false;
  const refresh = async () => {
    configurations.clear();
    clearTimeout(timer);
    if (disposed || !vscode.workspace.isTrusted || registering) return;
    if (api) {
      timer = setTimeout(() => {
        api?.didChangeCustomConfiguration(provider);
        api?.didChangeCustomBrowseConfiguration(provider);
      }, 350);
      return;
    }
    if (!vscode.extensions.getExtension('ms-vscode.cpptools')) return;
    registering = true;
    try {
      const projects = await store.all();
      if (disposed || !projects.some(p => p.buildSystem === 'cmake')) return;
      api = await getCppToolsApi(Version.v6);
      if (disposed) return api?.dispose();
      api?.registerCustomConfigurationProvider(provider);
      api?.notifyReady(provider);
    } catch (error) {
      console.warn('HuxerUI IntelliSense unavailable', error);
    } finally {
      registering = false;
    }
  };
  const watcher = vscode.workspace.createFileSystemWatcher('**/compile_commands.json');
  context.subscriptions.push(provider, watcher, watcher.onDidChange(refresh), watcher.onDidCreate(refresh),
    watcher.onDidDelete(refresh), store.onRefresh(refresh), store.onOptions(refresh), sdks.onDidChangeSelection(refresh),
    tasks.onStatus(event => { if (!tasks.runningProjects().includes(event.root.toString())) refresh(); }),
    vscode.workspace.onDidGrantWorkspaceTrust(refresh), vscode.extensions.onDidChange(() => { if (!api) void refresh(); }),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('C_Cpp.default.compilerPath')) void refresh();
    }),
    { dispose() { disposed = true; clearTimeout(timer); api?.dispose(); } });
  void refresh();
}
