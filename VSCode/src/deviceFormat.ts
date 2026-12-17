export type MobileTarget = 'android' | 'ios';

export interface Device {
  id: string;
  label: string;
  abis?: string[];
  kind?: 'physical' | 'simulator';
}

export interface UnavailableDevice {
  id: string;
  label: string;
  state: string;
}

export function isMobile(target: unknown): target is MobileTarget {
  return target === 'android' || target === 'ios';
}

function stateRank(state: string): number {
  if (state === 'unauthorized') return 0;
  if (state === 'unavailable') return 1;
  if (state === 'offline') return 2;
  return 3;
}

export function parseDeviceOutput(output: string): { ready: Device[]; unavailable: UnavailableDevice[] } {
  const ready: Device[] = [];
  const unavailable: UnavailableDevice[] = [];
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*\[([^\]]+)\]\s+(\S+)(?:\s+\((.+)\))?\s*$/.exec(line);
    if (!match) {
      continue;
    }
    const state = match[1].trim().toLowerCase();
    const id = match[2];
    const label = match[3]?.trim() || id;
    if (state === 'ready') {
      ready.push({ id, label });
    } else {
      unavailable.push({ id, label, state });
    }
  }
  unavailable.sort((a, b) => stateRank(a.state) - stateRank(b.state));
  return { ready, unavailable };
}

export function deviceHelp(target: MobileTarget): string {
  return target === 'android'
    ? 'Start an emulator or connect and authorize an ADB device.'
    : 'Start an Xcode simulator or connect and pair an iOS device.';
}

export function formatUnavailableDetail(unavailable: readonly UnavailableDevice[], target: MobileTarget): string {
  const lines: string[] = [];
  const unauthorized = unavailable.filter(d => d.state === 'unauthorized');
  const other = unavailable.filter(d => d.state !== 'unauthorized' && d.state !== 'offline');
  const offline = unavailable.filter(d => d.state === 'offline');

  const appendSample = (prefix: string, items: readonly UnavailableDevice[], limit: number) => {
    for (const item of items.slice(0, limit)) {
      const display = item.label === item.id ? item.id : `${item.label} (${item.id})`;
      lines.push(`${prefix}: ${display}`);
    }
    if (items.length > limit) {
      lines.push(`${prefix}: …and ${items.length - limit} more`);
    }
  };

  appendSample('Unauthorized', unauthorized, 5);
  appendSample('Unavailable', other, 3);
  if (target === 'ios') {
    if (offline.length > 0) {
      lines.push(`${offline.length} offline iOS simulator${offline.length === 1 ? '' : 's'}.`);
    }
  } else {
    appendSample('Offline', offline, 3);
  }
  lines.push(deviceHelp(target));
  return lines.join('\n');
}
