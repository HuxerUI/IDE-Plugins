import * as path from 'node:path';
import * as vscode from 'vscode';
import { matchFunction, previewFile, PreviewFunction, previewFunctions, PreviewTarget } from './previewFunctions';
import { excludeGenerated, hostTarget, Project, ProjectStore } from './projects';

function owner(store: ProjectStore, uri: vscode.Uri) {
  return store.owners(uri).find(project => project.buildSystem === 'cmake');
}

export function registerPreviewLenses(context: vscode.ExtensionContext, store: ProjectStore,
                                      show: (project: Project, target: PreviewTarget) => Promise<void>) {
  if (!hostTarget) return;
  const command = 'huxerui.previewFunction';
  context.subscriptions.push(vscode.languages.registerCodeLensProvider({ language: 'cpp', scheme: 'file' }, {
    onDidChangeCodeLenses: store.onRefresh,
    async provideCodeLenses(document, token) {
      if (!vscode.workspace.isTrusted || !previewFile.test(document.fileName)) return [];
      await store.all();
      if (token.isCancellationRequested || !owner(store, document.uri)) return [];
      const functions = await previewFunctions(document.getText());
      return functions.filter(fn => fn.view).map(fn => {
        const position = document.positionAt(fn.offset);
        return new vscode.CodeLens(new vscode.Range(position, position), {
          command, title: '$(open-preview) Preview', tooltip: 'Preview ' + fn.name + fn.signature,
          arguments: [document.uri, fn],
        });
      });
    },
  }), vscode.commands.registerCommand(command, async (uri: vscode.Uri, fn: PreviewFunction) => {
    try {
      if (!vscode.workspace.isTrusted) return;
      const project = owner(store, uri);
      if (!project) throw new Error('Open the HuxerUI CMake project containing this View.');
      const target = await fromDocument(await vscode.workspace.openTextDocument(uri), fn);
      if (target) await show(project, target);
    } catch (error) {
      void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
    }
  }));
}

async function fromDocument(document: vscode.TextDocument, fn: PreviewFunction): Promise<PreviewTarget | undefined> {
  if (document.isDirty && !await document.save()) return;
  const current = matchFunction(await previewFunctions(document.getText()), fn);
  if (!current) throw new Error('The selected function has changed. Select the View again.');
  return { file: document.fileName, fn: current };
}

export async function selectFunction(project: Project, store: ProjectStore): Promise<PreviewTarget | undefined> {
  const editor = vscode.window.activeTextEditor;
  const belongs = (uri: vscode.Uri) => owner(store, uri)?.root.toString() === project.root.toString();
  const choices: (vscode.QuickPickItem & { uri: vscode.Uri; fn: PreviewFunction })[] = [];
  const add = (uri: vscode.Uri, functions: PreviewFunction[]) => {
    for (const fn of functions.filter(fn => fn.view)) {
      choices.push({ uri, fn, label: fn.name.slice(2) + fn.signature, description: path.relative(project.root.fsPath, uri.fsPath) });
    }
  };
  if (editor && previewFile.test(editor.document.fileName) && belongs(editor.document.uri)) {
    const { document } = editor;
    const functions = await previewFunctions(document.getText());
    const offset = document.offsetAt(editor.selection.active);
    const current = functions.find(fn => fn.start <= offset && offset < fn.end);
    if (current) return fromDocument(document, current);
    add(document.uri, functions);
  }
  if (!choices.length) {
    const files = await vscode.workspace.findFiles(new vscode.RelativePattern(project.root,
      '**/*.{cpp,cc,cxx,c++,h,hh,hpp,hxx,inl,ipp,mm}'), excludeGenerated);
    for (const uri of files) {
      if (!belongs(uri)) continue;
      const open = vscode.workspace.textDocuments.find(doc => doc.uri.toString() === uri.toString());
      const text = open?.getText() ?? Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
      if (text.includes('View')) add(uri, await previewFunctions(text));
    }
  }
  if (!choices.length) throw new Error('Place the cursor inside a function returning a HuxerUI View.');
  const choice = choices.length === 1 ? choices[0] : await vscode.window.showQuickPick(choices,
    { placeHolder: 'Choose a View function to preview', matchOnDescription: true });
  if (choice) return fromDocument(await vscode.workspace.openTextDocument(choice.uri), choice.fn);
}
