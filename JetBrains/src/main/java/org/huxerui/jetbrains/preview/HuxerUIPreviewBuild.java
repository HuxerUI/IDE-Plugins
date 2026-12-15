package org.huxerui.jetbrains.preview;

import com.intellij.execution.ExecutionException;
import com.intellij.execution.configurations.GeneralCommandLine;
import com.intellij.execution.process.CapturingProcessHandler;
import com.intellij.execution.process.ProcessOutput;
import com.intellij.openapi.progress.ProgressIndicator;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.util.io.FileUtil;
import org.huxerui.jetbrains.cli.HuxerUICommand;
import org.huxerui.jetbrains.project.HuxerUIProjectService;
import org.huxerui.jetbrains.settings.HuxerUISettings.SdkLayout;
import org.jetbrains.annotations.Nullable;

import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.UUID;

final class HuxerUIPreviewBuild {
    private static final String project_name = "huxerui_preview";
    private static final int command_timeout = 15_000;
    private static final int build_timeout = 600_000;

    record Inputs(Path source, String call, long revision) {}

    private record Compilation(Inputs inputs, @Nullable Path executable, @Nullable ExecutionException error) {}

    private final Project project_;
    private volatile Set<Path> dependencies_ = Set.of();
    private Path staging_;
    private Path sdk_;
    private Compilation compilation_;
    private HuxerUIPreviewProcess renderer_;

    HuxerUIPreviewBuild(Project project) {
        project_ = project;
    }

    boolean DependsOn(Path file) {
        var dependencies = dependencies_;
        for (Path path = file; path != null; path = path.getParent()) {
            if (dependencies.contains(path)) {
                return true;
            }
        }
        return false;
    }

    synchronized @Nullable BufferedImage Render(Inputs inputs, HuxerUIPreviewSize size, boolean dark, long session,
            boolean source_saved, @Nullable HuxerUIPreviewCpp syntax, ProgressIndicator indicator) throws Exception {
        indicator.checkCanceled();
        HuxerUICommand.RequireTrusted(project_);
        if (!Files.isRegularFile(inputs.source())) {
            throw new IllegalStateException("The selected View source is missing. Select the function again.");
        }

        if (!source_saved) {
            return null;
        }
        Path sdk = HuxerUIProjectService.Get(project_).SdkHome();
        Path executable = null;
        if (Objects.equals(sdk, sdk_) && compilation_ != null && compilation_.inputs().equals(inputs)) {
            if (compilation_.error() != null) {
                throw compilation_.error();
            }
            var cached = compilation_.executable();
            if (cached != null && Files.isRegularFile(cached)) {
                executable = cached;
            }
        }
        if (executable == null) {
            StopRenderer();
            Path cli = sdk == null ? null : SdkLayout.FindCli(sdk);
            if (cli == null) {
                throw new IllegalStateException("Select a HuxerUI SDK with a built CLI to preview this project.");
            }
            Path root = HuxerUICommand.ProjectRoot(project_);
            String platform = HuxerUIProjectService.HostPlatformId();
            Path app = Prepare(root, sdk, cli, platform, indicator);
            executable = Compile(app, sdk, cli, platform, inputs, syntax, indicator);
        }
        indicator.checkCanceled();
        indicator.setText("Rendering the View offscreen");
        if (renderer_ == null || !renderer_.IsAlive()) {
            renderer_ = new HuxerUIPreviewProcess(executable, staging_.resolve(project_name));
        }
        try {
            return renderer_.Render(size, dark, session, indicator);
        } catch (IOException | RuntimeException error) {
            StopRenderer();
            throw error;
        }
    }

    private Path Compile(Path app, Path sdk, Path cli, String platform, Inputs inputs,
            @Nullable HuxerUIPreviewCpp syntax, ProgressIndicator indicator) throws Exception {
        compilation_ = null;
        HuxerUIPreviewSources.Write(app, HuxerUIProjectService.Get(project_).Model(),
                inputs.source(), inputs.call(), syntax, indicator);
        indicator.setText("Building the HuxerUI preview");
        try {
            Run(HuxerUICommand.Create(sdk, cli, app, List.of("build", platform, "--config", "debug")),
                    indicator, build_timeout);
        } catch (ExecutionException error) {
            compilation_ = new Compilation(inputs, null, error);
            throw error;
        }
        Path executable = Path.of(Files.readString(app.resolve("preview-Debug.txt")).strip());
        dependencies_ = Files.readAllLines(app.resolve("preview-dependencies-Debug.txt")).stream()
                .filter(line -> !line.isBlank()).map(line -> app.resolve(line).normalize())
                .filter(path -> !path.startsWith(app)).collect(Collectors.toUnmodifiableSet());
        compilation_ = new Compilation(inputs, executable, null);
        return executable;
    }

    private Path Prepare(Path root, Path sdk, Path cli, String platform, ProgressIndicator indicator) throws Exception {
        if (staging_ != null && sdk.equals(sdk_)) {
            return staging_.resolve(project_name);
        }
        Close();
        Path header = sdk.resolve("include/huxerui/app.h");
        String api = Files.isRegularFile(header) ? Files.readString(header) : "";
        if (!api.contains("CreateOffscreenSession") || !api.contains("RenderBitmap")) {
            throw new IllegalStateException("This SDK does not support offscreen previews. "
                    + "Select a newer SDK in Tools | HuxerUI | SDK.");
        }
        indicator.setText("Preparing the HuxerUI preview app");
        Path staging = Files.createTempDirectory("huxerui-preview-");
        String app_id = "org.huxerui.preview.p" + UUID.randomUUID().toString().replace("-", "");
        try {
            Run(HuxerUICommand.Create(sdk, cli, staging, HuxerUICommand.CreateArguments(
                    true, project_name, "cmake", app_id, List.of(platform), "", false)),
                    indicator, command_timeout);
            Path app = staging.resolve(project_name);
            WriteResource(app.resolve("CMakeLists.txt"), "CMakeLists.txt");
            WriteResource(app.resolve("src/app.cpp"), "app.cpp");
            Files.writeString(app.resolve("project-path.cmake"),
                    "set(HUXERUI_PREVIEW_PROJECT_DIR "
                            + HuxerUIPreviewSources.CMakePath(root) + ")\n"
                            + "set(HUXERUI_PREVIEW_APP_ID " + app_id + ")\n");
            staging_ = staging;
            sdk_ = sdk;
            return app;
        } finally {
            if (staging_ == null) {
                FileUtil.delete(staging.toFile());
            }
        }
    }

    private static void WriteResource(Path target, String name) throws IOException {
        Files.writeString(target, ReadResource(name));
    }

    private static String ReadResource(String name) throws IOException {
        try (var input = Objects.requireNonNull(HuxerUIPreviewBuild.class.getResourceAsStream("/preview/" + name), name)) {
            return new String(input.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    private static void Run(GeneralCommandLine command, ProgressIndicator indicator, int timeout)
            throws ExecutionException {
        indicator.checkCanceled();
        ProcessOutput output = new CapturingProcessHandler(command).runProcessWithProgressIndicator(indicator, timeout);
        indicator.checkCanceled();
        if (output.isTimeout() || output.getExitCode() != 0) {
            String detail = output.isTimeout() ? "The command timed out." : output.getStdout().strip();
            if (!output.getStderr().isBlank() && !output.isTimeout()) {
                detail = (detail + "\n" + output.getStderr()).strip();
            }
            throw new ExecutionException(command.getCommandLineString() + "\n" + detail);
        }
    }

    synchronized void StopBefore(long revision) {
        if (compilation_ != null && compilation_.inputs().revision() < revision) {
            StopRenderer();
        }
    }

    private void StopRenderer() {
        if (renderer_ != null) {
            renderer_.close();
            renderer_ = null;
        }
    }

    synchronized void Close() {
        StopRenderer();
        if (staging_ != null) {
            FileUtil.delete(staging_.toFile());
            staging_ = null;
            dependencies_ = Set.of();
            compilation_ = null;
        }
    }
}
