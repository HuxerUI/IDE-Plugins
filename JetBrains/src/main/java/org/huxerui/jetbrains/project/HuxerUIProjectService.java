package org.huxerui.jetbrains.project;

import com.google.gson.JsonParser;
import com.intellij.execution.process.CapturingProcessHandler;
import com.intellij.ide.ActivityTracker;
import com.intellij.openapi.Disposable;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.components.PersistentStateComponent;
import com.intellij.openapi.components.Service;
import com.intellij.openapi.components.State;
import com.intellij.openapi.components.Storage;
import com.intellij.openapi.components.StoragePathMacros;
import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.LocalFileSystem;
import com.intellij.openapi.vfs.VirtualFileManager;
import com.intellij.openapi.vfs.newvfs.BulkFileListener;
import com.intellij.openapi.vfs.newvfs.events.VFileEvent;
import com.intellij.openapi.vfs.newvfs.events.VFileMoveEvent;
import com.intellij.openapi.vfs.newvfs.events.VFilePropertyChangeEvent;
import com.intellij.util.Alarm;
import com.intellij.util.messages.Topic;
import com.intellij.util.xmlb.XmlSerializerUtil;
import org.huxerui.jetbrains.cli.HuxerUICommand;
import org.huxerui.jetbrains.cli.HuxerUIIosSigning;
import org.huxerui.jetbrains.run.AndroidDeviceAbis;
import org.huxerui.jetbrains.run.DeviceOutputParser;
import org.huxerui.jetbrains.run.DeviceSelectorAction;
import org.huxerui.jetbrains.run.HuxerUIDevice;
import org.huxerui.jetbrains.settings.HuxerUISettings.SdkLayout;
import org.huxerui.jetbrains.settings.HuxerUISettings;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.Stream;

@Service(Service.Level.PROJECT)
@State(name = "HuxerUIProject", storages = {
        @Storage(StoragePathMacros.WORKSPACE_FILE),
        @Storage(value = "huxerui.xml", deprecated = true)
})
public final class HuxerUIProjectService implements Disposable, PersistentStateComponent<HuxerUIProjectService.StateData> {
    public static final List<String> all_platforms = List.of("android", "ios", "windows", "macos", "linux", "web");
    public static final Topic<Runnable> sdk_changed =
            Topic.create("HuxerUI SDK changed", Runnable.class);

    public static final class StateData {
        public String platform = "";
        public String device_id = "";
        public String device_name = "";
        public String profile = "debug";
        public String sdk_home = "";
        public String ios_team = "";
        public String ios_sign_identity = "";
        public String ios_provisioning_profile = "";
        public String ios_package_format = "";
        public String ios_export_options = "";
        public boolean windows_waiting_for_msvc;
    }

    private final Project project_;
    private HuxerUIProjectModel model_;
    private final Alarm reconfigure_ = new Alarm(Alarm.ThreadToUse.SWING_THREAD, this);
    private StateData state_ = new StateData();
    private volatile List<HuxerUIDevice> devices_ = List.of();
    private volatile HuxerUIIosSigning.Catalog ios_signing_catalog_ = HuxerUIIosSigning.Catalog.Empty();
    private volatile Path ios_signing_sdk_;
    private volatile Path discovered_sdk_;
    private volatile long last_refresh_;
    private final AtomicLong discovery_id_ = new AtomicLong();
    private final AtomicBoolean refresh_scheduled_ = new AtomicBoolean();
    private final AtomicBoolean sdk_prompt_shown_ = new AtomicBoolean();
    private final AtomicBoolean msvc_prompt_shown_ = new AtomicBoolean();
    private final AtomicBoolean android_gradle_prompt_shown_ = new AtomicBoolean();
    private final AtomicBoolean task_active_ = new AtomicBoolean();

    public HuxerUIProjectService(Project project) {
        project_ = project;
        ApplicationManager.getApplication().getMessageBus().connect(this).subscribe(VirtualFileManager.VFS_CHANGES,
                new BulkFileListener() {
                    @Override
                    public void after(@NotNull List<? extends @NotNull VFileEvent> events) {
                        Path root = ProjectRoot();
                        if (root == null || events.isEmpty()) {
                            return;
                        }
                        if (events.stream().flatMap(HuxerUIProjectService::ChangedPaths)
                                .anyMatch(path -> HuxerUIProjectModel.AffectsModel(root, path))) {
                            InvalidateModel();
                            reconfigure_.cancelAllRequests();
                            reconfigure_.addRequest(() -> {
                                if (!project_.isDisposed() && IsProject()) {
                                    HuxerUIProjectStartupActivity.Start(project_);
                                }
                            }, 400);
                        }
                    }
                });
    }

    public static Stream<Path> ChangedPaths(VFileEvent event) {
        if (!(event.getFileSystem() instanceof LocalFileSystem)) {
            return Stream.empty();
        }
        String old = event instanceof VFileMoveEvent move ? move.getOldPath()
                : event instanceof VFilePropertyChangeEvent change
                        && change.isRename() ? change.getOldPath() : null;
        var path = Path.of(event.getPath());
        return old == null ? Stream.of(path) : Stream.of(path, Path.of(old));
    }

    @Override
    public void dispose() {}

    public static HuxerUIProjectService Get(Project project) {
        return project.getService(HuxerUIProjectService.class);
    }

    @Override
    public @NotNull StateData getState() {
        return state_;
    }

    @Override
    public void loadState(@NotNull StateData state) {
        XmlSerializerUtil.copyBean(state, state_);
    }

    public synchronized HuxerUIProjectModel Model() {
        if (model_ == null) {
            String base = project_.getBasePath();
            model_ = base == null ? new HuxerUIProjectModel(null, null, null, false, false, List.of())
                    : HuxerUIProjectModel.Read(Path.of(base));
        }
        return model_;
    }

    public synchronized void InvalidateModel() {
        model_ = null;
        ClearDevices();
    }

    public boolean IsProject() {
        return IsCMakeProject() || IsMcppProject();
    }

    public boolean IsCMakeProject() {
        return Model().primary() != null;
    }

    public boolean IsMcppProject() {
        return Model().mcpp();
    }

    public boolean IsRunnableMcpp() {
        return Model().runnable_mcpp();
    }

    public @Nullable Path ProjectRoot() {
        Path root = Model().root();
        if (root != null) {
            return root;
        }
        String base = project_.getBasePath();
        return base == null ? null : Path.of(base);
    }

    public @Nullable Path ApplicationRoot() {
        var app = Model().application();
        return app == null ? null : app.root();
    }

    public @Nullable Path SdkHome() {
        if (!state_.sdk_home.isBlank()) {
            return SdkLayout.ValidHome(state_.sdk_home);
        }
        Path root = ProjectRoot();
        return HuxerUISettings.getInstance().ResolveSdkHome(root == null ? project_.getBasePath() : root.toString());
    }

    boolean MarkAndroidGradlePromptShown() {
        return android_gradle_prompt_shown_.compareAndSet(false, true);
    }

    public String SdkOverride() {
        return state_.sdk_home;
    }

    public void SetSdkOverride(String home) {
        state_.sdk_home = home;
        SdkChanged();
    }

    public void SdkChanged() {
        ClearDevices();
        project_.getMessageBus().syncPublisher(sdk_changed).run();
    }

    private void ClearDevices() {
        discovery_id_.incrementAndGet();
        last_refresh_ = 0;
        devices_ = List.of();
        discovered_sdk_ = null;
        ios_signing_catalog_ = HuxerUIIosSigning.Catalog.Empty();
        ios_signing_sdk_ = null;
    }

    public @Nullable Path SdkCli() {
        Path home = SdkHome();
        return home == null ? null : SdkLayout.FindCli(home);
    }

    public boolean HasActiveTask() {
        return task_active_.get();
    }

    public boolean TryStartTask() {
        return task_active_.compareAndSet(false, true);
    }

    public void FinishTask() {
        task_active_.set(false);
    }

    public List<String> EnabledPlatforms() {
        return Model().platforms();
    }

    public List<String> BuildablePlatforms() {
        String host = HostPlatformId();
        return EnabledPlatforms().stream().filter(platform ->
                platform.equals(host) || platform.equals("android") || platform.equals("web")
                        || (host.equals("macos") && platform.equals("ios"))).toList();
    }

    public List<HuxerUIDevice> Devices() {
        if (IsRunnableMcpp()) {
            return List.of(new HuxerUIDevice("mcpp", "", "This Computer", "ready"));
        }
        var devices = Objects.equals(SdkCli(), discovered_sdk_) && !devices_.isEmpty()
                ? devices_ : ImmediateRunDevices(EnabledPlatforms(), HostPlatformId());
        return RunTargets(devices, state_.windows_waiting_for_msvc);
    }

    static List<HuxerUIDevice> RunTargets(List<HuxerUIDevice> devices, boolean waiting_for_msvc) {
        if (!waiting_for_msvc) {
            return devices;
        }
        return devices.stream().map(device -> device.platform().equals("windows") && device.id().equals("local")
                ? new HuxerUIDevice(device.platform(), device.id(), device.name(), "MSVC x64 required")
                : device).toList();
    }

    boolean MarkSdkPromptShown() {
        return sdk_prompt_shown_.compareAndSet(false, true);
    }

    void ResetSdkPrompt() {
        sdk_prompt_shown_.set(false);
    }

    boolean ShouldPromptForMsvc() {
        boolean missing = state_.windows_waiting_for_msvc
                && HostPlatformId().equals("windows") && EnabledPlatforms().contains("windows");
        return !msvc_prompt_shown_.getAndSet(missing) && missing;
    }

    public boolean IsDiscovering() {
        return refresh_scheduled_.get();
    }

    public void EnsureDevicesLoaded() {
        Path cli = SdkCli();
        if (cli == null || (cli.equals(discovered_sdk_) && last_refresh_ != 0
                && System.nanoTime() - last_refresh_ < TimeUnit.SECONDS.toNanos(10))
                || !HuxerUICommand.IsProjectTrusted(project_)
                || !refresh_scheduled_.compareAndSet(false, true)) {
            return;
        }
        ApplicationManager.getApplication().executeOnPooledThread(() -> {
            try {
                if (!project_.isDisposed()) {
                    RefreshDevices();
                }
            } catch (Exception error) {
                Logger.getInstance(HuxerUIProjectService.class)
                        .debug("Device discovery failed", error);
            } finally {
                refresh_scheduled_.set(false);
                if (!project_.isDisposed() && !cli.equals(SdkCli())) {
                    EnsureDevicesLoaded();
                }
            }
        });
    }

    public List<HuxerUIDevice> RefreshDevices() throws Exception {
        HuxerUICommand.RequireTrusted(project_);
        long request = discovery_id_.incrementAndGet();
        Path home = SdkHome();
        Path cli = home == null ? null : SdkLayout.FindCli(home);
        Path root = ApplicationRoot();
        List<String> enabled = BuildablePlatforms();
        List<HuxerUIDevice> result = new ArrayList<>(ImmediateRunDevices(enabled, HostPlatformId()));
        if (cli == null || root == null) {
            return result;
        }
        Exception failure = null;
        if (enabled.contains("web")) {
            result.removeIf(device -> device.platform().equals("web"));
            try {
                var command = HuxerUICommand.Create(home, cli, root,
                        List.of("doctor", "web", "--operation", "run", "--json"));
                var output = new CapturingProcessHandler(command).runProcess(30_000);
                if (output.getExitCode() != 1 || output.getStdout().isBlank()) {
                    HuxerUICommand.RequireSuccess(output);
                }
                result.add(WebDevice(output.getStdout()));
            } catch (Exception error) {
                result.add(new HuxerUIDevice("web", "chrome", "Chrome", "check failed"));
                failure = error;
            }
        }
        for (String platform : List.of("android", "ios")) {
            if (!enabled.contains(platform)) {
                continue;
            }
            try {
                var devices = DeviceOutputParser.Parse(platform,
                        HuxerUICommand.Capture(home, cli, root, List.of("devices", platform)).getStdout());
                if (platform.equals("android")) {
                    result.addAll(AndroidDeviceAbis.Load(home, cli, root, devices));
                } else {
                    result.addAll(TagIosDeviceKinds(root, devices));
                }
            } catch (Exception error) {
                result.add(new HuxerUIDevice(platform, "", "Device discovery failed", "unavailable"));
                if (failure == null) {
                    failure = error;
                } else {
                    failure.addSuppressed(error);
                }
            }
        }
        final boolean success = failure == null;
        List<HuxerUIDevice> discovered = List.copyOf(result);
        ApplicationManager.getApplication().invokeLater(() -> {
            if (!project_.isDisposed() && request == discovery_id_.get() && cli.equals(SdkCli())) {
                devices_ = discovered;
                discovered_sdk_ = cli;
                last_refresh_ = success ? System.nanoTime() : 0;
                DeviceSelectorAction.SyncRunConfigurations(project_, Devices());
                ActivityTracker.getInstance().inc();
            }
        });
        if (failure != null) {
            throw failure;
        }
        return discovered;
    }

    static HuxerUIDevice WebDevice(String report) {
        var targets = JsonParser.parseString(report).getAsJsonObject().getAsJsonArray("targets");
        var target = targets.get(0).getAsJsonObject();
        if (!"web".equals(target.get("platform").getAsString())) {
            throw new IllegalArgumentException("Unexpected SDK response for Web");
        }
        return new HuxerUIDevice("web", "chrome", "Chrome",
                target.get("ready").getAsBoolean() ? "ready" : "toolchain required");
    }

    public @Nullable String DeviceProblem(String platform, String id) {
        if (discovered_sdk_ == null || id.isBlank() || id.equals("local")) {
            return null;
        }
        for (var device : devices_) {
            if (platform.equals(device.platform()) && id.equals(device.id())) {
                if (device.IsReady()) {
                    return null;
                }
                return platform.equals("web") ? "Web is unavailable. Check Tools | HuxerUI | Toolchain."
                        : "Device is " + device.state() + ". Refresh Devices in Run Target.";
            }
        }
        return "The saved device is disconnected. Refresh Devices in Run Target.";
    }

    public void SelectDevice(HuxerUIDevice device) {
        state_.platform = device.platform();
        state_.device_id = device.id();
        state_.device_name = device.name();
    }

    public HuxerUIDevice SelectedDevice() {
        return new HuxerUIDevice(state_.platform, state_.device_id, state_.device_name, "ready");
    }

    public String Profile() {
        return state_.profile;
    }

    public void SetProfile(String profile) {
        state_.profile = profile.equals("release") ? "release" : "debug";
    }

    public HuxerUIIosSigning.Selection IosSigning() {
        return new HuxerUIIosSigning.Selection(
                state_.ios_team,
                state_.ios_sign_identity,
                state_.ios_provisioning_profile,
                state_.ios_export_options
        ).Effective();
    }

    public void SetIosSigning(HuxerUIIosSigning.Selection selection) {
        var resolved = selection == null ? HuxerUIIosSigning.Selection.Empty() : selection.Effective();
        state_.ios_team = resolved.team();
        state_.ios_sign_identity = resolved.sign_identity();
        state_.ios_provisioning_profile = resolved.provisioning_profile();
        state_.ios_export_options = resolved.export_options();
    }

    public String IosPackageFormat() {
        return state_.ios_package_format == null ? "" : state_.ios_package_format;
    }

    public void SetIosPackageFormat(String format) {
        state_.ios_package_format = format == null ? "" : format.strip();
    }

    public boolean IsPhysicalIosDevice(String device_id) {
        if (device_id == null || device_id.isBlank()) {
            return false;
        }
        return devices_.stream()
                .anyMatch(device -> device.platform().equals("ios")
                        && device.id().equalsIgnoreCase(device_id)
                        && device.IsPhysicalIos());
    }

    private static List<HuxerUIDevice> TagIosDeviceKinds(Path root, List<HuxerUIDevice> devices) {
        if (devices.isEmpty() || !HostPlatformId().equals("macos")) {
            return devices;
        }
        try {
            var command = HuxerUICommand.LocalCommand("xcrun", root, List.of("simctl", "list", "devices", "--json"));
            var output = new CapturingProcessHandler(command).runProcess(5_000);
            if (output.getExitCode() != 0 || output.getStdout().isBlank()) {
                return devices;
            }
            var parsed = JsonParser.parseString(output.getStdout()).getAsJsonObject();
            if (!parsed.has("devices") || !parsed.get("devices").isJsonObject()) {
                return devices;
            }
            Set<String> simulator_udids = new HashSet<>();
            for (var entry : parsed.getAsJsonObject("devices").entrySet()) {
                if (!entry.getValue().isJsonArray()) {
                    continue;
                }
                for (var item : entry.getValue().getAsJsonArray()) {
                    if (item.isJsonObject() && item.getAsJsonObject().has("udid")) {
                        simulator_udids.add(item.getAsJsonObject().get("udid").getAsString().toLowerCase(Locale.ROOT));
                    }
                }
            }
            return devices.stream().map(device -> {
                if (device.id().isBlank()) {
                    return device;
                }
                String kind = simulator_udids.contains(device.id().toLowerCase(Locale.ROOT)) ? "simulator" : "physical";
                return new HuxerUIDevice(device.platform(), device.id(), device.name(), device.state(), device.abis(), kind);
            }).toList();
        } catch (Exception ignored) {
            return devices;
        }
    }

    public HuxerUIIosSigning.Catalog CachedIosSigningCatalog() {
        return Objects.equals(SdkCli(), ios_signing_sdk_) ? ios_signing_catalog_ : HuxerUIIosSigning.Catalog.Empty();
    }

    public void ClearIosSigningCache() {
        ios_signing_catalog_ = HuxerUIIosSigning.Catalog.Empty();
        ios_signing_sdk_ = null;
    }

    public HuxerUIIosSigning.Catalog RefreshIosSigning() throws Exception {
        HuxerUICommand.RequireTrusted(project_);
        Path home = SdkHome();
        Path cli = home == null ? null : SdkLayout.FindCli(home);
        Path root = ApplicationRoot();
        if (home == null || cli == null || root == null) {
            throw new IllegalStateException("Select a HuxerUI SDK and iOS application first.");
        }
        var catalog = HuxerUIIosSigning.Discover(home, cli, root);
        ios_signing_catalog_ = catalog;
        ios_signing_sdk_ = cli;
        return catalog;
    }

    public static String HostPlatformId() {
        String os = System.getProperty("os.name", "").toLowerCase();
        return os.contains("win") ? "windows" : os.contains("mac") ? "macos" : "linux";
    }

    public static List<HuxerUIDevice> ImmediateRunDevices(List<String> platforms, String host_platform) {
        List<HuxerUIDevice> devices = new ArrayList<>(2);
        if (platforms.contains(host_platform)) {
            devices.add(new HuxerUIDevice(host_platform, "local", "This Computer", "ready"));
        }
        if (platforms.contains("web")) {
            devices.add(new HuxerUIDevice("web", "chrome", "Chrome", "checking"));
        }
        return List.copyOf(devices);
    }
}
