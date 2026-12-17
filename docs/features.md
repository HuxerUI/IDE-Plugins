# Shared feature checklist

Use this checklist for changes to the HuxerUI workflow. The [comparison table](../README.md#feature-comparison) records current support. In a feature issue, identify the affected IDEs, minimum SDK and build system, then link the relevant checks below. Record intentional differences in the table and describe controls in the plugin's own guide.

## Project and SDK

- Create an app or library with the selected build system, ID and platforms. Reopen it and recognize the generated layout, including a library's preview app.
- Resolve the SDK for the selected project. Switching one project must leave an explicitly configured second project alone.
- Support installed SDKs and source checkouts. Show how to install a missing SDK or build its CLI. Keep the previous working choice available after a failed build.
- Respect project trust before starting tools. Show which host, target and missing prerequisites a toolchain check refers to.

## Build, run and debug

- Carry the selected project, platform, device, iOS code-signing selection, package format and build options into the action. Handle disconnected devices and incompatible build systems before launch.
- Link compiler errors to source locations, expose package outputs, and stop Watch without leaving a second app running.
- Make debugger prerequisites clear for the host and device. Check desktop, Android and iOS Simulator independently.

## Editing

- Resolve SDK headers when opening a CMake project. Preserve explicit user configuration when refreshing the project model.
- Complete `[[huxerui::composable]]` in C++ code. Resolve string, image and raw resources within the correct namespace.
- Keep completion, documentation and navigation in agreement after a resource edit. Navigate to a string's key and to the file for other resources.

## View preview

- Let users select a View definition, including `App()`. Respect default arguments, generate simple sample values and accept edited C++ calls.
- Run the offscreen renderer on the desktop host independently of the selected deployment device. Keep preview output separate from the regular app build.
- Refresh on save, keep an edited call and preserve the last good frame if compilation fails. Show diagnostics and recover on the next valid save.
- Preserve aspect ratio when fitting a fixed viewport. Stop rendering and watching when the user ends the preview.

See [testing](testing.md) for a repeatable comparison across IDEs.
