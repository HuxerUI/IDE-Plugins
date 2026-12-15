package org.huxerui.jetbrains.project;

import org.huxerui.jetbrains.settings.HuxerUISettings.SdkLayout;
import org.jetbrains.annotations.Nullable;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.InvalidPathException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

public record HuxerUIProjectModel(Path root, @Nullable Target primary, @Nullable Target application,
        boolean mcpp, boolean runnable_mcpp, List<String> platforms) {
    public record ResourceConfig(Path directory, String namespace) {}
    public record Target(Path root, boolean library, String project, String name, @Nullable ResourceConfig resources) {}

    private static final Pattern mcpp_runner =
            Pattern.compile("(?m)^\\s*(?:kind|type)\\s*=\\s*[\"'](?:app|bin|exe)[\"']");
    private static final Pattern mcpp_dependency =
            Pattern.compile("(?m)^\\s*[\"']?(?:huxerui\\.huxerui|huxerui)[\"']?\\s*=");

    public static HuxerUIProjectModel Read(Path root) {
        Path resolved = ResolveProjectRoot(root);
        Target primary = ReadTarget(resolved);
        Target app = primary;
        if (primary != null && primary.library()) {
            app = ReadTarget(resolved.resolve("examples/preview"));
            if (app != null && app.library()) {
                app = null;
            }
        }
        String manifest = primary == null ? McppManifest(resolved) : "";
        Path platform = app == null ? null : app.root().resolve("platform");
        var enabled = platform == null ? List.<String>of() : HuxerUIProjectService.all_platforms.stream()
                .filter(name -> Files.isDirectory(platform.resolve(name))).toList();
        return new HuxerUIProjectModel(resolved, primary, app, !manifest.isEmpty(),
                mcpp_runner.matcher(manifest).find(), enabled);
    }

    /**
     * When opened from Android Studio directly on {@code platform/android} (or a library's
     * {@code examples/preview/platform/android}), walk up to the real HuxerUI project root.
     */
    private static Path ResolveProjectRoot(Path opened) {
        Path normalized = opened.toAbsolutePath().normalize();
        if (ReadTarget(normalized) != null || !McppManifest(normalized).isEmpty()) {
            return normalized;
        }
        if (IsAndroidPlatformShell(normalized)) {
            Path parent = normalized.getParent();
            Path app_root = parent == null ? null : parent.getParent();
            if (app_root != null) {
                if (IsExamplesPreview(app_root)) {
                    Path lib_root = app_root.getParent().getParent();
                    if (lib_root != null && ReadTarget(lib_root) != null) {
                        return lib_root;
                    }
                }
                if (ReadTarget(app_root) != null || !McppManifest(app_root).isEmpty()) {
                    return app_root;
                }
            }
        }
        return normalized;
    }

    private static boolean IsAndroidPlatformShell(Path directory) {
        Path name = directory.getFileName();
        Path parent = directory.getParent();
        return name != null && name.toString().equals("android")
                && parent != null && parent.getFileName() != null
                && parent.getFileName().toString().equals("platform");
    }

    private static boolean IsExamplesPreview(Path directory) {
        Path name = directory.getFileName();
        Path parent = directory.getParent();
        return name != null && name.toString().equals("preview")
                && parent != null && parent.getFileName() != null
                && parent.getFileName().toString().equals("examples");
    }

    public @Nullable Path AndroidGradleRoot() {
        if (application == null) {
            return null;
        }
        Path candidate = application.root().resolve("platform/android");
        if (!Files.isDirectory(candidate)) {
            return null;
        }
        if (Files.isRegularFile(candidate.resolve("settings.gradle.kts"))
                || Files.isRegularFile(candidate.resolve("settings.gradle"))
                || Files.isRegularFile(candidate.resolve("build.gradle.kts"))
                || Files.isRegularFile(candidate.resolve("build.gradle"))) {
            return candidate;
        }
        return null;
    }

    public boolean IsExample(@Nullable Path source) {
        return source != null && primary != null && primary.library() && application != null
                && source.normalize().startsWith(application.root());
    }

    public List<ResourceConfig> ResourcesFor(@Nullable Path source, String namespace) {
        List<ResourceConfig> result = new ArrayList<>(2);
        if (IsExample(source)) {
            AddResources(result, application, namespace);
        }
        if (primary != null && (result.isEmpty() || !namespace.isEmpty())) {
            AddResources(result, primary, namespace);
        }
        return List.copyOf(result);
    }

    private static void AddResources(List<ResourceConfig> result, Target target, String namespace) {
        var config = target.resources();
        if (config != null && (namespace.isEmpty() || namespace.equals(config.namespace()))) {
            result.add(config);
        }
    }

    static boolean AffectsModel(Path root, Path file) {
        if (!file.startsWith(root)) {
            return false;
        }
        Path relative = root.relativize(file);
        if (relative.startsWith("examples/preview")) {
            if (relative.getNameCount() == 2) {
                return true;
            }
            relative = relative.subpath(2, relative.getNameCount());
        }
        return relative.equals(Path.of("CMakeLists.txt")) || relative.equals(Path.of("mcpp.toml"))
                || relative.equals(Path.of("build.mcpp")) || relative.equals(Path.of("examples"))
                || (relative.startsWith("platform") && relative.getNameCount() <= 2);
    }

    static String McppManifest(Path root) {
        try {
            Path manifest = root.resolve("mcpp.toml");
            if (!Files.isRegularFile(manifest) || SdkLayout.IsSource(root)) {
                return "";
            }
            String content = Files.readString(manifest);
            if (mcpp_dependency.matcher(content).find()) {
                return content;
            }
            Path rules = root.resolve("build.mcpp");
            return Files.isRegularFile(rules) && Files.readString(rules).contains("import huxerui.rules")
                    ? content : "";
        } catch (IOException ignored) {
            return "";
        }
    }

    private static @Nullable Target ReadTarget(Path root) {
        Path file = root.resolve("CMakeLists.txt");
        try {
            return Files.isRegularFile(file) ? ParseTarget(root, Files.readString(file)) : null;
        } catch (IOException ignored) {
            return null;
        }
    }

    public static @Nullable Target ParseTarget(Path root, String content) {
        int command = FindCMakeCommand(content, "huxerui_add_app");
        boolean library = command < 0;
        if (library) {
            command = FindCMakeCommand(content, "huxerui_add_library");
        }
        if (command < 0) {
            return null;
        }
        int project_offset = FindCMakeCommand(content, "project");
        String project = project_offset < 0 ? "" : Name(CMakeArguments(content, project_offset + 1), "");
        var arguments = CMakeArguments(content, command + 1);
        return new Target(root, library, project, Name(arguments, project), Resources(root, arguments));
    }

    private static String Name(List<String> arguments, String project) {
        if (arguments.isEmpty()) {
            return "";
        }
        String name = arguments.getFirst().replace("${PROJECT_NAME}", project).replace("${CMAKE_PROJECT_NAME}", project);
        return name.matches("[A-Za-z0-9_.+-]+") ? name : "";
    }

    private static @Nullable ResourceConfig Resources(Path root, List<String> arguments) {
        int resources = arguments.indexOf("RESOURCES") + 1;
        int namespace = arguments.indexOf("RESOURCE_NAMESPACE") + 1;
        if (resources == 0 || resources >= arguments.size() || namespace == 0 || namespace >= arguments.size()) {
            return null;
        }
        String directory = arguments.get(resources)
                .replace("${CMAKE_CURRENT_SOURCE_DIR}", root.toAbsolutePath().toString().replace('\\', '/'))
                .replace("${CMAKE_CURRENT_LIST_DIR}", root.toAbsolutePath().toString().replace('\\', '/'));
        String name = arguments.get(namespace);
        if (directory.isBlank() || directory.contains("$") || directory.contains(";") || directory.contains("\\")
                || !name.matches("[A-Za-z_][A-Za-z0-9_]*")) {
            return null;
        }
        try {
            return new ResourceConfig(root.resolve(directory).normalize(), name);
        } catch (InvalidPathException ignored) {
            return null;
        }
    }

    private static List<String> CMakeArguments(String content, int start) {
        List<String> arguments = new ArrayList<>();
        int offset = SkipWhitespaceAndComments(content, start);
        while (offset < content.length()) {
            char character = content.charAt(offset);
            if (character == ')') {
                return arguments;
            }
            if (character == '(') {
                break;
            }
            int end;
            int bracket_equals = BracketEquals(content, offset);
            if (bracket_equals >= 0) {
                end = SkipBracket(content, offset);
                int delimiter_length = bracket_equals + 2;
                if (end - offset < 2 * delimiter_length) {
                    break;
                }
                arguments.add(content.substring(offset + delimiter_length, end - delimiter_length));
            } else if (character == '"') {
                end = SkipQuoted(content, offset);
                if (end - offset < 2) {
                    break;
                }
                arguments.add(content.substring(offset + 1, end - 1));
            } else {
                end = offset + 1;
                while (end < content.length() && !Character.isWhitespace(content.charAt(end))
                        && "()#".indexOf(content.charAt(end)) < 0) {
                    ++end;
                }
                arguments.add(content.substring(offset, end));
            }
            offset = SkipWhitespaceAndComments(content, end);
        }
        return List.of();
    }

    private static int FindCMakeCommand(String content, String command) {
        int offset = 0;
        while (offset < content.length()) {
            char character = content.charAt(offset);
            if (character == '#') {
                offset = SkipComment(content, offset);
            } else if (character == '"') {
                offset = SkipQuoted(content, offset);
            } else if (character == '[' && BracketEquals(content, offset) >= 0) {
                offset = SkipBracket(content, offset);
            } else if (IsIdentifierStart(character)) {
                int end = offset + 1;
                while (end < content.length() && IsIdentifierPart(content.charAt(end))) {
                    ++end;
                }
                String identifier = content.substring(offset, end);
                int next = SkipWhitespaceAndComments(content, end);
                if (identifier.equalsIgnoreCase(command) && next < content.length() && content.charAt(next) == '(') {
                    return next;
                }
                offset = end;
            } else {
                ++offset;
            }
        }
        return -1;
    }

    private static int SkipWhitespaceAndComments(String content, int offset) {
        int current = offset;
        while (current < content.length()) {
            if (Character.isWhitespace(content.charAt(current))) {
                ++current;
            } else if (content.charAt(current) == '#') {
                current = SkipComment(content, current);
            } else {
                break;
            }
        }
        return current;
    }

    private static int SkipComment(String content, int offset) {
        if (offset + 1 < content.length() && content.charAt(offset + 1) == '['
                && BracketEquals(content, offset + 1) >= 0) {
            return SkipBracket(content, offset + 1);
        }
        int newline = content.indexOf('\n', offset + 1);
        return newline < 0 ? content.length() : newline + 1;
    }

    private static int SkipQuoted(String content, int offset) {
        int current = offset + 1;
        while (current < content.length()) {
            if (content.charAt(current) == '\\') {
                current += 2;
            } else if (content.charAt(current) == '"') {
                return current + 1;
            } else {
                ++current;
            }
        }
        return content.length();
    }

    private static int SkipBracket(String content, int offset) {
        int equals = BracketEquals(content, offset);
        if (equals < 0) {
            return offset + 1;
        }
        String closing = "]"
                + "=".repeat(equals) + "]";
        int end = content.indexOf(closing, offset + equals + 2);
        return end < 0 ? content.length() : end + closing.length();
    }

    private static int BracketEquals(String content, int offset) {
        if (offset >= content.length() || content.charAt(offset) != '[') {
            return -1;
        }
        int current = offset + 1;
        while (current < content.length() && content.charAt(current) == '=') {
            ++current;
        }
        return current < content.length() && content.charAt(current) == '[' ? current - offset - 1 : -1;
    }

    private static boolean IsIdentifierStart(char character) {
        return character == '_' || Character.isLetter(character);
    }

    private static boolean IsIdentifierPart(char character) {
        return character == '_' || Character.isLetterOrDigit(character);
    }

}
