package org.huxerui.jetbrains.project;

import com.intellij.mock.MockApplication;
import com.intellij.openapi.Disposable;
import com.intellij.openapi.util.Disposer;
import com.jetbrains.cidr.cpp.cmake.CMakeSettings;
import com.jetbrains.cidr.cpp.toolchains.CPPToolSet;
import com.jetbrains.cidr.cpp.toolchains.MSVC;
import org.huxerui.jetbrains.run.HuxerUIDevice;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

final class HuxerUIWindowsToolchainTest {
    private static final Disposable application = Disposer.newDisposable();
    @TempDir Path root;
    private final HuxerUIProjectService.StateData state = new HuxerUIProjectService.StateData();
    private final CMakeSettings.Profile profile = new CMakeSettings.Profile()
            .withName("HuxerUI Windows Debug").withEnabled(true);

    @BeforeAll
    static void setUp() {
        MockApplication.setUp(application);
    }

    @AfterAll
    static void tearDown() {
        Disposer.dispose(application);
    }

    @Test
    void requiresALocalWindowsTarget() {
        assertTrue(HuxerUIWindowsToolchain.Required("windows", List.of("windows", "web")));
        assertFalse(HuxerUIWindowsToolchain.Required("linux", List.of("windows")));
        assertFalse(HuxerUIWindowsToolchain.Required("windows", List.of("android", "web")));
    }

    @Test
    void selectsByCompilerKindAndTargetArchitecture() {
        var msvc = CPPToolSet.Kind.MSVC;
        List<CPPToolSet.Option> x64 = List.of(new MSVC.Arch("amd64"));
        assertFalse(HuxerUIWindowsToolchain.IsMsvcX64(CPPToolSet.Kind.MINGW, List.of(), null));
        assertFalse(HuxerUIWindowsToolchain.IsMsvcX64(msvc, List.of(new MSVC.Arch("amd64_x86")), null));
        assertTrue(HuxerUIWindowsToolchain.IsMsvcX64(msvc, x64, null));
        assertTrue(HuxerUIWindowsToolchain.IsMsvcX64(msvc, x64, "C:\\VS\\bin\\cl.exe"));
        assertFalse(HuxerUIWindowsToolchain.IsMsvcX64(msvc, x64, "C:\\LLVM\\bin\\clang-cl.exe"));
    }

    @Test
    void bindsAnImplicitDefaultAndPreservesAnExplicitMsvcChoice() {
        var names = List.of("Local Build Tools", "Visual Studio");
        assertTrue(HuxerUIWindowsToolchain.NeedsConfiguration(List.of(profile), names, false));
        var bound = HuxerUIWindowsToolchain.Bind(profile, names, root, state);
        assertEquals("Local Build Tools", bound.getToolchainName());
        assertNull(bound.getGenerationDir());
        assertFalse(HuxerUIWindowsToolchain.NeedsConfiguration(List.of(bound), names, false));
        assertTrue(HuxerUIWindowsToolchain.NeedsConfiguration(List.of(bound), List.of("VS"), false));
        var custom = profile.withToolchainName("Visual Studio");
        assertEquals("Visual Studio", HuxerUIWindowsToolchain.Bind(custom, names, root, state).getToolchainName());
    }

    @Test
    void isolatesAPreviousMinGWCacheAndKeepsCustomDirectories() throws IOException {
        Path cache = Files.createDirectory(root.resolve("cmake-build-huxerui-windows-debug")).resolve("CMakeCache.txt");
        String old_compiler = "CMAKE_CXX_COMPILER:FILEPATH=D:/mingw64/bin/c++.exe";
        Files.writeString(cache, old_compiler);
        var names = List.of("Visual Studio");
        var bound = HuxerUIWindowsToolchain.Bind(profile, names, root, state);
        assertEquals("Visual Studio", bound.getToolchainName());
        assertEquals(root.resolve("cmake-build-huxerui-windows-debug-msvc").toFile(), bound.getGenerationDir());
        assertEquals(old_compiler, Files.readString(cache));
        var custom = profile.withGenerationDir(root.resolve("custom").toFile());
        var migrated = HuxerUIWindowsToolchain.Bind(custom.withToolchainName("MinGW"), names, root, state);
        assertEquals(custom.getGenerationDir(), migrated.getGenerationDir());
        assertEquals("Visual Studio", migrated.getToolchainName());
    }

    @Test
    void reusesTheDefaultDirectoryWhenItAlreadyContainsAnMsvcBuild() throws IOException {
        Path cache = Files.createDirectory(root.resolve("cmake-build-huxerui-windows-debug")).resolve("CMakeCache.txt");
        Files.writeString(cache, "CMAKE_CXX_COMPILER:FILEPATH=D:/Visual Studio/bin/Hostx64/x64/cl.exe");
        var bound = HuxerUIWindowsToolchain.Bind(profile, List.of("VS"), root, state);
        assertNull(bound.getGenerationDir());
        assertEquals("VS", bound.getToolchainName());
    }

    @Test
    void reflectsMsvcAvailabilityWithoutChangingOtherTargetsOrTheDiscoveryCache() {
        var windows = new HuxerUIDevice("windows", "local", "This Computer", "ready");
        var web = new HuxerUIDevice("web", "chrome", "Chrome", "ready");
        var discovered = List.of(windows, web);
        var pending = HuxerUIProjectService.RunTargets(discovered, true);
        assertFalse(pending.getFirst().IsReady());
        assertSame(web, pending.getLast());
        assertTrue(HuxerUIProjectService.RunTargets(discovered, false).getFirst().IsReady());
    }

    @Test
    void onlyRestoresProfilesDisabledByThePlugin() {
        var web = profile.withName("HuxerUI Web Debug");
        assertSame(web, HuxerUIWindowsToolchain.Bind(web, List.of(), root, state));
        var disabled = profile.withEnabled(false);
        assertSame(disabled, HuxerUIWindowsToolchain.Bind(disabled, List.of(), root, state));
        assertFalse(state.windows_waiting_for_msvc);
        var pending = HuxerUIWindowsToolchain.Bind(profile, List.of(), root, state);
        assertFalse(pending.getEnabled());
        assertTrue(state.windows_waiting_for_msvc);
        assertFalse(HuxerUIWindowsToolchain.NeedsConfiguration(List.of(pending), List.of(), true));
        assertTrue(HuxerUIWindowsToolchain.NeedsConfiguration(List.of(pending), List.of("VS"), true));
        var restored = HuxerUIWindowsToolchain.Bind(pending, List.of("VS"), root, state);
        assertTrue(restored.getEnabled());
        assertEquals("VS", restored.getToolchainName());
        assertFalse(state.windows_waiting_for_msvc);
    }
}
