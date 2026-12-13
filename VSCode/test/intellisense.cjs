// Run in an isolated VS Code profile with Microsoft C/C++ and a fresh HuxerUI CMake app.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const vscode = require('vscode');

exports.run = async () => {
  const root = vscode.workspace.workspaceFolders[0].uri;
  const relative = path.relative(os.tmpdir(), root.fsPath);
  assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
  assert(vscode.workspace.isTrusted && vscode.extensions.getExtension('ms-vscode.cpptools'));
  assert.equal(vscode.workspace.getConfiguration('files', root).get('autoSave'), 'off');
  const settings = path.join(root.fsPath, '.vscode');
  assert(!fs.existsSync(settings));
  const uri = vscode.Uri.joinPath(root, 'src', 'app.cpp');
  const doc = await vscode.workspace.openTextDocument(uri);
  const editor = await vscode.window.showTextDocument(doc);
  const source = doc.getText();
  const header = source.indexOf('huxerui/huxerui.h');
  assert(header >= 0 && !doc.isDirty);
  const diagnostics = () => vscode.languages.getDiagnostics(uri).filter(d => d.source === 'C/C++');
  const wait = async check => {
    const end = Date.now() + 60000;
    while (!check()) {
      if (Date.now() > end) assert.fail(JSON.stringify(diagnostics().map(d => d.message)));
      await delay(200);
    }
  };

  // An unresolved symbol proves semantic diagnostics are active even on a cold start.
  const marker = 'huxerui_missing_symbol';
  const start = doc.positionAt(source.length);
  assert(await editor.edit(edit => edit.insert(start, '\nint probe = ' + marker + ';\n')));
  try {
    await wait(() => diagnostics().some(d => d.message.includes(marker)));
    assert(!diagnostics().some(d => d.code === 1696));
    const definitions = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', uri, doc.positionAt(header + 2));
    assert(definitions.some(d => (d.targetUri ?? d.uri).path.toLowerCase().endsWith('/include/huxerui/huxerui.h')));
  } finally {
    assert(await editor.edit(edit => edit.delete(new vscode.Range(start, doc.positionAt(doc.getText().length)))));
  }
  assert.equal(doc.getText(), source);
  await wait(() => !diagnostics().some(d => d.severity === vscode.DiagnosticSeverity.Error));
  assert(!fs.existsSync(settings));
  assert.equal(vscode.workspace.getConfiguration('C_Cpp', root).get('default.configurationProvider') ?? '', '');
};
