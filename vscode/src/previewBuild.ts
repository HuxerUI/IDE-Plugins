import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { hostname } from 'node:os';
import * as path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Project } from './projects';
import { Sdk } from './sdk';
import { HuxerTasks } from './tasks';
import { PreviewToolchain } from './toolchain';

function within(root: string, file: string): boolean {
  const relative = path.relative(root, file);
  return !!relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

async function checkedDirectory(parent: string, name: string): Promise<string> {
  const directory = path.join(parent, name);
  await fs.mkdir(directory, { recursive: true });
  if (path.relative(directory, await fs.realpath(directory)) !== '') {
    throw new Error('The preview directory resolves outside its expected location: ' + directory);
  }
  return directory;
}

async function removeChildDirectory(parent: string, child: string): Promise<void> {
  const real = await fs.realpath(child);
  if (path.relative(child, real) !== '' || path.relative(parent, path.dirname(real)) !== '') {
    throw new Error('Unexpected preview cleanup path: ' + child);
  }
  // Windows can briefly retain the image mapping after the child has exited.
  await fs.rm(real, { recursive: true, force: true, maxRetries: 8, retryDelay: 125 });
}

// Each contender creates its own claim before inspecting all other claims. A stale
// claim can be removed by name without accidentally unlinking a new owner's lock.
async function claimBuild(directory: string): Promise<string> {
  const host = createHash('sha256').update(hostname()).digest('hex').slice(0, 16);
  const claim = host + '.' + process.pid + '.' + randomUUID() + '.lock';
  const lock = path.join(directory, claim);
  await fs.writeFile(lock, '', { flag: 'wx' });
  try {
    for (const entry of await fs.readdir(directory)) {
      if (entry === claim || !entry.endsWith('.lock')) {
        continue;
      }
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
      throw new Error('Another Live Preview owns build/live-preview. Close the preview in the other window first.');
    }
    return lock;
  } catch (error) {
    await fs.unlink(lock);
    throw error;
  }
}

export interface PreviewProgram {
  directory: string;
  executable: string;
  env: NodeJS.ProcessEnv;
  dispose(): Promise<void>;
}

export class PreviewBuild {
  private configuredFile?: string;
  private lastExecutable?: string;

  private constructor(
    private readonly project: Project,
    private readonly sdk: Sdk,
    private readonly tools: PreviewToolchain,
    private readonly hook: string,
    private readonly directory: string,
    private readonly lock: string,
  ) {}

  static async open(project: Project, sdk: Sdk, tools: PreviewToolchain, templates: string): Promise<PreviewBuild> {
    const root = await fs.realpath(project.root.fsPath);
    const build = await checkedDirectory(await checkedDirectory(root, 'build'), 'live-preview');
    return PreviewBuild.configure(project, sdk, tools, path.join(templates, 'preview.cmake'), build);
  }

  private static async configure(project: Project, sdk: Sdk, tools: PreviewToolchain, hook: string, build: string,
                                 lock?: string): Promise<PreviewBuild> {
    const key = createHash('sha256').update(JSON.stringify([sdk.root, sdk.version, tools.generator,
      process.platform, process.arch, project.preview?.fsPath])).digest('hex').slice(0, 12);
    const directory = await checkedDirectory(build, 'native-' + key);
    return new PreviewBuild(project, sdk, tools, hook, directory, lock ?? await claimBuild(build));
  }

  reconfigure(sdk: Sdk, tools: PreviewToolchain): Promise<PreviewBuild> {
    return PreviewBuild.configure(this.project, sdk, tools, this.hook, path.dirname(this.directory), this.lock);
  }

  get description(): string {
    return this.sdk.version + ' · ' + this.sdk.root;
  }

  private async output() {
    const [artifact, resources] = (await fs.readFile(path.join(this.directory, 'preview.txt'), 'utf8')).split(/\r?\n/);
    for (const file of [artifact, resources]) {
      if (!file || !path.isAbsolute(file) || !within(this.directory, await fs.realpath(file))) {
        throw new Error('Expected the preview executable and resources inside ' + this.directory);
      }
    }
    this.lastExecutable = artifact;
    return { artifact, resources };
  }

  async fingerprint(): Promise<string> {
    const { artifact: program, resources } = await this.output();
    const inputs = [program, ...(await fs.readdir(resources, { recursive: true })).map(name => path.join(resources, name))];
    if (process.platform === 'win32') {
      const dir = path.dirname(program);
      inputs.push(...(await fs.readdir(dir)).filter(name => /\.dll$/i.test(name)).map(name => path.join(dir, name)));
    }
    return (await Promise.all(inputs.sort().map(async file => {
      const stat = await fs.stat(file);
      return [file, stat.size, stat.mtimeMs].join(':');
    }))).join('\n');
  }

  async compile(tasks: HuxerTasks, signal: AbortSignal, file: string, call: string): Promise<void> {
    const { project, directory, tools } = this;
    const cwd = (project.preview ?? project.root).fsPath;
    if (!within(project.root.fsPath, file) || !call.trim()) throw new Error('Select a View function to preview.');
    const selected = file.replaceAll('\\', '/');
    const owner = within(cwd, file) ? cwd : project.root.fsPath;
    const sample = path.join(directory, 'sample.inc');
    const content = '#include <huxerui/huxerui.h>\nnamespace huxerui_vscode_preview {\n' +
      'huxerui::View Render() {\n  return (\n    ' + call + '\n  );\n}\n}\n';
    if (await fs.readFile(sample, 'utf8').catch(() => '') !== content) await fs.writeFile(sample, content);
    const run = async (args: string[], retries = 0): Promise<void> => {
      signal.throwIfAborted();
      let locked = false;
      const code = await tasks.buildForPreview(project, { executable: tools.cmake, cwd, env: tools.env, args },
        signal, line => { locked ||= /\bLNK1168\b/.test(line); });
      signal.throwIfAborted();
      if (code === 0) return;
      // On Windows a failed relink can remove the last executable without reporting LNK1168.
      const lostOutput = process.platform === 'win32' && retries > 0 && this.lastExecutable &&
        await fs.stat(this.lastExecutable).then(() => false, () => true);
      if (lostOutput) this.lastExecutable = undefined;
      if (retries > 0 && (locked || lostOutput)) {
        await delay(1000, undefined, { signal });
        return run(args, retries - 1);
      }
      this.configuredFile = undefined;
      throw new Error('Live Preview build failed. See the Build Live Preview task terminal.');
    };
    // The native build system tracks subsequent CMake and source changes.
    if (this.configuredFile !== selected) {
      await run(['-S', cwd, '-B', directory, '-G', tools.generator, '-DCMAKE_BUILD_TYPE=Debug',
        '-DHUXERUI_PREVIEW_FILE:FILEPATH=' + selected, '-DHUXERUI_PREVIEW_OWNER:PATH=' + owner.replaceAll('\\', '/'),
        '-DHUXERUI_HOME=' + this.sdk.root, '-DHUXERUI_ENABLE_LTO=OFF', '-DCMAKE_EXPORT_COMPILE_COMMANDS=ON',
        '-DCMAKE_PROJECT_INCLUDE:FILEPATH=' + this.hook.replaceAll('\\', '/')]);
      this.configuredFile = selected;
    }
    const args = ['--build', directory, '--target', 'huxerui_vscode_preview'];
    if (tools.generator !== 'NMake Makefiles') args.push('--parallel');
    await run(args, 2);
  }

  async stage(): Promise<PreviewProgram> {
    const build = this.directory;
    const { artifact, resources } = await this.output();
    // Keep the last successful process runnable while the next build replaces its outputs.
    const directory = await fs.mkdtemp(path.join(build, 'run-'));
    const dispose = () => removeChildDirectory(build, directory);
    try {
      const executable = path.join(directory, path.basename(artifact));
      await fs.copyFile(artifact, executable);
      await fs.cp(resources, path.join(directory, 'resources'), { recursive: true });
      if (process.platform === 'win32') {
        const output = path.dirname(artifact);
        for (const name of await fs.readdir(output)) {
          if (/\.dll$/i.test(name)) await fs.copyFile(path.join(output, name), path.join(directory, name));
        }
      }
      return { directory, executable, env: this.tools.env, dispose };
    } catch (error) {
      await dispose();
      throw error;
    }
  }

  async close(): Promise<void> {
    await fs.unlink(this.lock);
  }
}
