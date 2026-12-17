import * as vscode from 'vscode';
import { readAbis } from './abi';
import { isMobile, MobileTarget } from './devices';
import { canBuild, hostTarget, isTarget, Project, projectId, Target } from './projects';
import { IosFormat, isIosFormat, isLinuxFormat, LinuxFormat, PackageFormat } from './signing';
import type { Action, Lto, Optimization, RunOptions } from './tasks';

export function isOptimization(value: unknown): value is Optimization {
  return value === 'default' || value === 'size' || value === 'minsize';
}

export function isLto(value: unknown): value is Lto {
  return value === 'on' || value === 'off';
}

function defaultTarget(project: Project): Target | undefined {
  const available = project.platforms.filter(canBuild);
  return available.find(target => target === hostTarget) ?? available[0];
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

type Message = Record<string, unknown>;
type Preferences = Omit<RunOptions, 'action' | 'device' | 'abis' | 'format' | 'team' | 'signIdentity' | 'provisioningProfile' | 'exportOptions'> & {
  format?: LinuxFormat;
  iosFormat?: IosFormat;
  iosTeam?: string;
  iosSignIdentity?: string;
  iosProvisioningProfile?: string;
  iosExportOptions?: string;
  devices?: Partial<Record<MobileTarget, string>>;
  abiByTarget?: Partial<Record<Target, string>>;
};

export function readPreferences(state: vscode.Memento, project: Project): Preferences {
  const saved = state.get<Preferences>('sidebar.options:' + projectId(project), {});
  const target = saved.target && project.platforms.includes(saved.target) && canBuild(saved.target)
    ? saved.target : defaultTarget(project);
  return { ...saved, target };
}

export function defaults(
  state: vscode.Memento,
  project: Project,
  action: Action,
  override?: Target,
  overrideFormat?: PackageFormat,
): RunOptions {
  const {
    target: preferred, devices, abiByTarget, format: linuxFormat, iosFormat,
    iosTeam, iosSignIdentity, iosProvisioningProfile, iosExportOptions, ...options
  } = readPreferences(state, project);
  const target = override ?? preferred;
  const device = isMobile(target) && (action === 'run' || action === 'watch' || (target === 'ios' && action === 'build'))
    ? devices?.[target] || undefined : undefined;
  const abis = target ? readAbis(target, abiByTarget?.[target]?.split(',')) : undefined;
  const format = action === 'package'
    ? (overrideFormat ?? (target === 'linux' ? linuxFormat : target === 'ios' ? iosFormat : undefined))
    : undefined;
  const simulatorPackage = action === 'package' && target === 'ios' && format === 'simulator';
  const iosOptions = target === 'ios' && action !== 'doctor' && !simulatorPackage ? {
    team: iosTeam,
    signIdentity: iosProvisioningProfile ? iosSignIdentity : undefined,
    provisioningProfile: iosProvisioningProfile,
    exportOptions: action === 'package' && format !== 'xcarchive' ? iosExportOptions : undefined,
  } : {};
  return { ...options, ...iosOptions, target, action, device, abis, format };
}

export function preferences(message: Message, project: Project, previous: Preferences): Preferences {
  const target = isTarget(message.target) && project.platforms.includes(message.target) && canBuild(message.target)
    ? message.target : defaultTarget(project);
  const devices = { ...previous.devices };
  const abiByTarget = { ...previous.abiByTarget };
  if (isMobile(target) && typeof message.device === 'string') {
    devices[target] = message.device;
  }
  if (target && typeof message.abi === 'string') {
    const abis = readAbis(target, message.abi.split(','));
    abiByTarget[target] = target === 'android' && message.abi === 'device' ? 'device' : abis?.join(',') ?? '';
  }
  const format = message.format === undefined
    ? previous.format
    : (isLinuxFormat(message.format) && message.format !== 'appimage' ? message.format : undefined);
  const iosFormat = message.iosFormat === undefined
    ? previous.iosFormat
    : (isIosFormat(message.iosFormat) && message.iosFormat !== 'development' ? message.iosFormat : undefined);
  const iosProvisioningProfile = message.iosProvisioningProfile === undefined
    ? previous.iosProvisioningProfile : nonEmpty(message.iosProvisioningProfile);
  const iosSignIdentity = iosProvisioningProfile
    ? (message.iosSignIdentity === undefined ? previous.iosSignIdentity : nonEmpty(message.iosSignIdentity))
    : undefined;
  return {
    target,
    configuration: message.configuration === 'debug' || message.configuration === 'release' ? message.configuration : undefined,
    optimization: isOptimization(message.optimization) ? message.optimization : undefined,
    lto: isLto(message.lto) ? message.lto : undefined,
    format,
    iosFormat,
    iosTeam: message.iosTeam === undefined ? previous.iosTeam : nonEmpty(message.iosTeam),
    iosSignIdentity,
    iosProvisioningProfile,
    iosExportOptions: message.iosExportOptions === undefined ? previous.iosExportOptions : nonEmpty(message.iosExportOptions),
    devices,
    abiByTarget,
  };
}
