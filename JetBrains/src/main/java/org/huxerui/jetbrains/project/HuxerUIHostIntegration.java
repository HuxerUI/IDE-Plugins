package org.huxerui.jetbrains.project;

import com.intellij.execution.RunManager;
import com.intellij.execution.RunnerAndConfigurationSettings;
import com.intellij.execution.configurations.RunConfiguration;
import com.intellij.openapi.extensions.ExtensionPointName;
import com.intellij.openapi.project.Project;
import org.huxerui.jetbrains.cli.HuxerUIBuildOptions;
import org.huxerui.jetbrains.run.HuxerUIDevice;
import org.jetbrains.annotations.Nullable;

import java.nio.file.Path;
import java.util.List;

/**
 * IDE-specific integration hooks supplied by optional plugin descriptors
 * (CLion CMake / toolchains vs. Android Studio Gradle / project actions).
 */
public interface HuxerUIHostIntegration {
    ExtensionPointName<HuxerUIHostIntegration> EP_NAME =
            ExtensionPointName.create("org.huxerui.hostIntegration");

    static List<HuxerUIHostIntegration> All() {
        try {
            return EP_NAME.getExtensionList();
        } catch (IllegalStateException | IllegalArgumentException ignored) {
            // Headless unit tests without a registered extension area.
            return List.of();
        }
    }

    default boolean NeedsCMakeConfiguration(Project project, Path sdk) {
        return false;
    }

    default void ConfigureCMakeProject(Project project, boolean new_project) {}

    default void PromptForWindowsToolchain(Project project) {}

    default @Nullable RunnerAndConfigurationSettings EnsureHostRunConfiguration(
            RunManager manager, Project project, HuxerUIDevice device) {
        return null;
    }

    default boolean IsHostRunConfiguration(Project project, RunConfiguration configuration) {
        return false;
    }

    default @Nullable HuxerUIBuildOptions HostWatchOptions(Project project) {
        return null;
    }

    default void OnProjectActivated(Project project) {}
}
