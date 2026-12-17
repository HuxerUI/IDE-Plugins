use std::env;
use std::fs;
use std::path::PathBuf;
use zed_extension_api as zed;
use zed::serde_json;
use zed::settings::{ContextServerSettings, LspSettings};

const SERVER_JS: &str = include_str!("../server/dist/server.cjs");
const SERVER_FILENAME: &str = "huxerui-zed-server.cjs";

struct HuxerUIExtension;

fn normalize_host_path(path: PathBuf) -> String {
    let raw = path.to_string_lossy().into_owned();
    // On Windows, WASI current_dir() can return a leading slash before the drive letter (e.g. "/C:/Users/...").
    let bytes = raw.as_bytes();
    if bytes.len() >= 3
        && bytes[0] == b'/'
        && bytes[1].is_ascii_alphabetic()
        && bytes[2] == b':'
    {
        return raw[1..].to_string();
    }
    raw
}

fn ensure_server_script_on_disk() -> zed::Result<String> {
    let work_dir = env::current_dir()
        .map_err(|err| format!("failed to resolve extension directory: {err}"))?;
    let script = PathBuf::from(&work_dir).join(SERVER_FILENAME);
    let needs_write = match fs::read_to_string(&script) {
        Ok(existing) => existing != SERVER_JS,
        Err(_) => true,
    };
    if needs_write {
        fs::write(&script, SERVER_JS)
            .map_err(|err| format!("failed to write bundled HuxerUI server script: {err}"))?;
    }
    Ok(normalize_host_path(script))
}

fn node_and_script() -> zed::Result<(String, String)> {
    let node = zed::node_binary_path()?;
    let script = ensure_server_script_on_disk()?;
    Ok((node, script))
}

fn parse_huxerui_task_target(args: &[String]) -> Option<String> {
    let mut iter = args.iter();
    while let Some(arg) = iter.next() {
        if arg == "run" || arg == "build" {
            if let Some(target) = iter.next() {
                if matches!(
                    target.as_str(),
                    "windows" | "macos" | "linux" | "android" | "ios"
                ) {
                    return Some(target.clone());
                }
            }
        }
    }
    None
}

impl zed::Extension for HuxerUIExtension {
    fn new() -> Self {
        Self
    }

    fn language_server_command(
        &mut self,
        _language_server_id: &zed::LanguageServerId,
        worktree: &zed::Worktree,
    ) -> zed::Result<zed::Command> {
        let (node, script) = node_and_script()?;
        let mut env = worktree.shell_env();
        env.push((
            "HUXERUI_ZED_WORKDIR".to_string(),
            env::current_dir()
                .map(normalize_host_path)
                .unwrap_or_default(),
        ));
        Ok(zed::Command {
            command: node,
            args: vec![script, "lsp".to_string()],
            env,
        })
    }

    fn language_server_initialization_options(
        &mut self,
        language_server_id: &zed::LanguageServerId,
        worktree: &zed::Worktree,
    ) -> zed::Result<Option<serde_json::Value>> {
        let settings = LspSettings::for_worktree(language_server_id.as_ref(), worktree)
            .ok()
            .and_then(|lsp| lsp.initialization_options);
        Ok(settings)
    }

    fn language_server_workspace_configuration(
        &mut self,
        language_server_id: &zed::LanguageServerId,
        worktree: &zed::Worktree,
    ) -> zed::Result<Option<serde_json::Value>> {
        let settings = LspSettings::for_worktree(language_server_id.as_ref(), worktree)
            .ok()
            .and_then(|lsp| lsp.settings);
        Ok(settings)
    }

    fn context_server_command(
        &mut self,
        context_server_id: &zed::ContextServerId,
        project: &zed::Project,
    ) -> zed::Result<zed::Command> {
        if context_server_id.as_ref() != "huxerui" {
            return Err(format!("Unsupported context server: {context_server_id}"));
        }
        let (node, script) = node_and_script()?;
        let mut env = Vec::new();
        if let Ok(work_dir) = env::current_dir() {
            env.push((
                "HUXERUI_ZED_WORKDIR".to_string(),
                normalize_host_path(work_dir),
            ));
        }
        if let Ok(settings) = ContextServerSettings::for_project("huxerui", project) {
            if let Some(obj) = settings.settings.and_then(|v| v.as_object().cloned()) {
                if let Some(sdk) = obj.get("sdk").and_then(|v| v.as_str()) {
                    env.push(("HUXERUI_ZED_SDK".to_string(), sdk.to_string()));
                }
                if let Some(ver) = obj.get("sdkVersion").and_then(|v| v.as_str()) {
                    env.push(("HUXERUI_ZED_SDK_VERSION".to_string(), ver.to_string()));
                }
                if let Some(src) = obj.get("sourceCheckout").and_then(|v| v.as_str()) {
                    env.push(("HUXERUI_ZED_SOURCE_CHECKOUT".to_string(), src.to_string()));
                }
                if let Some(cli) = obj.get("sourceCli").and_then(|v| v.as_str()) {
                    env.push(("HUXERUI_ZED_SOURCE_CLI".to_string(), cli.to_string()));
                }
                if let Some(team) = obj.get("iosTeam").and_then(|v| v.as_str()) {
                    env.push(("HUXERUI_ZED_IOS_TEAM".to_string(), team.to_string()));
                }
                if let Some(identity) = obj.get("iosSignIdentity").and_then(|v| v.as_str()) {
                    env.push(("HUXERUI_ZED_IOS_SIGN_IDENTITY".to_string(), identity.to_string()));
                }
                if let Some(profile) = obj.get("iosProvisioningProfile").and_then(|v| v.as_str()) {
                    env.push(("HUXERUI_ZED_IOS_PROVISIONING_PROFILE".to_string(), profile.to_string()));
                }
                if let Some(format) = obj.get("iosPackageFormat").and_then(|v| v.as_str()) {
                    env.push(("HUXERUI_ZED_IOS_PACKAGE_FORMAT".to_string(), format.to_string()));
                }
                if let Some(export_options) = obj.get("iosExportOptions").and_then(|v| v.as_str()) {
                    env.push(("HUXERUI_ZED_IOS_EXPORT_OPTIONS".to_string(), export_options.to_string()));
                }
            }
        }
        Ok(zed::Command {
            command: node,
            args: vec![script, "mcp".to_string()],
            env,
        })
    }

    fn context_server_configuration(
        &mut self,
        context_server_id: &zed::ContextServerId,
        _project: &zed::Project,
    ) -> zed::Result<Option<zed::ContextServerConfiguration>> {
        if context_server_id.as_ref() != "huxerui" {
            return Ok(None);
        }
        Ok(Some(zed::ContextServerConfiguration {
            installation_instructions: "Exposes HuxerUI project creation (`huxerui_create_project`), toolchain diagnostics (`huxerui_doctor`), device discovery (`huxerui_devices`), iOS signing discovery (`huxerui_signing`), local iOS Bundle ID overrides (`huxerui_set_ios_bundle_id`), and `.zed/` task/debug generation to Zed's Agent Panel. Optionally set `sdk` or default iOS signing options.".to_string(),
            settings_schema: serde_json::json!({
                "type": "object",
                "properties": {
                    "sdk": { "type": "string", "description": "Optional path to an installed HuxerUI SDK or source checkout." },
                    "sdkVersion": { "type": "string", "description": "Optional exact released SDK version." },
                    "sourceCheckout": { "type": "string", "description": "Optional HuxerUI source checkout path." },
                    "sourceCli": { "type": "string", "description": "Optional CLI built outside the checkout." },
                    "iosTeam": { "type": "string", "description": "Optional Apple Developer team ID (--team) for iOS tasks." },
                    "iosSignIdentity": { "type": "string", "description": "Optional iOS signing certificate name or SHA-1 (--sign-identity). Requires iosProvisioningProfile (manual signing)." },
                    "iosProvisioningProfile": { "type": "string", "description": "Optional iOS provisioning profile name or UUID (--provisioning-profile)." },
                    "iosPackageFormat": { "type": "string", "enum": ["development", "ad-hoc", "app-store", "enterprise", "xcarchive", "simulator"], "description": "Optional iOS package format (--format)." },
                    "iosExportOptions": { "type": "string", "description": "Optional ExportOptions.plist path (--export-options) for iOS .ipa packaging." }
                }
            }).to_string(),
            default_settings: "{\n  \"sdk\": \"\"\n}".to_string(),
        }))
    }

    fn complete_slash_command_argument(
        &self,
        command: zed::SlashCommand,
        args: Vec<String>,
    ) -> Result<Vec<zed::SlashCommandArgumentCompletion>, String> {
        if command.name != "huxerui-create" {
            return Ok(Vec::new());
        }
        if args.is_empty() {
            return Ok(vec![
                zed::SlashCommandArgumentCompletion {
                    label: "wizard — Open browser project creation wizard".to_string(),
                    new_text: "wizard".to_string(),
                    run_command: true,
                },
                zed::SlashCommandArgumentCompletion {
                    label: "app <Name> — Create a CMake HuxerUI application".to_string(),
                    new_text: "app ".to_string(),
                    run_command: false,
                },
                zed::SlashCommandArgumentCompletion {
                    label: "library <Name> — Create a CMake HuxerUI library".to_string(),
                    new_text: "library ".to_string(),
                    run_command: false,
                },
            ]);
        }
        Ok(Vec::new())
    }

    fn run_slash_command(
        &self,
        command: zed::SlashCommand,
        args: Vec<String>,
        worktree: Option<&zed::Worktree>,
    ) -> Result<zed::SlashCommandOutput, String> {
        if command.name != "huxerui-create" {
            return Err(format!("Unknown slash command: {}", command.name));
        }
        let (node, script) = node_and_script()?;
        let mut cmd = zed::process::Command::new(node).arg(script).arg("create");
        if let Some(wt) = worktree {
            cmd = cmd.arg("--parent").arg(wt.root_path()).envs(wt.shell_env());
        }
        cmd = cmd.args(args);

        let output = cmd.output()?;
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        if output.status != Some(0) {
            return Err(if !stderr.is_empty() {
                stderr
            } else if !stdout.is_empty() {
                stdout
            } else {
                "HuxerUI project creation failed.".to_string()
            });
        }
        let text = if stdout.is_empty() {
            "HuxerUI project created.".to_string()
        } else {
            stdout
        };
        let len = text.len() as u32;
        Ok(zed::SlashCommandOutput {
            text,
            sections: vec![zed::SlashCommandOutputSection {
                range: zed::Range { start: 0, end: len },
                label: "HuxerUI Create Project".to_string(),
            }],
        })
    }

    fn get_dap_binary(
        &mut self,
        adapter_name: String,
        config: zed::DebugTaskDefinition,
        user_provided_debug_adapter_path: Option<String>,
        worktree: &zed::Worktree,
    ) -> Result<zed::DebugAdapterBinary, String> {
        if adapter_name != "huxerui" {
            return Err(format!("Unsupported debug adapter: {adapter_name}"));
        }
        let (node, script) = node_and_script()?;
        let parsed: serde_json::Value = serde_json::from_str(&config.config)
            .map_err(|err| format!("Invalid HuxerUI debug configuration JSON: {err}"))?;
        let request = self.dap_request_kind(adapter_name, parsed)?;

        let mut args = vec![
            script,
            "dap".to_string(),
            "--worktree".to_string(),
            worktree.root_path(),
        ];
        if let Some(custom_adapter) = user_provided_debug_adapter_path {
            args.push("--adapter".to_string());
            args.push(custom_adapter);
        }

        let mut envs = worktree.shell_env();
        if let Ok(work_dir) = env::current_dir() {
            envs.push((
                "HUXERUI_ZED_WORKDIR".to_string(),
                normalize_host_path(work_dir),
            ));
        }

        Ok(zed::DebugAdapterBinary {
            command: Some(node),
            arguments: args,
            envs,
            cwd: Some(worktree.root_path()),
            connection: None,
            request_args: zed::StartDebuggingRequestArguments {
                configuration: config.config,
                request,
            },
        })
    }

    fn dap_request_kind(
        &mut self,
        adapter_name: String,
        config: serde_json::Value,
    ) -> Result<zed::StartDebuggingRequestArgumentsRequest, String> {
        if adapter_name != "huxerui" {
            return Err(format!("Unsupported debug adapter: {adapter_name}"));
        }
        match config.get("request").and_then(|v| v.as_str()) {
            Some("attach") => Ok(zed::StartDebuggingRequestArgumentsRequest::Attach),
            Some("launch") | None => Ok(zed::StartDebuggingRequestArgumentsRequest::Launch),
            Some(other) => Err(format!(
                "Invalid HuxerUI debug request `{other}`: expected `launch` or `attach`"
            )),
        }
    }

    fn dap_config_to_scenario(
        &mut self,
        config: zed::DebugConfig,
    ) -> Result<zed::DebugScenario, String> {
        let mut map = serde_json::Map::new();
        match config.request {
            zed::DebugRequest::Launch(launch) => {
                map.insert("request".into(), serde_json::Value::String("launch".into()));
                if !launch.program.is_empty() {
                    map.insert("program".into(), serde_json::Value::String(launch.program));
                }
                if let Some(cwd) = launch.cwd {
                    map.insert("cwd".into(), serde_json::Value::String(cwd));
                }
                if !launch.args.is_empty() {
                    map.insert(
                        "args".into(),
                        serde_json::Value::Array(
                            launch
                                .args
                                .into_iter()
                                .map(serde_json::Value::String)
                                .collect(),
                        ),
                    );
                }
            }
            zed::DebugRequest::Attach(attach) => {
                map.insert("request".into(), serde_json::Value::String("attach".into()));
                if let Some(pid) = attach.process_id {
                    map.insert("pid".into(), serde_json::Value::Number(pid.into()));
                }
            }
        }
        if let Some(stop) = config.stop_on_entry {
            map.insert("stopOnEntry".into(), serde_json::Value::Bool(stop));
        }

        let json = serde_json::to_string(&serde_json::Value::Object(map))
            .map_err(|err| format!("Failed to serialize HuxerUI debug scenario: {err}"))?;
        Ok(zed::DebugScenario {
            label: config.label,
            adapter: config.adapter,
            build: None,
            config: json,
            tcp_connection: None,
        })
    }

    fn dap_locator_create_scenario(
        &mut self,
        locator_name: String,
        build_task: zed::TaskTemplate,
        resolved_label: String,
        debug_adapter_name: String,
    ) -> Option<zed::DebugScenario> {
        if locator_name != "huxerui" || debug_adapter_name != "huxerui" {
            return None;
        }
        let cmd_name = std::path::Path::new(&build_task.command)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("");
        if !cmd_name.eq_ignore_ascii_case("huxerui") {
            return None;
        }
        let target = parse_huxerui_task_target(&build_task.args)?;
        let mut map = serde_json::Map::new();
        map.insert("request".into(), serde_json::Value::String("launch".into()));
        map.insert("target".into(), serde_json::Value::String(target));
        let json = serde_json::to_string(&serde_json::Value::Object(map)).ok()?;
        Some(zed::DebugScenario {
            label: format!("Debug {resolved_label}"),
            adapter: debug_adapter_name,
            build: None,
            config: json,
            tcp_connection: None,
        })
    }
}

zed::register_extension!(HuxerUIExtension);
