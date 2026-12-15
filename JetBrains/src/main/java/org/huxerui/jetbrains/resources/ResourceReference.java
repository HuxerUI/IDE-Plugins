package org.huxerui.jetbrains.resources;

import com.intellij.psi.PsiComment;
import com.intellij.psi.PsiElement;
import com.intellij.psi.PsiLanguageInjectionHost;
import com.intellij.psi.util.PsiTreeUtil;
import org.jetbrains.annotations.Nullable;

import java.util.regex.Pattern;

record ResourceReference(String namespace, String kind, String identifier) {
    private static final Pattern prefix = Pattern.compile(
            "(?<![\\w:])(?:::)?((?:[a-zA-Z_]\\w*\\s*::\\s*)*)(images|strings|raw)\\s*::\\s*([a-zA-Z_]\\w*)?\\z");

    static boolean IsCode(@Nullable PsiElement element) {
        return element != null && PsiTreeUtil.getParentOfType(element, PsiComment.class, false) == null
                && PsiTreeUtil.getParentOfType(element, PsiLanguageInjectionHost.class, false) == null;
    }

    static @Nullable ResourceReference Prefix(CharSequence text, int offset) {
        if (offset < 0 || offset > text.length()) {
            return null;
        }
        var matcher = prefix.matcher(text).region(Math.max(0, offset - 512), offset).useTransparentBounds(true);
        if (!matcher.find() || InCommentOrString(text, matcher.start())) {
            return null;
        }
        String namespace = matcher.group(1).replaceAll("\\s+", "");
        return new ResourceReference(namespace.isEmpty() ? "" : namespace.substring(0, namespace.length() - 2),
                matcher.group(2), matcher.group(3) == null ? "" : matcher.group(3));
    }

    // An incomplete expression in a Nova editor can still be a plain token before PSI catches up.
    private static boolean InCommentOrString(CharSequence text, int offset) {
        int start = offset;
        while (start > 0 && text.charAt(start - 1) != '\n') {
            --start;
        }
        char quote = 0;
        for (int i = start; i < offset; ++i) {
            char ch = text.charAt(i);
            if (quote != 0) {
                if (ch == '\\') {
                    ++i;
                } else if (ch == quote) {
                    quote = 0;
                }
            } else if (ch == '"' || ch == '\'' && (i == start || !Character.isLetterOrDigit(text.charAt(i - 1)))) {
                quote = ch;
            } else if (ch == '/' && i + 1 < offset && text.charAt(i + 1) == '/') {
                return true;
            }
        }
        return quote != 0;
    }

    static @Nullable ResourceReference At(CharSequence text, int offset) {
        if (offset < 0 || offset > text.length()) {
            return null;
        }
        int end = offset;
        while (end < text.length() && Character.isJavaIdentifierPart(text.charAt(end))) {
            ++end;
        }
        var result = Prefix(text, end);
        return result == null || result.identifier().isEmpty() || offset < end - result.identifier().length()
                ? null : result;
    }
}
