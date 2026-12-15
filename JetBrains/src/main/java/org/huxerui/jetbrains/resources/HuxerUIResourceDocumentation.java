package org.huxerui.jetbrains.resources;

import com.github.weisj.jsvg.parser.LoaderContext;
import com.github.weisj.jsvg.parser.SVGLoader;
import com.github.weisj.jsvg.parser.resources.ResourcePolicy;
import com.github.weisj.jsvg.view.ViewBox;
import com.intellij.codeInsight.lookup.LookupElement;
import com.intellij.codeInsight.lookup.LookupElementPresentation;
import com.intellij.codeInsight.lookup.LookupElementRenderer;
import com.intellij.lang.documentation.AbstractDocumentationProvider;
import com.intellij.openapi.editor.Editor;
import com.intellij.openapi.util.text.StringUtil;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.psi.PsiElement;
import com.intellij.psi.PsiFile;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Base64;
import javax.imageio.ImageIO;
import javax.swing.ImageIcon;

public final class HuxerUIResourceDocumentation extends AbstractDocumentationProvider {
    @Override
    public @Nullable PsiElement getCustomDocumentationElement(Editor editor, PsiFile file, PsiElement context, int offset) {
        return editor == null ? null : HuxerUIResourceGotoHandler.FindTarget(file, editor, offset);
    }

    @Override
    public @Nullable String generateDoc(PsiElement element, @Nullable PsiElement original) {
        if (!(element instanceof HuxerUIResourceNavigationElement resource)) {
            return null;
        }
        var entry = resource.entry_;
        String detail = StringUtil.escapeXmlEntities(entry.value());
        if (entry.file().getFileType().isBinary() || "svg".equalsIgnoreCase(entry.file().getExtension())) {
            var image = ImagePreview(entry.file(), 240);
            if (image != null) {
                try (var bytes = new ByteArrayOutputStream()) {
                    ImageIO.write(image, "png", bytes);
                    detail = "<img src=\"data:image/png;base64," + Base64.getEncoder().encodeToString(bytes.toByteArray())
                            + "\">";
                } catch (IOException ignored) {
                    // The file location is still useful without a thumbnail.
                }
            }
        }
        return "<div class='definition'><code>" + StringUtil.escapeXmlEntities(entry.identifier()) + "</code></div>"
                + "<div class='content'>" + detail + "</div><div class='bottom'>"
                + StringUtil.escapeXmlEntities(entry.file().getPresentableUrl()) + "</div>";
    }

    static LookupElementRenderer<LookupElement> Thumbnail(HuxerUIResourceIndex.Entry entry) {
        return new LookupElementRenderer<>() {
            @Override
            public void renderElement(@NotNull LookupElement item, @NotNull LookupElementPresentation presentation) {
                presentation.setItemText(entry.identifier());
                presentation.setTypeText("HuxerUI images");
                var image = ImagePreview(entry.file(), 16);
                if (image != null) {
                    presentation.setIcon(new ImageIcon(image));
                }
            }
        };
    }

    private static @Nullable BufferedImage ImagePreview(VirtualFile file, int limit) {
        if (!file.isValid() || file.getLength() > 8 * 1024 * 1024) {
            return null;
        }
        try (var stream = file.getInputStream()) {
            if ("svg".equalsIgnoreCase(file.getExtension())) {
                return SvgPreview(stream, limit);
            }
            BufferedImage source;
            try (var data = ImageIO.createImageInputStream(stream)) {
                var readers = ImageIO.getImageReaders(data);
                if (!readers.hasNext()) {
                    return null;
                }
                var reader = readers.next();
                try {
                    reader.setInput(data);
                    int max = Math.max(reader.getWidth(0), reader.getHeight(0));
                    int step = Math.max(1, max / limit);
                    var params = reader.getDefaultReadParam();
                    params.setSourceSubsampling(step, step, 0, 0);
                    source = reader.read(0, params);
                } finally {
                    reader.dispose();
                }
            }
            int width = source.getWidth();
            int height = source.getHeight();
            double scale = Math.min(1, (double) limit / Math.max(width, height));
            var result = new BufferedImage(Math.max(1, (int) (width * scale)),
                    Math.max(1, (int) (height * scale)), BufferedImage.TYPE_INT_ARGB);
            var graphics = result.createGraphics();
            try {
                graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
                graphics.drawImage(source, 0, 0, result.getWidth(), result.getHeight(), null);
            } finally {
                graphics.dispose();
            }
            return result;
        } catch (IOException | IllegalArgumentException ignored) {
            return null;
        }
    }

    static @Nullable BufferedImage SvgPreview(InputStream stream, int limit) {
        var context = LoaderContext.builder().externalResourcePolicy(ResourcePolicy.DENY_EXTERNAL).build();
        var document = new SVGLoader().load(stream, null, context);
        if (document == null) {
            return null;
        }
        var size = document.size();
        float longest = Math.max(size.width, size.height);
        if (size.width <= 0 || size.height <= 0 || !Float.isFinite(longest)) {
            return null;
        }
        int width = Math.max(1, Math.round(size.width / longest * limit));
        int height = Math.max(1, Math.round(size.height / longest * limit));
        var result = new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB);
        var graphics = result.createGraphics();
        try {
            graphics.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            document.render(null, graphics, new ViewBox(width, height));
        } finally {
            graphics.dispose();
        }
        return result;
    }
}
