const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');

const {
  attributeCompletion,
  discoverProjects,
  exportCompileCommands,
  findAllResourceReferences,
  findOwnerProject,
  parsePreviewFunctions,
  resourceIdentifier,
  ResourceIndex,
  resourceReferenceAt,
  SourceFiles,
  writeZedWorkspaceConfigs,
} = require('../out/testing.cjs');
const { createSampleWorkspace } = require('./helpers.cjs');

test('resourceIdentifier matches SDK resource compiler rules', () => {
  assert.equal(resourceIdentifier('app_name'), 'app_name');
  assert.equal(resourceIdentifier('sample-config.json'), 'sample_config_json');
  assert.equal(resourceIdentifier('123icon'), '_123icon');
  assert.equal(resourceIdentifier('class'), 'resource_class');
  assert.equal(resourceIdentifier('_Upper'), 'resource__Upper');
});

test('attributeCompletion completes [[huxerui::composable]] only in code', () => {
  const inCode = '[[com\nhuxerui::View App() {}\n';
  const result = attributeCompletion(inCode, { line: 0, character: 5 });
  assert.ok(result);
  assert.equal(result.label, '[[huxerui::composable]]');
  assert.equal(result.insertText, 'huxerui::composable]]');

  const afterNs = '[[huxerui::comp]]\n';
  const nsResult = attributeCompletion(afterNs, { line: 0, character: 15 });
  assert.ok(nsResult);
  assert.equal(nsResult.insertText, 'composable]]');

  const inComment = '// [[com\n';
  assert.equal(attributeCompletion(inComment, { line: 0, character: 8 }), undefined);
});

test('parsePreviewFunctions discovers View definitions, scopes, defaults, and sample calls', () => {
  const source = [
    '#include <string>',
    '[[huxerui::composable]]',
    'huxerui::View Counter(int value, std::string suffix = "!") {',
    '  return huxerui::Text(std::to_string(value));',
    '}',
    'namespace ui::cards {',
    'auto Hero(const std::string& title, bool enabled, const char* sub) -> View {',
    '  return View{};',
    '}',
    '}',
    'struct Widget {',
    '  View Render(int x) { return View{}; }',
    '  static View StaticPreview(uint32_t id) { return View{}; }',
    '};',
    'int main() { return 0; }',
  ].join('\n');

  const functions = parsePreviewFunctions(source);
  const byName = new Map(functions.map(fn => [fn.name, fn]));

  assert.equal(byName.has('::main'), false);
  assert.equal(byName.get('::Counter')?.view, true);
  assert.equal(byName.get('::Counter')?.call, '::Counter(1)');
  assert.equal(byName.get('::Counter')?.needsInput, false);

  assert.equal(byName.get('::ui::cards::Hero')?.view, true);
  assert.equal(byName.get('::ui::cards::Hero')?.call, '::ui::cards::Hero(std::string{"Sample"}, false, "Sample")');
  assert.equal(byName.get('::ui::cards::Hero')?.needsInput, false);

  assert.equal(byName.get('::Widget::Render')?.needsInput, true);
  assert.equal(byName.get('::Widget::StaticPreview')?.needsInput, false);
  assert.equal(byName.get('::Widget::StaticPreview')?.call, '::Widget::StaticPreview(static_cast<uint32_t>(1))');
});

test('project discovery, resource index, references, and Zed workspace configs', async () => {
  const dir = await createSampleWorkspace();
  try {
    const projects = await discoverProjects([dir]);
    assert.equal(projects.length, 1);
    const project = projects[0];
    assert.equal(project.buildSystem, 'cmake');
    assert.deepEqual(project.platforms, ['android', 'macos', 'web']);
    assert.equal(findOwnerProject(projects, path.join(dir, 'src', 'app.cpp'))?.root, project.root);

    const index = new ResourceIndex();
    const { roots, items } = await index.get(project);
    assert.equal(roots.length, 1);
    assert.equal(roots[0].namespace, 'app');
    assert.ok(items.some(item => item.kind === 'strings' && item.identifier === 'app_name' && item.value === 'HuxerUI Demo'));
    assert.ok(items.some(item => item.kind === 'strings' && item.identifier === 'resource_class'));
    assert.ok(items.some(item => item.kind === 'images' && item.identifier === 'logo' && item.density === 1));
    assert.ok(items.some(item => item.kind === 'images' && item.identifier === 'logo' && item.density === 2));
    assert.ok(items.some(item => item.kind === 'raw' && item.identifier === 'sample_config_json'));

    const cppText = await fs.readFile(path.join(dir, 'src', 'app.cpp'), 'utf8');
    const ref = resourceReferenceAt(cppText, { line: 5, character: 28 });
    assert.equal(ref?.namespace, 'app');
    assert.equal(ref?.kind, 'strings');
    assert.equal(ref?.identifier, 'app_name');
    assert.equal(findAllResourceReferences(cppText).length, 2);

    const written = await writeZedWorkspaceConfigs(dir, projects);
    assert.ok(written.taskCount > 0);
    const tasks = JSON.parse(await fs.readFile(written.tasksPath, 'utf8'));
    const debugs = JSON.parse(await fs.readFile(written.debugPath, 'utf8'));
    assert.ok(Array.isArray(tasks) && tasks.length === written.taskCount);
    assert.ok(Array.isArray(debugs) && debugs.every(entry => entry.adapter === 'huxerui'));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('HCG source mapping and compile_commands.json export', async () => {
  const dir = await createSampleWorkspace();
  try {
    const projects = await discoverProjects([dir]);
    const originalFile = path.join(dir, 'src', 'app.cpp');
    const realOriginal = await fs.realpath(originalFile);
    const hash = createHash('sha256').update(realOriginal.replaceAll('\\', '/')).digest('hex').slice(0, 16);
    const buildDir = path.join(dir, '.huxerui', 'build', 'home-0000', 'macos', 'debug');
    const generatedFile = path.join(buildDir, 'hcg', 'demo', hash, 'app.cpp');
    await fs.mkdir(path.dirname(generatedFile), { recursive: true });
    await fs.copyFile(originalFile, generatedFile);

    const sources = new SourceFiles(dir);
    const mappedOriginal = await sources.original(generatedFile);
    assert.equal(await fs.realpath(mappedOriginal), realOriginal);

    const dbgMap = await sources.debuggerMappings(buildDir);
    assert.equal(await fs.realpath(dbgMap[generatedFile]), realOriginal);

    await fs.writeFile(
      path.join(buildDir, 'compile_commands.json'),
      JSON.stringify([{ directory: buildDir, file: generatedFile, arguments: ['clang++', '-c', generatedFile] }]),
      'utf8',
    );
    const exported = await exportCompileCommands(projects[0]);
    assert.equal(exported.count, 1);
    const db = JSON.parse(await fs.readFile(exported.outputPath, 'utf8'));
    assert.equal(await fs.realpath(db[0].file), realOriginal);
    assert.equal(await fs.realpath(db[0].arguments[2]), realOriginal);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
