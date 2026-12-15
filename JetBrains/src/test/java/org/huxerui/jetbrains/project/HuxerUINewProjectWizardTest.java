package org.huxerui.jetbrains.project;

import org.huxerui.jetbrains.cli.HuxerUICommand;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

final class HuxerUINewProjectWizardTest {
    @Test
    void registersGeneratorExtensionsInOptionalIdeDescriptors() throws Exception {
        String plugin_xml = ReadResource("/META-INF/plugin.xml");
        assertTrue(plugin_xml.contains("<depends>com.intellij.modules.platform</depends>"));
        assertTrue(plugin_xml.contains("optional=\"true\" config-file=\"huxerui-clion.xml\">com.intellij.modules.clion</depends>"));
        assertTrue(plugin_xml.contains("optional=\"true\" config-file=\"huxerui-cmake.xml\">com.intellij.cmake</depends>"));
        assertTrue(plugin_xml.contains("optional=\"true\" config-file=\"huxerui-android-studio.xml\">org.jetbrains.android</depends>"));
        assertFalse(plugin_xml.contains("<depends>com.intellij.modules.clion</depends>"));
        assertFalse(plugin_xml.contains("<depends>com.intellij.cmake</depends>"));
        assertFalse(plugin_xml.contains("<newProjectWizard.generator"));

        String clion_xml = ReadResource("/META-INF/huxerui-clion.xml");
        assertTrue(clion_xml.contains(
                "implementation=\"org.huxerui.jetbrains.project.HuxerUIAppProjectGenerator\""));
        assertTrue(clion_xml.contains(
                "implementation=\"org.huxerui.jetbrains.project.HuxerUILibraryProjectGenerator\""));

        String cmake_xml = ReadResource("/META-INF/huxerui-cmake.xml");
        assertTrue(cmake_xml.contains(
                "implementation=\"org.huxerui.jetbrains.project.ClionCMakeHostIntegration\""));

        String android_studio_xml = ReadResource("/META-INF/huxerui-android-studio.xml");
        assertTrue(android_studio_xml.contains(
                "implementation=\"org.huxerui.jetbrains.project.AndroidStudioHostIntegration\""));
        assertTrue(android_studio_xml.contains(
                "class=\"org.huxerui.jetbrains.project.HuxerUINewProjectAction\""));
        assertTrue(android_studio_xml.contains("group-id=\"WelcomeScreen.QuickStart\""));
    }

    private String ReadResource(String path) throws Exception {
        try (InputStream stream = getClass().getResourceAsStream(path)) {
            assertNotNull(stream, "Missing descriptor " + path);
            return new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    @Test
    void exposesEveryProjectPlatform() {
        assertTrue(HuxerUIProjectService.all_platforms.contains("linux"));
        assertTrue(HuxerUIProjectService.all_platforms.contains("web"));
    }

    @Test
    void createsImmediateRunTargetsForEveryLocallyRunnablePlatform() {
        var devices = HuxerUIProjectService.ImmediateRunDevices(List.of("linux", "web", "android"), "linux");

        assertEquals(2, devices.size());
        assertEquals("linux", devices.get(0).platform());
        assertEquals("web", devices.get(1).platform());
    }

    @Test
    void usesTheNoninteractiveSdkCreateContract() {
        assertEquals(List.of("create", "app", "Example", "--build-system", "cmake", "--yes",
                        "--id", "org.example.app", "--platform", "windows,android"),
                HuxerUICommand.CreateArguments(true, "Example", "cmake",
                        "org.example.app", List.of("windows", "android"), ""));
        assertEquals(List.of("create", "app", "Example", "--build-system", "cmake", "--agent", "none", "--yes",
                        "--id", "org.example.app", "--platform", "windows,android"),
                HuxerUICommand.CreateArguments(true, "Example", "cmake",
                        "org.example.app", List.of("windows", "android"), "", false));
        assertEquals(List.of("create", "app", "Demo", "--build-system", "mcpp", "--yes",
                        "--template", "navigation"),
                HuxerUICommand.CreateArguments(true, "Demo", "mcpp", "", List.of(), "navigation"));
        for (var system : List.of("cmake", "mcpp")) {
            assertEquals(List.of("create", "library", "Charts", "--build-system", system, "--yes"),
                    HuxerUICommand.CreateArguments(false, "Charts", system, "", List.of(), "app"));
        }
    }

    @Test
    void marksWebReadyOnlyAfterCheckingItsToolchain() {
        assertFalse(HuxerUIProjectService.ImmediateRunDevices(List.of("web"), "windows").getFirst().IsReady());
        String plan = """
                {"targets":[{"platform":"web","ready":false}]}
                """;
        assertFalse(HuxerUIProjectService.WebDevice(plan).IsReady());
        assertTrue(HuxerUIProjectService.WebDevice(plan.replace("false", "true")).IsReady());
    }

    @Test
    void writesIdeaGradleAndProjectSystemFilesForNewAndroidStudioProjects(@TempDir Path temp) throws Exception {
        Path android_root = temp.resolve("platform/android");
        Files.createDirectories(android_root);

        AndroidStudioHostIntegration.WriteIdeaGradleProjectFiles(temp, android_root);

        Path gradle_xml = temp.resolve(".idea/gradle.xml");
        Path system_xml = temp.resolve(".idea/AndroidProjectSystem.xml");
        assertTrue(Files.isRegularFile(gradle_xml));
        assertTrue(Files.isRegularFile(system_xml));

        String gradle = Files.readString(gradle_xml, StandardCharsets.UTF_8);
        assertTrue(gradle.contains("name=\"GradleSettings\""));
        assertTrue(gradle.contains("value=\"$PROJECT_DIR$/platform/android\""));
        assertTrue(gradle.contains("value=\"DEFAULT_WRAPPED\""));

        String system = Files.readString(system_xml, StandardCharsets.UTF_8);
        assertTrue(system.contains("name=\"AndroidProjectSystem\""));
        assertTrue(system.contains("value=\"com.android.tools.idea.GradleProjectSystem\""));

        // Must not overwrite existing user files.
        Files.writeString(gradle_xml, "custom", StandardCharsets.UTF_8);
        AndroidStudioHostIntegration.WriteIdeaGradleProjectFiles(temp, android_root);
        assertEquals("custom", Files.readString(gradle_xml, StandardCharsets.UTF_8));
    }
}
