package org.huxerui.jetbrains.run;

import com.intellij.openapi.options.SettingsEditor;
import com.intellij.openapi.project.Project;
import com.intellij.ui.TitledSeparator;
import com.intellij.ui.components.JBCheckBox;
import com.intellij.ui.components.JBLabel;
import com.intellij.ui.components.JBTextField;
import com.intellij.util.ui.FormBuilder;
import org.huxerui.jetbrains.cli.HuxerUIBuildOptions;
import org.huxerui.jetbrains.cli.HuxerUIIosSigning;
import org.huxerui.jetbrains.cli.HuxerUIIosSigningPanel;
import org.huxerui.jetbrains.project.HuxerUIProjectService;
import org.jetbrains.annotations.NotNull;

import javax.swing.JComboBox;
import javax.swing.JComponent;
import javax.swing.JPanel;

final class HuxerUIRunConfigurationEditor extends SettingsEditor<HuxerUIRunConfiguration> {
    private final Project project_;
    private final JComboBox<HuxerUIDevice> device_ = new JComboBox<>();
    private final JComboBox<String> profile_ = new JComboBox<>(new String[]{"debug", "release"});
    private final JBCheckBox watch_ = new JBCheckBox("Rebuild and relaunch on source changes");
    private final JBTextField abis_ = new JBTextField();
    private final JComboBox<String> optimization_ = new JComboBox<>(new String[]{"", "default", "size", "minsize"});
    private final JComboBox<String> lto_ = new JComboBox<>(new String[]{"", "on", "off"});
    private final HuxerUIIosSigningPanel ios_signing_;
    private final JPanel ios_signing_section_;

    HuxerUIRunConfigurationEditor(Project project) {
        project_ = project;
        HuxerUIProjectService service = HuxerUIProjectService.Get(project);
        HuxerUIIosSigning.Selection defaults = service == null ? HuxerUIIosSigning.Selection.Empty() : service.IosSigning();
        String team_default = defaults.team().isEmpty()
                ? "Project default (Auto)" : "Project default (" + defaults.team() + ")";
        String profile_default = defaults.provisioning_profile().isEmpty()
                ? "Project default (Automatic)" : "Project default (Manual)";
        String cert_default = defaults.provisioning_profile().isEmpty()
                ? "Managed by Xcode (Automatic)" : "Project default";
        ios_signing_ = new HuxerUIIosSigningPanel(project, team_default, profile_default, cert_default, false);
        FormBuilder ios_builder = FormBuilder.createFormBuilder()
                .addComponent(new TitledSeparator("iOS Code Signing"));
        ios_signing_.AddTo(ios_builder);
        ios_signing_section_ = ios_builder.getPanel();
        ios_signing_section_.setVisible(false);

        abis_.getEmptyText().setText("SDK default");
        device_.addActionListener(event -> {
            HuxerUIDevice selected = device_.getSelectedItem() instanceof HuxerUIDevice item ? item : null;
            boolean cmake = selected == null || !selected.platform().equals("mcpp");
            boolean ios = selected != null && selected.platform().equals("ios");
            watch_.setEnabled(cmake);
            abis_.setEnabled(cmake);
            optimization_.setEnabled(cmake);
            lto_.setEnabled(cmake);
            ios_signing_section_.setVisible(ios);
            ios_signing_.SetEnabled(ios);
            if (ios) {
                ios_signing_.EnsureLoaded();
            }
            if (cmake && selected != null) {
                var platforms = HuxerUIBuildOptions.Abis(selected.platform());
                abis_.setToolTipText(platforms.isEmpty() ? null : String.join(", ", platforms));
            }
        });
        device_.setRenderer(new javax.swing.DefaultListCellRenderer() {
            @Override
            public java.awt.Component getListCellRendererComponent(
                    javax.swing.JList<?> list, Object value, int index, boolean selected, boolean focused
            ) {
                super.getListCellRendererComponent(list, value, index, selected, focused);
                if (value instanceof HuxerUIDevice device) {
                    setText(device.DisplayName());
                }
                return this;
            }
        });
    }

    @Override
    protected void resetEditorFrom(@NotNull HuxerUIRunConfiguration configuration) {
        device_.removeAllItems();
        HuxerUIProjectService service = HuxerUIProjectService.Get(project_);
        HuxerUIDevice selected = null;
        for (HuxerUIDevice device : service.Devices()) {
            if (device.IsReady()) {
                device_.addItem(device);
                if (device.platform().equals(configuration.GetPlatform())
                        && device.id().equals(configuration.GetDeviceId())) {
                    selected = device;
                }
            }
        }
        if (selected == null && !configuration.GetPlatform().isBlank()) {
            selected = new HuxerUIDevice(configuration.GetPlatform(), configuration.GetDeviceId(),
                    "Saved target (not connected)", "offline");
            device_.addItem(selected);
        }
        if (selected != null) {
            device_.setSelectedItem(selected);
        }
        profile_.setSelectedItem(configuration.GetProfile());
        watch_.setSelected(configuration.IsWatch());
        var options = configuration.BuildOptions();
        abis_.setText(options.abis());
        optimization_.setSelectedItem(options.optimization());
        lto_.setSelectedItem(options.lto());
        boolean ios = device_.getSelectedItem() instanceof HuxerUIDevice active && active.platform().equals("ios");
        ios_signing_.SetSelection(options.IosSigning());
        ios_signing_section_.setVisible(ios);
        ios_signing_.SetEnabled(ios);
        if (ios) {
            ios_signing_.EnsureLoaded();
        }
    }

    @Override
    protected void applyEditorTo(@NotNull HuxerUIRunConfiguration configuration) {
        HuxerUIDevice device = (HuxerUIDevice) device_.getSelectedItem();
        String platform = configuration.GetPlatform();
        if (device != null) {
            if (!device.platform().equals(configuration.GetPlatform()) || !device.id().equals(configuration.GetDeviceId())) {
                configuration.SetManaged(false);
            }
            configuration.SetPlatform(device.platform());
            configuration.SetDeviceId(device.id());
            platform = device.platform();
        }
        configuration.SetWatch(watch_.isEnabled() && watch_.isSelected());
        HuxerUIIosSigning.Selection signing = "ios".equals(platform)
                ? ios_signing_.Selection() : HuxerUIIosSigning.Selection.Empty();
        configuration.SetBuildOptions(new HuxerUIBuildOptions(
                (String) profile_.getSelectedItem(),
                abis_.getText().strip(),
                (String) optimization_.getSelectedItem(),
                (String) lto_.getSelectedItem(),
                "",
                signing.team(),
                signing.sign_identity(),
                signing.provisioning_profile(),
                ""
        ));
    }

    @Override
    protected @NotNull JComponent createEditor() {
        return FormBuilder.createFormBuilder()
                .addLabeledComponent(new JBLabel("Device:"), device_)
                .addLabeledComponent(new JBLabel("Configuration:"), profile_)
                .addLabeledComponent(new JBLabel("ABIs:"), abis_)
                .addLabeledComponent(new JBLabel("Optimization:"), optimization_)
                .addLabeledComponent(new JBLabel("LTO:"), lto_)
                .addLabeledComponent(new JBLabel("Watch:"), watch_)
                .addComponent(ios_signing_section_)
                .getPanel();
    }
}
