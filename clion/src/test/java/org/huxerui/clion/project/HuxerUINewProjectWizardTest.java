package org.huxerui.clion.project;

import org.huxerui.clion.cli.HuxerUICommand;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

final class HuxerUINewProjectWizardTest {
    @Test
    void registersGeneratorExtension() throws Exception {
        try (InputStream stream = getClass().getResourceAsStream("/META-INF/plugin.xml")) {
            assertNotNull(stream);
            String plugin_xml = new String(stream.readAllBytes(), StandardCharsets.UTF_8);
            assertTrue(plugin_xml.contains(
                    "implementation=\"org.huxerui.clion.project.HuxerUIAppProjectGenerator\""));
            assertTrue(plugin_xml.contains(
                    "implementation=\"org.huxerui.clion.project.HuxerUILibraryProjectGenerator\""));
            assertFalse(plugin_xml.contains("<newProjectWizard.generator"));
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
        assertEquals(List.of("create", "app", "Example", "--build-system", "cmake", "--agent", "none", "--yes",
                        "--id", "org.example.app", "--platform", "windows,android"),
                HuxerUICommand.CreateArguments(true, "Example", "cmake",
                        "org.example.app", List.of("windows", "android"), ""));
        assertEquals(List.of("create", "app", "Demo", "--build-system", "mcpp", "--agent", "none", "--yes",
                        "--template", "navigation"),
                HuxerUICommand.CreateArguments(true, "Demo", "mcpp", "", List.of(), "navigation"));
        for (var system : List.of("cmake", "mcpp")) {
            assertEquals(List.of("create", "library", "Charts", "--build-system", system, "--agent", "none", "--yes"),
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
}
