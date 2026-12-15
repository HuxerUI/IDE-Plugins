package org.huxerui.jetbrains.project;

import com.intellij.execution.RunManager;
import com.intellij.execution.RunnerAndConfigurationSettings;
import com.intellij.execution.configurations.RunConfiguration;
import com.intellij.execution.configurations.GeneralCommandLine;
import com.intellij.execution.configurations.PathEnvironmentVariableUtil;
import com.intellij.execution.process.CapturingProcessHandler;
import com.intellij.ide.impl.ProjectUtil;
import com.intellij.ide.plugins.IdeaPluginDescriptor;
import com.intellij.ide.plugins.PluginManagerCore;
import com.intellij.notification.NotificationAction;
import com.intellij.notification.NotificationGroupManager;
import com.intellij.notification.NotificationType;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.extensions.PluginId;
import com.intellij.openapi.externalSystem.model.ProjectSystemId;
import com.intellij.openapi.externalSystem.service.project.manage.ProjectDataImportListener;
import com.intellij.openapi.externalSystem.settings.AbstractExternalSystemSettings;
import com.intellij.openapi.externalSystem.settings.ExternalProjectSettings;
import com.intellij.openapi.externalSystem.util.ExternalSystemApiUtil;
import com.intellij.openapi.module.Module;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.project.ProjectManager;
import com.intellij.openapi.util.Key;
import com.intellij.openapi.util.SystemInfo;
import org.huxerui.jetbrains.run.DeviceSelectorAction;
import org.jetbrains.annotations.Nullable;

import java.io.File;
import java.io.IOException;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Stream;

/**
 * Android Studio integration hooks loaded only when `org.jetbrains.android` is available.
 * Prepares `.huxerui/generated/libraries.json` and links `platform/android` as a Gradle project
 * so Android Studio enables Gradle sync, Android run configurations, NDK C++ indexing, and clangd
 * code completion while keeping the full HuxerUI root tree visible.
 */
public final class AndroidStudioHostIntegration implements HuxerUIHostIntegration {
    private static final Logger log = Logger.getInstance(AndroidStudioHostIntegration.class);
    private static final ProjectSystemId gradle_system_id = new ProjectSystemId("GRADLE");
    private static final String gradle_plugin_id = "com.intellij.gradle";
    private static final String android_plugin_id = "org.jetbrains.android";
    private static final String gradle_import_util_class =
            "org.jetbrains.plugins.gradle.service.project.open.GradleProjectImportUtil";
    private static final String project_system_service_class =
            "com.android.tools.idea.projectsystem.ProjectSystemService";
    private static final String project_system_util_class =
            "com.android.tools.idea.projectsystem.ProjectSystemUtil";
    private static final String gradle_project_system_id =
            "com.android.tools.idea.GradleProjectSystem";
    private static final String android_run_configuration_type_id = "AndroidRunConfigurationType";
    private static final Key<Boolean> import_listener_installed =
            Key.create("org.huxerui.jetbrains.androidStudioImportListener");
    private static final int library_graph_timeout_ms = 30_000;

    @Override
    public void OnProjectActivated(Project project) {
        HuxerUIProjectService service = HuxerUIProjectService.Get(project);
        HuxerUIProjectModel model = service.Model();
        InstallImportListener(project);
        ReconcileAndroidRunConfigurations(project);
        Path android_gradle = PendingAndroidGradleRoot(project, model);
        if (android_gradle == null) {
            return;
        }
        Path app_root = model.application() == null ? null : model.application().root();
        Path sdk_home = service.SdkHome();
        boolean is_cmake = !model.mcpp() && app_root != null;

        if (IsGradleProjectLinked(project, android_gradle)) {
            if (is_cmake && sdk_home != null) {
                ApplicationManager.getApplication().executeOnPooledThread(() -> {
                    if (!project.isDisposed()) {
                        EnsureLibraryGraph(app_root, sdk_home);
                    }
                });
            }
            if (IsDefaultProjectSystem(project) && service.MarkAndroidGradlePromptShown()) {
                SetGradleProjectSystemProvider(project);
                NotifyReloadForGradleProjectSystem(project);
            }
            return;
        }

        if (!service.MarkAndroidGradlePromptShown()) {
            return;
        }

        ApplicationManager.getApplication().executeOnPooledThread(() -> {
            if (project.isDisposed() || IsGradleProjectLinked(project, android_gradle)) {
                return;
            }
            if (is_cmake && sdk_home != null) {
                EnsureLibraryGraph(app_root, sdk_home);
            }
            boolean stuck_on_default = IsDefaultProjectSystem(project);
            if (stuck_on_default) {
                SetGradleProjectSystemProvider(project);
                String base_path = project.getBasePath();
                if (base_path != null) {
                    WriteAndroidProjectSystemFile(Path.of(base_path));
                }
            }
            if (TryLinkGradleProject(project, android_gradle)) {
                if (stuck_on_default) {
                    ApplicationManager.getApplication().invokeLater(() -> {
                        if (!project.isDisposed()) {
                            NotifyReloadForGradleProjectSystem(project);
                        }
                    });
                }
                return;
            }
            ApplicationManager.getApplication().invokeLater(() -> {
                if (!project.isDisposed()) {
                    NotifyOpenAndroidProject(project, android_gradle);
                }
            });
        });
    }

    /**
     * Pre-configures a newly created HuxerUI project BEFORE Android Studio opens it so that
     * {@code GradleSettings} and {@code AndroidProjectSystem} load with {@code platform/android}
     * already linked on millisecond 0 — avoiding the {@code DefaultProjectSystem} cache bug and
     * ensuring native Gradle Sync + NDK C++ indexing run immediately on first open.
     */
    static void PrepareNewProject(Path project_root, @Nullable Path sdk_home) {
        HuxerUIProjectModel model = HuxerUIProjectModel.Read(project_root);
        Path android_gradle = model.AndroidGradleRoot();
        if (android_gradle == null || model.mcpp() || model.application() == null) {
            return;
        }
        if (sdk_home != null) {
            EnsureLibraryGraph(model.application().root(), sdk_home);
        }
        WriteIdeaGradleProjectFiles(project_root, android_gradle);
    }

    static void WriteIdeaGradleProjectFiles(Path project_root, Path android_gradle) {
        Path root = project_root.toAbsolutePath().normalize();
        Path target = android_gradle.toAbsolutePath().normalize();
        if (!target.startsWith(root) || target.equals(root)) {
            return;
        }
        String relative = root.relativize(target).toString().replace('\\', '/');
        Path idea_dir = root.resolve(".idea");
        try {
            Files.createDirectories(idea_dir);
            Path gradle_xml = idea_dir.resolve("gradle.xml");
            if (!Files.exists(gradle_xml)) {
                String content = """
                        <?xml version="1.0" encoding="UTF-8"?>
                        <project version="4">
                          <component name="GradleSettings">
                            <option name="linkedExternalProjectsSettings">
                              <GradleProjectSettings>
                                <option name="distributionType" value="DEFAULT_WRAPPED" />
                                <option name="externalProjectPath" value="$PROJECT_DIR$/%s" />
                                <option name="resolveExternalAnnotations" value="false" />
                              </GradleProjectSettings>
                            </option>
                          </component>
                        </project>
                        """.formatted(XmlEscape(relative));
                Files.writeString(gradle_xml, content, StandardCharsets.UTF_8);
            }
            WriteAndroidProjectSystemFile(root);
        } catch (IOException error) {
            log.warn("Could not pre-configure .idea Gradle files for " + root, error);
        }
    }

    private static void WriteAndroidProjectSystemFile(Path project_root) {
        try {
            Path idea_dir = project_root.toAbsolutePath().normalize().resolve(".idea");
            Files.createDirectories(idea_dir);
            Path file = idea_dir.resolve("AndroidProjectSystem.xml");
            if (!Files.exists(file)) {
                String content = """
                        <?xml version="1.0" encoding="UTF-8"?>
                        <project version="4">
                          <component name="AndroidProjectSystem">
                            <option name="providerId" value="%s" />
                          </component>
                        </project>
                        """.formatted(gradle_project_system_id);
                Files.writeString(file, content, StandardCharsets.UTF_8);
            }
        } catch (IOException error) {
            log.warn("Could not write AndroidProjectSystem.xml for " + project_root, error);
        }
    }

    static boolean EnsureLibraryGraph(Path app_root, Path sdk_home) {
        Path output = app_root.resolve(".huxerui/generated/libraries.json");
        if (Files.isRegularFile(output)) {
            return true;
        }
        if (!Files.isRegularFile(app_root.resolve("CMakeLists.txt"))) {
            return false;
        }
        String cmake = FindCMakeExecutable();
        try {
            Files.createDirectories(output.getParent());
            GeneralCommandLine command = new GeneralCommandLine(cmake)
                    .withWorkDirectory(app_root.toFile())
                    .withParameters(
                            "-S", app_root.toAbsolutePath().normalize().toString(),
                            "-B", app_root.resolve(".huxerui/build/library-graph").toAbsolutePath().normalize().toString(),
                            "-DHUXERUI_HOME=" + sdk_home.toAbsolutePath().normalize(),
                            "-DHUXERUI_LIBRARY_GRAPH_ONLY=ON",
                            "-DHUXERUI_LIBRARY_GRAPH_OUTPUT=" + output.toAbsolutePath().normalize())
                    .withEnvironment("HUXERUI_HOME", sdk_home.toAbsolutePath().normalize().toString())
                    .withParentEnvironmentType(GeneralCommandLine.ParentEnvironmentType.CONSOLE);
            var result = new CapturingProcessHandler(command).runProcess(library_graph_timeout_ms);
            if (result.getExitCode() != 0) {
                log.warn("CMake library graph generation failed for " + app_root + ": " + result.getStderr());
                return false;
            }
            return Files.isRegularFile(output);
        } catch (Throwable error) {
            log.warn("Could not generate .huxerui/generated/libraries.json for " + app_root, error);
            return false;
        }
    }

    static String FindCMakeExecutable() {
        String binary = SystemInfo.isWindows ? "cmake.exe" : "cmake";
        File from_path = PathEnvironmentVariableUtil.findInPath(binary);
        if (from_path != null && from_path.isFile()) {
            return from_path.getAbsolutePath();
        }
        Path from_android_sdk = FindAndroidSdkCMake(binary);
        if (from_android_sdk != null) {
            return from_android_sdk.toString();
        }
        return binary;
    }

    private static @Nullable Path FindAndroidSdkCMake(String binary) {
        String home = System.getProperty("user.home", "");
        List<@Nullable String> candidates = Arrays.asList(
                System.getenv("ANDROID_HOME"),
                System.getenv("ANDROID_SDK_ROOT"),
                SystemInfo.isMac ? home + "/Library/Android/sdk" : null,
                SystemInfo.isLinux ? home + "/Android/Sdk" : null,
                SystemInfo.isWindows && System.getenv("LOCALAPPDATA") != null
                        ? System.getenv("LOCALAPPDATA") + "\\Android\\Sdk" : null);
        for (String root : candidates) {
            if (root == null || root.isBlank()) {
                continue;
            }
            Path cmake_dir = Path.of(root, "cmake");
            if (!Files.isDirectory(cmake_dir)) {
                continue;
            }
            try (Stream<Path> versions = Files.list(cmake_dir)) {
                Path match = versions
                        .filter(Files::isDirectory)
                        .sorted(Comparator.comparing((Path p) -> p.getFileName().toString()).reversed())
                        .map(version -> version.resolve("bin").resolve(binary))
                        .filter(Files::isRegularFile)
                        .findFirst()
                        .orElse(null);
                if (match != null) {
                    return match;
                }
            } catch (IOException ignored) {
                // Continue probing other SDK roots.
            }
        }
        return null;
    }

    static @Nullable Path PendingAndroidGradleRoot(Project project, HuxerUIProjectModel model) {
        String base = project.getBasePath();
        Path android_root = model.AndroidGradleRoot();
        if (base == null || android_root == null) {
            return null;
        }
        Path opened = Path.of(base).toAbsolutePath().normalize();
        Path target = android_root.toAbsolutePath().normalize();
        return opened.equals(target) ? null : target;
    }

    static boolean IsGradleProjectLinked(Project project, Path android_root) {
        try {
            AbstractExternalSystemSettings<?, ?, ?> settings =
                    ExternalSystemApiUtil.getSettings(project, gradle_system_id);
            Path target = android_root.toAbsolutePath().normalize();
            for (ExternalProjectSettings linked : settings.getLinkedProjectsSettings()) {
                String path = linked.getExternalProjectPath();
                if (path != null && Path.of(path).toAbsolutePath().normalize().equals(target)) {
                    return true;
                }
            }
        } catch (Throwable ignored) {
            // Gradle external system manager may be unavailable in non-Gradle or test environments.
        }
        return false;
    }

    private static boolean IsDefaultProjectSystem(Project project) {
        try {
            Class<?> service_class = LoadPluginClass(android_plugin_id, project_system_service_class);
            Method get_instance = service_class.getMethod("getInstance", Project.class);
            Object instance = get_instance.invoke(null, project);
            if (instance == null) {
                return false;
            }
            Method get_system = service_class.getMethod("getProjectSystem");
            Object system = get_system.invoke(instance);
            return system != null && !system.getClass().getName().contains("GradleProjectSystem");
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static void SetGradleProjectSystemProvider(Project project) {
        try {
            Class<?> service_class = LoadPluginClass(android_plugin_id, project_system_service_class);
            Method get_instance = service_class.getMethod("getInstance", Project.class);
            Object instance = get_instance.invoke(null, project);
            if (instance != null) {
                Method set_provider = service_class.getMethod("setProviderId", String.class);
                set_provider.invoke(instance, gradle_project_system_id);
            }
        } catch (Throwable error) {
            log.warn("Could not persist GradleProjectSystem providerId", error);
        }
    }

    private static boolean TryLinkGradleProject(Project project, Path android_root) {
        try {
            Class<?> util = LoadPluginClass(gradle_plugin_id, gradle_import_util_class);
            String path = android_root.toAbsolutePath().normalize().toString();
            Method can_link = util.getMethod("canLinkAndRefreshGradleProject", String.class, Project.class);
            if (!Boolean.TRUE.equals(can_link.invoke(null, path, project))) {
                return false;
            }
            Method link = util.getMethod("linkAndRefreshGradleProject", String.class, Project.class);
            ApplicationManager.getApplication().invokeLater(() -> {
                if (project.isDisposed() || IsGradleProjectLinked(project, android_root)) {
                    return;
                }
                try {
                    link.invoke(null, path, project);
                } catch (Throwable error) {
                    log.warn("Could not automatically link HuxerUI Android Gradle project at " + path, error);
                    NotifyOpenAndroidProject(project, android_root);
                }
            });
            return true;
        } catch (Throwable error) {
            log.warn("GradleProjectImportUtil unavailable for auto-linking " + android_root, error);
            return false;
        }
    }

    private static Class<?> LoadPluginClass(String plugin_id, String class_name) throws ClassNotFoundException {
        IdeaPluginDescriptor descriptor = PluginManagerCore.getPlugin(PluginId.getId(plugin_id));
        ClassLoader loader = descriptor != null && descriptor.getPluginClassLoader() != null
                ? descriptor.getPluginClassLoader()
                : AndroidStudioHostIntegration.class.getClassLoader();
        return Class.forName(class_name, true, loader);
    }

    private static void NotifyReloadForGradleProjectSystem(Project project) {
        var notification = NotificationGroupManager.getInstance().getNotificationGroup("HuxerUI").createNotification(
                "HuxerUI Android Gradle project linked",
                "Reload this project once so Android Studio switches to GradleProjectSystem for full Android run targets and NDK C++ completion.",
                NotificationType.INFORMATION);
        notification.addAction(NotificationAction.createSimpleExpiring("Reload Project", () ->
                ProjectManager.getInstance().reloadProject(project)));
        notification.notify(project);
    }

    private static void NotifyOpenAndroidProject(Project project, Path android_gradle) {
        var notification = NotificationGroupManager.getInstance().getNotificationGroup("HuxerUI").createNotification(
                "HuxerUI Android project detected",
                "Link or open platform/android in Android Studio for Gradle sync, NDK C++ indexing, and native Android debugging.",
                NotificationType.INFORMATION);
        notification.addAction(NotificationAction.createSimpleExpiring("Open Android Project", () ->
                ProjectUtil.openOrImport(android_gradle, project, false)));
        notification.notify(project);
    }

    private static void InstallImportListener(Project project) {
        if (Boolean.TRUE.equals(project.getUserData(import_listener_installed))) {
            return;
        }
        project.putUserData(import_listener_installed, Boolean.TRUE);
        project.getMessageBus().connect(project).subscribe(ProjectDataImportListener.TOPIC,
                new ProjectDataImportListener() {
                    @Override
                    public void onImportFinished(@Nullable String projectPath) {
                        ScheduleReconcileRunConfigurations(project);
                    }

                    @Override
                    public void onFinalTasksFinished(@Nullable String projectPath) {
                        ScheduleReconcileRunConfigurations(project);
                    }

                    @Override
                    public void onImportFailed(@Nullable String projectPath) {
                        ScheduleReconcileRunConfigurations(project);
                    }
                });
    }

    private static void ScheduleReconcileRunConfigurations(Project project) {
        ApplicationManager.getApplication().invokeLater(() -> {
            if (!project.isDisposed()) {
                ReconcileAndroidRunConfigurations(project);
            }
        });
    }

    /**
     * Repairs an Android Studio {@code app} run configuration that has {@code <no module>} by
     * binding it to a valid Android application module when available, or removes the empty broken
     * placeholder and hands toolbar selection back to HuxerUI's run target when no valid Android
     * app module exists.
     */
    static void ReconcileAndroidRunConfigurations(Project project) {
        if (project.isDisposed()) {
            return;
        }
        RunManager manager = RunManager.getInstance(project);
        RunnerAndConfigurationSettings selected = manager.getSelectedConfiguration();
        boolean removed_selected = false;
        boolean changed = false;

        for (RunnerAndConfigurationSettings settings : new ArrayList<>(manager.getAllSettings())) {
            RunConfiguration config = settings.getConfiguration();
            if (!android_run_configuration_type_id.equals(config.getType().getId())) {
                continue;
            }
            if (AssignedModule(config) != null) {
                continue;
            }
            Module chosen = PickAndroidAppModule(ValidAndroidAppModules(config));
            if (chosen != null && TryAssignModule(config, chosen)) {
                changed = true;
            } else {
                if (settings.equals(selected)) {
                    removed_selected = true;
                }
                manager.removeConfiguration(settings);
                changed = true;
            }
        }

        if (removed_selected || changed) {
            HuxerUIProjectService service = HuxerUIProjectService.Get(project);
            if (service != null && service.IsProject()) {
                DeviceSelectorAction.SyncRunConfigurations(project, service.Devices());
            }
        }
    }

    private static @Nullable Module AssignedModule(RunConfiguration config) {
        try {
            Object config_module = config.getClass().getMethod("getConfigurationModule").invoke(config);
            if (config_module == null) {
                return null;
            }
            Object module = config_module.getClass().getMethod("getModule").invoke(config_module);
            return module instanceof Module resolved ? resolved : null;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static List<Module> ValidAndroidAppModules(RunConfiguration config) {
        List<Module> result = new ArrayList<>();
        try {
            Object raw = config.getClass().getMethod("getValidModules").invoke(config);
            if (!(raw instanceof Collection<?> modules)) {
                return result;
            }
            for (Object item : modules) {
                if (item instanceof Module module && !module.isDisposed() && IsValidForAndroidRunConfig(module)) {
                    result.add(module);
                }
            }
        } catch (Throwable ignored) {
            // Fall through with empty list so broken placeholder is removed cleanly.
        }
        return result;
    }

    private static boolean IsValidForAndroidRunConfig(Module module) {
        try {
            Class<?> util = LoadPluginClass(android_plugin_id, project_system_util_class);
            Method get_module_system = util.getMethod("getModuleSystem", Module.class);
            Object module_system = get_module_system.invoke(null, module);
            if (module_system == null) {
                return false;
            }
            Method is_valid = module_system.getClass().getMethod("isValidForAndroidRunConfiguration");
            return Boolean.TRUE.equals(is_valid.invoke(module_system));
        } catch (Throwable ignored) {
            return true;
        }
    }

    private static boolean TryAssignModule(RunConfiguration config, Module module) {
        try {
            config.getClass().getMethod("setModule", Module.class).invoke(config, module);
            return AssignedModule(config) != null;
        } catch (Throwable error) {
            log.warn("Could not assign module " + module.getName() + " to " + config.getName(), error);
            return false;
        }
    }

    static @Nullable Module PickAndroidAppModule(List<Module> modules) {
        if (modules.isEmpty()) {
            return null;
        }
        for (Module module : modules) {
            String name = module.getName();
            if (name.equals("app") || name.endsWith(".app")) {
                return module;
            }
        }
        return modules.getFirst();
    }

    private static String XmlEscape(String value) {
        return value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }
}
