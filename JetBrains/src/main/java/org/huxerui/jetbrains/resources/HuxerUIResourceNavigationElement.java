package org.huxerui.jetbrains.resources;

import com.intellij.lang.Language;
import com.intellij.openapi.fileEditor.OpenFileDescriptor;
import com.intellij.openapi.util.TextRange;
import com.intellij.psi.PsiElement;
import com.intellij.psi.PsiFile;
import com.intellij.psi.impl.FakePsiElement;
import org.jetbrains.annotations.Nullable;

final class HuxerUIResourceNavigationElement extends FakePsiElement {
    private final PsiFile file_;
    final HuxerUIResourceIndex.Entry entry_;
    private final Language language_;

    HuxerUIResourceNavigationElement(PsiFile file, HuxerUIResourceIndex.Entry entry, Language language) {
        file_ = file;
        entry_ = entry;
        language_ = language;
    }

    @Override
    public Language getLanguage() {
        return language_;
    }

    @Override
    public PsiElement getParent() {
        return file_;
    }

    @Override
    public PsiFile getContainingFile() {
        return file_;
    }

    @Override
    public String getName() {
        return entry_.identifier();
    }

    @Override
    public String getPresentableText() {
        return entry_.identifier();
    }

    @Override
    public @Nullable String getLocationString() {
        return file_.getVirtualFile().getName();
    }

    @Override
    public int getTextOffset() {
        return entry_.offset();
    }

    @Override
    public TextRange getTextRange() {
        return TextRange.from(entry_.offset(), 0);
    }

    @Override
    public void navigate(boolean request_focus) {
        new OpenFileDescriptor(getProject(), file_.getVirtualFile(), entry_.offset()).navigate(request_focus);
    }

    @Override
    public boolean canNavigate() {
        return file_.isValid() && file_.getVirtualFile().isValid();
    }

    @Override
    public boolean canNavigateToSource() {
        return canNavigate();
    }
}
