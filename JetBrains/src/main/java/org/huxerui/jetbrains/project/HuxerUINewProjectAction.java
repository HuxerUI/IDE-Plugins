package org.huxerui.jetbrains.project;

import com.intellij.ide.impl.ProjectUtil;
import com.intellij.openapi.actionSystem.ActionUpdateThread;
import com.intellij.openapi.actionSystem.AnActionEvent;
import com.intellij.openapi.fileChooser.FileChooserDescriptorFactory;
import com.intellij.openapi.progress.ProcessCanceledException;
import com.intellij.openapi.progress.ProgressIndicator;
import com.intellij.openapi.progress.ProgressManager;
import com.intellij.openapi.project.DumbAwareAction;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.ui.ComboBox;
import com.intellij.openapi.ui.DialogWrapper;
import com.intellij.openapi.ui.Messages;
import com.intellij.openapi.ui.TextFieldWithBrowseButton;
import com.intellij.openapi.ui.ValidationInfo;
import com.intellij.openapi.vfs.LocalFileSystem;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.ui.DocumentAdapter;
import com.intellij.ui.components.JBCheckBox;
import com.intellij.ui.components.JBTextField;
import com.intellij.util.ui.FormBuilder;
import com.intellij.util.ui.JBUI;
import org.huxerui.jetbrains.PlatformNames;
import org.huxerui.jetbrains.sdk.HuxerUISdk;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import javax.swing.JComponent;
import javax.swing.JPanel;
import javax.swing.event.DocumentEvent;
import java.awt.GridLayout;
import java.nio.file.Files;
import java.nio.file.InvalidPathException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Native project creation wizard dialog for Android Studio (registered via huxerui-android-studio.xml).
 */
public final class HuxerUINewProjectAction extends DumbAwareAction {
    @Override
    public @NotNull ActionUpdateThread getActionUpdateThread() {
        return ActionUpdateThread.BGT;
    }

    @Override
    public void actionPerformed(@NotNull AnActionEvent event) {
        Project project = event.getProject();
        var dialog = new CreateProjectDialog(project);
        if (!dialog.showAndGet()) {
            return;
        }
        Path destination = dialog.Destination();
        boolean application = dialog.IsApplication();
        String build_system = dialog.BuildSystem();
        String project_id = dialog.ProjectId();
        List<String> platforms = dialog.SelectedPlatforms();
        String template = dialog.Template();
        boolean include_agent_skills = dialog.IncludeAgentSkills();
        HuxerUISdk sdk = dialog.Sdk();
        if (sdk == null) {
            return;
        }

        try {
            ProgressManager.getInstance().runProcessWithProgressSynchronously(() -> {
                ProgressIndicator indicator = ProgressManager.getInstance().getProgressIndicator();
                try {
                    Files.createDirectories(destination.getParent());
                    HuxerUIProjectGenerator.CreateWithCli(
                            destination, sdk.home(), sdk.cli(), application,
                            build_system, project_id, platforms, template, include_agent_skills, indicator);
                    if ("cmake".equals(build_system)) {
                        org.huxerui.jetbrains.settings.HuxerUISettings.getInstance().RememberProjectId(project_id);
                    }
                    AndroidStudioHostIntegration.PrepareNewProject(destination, sdk.home());
                    VirtualFile root = LocalFileSystem.getInstance().refreshAndFindFileByNioFile(destination);
                    if (root != null) {
                        root.refresh(false, true);
                    }
                } catch (ProcessCanceledException error) {
                    throw error;
                } catch (Exception error) {
                    throw new IllegalStateException(error.getMessage(), error);
                }
            }, "Create HuxerUI Project", true, project);
        } catch (ProcessCanceledException ignored) {
            return;
        } catch (RuntimeException error) {
            Messages.showErrorDialog(project, RootMessage(error), "Create HuxerUI Project");
            return;
        }

        Project opened = ProjectUtil.openOrImport(destination, project, false);
        if (opened != null) {
            var service = HuxerUIProjectService.Get(opened);
            service.InvalidateModel();
            service.SetSdkOverride(sdk.home().toString());
            HuxerUIProjectStartupActivity.Activate(opened);
        }
    }

    private static String RootMessage(Throwable error) {
        Throwable current = error;
        while (current.getCause() != null) {
            current = current.getCause();
        }
        String message = current.getMessage();
        return message == null || message.isBlank() ? current.getClass().getSimpleName() : message;
    }

    private static final class CreateProjectDialog extends DialogWrapper {
        private final ComboBox<String> kind_ = new ComboBox<>(new String[]{"HuxerUI App", "HuxerUI Library"});
        private final ComboBox<String> build_system_ = new ComboBox<>(new String[]{"CMake", "mcpp"});
        private final JBTextField name_ = new JBTextField("MyHuxerApp");
        private final TextFieldWithBrowseButton parent_ = new TextFieldWithBrowseButton();
        private final JBTextField project_id_ = new JBTextField();
        private boolean id_manually_edited_;
        private boolean updating_id_;
        private final ComboBox<String> template_ = new ComboBox<>(new String[]{"App", "Navigation"});
        private final Map<String, JBCheckBox> platforms_ = new LinkedHashMap<>();
        private final JPanel platforms_panel_ = new JPanel(new GridLayout(0, 3, JBUI.scale(8), 0));
        private final JBCheckBox include_agent_skills_ =
                new JBCheckBox("Include AI agent skills (.agents/skills)", true);
        private final HuxerUIProjectSdkSelector sdk_ = new HuxerUIProjectSdkSelector(this::RefreshState);

        CreateProjectDialog(@Nullable Project project) {
            super(project, true);
            setTitle("New HuxerUI Project");
            setOKButtonText("Create");

            String initial_parent = project != null && project.getBasePath() != null
                    ? Path.of(project.getBasePath()).getParent() != null
                            ? Path.of(project.getBasePath()).getParent().toString()
                            : project.getBasePath()
                    : System.getProperty("user.home", ".");
            parent_.setText(initial_parent);
            parent_.addBrowseFolderListener(project,
                    FileChooserDescriptorFactory.createSingleFolderDescriptor()
                            .withTitle("Select Parent Directory"));

            String saved_prefix = org.huxerui.jetbrains.settings.HuxerUISettings.getInstance().ProjectIdPrefix();
            project_id_.getEmptyText().setText("Optional, for example "
                    + (saved_prefix.isEmpty() ? "com.example.myapp" : saved_prefix + ".myapp"));
            if (!saved_prefix.isEmpty()) {
                String initial_id = org.huxerui.jetbrains.settings.HuxerUISettings.DefaultProjectId(
                        saved_prefix, name_.getText());
                if (!initial_id.isEmpty()) {
                    updating_id_ = true;
                    try {
                        project_id_.setText(initial_id);
                    } finally {
                        updating_id_ = false;
                    }
                }
            }
            project_id_.getDocument().addDocumentListener(new DocumentAdapter() {
                @Override
                protected void textChanged(@NotNull DocumentEvent e) {
                    if (!updating_id_) {
                        id_manually_edited_ = !project_id_.getText().trim().isEmpty();
                    }
                }
            });
            name_.getDocument().addDocumentListener(new DocumentAdapter() {
                @Override
                protected void textChanged(@NotNull DocumentEvent e) {
                    if (id_manually_edited_ || saved_prefix.isEmpty()) {
                        return;
                    }
                    String suggested = org.huxerui.jetbrains.settings.HuxerUISettings.DefaultProjectId(
                            saved_prefix, name_.getText());
                    if (!suggested.isEmpty()) {
                        updating_id_ = true;
                        try {
                            project_id_.setText(suggested);
                        } finally {
                            updating_id_ = false;
                        }
                    }
                }
            });
            for (String platform : HuxerUIProjectService.all_platforms) {
                JBCheckBox box = new JBCheckBox(PlatformNames.DisplayName(platform), !platform.equals("web"));
                box.addActionListener(e -> RefreshState());
                platforms_.put(platform, box);
                platforms_panel_.add(box);
            }

            kind_.addActionListener(e -> {
                boolean app = IsApplication();
                platforms_.forEach((platform, box) -> box.setSelected(app && !platform.equals("web")));
                RefreshState();
            });
            build_system_.addActionListener(e -> RefreshState());
            parent_.getTextField().getDocument().addDocumentListener(new DocumentAdapter() {
                @Override
                protected void textChanged(@NotNull DocumentEvent e) {
                    sdk_.Discover(parent_.getText());
                }
            });

            init();
            sdk_.Discover(initial_parent);
            RefreshState();
        }

        @Override
        protected @NotNull JComponent createCenterPanel() {
            JPanel panel = FormBuilder.createFormBuilder()
                    .addLabeledComponent("Project type:", kind_)
                    .addLabeledComponent("Build system:", build_system_)
                    .addLabeledComponent("Name:", name_)
                    .addLabeledComponent("Location:", parent_)
                    .addLabeledComponent("Project ID:", project_id_)
                    .addLabeledComponent("Platforms:", platforms_panel_)
                    .addLabeledComponent("Template:", template_)
                    .addLabeledComponent("AI skills:", include_agent_skills_)
                    .addLabeledComponent("HuxerUI SDK:", sdk_)
                    .getPanel();
            panel.setPreferredSize(JBUI.size(520, 330));
            return panel;
        }

        @Override
        protected @Nullable ValidationInfo doValidate() {
            String name = name_.getText().trim();
            if (!HuxerUIProjectGenerator.IsValidProjectName(name, IsApplication())) {
                return new ValidationInfo(IsApplication()
                        ? "App name must start with a letter and contain letters, digits, '_' or '-'."
                        : "Library name must contain non-empty letter or digit segments separated by '_' or '-'.",
                        name_);
            }
            String parent_text = parent_.getText().trim();
            if (parent_text.isEmpty()) {
                return new ValidationInfo("Select a parent directory.", parent_);
            }
            try {
                Path target = Path.of(parent_text).resolve(name);
                if (Files.exists(target)) {
                    return new ValidationInfo("Directory already exists: " + target, name_);
                }
            } catch (InvalidPathException error) {
                return new ValidationInfo("Enter a valid directory path.", parent_);
            }
            if (IsCMake()) {
                String id = project_id_.getText().trim();
                if (!id.isEmpty() && !HuxerUIProjectGenerator.IsValidApplicationId(id)) {
                    return new ValidationInfo(
                            "Project ID must be a lowercase reverse-domain identifier, for example com.example.myapp.",
                            project_id_);
                }
                if (IsApplication() && SelectedPlatforms().isEmpty()) {
                    return new ValidationInfo("An application requires at least one platform.", platforms_panel_);
                }
            }
            return sdk_.Validate();
        }

        @Override
        protected void dispose() {
            sdk_.Dispose();
            super.dispose();
        }

        private void RefreshState() {
            boolean cmake = IsCMake();
            boolean app = IsApplication();
            project_id_.setEnabled(cmake);
            platforms_.values().forEach(box -> box.setEnabled(cmake));
            template_.setEnabled(!cmake && app);
        }

        boolean IsApplication() {
            return kind_.getSelectedIndex() == 0;
        }

        boolean IsCMake() {
            return build_system_.getSelectedIndex() == 0;
        }

        String BuildSystem() {
            return IsCMake() ? "cmake" : "mcpp";
        }

        String ProjectId() {
            return IsCMake() ? project_id_.getText().trim() : "";
        }

        String Template() {
            return template_.getSelectedIndex() == 1 ? "navigation" : "app";
        }

        boolean IncludeAgentSkills() {
            return include_agent_skills_.isSelected();
        }

        Path Destination() {
            return Path.of(parent_.getText().trim()).resolve(name_.getText().trim());
        }

        List<String> SelectedPlatforms() {
            if (!IsCMake()) {
                return List.of();
            }
            List<String> selected = new ArrayList<>();
            platforms_.forEach((platform, box) -> {
                if (box.isSelected()) {
                    selected.add(platform);
                }
            });
            return selected;
        }

        @Nullable HuxerUISdk Sdk() {
            return sdk_.Selection();
        }
    }
}
