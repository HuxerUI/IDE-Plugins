package org.huxerui.jetbrains.project;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

final class HuxerUIProjectServiceTest {
    @Test
    void recognizesApplicationsFromTheirCMakeCommand(@TempDir Path root) throws Exception {
        WriteCMake(root, "huxerui_add_app(sample SOURCES src/custom.cpp)\n");

        var model = HuxerUIProjectModel.Read(root);
        assertEquals("sample", model.application().name());
        assertEquals(root, model.application().root());
    }

    @Test
    void recognizesLibrariesAndResolvesTheirPreviewApplication(@TempDir Path root) throws Exception {
        WriteCMake(root, "HUXERUI_ADD_LIBRARY(camera SOURCES src/camera.cpp)\n");
        Path preview = root.resolve("examples/preview");
        WriteCMake(preview, "huxerui_add_app(camera_preview SOURCES src/preview.cpp)\n");

        var model = HuxerUIProjectModel.Read(root);
        assertTrue(model.primary().library());
        assertEquals(preview, model.application().root());
        assertTrue(model.IsExample(preview.resolve("src/preview.cpp")));
        assertFalse(model.IsExample(root.resolve("src/camera.cpp")));
    }

    @Test
    void recognizesLibrariesEvenBeforeTheyHaveAPreviewShell(@TempDir Path root) throws Exception {
        WriteCMake(root, "huxerui_add_library(camera)\n");

        var model = HuxerUIProjectModel.Read(root);
        assertTrue(model.primary().library());
        assertNull(model.application());
    }

    @Test
    void recognizesMcppSourceDependencies(@TempDir Path root) throws Exception {
        Path mcpp = Files.createDirectory(root.resolve("mcpp"));
        Files.writeString(mcpp.resolve("mcpp.toml"), """
                [dependencies]
                huxerui = { path = "/source/HuxerUI" }
                [targets.camera]
                kind = "bin"
                """);
        assertTrue(HuxerUIProjectModel.Read(mcpp).runnable_mcpp());
    }

    @Test
    void ignoresCommandNamesInCommentsAndCMakeStrings(@TempDir Path root) throws Exception {
        WriteCMake(root, """
                # huxerui_add_app(commented)
                set(TEXT "huxerui_add_library(quoted)")
                #[=[ huxerui_add_app(bracket_comment) ]=]
                set(BRACKET [=[huxerui_add_library(bracket_argument)]=])
                """);

        assertNull(HuxerUIProjectModel.Read(root).primary());
    }

    @Test
    void readsLiteralResourceConfigurationFromTheHuxerUITarget(@TempDir Path root) throws Exception {
        WriteCMake(root, """
                #[=[ huxerui_add_app(fake RESOURCES wrong RESOURCE_NAMESPACE wrong) ]=]
                huxerui_add_library(widgets
                    SOURCES ${LIBRARY_SOURCE_FILES}
                    RESOURCES # Keep the default images and strings together.
                        [=[shared resources]=]
                    RESOURCE_NAMESPACE "widgets"
                )
                """);

        assertEquals(new HuxerUIProjectModel.ResourceConfig(root.resolve("shared resources"), "widgets"),
                HuxerUIProjectModel.Read(root).primary().resources());
        WriteCMake(root, "huxerui_add_app(widgets RESOURCES \"\u0024{DIRECTORY}\" RESOURCE_NAMESPACE app)");
        assertNull(HuxerUIProjectModel.Read(root).primary().resources());
    }

    @Test
    void doesNotUseGeneratedCachesOrLookalikeDirectoriesForRecognition(@TempDir Path root) throws Exception {
        Files.createDirectories(root.resolve(".huxerui/build"));
        Files.createDirectories(root.resolve("src"));
        Files.createDirectories(root.resolve("platform/linux"));
        Files.createDirectories(root.resolve("resources"));
        WriteCMake(root, "add_executable(sample src/app.cpp)\n");

        assertNull(HuxerUIProjectModel.Read(root).primary());
        assertNull(HuxerUIProjectModel.Read(root).application());
        assertTrue(Files.isDirectory(root.resolve(".huxerui")));
    }

    private static void WriteCMake(Path root, String content) throws Exception {
        Files.createDirectories(root);
        Files.writeString(root.resolve("CMakeLists.txt"), content);
    }

    @Test
    void separatesTheApplicationAndLibraryNamespaces(@TempDir Path root) throws Exception {
        Path example = root.resolve("examples/preview");
        WriteCMake(root, "huxerui_add_library(widgets RESOURCES assets RESOURCE_NAMESPACE widgets)");
        WriteCMake(example, "huxerui_add_app(sample RESOURCES res RESOURCE_NAMESPACE app)");
        Files.createDirectories(example.resolve("platform/windows"));
        var model = HuxerUIProjectModel.Read(root);
        var file = example.resolve("src/app.cpp");
        assertEquals(List.of("windows"), model.platforms());
        assertEquals(root.resolve("assets"), model.ResourcesFor(file, "widgets").getFirst().directory());
        assertEquals(example.resolve("res"), model.ResourcesFor(file, "app").getFirst().directory());
        assertEquals("app", model.ResourcesFor(file, "").getFirst().namespace());
        assertTrue(model.ResourcesFor(file, "unknown").isEmpty());
        assertTrue(model.ResourcesFor(root.resolve("src/library.cpp"), "app").isEmpty());
    }

    @Test
    void watchesProjectInputsWithoutInvalidatingOnBuildOutputs(@TempDir Path root) {
        assertTrue(HuxerUIProjectModel.AffectsModel(root, root.resolve("examples/preview/platform/android")));
        assertTrue(HuxerUIProjectModel.AffectsModel(root, root.resolve("CMakeLists.txt")));
        assertFalse(HuxerUIProjectModel.AffectsModel(root, root.resolve("platform/android/app/build/output.apk")));
        assertFalse(HuxerUIProjectModel.AffectsModel(root, root.resolve("src/app.cpp")));
    }

    @Test
    void resolvesHuxerUIAppRootWhenOpenedOnPlatformAndroid(@TempDir Path root) throws Exception {
        WriteCMake(root, "project(Demo)\nhuxerui_add_app(demo RESOURCES resources RESOURCE_NAMESPACE app)");
        Path android = root.resolve("platform/android");
        Files.createDirectories(android);
        Files.writeString(android.resolve("settings.gradle.kts"), "rootProject.name = \"demo\"");

        var from_android = HuxerUIProjectModel.Read(android);
        assertEquals(root.toAbsolutePath().normalize(), from_android.root());
        assertNotNull(from_android.application());
        assertEquals("demo", from_android.application().name());
        assertEquals(android.toAbsolutePath().normalize(), from_android.AndroidGradleRoot());
    }

    @Test
    void resolvesHuxerUILibraryRootWhenOpenedOnPreviewPlatformAndroid(@TempDir Path root) throws Exception {
        Path example = root.resolve("examples/preview");
        WriteCMake(root, "huxerui_add_library(widgets RESOURCES assets RESOURCE_NAMESPACE widgets)");
        WriteCMake(example, "huxerui_add_app(sample RESOURCES res RESOURCE_NAMESPACE app)");
        Path android = example.resolve("platform/android");
        Files.createDirectories(android);
        Files.writeString(android.resolve("settings.gradle"), "rootProject.name = 'sample'");

        var from_android = HuxerUIProjectModel.Read(android);
        assertEquals(root.toAbsolutePath().normalize(), from_android.root());
        assertNotNull(from_android.primary());
        assertTrue(from_android.primary().library());
        assertNotNull(from_android.application());
        assertEquals("sample", from_android.application().name());
        assertEquals(android.toAbsolutePath().normalize(), from_android.AndroidGradleRoot());
    }
}
