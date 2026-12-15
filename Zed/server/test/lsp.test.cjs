const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');

const { ContentLengthReader, encodeContentLengthMessage, pathToFileUri } = require('../out/testing.cjs');
const { createSampleWorkspace } = require('./helpers.cjs');

test('bundled dist/server.cjs LSP end-to-end (completion, hover, definition, diagnostics, codeAction)', async () => {
  const dir = await createSampleWorkspace();
  const serverPath = path.resolve(__dirname, '..', 'dist', 'server.cjs');
  const child = spawn(process.execPath, [serverPath, 'lsp'], { stdio: ['pipe', 'pipe', 'pipe'] });

  const responses = new Map();
  const notifications = [];
  const reader = new ContentLengthReader(msg => {
    if (msg.id !== undefined) {
      const resolver = responses.get(msg.id);
      if (resolver) {
        responses.delete(msg.id);
        resolver(msg);
      }
    } else {
      notifications.push(msg);
    }
  });
  child.stdout.on('data', chunk => reader.feed(chunk));

  let nextId = 1;
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${method}`)), 5000);
    responses.set(id, msg => {
      clearTimeout(timer);
      resolve(msg);
    });
    child.stdin.write(encodeContentLengthMessage({ jsonrpc: '2.0', id, method, params }));
  });
  const notify = (method, params) => {
    child.stdin.write(encodeContentLengthMessage({ jsonrpc: '2.0', method, params }));
  };

  try {
    const init = await request('initialize', {
      processId: process.pid,
      workspaceFolders: [{ uri: pathToFileUri(dir), name: 'demo' }],
      capabilities: {},
    });
    assert.equal(init.result.serverInfo.name, 'huxerui-zed-lsp');
    notify('initialized', {});

    const appPath = path.join(dir, 'src', 'app.cpp');
    const appUri = pathToFileUri(appPath);
    const appText = await fs.readFile(appPath, 'utf8');
    notify('textDocument/didOpen', {
      textDocument: { uri: appUri, languageId: 'cpp', version: 1, text: appText },
    });

    const hover = await request('textDocument/hover', {
      textDocument: { uri: appUri },
      position: { line: 5, character: 28 },
    });
    assert.match(hover.result.contents.value, /HuxerUI Demo/);

    const def = await request('textDocument/definition', {
      textDocument: { uri: appUri },
      position: { line: 5, character: 28 },
    });
    assert.equal(def.result.length, 1);
    assert.ok(def.result[0].targetUri.endsWith('/resources/strings/default.properties'));
    assert.equal(def.result[0].targetRange.start.line, 1);

    const actions = await request('textDocument/codeAction', {
      textDocument: { uri: appUri },
      range: { start: { line: 5, character: 2 }, end: { line: 5, character: 2 } },
      context: { diagnostics: [] },
    });
    assert.ok(actions.result.some(a => a.title.includes('Preview ::Counter in Browser')));
    assert.ok(actions.result.some(a => a.title.includes('.zed/tasks.json')));
    assert.ok(actions.result.some(a => a.title.includes('compile_commands.json')));
    assert.ok(actions.result.some(a => a.title.includes('Create New Project')));

    const completion = await request('textDocument/completion', {
      textDocument: { uri: appUri },
      position: { line: 5, character: 25 },
    });
    assert.ok(completion.result.some(item => item.label === 'app_name'));

    const diagNotice = notifications.find(n => n.method === 'textDocument/publishDiagnostics' && n.params.diagnostics.length > 0);
    assert.ok(diagNotice);
    assert.match(diagNotice.params.diagnostics[0].message, /Unknown resource app::strings::does_not_exist/);

    await request('shutdown', {});
    notify('exit', {});
  } finally {
    child.kill();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
