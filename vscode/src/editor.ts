import * as vscode from 'vscode';
import { ProjectStore } from './projects';
import { Resource, ResourceIndex, ResourceKind } from './resources';

const attribute = /\[\[\s*(?:(huxerui)\s*::\s*)?([A-Za-z_]\w*)?$/;
const resourceReference = /\b((?:[A-Za-z_]\w*\s*::\s*)*)(images|raw|strings)\s*::\s*([A-Za-z_]\w*)/gd;
const nonCode = /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|R"([^()\s\\]{0,16})\([\s\S]*?(?:\)\1"|$)|"(?:\\[\s\S]|[^"\\\r\n])*"?|\b\d[\w.']*|'(?:\\[\s\S]|[^'\\\r\n])*'?/g;
const resourceContext = 'huxerui.resourceReference';

function isCode(document: vscode.TextDocument, position: vscode.Position): boolean {
  const offset = document.offsetAt(position);
  for (const match of document.getText().matchAll(nonCode)) {
    if (match.index > offset) {
      break;
    }
    if (match.index + match[0].length > offset) {
      return false;
    }
  }
  return true;
}

function attributeCompletion(document: vscode.TextDocument, position: vscode.Position) {
  const line = document.lineAt(position).text;
  const match = attribute.exec(line.slice(0, position.character));
  if (!match) {
    return;
  }
  const typed = match[2] ?? '';
  const completion = match[1] ? 'composable' : 'huxerui::composable';
  const filter = completion.startsWith(typed) ? completion : 'composable';
  if (!filter.startsWith(typed) || !isCode(document, position.with(undefined, match.index))) {
    return;
  }

  const suffix = line.slice(position.character);
  const replace = (match[1] ? /^\w*(?:\s*\]){0,2}/ : /^\w*(?:\s*::\s*\w*)?(?:\s*\]){0,2}/).exec(suffix)![0];
  const item = new vscode.CompletionItem('[[huxerui::composable]]', vscode.CompletionItemKind.Keyword);
  item.range = new vscode.Range(position.with(undefined, position.character - typed.length),
    position.with(undefined, position.character + replace.length));
  item.insertText = completion + ']]';
  item.filterText = filter;
  return [item];
}

function referenceAt(document: vscode.TextDocument, position: vscode.Position) {
  for (const reference of document.lineAt(position).text.matchAll(resourceReference)) {
    const [start, end] = reference.indices![3];
    if (position.character >= start && position.character <= end) {
      return {
        range: new vscode.Range(position.line, start, position.line, end),
        namespace: reference[1].replace(/\s/g, '').replace(/::$/, ''),
        kind: reference[2] as ResourceKind,
        identifier: reference[3],
      };
    }
  }
}

type Reference = NonNullable<ReturnType<typeof referenceAt>>;

function matches(items: Resource[], ref: Reference) {
  return items.filter(item => (!ref.namespace || item.namespace === ref.namespace) &&
    item.kind === ref.kind && item.identifier === ref.identifier);
}

function documentation(item: Resource): vscode.MarkdownString {
  const md = new vscode.MarkdownString();
  md.appendCodeblock(item.namespace + '::' + item.kind + '::' + item.identifier, 'cpp');
  if (item.value !== undefined) md.appendText(item.value + '\n\n');
  if (item.kind === 'images') md.appendMarkdown('![Preview](' + item.location.uri.toString() + '|width=144)\n\n');
  md.appendText(vscode.workspace.asRelativePath(item.location.uri));
  return md;
}

export function registerEditorFeatures(context: vscode.ExtensionContext, store: ProjectStore, index: ResourceIndex): void {
  const diagnostics = vscode.languages.createDiagnosticCollection('huxerui-resources');
  const timers = new Map<string, NodeJS.Timeout>();
  const owner = (uri: vscode.Uri) => store.owners(uri)[0];

  async function lookup(document: vscode.TextDocument, position: vscode.Position, token?: vscode.CancellationToken) {
    const ref = referenceAt(document, position);
    const project = owner(document.uri);
    if (!ref || !project || !isCode(document, position)) return;
    const { items } = await index.get(project);
    if (!token?.isCancellationRequested) {
      const found = matches(items, ref);
      if (found.length) return { ref, found };
    }
  }

  async function provideDefinition(document: vscode.TextDocument, position: vscode.Position, token?: vscode.CancellationToken) {
    const result = await lookup(document, position, token);
    if (!result) return;
    const { uri, range } = result.found[0].location;
    return [{ originSelectionRange: result.ref.range, targetUri: uri, targetRange: range }];
  }

  async function validate(document: vscode.TextDocument): Promise<void> {
    const project = owner(document.uri);
    if (!project || document.isClosed) {
      diagnostics.delete(document.uri);
      return;
    }
    const version = document.version;
    const { items, roots } = await index.get(project);
    if (document.isClosed || document.version !== version) return;
    const issues: vscode.Diagnostic[] = [];
    const text = document.getText();
    const skip = text.matchAll(nonCode);
    let ignored = skip.next().value;
    for (const reference of text.matchAll(resourceReference)) {
      const [start, end] = reference.indices![3];
      while (ignored && ignored.index + ignored[0].length <= start) ignored = skip.next().value;
      if (ignored && ignored.index <= start) continue;
      const namespace = reference[1].replace(/\s/g, '').replace(/::$/, '');
      if (!namespace || !roots.some(root => root.namespace === namespace)) continue;
      const range = new vscode.Range(document.positionAt(start), document.positionAt(end));
      const found = matches(items, { range, namespace, kind: reference[2] as ResourceKind, identifier: reference[3] });
      const ambiguous = new Set(found.map(item => item.key)).size > 1 ||
        new Set(found.map(item => item.density)).size < found.length;
      if (!found.length || ambiguous) {
        const issue = new vscode.Diagnostic(range, (ambiguous ? 'Ambiguous resource ' : 'Unknown resource ') + reference[0],
          vscode.DiagnosticSeverity.Warning);
        issue.source = 'HuxerUI';
        if (ambiguous) issue.relatedInformation = found.map(item => new vscode.DiagnosticRelatedInformation(item.location, item.key));
        issues.push(issue);
      }
    }
    diagnostics.set(document.uri, issues);
  }

  function schedule(document: vscode.TextDocument) {
    if (document.languageId !== 'cpp') return;
    const key = document.uri.toString();
    clearTimeout(timers.get(key));
    timers.set(key, setTimeout(() => {
      timers.delete(key);
      void validate(document).catch(error => console.warn(error));
    }, 240));
  }

  function refresh() {
    const editor = vscode.window.activeTextEditor;
    const active = editor && editor.document.languageId === 'cpp' && owner(editor.document.uri) &&
      referenceAt(editor.document, editor.selection.active);
    void vscode.commands.executeCommand('setContext', resourceContext, !!active);
  }

  function visible() {
    refresh();
    vscode.window.visibleTextEditors.forEach(editor => schedule(editor.document));
  }

  context.subscriptions.push(diagnostics,
    vscode.languages.registerCompletionItemProvider('cpp', {
      async provideCompletionItems(document, position, token) {
        const project = owner(document.uri);
        if (!project) return;
        const attribute = attributeCompletion(document, position);
        if (attribute) return attribute;
        const prefix = document.lineAt(position).text.slice(0, position.character);
        const match = /\b(?:([A-Za-z_]\w*)\s*::\s*)?(images|strings|raw)\s*::\s*(\w*)$/.exec(prefix);
        if (!match || !isCode(document, position)) return;
        const { items } = await index.get(project);
        if (token.isCancellationRequested) return;
        const results = new Map<string, vscode.CompletionItem>();
        for (const item of items) {
          if (item.kind !== match[2] || (match[1] && item.namespace !== match[1]) ||
              !item.identifier.startsWith(match[3]) || results.has(item.identifier)) continue;
          const entry = new vscode.CompletionItem(item.identifier, vscode.CompletionItemKind.Constant);
          entry.detail = item.value ?? item.key;
          entry.documentation = documentation(item);
          entry.range = new vscode.Range(position.translate(0, -match[3].length), position);
          results.set(item.identifier, entry);
        }
        return [...results.values()];
      },
    }, '[', ':'),
    vscode.languages.registerDefinitionProvider('cpp', { provideDefinition }),
    vscode.languages.registerHoverProvider('cpp', {
      async provideHover(document, position, token) {
        const result = await lookup(document, position, token);
        if (result) return new vscode.Hover(documentation(result.found[0]), result.ref.range);
      },
    }),
    vscode.commands.registerCommand('huxerui.goToResource', async () => {
      const editor = vscode.window.activeTextEditor;
      if (editor) {
        const position = editor.selection.active;
        const result = await lookup(editor.document, position);
        if (vscode.window.activeTextEditor !== editor || !editor.selection.active.isEqual(position)) return;
        if (result) {
          const { uri, range } = result.found[0].location;
          return vscode.commands.executeCommand('vscode.open', uri, { selection: range });
        }
      }
      return vscode.commands.executeCommand('editor.action.revealDefinition');
    }),
    vscode.window.onDidChangeActiveTextEditor(refresh),
    vscode.window.onDidChangeVisibleTextEditors(visible),
    vscode.window.onDidChangeTextEditorSelection(refresh),
    vscode.workspace.onDidChangeTextDocument(event => schedule(event.document)),
    vscode.workspace.onDidCloseTextDocument(document => {
      clearTimeout(timers.get(document.uri.toString()));
      timers.delete(document.uri.toString());
      diagnostics.delete(document.uri);
    }),
    store.onChange(visible), index.onChange(visible),
    { dispose() { timers.forEach(timer => clearTimeout(timer)); } },
  );
  visible();
}
