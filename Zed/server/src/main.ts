import { createProject, parseCreateCliArgs, runCreateWizardServer, spawnCreateWizard } from './create/create';
import { runDapServer } from './debug/dap';
import { runLspServer } from './editor/lsp';
import { runMcpServer } from './create/mcp';

function parseFlag(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index !== -1 && index + 1 < args.length ? args[index + 1] : undefined;
}

async function runCreateCommand(args: string[]): Promise<void> {
  const defaultParent = parseFlag(args, '--parent') ?? process.cwd();
  const parsed = parseCreateCliArgs(args, defaultParent);
  if (parsed.mode === 'wizard') {
    const url = await spawnCreateWizard(process.argv[1], parsed.parent, parsed.sdk);
    process.stdout.write(`Opened HuxerUI Create Project Wizard:\n${url}\n`);
    return;
  }
  const result = await createProject(
    {
      kind: parsed.kind,
      name: parsed.name,
      parent: parsed.parent,
      buildSystem: parsed.buildSystem,
      platforms: parsed.platforms,
      projectId: parsed.projectId,
      template: parsed.template,
      includeAgentSkills: parsed.includeAgentSkills,
    },
    parsed.sdk ? { sdk: parsed.sdk } : {},
  );
  const lines = [
    `Created HuxerUI ${result.kind} (${result.buildSystem}) at: ${result.root}`,
    `SDK: ${result.sdk}`,
  ];
  if (result.platforms.length) lines.push(`Platforms: ${result.platforms.join(', ')}`);
  if (result.tasksPath) lines.push(`Generated Zed tasks: ${result.tasksPath}`);
  if (result.debugPath) lines.push(`Generated Zed debug configs: ${result.debugPath}`);
  if (result.output) lines.push('', result.output);
  process.stdout.write(lines.join('\n') + '\n');
}

const [, , mode, ...rest] = process.argv;

if (mode === 'lsp') {
  runLspServer();
} else if (mode === 'dap') {
  const worktree = parseFlag(rest, '--worktree') ?? process.cwd();
  const adapter = parseFlag(rest, '--adapter');
  runDapServer(worktree, adapter);
} else if (mode === 'mcp') {
  const cwd = parseFlag(rest, '--cwd') ?? process.cwd();
  runMcpServer(cwd);
} else if (mode === 'create') {
  void runCreateCommand(rest).catch(err => {
    process.stderr.write((err instanceof Error ? err.message : String(err)) + '\n');
    process.exit(1);
  });
} else if (mode === 'create-wizard') {
  const parent = parseFlag(rest, '--parent') ?? process.cwd();
  const sdk = parseFlag(rest, '--sdk');
  void spawnCreateWizard(process.argv[1], parent, sdk)
    .then(url => process.stdout.write(`Opened HuxerUI Create Project Wizard:\n${url}\n`))
    .catch(err => {
      process.stderr.write((err instanceof Error ? err.message : String(err)) + '\n');
      process.exit(1);
    });
} else if (mode === 'create-wizard-daemon') {
  const parent = parseFlag(rest, '--parent') ?? process.cwd();
  const sdk = parseFlag(rest, '--sdk');
  void runCreateWizardServer(parent, sdk ? { sdk } : {}).catch(err => {
    process.stderr.write((err instanceof Error ? err.message : String(err)) + '\n');
    process.exit(1);
  });
} else {
  process.stderr.write(
    'Usage: huxerui-zed-server <lsp|dap|mcp|create|create-wizard> [options]\n',
  );
  process.exit(1);
}
