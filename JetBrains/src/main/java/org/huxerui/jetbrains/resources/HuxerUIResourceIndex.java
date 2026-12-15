package org.huxerui.jetbrains.resources;

import com.intellij.openapi.Disposable;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.components.Service;
import com.intellij.openapi.editor.EditorFactory;
import com.intellij.openapi.editor.event.DocumentEvent;
import com.intellij.openapi.editor.event.DocumentListener;
import com.intellij.openapi.fileEditor.FileDocumentManager;
import com.intellij.openapi.progress.ProgressManager;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.LocalFileSystem;
import com.intellij.openapi.vfs.VfsUtilCore;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.openapi.vfs.VirtualFileManager;
import com.intellij.openapi.vfs.newvfs.BulkFileListener;
import com.intellij.openapi.vfs.newvfs.events.VFileEvent;
import org.huxerui.jetbrains.project.HuxerUIProjectService;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.BinaryOperator;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service(Service.Level.PROJECT)
public final class HuxerUIResourceIndex implements Disposable {
    private static final Pattern string_entry = Pattern.compile("(?m)^\\s*([^#=\\r\\n]+?)\\s*=");

    record Entry(String identifier, VirtualFile file, int offset, String value) {}
    record ParsedEntry(String identifier, int offset, String value) {}

    private final Map<Path, Catalog> catalogs_ = new HashMap<>();

    public HuxerUIResourceIndex() {
        ApplicationManager.getApplication().getMessageBus().connect(this).subscribe(VirtualFileManager.VFS_CHANGES,
                new BulkFileListener() {
                    @Override
                    public void after(@NotNull List<? extends @NotNull VFileEvent> events) {
                        events.stream().flatMap(HuxerUIProjectService::ChangedPaths)
                                .forEach(HuxerUIResourceIndex.this::Invalidate);
                    }
                });
        EditorFactory.getInstance().getEventMulticaster().addDocumentListener(new DocumentListener() {
            @Override
            public void documentChanged(@NotNull DocumentEvent event) {
                VirtualFile file = FileDocumentManager.getInstance().getFile(event.getDocument());
                if (file != null && file.isInLocalFileSystem() && file.getName().endsWith(".properties")) {
                    Invalidate(file.toNioPath());
                }
            }
        }, this);
    }

    @Override
    public void dispose() {}

    private synchronized void Invalidate(Path path) {
        catalogs_.entrySet().removeIf(item -> {
            Path root = item.getKey();
            if (root.startsWith(path)) {
                return true;
            }
            if (path.startsWith(root)) {
                var catalog = item.getValue();
                if (catalog.dirty_.contains(path)) {
                    return false;
                }
                if (catalog.files_.remove(path) == null && !Files.isRegularFile(path)) {
                    return true;
                }
                catalog.dirty_.add(path);
            }
            return false;
        });
    }

    static Map<String, Entry> Find(Project project, ResourceReference reference, @Nullable VirtualFile source_file) {
        var model = HuxerUIProjectService.Get(project).Model();
        if (source_file == null || !source_file.isInLocalFileSystem() || model.primary() == null) {
            return Map.of();
        }
        var configs = model.ResourcesFor(source_file.toNioPath(), reference.namespace());
        if (configs.size() != 1) {
            return Map.of();
        }
        Path root = configs.getFirst().directory().resolve(reference.kind());
        return project.getService(HuxerUIResourceIndex.class).Entries(root, reference.kind());
    }

    private synchronized Map<String, Entry> Entries(Path root, String kind) {
        var catalog = catalogs_.get(root);
        if (catalog == null) {
            VirtualFile directory = LocalFileSystem.getInstance().findFileByNioFile(root);
            if (directory == null || !directory.isDirectory()) {
                return Map.of();
            }
            var loaded = new Catalog();
            VfsUtilCore.iterateChildrenRecursively(directory, null, file -> {
                ProgressManager.checkCanceled();
                if (!file.isDirectory()) {
                    loaded.Read(root, kind, file);
                }
                return true;
            });
            catalog = loaded;
            catalogs_.put(root, catalog);
        } else if (catalog.dirty_.isEmpty()) {
            return catalog.entries_;
        }
        for (var path : catalog.dirty_) {
            var file = LocalFileSystem.getInstance().findFileByNioFile(path);
            if (file != null && !file.isDirectory()) {
                catalog.Read(root, kind, file);
            }
        }
        var sorted = new TreeMap<String, Entry>();
        Comparator<Entry> order = Comparator
                .comparingInt((Entry entry) -> NavigationPriority(kind, entry.file().getName()))
                .thenComparing(entry -> entry.file().getPath());
        for (var entries : catalog.files_.values()) {
            for (var entry : entries) {
                sorted.merge(entry.identifier(), entry, BinaryOperator.minBy(order));
            }
        }
        catalog.entries_ = Collections.unmodifiableMap(sorted);
        catalog.dirty_.clear();
        return catalog.entries_;
    }

    private static final class Catalog {
        final Map<Path, List<Entry>> files_ = new HashMap<>();
        final Set<Path> dirty_ = new HashSet<>();
        Map<String, Entry> entries_ = Map.of();

        void Read(Path root, String kind, VirtualFile file) {
            String content = "";
            if (kind.equals("strings") && file.getName().endsWith(".properties")) {
                var document = FileDocumentManager.getInstance().getDocument(file);
                if (document == null) {
                    return;
                }
                content = document.getText();
            }
            Path path = file.toNioPath();
            var entries = ParseFile(kind, root.relativize(path).toString().replace('\\', '/'), content);
            files_.put(path, entries.stream().map(entry ->
                    new Entry(entry.identifier(), file, entry.offset(), entry.value())).toList());
        }
    }

    static int NavigationPriority(String kind, String file_name) {
        String normalized = file_name.toLowerCase(Locale.ROOT);
        if (kind.equals("strings")) {
            return normalized.equals("default.properties") ? 0 : 1;
        }
        if (kind.equals("images")) {
            return normalized.matches(".*@[0-9]+(?:\\.[0-9]+)?x\\.[^.]+$") ? 1 : 0;
        }
        return 0;
    }

    static List<ParsedEntry> ParseFile(String kind, String relative, String content) {
        if (kind.equals("strings")) {
            if (!relative.endsWith(".properties")) {
                return List.of();
            }
            List<ParsedEntry> result = new ArrayList<>();
            Matcher entries = string_entry.matcher(content);
            while (entries.find()) {
                int end = content.indexOf('\n', entries.end());
                String value = content.substring(entries.end(), end < 0 ? content.length() : end).strip();
                if (value.length() >= 2 && value.startsWith("\"") && value.endsWith("\"")) {
                    value = value.substring(1, value.length() - 1);
                }
                result.add(new ParsedEntry(
                        ResourceNameCodec.Identifier(entries.group(1).trim()), entries.start(1), value));
            }
            return List.copyOf(result);
        }
        if (kind.equals("images")) {
            String normalized = relative.toLowerCase(Locale.ROOT);
            if (!normalized.endsWith(".png") && !normalized.endsWith(".jpg")
                    && !normalized.endsWith(".jpeg") && !normalized.endsWith(".svg")) {
                return List.of();
            }
            return List.of(new ParsedEntry(
                    ResourceNameCodec.Identifier(ResourceNameCodec.ImageLogicalName(relative)), 0, ""));
        }
        if (kind.equals("raw")) {
            return List.of(new ParsedEntry(ResourceNameCodec.Identifier(relative), 0, ""));
        }
        return List.of();
    }
}
