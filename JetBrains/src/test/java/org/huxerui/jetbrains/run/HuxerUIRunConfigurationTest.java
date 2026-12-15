package org.huxerui.jetbrains.run;

import org.huxerui.jetbrains.cli.HuxerUIBuildOptions;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

final class HuxerUIRunConfigurationTest {
    @Test
    void delegatesWebRunToTheCli() {
        assertEquals(
                List.of("run", "web", "--config", "debug"),
                HuxerUIRunConfiguration.BuildRunArguments("web", "chrome", "debug"));
    }

    @Test
    void forwardsPhysicalDeviceIdsOnlyForMobilePlatforms() {
        assertEquals(
                List.of("run", "android", "--config", "release", "--device", "device-1"),
                HuxerUIRunConfiguration.BuildRunArguments("android", "device-1", "release"));
        assertEquals(
                List.of("run", "linux", "--config", "debug"),
                HuxerUIRunConfiguration.BuildRunArguments("linux", "local", "debug"));
    }

    @Test
    void passesWatchAndBuildOptionsToTheSameRunCommand() {
        assertEquals(
                List.of("run", "android", "--config", "debug", "--abi", "x86_64", "--optimization", "size",
                        "--lto", "off", "--device", "emulator-5554", "--watch"),
                HuxerUIRunConfiguration.BuildRunArguments("android", "emulator-5554",
                        new HuxerUIBuildOptions("debug", "x86_64", "size", "off"), true));
    }

    @Test
    void selectsAnAbiFromTheAndroidDeviceOrValidatesAnExplicitChoice() {
        var emulator = new HuxerUIDevice("android", "emulator-5554", "Pixel", "ready", List.of("x86_64"));
        assertEquals("x86_64", HuxerUIRunConfiguration.MatchAndroidAbi(
                new HuxerUIBuildOptions("debug"), emulator).abis());
        assertThrows(IllegalArgumentException.class, () -> HuxerUIRunConfiguration.MatchAndroidAbi(
                new HuxerUIBuildOptions("debug", "arm64-v8a", "", ""), emulator));
        var multi_abi = new HuxerUIBuildOptions("debug", "arm64-v8a,x86_64", "", "");
        assertEquals("x86_64", HuxerUIRunConfiguration.PreferredAndroidAbi(multi_abi, emulator));
        assertEquals(multi_abi, HuxerUIRunConfiguration.MatchAndroidAbi(multi_abi, emulator));
    }

    @Test
    void givesEveryRunTargetAnIndependentName() {
        assertEquals(
                "HuxerUI Linux",
                DeviceSelectorAction.ConfigurationName(new HuxerUIDevice(
                        "linux", "local", "This Computer", "ready")));
        assertEquals(
                "HuxerUI Web",
                DeviceSelectorAction.ConfigurationName(new HuxerUIDevice(
                        "web", "chrome", "Chrome", "ready")));
        assertEquals(
                "HuxerUI Android — Pixel 9",
                DeviceSelectorAction.ConfigurationName(new HuxerUIDevice(
                        "android", "emulator-5554", "Pixel 9", "ready")));
    }

    @Test
    void readsTheNativeCMakeApplicationIdentity() {
        assertEquals(
                new HuxerUICMakeRunConfiguration.CMakeIdentity("sample", "sample_app"),
                HuxerUICMakeRunConfiguration.ParseCMakeIdentity("""
                        project(sample VERSION 1.0 LANGUAGES CXX)
                        huxerui_add_app(sample_app SOURCES src/app.cpp)
                        """));
        assertNull(HuxerUICMakeRunConfiguration.ParseCMakeIdentity("project(sample LANGUAGES CXX)"));
    }

    @Test
    void resolvesQuotedAndProjectRelativeTargetsWithoutMatchingComments() {
        var expected = new HuxerUICMakeRunConfiguration.CMakeIdentity("myapp", "myapp");
        for (String name : List.of("${PROJECT_NAME}", "\"${CMAKE_PROJECT_NAME}\"", "\"myapp\"")) {
            assertEquals(expected, HuxerUICMakeRunConfiguration.ParseCMakeIdentity(
                    "#[[ huxerui_add_app(fake) ]]\nproject(\"myapp\")\nhuxerui_add_app(" + name + " SOURCES a.cpp)"));
        }
        assertNull(HuxerUICMakeRunConfiguration.ParseCMakeIdentity("project(foo)\nhuxerui_add_app(${UNKNOWN})"));
        assertNull(HuxerUICMakeRunConfiguration.ParseCMakeIdentity("project(foo)\nhuxerui_add_library(foo)"));
    }

    @Test
    void usesTheActiveCMakeBuildTypeForWatch() {
        assertEquals("release", HuxerUICMakeRunConfiguration.CliConfiguration("Release"));
        assertEquals("release", HuxerUICMakeRunConfiguration.CliConfiguration("RelWithDebInfo"));
        assertEquals("release", HuxerUICMakeRunConfiguration.CliConfiguration("MinSizeRel"));
        assertEquals("debug", HuxerUICMakeRunConfiguration.CliConfiguration("Debug"));
        assertEquals(new HuxerUIBuildOptions("release", "", "size", "on"),
                HuxerUICMakeRunConfiguration.WatchOptions("Release",
                        "-DHUXERUI_ENABLE_LTO:BOOL=ON -DHUXERUI_OPTIMIZATION=size"));
    }

    @Test
    void neverSilentlySwitchesToAnotherPhone() {
        var first = new HuxerUIDevice("android", "one", "Pixel", "ready");
        var second = new HuxerUIDevice("android", "two", "Pixel", "ready");
        assertEquals(first, DeviceSelectorAction.PreferredDevice(List.of(second, first), first));
        assertNull(DeviceSelectorAction.PreferredDevice(List.of(second), first));
    }
}
