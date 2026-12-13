package org.huxerui.clion.project;

import com.intellij.notification.NotificationAction;
import com.intellij.notification.NotificationGroupManager;
import com.intellij.notification.NotificationType;
import com.intellij.ide.trustedProjects.TrustedProjects;
import com.intellij.ide.trustedProjects.TrustedProjectsListener;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.options.ShowSettingsUtil;
import com.intellij.openapi.progress.ProgressIndicator;
import com.intellij.openapi.progress.Task;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.startup.StartupActivity;
import com.jetbrains.cidr.cpp.cmake.CMakeSettings;
import com.jetbrains.cidr.cpp.toolchains.CPPToolchainsConfigurable;
import org.huxerui.clion.HuxerUINotifications;
import org.huxerui.clion.run.DeviceSelectorAction;
import org.huxerui.clion.sdk.HuxerUISdkActionGroup;
import org.huxerui.clion.sdk.InstallSdkAction;
import org.jetbrains.annotations.NotNull;

import java.nio.file.Path;

public final class HuxerUIProjectStartupActivity implements StartupActivity {
    @Override
    public void runActivity(@NotNull Project project) {
        if (!TrustedProjects.isProjectTrusted(project)) {
            var connection = ApplicationManager.getApplication().getMessageBus().connect(project);
            connection.subscribe(TrustedProjectsListener.TOPIC, new TrustedProjectsListener() {
                @Override
                public void onProjectTrusted(@NotNull Project trusted) {
                    if (project == trusted) {
                        connection.disconnect();
                        Start(project);
                    }
                }
            });
            return;
        }
        Start(project);
    }

    static void Start(Project project) {
        HuxerUIProjectService service = HuxerUIProjectService.Get(project);
        Path sdk = service.ApplicationRoot() == null ? null : service.SdkHome();
        if (sdk != null) {
            var profiles = CMakeSettings.getInstance(project).getProfiles().stream()
                    .filter(HuxerUIDirectoryProjectGenerator::IsManagedProfile).toList();
            boolean configure_windows = HuxerUIWindowsToolchain.Required(
                    HuxerUIProjectService.HostPlatformId(), service.EnabledPlatforms())
                    && HuxerUIWindowsToolchain.NeedsConfiguration(profiles, HuxerUIWindowsToolchain.Available(),
                            service.getState().windows_waiting_for_msvc);
            if (profiles.isEmpty() || configure_windows || profiles.stream().anyMatch(profile ->
                    !sdk.toString().equals(profile.getAdditionalEnvironment().get("HUXERUI_HOME")))) {
                ConfigureAfterSdkAvailable(project);
                return;
            }
        }
        Activate(project);
    }

    public static void Activate(Project project) {
        if (project.isDisposed() || !TrustedProjects.isProjectTrusted(project)) {
            return;
        }
        HuxerUIProjectService service = HuxerUIProjectService.Get(project);
        if (!service.IsProject()) {
            return;
        }
        if (service.IsMcppProject()) {
            ApplicationManager.getApplication().invokeLater(() -> {
                if (!project.isDisposed()) {
                    DeviceSelectorAction.SyncRunConfigurations(project, service.Devices());
                }
            });
            return;
        }
        if (service.SdkHome() == null) {
            PromptForSdk(project, service);
            return;
        }
        service.ResetSdkPrompt();
        if (service.ShouldPromptForMsvc()) {
            PromptForMsvc(project);
        }
        ApplicationManager.getApplication().invokeLater(() -> {
            if (!project.isDisposed()) {
                DeviceSelectorAction.SyncRunConfigurations(project, service.Devices());
            }
        });
        service.EnsureDevicesLoaded();
    }

    private static void PromptForMsvc(Project project) {
        var notification = NotificationGroupManager.getInstance().getNotificationGroup("HuxerUI").createNotification(
                "HuxerUI requires MSVC x64",
                "Add a Visual Studio toolchain targeting x64 to enable the HuxerUI Windows Debug profile.",
                NotificationType.WARNING);
        notification.addAction(NotificationAction.createSimpleExpiring("Configure Toolchains", () -> {
            ShowSettingsUtil.getInstance().showSettingsDialog(project, CPPToolchainsConfigurable.class);
            if (!project.isDisposed() && !HuxerUIWindowsToolchain.Available().isEmpty()) {
                ConfigureAfterSdkAvailable(project);
            }
        }));
        notification.notify(project);
    }

    private static void PromptForSdk(Project project, HuxerUIProjectService service) {
        if (!service.MarkSdkPromptShown()) {
            return;
        }
        var notification = NotificationGroupManager.getInstance().getNotificationGroup("HuxerUI").createNotification(
                "HuxerUI SDK required",
                "This CMake project uses HuxerUI. Install an SDK to enable build, run, and device "
                        + "support.",
                NotificationType.WARNING);
        notification.addAction(NotificationAction.createSimpleExpiring(
                "Install SDK", () -> InstallSdkAction.Install(project, () -> ConfigureAfterSdkAvailable(project))));
        notification.addAction(NotificationAction.createSimple("Select SDK", () -> HuxerUISdkActionGroup.SelectSdk(project)));
        notification.notify(project);
    }

    public static void ConfigureAfterSdkAvailable(Project project) {
        if (project.isDisposed() || !TrustedProjects.isProjectTrusted(project)) {
            return;
        }
        new Task.Backgroundable(project, "Configure HuxerUI Project", false) {
            private Exception failure_;

            @Override
            public void run(@NotNull ProgressIndicator indicator) {
                indicator.setIndeterminate(true);
                indicator.setText("Configuring HuxerUI CMake profiles");
                try {
                    HuxerUIDirectoryProjectGenerator.ConfigureRecognizedProject(project, false);
                } catch (com.intellij.openapi.progress.ProcessCanceledException error) {
                    throw error;
                } catch (Exception error) {
                    failure_ = error;
                }
            }

            @Override
            public void onSuccess() {
                if (failure_ != null) {
                    HuxerUINotifications.error(project, "HuxerUI project configuration failed", failure_.getMessage());
                }
                Activate(project);
            }
        }.queue();
    }
}
