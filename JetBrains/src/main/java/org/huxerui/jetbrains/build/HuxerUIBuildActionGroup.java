package org.huxerui.jetbrains.build;

import com.intellij.icons.AllIcons;
import com.intellij.ide.actions.RevealFileAction;
import com.intellij.openapi.actionSystem.ActionGroup;
import com.intellij.openapi.actionSystem.ActionUpdateThread;
import com.intellij.openapi.actionSystem.AnAction;
import com.intellij.openapi.actionSystem.AnActionEvent;
import com.intellij.openapi.actionSystem.DefaultActionGroup;
import com.intellij.openapi.fileChooser.FileChooserDescriptorFactory;
import com.intellij.openapi.project.DumbAware;
import com.intellij.openapi.project.DumbAwareAction;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.ui.ComboBox;
import com.intellij.openapi.ui.DialogWrapper;
import com.intellij.openapi.ui.TextFieldWithBrowseButton;
import com.intellij.openapi.ui.ValidationInfo;
import com.intellij.ui.components.JBTextField;
import com.intellij.util.ui.FormBuilder;
import org.huxerui.jetbrains.HuxerUINotifications;
import org.huxerui.jetbrains.PlatformNames;
import org.huxerui.jetbrains.cli.HuxerUIBuildOptions;
import org.huxerui.jetbrains.cli.HuxerUICommand;
import org.huxerui.jetbrains.cli.HuxerUIIosSigning;
import org.huxerui.jetbrains.cli.HuxerUIIosSigningAction;
import org.huxerui.jetbrains.cli.HuxerUIIosSigningPanel;
import org.huxerui.jetbrains.project.HuxerUIProjectService;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import javax.swing.JComponent;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

public final class HuxerUIBuildActionGroup extends ActionGroup implements DumbAware {
    public HuxerUIBuildActionGroup() {
        super("HuxerUI Build and Package", true);
        getTemplatePresentation().setDescription("Build or package a HuxerUI application");
        getTemplatePresentation().setIcon(AllIcons.Actions.Compile);
    }

    @Override
    public @NotNull ActionUpdateThread getActionUpdateThread() {
        return ActionUpdateThread.BGT;
    }

    @Override
    public AnAction @NotNull [] getChildren(@Nullable AnActionEvent event) {
        Project project = event == null ? null : event.getProject();
        if (project == null) {
            return AnAction.EMPTY_ARRAY;
        }
        HuxerUIProjectService service = HuxerUIProjectService.Get(project);
        if (service.IsMcppProject()) {
            Path directory = HuxerUICommand.ProjectRoot(project);
            return new AnAction[]{
                    DumbAwareAction.create("Build Debug", ignored -> BuildMcpp(project, directory, "debug")),
                    DumbAwareAction.create("Build Release", ignored -> BuildMcpp(project, directory, "release"))
            };
        }
        Path root = service.ApplicationRoot();
        if (root == null) {
            return AnAction.EMPTY_ARRAY;
        }
        List<String> platforms = service.BuildablePlatforms();
        List<AnAction> actions = new ArrayList<>();
        if (platforms.size() > 1) {
            String all_platforms = String.join(",", platforms);
            DefaultActionGroup all = new DefaultActionGroup("All Available Platforms", true);
            AddActions(all, project, service, root, all_platforms, false);
            actions.add(all);
        }
        for (String platform : platforms) {
            DefaultActionGroup target = new DefaultActionGroup(PlatformNames.DisplayName(platform), true);
            AddActions(target, project, service, root, platform, true);
            actions.add(target);
        }
        Path dist = root.resolve("dist");
        if (Files.isDirectory(dist) && RevealFileAction.isDirectoryOpenSupported()) {
            actions.add(DumbAwareAction.create("Open Artifacts", ignored -> RevealFileAction.openDirectory(dist)));
        }
        return actions.toArray(AnAction[]::new);
    }

    private static void AddActions(DefaultActionGroup group, Project project, HuxerUIProjectService service,
            Path root, String platforms, boolean advanced) {
        boolean ios = advanced && platforms.equals("ios");
        group.add(DumbAwareAction.create("Build Debug", ignored -> Run(project, root, platforms, "build",
                ios ? new HuxerUIBuildOptions("debug").WithIosSigning(service.IosSigning().WithoutExportOptions())
                        : new HuxerUIBuildOptions("debug"))));
        group.add(DumbAwareAction.create("Build Release", ignored -> Run(project, root, platforms, "build",
                ios ? new HuxerUIBuildOptions("release").WithIosSigning(service.IosSigning().WithoutExportOptions())
                        : new HuxerUIBuildOptions("release"))));
        if (ios) {
            group.add(DumbAwareAction.create("Package Release (IPA)", ignored -> {
                if (!HuxerUIIosSigningAction.EnsureReadyForIosTarget(
                        project, root, HuxerUIIosSigning.Selection.Empty(), "package an iOS .ipa", "Save & Package")) {
                    return;
                }
                String saved_format = service.IosPackageFormat();
                String format = HuxerUIBuildOptions.IsIosIpaFormat(saved_format) ? saved_format : "development";
                HuxerUIIosSigning.Selection signing = service.IosSigning();
                Run(project, root, platforms, "package",
                        new HuxerUIBuildOptions("release").WithFormat(format).WithIosSigning(signing));
            }));
            group.add(DumbAwareAction.create("Package Simulator (.app)", ignored ->
                    Run(project, root, platforms, "package",
                            new HuxerUIBuildOptions("release").WithFormat("simulator"))));
        } else {
            group.add(DumbAwareAction.create("Package Release",
                    ignored -> Run(project, root, platforms, "package", new HuxerUIBuildOptions("release"))));
        }
        if (advanced) {
            group.addSeparator();
            group.add(DumbAwareAction.create("Build with Options...",
                    ignored -> RunWithOptions(project, root, platforms, "build")));
            group.add(DumbAwareAction.create("Package with Options...",
                    ignored -> RunWithOptions(project, root, platforms, "package")));
            if (ios) {
                group.addSeparator();
                group.add(DumbAwareAction.create("iOS Code Signing...",
                        ignored -> HuxerUIIosSigningAction.ShowDialog(project)));
                group.add(DumbAwareAction.create("Open in Xcode",
                        ignored -> HuxerUIIosSigningAction.OpenInXcode(project, service.IosSigning())));
            }
        }
    }

    @Override
    public void update(@NotNull AnActionEvent event) {
        Project project = event.getProject();
        HuxerUIProjectService service = project == null ? null : HuxerUIProjectService.Get(project);
        boolean mcpp = service != null && service.IsMcppProject();
        boolean visible = mcpp || service != null && service.ApplicationRoot() != null;
        event.getPresentation().setVisible(visible);
        event.getPresentation().setEnabled(visible && HuxerUICommand.IsProjectTrusted(project)
                && (mcpp || service.SdkCli() != null) && !service.HasActiveTask());
    }

    private static void BuildMcpp(Project project, Path root, String configuration) {
        HuxerUIBuildTask.Queue(project, "Build HuxerUI mcpp (" + configuration + ")", root, () -> {
            HuxerUICommand.RequireTrusted(project);
            return HuxerUICommand.Mcpp(root, "build", configuration);
        }, null);
    }

    private static void RunWithOptions(Project project, Path root, String platform, String operation) {
        OptionsDialog dialog = new OptionsDialog(project, platform, operation);
        if (dialog.showAndGet()) {
            HuxerUIBuildOptions options = dialog.Options();
            if (platform.equals("ios")) {
                HuxerUIProjectService service = HuxerUIProjectService.Get(project);
                if (service != null) {
                    boolean simulator_package = operation.equals("package") && options.format().equals("simulator");
                    if (!simulator_package) {
                        var current = service.IosSigning();
                        service.SetIosSigning(new HuxerUIIosSigning.Selection(
                                options.team(),
                                options.sign_identity(),
                                options.provisioning_profile(),
                                operation.equals("package") && HuxerUIBuildOptions.IsIosIpaFormat(options.format())
                                        ? options.export_options() : current.export_options()
                        ));
                        if (operation.equals("package") && !options.format().isBlank()) {
                            service.SetIosPackageFormat(options.format());
                        }
                        try {
                            dialog.ApplyBundleIdOverride(root);
                        } catch (java.io.IOException error) {
                            HuxerUINotifications.error(project, "Could not update Local.xcconfig", error.getMessage());
                        }
                    }
                }
            }
            Run(project, root, platform, operation, options);
        }
    }

    private static void Run(Project project, Path root, String platforms, String operation,
            HuxerUIBuildOptions options) {
        String title = (operation.equals("package") ? "Package HuxerUI " : "Build HuxerUI ")
                + platforms + " (" + options.configuration() + ")";
        HuxerUIBuildTask.Queue(project, title, root,
                () -> HuxerUICommand.Create(project, root, options.Arguments(operation, platforms)), null);
    }

    private record FormatChoice(String value, String label) {
        @Override
        public String toString() {
            return label;
        }
    }

    private static List<FormatChoice> FormatChoices(String platform) {
        return switch (platform) {
            case "linux" -> List.of(
                    new FormatChoice("", "AppImage (default)"),
                    new FormatChoice("appimage", "AppImage"),
                    new FormatChoice("deb", "Deb (.deb)"),
                    new FormatChoice("rpm", "RPM (.rpm)")
            );
            case "ios" -> List.of(
                    new FormatChoice("development", "Development (.ipa)"),
                    new FormatChoice("ad-hoc", "Ad Hoc (.ipa)"),
                    new FormatChoice("app-store", "App Store (.ipa)"),
                    new FormatChoice("enterprise", "Enterprise (.ipa)"),
                    new FormatChoice("xcarchive", "Xcode Archive (.xcarchive)"),
                    new FormatChoice("simulator", "Simulator (.app)")
            );
            default -> List.of();
        };
    }

    private static final class OptionsDialog extends DialogWrapper {
        private final ComboBox<String> configuration_ = new ComboBox<>(new String[]{"debug", "release"});
        private final JBTextField abis_ = new JBTextField(24);
        private final ComboBox<String> optimization_ = new ComboBox<>(new String[]{"", "default", "size", "minsize"});
        private final ComboBox<String> lto_ = new ComboBox<>(new String[]{"", "on", "off"});
        private final @Nullable ComboBox<FormatChoice> format_;
        private final @Nullable HuxerUIIosSigningPanel ios_signing_;
        private final @Nullable TextFieldWithBrowseButton export_options_;
        private final String platform_;
        private final String operation_;

        private OptionsDialog(Project project, String platform, String operation) {
            super(project);
            platform_ = platform;
            operation_ = operation;
            boolean packaging = operation.equals("package");
            boolean ios = platform.equals("ios");
            setTitle((packaging ? "Package HuxerUI for " : "Build HuxerUI for ") + PlatformNames.DisplayName(platform));
            setOKButtonText(packaging ? "Package" : "Build");
            configuration_.setSelectedItem(packaging ? "release" : "debug");
            abis_.getEmptyText().setText("SDK default");

            HuxerUIProjectService service = HuxerUIProjectService.Get(project);
            List<FormatChoice> choices = packaging ? FormatChoices(platform) : List.of();
            if (!choices.isEmpty()) {
                format_ = new ComboBox<>(choices.toArray(FormatChoice[]::new));
                if (ios) {
                    String saved = service == null ? "" : service.IosPackageFormat();
                    FormatChoice preferred = choices.stream()
                            .filter(c -> c.value().equals(saved))
                            .findFirst()
                            .orElse(choices.getFirst());
                    format_.setSelectedItem(preferred);
                }
            } else {
                format_ = null;
            }

            if (ios) {
                ios_signing_ = new HuxerUIIosSigningPanel(project, "Project default (Auto)", "Automatic (Xcode managed)");
                if (service != null) {
                    ios_signing_.SetSelection(service.IosSigning());
                }
            } else {
                ios_signing_ = null;
            }

            if (ios && packaging) {
                export_options_ = new TextFieldWithBrowseButton();
                export_options_.addBrowseFolderListener(project,
                        FileChooserDescriptorFactory.createSingleFileDescriptor("plist")
                                .withTitle("Select ExportOptions.plist"));
                if (service != null && !service.IosSigning().export_options().isEmpty()) {
                    export_options_.setText(service.IosSigning().export_options());
                }
            } else {
                export_options_ = null;
            }
            if (ios && format_ != null) {
                format_.addActionListener(event -> UpdateIosFormatDependentControls());
                UpdateIosFormatDependentControls();
            }
            init();
        }

        private String SelectedFormat() {
            return format_ != null && format_.getSelectedItem() instanceof FormatChoice choice ? choice.value() : "";
        }

        private void UpdateIosFormatDependentControls() {
            String selected_format = SelectedFormat();
            boolean simulator = "simulator".equals(selected_format);
            if (ios_signing_ != null) {
                ios_signing_.SetEnabled(!simulator);
            }
            if (export_options_ != null) {
                export_options_.setEnabled(HuxerUIBuildOptions.IsIosIpaFormat(selected_format));
            }
        }

        @Override
        protected JComponent createCenterPanel() {
            FormBuilder builder = FormBuilder.createFormBuilder()
                    .addLabeledComponent("Configuration", configuration_)
                    .addLabeledComponent("ABIs", abis_)
                    .addTooltip("Comma-separated. Available ABIs: " + String.join(", ", HuxerUIBuildOptions.Abis(platform_)))
                    .addLabeledComponent("Optimization", optimization_)
                    .addLabeledComponent("LTO", lto_);
            if (format_ != null) {
                builder.addLabeledComponent("Format", format_);
            }
            if (ios_signing_ != null) {
                ios_signing_.AddTo(builder);
            }
            if (export_options_ != null) {
                builder.addLabeledComponent("ExportOptions.plist", export_options_)
                        .addTooltip("Optional custom plist for iOS .ipa archive exports.");
            }
            return builder.getPanel();
        }

        @Override
        protected @Nullable ValidationInfo doValidate() {
            if (ios_signing_ != null) {
                String error = ios_signing_.ValidationError();
                if (error != null) {
                    return new ValidationInfo(error);
                }
            }
            try {
                Options().Arguments(operation_, platform_);
            } catch (IllegalArgumentException error) {
                return new ValidationInfo(error.getMessage(), abis_);
            }
            if (ios_signing_ != null) {
                String warning = ios_signing_.ValidationWarning();
                if (warning != null) {
                    return new ValidationInfo(warning).asWarning().withOKEnabled();
                }
            }
            return null;
        }

        private void ApplyBundleIdOverride(Path root) throws java.io.IOException {
            if (ios_signing_ != null) {
                ios_signing_.ApplyBundleIdOverride(root);
            }
        }

        private HuxerUIBuildOptions Options() {
            String format = SelectedFormat();
            boolean simulator_package = operation_.equals("package") && "simulator".equals(format);
            HuxerUIIosSigning.Selection signing = ios_signing_ == null || simulator_package
                    ? HuxerUIIosSigning.Selection.Empty() : ios_signing_.Selection();
            String export_options = export_options_ != null && export_options_.isEnabled()
                    ? export_options_.getText().strip() : "";
            return new HuxerUIBuildOptions(
                    configuration_.getItem(),
                    abis_.getText().strip(),
                    optimization_.getItem(),
                    lto_.getItem(),
                    format,
                    signing.team(),
                    signing.sign_identity(),
                    signing.provisioning_profile(),
                    export_options
            );
        }
    }
}
