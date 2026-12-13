# HuxerUI IDE Plugins

Create, run, debug and preview [HuxerUI](https://github.com/HuxerUI/HuxerUI) apps in Visual Studio Code or CLion. Both plugins work with the [HuxerUI SDK](https://github.com/HuxerUI/HuxerUI/releases) or a source checkout.

| IDE | Install | User guide and source |
| --- | --- | --- |
| VS Code 1.96+ | [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=huxerui.huxerui) | [VS Code](vscode/README.md) |
| CLion 2025.3+ | Search for **HuxerUI** in **Settings → Plugins → Marketplace** | [CLion](clion/README.md) |

Use SDK 0.5.0 or later for project creation and CMake workflows. For View previews in both IDEs, use an SDK with offscreen rendering (0.6.0+) and a desktop C++ toolchain.

## Feature comparison

| Capability | VS Code | CLion |
| --- | --- | --- |
| Create apps and libraries | CMake and mcpp | CMake and mcpp |
| Discover, install and switch SDKs | Per project | IDE default and per project |
| Build and rebuild the CLI from source | Yes | Yes |
| Check the toolchain and apply setup steps | Diagnose Environment | Toolchain |
| Select a target or device | HuxerUI sidebar | Run toolbar |
| Build and run CMake apps | Desktop, Web, Android and iOS | Desktop, Web, Android and iOS |
| Watch, package and locate CMake build outputs | Yes | Yes |
| mcpp workflows | Desktop build and run, plus platform commands with a compatible CLI and project | Direct build and run |
| Debug desktop CMake apps | Microsoft C/C++ or CodeLLDB | CLion debugger |
| Debug Android and iOS Simulator apps | CodeLLDB | Bundled LLDB |
| C++ project configuration | Automatic Microsoft C/C++ IntelliSense and compilation database export | CLion CMake profiles |
| Complete `[[huxerui::composable]]` | Yes | Yes |
| Complete, inspect and navigate to CMake resources | Yes | Yes |
| Preview a CMake View, including `App()` | Editor CodeLens or command | Editor gutter or context menu |
| Edit sample calls and refresh on save | Yes | Yes |
| Inspect layouts | Responsive size, presets, custom size and zoom | Presets, custom size, zoom, rotation and theme |
| Interact with the preview | Pointer, wheel, keyboard and text input | Rendered frame with state and refresh controls |

iOS debugging requires a booted simulator on macOS. View previews run on the desktop host even when the selected run target is a phone.

## Development

Open the plugin directory as the project root. The VS Code launch configuration lives in [vscode/](vscode/) and the CLion Gradle project lives in [clion/](clion/). Each plugin has its own dependencies, tests, packaging and release cycle.

- Use the [shared feature checklist](docs/features.md) to plan behavior across IDEs. Update the comparison above when support changes.
- Follow the [build and testing guide](docs/testing.md) to build either package and check the same sample in both IDEs.

Keep the marketplace identifiers `huxerui.huxerui` and `org.huxerui` independent. Use `vscode/v<version>` and `clion/v<version>` for release tags. CI builds installable artifacts without publishing them.

## License

[MIT](LICENSE)
