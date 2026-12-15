package org.huxerui.jetbrains.resources;

import com.intellij.codeInsight.navigation.actions.GotoDeclarationHandler;
import com.intellij.openapi.editor.Editor;
import com.intellij.openapi.project.Project;
import com.intellij.psi.PsiElement;
import com.intellij.psi.PsiFile;
import com.intellij.psi.PsiManager;
import org.jetbrains.annotations.Nullable;

public final class HuxerUIResourceGotoHandler implements GotoDeclarationHandler {
    @Override
    public PsiElement @Nullable [] getGotoDeclarationTargets(
            @Nullable PsiElement source_element,
            int offset,
            Editor editor
    ) {
        PsiElement target = source_element == null ? null : FindTarget(source_element.getContainingFile(), editor, offset);
        return target == null ? null : new PsiElement[]{target};
    }

    static @Nullable PsiElement FindTarget(@Nullable PsiFile source_file, Editor editor, int offset) {
        if (source_file == null) {
            return null;
        }
        String language = source_file.getLanguage().getID();
        if (!language.equals("C++") && !language.equals("ObjectiveC")) {
            return null;
        }
        ResourceReference reference = ResourceReference.At(editor.getDocument().getCharsSequence(), offset);
        int position = Math.min(offset, source_file.getTextLength() - 1);
        if (reference == null || position < 0 || !ResourceReference.IsCode(source_file.findElementAt(position))) {
            return null;
        }

        Project project = source_file.getProject();
        var entry = HuxerUIResourceIndex.Find(project, reference, source_file.getVirtualFile())
                .get(reference.identifier());
        if (entry == null) {
            return null;
        }
        PsiFile psi_file = PsiManager.getInstance(project).findFile(entry.file());
        if (psi_file == null) {
            return null;
        }
        return new HuxerUIResourceNavigationElement(psi_file, entry, source_file.getLanguage());
    }
}
