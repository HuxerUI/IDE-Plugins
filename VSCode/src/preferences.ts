import * as vscode from 'vscode';
import { readAbis } from './abi';
import { isMobile, MobileTarget } from './devices';
import { canBuild, hostTarget, isTarget, Project, projectId, Target } from './projects';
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

type Message = Record<string, unknown>;
type Preferences = Omit<RunOptions, 'action' | 'device' | 'abis'> & {
  devices?: Partial<Record<MobileTarget, string>>;
  abiByTarget?: Partial<Record<Target, string>>;
};

export function readPreferences(state: vscode.Memento, project: Project): Preferences {
  const saved = state.get<Preferences>('sidebar.options:' + projectId(project), {});
  const target = saved.target && project.platforms.includes(saved.target) && canBuild(saved.target)
    ? saved.target : defaultTarget(project);
  return { ...saved, target };
}

export function defaults(state: vscode.Memento, project: Project, action: Action, override?: Target): RunOptions {
  const { target: preferred, devices, abiByTarget, ...options } = readPreferences(state, project);
  const target = override ?? preferred;
  const device = isMobile(target) && (target === 'ios' || action === 'run' || action === 'watch')
    ? devices?.[target] || undefined : undefined;
  const abis = target ? readAbis(target, abiByTarget?.[target]?.split(',')) : undefined;
  return { ...options, target, action, device, abis };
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
  return {
    target,
    configuration: message.configuration === 'debug' || message.configuration === 'release' ? message.configuration : undefined,
    optimization: isOptimization(message.optimization) ? message.optimization : undefined,
    lto: isLto(message.lto) ? message.lto : undefined,
    format: message.format === 'deb' || message.format === 'rpm' ? message.format : undefined,
    devices,
    abiByTarget,
  };
}
