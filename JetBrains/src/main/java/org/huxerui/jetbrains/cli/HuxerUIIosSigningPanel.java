package org.huxerui.jetbrains.cli;

import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.application.ModalityState;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.ui.ComboBox;
import com.intellij.openapi.util.text.StringUtil;
import com.intellij.openapi.vfs.LocalFileSystem;
import com.intellij.ui.DocumentAdapter;
import com.intellij.ui.JBColor;
import com.intellij.ui.SimpleListCellRenderer;
import com.intellij.ui.components.JBLabel;
import com.intellij.ui.components.JBTextField;
import com.intellij.util.ui.FormBuilder;
import com.intellij.util.ui.JBUI;
import com.intellij.util.ui.UIUtil;
import org.huxerui.jetbrains.project.HuxerUIProjectService;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import javax.swing.JButton;
import javax.swing.JList;
import javax.swing.JPanel;
import javax.swing.event.DocumentEvent;
import java.awt.BorderLayout;
import java.awt.FlowLayout;
import java.io.IOException;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;

public final class HuxerUIIosSigningPanel {
    public record Choice(String value, String label, String tooltip) {
        public Choice(String value, String label) {
            this(value, label, label);
        }

        @Override
        public String toString() {
            return label;
        }
    }

    private static final Choice PROTOTYPE = new Choice("", "0123456789012345678901234567890123456789");
    private static final int COMBO_WIDTH = 340;

    private final Project project_;
    private final String default_team_label_;
    private final String default_profile_label_;
    private final String automatic_cert_label_;
    private final boolean show_bundle_id_;
    private final JBTextField bundle_id_ = new JBTextField();
    private final JButton suggest_bundle_id_ = new JButton("Use Suggested");
    private final JButton reset_bundle_id_ = new JButton("Reset");
    private final JPanel bundle_id_row_ = new JPanel(new BorderLayout(6, 0));
    private final ComboBox<Choice> team_ = new ComboBox<>();
    private final ComboBox<Choice> profile_ = new ComboBox<>();
    private final ComboBox<Choice> certificate_ = new ComboBox<>();
    private final JButton refresh_ = new JButton("Refresh");
    private final JBLabel status_ = new JBLabel();
    private final JPanel team_row_ = new JPanel(new BorderLayout(6, 0));
    private final AtomicLong generation_ = new AtomicLong();

    private HuxerUIIosSigning.Catalog catalog_ = HuxerUIIosSigning.Catalog.Empty();
    private String initial_bundle_id_ = "";
    private String base_bundle_id_ = "";
    private boolean has_local_bundle_override_;
    private boolean bundle_id_edited_;
    private boolean bundle_id_reset_;
    private String selected_team_ = "";
    private String selected_profile_ = "";
    private String selected_certificate_ = "";
    private boolean panel_enabled_ = true;
    private boolean loaded_once_;
    private boolean updating_;

    public HuxerUIIosSigningPanel(Project project, String default_team_label, String default_profile_label) {
        this(project, default_team_label, default_profile_label, "Managed by Xcode (Automatic)", true, true);
    }

    public HuxerUIIosSigningPanel(
            Project project,
            String default_team_label,
            String default_profile_label,
            String automatic_cert_label,
            boolean auto_refresh
    ) {
        this(project, default_team_label, default_profile_label, automatic_cert_label, auto_refresh, false);
    }

    public HuxerUIIosSigningPanel(
            Project project,
            String default_team_label,
            String default_profile_label,
            String automatic_cert_label,
            boolean auto_refresh,
            boolean show_bundle_id
    ) {
        project_ = project;
        default_team_label_ = default_team_label;
        default_profile_label_ = default_profile_label;
        automatic_cert_label_ = automatic_cert_label;
        show_bundle_id_ = show_bundle_id;

        ConfigureCombo(team_);
        ConfigureCombo(profile_);
        ConfigureCombo(certificate_);

        JPanel bundle_actions = new JPanel(new FlowLayout(FlowLayout.RIGHT, 4, 0));
        bundle_actions.setOpaque(false);
        bundle_actions.add(suggest_bundle_id_);
        bundle_actions.add(reset_bundle_id_);
        bundle_id_.setColumns(20);
        bundle_id_.setToolTipText("Saved locally to platform/ios/Config/Local.xcconfig (gitignored).");
        bundle_id_row_.add(bundle_id_, BorderLayout.CENTER);
        bundle_id_row_.add(bundle_actions, BorderLayout.EAST);

        team_row_.add(team_, BorderLayout.CENTER);
        team_row_.add(refresh_, BorderLayout.EAST);
        status_.setForeground(UIUtil.getContextHelpForeground());
        status_.setFont(UIUtil.getLabelFont(UIUtil.FontSize.SMALL));

        bundle_id_.getDocument().addDocumentListener(new DocumentAdapter() {
            @Override
            protected void textChanged(@NotNull DocumentEvent e) {
                if (updating_) {
                    return;
                }
                bundle_id_edited_ = true;
                bundle_id_reset_ = false;
                UpdateBundleIdButtons();
                UpdateStatus("");
            }
        });
        suggest_bundle_id_.addActionListener(event -> {
            String suggested = HuxerUIIosSigning.SuggestUniqueBundleId(CurrentBundleId(), selected_team_);
            bundle_id_.setText(suggested);
            bundle_id_edited_ = true;
            bundle_id_reset_ = false;
            UpdateBundleIdButtons();
            UpdateStatus("");
        });
        reset_bundle_id_.addActionListener(event -> {
            updating_ = true;
            try {
                bundle_id_.setText(base_bundle_id_);
            } finally {
                updating_ = false;
            }
            bundle_id_edited_ = true;
            bundle_id_reset_ = true;
            UpdateBundleIdButtons();
            UpdateStatus("");
        });

        team_.addActionListener(event -> {
            if (updating_) {
                return;
            }
            selected_team_ = SelectedValue(team_);
            ClearMismatchedForTeam();
            PopulateDetails();
            UpdateTooltips();
            UpdateBundleIdButtons();
            UpdateStatus("");
        });
        profile_.addActionListener(event -> {
            if (updating_) {
                return;
            }
            selected_profile_ = SelectedValue(profile_);
            if (selected_profile_.isEmpty()) {
                selected_certificate_ = "";
            } else {
                HuxerUIIosSigning.Profile profile = FindProfile(selected_profile_);
                HuxerUIIosSigning.Certificate cert = FindCertificate(selected_certificate_);
                if (profile != null && cert != null && !profile.team_id().isEmpty()
                        && !cert.team_id().isEmpty() && !cert.team_id().equals(profile.team_id())) {
                    selected_certificate_ = "";
                }
            }
            PopulateCertificates();
            UpdateTooltips();
            UpdateBundleIdButtons();
            UpdateStatus("");
        });
        certificate_.addActionListener(event -> {
            if (!updating_) {
                selected_certificate_ = SelectedValue(certificate_);
                UpdateTooltips();
            }
        });
        refresh_.addActionListener(event -> RefreshAsync());

        HuxerUIProjectService service = HuxerUIProjectService.Get(project);
        if (service != null) {
            catalog_ = service.CachedIosSigningCatalog();
            LoadBundleIdFromProject(service.ApplicationRoot());
        }
        PopulateAll();
        if (auto_refresh) {
            EnsureLoaded();
        }
    }

    private void LoadBundleIdFromProject(@Nullable Path app_root) {
        if (!show_bundle_id_ || app_root == null) {
            return;
        }
        String local = HuxerUIIosSigning.ReadLocalBundleId(app_root);
        String effective = HuxerUIIosSigning.ReadEffectiveBundleId(app_root);
        has_local_bundle_override_ = !local.isEmpty();
        initial_bundle_id_ = effective.isEmpty() ? catalog_.bundle_identifier() : effective;
        base_bundle_id_ = HuxerUIIosSigning.ReadBaseBundleId(app_root);
        if (!bundle_id_edited_) {
            updating_ = true;
            try {
                bundle_id_.setText(initial_bundle_id_);
            } finally {
                updating_ = false;
            }
        }
        UpdateBundleIdButtons();
    }

    private void UpdateBundleIdButtons() {
        if (!show_bundle_id_) {
            return;
        }
        String current = CurrentBundleId();
        boolean placeholder = HuxerUIIosSigning.IsPlaceholderBundleId(current);
        suggest_bundle_id_.setVisible(placeholder);
        suggest_bundle_id_.setEnabled(panel_enabled_ && placeholder);
        if (placeholder) {
            suggest_bundle_id_.setToolTipText("Set to " + HuxerUIIosSigning.SuggestUniqueBundleId(current, selected_team_)
                    + " in Local.xcconfig");
        }
        boolean can_reset = (has_local_bundle_override_ && !bundle_id_reset_)
                || (!base_bundle_id_.isEmpty() && !current.equals(base_bundle_id_));
        reset_bundle_id_.setVisible(can_reset);
        reset_bundle_id_.setEnabled(panel_enabled_ && can_reset);
    }

    private static void ConfigureCombo(ComboBox<Choice> combo) {
        combo.setPrototypeDisplayValue(PROTOTYPE);
        combo.setMinimumAndPreferredWidth(JBUI.scale(COMBO_WIDTH));
        combo.setRenderer(new SimpleListCellRenderer<>() {
            @Override
            public void customize(
                    JList<? extends Choice> list,
                    Choice value,
                    int index,
                    boolean selected,
                    boolean hasFocus
            ) {
                if (value == null) {
                    setText("");
                    setToolTipText(null);
                    return;
                }
                setText(value.label());
                setToolTipText(value.tooltip());
            }
        });
    }

    public void AddTo(FormBuilder builder) {
        if (show_bundle_id_) {
            builder.addLabeledComponent("Bundle ID (Local):", bundle_id_row_);
        }
        builder.addLabeledComponent("Signing Team:", team_row_)
                .addLabeledComponent("Provisioning Profile:", profile_)
                .addLabeledComponent("Certificate:", certificate_)
                .addComponentToRightColumn(status_);
    }

    public void EnsureLoaded() {
        if (loaded_once_) {
            return;
        }
        if (catalog_.teams().isEmpty() && catalog_.certificates().isEmpty() && catalog_.profiles().isEmpty()) {
            loaded_once_ = true;
            RefreshAsync();
        }
    }

    public void SetSelection(HuxerUIIosSigning.Selection selection) {
        var resolved = selection == null ? HuxerUIIosSigning.Selection.Empty() : selection.Effective();
        selected_team_ = resolved.team();
        selected_profile_ = resolved.provisioning_profile();
        selected_certificate_ = resolved.sign_identity();
        PopulateAll();
    }

    public HuxerUIIosSigning.Selection Selection() {
        return new HuxerUIIosSigning.Selection(
                selected_team_,
                selected_profile_.isEmpty() ? "" : selected_certificate_,
                selected_profile_,
                ""
        );
    }

    public void SetEnabled(boolean enabled) {
        panel_enabled_ = enabled;
        bundle_id_.setEnabled(enabled);
        team_.setEnabled(enabled);
        profile_.setEnabled(enabled);
        certificate_.setEnabled(enabled && !selected_profile_.isEmpty());
        refresh_.setEnabled(enabled);
        status_.setEnabled(enabled);
        UpdateBundleIdButtons();
    }

    public @Nullable String ValidationError() {
        if (!panel_enabled_ || !show_bundle_id_) {
            return null;
        }
        String current = CurrentBundleId();
        if (!current.isEmpty() && !HuxerUIIosSigning.IsValidBundleId(current)) {
            return "Bundle ID must be a reverse-domain identifier (for example com.yourname.myapp).";
        }
        return null;
    }

    public @Nullable String ValidationWarning() {
        if (!panel_enabled_) {
            return null;
        }
        String effective_bundle_id = EffectiveBundleId();
        if (!selected_profile_.isEmpty()) {
            HuxerUIIosSigning.Profile matched = FindProfile(selected_profile_);
            if (matched != null) {
                if (HuxerUIIosSigning.IsExpired(matched.expires())) {
                    String date = HuxerUIIosSigning.ShortDate(matched.expires());
                    return "Selected provisioning profile expired" + (date.isEmpty() ? "." : " on " + date + ".");
                }
                if (!effective_bundle_id.isEmpty()
                        && !HuxerUIIosSigning.BundleIdMatchesPattern(effective_bundle_id, matched.bundle_id_pattern())) {
                    return "Profile bundle ID (" + matched.bundle_id_pattern() + ") does not match "
                            + effective_bundle_id + ".";
                }
            }
        } else if (show_bundle_id_ && HuxerUIIosSigning.IsPlaceholderBundleId(effective_bundle_id)) {
            return "Bundle ID '" + effective_bundle_id
                    + "' is usually already taken on Apple Developer Portal. Click 'Use Suggested' or change it above.";
        }
        return null;
    }

    public void ApplyBundleIdOverride(@Nullable Path app_root) throws IOException {
        if (!show_bundle_id_ || !bundle_id_edited_ || app_root == null) {
            return;
        }
        String next = bundle_id_reset_ ? "" : CurrentBundleId();
        if (!bundle_id_reset_ && next.equals(base_bundle_id_)) {
            next = "";
        }
        HuxerUIIosSigning.WriteLocalBundleId(app_root, next);
        Path local_file = HuxerUIIosSigning.LocalXcconfigPath(app_root);
        LocalFileSystem.getInstance().refreshNioFiles(List.of(local_file, local_file.getParent()), true, false, null);
        HuxerUIProjectService service = HuxerUIProjectService.Get(project_);
        if (service != null) {
            service.ClearIosSigningCache();
        }
        bundle_id_edited_ = false;
    }

    public void RefreshAsync() {
        HuxerUIProjectService service = HuxerUIProjectService.Get(project_);
        if (service == null || !HuxerUICommand.IsProjectTrusted(project_) || service.SdkCli() == null
                || !"macos".equals(HuxerUIProjectService.HostPlatformId())) {
            return;
        }
        long id = generation_.incrementAndGet();
        refresh_.setEnabled(false);
        UpdateStatus("Discovering iOS signing teams, certificates, and profiles…");
        ApplicationManager.getApplication().executeOnPooledThread(() -> {
            HuxerUIIosSigning.Catalog discovered = null;
            String error_message = null;
            try {
                discovered = service.RefreshIosSigning();
            } catch (Exception error) {
                error_message = error.getMessage();
            }
            HuxerUIIosSigning.Catalog result = discovered;
            String message = error_message;
            ApplicationManager.getApplication().invokeLater(() -> {
                if (project_.isDisposed() || id != generation_.get()) {
                    return;
                }
                refresh_.setEnabled(panel_enabled_);
                if (result != null) {
                    catalog_ = result;
                    if (show_bundle_id_ && !bundle_id_edited_ && !catalog_.bundle_identifier().isEmpty()) {
                        updating_ = true;
                        try {
                            bundle_id_.setText(catalog_.bundle_identifier());
                        } finally {
                            updating_ = false;
                        }
                        UpdateBundleIdButtons();
                    }
                    PopulateAll();
                } else {
                    UpdateStatus(ShortErrorMessage(message));
                }
            }, ModalityState.any());
        });
    }

    private String CurrentBundleId() {
        return bundle_id_.getText().strip();
    }

    private String EffectiveBundleId() {
        if (show_bundle_id_) {
            String typed = CurrentBundleId();
            if (!typed.isEmpty()) {
                return typed;
            }
        }
        return catalog_.bundle_identifier();
    }

    private void ClearMismatchedForTeam() {
        if (selected_team_.isEmpty()) {
            return;
        }
        if (!selected_profile_.isEmpty()) {
            HuxerUIIosSigning.Profile profile = FindProfile(selected_profile_);
            if (profile != null && !profile.team_id().isEmpty() && !profile.team_id().equals(selected_team_)) {
                selected_profile_ = "";
                selected_certificate_ = "";
            }
        }
        if (!selected_certificate_.isEmpty()) {
            HuxerUIIosSigning.Certificate cert = FindCertificate(selected_certificate_);
            if (cert != null && !cert.team_id().isEmpty() && !cert.team_id().equals(selected_team_)) {
                selected_certificate_ = "";
            }
        }
    }

    private void PopulateAll() {
        updating_ = true;
        try {
            team_.removeAllItems();
            Choice default_choice = new Choice("", default_team_label_);
            team_.addItem(default_choice);
            Choice matched = selected_team_.isEmpty() ? default_choice : null;
            for (HuxerUIIosSigning.Team team : catalog_.teams()) {
                String label = HuxerUIIosSigning.FormatTeam(team);
                Choice choice = new Choice(team.id(), label, label);
                team_.addItem(choice);
                if (team.id().equals(selected_team_)) {
                    matched = choice;
                }
            }
            if (matched == null && !selected_team_.isEmpty()) {
                matched = new Choice(selected_team_, selected_team_ + " (saved)");
                team_.insertItemAt(matched, 1);
            }
            team_.setSelectedItem(matched != null ? matched : default_choice);
        } finally {
            updating_ = false;
        }
        PopulateDetails();
        UpdateTooltips();
        UpdateBundleIdButtons();
        UpdateStatus("");
    }

    private void PopulateDetails() {
        updating_ = true;
        try {
            Instant now = Instant.now();
            profile_.removeAllItems();
            Choice default_profile = new Choice("", default_profile_label_);
            profile_.addItem(default_profile);
            Choice matched_profile = selected_profile_.isEmpty() ? default_profile : null;
            List<HuxerUIIosSigning.Profile> sorted = HuxerUIIosSigning.SortedProfiles(
                    catalog_.profiles(), selected_team_, now);
            for (HuxerUIIosSigning.Profile profile : sorted) {
                if (!selected_team_.isEmpty() && !profile.team_id().isEmpty()
                        && !profile.team_id().equals(selected_team_)
                        && !profile.uuid().equals(selected_profile_)
                        && !profile.name().equals(selected_profile_)) {
                    continue;
                }
                String label = HuxerUIIosSigning.FormatProfile(profile, now);
                String tooltip = ProfileTooltip(profile);
                Choice choice = new Choice(profile.uuid(), label, tooltip);
                profile_.addItem(choice);
                if (profile.uuid().equals(selected_profile_) || profile.name().equals(selected_profile_)) {
                    matched_profile = choice;
                }
            }
            if (matched_profile == null && !selected_profile_.isEmpty()) {
                matched_profile = new Choice(selected_profile_, selected_profile_ + " (saved)");
                profile_.insertItemAt(matched_profile, 1);
            }
            profile_.setSelectedItem(matched_profile != null ? matched_profile : default_profile);
        } finally {
            updating_ = false;
        }
        PopulateCertificates();
    }

    private void PopulateCertificates() {
        updating_ = true;
        try {
            certificate_.removeAllItems();
            if (selected_profile_.isEmpty()) {
                Choice managed = new Choice("", automatic_cert_label_,
                        "Select a Provisioning Profile to switch to manual signing and pick a specific certificate.");
                certificate_.addItem(managed);
                certificate_.setSelectedItem(managed);
                certificate_.setEnabled(false);
                return;
            }
            String filter_team = selected_team_;
            if (filter_team.isEmpty()) {
                HuxerUIIosSigning.Profile matched = FindProfile(selected_profile_);
                if (matched != null) {
                    filter_team = matched.team_id();
                }
            }
            Choice default_cert = new Choice("", "Automatic");
            certificate_.addItem(default_cert);
            Choice matched_cert = selected_certificate_.isEmpty() ? default_cert : null;
            for (HuxerUIIosSigning.Certificate cert : catalog_.certificates()) {
                if (!filter_team.isEmpty() && !cert.team_id().isEmpty()
                        && !cert.team_id().equals(filter_team)
                        && !cert.sha1().equals(selected_certificate_)
                        && !cert.name().equals(selected_certificate_)) {
                    continue;
                }
                String label = HuxerUIIosSigning.FormatCertificate(cert);
                String tooltip = CertificateTooltip(cert);
                Choice choice = new Choice(cert.sha1(), label, tooltip);
                certificate_.addItem(choice);
                if (cert.sha1().equals(selected_certificate_) || cert.name().equals(selected_certificate_)) {
                    matched_cert = choice;
                }
            }
            if (matched_cert == null && !selected_certificate_.isEmpty()) {
                matched_cert = new Choice(selected_certificate_, selected_certificate_ + " (saved)");
                certificate_.insertItemAt(matched_cert, 1);
            }
            certificate_.setSelectedItem(matched_cert != null ? matched_cert : default_cert);
            certificate_.setEnabled(panel_enabled_);
        } finally {
            updating_ = false;
        }
    }

    private void UpdateTooltips() {
        team_.setToolTipText(SelectedTooltip(team_));
        profile_.setToolTipText(SelectedTooltip(profile_));
        certificate_.setToolTipText(SelectedTooltip(certificate_));
    }

    private void UpdateStatus(String override) {
        if (!override.isBlank()) {
            status_.setForeground(UIUtil.getContextHelpForeground());
            status_.setText(WrapStatus(override));
            return;
        }
        String error = ValidationError();
        if (error != null) {
            status_.setForeground(JBUI.CurrentTheme.NotificationError.foregroundColor());
            status_.setText(WrapStatus(error));
            return;
        }
        String warning = ValidationWarning();
        if (warning != null) {
            status_.setForeground(new JBColor(0x9A5B00, 0xE2A43B));
            status_.setText(WrapStatus(warning));
            return;
        }
        status_.setForeground(UIUtil.getContextHelpForeground());
        StringBuilder info = new StringBuilder();
        String bundle_id = EffectiveBundleId();
        if (!show_bundle_id_ && !bundle_id.isEmpty()) {
            info.append("Bundle ID: ").append(bundle_id);
        }
        String mode = !selected_profile_.isEmpty()
                ? "Manual signing"
                : (!selected_team_.isEmpty() ? "Automatic signing" : "");
        if (!mode.isEmpty()) {
            if (!info.isEmpty()) {
                info.append(" · ");
            }
            info.append(mode);
        }
        status_.setText(WrapStatus(info.toString()));
    }

    private static String WrapStatus(String text) {
        if (text == null || text.isBlank()) {
            return "";
        }
        return "<html><body style='width:" + COMBO_WIDTH + "px'>"
                + StringUtil.escapeXmlEntities(text) + "</body></html>";
    }

    private @Nullable HuxerUIIosSigning.Profile FindProfile(String value) {
        return catalog_.profiles().stream()
                .filter(p -> p.uuid().equals(value) || p.name().equals(value))
                .findFirst().orElse(null);
    }

    private @Nullable HuxerUIIosSigning.Certificate FindCertificate(String value) {
        return catalog_.certificates().stream()
                .filter(c -> c.sha1().equals(value) || c.name().equals(value))
                .findFirst().orElse(null);
    }

    private static String ShortErrorMessage(@Nullable String message) {
        if (message == null || message.isBlank()) {
            return "Could not load iOS signing info.";
        }
        String first = message.lines().map(String::strip).filter(line -> !line.isEmpty()).findFirst()
                .orElse("Could not load iOS signing info.");
        return StringUtil.shortenTextWithEllipsis(first, 180, 0);
    }

    private static String CertificateTooltip(HuxerUIIosSigning.Certificate cert) {
        StringBuilder tip = new StringBuilder("<html>").append(StringUtil.escapeXmlEntities(cert.name()));
        tip.append("<br>SHA-1: ").append(StringUtil.escapeXmlEntities(cert.sha1()));
        if (!cert.team_id().isEmpty()) {
            tip.append("<br>Team: ").append(StringUtil.escapeXmlEntities(cert.team_id()));
        }
        if (!cert.expires().isEmpty()) {
            tip.append("<br>Expires: ").append(StringUtil.escapeXmlEntities(cert.expires()));
        }
        return tip.append("</html>").toString();
    }

    private static String ProfileTooltip(HuxerUIIosSigning.Profile profile) {
        StringBuilder tip = new StringBuilder("<html>").append(StringUtil.escapeXmlEntities(profile.name()));
        tip.append("<br>UUID: ").append(StringUtil.escapeXmlEntities(profile.uuid()));
        if (!profile.bundle_id_pattern().isEmpty()) {
            tip.append("<br>App ID: ").append(StringUtil.escapeXmlEntities(profile.bundle_id_pattern()));
        }
        if (!profile.team_id().isEmpty()) {
            tip.append("<br>Team: ").append(StringUtil.escapeXmlEntities(profile.team_id()));
        }
        if (!profile.expires().isEmpty()) {
            tip.append("<br>Expires: ").append(StringUtil.escapeXmlEntities(profile.expires()));
        }
        return tip.append("</html>").toString();
    }

    private static String SelectedValue(ComboBox<Choice> combo) {
        return combo.getSelectedItem() instanceof Choice choice ? choice.value() : "";
    }

    private static @Nullable String SelectedTooltip(ComboBox<Choice> combo) {
        return combo.getSelectedItem() instanceof Choice choice ? choice.tooltip() : null;
    }
}
