import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import type { Project } from './projects';
import type { Sdk } from './sdk';

const execFileAsync = promisify(execFile);

export const linuxFormats = ['appimage', 'deb', 'rpm'] as const;
export type LinuxFormat = typeof linuxFormats[number];

export const iosIpaFormats = ['development', 'ad-hoc', 'app-store', 'enterprise'] as const;
export type IosIpaFormat = typeof iosIpaFormats[number];

export const iosFormats = [...iosIpaFormats, 'xcarchive', 'simulator'] as const;
export type IosFormat = typeof iosFormats[number];

export type PackageFormat = LinuxFormat | IosFormat;

export interface IosSigningOptions {
  team?: string;
  signIdentity?: string;
  provisioningProfile?: string;
  exportOptions?: string;
}

export interface IosSigningTeam {
  id: string;
  name: string;
  type?: string;
  freeProvisioning: boolean;
}

export interface IosSigningCertificate {
  sha1: string;
  name: string;
  teamId?: string;
  teamName?: string;
  expires?: string;
}

export interface IosProvisioningProfile {
  uuid: string;
  name: string;
  teamId: string;
  teamName: string;
  bundleIdPattern: string;
  exportMethod: string;
  expires: string;
  xcodeManaged: boolean;
  matchesProject?: boolean;
  expired: boolean;
}

export interface IosSigningCatalog {
  bundleIdentifier?: string;
  teams: IosSigningTeam[];
  certificates: IosSigningCertificate[];
  profiles: IosProvisioningProfile[];
}

export function isLinuxFormat(value: unknown): value is LinuxFormat {
  return typeof value === 'string' && (linuxFormats as readonly string[]).includes(value);
}

export function isIosIpaFormat(value: unknown): value is IosIpaFormat {
  return typeof value === 'string' && (iosIpaFormats as readonly string[]).includes(value);
}

export function isIosFormat(value: unknown): value is IosFormat {
  return typeof value === 'string' && (iosFormats as readonly string[]).includes(value);
}

export function isPackageFormat(value: unknown): value is PackageFormat {
  return isLinuxFormat(value) || isIosFormat(value);
}

export function isExpiredDate(value?: string, now = Date.now()): boolean {
  if (!value) {
    return false;
  }
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && timestamp < now;
}

export function parseIosSigningCatalog(json: string, now = Date.now()): IosSigningCatalog {
  const parsed = JSON.parse(json) as {
    schema?: unknown;
    platform?: unknown;
    bundleIdentifier?: unknown;
    teams?: unknown;
    certificates?: unknown;
    profiles?: unknown;
  };
  if (parsed?.schema !== 1 || parsed.platform !== 'ios' ||
      !Array.isArray(parsed.teams) || !Array.isArray(parsed.certificates) || !Array.isArray(parsed.profiles)) {
    throw new Error('The HuxerUI CLI returned an invalid iOS signing catalog.');
  }

  const teams: IosSigningTeam[] = [];
  for (const item of parsed.teams) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    if (typeof raw.id !== 'string' || !raw.id) continue;
    teams.push({
      id: raw.id,
      name: typeof raw.name === 'string' ? raw.name : '',
      type: typeof raw.type === 'string' && raw.type ? raw.type : undefined,
      freeProvisioning: raw.freeProvisioning === true,
    });
  }

  const certificates: IosSigningCertificate[] = [];
  for (const item of parsed.certificates) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    if (typeof raw.sha1 !== 'string' || !raw.sha1 || typeof raw.name !== 'string' || !raw.name) continue;
    certificates.push({
      sha1: raw.sha1,
      name: raw.name,
      teamId: typeof raw.teamId === 'string' && raw.teamId ? raw.teamId : undefined,
      teamName: typeof raw.teamName === 'string' && raw.teamName ? raw.teamName : undefined,
      expires: typeof raw.expires === 'string' && raw.expires ? raw.expires : undefined,
    });
  }

  const profiles: IosProvisioningProfile[] = [];
  for (const item of parsed.profiles) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    if (typeof raw.uuid !== 'string' || !raw.uuid || typeof raw.name !== 'string' || !raw.name) continue;
    const expires = typeof raw.expires === 'string' ? raw.expires : '';
    profiles.push({
      uuid: raw.uuid,
      name: raw.name,
      teamId: typeof raw.teamId === 'string' ? raw.teamId : '',
      teamName: typeof raw.teamName === 'string' ? raw.teamName : '',
      bundleIdPattern: typeof raw.bundleIdPattern === 'string' ? raw.bundleIdPattern : '',
      exportMethod: typeof raw.exportMethod === 'string' ? raw.exportMethod : '',
      expires,
      xcodeManaged: raw.xcodeManaged === true,
      matchesProject: typeof raw.matchesProject === 'boolean' ? raw.matchesProject : undefined,
      expired: isExpiredDate(expires, now),
    });
  }

  return {
    bundleIdentifier: typeof parsed.bundleIdentifier === 'string' && parsed.bundleIdentifier
      ? parsed.bundleIdentifier : undefined,
    teams,
    certificates,
    profiles: sortIosProfiles(profiles),
  };
}

export function sortIosProfiles(profiles: readonly IosProvisioningProfile[], teamId?: string): IosProvisioningProfile[] {
  return [...profiles].sort((a, b) => {
    if (a.expired !== b.expired) return a.expired ? 1 : -1;
    const aMatch = a.matchesProject === true ? 1 : 0;
    const bMatch = b.matchesProject === true ? 1 : 0;
    if (aMatch !== bMatch) return bMatch - aMatch;
    if (teamId) {
      const aTeam = a.teamId === teamId ? 1 : 0;
      const bTeam = b.teamId === teamId ? 1 : 0;
      if (aTeam !== bTeam) return bTeam - aTeam;
    }
    return a.name.localeCompare(b.name) || a.uuid.localeCompare(b.uuid);
  });
}

export function iosSigningArguments(
  options: IosSigningOptions & { action: string; target?: string; format?: PackageFormat },
): string[] {
  const { action, target, format, team, signIdentity, provisioningProfile, exportOptions } = options;
  const hasSigning = Boolean(team || signIdentity || provisioningProfile || exportOptions);
  if (hasSigning && target !== 'ios') {
    throw new Error('iOS code-signing options require ios as the target platform.');
  }
  const args: string[] = [];
  if (format) {
    if (action !== 'package') {
      throw new Error('Package format applies only to package operations.');
    }
    if (target === 'linux') {
      if (!isLinuxFormat(format)) {
        throw new Error('Choose a Linux package format (appimage, deb, or rpm).');
      }
      args.push('--format', format);
    } else if (target === 'ios') {
      if (!isIosFormat(format)) {
        throw new Error('Choose an iOS package format (development, ad-hoc, app-store, enterprise, xcarchive, or simulator).');
      }
      args.push('--format', format);
    } else {
      throw new Error('Package format is available for Linux and iOS targets.');
    }
  }
  if (target === 'ios' && action !== 'doctor') {
    if (action === 'package' && format === 'simulator') {
      if (exportOptions) {
        throw new Error('--export-options applies only to iOS .ipa archive exports.');
      }
      if (team || signIdentity || provisioningProfile) {
        throw new Error('Simulator packaging does not accept iOS code-signing options.');
      }
      return args;
    }
    if (team) args.push('--team', team);
    if (provisioningProfile) {
      if (signIdentity) args.push('--sign-identity', signIdentity);
      args.push('--provisioning-profile', provisioningProfile);
    } else if (signIdentity) {
      throw new Error('Certificate (--sign-identity) requires a provisioning profile (manual signing). For automatic signing, select a signing team only.');
    }
    if (exportOptions) {
      if (action !== 'package' || format === 'xcarchive') {
        throw new Error('--export-options applies only to iOS .ipa archive exports.');
      }
      args.push('--export-options', exportOptions);
    }
  }
  return args;
}

export async function discoverIosSigning(sdk: Sdk, project: Project): Promise<IosSigningCatalog> {
  const cwd = (project.preview ?? project.root).fsPath;
  const pathKey = Object.keys(process.env).find(key => key.toUpperCase() === 'PATH') ?? 'PATH';
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HUXERUI_HOME: sdk.root,
    [pathKey]: [path.dirname(sdk.cli), process.env[pathKey]].filter(Boolean).join(path.delimiter),
  };
  const { stdout } = await execFileAsync(sdk.cli, ['signing', 'ios', '--json'], {
    cwd,
    env,
    timeout: 30_000,
    windowsHide: true,
  });
  return parseIosSigningCatalog(stdout);
}

const bundleIdPattern = /^[A-Za-z][A-Za-z0-9-]*(?:\.[A-Za-z0-9-]+)+$/;
const genericUsernames = new Set([
  'root', 'admin', 'administrator', 'user', 'runner', 'runneradmin', 'default', 'mac', 'macos', 'apple',
]);

export function isValidBundleId(value: string): boolean {
  return bundleIdPattern.test(value.trim());
}

export function isPlaceholderBundleId(value?: string): boolean {
  if (!value) return false;
  const lower = value.trim().toLowerCase();
  return lower.startsWith('com.example.') || lower.startsWith('org.example.');
}

export function suggestUniqueBundleId(currentBundleId?: string, teamId?: string, username?: string): string {
  let suffix = 'myapp';
  if (currentBundleId?.trim()) {
    const trimmed = currentBundleId.trim();
    const dot = trimmed.lastIndexOf('.');
    const tail = (dot >= 0 ? trimmed.slice(dot + 1) : trimmed).toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (tail && /^[a-z]/.test(tail)) {
      suffix = tail;
    }
  }
  const rawUser = username ?? (() => {
    try {
      return os.userInfo().username;
    } catch {
      return process.env.USER ?? '';
    }
  })();
  const cleanUser = rawUser.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (cleanUser && /^[a-z]/.test(cleanUser) && !genericUsernames.has(cleanUser)) {
    return `com.${cleanUser}.${suffix}`;
  }
  const cleanTeam = (teamId ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (cleanTeam) {
    return `com.dev${cleanTeam}.${suffix}`;
  }
  return `com.local.${suffix}`;
}

export function localXcconfigPath(appRoot: string): string {
  return path.join(appRoot, 'platform', 'ios', 'Config', 'Local.xcconfig');
}

function isUsableSigningValue(value?: string): boolean {
  return Boolean(value && value.trim() && value.trim() !== 'YOUR_TEAM_ID' && !value.trim().startsWith('$('));
}

function isXcconfigAssignment(rawLine: string, key: string): boolean {
  const comment = rawLine.indexOf('//');
  const line = (comment >= 0 ? rawLine.slice(0, comment) : rawLine).trim();
  if (!line || line.startsWith('#')) return false;
  const eq = line.indexOf('=');
  if (eq < 0) return false;
  const lhsRaw = line.slice(0, eq).trim();
  const bracket = lhsRaw.indexOf('[');
  const lhs = (bracket >= 0 ? lhsRaw.slice(0, bracket) : lhsRaw).trim();
  return lhs === key;
}

async function readXcconfigValue(filePath: string, key: string): Promise<string | undefined> {
  const content = await fs.readFile(filePath, 'utf8').catch(() => undefined);
  if (content === undefined) return undefined;
  let found: string | undefined;
  for (const rawLine of content.split(/\r?\n/)) {
    if (!isXcconfigAssignment(rawLine, key)) continue;
    const comment = rawLine.indexOf('//');
    const line = (comment >= 0 ? rawLine.slice(0, comment) : rawLine).trim();
    const eq = line.indexOf('=');
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1);
    }
    found = value;
  }
  return found;
}

export async function hasProjectIosSigning(appRoot: string): Promise<boolean> {
  for (const rel of ['Local.xcconfig', 'Base.xcconfig']) {
    const file = path.join(appRoot, 'platform', 'ios', 'Config', rel);
    const [team, profile] = await Promise.all([
      readXcconfigValue(file, 'DEVELOPMENT_TEAM'),
      readXcconfigValue(file, 'PROVISIONING_PROFILE_SPECIFIER'),
    ]);
    if (isUsableSigningValue(team) || isUsableSigningValue(profile)) {
      return true;
    }
  }
  return false;
}

export async function readLocalBundleId(appRoot: string): Promise<string | undefined> {
  const value = await readXcconfigValue(localXcconfigPath(appRoot), 'PRODUCT_BUNDLE_IDENTIFIER');
  return isUsableSigningValue(value) ? value : undefined;
}

export async function readBaseBundleId(appRoot: string): Promise<string | undefined> {
  const value = await readXcconfigValue(
    path.join(appRoot, 'platform', 'ios', 'Config', 'Base.xcconfig'),
    'PRODUCT_BUNDLE_IDENTIFIER',
  );
  return isUsableSigningValue(value) ? value : undefined;
}

export async function readEffectiveBundleId(appRoot: string): Promise<string | undefined> {
  return (await readLocalBundleId(appRoot)) ?? (await readBaseBundleId(appRoot));
}

export async function writeLocalBundleId(appRoot: string, bundleId: string): Promise<string> {
  const cleaned = bundleId.trim();
  if (cleaned && !isValidBundleId(cleaned)) {
    throw new Error('Bundle ID must be a reverse-domain identifier (for example com.yourname.myapp).');
  }
  const file = localXcconfigPath(appRoot);
  const existing = await fs.readFile(file, 'utf8').catch(() => undefined);
  const lines = existing !== undefined ? existing.split(/\r?\n/) : [];
  if (lines.length && lines[lines.length - 1] === '') {
    lines.pop();
  }
  let replaced = false;
  const output: string[] = [];
  for (const line of lines) {
    if (isXcconfigAssignment(line, 'PRODUCT_BUNDLE_IDENTIFIER')) {
      if (cleaned && !replaced) {
        output.push(`PRODUCT_BUNDLE_IDENTIFIER = ${cleaned}`);
        replaced = true;
      }
    } else {
      output.push(line);
    }
  }
  if (cleaned && !replaced) {
    output.push(`PRODUCT_BUNDLE_IDENTIFIER = ${cleaned}`);
  }
  if (output.every(line => !line.trim())) {
    await fs.rm(file, { force: true });
    return file;
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, output.join('\n') + '\n', 'utf8');
  return file;
}

export function extractProjectIdPrefix(projectId?: string): string | undefined {
  const trimmed = projectId?.trim();
  if (!trimmed) return undefined;
  const dot = trimmed.lastIndexOf('.');
  if (dot <= 0) return undefined;
  const prefix = trimmed.slice(0, dot);
  const lower = prefix.toLowerCase();
  if (lower === 'com.example' || lower.startsWith('com.example.') ||
      lower === 'org.example' || lower.startsWith('org.example.')) {
    return undefined;
  }
  return prefix;
}
