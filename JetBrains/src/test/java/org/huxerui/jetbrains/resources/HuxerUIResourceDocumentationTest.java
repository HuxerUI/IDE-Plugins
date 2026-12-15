package org.huxerui.jetbrains.resources;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

final class HuxerUIResourceDocumentationTest {
    @Test
    void rendersAtTheRequestedSizeAndPreservesTransparency() {
        String svg = """
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 16">
                  <rect width="16" height="16" fill="#22aa44"/>
                </svg>
                """;
        for (int limit : new int[]{16, 240}) {
            var input = new ByteArrayInputStream(svg.getBytes(StandardCharsets.UTF_8));
            var image = HuxerUIResourceDocumentation.SvgPreview(input, limit);
            assertNotNull(image);
            assertEquals(limit, image.getWidth());
            assertEquals(limit / 2, image.getHeight());
            assertEquals(0xff22aa44, image.getRGB(limit / 4, limit / 4));
            assertEquals(0, image.getRGB(limit - 1, limit / 4));
        }
    }

    @Test
    void readsEditedSvgContentsAtTheSamePath(@TempDir Path directory) throws IOException {
        Path file = directory.resolve("logo.svg");
        for (String color : new String[]{"ff0000", "0000ff"}) {
            Files.writeString(file, """
                    <svg xmlns="http://www.w3.org/2000/svg" width="512" height="1024" viewBox="0 0 8 16">
                      <rect width="8" height="16" fill="#%s"/>
                    </svg>
                    """.formatted(color));
            try (var input = Files.newInputStream(file)) {
                var image = HuxerUIResourceDocumentation.SvgPreview(input, 16);
                assertNotNull(image);
                assertEquals(8, image.getWidth());
                assertEquals(16, image.getHeight());
                assertEquals(0xff000000 | Integer.parseInt(color, 16), image.getRGB(4, 8));
            }
        }
    }
}
