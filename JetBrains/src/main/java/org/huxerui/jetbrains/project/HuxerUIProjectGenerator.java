package org.huxerui.jetbrains.project;

import com.intellij.execution.process.CapturingProcessHandler;
import com.intellij.openapi.progress.ProgressIndicator;
import org.huxerui.jetbrains.cli.HuxerUICommand;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.List;

final class HuxerUIProjectGenerator {
    private HuxerUIProjectGenerator() {}

    static void CreateWithCli(Path destination, Path home, Path cli, boolean application,
            String build_system, String project_id, List<String> platforms, String template,
            boolean include_agent_skills, ProgressIndicator indicator) throws Exception {
        String name = destination.getFileName().toString();
        List<String> arguments = HuxerUICommand.CreateArguments(application, name, build_system,
                project_id, platforms, build_system.equals("mcpp") ? template : "", include_agent_skills);
        Path staging = Files.createTempDirectory(RequireParent(destination), "." + name + ".huxerui-create-");
        try {
            indicator.setText("Generating HuxerUI project");
            var handler = new CapturingProcessHandler(HuxerUICommand.Create(home, cli, staging, arguments));
            var output = handler.runProcessWithProgressIndicator(indicator, 120_000);
            indicator.checkCanceled();
            HuxerUICommand.RequireSuccess(output);
            Path generated = staging.resolve(name);
            if (!application && build_system.equals("cmake") && platforms.contains("web")) {
                Path sources = generated.resolve("platform/web/src");
                Files.createDirectories(sources);
                Files.writeString(sources.resolve(".gitkeep"), "", StandardOpenOption.CREATE);
            }
            ProjectTreeInstaller.Install(generated, destination);
        } finally {
            ProjectTreeInstaller.DeleteTree(staging);
        }
    }

    static boolean IsValidProjectName(String project_name, boolean application) {
        return project_name.matches(application
                ? "[A-Za-z][A-Za-z0-9_-]*"
                : "[A-Za-z][A-Za-z0-9]*(?:[-_][A-Za-z0-9]+)*");
    }

    static boolean IsValidApplicationId(String project_id) {
        return project_id.matches("[a-z][a-z0-9]*(?:\\.[a-z][a-z0-9]*)+");
    }

    private static Path RequireParent(Path destination) throws IOException {
        Path parent = destination.toAbsolutePath().normalize().getParent();
        if (parent == null || !Files.isDirectory(parent)) {
            throw new IOException("HuxerUI project parent directory does not exist: " + destination);
        }
        return parent;
    }
}
