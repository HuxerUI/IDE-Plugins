package org.huxerui.jetbrains.cli;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.intellij.execution.process.CapturingProcessHandler;
import com.intellij.execution.process.ProcessOutput;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

public final class HuxerUIIosSigning {
    private static final Pattern BUNDLE_ID_PATTERN =
            Pattern.compile("^[A-Za-z][A-Za-z0-9-]*(?:\\.[A-Za-z0-9-]+)+$");
    private static final Set<String> GENERIC_USERNAMES = Set.of(
            "root", "admin", "administrator", "user", "runner", "runneradmin", "default", "mac", "macos", "apple");

    private HuxerUIIosSigning() {}

    public record Team(String id, String name, String type, boolean free_provisioning) {}

    public record Certificate(String sha1, String name, String team_id, String team_name, String expires) {}

    public record Profile(
            String uuid,
            String name,
            String team_id,
            String team_name,
            String bundle_id_pattern,
            String export_method,
            String expires,
            boolean xcode_managed,
            boolean matches_project
    ) {}

    public record Catalog(
            String bundle_identifier,
            List<Team> teams,
            List<Certificate> certificates,
            List<Profile> profiles
    ) {
        public static Catalog Empty() {
            return new Catalog("", List.of(), List.of(), List.of());
        }
    }

    public record Selection(String team, String sign_identity, String provisioning_profile, String export_options) {
        public Selection {
            team = Clean(team);
            sign_identity = Clean(sign_identity);
            provisioning_profile = Clean(provisioning_profile);
            export_options = Clean(export_options);
        }

        public static Selection Empty() {
            return new Selection("", "", "", "");
        }

        public boolean HasAny() {
            return !team.isEmpty() || !sign_identity.isEmpty()
                    || !provisioning_profile.isEmpty() || !export_options.isEmpty();
        }

        public boolean HasSigningConfig() {
            return !team.isEmpty() || !provisioning_profile.isEmpty();
        }

        public Selection WithoutExportOptions() {
            return export_options.isEmpty() ? this : new Selection(team, sign_identity, provisioning_profile, "");
        }

        public Selection Effective() {
            if (provisioning_profile.isEmpty() && !sign_identity.isEmpty()) {
                return new Selection(team, "", "", export_options);
            }
            return this;
        }

        public Selection MergedWith(Selection fallback) {
            if (fallback == null) {
                return this;
            }
            String merged_team = team.isEmpty() ? fallback.team : team;
            boolean team_overridden = !team.isEmpty() && !team.equals(fallback.team);
            String merged_profile = !provisioning_profile.isEmpty()
                    ? provisioning_profile
                    : (team_overridden ? "" : fallback.provisioning_profile);
            String merged_identity;
            if (!provisioning_profile.isEmpty() || team_overridden) {
                merged_identity = merged_profile.isEmpty() ? "" : sign_identity;
            } else {
                merged_identity = sign_identity.isEmpty() ? fallback.sign_identity : sign_identity;
            }
            String merged_export = export_options.isEmpty() ? fallback.export_options : export_options;
            return new Selection(merged_team, merged_identity, merged_profile, merged_export);
        }
    }

    public static Catalog Discover(Path home, Path cli, Path application_root) throws Exception {
        var command = HuxerUICommand.Create(home, cli, application_root, List.of("signing", "ios", "--json"));
        ProcessOutput output = HuxerUICommand.RequireSuccess(
                new CapturingProcessHandler(command).runProcess(30_000));
        return Parse(output.getStdout());
    }

    public static Catalog Parse(String json) {
        JsonObject root = JsonParser.parseString(json).getAsJsonObject();
        int schema = root.has("schema") ? root.get("schema").getAsInt() : 0;
        String platform = OptionalString(root, "platform");
        if (schema != 1 || !"ios".equals(platform)
                || !root.has("teams") || !root.get("teams").isJsonArray()
                || !root.has("certificates") || !root.get("certificates").isJsonArray()
                || !root.has("profiles") || !root.get("profiles").isJsonArray()) {
            throw new IllegalArgumentException("The HuxerUI CLI returned an invalid iOS signing catalog.");
        }

        String bundle_identifier = OptionalString(root, "bundleIdentifier");
        List<Team> teams = new ArrayList<>();
        for (JsonElement element : root.getAsJsonArray("teams")) {
            if (!element.isJsonObject()) {
                continue;
            }
            JsonObject obj = element.getAsJsonObject();
            String id = OptionalString(obj, "id");
            if (id.isEmpty()) {
                continue;
            }
            teams.add(new Team(
                    id,
                    OptionalString(obj, "name"),
                    OptionalString(obj, "type"),
                    OptionalBoolean(obj, "freeProvisioning")
            ));
        }

        List<Certificate> certificates = new ArrayList<>();
        for (JsonElement element : root.getAsJsonArray("certificates")) {
            if (!element.isJsonObject()) {
                continue;
            }
            JsonObject obj = element.getAsJsonObject();
            String sha1 = OptionalString(obj, "sha1");
            String name = OptionalString(obj, "name");
            if (sha1.isEmpty() || name.isEmpty()) {
                continue;
            }
            certificates.add(new Certificate(
                    sha1,
                    name,
                    OptionalString(obj, "teamId"),
                    OptionalString(obj, "teamName"),
                    OptionalString(obj, "expires")
            ));
        }

        List<Profile> profiles = new ArrayList<>();
        JsonArray raw_profiles = root.getAsJsonArray("profiles");
        for (JsonElement element : raw_profiles) {
            if (!element.isJsonObject()) {
                continue;
            }
            JsonObject obj = element.getAsJsonObject();
            String uuid = OptionalString(obj, "uuid");
            String name = OptionalString(obj, "name");
            if (uuid.isEmpty() || name.isEmpty()) {
                continue;
            }
            profiles.add(new Profile(
                    uuid,
                    name,
                    OptionalString(obj, "teamId"),
                    OptionalString(obj, "teamName"),
                    OptionalString(obj, "bundleIdPattern"),
                    OptionalString(obj, "exportMethod"),
                    OptionalString(obj, "expires"),
                    OptionalBoolean(obj, "xcodeManaged"),
                    OptionalBoolean(obj, "matchesProject")
            ));
        }
        return new Catalog(bundle_identifier, List.copyOf(teams), List.copyOf(certificates),
                SortedProfiles(profiles, "", Instant.now()));
    }

    public static boolean IsExpired(String iso_date) {
        return IsExpired(iso_date, Instant.now());
    }

    public static boolean IsExpired(String iso_date, Instant now) {
        if (iso_date == null || iso_date.isBlank()) {
            return false;
        }
        try {
            return Instant.parse(iso_date.strip()).isBefore(now);
        } catch (DateTimeParseException ignored) {
            return false;
        }
    }

    public static List<Profile> SortedProfiles(List<Profile> profiles, String team_id, Instant now) {
        String normalized_team = Clean(team_id);
        return profiles.stream().sorted(Comparator
                .comparing((Profile p) -> IsExpired(p.expires(), now))
                .thenComparing(Comparator.comparing(Profile::matches_project).reversed())
                .thenComparing(p -> !normalized_team.isEmpty() && !normalized_team.equals(p.team_id()))
                .thenComparing(Profile::name, String.CASE_INSENSITIVE_ORDER)
                .thenComparing(Profile::uuid)).toList();
    }

    public static String FormatTeam(Team team) {
        StringBuilder label = new StringBuilder(team.id());
        if (!team.name().isEmpty()) {
            label.append(" · ").append(team.name());
        }
        if (team.free_provisioning()) {
            label.append(" [Personal Team]");
        } else if (!team.type().isEmpty()) {
            label.append(" [").append(team.type()).append(']');
        }
        return label.toString();
    }

    public static String FormatCertificate(Certificate certificate) {
        if (certificate.team_id().isEmpty()) {
            return certificate.name();
        }
        return certificate.name() + " (" + certificate.team_id() + ")";
    }

    public static String FormatProfile(Profile profile, Instant now) {
        List<String> tags = new ArrayList<>();
        if (!profile.export_method().isEmpty()) {
            tags.add(profile.export_method());
        }
        if (profile.matches_project()) {
            tags.add("matches");
        }
        if (IsExpired(profile.expires(), now)) {
            String date = ShortDate(profile.expires());
            tags.add(date.isEmpty() ? "expired" : "expired " + date);
        }
        StringBuilder label = new StringBuilder(profile.name());
        if (!tags.isEmpty()) {
            label.append(" [").append(String.join(", ", tags)).append(']');
        }
        if (!profile.bundle_id_pattern().isEmpty()) {
            label.append(" · ").append(profile.bundle_id_pattern());
        }
        return label.toString();
    }

    public static String ShortDate(String iso_date) {
        if (iso_date == null || iso_date.length() < 10) {
            return "";
        }
        String prefix = iso_date.substring(0, 10);
        return prefix.matches("\\d{4}-\\d{2}-\\d{2}") ? prefix : "";
    }

    public static Path LocalXcconfigPath(Path app_root) {
        return app_root.resolve("platform/ios/Config/Local.xcconfig");
    }

    public static boolean IsValidBundleId(String bundle_id) {
        return bundle_id != null && BUNDLE_ID_PATTERN.matcher(bundle_id.strip()).matches();
    }

    public static boolean IsPlaceholderBundleId(String bundle_id) {
        if (bundle_id == null) {
            return false;
        }
        String lower = bundle_id.strip().toLowerCase(Locale.ROOT);
        return lower.startsWith("com.example.") || lower.startsWith("org.example.");
    }

    public static boolean BundleIdMatchesPattern(String bundle_id, String pattern) {
        if (bundle_id == null || bundle_id.isBlank() || pattern == null || pattern.isBlank()) {
            return false;
        }
        String id = bundle_id.strip();
        String pat = pattern.strip();
        if (pat.equals("*") || id.equals(pat)) {
            return true;
        }
        if (pat.endsWith(".*")) {
            String prefix = pat.substring(0, pat.length() - 1);
            return id.startsWith(prefix) && id.length() > prefix.length();
        }
        if (pat.endsWith("*")) {
            return id.startsWith(pat.substring(0, pat.length() - 1));
        }
        return false;
    }

    public static String SuggestUniqueBundleId(String current_bundle_id, String team_id) {
        return SuggestUniqueBundleId(current_bundle_id, team_id, System.getProperty("user.name", ""));
    }

    public static String SuggestUniqueBundleId(String current_bundle_id, String team_id, String username) {
        String suffix = "myapp";
        if (current_bundle_id != null && !current_bundle_id.isBlank()) {
            String trimmed = current_bundle_id.strip();
            int dot = trimmed.lastIndexOf('.');
            String tail = (dot >= 0 ? trimmed.substring(dot + 1) : trimmed)
                    .toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9-]", "");
            if (!tail.isEmpty() && Character.isLetter(tail.charAt(0))) {
                suffix = tail;
            }
        }
        String clean_user = username == null ? "" : username.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
        if (!clean_user.isEmpty() && Character.isLetter(clean_user.charAt(0)) && !GENERIC_USERNAMES.contains(clean_user)) {
            return "com." + clean_user + "." + suffix;
        }
        String clean_team = team_id == null ? "" : team_id.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
        if (!clean_team.isEmpty()) {
            return "com.dev" + clean_team + "." + suffix;
        }
        return "com.local." + suffix;
    }

    public static boolean HasProjectSigningConfig(Path app_root) {
        if (app_root == null) {
            return false;
        }
        for (String rel : List.of("platform/ios/Config/Local.xcconfig", "platform/ios/Config/Base.xcconfig")) {
            Path file = app_root.resolve(rel);
            String team = ReadXcconfigValue(file, "DEVELOPMENT_TEAM");
            String profile = ReadXcconfigValue(file, "PROVISIONING_PROFILE_SPECIFIER");
            if (IsUsableSigningValue(team) || IsUsableSigningValue(profile)) {
                return true;
            }
        }
        return false;
    }

    public static String ReadLocalBundleId(Path app_root) {
        if (app_root == null) {
            return "";
        }
        String value = ReadXcconfigValue(LocalXcconfigPath(app_root), "PRODUCT_BUNDLE_IDENTIFIER");
        return IsUsableSigningValue(value) ? value : "";
    }

    public static String ReadBaseBundleId(Path app_root) {
        if (app_root == null) {
            return "";
        }
        String base = ReadXcconfigValue(app_root.resolve("platform/ios/Config/Base.xcconfig"), "PRODUCT_BUNDLE_IDENTIFIER");
        return IsUsableSigningValue(base) ? base : "";
    }

    public static String ReadEffectiveBundleId(Path app_root) {
        if (app_root == null) {
            return "";
        }
        String local = ReadLocalBundleId(app_root);
        return !local.isEmpty() ? local : ReadBaseBundleId(app_root);
    }

    public static void WriteLocalBundleId(Path app_root, String bundle_id) throws IOException {
        String cleaned = Clean(bundle_id);
        if (!cleaned.isEmpty() && !IsValidBundleId(cleaned)) {
            throw new IllegalArgumentException(
                    "Bundle ID must be a reverse-domain identifier (for example com.yourname.myapp).");
        }
        Path file = LocalXcconfigPath(app_root);
        List<String> lines = Files.isRegularFile(file)
                ? new ArrayList<>(Files.readAllLines(file, StandardCharsets.UTF_8))
                : new ArrayList<>();
        boolean replaced = false;
        List<String> output = new ArrayList<>(lines.size() + 1);
        for (String line : lines) {
            if (IsXcconfigAssignment(line, "PRODUCT_BUNDLE_IDENTIFIER")) {
                if (!cleaned.isEmpty() && !replaced) {
                    output.add("PRODUCT_BUNDLE_IDENTIFIER = " + cleaned);
                    replaced = true;
                }
            } else {
                output.add(line);
            }
        }
        if (!cleaned.isEmpty() && !replaced) {
            output.add("PRODUCT_BUNDLE_IDENTIFIER = " + cleaned);
        }
        if (output.stream().allMatch(String::isBlank)) {
            Files.deleteIfExists(file);
            return;
        }
        Files.createDirectories(file.getParent());
        Files.writeString(file, String.join("\n", output) + "\n", StandardCharsets.UTF_8);
    }

    private static boolean IsUsableSigningValue(String value) {
        return value != null && !value.isBlank() && !value.equals("YOUR_TEAM_ID") && !value.startsWith("$(");
    }

    private static boolean IsXcconfigAssignment(String raw_line, String key) {
        String line = raw_line;
        int comment = line.indexOf("//");
        if (comment >= 0) {
            line = line.substring(0, comment);
        }
        line = line.strip();
        if (line.isEmpty() || line.startsWith("#")) {
            return false;
        }
        int equals = line.indexOf('=');
        if (equals < 0) {
            return false;
        }
        String lhs = line.substring(0, equals).strip();
        int bracket = lhs.indexOf('[');
        if (bracket >= 0) {
            lhs = lhs.substring(0, bracket).strip();
        }
        return lhs.equals(key);
    }

    private static String ReadXcconfigValue(Path file, String key) {
        if (!Files.isRegularFile(file)) {
            return "";
        }
        String found = "";
        try {
            for (String raw_line : Files.readAllLines(file, StandardCharsets.UTF_8)) {
                if (!IsXcconfigAssignment(raw_line, key)) {
                    continue;
                }
                String line = raw_line;
                int comment = line.indexOf("//");
                if (comment >= 0) {
                    line = line.substring(0, comment);
                }
                int equals = line.indexOf('=');
                String value = line.substring(equals + 1).strip();
                if (value.length() >= 2 && value.startsWith("\"") && value.endsWith("\"")) {
                    value = value.substring(1, value.length() - 1);
                }
                found = value;
            }
        } catch (IOException ignored) {
            return "";
        }
        return found;
    }

    private static String OptionalString(JsonObject object, String key) {
        if (!object.has(key) || object.get(key).isJsonNull()) {
            return "";
        }
        return object.get(key).getAsString();
    }

    private static boolean OptionalBoolean(JsonObject object, String key) {
        return object.has(key) && !object.get(key).isJsonNull() && object.get(key).getAsBoolean();
    }

    private static String Clean(String value) {
        return value == null ? "" : value.strip();
    }
}
