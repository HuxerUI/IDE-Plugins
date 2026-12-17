# HuxerUI for Zed

Edit, build, debug, and live-preview [HuxerUI](https://github.com/HuxerUI/HuxerUI) C++ projects in [Zed](https://zed.dev/).

This extension compiles to a self-contained WebAssembly module (`wasm32-wasip2`) with an embedded Node.js server bundle (`server/dist/server.cjs`) launched via Zed's managed Node runtime (`zed::node_binary_path`). No secondary download or global Node.js installation is required.

## Requirements

- Zed with extension API `0.7.0` support (Zed `0.205+`)
- [HuxerUI SDK](https://github.com/HuxerUI/HuxerUI/releases) `0.5.0+` (latest `0.8.0`, or a source checkout with a built CLI); iOS signing discovery and `.ipa` formats require `0.8.0+` on macOS
- HuxerUI SDK `0.6.0+` with offscreen rendering and a desktop C++ toolchain for Live Preview
- For debugging: `lldb-dap` (ships with Xcode or LLVM), `codelldb`, or `gdb` (`--interpreter=dap`) on `PATH` (or configured via `"adapter"` in `.zed/debug.json`)

## Install locally (Dev Extension)

1. Build the bundled server (already committed in `server/dist/server.cjs` when unchanged):
   ```sh
   cd Zed/server && npm ci && npm test
   ```
2. In Zed, run **zed: install dev extension** from the Command Palette and choose the `Zed/` directory.

## Features

### 1. Create HuxerUI Projects (MCP, Slash Command & Browser Wizard)

Because Zed extensions cannot register arbitrary Command Palette actions or native modal wizards, the extension provides three native entry points to create CMake or mcpp apps and libraries:

- **Agent Panel MCP Server (`[context_servers.huxerui]`)**: Works even in an empty folder. Exposes `huxerui_create_project`, `huxerui_doctor`, `huxerui_devices`, `huxerui_signing`, `huxerui_set_ios_bundle_id`, and `huxerui_generate_zed_configs` (including optional iOS signing and package format options) to Zed's Agent Panel.
- **Slash Command (`/huxerui-create`)**:
  - Run `/huxerui-create` (or `/huxerui-create wizard`) to launch a local browser creation form (`127.0.0.1` with a per-session token) with project type, build system, platforms (defaulting to all native platforms except Web for apps), AI agent skills (`.agents/skills`, enabled by default), project ID, and SDK selection.
  - Or create directly with arguments, e.g. `/huxerui-create app MyApp --build-system cmake --platforms macos,android` (pass `--no-agent` to skip `.agents/skills`) or `/huxerui-create library MyLib`.
- **Editor Code Action**: Inside any HuxerUI C++ file, invoke **HuxerUI: Create New Project (Browser Wizard)**.

Every created project automatically gets `.zed/tasks.json` and `.zed/debug.json` generated for its targets.

### 2. C++ Editing & Resource Navigation (LSP alongside `clangd`)

The extension registers `[language_servers.huxerui]` for `"C++"` so it runs alongside Zed's built-in `clangd`:

- **Composable attribute completion & snippets**: Type `[[`, `[[com`, or `[[huxerui::` to insert `[[huxerui::composable]]`, or use the `composable`, `hview`, and `happ` snippets.
- **CMake & mcpp resource index**: Scans `RESOURCE_NAMESPACE` and `huxerui_add_resources(ROOT ... NAMESPACE ...)` declarations (including library + `examples/preview` namespaces).
- **Completion, Hover, Go to Definition & Diagnostics**:
  - Complete `app::strings::`, `app::images::`, and `app::raw::` identifiers.
  - Hover to view string values and relative source paths.
  - Jump directly to the key in `resources/strings/default.properties` or to image/raw asset files.
  - Receive warnings on unknown or ambiguous resource identifiers in known namespaces.

### 3. Tasks & `clangd` Compilation Database

Trigger Code Actions inside any HuxerUI project C++ file (`cmd+.` / `ctrl+.`):

- **HuxerUI: Generate `.zed/tasks.json` & `.zed/debug.json`**: Generates or updates workspace tasks (`build`, `run`, `run --watch`, `package`, `doctor`, plus `Package iOS (<format> IPA)` / `Package iOS (xcarchive)`, `Package iOS (Simulator)`, `Inspect iOS Signing`, and `Open iOS in Xcode` for iOS) and debug scenarios for every supported platform in the project, preserving unrelated user entries.
- **HuxerUI: Inspect iOS Signing** & **HuxerUI: Open iOS Project in Xcode** (macOS iOS projects): Discovers local Apple Developer teams, certificates, and provisioning profiles or opens the Xcode project with configured signing options.
- **HuxerUI: Export `compile_commands.json` for `clangd`**: Reads the latest CMake build's `compile_commands.json`, remaps HCG generated paths back to handwritten sources, and writes `compile_commands.json` to the project root for `clangd`.

### 4. Desktop, Android & iOS Simulator Debugging (DAP)

Register scenarios in `.zed/debug.json` (or generate them via the Code Action above):

```json
[
  {
    "label": "HuxerUI: Debug Desktop",
    "adapter": "huxerui",
    "request": "launch",
    "target": "macos"
  },
  {
    "label": "HuxerUI: Debug Android",
    "adapter": "huxerui",
    "request": "launch",
    "target": "android"
  },
  {
    "label": "HuxerUI: Debug iOS Simulator",
    "adapter": "huxerui",
    "request": "launch",
    "target": "ios"
  }
]
```

- **Desktop (macOS / Linux / Windows)**: Builds in Debug mode via the HuxerUI CLI, reads `huxerui-integration/*/Debug/app.json`, injects HCG `sourceMap` entries, and launches the native DAP backend (`lldb-dap` / `codelldb` / `gdb`).
- **iOS Simulator (macOS)**: Builds Debug (`--lto off`), installs onto the booted simulator, launches with `xcrun simctl launch --wait-for-debugger`, and attaches via LLDB.
- **Android**: Builds and launches the Debug APK (`--lto off`) for a compatible device ABI, pushes NDK `lldb-server` via `run-as`, opens a local ADB relay, attaches via `remote-android`, and filters ART JIT implicit null-check stops.
- **Debug Locator**: Existing `huxerui run <target>` or `huxerui build <target>` tasks in `.zed/tasks.json` can be converted directly into HuxerUI debug scenarios.

### 5. Browser-Based View Live Preview

Zed extensions do not currently expose embedded Webview panels, so Live Preview runs an isolated offscreen renderer (`build/zed-live-preview/`) served over a loopback HTTP/WebSocket page (`127.0.0.1` with a per-session random token) in your browser:

- Place the cursor inside any C++ View function (including `App()`) and invoke the Code Action **HuxerUI: Preview `<Name>` in Browser**.
- Supports **Responsive**, **Phone**, **Large Phone**, **Tablet**, **Desktop**, and **Custom** viewports, **Fit** / zoom levels, **Edit Call** / **Reset**, **Refresh**, and full interactive pointer, wheel, keyboard, and IME text input forwarding.
- Automatically rebuilds incrementally whenever you save project files in Zed, keeping the last good frame if compilation fails.
- Invoke **HuxerUI: Stop Live Preview** (or click **Stop** in the preview page) to terminate the renderer and server.

## Configuration

Configure SDK and iOS signing overrides in Zed's `settings.json` under `lsp.huxerui.settings` (the same `ios*` keys are also supported under `context_servers.huxerui.settings`; note that `iosSignIdentity` applies only in manual signing mode alongside `iosProvisioningProfile`):

```json
{
  "lsp": {
    "huxerui": {
      "settings": {
        "sdk": "/path/to/HuxerUI",
        "sdkVersion": "",
        "sdkPaths": [],
        "sourceCheckout": "",
        "sourceCli": "",
        "iosTeam": "",
        "iosSignIdentity": "",
        "iosProvisioningProfile": "",
        "iosPackageFormat": "development",
        "iosExportOptions": ""
      }
    }
  }
}
```

When left unset, the extension automatically discovers SDKs from `HUXERUI_HOME`, `PATH`, standard installer locations (`~/Library/Developer/HuxerUI`, `~/.local/share/HuxerUI`, `%LOCALAPPDATA%\HuxerUI` and `-versions/`), or nearby HuxerUI source checkouts.

## Build & Test

Requires Node.js 20+ and Rust with the `wasm32-wasip2` target:

```sh
cd Zed/server
npm ci
npm test

cd ..
rustup target add wasm32-wasip2
cargo build --target wasm32-wasip2 --release
```

## License

[MIT](LICENSE)
