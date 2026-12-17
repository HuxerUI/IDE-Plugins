package org.huxerui.jetbrains.cli;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

final class HuxerUIIosSigningTest {
    @Test
    void parsesSigningCatalogAndSortsProfilesByExpirationProjectMatchAndTeam() {
        String json = """
                {
                  "schema": 1,
                  "platform": "ios",
                  "bundleIdentifier": "com.example.demo",
                  "teams": [
                    {"id": "2ZNSKQLPTK", "name": "Acme Corp", "freeProvisioning": false},
                    {"id": "7FBWN97Q4S", "name": "Personal Team", "type": "Personal Team", "freeProvisioning": true}
                  ],
                  "certificates": [
                    {
                      "sha1": "B990F8A9209FDF3CDD5F3D71200EF2AE27E2C7A1",
                      "name": "Apple Development: Acme",
                      "teamId": "2ZNSKQLPTK",
                      "teamName": "Acme Corp",
                      "expires": "Mar 27 06:58:45 2027 GMT"
                    }
                  ],
                  "profiles": [
                    {
                      "uuid": "expired-match",
                      "name": "Old Match",
                      "teamId": "2ZNSKQLPTK",
                      "teamName": "Acme Corp",
                      "bundleIdPattern": "com.example.demo",
                      "exportMethod": "development",
                      "expires": "2024-03-27T06:49:50Z",
                      "xcodeManaged": false,
                      "matchesProject": true
                    },
                    {
                      "uuid": "valid-other",
                      "name": "Other App",
                      "teamId": "7FBWN97Q4S",
                      "teamName": "Personal Team",
                      "bundleIdPattern": "com.other.*",
                      "exportMethod": "development",
                      "expires": "2027-01-01T00:00:00Z",
                      "xcodeManaged": true,
                      "matchesProject": false
                    },
                    {
                      "uuid": "valid-match",
                      "name": "Demo Dev",
                      "teamId": "2ZNSKQLPTK",
                      "teamName": "Acme Corp",
                      "bundleIdPattern": "com.example.*",
                      "exportMethod": "development",
                      "expires": "2027-03-27T07:09:18Z",
                      "xcodeManaged": false,
                      "matchesProject": true
                    }
                  ]
                }
                """;
        var catalog = HuxerUIIosSigning.Parse(json);
        assertEquals("com.example.demo", catalog.bundle_identifier());
        assertEquals(2, catalog.teams().size());
        assertTrue(catalog.teams().get(1).free_provisioning());
        assertEquals(1, catalog.certificates().size());

        Instant now = Instant.parse("2026-06-01T00:00:00Z");
        var sorted = HuxerUIIosSigning.SortedProfiles(catalog.profiles(), "2ZNSKQLPTK", now);
        assertEquals(List.of("valid-match", "valid-other", "expired-match"),
                sorted.stream().map(HuxerUIIosSigning.Profile::uuid).toList());
        assertFalse(HuxerUIIosSigning.IsExpired(sorted.get(0).expires(), now));
        assertTrue(HuxerUIIosSigning.IsExpired(sorted.get(2).expires(), now));
        assertTrue(HuxerUIIosSigning.FormatProfile(sorted.get(0), now).contains("matches"));
        assertTrue(HuxerUIIosSigning.FormatProfile(sorted.get(2), now).contains("expired 2024-03-27"));
    }

    @Test
    void buildsAndValidatesPackageFormatsAndIosSigningArguments() {
        var ipa = new HuxerUIBuildOptions(
                "release", "arm64", "size", "off",
                "ad-hoc", "2ZNSKQLPTK", "B990F8A9209FDF3CDD5F3D71200EF2AE27E2C7A1",
                "cf1a13d7-197f-47ef-a177-cb375f90027a", "/tmp/ExportOptions.plist");
        assertEquals(
                List.of("package", "ios", "--config", "release", "--abi", "arm64", "--optimization", "size",
                        "--lto", "off", "--format", "ad-hoc", "--team", "2ZNSKQLPTK",
                        "--sign-identity", "B990F8A9209FDF3CDD5F3D71200EF2AE27E2C7A1",
                        "--provisioning-profile", "cf1a13d7-197f-47ef-a177-cb375f90027a",
                        "--export-options", "/tmp/ExportOptions.plist"),
                ipa.Arguments("package", "ios"));

        assertEquals(
                List.of("package", "ios", "--config", "release", "--format", "simulator"),
                new HuxerUIBuildOptions("release").WithFormat("simulator").Arguments("package", "ios"));
        assertEquals(
                List.of("package", "linux", "--config", "release", "--format", "deb"),
                new HuxerUIBuildOptions("release").WithFormat("deb").Arguments("package", "linux"));

        assertEquals(
                List.of("open", "ios", "--team", "7FBWN97Q4S"),
                HuxerUIBuildOptions.OpenIosArguments(
                        new HuxerUIIosSigning.Selection("7FBWN97Q4S", "0CB923E224EB6F2BADFDBF11443CED7C35A4256C", "", "/tmp/ignored.plist")));
        assertEquals(
                List.of("open", "ios", "--team", "7FBWN97Q4S", "--sign-identity", "0CB923E224EB6F2BADFDBF11443CED7C35A4256C",
                        "--provisioning-profile", "cf1a13d7-197f-47ef-a177-cb375f90027a"),
                HuxerUIBuildOptions.OpenIosArguments(
                        new HuxerUIIosSigning.Selection("7FBWN97Q4S", "0CB923E224EB6F2BADFDBF11443CED7C35A4256C",
                                "cf1a13d7-197f-47ef-a177-cb375f90027a", "")));

        assertThrows(IllegalArgumentException.class, () -> new HuxerUIBuildOptions(
                "debug", "", "", "", "", "7FBWN97Q4S", "0CB923E224EB6F2BADFDBF11443CED7C35A4256C", "", "")
                .Arguments("run", "ios"));

        assertThrows(IllegalArgumentException.class, () -> new HuxerUIBuildOptions(
                "release", "", "", "", "simulator", "", "", "", "/tmp/ExportOptions.plist")
                .Arguments("package", "ios"));
        assertThrows(IllegalArgumentException.class, () -> new HuxerUIBuildOptions(
                "release", "", "", "", "simulator", "7FBWN97Q4S", "", "", "")
                .Arguments("package", "ios"));
        assertThrows(IllegalArgumentException.class, () -> new HuxerUIBuildOptions(
                "release", "", "", "", "xcarchive", "", "", "", "/tmp/ExportOptions.plist")
                .Arguments("package", "ios"));
        assertThrows(IllegalArgumentException.class, () -> new HuxerUIBuildOptions(
                "debug", "", "", "", "", "7FBWN97Q4S", "", "", "")
                .Arguments("build", "android"));
        assertThrows(IllegalArgumentException.class, () -> new HuxerUIBuildOptions(
                "release", "", "", "", "deb", "", "", "", "")
                .Arguments("package", "ios"));

        var project_manual = new HuxerUIIosSigning.Selection("TEAM_A", "CERT_A", "PROF_A", "/tmp/a.plist");
        var override_team = new HuxerUIIosSigning.Selection("TEAM_B", "", "", "");
        assertEquals(
                new HuxerUIIosSigning.Selection("TEAM_B", "", "", "/tmp/a.plist"),
                override_team.MergedWith(project_manual));
        var override_profile = new HuxerUIIosSigning.Selection("", "", "PROF_B", "");
        assertEquals(
                new HuxerUIIosSigning.Selection("TEAM_A", "", "PROF_B", "/tmp/a.plist"),
                override_profile.MergedWith(project_manual));
        assertFalse(new HuxerUIIosSigning.Selection("", "", "", "/tmp/a.plist").HasSigningConfig());
        assertTrue(new HuxerUIIosSigning.Selection("TEAM_A", "", "", "").HasSigningConfig());
    }

    @Test
    void readsWritesAndResetsLocalXcconfigBundleIdWhilePreservingOtherSettings(@TempDir Path temp_dir) throws Exception {
        Path config_dir = temp_dir.resolve("platform/ios/Config");
        Files.createDirectories(config_dir);
        Files.writeString(config_dir.resolve("Base.xcconfig"), """
                PRODUCT_NAME = MyApp
                PRODUCT_BUNDLE_IDENTIFIER = com.example.myapp
                """);
        Files.writeString(config_dir.resolve("Local.xcconfig"), """
                // Local overrides
                DEVELOPMENT_TEAM = 7FBWN97Q4S
                """);

        assertTrue(HuxerUIIosSigning.HasProjectSigningConfig(temp_dir));
        assertEquals("com.example.myapp", HuxerUIIosSigning.ReadEffectiveBundleId(temp_dir));
        assertEquals("", HuxerUIIosSigning.ReadLocalBundleId(temp_dir));
        assertTrue(HuxerUIIosSigning.IsPlaceholderBundleId("com.example.myapp"));
        assertEquals("com.alice.myapp", HuxerUIIosSigning.SuggestUniqueBundleId("com.example.myapp", "7FBWN97Q4S", "Alice"));
        assertEquals("com.dev7fbwn97q4s.myapp", HuxerUIIosSigning.SuggestUniqueBundleId("com.example.myapp", "7FBWN97Q4S", "root"));
        assertTrue(HuxerUIIosSigning.BundleIdMatchesPattern("com.yunxiao.dev.demo", "com.yunxiao.dev.*"));
        assertFalse(HuxerUIIosSigning.BundleIdMatchesPattern("com.example.myapp", "com.yunxiao.dev.*"));

        HuxerUIIosSigning.WriteLocalBundleId(temp_dir, "com.alice.myapp");
        assertEquals("com.alice.myapp", HuxerUIIosSigning.ReadLocalBundleId(temp_dir));
        assertEquals("com.alice.myapp", HuxerUIIosSigning.ReadEffectiveBundleId(temp_dir));
        String content = Files.readString(config_dir.resolve("Local.xcconfig"));
        assertTrue(content.contains("DEVELOPMENT_TEAM = 7FBWN97Q4S"));
        assertTrue(content.contains("PRODUCT_BUNDLE_IDENTIFIER = com.alice.myapp"));

        HuxerUIIosSigning.WriteLocalBundleId(temp_dir, "");
        assertEquals("", HuxerUIIosSigning.ReadLocalBundleId(temp_dir));
        assertEquals("com.example.myapp", HuxerUIIosSigning.ReadEffectiveBundleId(temp_dir));
        assertTrue(Files.readString(config_dir.resolve("Local.xcconfig")).contains("DEVELOPMENT_TEAM = 7FBWN97Q4S"));

        assertThrows(IllegalArgumentException.class, () -> HuxerUIIosSigning.WriteLocalBundleId(temp_dir, "invalid id!"));
    }
}
