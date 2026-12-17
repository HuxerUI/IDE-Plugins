package org.huxerui.jetbrains.cli;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

public record HuxerUIBuildOptions(
        String configuration,
        String abis,
        String optimization,
        String lto,
        String format,
        String team,
        String sign_identity,
        String provisioning_profile,
        String export_options
) {
    public HuxerUIBuildOptions {
        configuration = Clean(configuration);
        abis = Clean(abis);
        optimization = Clean(optimization);
        lto = Clean(lto);
        format = Clean(format);
        team = Clean(team);
        sign_identity = Clean(sign_identity);
        provisioning_profile = Clean(provisioning_profile);
        export_options = Clean(export_options);
    }

    public HuxerUIBuildOptions(String configuration) {
        this(configuration, "", "", "", "", "", "", "", "");
    }

    public HuxerUIBuildOptions(String configuration, String abis, String optimization, String lto) {
        this(configuration, abis, optimization, lto, "", "", "", "", "");
    }

    public HuxerUIBuildOptions WithAbis(String next_abis) {
        return new HuxerUIBuildOptions(configuration, next_abis, optimization, lto,
                format, team, sign_identity, provisioning_profile, export_options);
    }

    public HuxerUIBuildOptions WithFormat(String next_format) {
        return new HuxerUIBuildOptions(configuration, abis, optimization, lto,
                next_format, team, sign_identity, provisioning_profile, export_options);
    }

    public HuxerUIBuildOptions WithIosSigning(HuxerUIIosSigning.Selection signing) {
        if (signing == null) {
            return new HuxerUIBuildOptions(configuration, abis, optimization, lto, format, "", "", "", "");
        }
        return new HuxerUIBuildOptions(configuration, abis, optimization, lto, format,
                signing.team(), signing.sign_identity(), signing.provisioning_profile(), signing.export_options());
    }

    public HuxerUIIosSigning.Selection IosSigning() {
        return new HuxerUIIosSigning.Selection(team, sign_identity, provisioning_profile, export_options);
    }

    public List<String> Arguments(String operation, String platform) {
        List<String> arguments = HuxerUICommand.BuildArguments(operation, platform, configuration);
        if (!abis.isBlank()) {
            List<String> requested = Arrays.stream(abis.split(",", -1)).map(String::strip).distinct().toList();
            if (!Abis(platform).containsAll(requested)) {
                throw new IllegalArgumentException("Choose a supported ABI for " + platform);
            }
            if (operation.equals("run") && platform.equals("linux") && requested.size() != 1) {
                throw new IllegalArgumentException("Choose one ABI to run a Linux application");
            }
            arguments.addAll(List.of("--abi", String.join(",", requested)));
        }
        if (!optimization.isBlank()) {
            arguments.addAll(List.of("--optimization", optimization));
        }
        if (!lto.isBlank()) {
            arguments.addAll(List.of("--lto", lto));
        }
        if (!format.isBlank()) {
            if (!operation.equals("package")) {
                throw new IllegalArgumentException("Package format applies only to package operations");
            }
            if (!Formats(platform).contains(format)) {
                throw new IllegalArgumentException("Choose a supported package format for " + platform);
            }
            arguments.addAll(List.of("--format", format));
        }
        boolean has_signing = !team.isBlank() || !sign_identity.isBlank()
                || !provisioning_profile.isBlank() || !export_options.isBlank();
        if (has_signing && !platform.equals("ios")) {
            throw new IllegalArgumentException("iOS code-signing options require ios as the sole target platform");
        }
        if (has_signing && operation.equals("package") && format.equals("simulator")) {
            throw new IllegalArgumentException("Simulator packaging does not accept iOS code-signing options");
        }
        if (!team.isBlank()) {
            arguments.addAll(List.of("--team", team));
        }
        if (!provisioning_profile.isBlank()) {
            if (!sign_identity.isBlank()) {
                arguments.addAll(List.of("--sign-identity", sign_identity));
            }
            arguments.addAll(List.of("--provisioning-profile", provisioning_profile));
        } else if (!sign_identity.isBlank()) {
            throw new IllegalArgumentException(
                    "Certificate (--sign-identity) requires a Provisioning Profile (manual signing); "
                            + "for automatic signing, choose a Signing Team only");
        }
        if (!export_options.isBlank()) {
            if (!operation.equals("package") || !IsIosIpaFormat(format)) {
                throw new IllegalArgumentException("--export-options applies only to iOS .ipa archive exports");
            }
            arguments.addAll(List.of("--export-options", export_options));
        }
        return arguments;
    }

    public static List<String> OpenIosArguments(HuxerUIIosSigning.Selection signing) {
        List<String> arguments = new ArrayList<>(List.of("open", "ios"));
        if (signing != null) {
            var effective = signing.Effective();
            if (!effective.team().isBlank()) {
                arguments.addAll(List.of("--team", effective.team()));
            }
            if (!effective.sign_identity().isBlank()) {
                arguments.addAll(List.of("--sign-identity", effective.sign_identity()));
            }
            if (!effective.provisioning_profile().isBlank()) {
                arguments.addAll(List.of("--provisioning-profile", effective.provisioning_profile()));
            }
        }
        return List.copyOf(arguments);
    }

    public static List<String> Abis(String platform) {
        return switch (platform) {
            case "android" -> List.of("arm64-v8a", "x86_64");
            case "ios", "macos" -> List.of("arm64", "x86_64");
            case "linux" -> List.of("aarch64", "x86_64");
            case "web" -> List.of("wasm32");
            case "windows" -> List.of("x86_64");
            default -> List.of();
        };
    }

    public static List<String> Formats(String platform) {
        return switch (platform) {
            case "linux" -> List.of("appimage", "deb", "rpm");
            case "ios" -> List.of("development", "ad-hoc", "app-store", "enterprise", "xcarchive", "simulator");
            default -> List.of();
        };
    }

    public static boolean IsIosIpaFormat(String format) {
        return format == null || format.isBlank()
                || List.of("development", "ad-hoc", "app-store", "enterprise").contains(format);
    }

    private static String Clean(String value) {
        return value == null ? "" : value.strip();
    }
}
