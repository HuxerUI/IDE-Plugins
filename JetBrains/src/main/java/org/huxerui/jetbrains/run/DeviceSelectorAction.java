package org.huxerui.jetbrains.run;

import com.intellij.execution.RunManager;
import com.intellij.execution.RunnerAndConfigurationSettings;
import com.intellij.execution.configurations.RuntimeConfigurationError;
import com.intellij.execution.configurations.RuntimeConfigurationException;
import com.intellij.openapi.actionSystem.ActionGroup;
import com.intellij.openapi.actionSystem.ActionManager;
import com.intellij.openapi.actionSystem.ActionUpdateThread;
import com.intellij.openapi.actionSystem.AnAction;
import com.intellij.openapi.actionSystem.AnActionEvent;
import com.intellij.openapi.actionSystem.Separator;
import com.intellij.openapi.actionSystem.ex.ActionUtil;
import com.intellij.openapi.progress.ProgressIndicator;
import com.intellij.openapi.progress.Task;
import com.intellij.openapi.project.DumbAware;
import com.intellij.openapi.project.DumbAwareAction;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.util.text.StringUtil;
import org.huxerui.jetbrains.HuxerUINotifications;
import org.huxerui.jetbrains.PlatformNames;
import org.huxerui.jetbrains.cli.HuxerUICommand;
import org.huxerui.jetbrains.project.HuxerUIHostIntegration;
import org.huxerui.jetbrains.project.HuxerUIProjectService;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

public final class DeviceSelectorAction extends ActionGroup implements DumbAware {
    public DeviceSelectorAction() {
        super("HuxerUI Run Target", true);
        getTemplatePresentation().putClientProperty(ActionUtil.SHOW_TEXT_IN_TOOLBAR, true);
    }

    @Override
    public @NotNull ActionUpdateThread getActionUpdateThread() {
        return ActionUpdateThread.BGT;
    }

    @Override
    public void update(@NotNull AnActionEvent event) {
        Project project = event.getProject();
        HuxerUIProjectService service = project == null ? null : HuxerUIProjectService.Get(project);
        boolean visible = service != null && service.ApplicationRoot() != null;
        event.getPresentation().setVisible(visible);
        event.getPresentation().setEnabled(visible && HuxerUICommand.IsProjectTrusted(project)
                && service.SdkHome() != null);
        if (event.isFromActionToolbar()) {
            var presentation = event.getPresentation();
            HuxerUIDevice target = visible ? ActiveDevice(project, service.Devices()) : null;
            if (target == null) {
                presentation.setText("Run Target");
                presentation.setDescription(getTemplatePresentation().getDescription());
            } else {
                String name = IsMobile(target.platform()) && !target.name().isBlank()
                        ? target.name() : PlatformNames.DisplayName(target.platform());
                if (!target.IsReady()) {
                    name += " (" + target.state() + ")";
                }
                presentation.setText(StringUtil.shortenTextWithEllipsis(name, 30, 0), false);
                presentation.setDescription(target.DisplayName());
            }
        }
    }

    @Override
    public AnAction @NotNull [] getChildren(@Nullable AnActionEvent event) {
        Project project = event == null ? null : event.getProject();
        if (project == null) {
            return AnAction.EMPTY_ARRAY;
        }
        HuxerUIProjectService service = HuxerUIProjectService.Get(project);
        service.EnsureDevicesLoaded();
        List<HuxerUIDevice> devices = service.Devices();
        List<AnAction> actions = new ArrayList<>();
        for (HuxerUIDevice device : devices) {
            if (!IsMobile(device.platform())) {
                actions.add(new SelectDeviceAction(project, device, device.DisplayName()));
            }
        }
        for (String platform : service.BuildablePlatforms()) {
            if (!IsMobile(platform)) {
                continue;
            }
            actions.add(Separator.create(PlatformNames.DisplayName(platform)));
            List<HuxerUIDevice> mobile_devices = devices.stream()
                    .filter(device -> device.platform().equals(platform))
                    .toList();
            List<HuxerUIDevice> inline_devices = mobile_devices.stream()
                    .filter(DeviceSelectorAction::IsInlineDevice)
                    .sorted(Comparator.comparing(HuxerUIDevice::IsReady).reversed())
                    .toList();
            List<HuxerUIDevice> collapsed_devices = mobile_devices.stream()
                    .filter(device -> !IsInlineDevice(device))
                    .sorted(Comparator.comparing(device -> "offline".equalsIgnoreCase(device.state())))
                    .toList();
            if (inline_devices.isEmpty()) {
                String empty_text = mobile_devices.isEmpty()
                        ? (service.IsDiscovering() ? "Scanning…" : "No devices found")
                        : "No ready devices";
                actions.add(new SelectDeviceAction(project,
                        new HuxerUIDevice(platform, "", "", ""), empty_text));
            }
            for (HuxerUIDevice device : inline_devices) {
                actions.add(new SelectDeviceAction(project, device, DeviceMenuLabel(device)));
            }
            if (!collapsed_devices.isEmpty()) {
                actions.add(new CollapsedDevicesGroup(
                        project, CollapsedGroupTitle(platform, collapsed_devices), collapsed_devices));
            }
        }
        actions.add(Separator.create());
        actions.add(new RefreshDevicesAction(project));
        if (service.BuildablePlatforms().contains("ios")) {
            var signing = ActionManager.getInstance().getAction("HuxerUI.IosSigning");
            if (signing != null) {
                actions.add(signing);
            }
        }
        var toolchain = ActionManager.getInstance().getAction("HuxerUI.Toolchain");
        if (toolchain != null) {
            actions.add(toolchain);
        }
        return actions.toArray(AnAction[]::new);
    }

    private static boolean IsMobile(String platform) {
        return platform.equals("android") || platform.equals("ios");
    }

    static boolean IsInlineDevice(HuxerUIDevice device) {
        return device.IsReady() || device.id().isBlank() || "unauthorized".equalsIgnoreCase(device.state());
    }

    static String DeviceMenuLabel(HuxerUIDevice device) {
        String base_name = device.name().isBlank() ? device.id() : device.name();
        String kind_tag = device.IsPhysicalIos() ? " (Device)" : device.IsIosSimulator() ? " (Simulator)" : "";
        return base_name + kind_tag;
    }

    static String CollapsedGroupTitle(String platform, List<HuxerUIDevice> collapsed) {
        long offline_count = collapsed.stream()
                .filter(device -> "offline".equalsIgnoreCase(device.state()))
                .count();
        int total = collapsed.size();
        if (offline_count == total) {
            boolean all_ios_simulators = platform.equals("ios")
                    && collapsed.stream().allMatch(HuxerUIDevice::IsIosSimulator);
            return (all_ios_simulators ? "Offline Simulators" : "Offline Devices") + " (" + total + ")";
        }
        if (offline_count == 0) {
            return "Unavailable Devices (" + total + ")";
        }
        return "Offline & Unavailable (" + total + ")";
    }

    private static final class CollapsedDevicesGroup extends ActionGroup implements DumbAware {
        private final AnAction[] children_;

        private CollapsedDevicesGroup(Project project, String title, List<HuxerUIDevice> devices) {
            super(title, true);
            getTemplatePresentation().setDisableGroupIfEmpty(false);
            children_ = devices.stream()
                    .map(device -> (AnAction) new SelectDeviceAction(project, device, DeviceMenuLabel(device)))
                    .toArray(AnAction[]::new);
        }

        @Override
        public @NotNull ActionUpdateThread getActionUpdateThread() {
            return ActionUpdateThread.BGT;
        }

        @Override
        public AnAction @NotNull [] getChildren(@Nullable AnActionEvent event) {
            return children_;
        }
    }

    static HuxerUIDevice ActiveDevice(Project project, List<HuxerUIDevice> devices) {
        var selected = RunManager.getInstance(project).getSelectedConfiguration();
        if (selected == null) {
            return null;
        }
        if (selected.getConfiguration() instanceof HuxerUIRunConfiguration configuration) {
            return devices.stream().filter(device -> device.platform().equals(configuration.GetPlatform())
                            && device.id().equals(configuration.GetDeviceId()))
                    .findFirst().orElseGet(() -> configuration.GetPlatform().isBlank() ? null :
                            new HuxerUIDevice(configuration.GetPlatform(), configuration.GetDeviceId(), "", "offline"));
        }
        if (HuxerUIHostIntegration.All().stream()
                .anyMatch(host -> host.IsHostRunConfiguration(project, selected.getConfiguration()))) {
            return devices.stream().filter(device -> device.id().equals("local")).findFirst().orElse(null);
        }
        return null;
    }

    private static final class SelectDeviceAction extends DumbAwareAction {
        private final Project project_;
        private final HuxerUIDevice device_;

        private SelectDeviceAction(Project project, HuxerUIDevice device, String text) {
            super(text + (device.IsReady() || device.state().isEmpty()
                    ? "" : " [" + device.state() + "]"));
            if (IsMobile(device.platform())) {
                getTemplatePresentation().setDescription(device.id());
            }
            project_ = project;
            device_ = device;
        }

        @Override
        public void actionPerformed(@NotNull AnActionEvent event) {
            if (!device_.IsReady()) {
                return;
            }
            SelectRunConfiguration(project_, device_);
        }

        @Override
        public @NotNull ActionUpdateThread getActionUpdateThread() {
            return ActionUpdateThread.BGT;
        }

        @Override
        public void update(@NotNull AnActionEvent event) {
            event.getPresentation().setEnabled(device_.IsReady() && !HuxerUIProjectService.Get(project_).HasActiveTask());
        }
    }

    private static final class RefreshDevicesAction extends DumbAwareAction {
        private final Project project_;

        private RefreshDevicesAction(Project project) {
            super("Refresh Devices");
            project_ = project;
        }

        @Override
        public void actionPerformed(@NotNull AnActionEvent event) {
            new Task.Backgroundable(project_, "Discover HuxerUI Devices", true) {
                private Exception failure_;

                @Override
                public void run(@NotNull ProgressIndicator indicator) {
                    indicator.setIndeterminate(true);
                    try {
                        HuxerUIProjectService.Get(project_).RefreshDevices();
                    } catch (Exception error) {
                        failure_ = error;
                    }
                }

                @Override
                public void onSuccess() {
                    if (failure_ != null) {
                        HuxerUINotifications.error(project_, "Device discovery failed", failure_.getMessage());
                    }
                }
            }.queue();
        }
    }

    public static void SelectRunConfiguration(Project project, HuxerUIDevice device) {
        RunManager manager = RunManager.getInstance(project);
        RunnerAndConfigurationSettings settings = EnsureRunConfiguration(manager, project, device);
        HuxerUIProjectService.Get(project).SelectDevice(device);
        manager.setSelectedConfiguration(settings);
    }

    public static void SyncRunConfigurations(Project project, List<HuxerUIDevice> devices) {
        RunManager manager = RunManager.getInstance(project);
        HuxerUIProjectService service = HuxerUIProjectService.Get(project);
        HuxerUIDevice selected = service.SelectedDevice();
        RunnerAndConfigurationSettings current = manager.getSelectedConfiguration();
        List<HuxerUIDevice> ready = devices.stream().filter(HuxerUIDevice::IsReady).toList();
        for (var device : ready) {
            if (!IsMobile(device.platform())) {
                EnsureRunConfiguration(manager, project, device);
            }
        }
        if ((current != null && !IsConfigurationBroken(current)) || service.HasActiveTask()) {
            return;
        }
        var preferred = PreferredDevice(ready, selected);
        if (preferred != null) {
            SelectRunConfiguration(project, preferred);
        }
    }

    static boolean IsConfigurationBroken(@Nullable RunnerAndConfigurationSettings settings) {
        if (settings == null) {
            return true;
        }
        try {
            settings.getConfiguration().checkConfiguration();
            return false;
        } catch (RuntimeConfigurationError ignored) {
            return true;
        } catch (RuntimeConfigurationException ignored) {
            return false;
        } catch (Throwable ignored) {
            return false;
        }
    }

    static @Nullable HuxerUIDevice PreferredDevice(List<HuxerUIDevice> ready, HuxerUIDevice selected) {
        if (!selected.platform().isEmpty()) {
            return ready.stream().filter(device -> SameTarget(device, selected)).findFirst().orElse(null);
        }
        return ready.size() == 1 ? ready.getFirst()
                : ready.stream().filter(device -> device.id().equals("local")).findFirst().orElse(null);
    }

    static String ConfigurationName(HuxerUIDevice device) {
        String platform = PlatformNames.DisplayName(device.platform());
        return IsMobile(device.platform())
                ? "HuxerUI " + platform + " — " + (device.name().isBlank() ? device.id() : device.name())
                : "HuxerUI " + platform;
    }

    private static RunnerAndConfigurationSettings EnsureRunConfiguration(
            RunManager manager,
            Project project,
            HuxerUIDevice device
    ) {
        for (var host : HuxerUIHostIntegration.All()) {
            RunnerAndConfigurationSettings host_config = host.EnsureHostRunConfiguration(manager, project, device);
            if (host_config != null) {
                return host_config;
            }
        }
        boolean mobile = IsMobile(device.platform());
        for (var item : manager.getAllSettings()) {
            if (item.getConfiguration() instanceof HuxerUIRunConfiguration config
                    && config.GetPlatform().equals(device.platform()) && !config.IsWatch()
                    && (mobile ? config.IsManaged() : config.GetDeviceId().equals(device.id()))) {
                if (!config.GetDeviceId().equals(device.id())) {
                    config.SetDeviceId(device.id());
                    manager.addConfiguration(item);
                }
                return item;
            }
        }
        String label = mobile ? "HuxerUI " + PlatformNames.DisplayName(device.platform()) : ConfigurationName(device);
        String name = manager.suggestUniqueName(label, com.intellij.execution.configurations.ConfigurationTypeUtil
                .findConfigurationType(HuxerUIConfigurationType.class));
        var created = manager.createConfiguration(name, HuxerUIConfigurationType.class);
        var configuration = (HuxerUIRunConfiguration) created.getConfiguration();
        configuration.SetManaged(mobile);
        configuration.SetPlatform(device.platform());
        configuration.SetDeviceId(device.id());
        configuration.SetProfile(HuxerUIProjectService.Get(project).Profile());
        manager.addConfiguration(created);
        return created;
    }

    private static boolean SameTarget(HuxerUIDevice left, HuxerUIDevice right) {
        return left.platform().equals(right.platform()) && left.id().equals(right.id());
    }
}
