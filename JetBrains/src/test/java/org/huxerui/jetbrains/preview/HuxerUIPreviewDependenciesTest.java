package org.huxerui.jetbrains.preview;

import org.junit.jupiter.api.Test;

import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

final class HuxerUIPreviewDependenciesTest {
    @Test
    void ignoresGeneratedFilesEvenUnderAnExampleApplication() {
        Path root = Path.of("library");
        for (var file : List.of("components/format.cpp", "cmake/config.cmake", "include/app.h",
                "preview/preview.cmake", "examples/preview/resources/strings/default.properties")) {
            assertTrue(HuxerUIPreviewToolWindowFactory.Watches(root, root.resolve(file)), file);
        }
        for (var file : List.of("cmake-build-debug/app.cpp", "examples/preview/.huxerui/build/app.json",
                "examples/preview/dist/windows/app.exe", "examples/preview/platform/android/app/build/out.cpp")) {
            assertFalse(HuxerUIPreviewToolWindowFactory.Watches(root, root.resolve(file)), file);
        }
    }
}
