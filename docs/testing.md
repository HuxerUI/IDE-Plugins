# Build and test the plugins

Run commands from the indicated plugin directory. Each [workflow](../.github/workflows/) runs on changes to its plugin or its own workflow file. You can also start either workflow manually. The uploaded artifacts contain the packages for local installation.

## VS Code

From [VSCode/](../VSCode/) with Node.js 24 and npm, run

```sh
npm ci
npm run test:preview
npm run package:vsix
```

The preview suite compiles the extension and checks C++ View discovery. Set `HUXERUI_HOME` to an installed SDK with offscreen rendering and install a desktop C++ toolchain and CMake to run the native rendering test. CI skips that test without an SDK. Install the resulting `huxerui-*.vsix` with **Extensions: Install from VSIX**.

For extension-host tests, use an isolated profile and set `--extensionDevelopmentPath` to the absolute path to `VSCode/`. Select one file with `--extensionTestsPath` per run.

- [Workflow](../VSCode/test/workflow.cjs) uses an empty temporary workspace and a current SDK. Set `HUXERUI_TEST_PACKAGE=1` to exercise app packaging.
- [IntelliSense](../VSCode/test/intellisense.cjs) uses a fresh, trusted CMake app in the system temporary directory, Microsoft C/C++ and auto save off. Start without a `.vscode` directory.

## JetBrains (CLion / Android Studio)

From [JetBrains/](../JetBrains/) with JDK 21, run

```sh
./gradlew test buildPlugin verifyPluginStructure
```

Use `gradlew.bat` on Windows. Gradle downloads CLion 2025.3 by default. See the [JetBrains guide](../JetBrains/README.md#build-from-source) for local IDE and JDK overrides. Install the ZIP from `build/distributions/` using **Install Plugin from Disk**.

## Zed

From [Zed/server/](../Zed/server/) with Node.js 20+ and npm, run

```sh
npm ci
npm test
```

Then from [Zed/](../Zed/) with Rust and the `wasm32-wasip2` target installed, run

```sh
cargo build --target wasm32-wasip2 --release
```

Install locally in Zed via **zed: install dev extension** pointing at [Zed/](../Zed/).

## Compare the same project in both IDEs

Use the same SDK, desktop toolchain and project in each IDE. Test in one IDE at a time so the two sessions do not compete for build outputs.

- Create a CMake app with the desktop target. Reopen it in the other IDE. Check SDK detection, header resolution, desktop build, Run and a breakpoint in `App()`.
- In `src/app.cpp`, add `#include <string>` and the following function at file scope. Keep the generated `App()` and application declaration.

```cpp
[[huxerui::composable]]
huxerui::View Counter(int value) {
    return huxerui::Text(std::to_string(value));
}
```

- Preview `Counter`, edit the sample call to `::Counter(42)` and check that the frame shows 42. Resize the panel in **Fit** with a fixed phone viewport. Check that the text keeps its proportions.
- Change the expression to `std::to_string(value + 1)` and save. Expect 43 without reselecting the function. Introduce a compilation error, check the previous frame and diagnostics, then undo and save.
- Preview `App()` using the same action. End the preview and check that another save does not restart it.
- Complete a string resource such as `app::strings::app_name`, inspect its value and jump to its key. Repeat in a library example with both library and app resources.

For target-specific changes, record the host, SDK, device, toolchain and which [shared checks](features.md) you ran. Test deployment on the selected target separately from preview.
