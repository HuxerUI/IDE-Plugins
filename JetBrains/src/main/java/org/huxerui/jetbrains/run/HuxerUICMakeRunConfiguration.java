package org.huxerui.jetbrains.run;

import com.intellij.execution.RunManager;
import com.intellij.execution.RunnerAndConfigurationSettings;
import com.intellij.openapi.project.Project;
import com.intellij.util.execution.ParametersListUtil;
import com.jetbrains.cidr.cpp.cmake.CMakeSettings;
import com.jetbrains.cidr.cpp.cmake.workspace.CMakeWorkspace;
import com.jetbrains.cidr.cpp.execution.CMakeAppRunConfiguration;
import com.jetbrains.cidr.cpp.execution.CMakeAppRunConfigurationType;
import org.huxerui.jetbrains.cli.HuxerUIBuildOptions;
import org.huxerui.jetbrains.project.HuxerUIProjectModel;
import org.huxerui.jetbrains.project.HuxerUIProjectService;
import org.jdom.Element;
import org.jetbrains.annotations.Nullable;

import java.nio.file.Path;
import java.util.Locale;

public final class HuxerUICMakeRunConfiguration {
    private HuxerUICMakeRunConfiguration() {}

    public static @Nullable RunnerAndConfigurationSettings Ensure(
            RunManager manager,
            Project project,
            HuxerUIDevice device
    ) {
        if (!device.id().equals("local") || !device.platform().equals(HuxerUIProjectService.HostPlatformId())) {
            return null;
        }
        CMakeIdentity identity = Resolve(project);
        if (identity == null) {
            return null;
        }

        String name = DeviceSelectorAction.ConfigurationName(device);
        RunnerAndConfigurationSettings existing = manager.getAllSettings().stream()
                .filter(item -> item.getConfiguration() instanceof CMakeAppRunConfiguration configuration
                        && (item.getName().equals(name) && HasTarget(configuration, identity)
                            || Matches(configuration, identity)))
                .findFirst()
                .orElse(null);
        if (existing != null) {
            var configuration = (CMakeAppRunConfiguration) existing.getConfiguration();
            if (existing.getName().equals(name) && identity.target().equals(configuration.getExplicitBuildTargetName())
                    && Configure(configuration, identity, null)) {
                manager.addConfiguration(existing);
            }
            return existing;
        }

        RunnerAndConfigurationSettings created = manager.createConfiguration(
                manager.suggestUniqueName(name, CMakeAppRunConfigurationType.getInstance()),
                CMakeAppRunConfigurationType.getInstance().getFactory());
        if (!Configure((CMakeAppRunConfiguration) created.getConfiguration(), identity, name + " Debug")) {
            return null;
        }
        manager.addConfiguration(created);
        return created;
    }

    static @Nullable CMakeIdentity ParseCMakeIdentity(String cmake) {
        return Identity(HuxerUIProjectModel.ParseTarget(Path.of("."), cmake));
    }

    private static @Nullable CMakeIdentity Identity(@Nullable HuxerUIProjectModel.Target target) {
        return target == null || target.library() || target.name().isEmpty() || target.project().isEmpty()
                ? null : new CMakeIdentity(target.project(), target.name());
    }

    private static @Nullable CMakeIdentity Resolve(Project project) {
        var app = HuxerUIProjectService.Get(project).Model().application();
        if (app == null) {
            return null;
        }
        var candidates = CMakeWorkspace.getInstance(project).getModelTargets().stream()
                .filter(target -> target.isExecutable()
                        && (app.project().isEmpty() || app.project().equals(target.getProjectName()))
                        && (app.name().isEmpty() || app.name().equals(target.getName())))
                .map(target -> new CMakeIdentity(target.getProjectName(), target.getName())).distinct().toList();
        return candidates.size() == 1 ? candidates.getFirst() : Identity(app);
    }

    public static boolean IsApplication(Project project, CMakeAppRunConfiguration configuration) {
        var identity = Resolve(project);
        return identity != null && HasTarget(configuration, identity);
    }

    private static boolean Matches(CMakeAppRunConfiguration configuration, CMakeIdentity identity) {
        var target = configuration.getCMakeTarget();
        return target != null && identity.target().equals(target.getName())
                && identity.project().equals(target.getProjectName());
    }

    private static boolean HasTarget(CMakeAppRunConfiguration configuration, CMakeIdentity identity) {
        if (Matches(configuration, identity)) {
            return true;
        }
        try {
            var state = new Element("configuration");
            configuration.writeExternal(state);
            return identity.project().equals(state.getAttributeValue("RUN_TARGET_PROJECT_NAME"))
                    && identity.target().equals(state.getAttributeValue("RUN_TARGET_NAME"));
        } catch (com.intellij.openapi.util.WriteExternalException ignored) {
            return false;
        }
    }

    public static HuxerUIBuildOptions WatchOptions(Project project) {
        var selected = CMakeAppRunConfiguration.getSelectedBuildProfile(project);
        if (selected != null) {
            for (var profile : CMakeSettings.getInstance(project).getProfiles()) {
                if (profile.getName().equals(selected.getProfileName())) {
                    return WatchOptions(profile.getBuildType(), profile.getGenerationOptions());
                }
            }
        }
        return new HuxerUIBuildOptions("debug");
    }

    static HuxerUIBuildOptions WatchOptions(String type, @Nullable String options) {
        String optimization = "";
        String lto = "";
        for (String option : ParametersListUtil.parse(options == null ? "" : options)) {
            int separator = option.indexOf('=');
            if (separator < 0 || !option.startsWith("-D")) {
                continue;
            }
            String name = option.substring(2, separator).split(":", 2)[0];
            String value = option.substring(separator + 1).toLowerCase(Locale.ROOT);
            if (name.equals("HUXERUI_OPTIMIZATION")) {
                optimization = switch (value) {
                    case "minsize", "size", "default" -> value;
                    default -> "";
                };
            } else if (name.equals("HUXERUI_ENABLE_LTO")) {
                lto = switch (value) {
                    case "on", "true", "1", "yes" -> "on";
                    case "off", "false", "0", "no" -> "off";
                    default -> "";
                };
            }
        }
        return new HuxerUIBuildOptions(CliConfiguration(type), "", optimization, lto);
    }

    static String CliConfiguration(String type) {
        return "Release".equalsIgnoreCase(type) || "RelWithDebInfo".equalsIgnoreCase(type)
                || "MinSizeRel".equalsIgnoreCase(type) ? "release" : "debug";
    }

    private static boolean Configure(CMakeAppRunConfiguration configuration, CMakeIdentity identity,
            @Nullable String new_profile) {
        try {
            Element state = new Element("configuration");
            configuration.writeExternal(state);
            if (new_profile != null) {
                state.setAttribute("CONFIG_NAME", new_profile);
                state.setAttribute("RUN_TARGET_PROJECT_NAME", identity.project());
                state.setAttribute("RUN_TARGET_NAME", identity.target());
            } else if (!identity.project().equals(state.getAttributeValue("RUN_TARGET_PROJECT_NAME"))
                    || !identity.target().equals(state.getAttributeValue("RUN_TARGET_NAME"))) {
                return false;
            }
            state.setAttribute("PROJECT_NAME", identity.project());
            state.setAttribute("TARGET_NAME", identity.target());
            // CLion omits the normal build target when an explicit override is present.
            state.removeAttribute("EXPLICIT_BUILD_TARGET_NAME");
            configuration.readExternal(state);
            return true;
        } catch (com.intellij.openapi.util.InvalidDataException
                 | com.intellij.openapi.util.WriteExternalException ignored) {
            return false;
        }
    }

    record CMakeIdentity(String project, String target) {}
}
