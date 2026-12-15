package org.huxerui.jetbrains.project;

import org.huxerui.jetbrains.cli.HuxerUICommand;
import org.huxerui.jetbrains.settings.HuxerUISettings.SdkLayout;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

final class HuxerUIProjectCreationTest {
    @Test
    @EnabledIfEnvironmentVariable(named = "HUXERUI_HOME", matches = ".+")
    void createsRecognizableApplicationsAndLibrariesWithTheInstalledSdk(@TempDir Path workspace) throws Exception {
        Path home = Path.of(System.getenv("HUXERUI_HOME")).toAbsolutePath();
        Path cli = SdkLayout.FindCli(home);
        assumeTrue(cli != null && Files.isExecutable(cli), "No built SDK CLI");
        for (String system : List.of("cmake", "mcpp")) {
            for (boolean app : List.of(true, false)) {
                boolean cmake = system.equals("cmake");
                String name = (app ? "SampleApp" : "SampleLib") + system;
                var command = new ArrayList<>(List.of(cli.toString()));
                command.addAll(HuxerUICommand.CreateArguments(app, name, system,
                        cmake && app ? "org.example.sample" : "",
                        cmake && app ? List.of(HuxerUIProjectService.HostPlatformId()) : List.of(),
                        cmake ? "" : "navigation"));
                var log = workspace.resolve(name + ".log");
                var process = new ProcessBuilder(command).directory(workspace.toFile())
                        .redirectErrorStream(true).redirectOutput(log.toFile()).start();
                try {
                    assertTrue(process.waitFor(60, TimeUnit.SECONDS), "SDK project generation timed out");
                    assertEquals(0, process.exitValue(), Files.readString(log));
                } finally {
                    if (process.isAlive()) {
                        process.destroyForcibly();
                    }
                }
                var model = HuxerUIProjectModel.Read(workspace.resolve(name));
                if (cmake) {
                    assertEquals(!app, model.primary().library());
                    assertTrue(model.platforms().contains(HuxerUIProjectService.HostPlatformId()));
                } else {
                    assertTrue(model.mcpp());
                    assertEquals(app, model.runnable_mcpp());
                }
            }
        }
    }
}
