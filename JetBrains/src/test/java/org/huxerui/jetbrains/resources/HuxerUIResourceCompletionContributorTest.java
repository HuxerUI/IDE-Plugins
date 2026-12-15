package org.huxerui.jetbrains.resources;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

final class HuxerUIResourceCompletionContributorTest {
    @Test
    void findsQualifiedResourceCompletionPrefixes() {
        String empty = "Text(app::strings::);";
        String partial = "UseVectorImage(app::images::brand);";

        assertEquals(
                new ResourceReference("app", "strings", ""),
                ResourceReference.Prefix(empty, empty.indexOf(')')));
        assertEquals(
                new ResourceReference("app", "images", "brand"),
                ResourceReference.Prefix(partial, partial.indexOf(')')));
    }

    @Test
    void ignoresNonResourceScopes() {
        String source = "std::vector::";

        assertNull(ResourceReference.Prefix(source, source.length()));
    }

    @Test
    void requiresAnIdentifierBoundaryAndSupportsFormattedScopes() {
        String unrelated = "myimages::lo";
        assertNull(ResourceReference.Prefix(unrelated, unrelated.length()));
        String text = "Text( ::app :: strings :: wel )";
        assertEquals(new ResourceReference("app", "strings", "wel"),
                ResourceReference.Prefix(text, text.indexOf("wel") + 3));
        assertEquals(new ResourceReference("app", "strings", "wel"),
                ResourceReference.At(text, text.indexOf("wel") + 1));
        String nested = "other::lib::images::";
        assertEquals("other::lib", ResourceReference.Prefix(nested, nested.length()).namespace());
    }

    @Test
    void rejectsCommentsAndQuotedReferences() {
        for (String text : List.of("// app::strings::title", "\"app::strings::title")) {
            assertNull(ResourceReference.Prefix(text, text.length()));
            assertNull(ResourceReference.At(text, text.length() - 2));
        }
        String code = "Log(\"https://example.org\"); Text(app::strings::title";
        assertEquals(new ResourceReference("app", "strings", "title"), ResourceReference.Prefix(code, code.length()));
    }
}
