import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { isIgnoredDirectoryName } from './projects';

const generatedPattern = /[\\/]hcg[\\/][^\\/]+[\\/]([a-f0-9]{16})[\\/]([^\\/]+)$/i;
const sourceExtensionPattern = /\.(?:cc|cpp|cxx|mm|cppm)$/i;

function sourceKey(filePath: string): string {
  return createHash('sha256').update(filePath.replaceAll('\\', '/')).digest('hex').slice(0, 16) +
    '/' + path.basename(filePath);
}

async function walkSourceFiles(root: string, ignoreGenerated: boolean): Promise<string[]> {
  const files: string[] = [];
  const queue = [root];
  while (queue.length) {
    const dir = queue.shift()!;
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!ignoreGenerated || !isIgnoredDirectoryName(entry.name)) {
          queue.push(fullPath);
        }
      } else if (entry.isFile() && sourceExtensionPattern.test(entry.name)) {
        files.push(fullPath);
      }
    }
  }
  return files;
}

export class SourceFiles {
  private candidates?: Promise<Map<string, string>>;

  constructor(private readonly root: string) {}

  private async scan(): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    const files = await walkSourceFiles(this.root, true);
    const realRoot = await fs.realpath(this.root).catch(() => this.root);
    for (const file of files) {
      result.set(sourceKey(file), file);
      const canonical = path.join(realRoot, path.relative(this.root, file));
      result.set(sourceKey(canonical), file);
    }
    return result;
  }

  async original(filePath: string): Promise<string | undefined> {
    const match = generatedPattern.exec(filePath);
    if (!match) return undefined;
    this.candidates ??= this.scan();
    return (await this.candidates).get(`${match[1]}/${match[2]}`);
  }

  async debuggerMappings(buildDir: string): Promise<Record<string, string>> {
    const hcgDir = path.join(buildDir, 'hcg');
    const files = await walkSourceFiles(hcgDir, false);
    const result: Record<string, string> = {};
    for (const file of files) {
      const source = await this.original(file);
      if (!source) continue;
      // Transformed files already carry #line directives. Only redirect verbatim copies.
      const [generatedText, sourceText] = await Promise.all([
        fs.readFile(file, 'utf8').catch(() => undefined),
        fs.readFile(source, 'utf8').catch(() => undefined),
      ]);
      if (generatedText && generatedText === sourceText) {
        result[file] = source;
      }
    }
    return result;
  }
}
