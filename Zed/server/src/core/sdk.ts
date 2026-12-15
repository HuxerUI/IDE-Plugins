import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { MobileTarget } from './projects';

const execFileAsync = promisify(execFile);

export const executableName = process.platform === 'win32' ? 'huxerui.exe' : 'huxerui';

export const targetAbis: Record<MobileTarget, readonly string[]> = {
  android: ['arm64-v8a', 'x86_64'],
  ios: ['arm64', 'x86_64'],
};

export interface Sdk {
  root: string;
  cli: string;
  type: 'installed' | 'source';
  version: string;
  externalCli?: true;
}

export interface SdkSettings {
  sdk?: string;
  sdkVersion?: string;
  sdkPaths?: string[];
  sourceCheckout?: string;
  sourceCli?: string;
}

export interface Device {
  id: string;
  label: string;
  abis?: string[];
  kind?: 'physical' | 'simulator';
}

const pathKey = Object.keys(process.env).find(key => key.toUpperCase() === 'PATH') ?? 'PATH';

export function sdkEnvironment(sdk: Sdk, baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return {
    ...baseEnv,
    HUXERUI_HOME: sdk.root,
    [pathKey]: [path.dirname(sdk.cli), baseEnv[pathKey]].filter(Boolean).join(path.delimiter),
  };
}

export async function sdkCommand(sdk: Sdk, args: string[], cwd: string, timeout = 15_000): Promise<string> {
  const { stdout } = await execFileAsync(sdk.cli, args, {
    cwd,
    env: sdkEnvironment(sdk),
    timeout,
    windowsHide: true,
  });
  return stdout;
}

export function isSupportedSdkVersion(version: string): boolean {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  if (!match) return false;
  const [, major, minor] = match.map(Number);
  return major > 0 || minor >= 5;
}

export function supportsLivePreview(version: string): boolean {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  if (!match) return false;
  const [, major, minor] = match.map(Number);
  return major > 0 || minor >= 6;
}

async function fileExists(filePath: string): Promise<boolean> {
  return fs.stat(filePath).then(stat => stat.isFile(), () => false);
}

async function directoryExists(dirPath: string): Promise<boolean> {
  return fs.stat(dirPath).then(stat => stat.isDirectory(), () => false);
}

export async function hasInstalledLayout(root: string): Promise<boolean> {
  const configPath = path.join('cmake', 'HuxerUI', 'HuxerUIConfig.cmake');
  const lib = path.join(root, 'lib');
  const subdirs = await fs.readdir(lib, { withFileTypes: true }).catch(() => []);
  const prefixes = [
    lib,
    path.join(root, 'lib64'),
    path.join(root, 'share'),
    ...subdirs.filter(entry => entry.isDirectory()).map(entry => path.join(lib, entry.name)),
  ];
  const share = path.join(root, 'share', 'huxerui');
  return (await fileExists(path.join(root, 'include', 'huxerui', 'huxerui.h'))) &&
    (await fileExists(path.join(share, 'resources', 'huxerui', 'resources.bin'))) &&
    (await directoryExists(path.join(share, 'tools'))) &&
    (await directoryExists(path.join(share, 'skills', 'huxerui-app-development'))) &&
    (await Promise.all(prefixes.map(prefix => fileExists(path.join(prefix, configPath))))).some(Boolean);
}

export async function isSourceCheckout(root: string): Promise<boolean> {
  try {
    const markers = await Promise.all([
      fs.stat(path.join(root, 'CMakeLists.txt')),
      fs.stat(path.join(root, 'cmake', 'HuxerUIApp.cmake')),
      fs.stat(path.join(root, 'include', 'huxerui', 'huxerui.h')),
      fs.stat(path.join(root, 'tools', 'huxerui_cli', 'CMakeLists.txt')),
      fs.stat(path.join(root, 'tools', 'prebuilt')),
    ]);
    return markers.slice(0, -1).every(marker => marker.isFile()) && markers[4].isDirectory();
  } catch {
    return false;
  }
}

function cliOutputs(buildDir: string): string[] {
  return [
    path.join(buildDir, executableName),
    path.join(buildDir, 'Release', executableName),
    path.join(buildDir, 'Debug', executableName),
    path.join(buildDir, 'bin', executableName),
    path.join(buildDir, 'bin', 'Release', executableName),
    path.join(buildDir, 'bin', 'Debug', executableName),
  ];
}

export async function sourceCliCandidates(root: string, explicit?: string): Promise<string[]> {
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  const builds = [
    'build',
    'out',
    path.join('out', 'huxerui-cli'),
    ...entries.filter(entry => entry.isDirectory() && entry.name.startsWith('cmake-build-')).map(entry => entry.name),
  ];
  return [explicit, ...builds.flatMap(build => cliOutputs(path.join(root, build)))]
    .filter((file): file is string => Boolean(file));
}

export async function inspectSdk(directory: string, sourceCli?: string): Promise<Sdk | undefined> {
  if (!path.isAbsolute(directory) || (sourceCli && !path.isAbsolute(sourceCli))) {
    return undefined;
  }
  try {
    const root = await fs.realpath(directory);
    const type: Sdk['type'] = sourceCli ? 'source' : 'installed';
    const cli = await fs.realpath(sourceCli ?? path.join(root, 'bin', executableName));
    if (type === 'source') {
      if (!(await isSourceCheckout(root))) return undefined;
    } else if (!(await hasInstalledLayout(root))) {
      return undefined;
    }
    await fs.access(cli, constants.X_OK);
    const sdk: Sdk = { root, cli, type, version: '' };
    const versionOutput = await sdkCommand(sdk, ['--version'], root);
    const version = /^huxerui\s+(\d+\.\d+\.\d+)\s*$/.exec(versionOutput)?.[1];
    if (!version || (type === 'installed' && !isSupportedSdkVersion(version))) {
      return undefined;
    }
    sdk.version = version;
    return sdk;
  } catch {
    return undefined;
  }
}

export function defaultSdkDirectory(): string | undefined {
  switch (process.platform) {
    case 'darwin':
      return path.join(os.homedir(), 'Library', 'Developer', 'HuxerUI');
    case 'linux':
      return path.join(os.homedir(), '.local', 'share', 'HuxerUI');
    case 'win32':
      return process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'HuxerUI') : undefined;
    default:
      return undefined;
  }
}

export async function resolveSdk(projectRoot: string, settings: SdkSettings = {}): Promise<Sdk | undefined> {
  const required = (settings.sdkVersion ?? '').trim();
  const matchesVersion = (sdk: Sdk) => !required || (sdk.type === 'installed' && sdk.version === required);

  // 1. Direct explicit SDK setting
  if (settings.sdk && path.isAbsolute(settings.sdk)) {
    const installed = await inspectSdk(settings.sdk);
    if (installed && matchesVersion(installed)) return installed;
    if (!required && (await isSourceCheckout(settings.sdk))) {
      for (const cli of await sourceCliCandidates(settings.sdk, settings.sourceCli)) {
        const sourceSdk = await inspectSdk(settings.sdk, cli);
        if (sourceSdk) return sourceSdk;
      }
    }
  }

  // 2. Installed SDK candidates
  const installedDirs = new Set<string>(
    (settings.sdkPaths ?? []).filter((entry): entry is string => typeof entry === 'string' && path.isAbsolute(entry)),
  );
  if (process.env.HUXERUI_HOME && path.isAbsolute(process.env.HUXERUI_HOME)) {
    installedDirs.add(process.env.HUXERUI_HOME);
  }
  for (const dir of (process.env[pathKey] ?? '').split(path.delimiter).filter(path.isAbsolute)) {
    const cli = await fs.realpath(path.join(dir, executableName)).catch(() => undefined);
    if (cli && path.basename(path.dirname(cli)).toLowerCase() === 'bin') {
      installedDirs.add(path.dirname(path.dirname(cli)));
    }
  }
  const standard = defaultSdkDirectory();
  if (standard) {
    installedDirs.add(standard);
    const versionsDir = standard + '-versions';
    const versions = await fs.readdir(versionsDir, { withFileTypes: true }).catch(() => []);
    for (const entry of versions.filter(item => item.isDirectory())) {
      installedDirs.add(path.join(versionsDir, entry.name));
    }
  }

  const installedResults = await Promise.all([...installedDirs].map(dir => inspectSdk(dir)));
  const matchingInstalled = installedResults.filter((sdk): sdk is Sdk => Boolean(sdk && matchesVersion(sdk)));
  if (matchingInstalled.length) {
    // Prefer HUXERUI_HOME match, then newest semantic version.
    const envHome = process.env.HUXERUI_HOME
      ? await fs.realpath(process.env.HUXERUI_HOME).catch(() => undefined)
      : undefined;
    const fromEnv = envHome && matchingInstalled.find(sdk => sdk.root === envHome);
    if (fromEnv) return fromEnv;
    matchingInstalled.sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }));
    return matchingInstalled[0];
  }
  if (required) return undefined;

  // 3. Source checkout candidates
  const parent = path.dirname(projectRoot);
  const checkoutCandidates = [
    settings.sourceCheckout,
    process.env.HUXERUI_HOME,
    projectRoot,
    parent,
    path.join(projectRoot, 'HuxerUI'),
    path.join(parent, 'HuxerUI'),
  ].filter((dir): dir is string => Boolean(dir && path.isAbsolute(dir)));

  for (const dir of checkoutCandidates) {
    if (!(await isSourceCheckout(dir))) continue;
    const canonical = await fs.realpath(dir).catch(() => dir);
    const explicitCli = settings.sourceCheckout && canonical === (await fs.realpath(settings.sourceCheckout).catch(() => ''))
      ? settings.sourceCli
      : undefined;
    for (const cli of await sourceCliCandidates(canonical, explicitCli)) {
      const sdk = await inspectSdk(canonical, cli);
      if (sdk) return cli === explicitCli ? { ...sdk, externalCli: true } : sdk;
    }
  }

  return undefined;
}

export async function readyDevices(sdk: Sdk, projectRoot: string, target: MobileTarget): Promise<Device[]> {
  const output = await sdkCommand(sdk, ['devices', target], projectRoot);
  const ready: Device[] = [];
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*\[ready\]\s+(\S+)(?:\s+\((.+)\))?\s*$/.exec(line);
    if (match) {
      ready.push({ id: match[1], label: match[2] ?? match[1] });
    }
  }
  if (!ready.length) return ready;

  if (target === 'ios') {
    const simulators = await execFileAsync('xcrun', ['simctl', 'list', 'devices', '--json'], {
      cwd: projectRoot,
      env: sdkEnvironment(sdk),
      timeout: 5_000,
    }).then(result => {
      const parsed = JSON.parse(result.stdout) as { devices: Record<string, { udid: string }[]> };
      return new Set(Object.values(parsed.devices).flat().map(device => device.udid.toLowerCase()));
    }).catch(() => undefined);
    return simulators
      ? ready.map(device => ({ ...device, kind: simulators.has(device.id.toLowerCase()) ? 'simulator' : 'physical' }))
      : ready;
  }

  const adbPath = await sdkCommand(
    sdk,
    ['doctor', 'android', '--operation', 'devices', '--sdk', sdk.root, '--json'],
    projectRoot,
    30_000,
  ).then(json => {
    const plan = JSON.parse(json) as { schema?: number; checks?: { id: string; status: string; path?: string }[] };
    return plan.schema === 1
      ? plan.checks?.find(check => check.id === 'android.platform_tools' && check.status === 'ready')?.path
      : undefined;
  }).catch(() => undefined);

  if (typeof adbPath !== 'string' || !path.isAbsolute(adbPath)) return ready;

  return Promise.all(ready.map(async device => {
    for (const prop of ['ro.product.cpu.abilist', 'ro.product.cpu.abi']) {
      const result = await execFileAsync(adbPath, ['-s', device.id, 'shell', 'getprop', prop], {
        cwd: projectRoot,
        windowsHide: true,
        timeout: 3_000,
      }).catch(() => undefined);
      const abis = result?.stdout.trim().split(',').map(abi => abi.trim()).filter(Boolean);
      if (abis?.length && abis.every(abi => /^[a-z0-9_-]+$/.test(abi))) {
        return { ...device, abis };
      }
    }
    return device;
  }));
}
