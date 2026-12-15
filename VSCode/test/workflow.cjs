// VS Code extension host test. Open an empty temporary folder with HUXERUI_HOME set.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vscode = require('vscode');
const { setTimeout: delay } = require('node:timers/promises');

exports.run = async () => {
  const folder = vscode.workspace.workspaceFolders[0];
  const relative = path.relative(os.tmpdir(), folder.uri.fsPath);
  assert(!relative.startsWith('..') && !path.isAbsolute(relative) && relative);
  assert.deepEqual(fs.readdirSync(folder.uri.fsPath), []);
  const log = message => {
    console.log(message);
    if (process.env.HUXERUI_TEST_LOG) fs.appendFileSync(process.env.HUXERUI_TEST_LOG, message + '\n');
  };
  const wait = async (label, check, timeout = 60000) => {
    const end = Date.now() + timeout;
    while (!await check()) {
      if (Date.now() > end) throw new Error('Timed out waiting for ' + label);
      await delay(120);
    }
    log('PASS ' + label);
  };
  const extension = vscode.extensions.getExtension('huxerui.huxerui');
  await extension.activate();
  const load = name => require(path.join(extension.extensionPath, 'out', name));
  const { ProjectStore, hostTarget } = load('projects');
  const { HuxerTasks, invocationFor, supportsMcpp } = load('tasks');
  const { SdkSelection, inspectSdk } = load('sdk');
  const { ResourceIndex } = load('resources');
  const { LivePreviews } = load('preview');
  const { generateProject, createArguments } = load('create');
  const { flags, configure } = load('intellisense');
  const map = new Map();
  const state = { get: (key, fallback) => map.get(key) ?? fallback, update: async (key, value) => map.set(key, value) };
  const store = new ProjectStore(state);
  const sdks = new SdkSelection(state, folder.uri.fsPath);
  const tasks = new HuxerTasks(sdks, store, state);
  const index = new ResourceIndex();
  const previews = new LivePreviews(sdks, tasks, index, store, vscode.Uri.joinPath(extension.extensionUri, 'media', 'preview'));
  const sdk = await inspectSdk(process.env.HUXERUI_HOME);
  const results = [];
  tasks.onStatus(status => { results.push(status); log(status.message); });
  try {
    assert(sdk);
    log('SDK ' + sdk.version);
    const input = { kind: 'app', name: 'Sample', projectId: 'org.example.sample', buildSystem: 'cmake',
      platforms: [hostTarget], parent: folder.uri };
    assert(createArguments(input, 'create --build cmake').includes('--build'));
    assert(createArguments(input, 'create --build-system cmake').includes('--build-system'));
    assert(!createArguments(input, 'create --build-system cmake').includes('--agent'));
    assert(createArguments({ ...input, includeAgentSkills: false }, 'create --build-system cmake').includes('--agent'));
    const root = vscode.Uri.joinPath(folder.uri, input.name);
    await generateProject(input, root, sdk, sdks, tasks);
    await generateProject({ ...input, name: 'Widget', kind: 'library', platforms: [] },
      vscode.Uri.joinPath(folder.uri, 'Widget'), sdk, sdks, tasks);
    await generateProject({ ...input, name: 'Modules', buildSystem: 'mcpp', template: 'app' },
      vscode.Uri.joinPath(folder.uri, 'Modules'), sdk, sdks, tasks);
    await wait('nested apps and single library preview', async () => (await store.all()).length === 3);
    const projects = await store.all();
    const project = projects.find(p => p.root.toString() === root.toString());
    assert(project);
    const modules = projects.find(p => p.buildSystem === 'mcpp');
    assert(modules.runnable && await supportsMcpp(sdk));
    const pack = invocationFor(modules, { action: 'package', target: hostTarget }, sdk);
    assert(pack.args.includes('mcpp') && !pack.args.includes('--sdk'));
    const file = vscode.Uri.joinPath(root, 'src/app.cpp');
    const source = '#include <huxerui/huxerui.h>\n#include <app_resources.h>\nusing namespace huxerui;\n' +
      'View App() { auto count = UseState(0); return Text(UseString(app::strings::app_name)); }\n' +
      'const Application application{App};\n';
    fs.writeFileSync(file.fsPath, source);
    const doc = await vscode.workspace.openTextDocument(file);
    await vscode.window.showTextDocument(doc);
    const save = async text => {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(file, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), text);
      assert(await vscode.workspace.applyEdit(edit));
      assert(await doc.save());
    };
    await wait('follow active file', () => store.active?.root.toString() === root.toString());
    await store.pin(modules);
    assert.equal(store.active.root.toString(), modules.root.toString());
    await store.pin();
    assert.equal(store.active.root.toString(), root.toString());
    assert((await tasks.provideTasks()).some(task => task.definition.project === 'Sample'));
    const execute = vscode.commands.executeCommand;
    const pos = doc.positionAt(source.indexOf('app_name') + 2);
    await wait('resource completion before building', async () =>
      (await execute('vscode.executeCompletionItemProvider', file, pos)).items.some(item => item.label === 'app_name'));
    const defs = await execute('vscode.executeDefinitionProvider', file, pos);
    assert(defs.some(item => (item.targetUri || item.uri).path.endsWith('/default.properties')));
    assert((await execute('vscode.executeHoverProvider', file, pos)).length);
    await save(source.replace('app_name', 'missing_name'));
    await wait('missing resource diagnostic', () => vscode.languages.getDiagnostics(file).some(d => d.message.includes('missing_name')));
    await save(source);
    await wait('clear resource diagnostic', () => !vscode.languages.getDiagnostics(file).length);
    assert.deepEqual(flags({ directory: root.fsPath, command: 'clang++ -I"test includes" -DDEMO=1 -std=c++20' }).defines, ['DEMO=1']);
    log('PASS resource navigation and hover');
    const lenses = await execute('vscode.executeCodeLensProvider', file, 10);
    assert(lenses.some(lens => lens.command?.command === 'huxerui.previewFunction' && lens.range.start.line === 3));
    await previews.open(project);
    const session = previews.sessions.get(root.toString());
    assert(session);
    assert.equal(session.target.fn.call, '::App()');
    await vscode.tasks.executeTask(tasks.makeTask(project, { action: 'build', target: hostTarget }, { sdk }));
    await wait('concurrent build and preview', () => session.active && results.some(s => s.message.startsWith('Build succeeded')), 100000);
    const runner = session.active;
    const { commands } = await load('intellisense').compilationDatabase(project, sdks, state);
    assert(commands.some(entry => path.basename(entry.file) === 'app.cpp' && !entry.file.includes('hcg') &&
      /src[\\/]app\.cpp/.test(entry.command ?? entry.arguments.join(' '))));
    const config = (await configure(project, sdks, state))(file);
    assert(config.includePath.some(dir => dir.includes('huxerui-resources')), JSON.stringify(config));
    if (hostTarget === 'windows') assert(config.defines.includes('WIN32'));
    log('PASS mapped compile commands');
    await wait('preview canvas dimensions', () => session.size !== 'resize 800 600 1');
    assert(session.frame?.pixels.byteLength > 0);
    assert(!fs.existsSync(path.join(root.fsPath, '.vscode/settings.json')));
    const revision = session.requested;
    const readme = vscode.Uri.joinPath(root, 'notes.md');
    fs.writeFileSync(readme.fsPath, 'notes');
    const notes = await vscode.workspace.openTextDocument(readme);
    const edit = new vscode.WorkspaceEdit();
    edit.insert(readme, new vscode.Position(0,0), 'more ');
    assert(await vscode.workspace.applyEdit(edit));
    assert(await notes.save());
    await delay(600);
    assert.equal(revision, session.requested);
    await save(source + '\n#error intentional_failure\n');
    await wait('HCG errors on handwritten source', () => vscode.languages.getDiagnostics(file).some(d =>
      d.message.includes('intentional_failure') && d.range.start.line === 6));
    assert.equal(session.active, runner);
    await save(source.replace('UseState(0)', 'UseState(42)'));
    await wait('save refresh', () => !session.running && session.active !== runner);
    const last = session.active;
    const attempt = session.requested;
    session.reveal();
    await wait('unchanged output keeps interactive process', () => !session.running && session.requested > attempt);
    assert.equal(last, session.active);
    await sdks.save(root, sdk);
    await wait('SDK invalidation creates fresh preview', () => !session.running && session.active !== last);
    const previous = session.active;
    fs.writeFileSync(path.join(root.fsPath, 'resources/strings/default.properties'), 'app_name = "replaced"\n');
    await wait('resource watcher', () => !session.running && session.active !== previous);
    const extra = '\nnamespace demo { static View Card(int value) { return Text(std::to_string(value)); } }\n';
    await save(source + extra);
    const card = doc.positionAt(doc.getText().indexOf('Card('));
    vscode.window.activeTextEditor.selection = new vscode.Selection(card, card);
    await previews.open(project);
    await wait('switch to function under caret', () => !session.running && session.active && session.target.fn.call === '::demo::Card(1)');
    const initial = session.frame;
    session.receive({ type: 'call', call: '::demo::Card(42)' });
    await wait('edit sample call', () => !session.running && session.frame !== initial);
    assert.notDeepEqual(Buffer.from(initial.pixels), Buffer.from(session.frame.pixels));
    const customCall = session.active;
    await save(source + extra.replace('int value', 'int value = 5'));
    await wait('retain edited call after save', () => !session.running && session.active !== customCall);
    assert.equal(session.target.customCall, '::demo::Card(42)');
    assert.equal(session.target.fn.call, '::demo::Card()');
    previews.close(root.toString());
    if (process.env.HUXERUI_TEST_PACKAGE) {
      await vscode.tasks.executeTask(tasks.makeTask(project, { action: 'package', target: hostTarget }, { sdk }));
      await wait('platform package location', () => {
        if (results.some(item => item.message.startsWith('Package failed'))) throw new Error('Package task failed');
        return results.some(event => event.artifacts && fs.existsSync(event.artifacts.fsPath));
      }, 180000);
    }
    const custom = path.join(root.fsPath, 'brand/images');
    fs.mkdirSync(custom, { recursive: true });
    fs.writeFileSync(path.join(custom, 'hello-world.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    fs.appendFileSync(path.join(root.fsPath, 'CMakeLists.txt'), '\nhuxerui_add_resources(sample ROOT "brand" NAMESPACE brand)\n');
    await save(source + '\nauto logo = brand::images::hello_world;\n');
    const logo = doc.positionAt(doc.getText().indexOf('hello_world') + 2);
    await wait('custom resource root navigation', async () =>
      (await execute('vscode.executeDefinitionProvider', file, logo)).some(item =>
        (item.targetUri || item.uri).path.endsWith('hello-world.svg')));
    await execute('huxerui.create');
    log('PASS workflow');
  } catch (error) {
    log(error.stack);
    throw error;
  } finally {
    await previews.dispose();
    for (const item of [tasks, index, sdks, store]) item.dispose();
  }
};
