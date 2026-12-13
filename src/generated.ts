import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { excludeGenerated } from './projects';

const generated = /[\\/]hcg[\\/][^\\/]+[\\/]([a-f0-9]{16})[\\/]([^\\/]+)$/i;

function key(file: string): string {
  return createHash('sha256').update(file.replaceAll('\\', '/')).digest('hex').slice(0, 16) + '/' + path.basename(file);
}

export class SourceFiles {
  private candidates?: Promise<Map<string, vscode.Uri>>;

  constructor(private readonly root: vscode.Uri) {}

  private async scan(): Promise<Map<string, vscode.Uri>> {
    const result = new Map<string, vscode.Uri>();
    const files = await vscode.workspace.findFiles(new vscode.RelativePattern(this.root, '**/*.{cc,cpp,cxx,mm,cppm}'), excludeGenerated);
    const real = await fs.realpath(this.root.fsPath).catch(() => this.root.fsPath);
    for (const file of files) {
      result.set(key(file.fsPath), file);
      const canonical = path.join(real, path.relative(this.root.fsPath, file.fsPath));
      result.set(key(canonical), file);
    }
    return result;
  }

  async original(file: string): Promise<vscode.Uri | undefined> {
    const match = generated.exec(file);
    if (!match) return;
    this.candidates ??= this.scan();
    return (await this.candidates).get(match[1] + '/' + match[2]);
  }

  async location(file: vscode.Uri, row: number): Promise<{ file: vscode.Uri; row: number }> {
    const fallback = { file, row };
    const source = await this.original(file.fsPath);
    if (!source) return fallback;
    const generatedText = await fs.readFile(file.fsPath, 'utf8');
    const original = await fs.readFile(source.fsPath, 'utf8');
    if (generatedText === original) return { file: source, row };
    const lines = generatedText.split(/\r?\n/);
    for (let i = Math.min(lines.length - 1, row - 1); i >= 0; i--) {
      const directive = /^#line (\d+) "(.+)"$/.exec(lines[i]);
      if (!directive) continue;
      if (key(directive[2]) !== key(source.fsPath)) return fallback;
      const mapped = Number(directive[1]) - 1 + row - i - 1;
      if (mapped >= 0 && mapped < original.split(/\r?\n/).length) return { file: source, row: mapped };
      return fallback;
    }
    return fallback;
  }

  async debuggerMappings(build: string): Promise<Record<string, string>> {
    const files = await vscode.workspace.findFiles(new vscode.RelativePattern(build, 'hcg/*/*/*.{cc,cpp,cxx,mm}'), null);
    const result: Record<string, string> = {};
    for (const file of files) {
      const source = await this.original(file.fsPath);
      if (!source) continue;
      // Transformed files already carry #line directives. Only redirect verbatim copies.
      const [a, b] = await Promise.all([file, source].map(uri => fs.readFile(uri.fsPath, 'utf8').catch(() => undefined)));
      if (a && a === b) result[file.fsPath] = source.fsPath;
    }
    return result;
  }
}
