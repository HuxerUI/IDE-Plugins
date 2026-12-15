package org.huxerui.jetbrains.project;

import com.intellij.execution.RunManager;
import com.intellij.execution.RunnerAndConfigurationSettings;
import com.intellij.execution.configurations.RunConfiguration;
import com.intellij.notification.NotificationAction;
import com.intellij.notification.NotificationGroupManager;
import com.intellij.notification.NotificationType;
import com.intellij.openapi.options.ShowSettingsUtil;
import com.intellij.openapi.project.Project;
import com.jetbrains.cidr.cpp.cmake.CMakeSettings;
import com.jetbrains.cidr.cpp.execution.CMakeAppRunConfiguration;
import com.jetbrains.cidr.cpp.toolchains.CPPToolchainsConfigurable;
import org.huxerui.jetbrains.cli.HuxerUIBuildOptions;
import org.huxerui.jetbrains.run.HuxerUICMakeRunConfiguration;
import org.huxerui.jetbrains.run.HuxerUIDevice;
import org.jetbrains.annotations.Nullable;

import java.nio.file.Path;

public final class ClionCMakeHostIntegration implements HuxerUIHostIntegration {
    @Override
    public boolean NeedsCMakeConfiguration(Project project, Path sdk) {
        HuxerUIProjectService service = HuxerUIProjectService.Get(project);
        var profiles = CMakeSettings.getInstance(project).getProfiles().stream()
                .filter(HuxerUIDirectoryProjectGenerator::IsManagedProfile).toList();
        boolean configure_windows = HuxerUIWindowsToolchain.Required(
                HuxerUIProjectService.HostPlatformId(), service.EnabledPlatforms())
                && HuxerUIWindowsToolchain.NeedsConfiguration(profiles, HuxerUIWindowsToolchain.Available(),
                        service.getState().windows_waiting_for_msvc);
        return profiles.isEmpty() || configure_windows || profiles.stream().anyMatch(profile ->
                !sdk.toString().equals(profile.getAdditionalEnvironment().get("HUXERUI_HOME")));
    }

    @Override
    public void ConfigureCMakeProject(Project project, boolean new_project) {
        HuxerUIDirectoryProjectGenerator.ConfigureRecognizedProject(project, new_project);
    }

    @Override
    public void PromptForWindowsToolchain(Project project) {
        var notification = NotificationGroupManager.getInstance().getNotificationGroup("HuxerUI").createNotification(
                "HuxerUI requires MSVC x64",
                "Add a Visual Studio toolchain targeting x64 to enable the HuxerUI Windows Debug profile.",
                NotificationType.WARNING);
        notification.addAction(NotificationAction.createSimpleExpiring("Configure Toolchains", () -> {
            ShowSettingsUtil.getInstance().showSettingsDialog(project, CPPToolchainsConfigurable.class);
            if (!project.isDisposed() && !HuxerUIWindowsToolchain.Available().isEmpty()) {
                HuxerUIProjectStartupActivity.ConfigureAfterSdkAvailable(project);
            }
        }));
        notification.notify(project);
    }

    @Override
    public @Nullable RunnerAndConfigurationSettings EnsureHostRunConfiguration(
            RunManager manager, Project project, HuxerUIDevice device) {
        return HuxerUICMakeRunConfiguration.Ensure(manager, project, device);
    }

    @Override
    public boolean IsHostRunConfiguration(Project project, RunConfiguration configuration) {
        return configuration instanceof CMakeAppRunConfiguration cmake
                && HuxerUICMakeRunConfiguration.IsApplication(project, cmake);
    }

    @Override
    public @Nullable HuxerUIBuildOptions HostWatchOptions(Project project) {
        return HuxerUICMakeRunConfiguration.WatchOptions(project);
    }
}
