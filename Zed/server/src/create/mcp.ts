import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createProject } from './create';
import { BuildSystem, discoverProjects, hostTarget, isMobile, isTarget, Target, targets } from '../core/projects';
import {
  discoverIosSigning,
  iosPackageFormats,
  isIosPackageFormat,
  isPlaceholderBundleId,
  readBaseBundleId,
  readEffectiveBundleId,
  readyDevices,
  resolveSdk,
  sdkCommand,
  SdkSettings,
  suggestUniqueBundleId,
  writeLocalBundleId,
} from '../core/sdk';
import { isSameOrInside, realpathOrSame } from '../core/util';
import { writeZedWorkspaceConfigs } from '../editor/tasks';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: Record<string, unknown>;
}

const TOOLS = [
  {
    name: 'huxerui_create_project',
    description: 'Create a new HuxerUI CMake or mcpp application or library project using the installed HuxerUI SDK CLI, and generate .zed/tasks.json and .zed/debug.json. Pass parentDir as the absolute path to the user workspace or desired parent directory.',
    inputSchema: {
      type: 'object',
      required: ['name', 'parentDir'],
      properties: {
        kind: {
          type: 'string',
          enum: ['app', 'library'],
          default: 'app',
          description: 'Whether to create an application or a library (with examples/preview).',
        },
        name: {
          type: 'string',
          description: 'Project directory and target name (starts with a letter; letters, digits, underscores, hyphens).',
        },
        parentDir: {
          type: 'string',
          description: 'Absolute path to the parent directory (e.g. the open Zed workspace root) in which to create the project folder.',
        },
        buildSystem: {
          type: 'string',
          enum: ['cmake', 'mcpp'],
          default: 'cmake',
          description: 'Build system for the new project.',
        },
        platforms: {
          type: 'array',
          items: { type: 'string', enum: [...targets] },
          description: 'Target platforms for CMake projects (defaults to all native platforms except web for apps, empty for libraries).',
        },
        projectId: {
          type: 'string',
          description: 'Optional lowercase reverse-domain project ID for CMake (e.g. com.example.myapp).',
        },
        template: {
          type: 'string',
          enum: ['app', 'navigation'],
          description: 'Optional template for mcpp applications.',
        },
        includeAgentSkills: {
          type: 'boolean',
          default: true,
          description: 'Include AI agent skills (.agents/skills) in the new project (defaults to true; set false to pass --agent none).',
        },
        sdk: {
          type: 'string',
          description: 'Optional explicit path to an installed HuxerUI SDK or source checkout.',
        },
      },
    },
  },
  {
    name: 'huxerui_doctor',
    description: 'Diagnose the HuxerUI toolchain environment for a target platform (windows, macos, linux, android, ios, web).',
    inputSchema: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          enum: [...targets],
          description: 'Target platform to diagnose. Defaults to the current host platform.',
        },
        projectDir: {
          type: 'string',
          description: 'Optional HuxerUI project directory. Defaults to the current workspace directory.',
        },
        sdk: {
          type: 'string',
          description: 'Optional explicit HuxerUI SDK path.',
        },
      },
    },
  },
  {
    name: 'huxerui_devices',
    description: 'List ready Android or iOS devices/simulators discovered by the HuxerUI SDK.',
    inputSchema: {
      type: 'object',
      required: ['target'],
      properties: {
        target: {
          type: 'string',
          enum: ['android', 'ios'],
          description: 'Mobile platform to scan.',
        },
        projectDir: {
          type: 'string',
          description: 'Optional HuxerUI project directory.',
        },
        sdk: {
          type: 'string',
          description: 'Optional explicit HuxerUI SDK path.',
        },
      },
    },
  },
  {
    name: 'huxerui_signing',
    description: 'Discover local Apple Developer teams, code-signing certificates, and iOS provisioning profiles via `huxerui signing ios --json` (macOS only).',
    inputSchema: {
      type: 'object',
      properties: {
        projectDir: {
          type: 'string',
          description: 'Optional HuxerUI project directory so profiles are matched against the project bundle identifier.',
        },
        sdk: {
          type: 'string',
          description: 'Optional explicit HuxerUI SDK path.',
        },
      },
    },
  },
  {
    name: 'huxerui_set_ios_bundle_id',
    description: 'Set or clear a local PRODUCT_BUNDLE_IDENTIFIER override in platform/ios/Config/Local.xcconfig (gitignored) to avoid com.example.* collisions on physical iOS devices.',
    inputSchema: {
      type: 'object',
      required: ['projectDir', 'bundleId'],
      properties: {
        projectDir: {
          type: 'string',
          description: 'Absolute path to the HuxerUI project directory.',
        },
        bundleId: {
          type: 'string',
          description: 'Reverse-domain Bundle ID (e.g. com.yourname.myapp), or empty string to reset to Base.xcconfig.',
        },
      },
    },
  },
  {
    name: 'huxerui_generate_zed_configs',
    description: 'Discover HuxerUI projects in a workspace and generate/update .zed/tasks.json and .zed/debug.json, optionally embedding iOS signing and packaging flags.',
    inputSchema: {
      type: 'object',
      required: ['workspaceDir'],
      properties: {
        workspaceDir: {
          type: 'string',
          description: 'Absolute path to the workspace root directory.',
        },
        sdk: {
          type: 'string',
          description: 'Optional explicit HuxerUI SDK path.',
        },
        iosTeam: {
          type: 'string',
          description: 'Optional Apple Developer team ID (--team) for generated iOS tasks.',
        },
        iosSignIdentity: {
          type: 'string',
          description: 'Optional iOS signing certificate name or SHA-1 (--sign-identity) for manual signing (requires iosProvisioningProfile).',
        },
        iosProvisioningProfile: {
          type: 'string',
          description: 'Optional iOS provisioning profile name or UUID (--provisioning-profile) for manual signing.',
        },
        iosPackageFormat: {
          type: 'string',
          enum: [...iosPackageFormats],
          description: 'Optional iOS package format (--format) for the generated device/archive package task.',
        },
        iosExportOptions: {
          type: 'string',
          description: 'Optional ExportOptions.plist path (--export-options) for generated iOS .ipa package tasks.',
        },
      },
    },
  },
];

export class HuxerMcpServer {
  private readonly defaultSettings: SdkSettings;
  private readonly extensionWorkDir?: string;

  constructor(
    private readonly defaultCwd: string,
    private readonly writeLine: (payload: unknown) => void,
    env: NodeJS.ProcessEnv = process.env,
  ) {
    this.defaultSettings = {
      sdk: env.HUXERUI_ZED_SDK || undefined,
      sdkVersion: env.HUXERUI_ZED_SDK_VERSION || undefined,
      sourceCheckout: env.HUXERUI_ZED_SOURCE_CHECKOUT || undefined,
      sourceCli: env.HUXERUI_ZED_SOURCE_CLI || undefined,
      iosTeam: env.HUXERUI_ZED_IOS_TEAM || undefined,
      iosSignIdentity: env.HUXERUI_ZED_IOS_SIGN_IDENTITY || undefined,
      iosProvisioningProfile: env.HUXERUI_ZED_IOS_PROVISIONING_PROFILE || undefined,
      iosPackageFormat: isIosPackageFormat(env.HUXERUI_ZED_IOS_PACKAGE_FORMAT)
        ? env.HUXERUI_ZED_IOS_PACKAGE_FORMAT : undefined,
      iosExportOptions: env.HUXERUI_ZED_IOS_EXPORT_OPTIONS || undefined,
    };
    this.extensionWorkDir = env.HUXERUI_ZED_WORKDIR ? realpathOrSame(env.HUXERUI_ZED_WORKDIR) : undefined;
  }

  private assertNotExtensionWorkDir(dir: string, label: string): void {
    if (this.extensionWorkDir && isSameOrInside(this.extensionWorkDir, realpathOrSame(dir))) {
      throw new Error(
        `Refusing to use Zed extension internal work directory (${dir}) as ${label}. Pass the user's workspace absolute path.`,
      );
    }
  }

  async handleMessage(raw: unknown): Promise<void> {
    const req = raw as JsonRpcRequest;
    if (!req || typeof req.method !== 'string') return;
    if (req.id === undefined || req.id === null) {
      // Notifications (e.g. notifications/initialized) do not receive responses.
      return;
    }

    try {
      const result = await this.handleRequest(req.method, req.params ?? {});
      this.writeLine({ jsonrpc: '2.0', id: req.id, result });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.writeLine({
        jsonrpc: '2.0',
        id: req.id,
        error: { code: -32603, message },
      });
    }
  }

  private async handleRequest(method: string, params: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case 'initialize': {
        const clientVersion = typeof params.protocolVersion === 'string' ? params.protocolVersion : '2024-11-05';
        return {
          protocolVersion: clientVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'huxerui-zed-mcp', version: '0.1.0' },
        };
      }
      case 'ping':
        return {};
      case 'tools/list':
        return { tools: TOOLS };
      case 'tools/call':
        return this.callTool(String(params.name ?? ''), (params.arguments as Record<string, unknown>) ?? {});
      default:
        throw new Error(`Unsupported MCP method: ${method}`);
    }
  }

  private async callTool(name: string, args: Record<string, unknown>): Promise<{
    content: { type: 'text'; text: string }[];
    isError?: boolean;
  }> {
    try {
      const settings: SdkSettings = {
        ...this.defaultSettings,
        ...(typeof args.sdk === 'string' && args.sdk ? { sdk: args.sdk } : {}),
      };

      if (name === 'huxerui_create_project') {
        const projectName = String(args.name ?? '').trim();
        const rawParent = typeof args.parentDir === 'string' ? args.parentDir.trim() : '';
        if (!rawParent || !path.isAbsolute(rawParent)) {
          throw new Error('Specify parentDir as an absolute directory path (for example, the open Zed workspace root).');
        }
        const parentDir = path.resolve(rawParent);
        this.assertNotExtensionWorkDir(parentDir, 'parentDir');
        const kind = args.kind === 'library' ? 'library' : 'app';
        const buildSystem: BuildSystem = args.buildSystem === 'mcpp' ? 'mcpp' : 'cmake';
        const platforms = Array.isArray(args.platforms)
          ? args.platforms.filter(isTarget)
          : undefined;
        const created = await createProject(
          {
            kind,
            name: projectName,
            parent: parentDir,
            buildSystem,
            platforms,
            projectId: typeof args.projectId === 'string' ? args.projectId : undefined,
            template: args.template === 'navigation' ? 'navigation' : (args.template === 'app' ? 'app' : undefined),
            includeAgentSkills: typeof args.includeAgentSkills === 'boolean' ? args.includeAgentSkills : true,
          },
          settings,
        );
        return {
          content: [{
            type: 'text',
            text: JSON.stringify(created, null, 2),
          }],
        };
      }

      if (name === 'huxerui_doctor') {
        const projectDir = typeof args.projectDir === 'string' && args.projectDir.trim()
          ? path.resolve(args.projectDir)
          : this.defaultCwd;
        const target: Target = isTarget(args.target) ? args.target : (hostTarget ?? 'macos');
        const sdk = await resolveSdk(projectDir, settings);
        if (!sdk) throw new Error('Could not find a HuxerUI SDK (0.5.0+).');
        const out = await sdkCommand(sdk, ['doctor', target, '--sdk', sdk.root], projectDir, 60_000);
        return { content: [{ type: 'text', text: out.trim() || 'Doctor completed with no output.' }] };
      }

      if (name === 'huxerui_devices') {
        const projectDir = typeof args.projectDir === 'string' && args.projectDir.trim()
          ? path.resolve(args.projectDir)
          : this.defaultCwd;
        if (!isMobile(args.target)) throw new Error('Specify target as "android" or "ios".');
        const sdk = await resolveSdk(projectDir, settings);
        if (!sdk) throw new Error('Could not find a HuxerUI SDK (0.5.0+).');
        const devices = await readyDevices(sdk, projectDir, args.target);
        return { content: [{ type: 'text', text: JSON.stringify(devices, null, 2) }] };
      }

      if (name === 'huxerui_signing') {
        const projectDir = typeof args.projectDir === 'string' && args.projectDir.trim()
          ? path.resolve(args.projectDir)
          : this.defaultCwd;
        const projects = await discoverProjects([projectDir]).catch(() => []);
        const targetProject = projects.find(p => p.platforms.includes('ios')) ?? projects[0];
        const appDir = targetProject ? (targetProject.preview ?? targetProject.root) : projectDir;
        const sdk = await resolveSdk(targetProject?.root ?? projectDir, settings);
        if (!sdk) throw new Error('Could not find a HuxerUI SDK.');
        const catalog = await discoverIosSigning(sdk, appDir);
        const effectiveBundleId = (await readEffectiveBundleId(appDir)) ?? catalog.bundleIdentifier;
        const enriched = effectiveBundleId ? { ...catalog, bundleIdentifier: effectiveBundleId } : catalog;
        const placeholderBundleId = isPlaceholderBundleId(effectiveBundleId);
        const payload = placeholderBundleId
          ? {
              ...enriched,
              placeholderBundleId: true,
              suggestedBundleId: suggestUniqueBundleId(effectiveBundleId, catalog.teams[0]?.id),
            }
          : enriched;
        return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] };
      }

      if (name === 'huxerui_set_ios_bundle_id') {
        const rawDir = typeof args.projectDir === 'string' ? args.projectDir.trim() : '';
        if (!rawDir || !path.isAbsolute(rawDir)) {
          throw new Error('Specify projectDir as an absolute directory path.');
        }
        if (typeof args.bundleId !== 'string') {
          throw new Error('Specify bundleId as a string (or an empty string to reset Local.xcconfig).');
        }
        const projectDir = path.resolve(rawDir);
        this.assertNotExtensionWorkDir(projectDir, 'projectDir');
        const projects = await discoverProjects([projectDir]).catch(() => []);
        const targetProject = projects.find(p => p.platforms.includes('ios')) ?? projects[0];
        const appDir = targetProject ? (targetProject.preview ?? targetProject.root) : projectDir;
        const iosDir = path.join(appDir, 'platform', 'ios');
        const hasIos = await fs.stat(iosDir).then(stat => stat.isDirectory()).catch(() => false);
        if (!hasIos) {
          throw new Error(`No iOS platform directory found under ${appDir}.`);
        }
        const rawBundleId = args.bundleId.trim();
        const baseBundleId = await readBaseBundleId(appDir);
        const toWrite = rawBundleId && rawBundleId !== baseBundleId ? rawBundleId : '';
        const xcconfigPath = await writeLocalBundleId(appDir, toWrite);
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({ xcconfigPath, bundleId: toWrite || null }, null, 2),
          }],
        };
      }

      if (name === 'huxerui_generate_zed_configs') {
        const rawWorkspace = typeof args.workspaceDir === 'string' ? args.workspaceDir.trim() : '';
        if (!rawWorkspace || !path.isAbsolute(rawWorkspace)) {
          throw new Error('Specify workspaceDir as an absolute workspace path.');
        }
        const workspaceDir = path.resolve(rawWorkspace);
        this.assertNotExtensionWorkDir(workspaceDir, 'workspaceDir');
        const projects = await discoverProjects([workspaceDir]);
        if (!projects.length) {
          throw new Error(`No HuxerUI projects found under ${workspaceDir}.`);
        }
        let iosPackageFormatOverride: { iosPackageFormat: SdkSettings['iosPackageFormat'] } | undefined;
        if (args.iosPackageFormat !== undefined) {
          if (typeof args.iosPackageFormat !== 'string') {
            throw new Error('iosPackageFormat must be a string.');
          }
          const trimmedFormat = args.iosPackageFormat.trim();
          if (!trimmedFormat) {
            iosPackageFormatOverride = { iosPackageFormat: undefined };
          } else if (isIosPackageFormat(trimmedFormat)) {
            iosPackageFormatOverride = { iosPackageFormat: trimmedFormat };
          } else {
            throw new Error(`Unsupported iosPackageFormat "${trimmedFormat}".`);
          }
        }
        const taskSettings: SdkSettings = {
          ...settings,
          ...(typeof args.iosTeam === 'string' ? { iosTeam: args.iosTeam.trim() || undefined } : {}),
          ...(typeof args.iosSignIdentity === 'string' ? { iosSignIdentity: args.iosSignIdentity.trim() || undefined } : {}),
          ...(typeof args.iosProvisioningProfile === 'string'
            ? { iosProvisioningProfile: args.iosProvisioningProfile.trim() || undefined } : {}),
          ...(iosPackageFormatOverride ?? {}),
          ...(typeof args.iosExportOptions === 'string'
            ? { iosExportOptions: args.iosExportOptions.trim() || undefined } : {}),
        };
        const sdk = await resolveSdk(projects[0].root, taskSettings);
        const result = await writeZedWorkspaceConfigs(workspaceDir, projects, sdk, taskSettings);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      throw new Error(`Unknown HuxerUI MCP tool: ${name}`);
    } catch (error) {
      return {
        isError: true,
        content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
      };
    }
  }
}

export function runMcpServer(defaultCwd: string): void {
  const server = new HuxerMcpServer(defaultCwd, payload => {
    process.stdout.write(JSON.stringify(payload) + '\n');
  });

  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    buffer += chunk;
    while (true) {
      const nl = buffer.indexOf('\n');
      if (nl === -1) break;
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      // Ignore Content-Length header lines if a client uses framed stdio.
      if (/^Content-Length:/i.test(line)) continue;
      try {
        void server.handleMessage(JSON.parse(line));
      } catch {
        // Ignore non-JSON lines.
      }
    }
  });
}
