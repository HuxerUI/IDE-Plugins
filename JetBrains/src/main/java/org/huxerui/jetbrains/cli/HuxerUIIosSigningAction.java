package org.huxerui.jetbrains.cli;

import com.intellij.execution.process.CapturingProcessHandler;
import com.intellij.openapi.actionSystem.ActionUpdateThread;
import com.intellij.openapi.actionSystem.AnActionEvent;
import com.intellij.openapi.progress.ProgressIndicator;
import com.intellij.openapi.progress.Task;
import com.intellij.openapi.project.DumbAwareAction;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.ui.DialogWrapper;
import com.intellij.openapi.ui.ValidationInfo;
import com.intellij.openapi.util.text.StringUtil;
import com.intellij.ui.components.JBLabel;
import com.intellij.util.ui.FormBuilder;
import org.huxerui.jetbrains.HuxerUINotifications;
import org.huxerui.jetbrains.project.HuxerUIProjectService;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import javax.swing.AbstractAction;
import javax.swing.Action;
import javax.swing.JComponent;
import java.awt.event.ActionEvent;
import java.io.IOException;
import java.nio.file.Path;

public final class HuxerUIIosSigningAction extends DumbAwareAction {
    @Override
    public @NotNull ActionUpdateThread getActionUpdateThread() {
        return ActionUpdateThread.BGT;
    }

    @Override
    public void update(@NotNull AnActionEvent event) {
        Project project = event.getProject();
        HuxerUIProjectService service = project == null ? null : HuxerUIProjectService.Get(project);
        boolean visible = service != null && service.ApplicationRoot() != null
                && service.BuildablePlatforms().contains("ios");
        event.getPresentation().setVisible(visible);
        event.getPresentation().setEnabled(visible && HuxerUICommand.IsProjectTrusted(project)
                && service.SdkCli() != null);
    }

    @Override
    public void actionPerformed(@NotNull AnActionEvent event) {
        Project project = event.getProject();
        if (project != null) {
            ShowDialog(project);
        }
    }

    public static boolean ShowDialog(Project project) {
        return ShowDialog(project, null, "Save");
    }

    public static boolean ShowDialog(Project project, @Nullable String prompt_banner, String ok_button_text) {
        HuxerUIProjectService service = HuxerUIProjectService.Get(project);
        if (service == null) {
            return false;
        }
        var dialog = new SigningDialog(project, service, prompt_banner, ok_button_text);
        if (!dialog.showAndGet()) {
            return false;
        }
        var current = service.IosSigning();
        var updated = dialog.Selection();
        service.SetIosSigning(new HuxerUIIosSigning.Selection(
                updated.team(),
                updated.sign_identity(),
                updated.provisioning_profile(),
                current.export_options()
        ));
        try {
            dialog.ApplyBundleIdOverride(service.ApplicationRoot());
        } catch (IOException error) {
            HuxerUINotifications.error(project, "Could not update Local.xcconfig", error.getMessage());
        }
        return true;
    }

    public static boolean EnsureReadyForIosTarget(
            Project project,
            Path app_root,
            HuxerUIIosSigning.Selection configuration_override,
            String target_description,
            String ok_button_text
    ) {
        HuxerUIProjectService service = HuxerUIProjectService.Get(project);
        if (service == null || app_root == null) {
            return true;
        }
        HuxerUIIosSigning.Selection effective = (configuration_override == null
                ? HuxerUIIosSigning.Selection.Empty() : configuration_override)
                .MergedWith(service.IosSigning())
                .Effective();
        boolean has_signing = effective.HasSigningConfig() || HuxerUIIosSigning.HasProjectSigningConfig(app_root);
        String bundle_id = HuxerUIIosSigning.ReadEffectiveBundleId(app_root);
        boolean placeholder_bundle = effective.provisioning_profile().isEmpty()
                && HuxerUIIosSigning.IsPlaceholderBundleId(bundle_id);
        if (has_signing && !placeholder_bundle) {
            return true;
        }
        String banner;
        String safe_bundle = StringUtil.escapeXmlEntities(bundle_id);
        String safe_target = StringUtil.escapeXmlEntities(target_description);
        if (!has_signing && placeholder_bundle) {
            banner = "<html><body style='width:420px'>Configure an Apple Developer Team and a unique Bundle ID to "
                    + safe_target + ".</body></html>";
        } else if (!has_signing) {
            banner = "<html><body style='width:420px'>Select an Apple Developer Team (or Provisioning Profile) to "
                    + safe_target + ".</body></html>";
        } else {
            banner = "<html><body style='width:420px'>Bundle ID <b>" + safe_bundle
                    + "</b> is usually taken on Apple Developer Portal. "
                    + "Change it locally (saved to Local.xcconfig) before continuing.</body></html>";
        }
        return ShowDialog(project, banner, ok_button_text);
    }

    public static void OpenInXcode(Project project, HuxerUIIosSigning.Selection signing) {
        HuxerUIProjectService service = HuxerUIProjectService.Get(project);
        Path root = service == null ? null : service.ApplicationRoot();
        if (root == null) {
            return;
        }
        new Task.Backgroundable(project, "Open HuxerUI iOS Project in Xcode", true) {
            private Exception failure_;

            @Override
            public void run(@NotNull ProgressIndicator indicator) {
                indicator.setIndeterminate(true);
                try {
                    var command = HuxerUICommand.Create(project, root, HuxerUIBuildOptions.OpenIosArguments(signing));
                    HuxerUICommand.RequireSuccess(
                            new CapturingProcessHandler(command).runProcessWithProgressIndicator(indicator, 30_000));
                } catch (Exception error) {
                    failure_ = error;
                }
            }

            @Override
            public void onSuccess() {
                if (failure_ != null && !project.isDisposed()) {
                    HuxerUINotifications.error(project, "Could not open Xcode", failure_.getMessage());
                }
            }
        }.queue();
    }

    private static final class SigningDialog extends DialogWrapper {
        private final Project project_;
        private final @Nullable String prompt_banner_;
        private final HuxerUIIosSigningPanel panel_;

        private SigningDialog(
                Project project,
                HuxerUIProjectService service,
                @Nullable String prompt_banner,
                String ok_button_text
        ) {
            super(project);
            project_ = project;
            prompt_banner_ = prompt_banner;
            panel_ = new HuxerUIIosSigningPanel(project, "Project default (Auto)", "Automatic (Xcode managed)");
            panel_.SetSelection(service.IosSigning());
            setTitle("iOS Code Signing");
            setOKButtonText(ok_button_text);
            init();
        }

        @Override
        protected JComponent createCenterPanel() {
            FormBuilder builder = FormBuilder.createFormBuilder();
            if (prompt_banner_ != null && !prompt_banner_.isBlank()) {
                builder.addComponent(new JBLabel(prompt_banner_));
            }
            panel_.AddTo(builder);
            builder.addTooltip("Bundle ID overrides are written to platform/ios/Config/Local.xcconfig (gitignored).");
            return builder.getPanel();
        }

        @Override
        protected Action @NotNull [] createLeftSideActions() {
            return new Action[]{
                    new AbstractAction("Open in Xcode") {
                        @Override
                        public void actionPerformed(ActionEvent e) {
                            OpenInXcode(project_, panel_.Selection());
                        }
                    }
            };
        }

        @Override
        protected @Nullable ValidationInfo doValidate() {
            String error = panel_.ValidationError();
            if (error != null) {
                return new ValidationInfo(error);
            }
            String warning = panel_.ValidationWarning();
            return warning == null ? null : new ValidationInfo(warning).asWarning().withOKEnabled();
        }

        private HuxerUIIosSigning.Selection Selection() {
            return panel_.Selection();
        }

        private void ApplyBundleIdOverride(@Nullable Path app_root) throws IOException {
            panel_.ApplyBundleIdOverride(app_root);
        }
    }
}
