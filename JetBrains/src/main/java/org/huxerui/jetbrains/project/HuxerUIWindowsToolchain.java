package org.huxerui.jetbrains.project;

import com.intellij.util.PathUtil;
import com.intellij.util.system.CpuArch;
import com.jetbrains.cidr.cpp.cmake.CMakeSettings;
import com.jetbrains.cidr.cpp.toolchains.CPPToolSet;
import com.jetbrains.cidr.cpp.toolchains.CPPToolchains;
import com.jetbrains.cidr.cpp.toolchains.MSVC;
import org.jetbrains.annotations.Nullable;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

final class HuxerUIWindowsToolchain {
    private static final String profile_name = HuxerUIDirectoryProjectGenerator.ProfileName("Windows");
    private static final String default_dir = "cmake-build-huxerui-windows-debug";

    private HuxerUIWindowsToolchain() {}

    static boolean Required(String host, List<String> platforms) {
        return host.equals("windows") && platforms.contains("windows");
    }

    static List<String> Available() {
        return CPPToolchains.getInstance().getToolchains().stream()
                .filter(toolchain -> IsMsvcX64(toolchain.getToolSetKind(), toolchain.getToolSetOptions(),
                        toolchain.getCustomCXXCompilerPath()))
                .map(CPPToolchains.Toolchain::getName).toList();
    }

    static boolean IsMsvcX64(CPPToolSet.Kind kind, List<CPPToolSet.Option> options, @Nullable String compiler) {
        if (kind != CPPToolSet.Kind.MSVC) {
            return false;
        }
        if (compiler != null && !compiler.isBlank() && !IsCl(compiler)) {
            return false;
        }
        var arch = MSVC.getOptions(options).getFirst();
        return (arch == null ? MSVC.Arch.getDefault() : arch).getArch().getTarget() == CpuArch.X86_64;
    }

    private static boolean IsCl(String path) {
        String name = PathUtil.getFileName(path);
        return name.equalsIgnoreCase("cl.exe") || name.equalsIgnoreCase("cl");
    }

    static boolean NeedsConfiguration(List<CMakeSettings.Profile> profiles, List<String> toolchains, boolean waiting) {
        var profile = profiles.stream().filter(item -> profile_name.equals(item.getName())).findFirst().orElse(null);
        if (profile == null) {
            return true;
        }
        if (!profile.getEnabled()) {
            return waiting && !toolchains.isEmpty();
        }
        return waiting || !HasMsvc(profile, toolchains);
    }

    private static boolean HasMsvc(CMakeSettings.Profile profile, List<String> toolchains) {
        return profile.getToolchainName() != null && toolchains.contains(profile.getToolchainName());
    }

    static CMakeSettings.Profile Bind(CMakeSettings.Profile profile, List<String> toolchains, Path root,
            HuxerUIProjectService.StateData state) {
        if (!profile_name.equals(profile.getName()) || (!profile.getEnabled() && !state.windows_waiting_for_msvc)) {
            return profile;
        }
        state.windows_waiting_for_msvc = toolchains.isEmpty();
        if (toolchains.isEmpty()) {
            return profile.withEnabled(false);
        }
        profile = profile.withEnabled(true);
        if (HasMsvc(profile, toolchains)) {
            return profile;
        }
        // A previous implicit MinGW selection can leave the compiler pinned in CMakeCache.txt.
        if (profile.getGenerationDir() == null && HasOtherCompiler(root.resolve(default_dir).resolve("CMakeCache.txt"))) {
            profile = profile.withGenerationDir(root.resolve(default_dir + "-msvc").toFile());
        }
        return profile.withToolchainName(toolchains.getFirst());
    }

    private static boolean HasOtherCompiler(Path cache) {
        if (!Files.isRegularFile(cache)) {
            return false;
        }
        try (var lines = Files.newBufferedReader(cache)) {
            for (String line; (line = lines.readLine()) != null;) {
                if (line.startsWith("CMAKE_CXX_COMPILER:") && line.contains("=")) {
                    return !IsCl(line.substring(line.indexOf('=') + 1).strip());
                }
            }
            return false;
        } catch (IOException ignored) {
            // Leave an unreadable cache intact and configure MSVC in a fresh directory.
            return true;
        }
    }
}
