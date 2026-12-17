# HuxerUI for Visual Studio Code

Create, build, run, debug, and live-preview [HuxerUI](https://github.com/HuxerUI/HuxerUI) projects in Visual Studio Code. Works with HuxerUI SDK `0.5.0+` (latest `0.8.0`); Live Preview requires SDK `0.6.0+` with offscreen rendering, and iOS signing discovery / `.ipa` packaging requires SDK `0.8.0+` on macOS.

## Create or open a project

Open **HuxerUI** in the Activity Bar or run **HuxerUI: Create Project**. Both open the same form, including in an empty folder. Enter a name, select a parent folder, check the SDK, choose **Target platforms** (CMake apps default to all native platforms except Web), and choose whether to **Include AI agent skills (`.agents/skills`)** (checked by default; uncheck to pass `--agent none`). Expand **Advanced** to override the generated project ID, choose library platform integrations, or switch to `mcpp`.

The extension discovers projects inside workspace folders. It groups a library with its `examples/preview` app and follows the active editor. Choose a project in the sidebar to pin it, or click **Unpin** to follow the editor again. The sidebar, commands, Tasks and F5 share project preferences. Explicit task and launch options take precedence.

1. Run `npm ci`, open this repository in VS Code, and press F5. This opens an Extension Development Host.
2. In that window, open a trusted HuxerUI project folder or run **HuxerUI: Create Project**.
3. Run **HuxerUI: Diagnose Environment**, then **HuxerUI: Build** or **HuxerUI: Run**. A single eligible installed SDK or discovered source CLI is selected automatically. Build issues with source locations appear in Problems.
4. If no SDK is ready, choose **Download Latest HuxerUI SDK** or **Build CLI and Use Source Checkout**. A project with an exact version pin offers to download that version.

**HuxerUI: Select SDK** can override the choice for a project. The extension looks for a nearby `HuxerUI` checkout and common CMake build directories. For a checkout elsewhere, use **Browse for Source Checkout** or set `huxerui.sourceCheckout` on the execution host. A preferred checkout can build its standalone CLI using the host's CMake and C++ compiler. Set `huxerui.sourceCli` for a CLI built at a custom path.

After updating a source checkout, use **HuxerUI: Rebuild Source CLI** from the Command Palette or **Rebuild CLI** beside the sidebar SDK selector. Run uses the last successful CLI build for that checkout.

The extension uses the toolchain on the workspace host. In a remote window, configure SDK and toolchain paths on that host. With several SDKs installed, use **Select SDK** to bind each project. CMake projects can pin an exact installed SDK with the folder setting `huxerui.sdkVersion`.

**Diagnose Environment** shows the selected target's checks and any suggested setup steps. The sidebar reports progress, completion time and errors. **Stop** lets you choose between an active task, debug session and preview. Close detached apps through their own UI.

**Package** defaults to Release. Windows CMake projects need Release for redistributable VC++ libraries. Linux offers AppImage, Deb and RPM. On macOS, iOS offers Development, Ad Hoc, App Store and Enterprise `.ipa` exports (with optional custom `ExportOptions.plist`), `.xcarchive`, and unsigned Simulator `.app` bundles. When **iOS** is selected in the sidebar, the **iOS signing** section exposes **Bundle ID (Local.xcconfig)** (with `com.example.*` collision warnings, one-click **Suggest**, and **Reset**), **Signing team** (Automatic signing), and **Manual signing (profile & certificate)** discovered via `huxerui signing ios --json` for physical device builds, runs, Watch, packaging and **HuxerUI: Open iOS Project in Xcode**. Running on a physical iOS device or packaging an `.ipa` also prompts for a Team or unique Bundle ID beforehand when needed. After packaging, choose **Open Artifacts** to reveal the platform output.

For mcpp apps with platform shells, a compatible HuxerUI CLI dispatches platform build, run, watch and package commands with `--build-system mcpp`. The dependency in `mcpp.toml` selects HuxerUI. Older projects retain direct desktop `mcpp build` and `mcpp run` support. Install mcpp separately. Native preview and debugger launch require CMake.

SDK downloads run the official HuxerUI installer on the workspace host. It verifies the release checksum and sets `HUXERUI_HOME` and `PATH` for new sessions. HuxerUI commands can use the installed SDK immediately. Restart VS Code from the updated environment to pick up the new default in tools such as CMake Tools.

## Preview a View function

Click **Preview** above a C++ function returning `View` or `huxerui::View`. Select `App()` the same way to preview the entry view. For an alias or a deduced return type, place the cursor inside the definition and use **HuxerUI: Preview View Function** from the editor menu. The toolbar and sidebar also use the function under the cursor or let you pick a View. Starting a preview saves the selected file.

The panel uses C++ default arguments and supplies sample numbers, booleans and strings for common parameter types. For example, `View Counter(int count)` starts with `::Counter(1)`. Enter `::Counter(42)` in **Sample call** and press Enter to change the value. Complete the expression for a custom type or a member function that needs an object. **Edit Call** toggles the input. **Reset** restores automatic arguments. Saving the selected file updates automatic arguments and preserves edited calls.

Live Preview requires a HuxerUI CMake app or a library with `examples/preview`, an SDK with offscreen rendering (0.6.0 or newer) and a desktop C++ toolchain on the extension host. The project and its dependencies must compile for that host. The extension builds a wrapper for the selected function under `build/live-preview/` and forwards pointer, wheel, keyboard and text input. The generated call stays in the preview build directory.

Use **Responsive** for the panel size or choose a phone, tablet, desktop or custom logical viewport. **Fit** preserves the aspect ratio. The preview always uses the desktop host. A phone viewport tests layout only.

Saving a source, header or CMake file or changing an indexed resource triggers an incremental build. Saves during a build queue the latest revision. The isolated preview can build alongside a regular task or Watch. The previous app stays interactive until the replacement delivers its first frame. Unchanged outputs keep the current process. Changed outputs, SDK selection and explicit **Refresh** restart the app and reset its in-memory state. Check **Problems** and the **Build Live Preview** task terminal for compilation errors, or **HuxerUI Live Preview** in **Output** for runtime logs. Close the tab to stop the process and automatic builds.

## Edit HuxerUI source

In a CMake or mcpp project, type `[[` or `[[huxerui::` in a C++ file and select `[[huxerui::composable]]` from the suggestions.

In a standard CMake project, press F12 on a resource name such as `app::images::logo`, `app::raw::sample_config_json`, or `app::strings::welcome` to open its source. String references open the key in `resources/strings/default.properties`. Type `app::images::`, `app::raw::` or `app::strings::` to complete identifiers. Hover for content and source information. The resource index supports literal project-local `huxerui_add_resources(... ROOT ... NAMESPACE ...)` declarations, warns on missing or ambiguous references in known namespaces and works before the generated header exists.

Open a trusted HuxerUI CMake project with Microsoft C/C++ enabled. With the default C/C++ settings, IntelliSense automatically uses the project's SDK headers and host compiler before the first build. HuxerUI supplies this configuration in memory. It leaves user settings and project files untouched. Existing C/C++ settings or another active configuration provider can take precedence.

On a new CMake build, HuxerUI requests `CMAKE_EXPORT_COMPILE_COMMANDS` when supported. Once the compilation database is available, IntelliSense uses per-file compiler flags and maps HCG entries to handwritten sources. For clangd, run **HuxerUI: Export Compilation Database** after a build and choose where to save `compile_commands.json`. Repeat after changing targets or compiler flags.

## Debug with VS Code

Open **Run and Debug**, choose **HuxerUI…** in the configuration picker, and select a target. You can also open the picker with **Debug: Select and Start Debugging**. VS Code lists supported targets for each open HuxerUI CMake app or Library Preview. After selecting a target, use **F5** to start and **Shift+F5** to stop. The sidebar **Debug** button and **HuxerUI: Debug** run the same build and launch flow.

The dynamic configurations work without `launch.json`. To share a configuration, select **HuxerUI: Launch** from the **Add Configuration** snippets and set `target` to the desired platform. Desktop configurations can also set `args`. The extension reads the project's SDK and the sidebar's mobile device and ABI preferences each time it starts a session.

### Desktop apps

Use [CodeLLDB](https://marketplace.visualstudio.com/items?itemName=vadimcn.vscode-lldb) on macOS. On Windows and Linux, enable Microsoft C/C++ from the extension pack on the workspace host. Windows builds use the MSVC build tools. Linux debugging requires an executable `gdb` on the workspace host's `PATH`.

Set a source breakpoint and start the host's desktop target. HuxerUI builds in Debug mode with the selected SDK and launches the app executable from the CMake integration plan.

For composable functions, set a line breakpoint inside the handwritten body. The current generator can assign the same line to the first statement and its generated `Scope` wrapper. In that case, Step Over can return to the handwritten caller. A breakpoint on the next executable statement lets you step inside the body.

### Android and iOS apps

Install CodeLLDB on the workspace host. Select Android or iOS Simulator in **Run and Debug**, or choose a target in the HuxerUI sidebar. If a saved device is unavailable, select a device from the picker. Mobile sessions use the selected SDK in Debug mode with LTO disabled.

- Android uses ADB and the project's Android NDK. The selected device must support `run-as`. Debug builds for one compatible ABI and attaches after launching the APK, so set a breakpoint in C++ code that you can trigger after launch.
- iOS debugging on macOS uses a booted Xcode simulator. Set breakpoints before launching so CodeLLDB can attach before the app starts running. If a source SDK build reports duplicate archive members in `dsymutil` and breakpoints stay unverified, select an installed SDK and retry.

On Android, **Restart** in the debugger toolbar relaunches the deployed Debug APK and reconnects. Stop and start a new debug session to build and deploy source changes.

Use the debugger toolbar or **HuxerUI: Stop** to end the session.

## Install a local build

Run `npm ci` and `npm run package:vsix`. In a normal VS Code window, run **Extensions: Install from VSIX...** and select the generated `huxerui-*.vsix` file.

The HuxerUI extension pack installs Microsoft C/C++ and CMake Tools with HuxerUI. You can manage each companion extension independently.

## Regression checks

Run `npm run test:preview` with `HUXERUI_HOME` set to an installed SDK. The VS Code integration suite in `test/workflow.cjs` runs via `--extensionTestsPath` with this project as `--extensionDevelopmentPath`, an empty temporary workspace and a current SDK. Set `HUXERUI_TEST_PACKAGE=1` to exercise packaging as well.
