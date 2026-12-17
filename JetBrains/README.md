# HuxerUI for CLion and Android Studio

Create, build, and run [HuxerUI](https://github.com/HuxerUI/HuxerUI) projects from CLion or Android Studio. The plugin integrates SDK selection, project creation, platform and device selection, View previews, and C++ editor support.

## Install

Use **Settings → Plugins → Marketplace** in CLion or Android Studio to find HuxerUI. To install a local build, choose **Install Plugin from Disk** from the gear menu and select the plugin ZIP.

- CLion 2024.3+ or Android Studio Meerkat (2024.3.1+)
- [HuxerUI SDK](https://github.com/HuxerUI/HuxerUI/releases) `0.5.0+` (latest `0.8.0`, or a source checkout with a built CLI) for project creation and CMake workflows; View Preview requires `0.6.0+` with offscreen rendering; iOS signing discovery and `.ipa` formats require `0.8.0+` on macOS
- Native tools for your target platform, plus `mcpp` on `PATH` for mcpp builds and runs

## Create or open a project

1. In **CLion**: open **New Project**, choose **HuxerUI App** or **HuxerUI Library**, and select **CMake** or **mcpp**.
   In **Android Studio**: click **New HuxerUI Project...** on the Welcome Screen, or choose **File → New → New HuxerUI Project...** (or **Tools → HuxerUI → New HuxerUI Project...**).
2. For a CMake app, select its target platforms (all native platforms except Web are checked by default). For a CMake library, select only the platforms that need native code; a library starts with no native platforms selected. **Include AI agent skills (`.agents/skills`)** is enabled by default; uncheck it to pass `--agent none`.
3. Choose a HuxerUI SDK. The wizard selects it automatically when only one is available. **Add SDK** can download the latest release (verified with SHA-256), browse for a local SDK, or select a source checkout and build its CLI.
4. Click **Create**. The plugin generates the project with the selected SDK and saves that SDK for the project. In Android Studio, new CMake Android projects also pre-generate `.huxerui/generated/libraries.json` and link `platform/android` as a Gradle project so Gradle Sync and NDK C++ indexing start automatically on first open.

To open an existing project, use **File → Open** and select its root directory. In Android Studio, opening the root directory automatically prepares the library graph and links `platform/android` (or `examples/preview/platform/android` for a library) as a Gradle project so you get Gradle sync, NDK C++ indexing, `clangd` completion, Logcat, and AVD support alongside the full project tree, View Preview, resource navigation, and CLI targets. Opening `platform/android` directly is also supported.

## Run, build, and package

On Windows, **HuxerUI Windows Debug** uses an x64 MSVC toolchain even when MinGW is the CLion default. If the profile is disabled because MSVC is missing, use **Configure Toolchains** in the notification to add a Visual Studio toolchain targeting x64.

- In the Run toolbar, use **Run Target** to choose the local desktop, Web, or an Android or iOS device. The button displays the selected target. The menu refreshes device status in the background and checks the Web toolchain. Use **Refresh Devices** to force a scan or **Toolchain** to diagnose missing tools. The selector reuses one managed configuration per mobile platform and leaves fixed-device configurations intact.
- Use CLion's **Run** and **Debug** for desktop CMake apps. Web and mobile targets (and desktop targets in Android Studio) run through the HuxerUI CLI. Use **HuxerUI Run with Watch** in the toolbar or Run menu to rebuild and relaunch a CMake app after edits. Watch uses the selected device and build settings. Desktop CMake profiles map to CLI Debug or Release and pass through explicit HuxerUI optimization and LTO options.
- To debug Android C++ code in CLion, select the device in **Run Target** and click **Debug**; CLion builds and launches a Debug APK for the device's ABI and attaches its bundled LLDB (Android NDK and ADB required). In Android Studio, use the synced Android Gradle `app` configuration when available for native Java/C++ debugging, or run via HuxerUI's **Run Target**.
- To debug iOS C++ code on macOS in CLion, select a booted Xcode simulator in **Run Target**, set your breakpoints, and click **Debug**. The plugin builds and installs a Debug app and attaches CLion's bundled LLDB before the app starts running.
- Use **Build → HuxerUI Build and Package** for Debug and Release builds, packaging, and artifact access. **Build with Options** and **Package with Options** let you set ABIs, optimization, LTO, Linux/iOS package formats (`appimage`/`deb`/`rpm`, or `development`/`ad-hoc`/`app-store`/`enterprise`/`xcarchive`/`simulator`), and iOS signing (`--team` for automatic signing, or `--provisioning-profile` with optional `--sign-identity` for manual signing, plus `--export-options` for `.ipa` exports). On macOS, **iOS** also offers **Package Release (IPA)**, **Package Simulator (.app)**, **iOS Code Signing...** (also accessible from **Tools → HuxerUI** and **Run Target**, including inline local Bundle ID overrides in gitignored `platform/ios/Config/Local.xcconfig` and pre-flight prompts before physical-device runs or `.ipa` packaging), and **Open in Xcode**. Run configurations inherit the project's iOS signing settings and can override them per configuration. Compiler diagnostics in the **Build** window link to their source locations.
- Use **Tools → HuxerUI → Toolchain** to diagnose the environment or preview and apply a supported toolchain setup plan. IDE project trust controls access to project tools.

## Edit C++ code

- Invoke code completion after `[[`, `[[com` or `[[huxerui::` to insert `[[huxerui::composable]]`.
- In a recognized CMake project, complete resource names such as `app::strings::app_name`, `images::logo`, and `raw::sample_config_json`.
- Completion shows string values and image thumbnails. Hover over a resource or invoke **Quick Documentation** to inspect it. In a library example, qualify references with the application or library namespace to select the corresponding catalog.
- Invoke **Go to Declaration** or Ctrl/Cmd-click a resource name to open its source file. String references open the corresponding key in the source catalog.

## Preview a View

In a HuxerUI CMake project, click the preview icon in the gutter beside a function definition that returns `huxerui::View` or `View`. The **HuxerUI Preview** tool window opens and renders as soon as it has a complete sample call.

The preview uses declared C++ defaults and fills common parameters such as numbers, booleans, and strings. Edit **Sample call** and press Enter to try another value or complete a call that needs custom data or a member object. A function callable without arguments starts with the editor collapsed. Use **Edit Sample Call** in the toolbar to open it. For an aliased or deduced return type, right-click inside the function and select **Preview as HuxerUI View**.

```cpp
#include <huxerui/huxerui.h>
#include <string>

[[huxerui::composable]]
huxerui::View Counter(int value) {
    return huxerui::Text(std::to_string(value));
}

```

The initial sample call is `::Counter(1)`. To preview another value, change it to `::Counter(42)` and press Enter. The panel refreshes when visible and you save the selected file or save under `src/`, `include/`, `resources/`, `preview/`, or the library's `examples/preview/` directory. It updates automatically generated calls when the function signature changes and keeps calls you have edited. Use **Clear Preview** to stop the build or renderer and end refresh on save until you select a View again. If a build fails, the panel keeps the previous frame and makes the diagnostics available under **Show output**.

Preview requires a HuxerUI SDK with `CreateOffscreenSession` and `RenderBitmap`. A separate process renders the View offscreen on the current computer. **Refresh Preview** and viewport changes reuse the mounted View and its state. Saving source changes or changing the sample call rebuilds the preview and starts a new session. The panel remembers edited sample calls per View while it is open.

- Use **Reset View State** to remount the View in the running process. **Rebuild Preview** saves edits and runs the build again. Click a compiler diagnostic in **Show output** to open the source.
- Choose **Fit** or a zoom percentage to inspect the frame. **Rotate** swaps the logical dimensions. **Light** and **Dark** change the preview theme and reset the View.
- The preview also watches extra sources, include paths and resource directories declared through the preview CMake variables after a successful build. Generated build directories are excluded from the default save triggers.

Choose a phone, large phone, tablet, or desktop viewport, or apply a custom width and height between 1 and 4096 logical pixels. The preview parser is bundled for macOS and Linux on x64 and arm64, and Windows on x64. Use **Run Target** to run on simulators and physical devices.

The plugin builds a temporary preview app with the selected file and the project's C++ sources under `src/`. It reads literal `RESOURCES` and `RESOURCE_NAMESPACE` arguments from the project's `huxerui_add_app()` or `huxerui_add_library()` call. A View in a library's `examples/preview` can use resources from both the example app and the library. For computed CMake arguments, set `HUXERUI_PREVIEW_RESOURCE_DIR` and `HUXERUI_PREVIEW_RESOURCE_NAMESPACE` in `preview/preview.cmake`. Use the same file to supply extra sources, include paths, or libraries.

```cmake
list(APPEND HUXERUI_PREVIEW_SOURCES "${HUXERUI_PREVIEW_PROJECT_DIR}/components/format.cpp")
```

## Manage SDKs

Set **Default SDK** under **Settings → Build, Execution, Deployment → HuxerUI**. Changing the default updates CMake profiles, device discovery and previews in open projects that use the IDE default. The plugin can also discover SDKs from `HUXERUI_HOME`, installed releases, or a nearby source checkout with a built CLI.

Use **Tools → HuxerUI → SDK → Select Project SDK** to change the current project's SDK or choose **Use IDE Default**. **Install SDK Version** downloads a specific release. Downloads are verified with the release's SHA-256 checksum. The SDK menu also offers commands to build or rebuild a source checkout's CLI.

## Build from source

Run Gradle with JDK 21.

```sh
./gradlew test buildPlugin verifyPluginStructure
```

Gradle downloads CLion 2025.3 by default. To use local installations, pass `-PclionPath=/path/to/clion` (and `-PandroidStudioPath=/path/to/android-studio` for dual-IDE `verifyPlugin`). To compile against a local CLion that requires JDK 25, also pass `-PjavaToolchainVersion=25`. The plugin targets Java 21 bytecode (`sinceBuild = 243`). The ZIP is written to `build/distributions/`.

## License

[MIT](LICENSE)
