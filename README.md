# HuxerUI IDE Plugins

Create, run, debug and preview [HuxerUI](https://github.com/HuxerUI/HuxerUI) apps in Visual Studio Code, CLion, Android Studio, or Zed. All plugins work with the [HuxerUI SDK](https://github.com/HuxerUI/HuxerUI/releases) or a source checkout.

| IDE | Install | User guide and source |
| --- | --- | --- |
| VS Code 1.96+ | [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=huxerui.huxerui) | [VS Code](VSCode/README.md) |
| CLion 2024.3+ & Android Studio 2024.3.1+ (Meerkat) | Search for **HuxerUI** in **Settings → Plugins → Marketplace** | [JetBrains (CLion / Android Studio)](JetBrains/README.md) |
| Zed 0.205+ | **zed: install dev extension** (or Zed Extensions once published) | [Zed](Zed/README.md) |

Use SDK `0.5.0+` (latest `0.8.0`) for project creation and CMake workflows. For View previews in all IDEs, use an SDK with offscreen rendering (`0.6.0+`) and a desktop C++ toolchain. iOS code-signing discovery and `.ipa` packaging formats require SDK `0.8.0+` on macOS.

## Feature comparison

| Capability | VS Code | CLion / Android Studio | Zed |
| --- | --- | --- | --- |
| Create apps and libraries | CMake and mcpp (with optional AI skills) | CMake and mcpp (New Project in CLion; Welcome Screen / File → New in Android Studio; optional AI skills) | CMake and mcpp (MCP, `/huxerui-create`, browser wizard; optional AI skills) |
| Discover, install and switch SDKs | Per project | IDE default and per project | Auto-discovery and `settings.json` |
| Build and rebuild the CLI from source | Yes | Yes | Uses built source CLI |
| Check the toolchain and apply setup steps | Diagnose Environment | Toolchain | Generated `doctor` task |
| Select a target or device | HuxerUI sidebar | Run toolbar | `.zed/tasks.json` and `.zed/debug.json` |
| Build and run CMake apps | Desktop, Web, Android and iOS | Desktop, Web, Android and iOS | Desktop, Web, Android and iOS (tasks) |
| Watch, package and locate CMake build outputs | Yes (Linux & iOS formats, `ExportOptions.plist`) | Yes (Linux & iOS formats, `ExportOptions.plist`) | Generated tasks (iOS IPA / `xcarchive` / `ExportOptions.plist` & Simulator) |
| iOS code signing, local Bundle ID & Open in Xcode | HuxerUI sidebar (`Local.xcconfig`, pre-flight prompts), tasks & command | `iOS Code Signing...` (`Local.xcconfig`, pre-flight prompts), Run/Build dialogs & `Open in Xcode` | MCP `huxerui_signing` / `huxerui_set_ios_bundle_id`, LSP Code Actions, tasks & `settings.json` |
| mcpp workflows | Desktop build and run, plus platform commands with a compatible CLI and project | Direct build and run | Generated tasks |
| Debug desktop CMake apps | Microsoft C/C++ or CodeLLDB | CLion debugger (CLI run in Android Studio) | `huxerui` DAP (`lldb-dap` / `codelldb` / `gdb`) |
| Debug Android and iOS Simulator apps | CodeLLDB | Bundled LLDB in CLion; native Gradle/NDK debugger in Android Studio | `huxerui` DAP (`lldb-dap` / `codelldb`) |
| C++ project configuration | Automatic Microsoft C/C++ IntelliSense and compilation database export | CLion CMake profiles; `platform/android` Gradle/NDK in Android Studio | Built-in `clangd` + remapped `compile_commands.json` export |
| Complete `[[huxerui::composable]]` | Yes | Yes | Yes (LSP + snippets) |
| Complete, inspect and navigate to CMake resources | Yes | Yes | Yes (LSP completion, hover, definition, diagnostics) |
| Preview a CMake View, including `App()` | Editor CodeLens or command | Editor gutter or context menu | Editor Code Action (local browser preview) |
| Edit sample calls and refresh on save | Yes | Yes | Yes |
| Inspect layouts | Responsive size, presets, custom size and zoom | Presets, custom size, zoom, rotation and theme | Responsive size, presets, custom size and zoom |
| Interact with the preview | Pointer, wheel, keyboard and text input | Rendered frame with state and refresh controls | Pointer, wheel, keyboard and text input |

iOS debugging requires a booted simulator on macOS. View previews run on the desktop host even when the selected run target is a phone.

## Development

Open the plugin directory as the project root. The VS Code launch configuration lives in [VSCode/](VSCode/), the JetBrains Gradle project lives in [JetBrains/](JetBrains/), and the Zed extension lives in [Zed/](Zed/). Each plugin has its own dependencies, tests, packaging and release cycle.

- Use the [shared feature checklist](docs/features.md) to plan behavior across IDEs. Update the comparison above when support changes.
- Follow the [build and testing guide](docs/testing.md) to build any package and check the same sample across IDEs.

Keep the marketplace identifiers `huxerui.huxerui`, `org.huxerui`, and `huxerui` independent. Use `vscode/v<version>`, `jetbrains/v<version>`, and `zed/v<version>` for release tags. CI builds installable artifacts without publishing them.

## License

[MIT](LICENSE)
