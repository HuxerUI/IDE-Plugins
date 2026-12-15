package org.huxerui.jetbrains.resources;

import com.intellij.codeInsight.completion.CompletionContributor;
import com.intellij.codeInsight.completion.CompletionParameters;
import com.intellij.codeInsight.completion.CompletionProvider;
import com.intellij.codeInsight.completion.CompletionResultSet;
import com.intellij.codeInsight.completion.CompletionType;
import com.intellij.codeInsight.lookup.LookupElementBuilder;
import com.intellij.openapi.project.DumbAware;
import com.intellij.openapi.util.text.StringUtil;
import com.intellij.patterns.PlatformPatterns;
import com.intellij.util.ProcessingContext;
import org.jetbrains.annotations.NotNull;

public final class HuxerUIResourceCompletionContributor extends CompletionContributor implements DumbAware {
    public HuxerUIResourceCompletionContributor() {
        extend(CompletionType.BASIC, PlatformPatterns.psiElement(), new CompletionProvider<>() {
            @Override
            protected void addCompletions(
                    @NotNull CompletionParameters parameters,
                    @NotNull ProcessingContext context,
                    @NotNull CompletionResultSet result
            ) {
                var project = parameters.getPosition().getProject();
                var resource = ResourceReference.Prefix(
                        parameters.getEditor().getDocument().getCharsSequence(), parameters.getOffset());
                if (resource == null || !ResourceReference.IsCode(parameters.getPosition())) {
                    return;
                }
                var entries = HuxerUIResourceIndex.Find(project, resource, parameters.getOriginalFile().getVirtualFile());
                CompletionResultSet matching = result.withPrefixMatcher(resource.identifier());
                for (var entry : entries.values()) {
                    var item = LookupElementBuilder.create(entry.identifier())
                            .withTypeText("HuxerUI " + resource.kind(), true);
                    if (!entry.value().isEmpty()) {
                        item = item.withTailText("  " + StringUtil.shortenTextWithEllipsis(entry.value(), 70, 0), true);
                    } else if (resource.kind().equals("images")) {
                        item = item.withExpensiveRenderer(HuxerUIResourceDocumentation.Thumbnail(entry));
                    }
                    matching.addElement(item);
                }
            }
        });
    }
}
