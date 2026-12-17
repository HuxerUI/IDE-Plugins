const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  attributeCompletion,
  buildZedTasks,
  discoverProjects,
  exportCompileCommands,
  findAllResourceReferences,
  findOwnerProject,
  formatIosSigningSummary,
  iosSigningArgs,
  isPlaceholderBundleId,
  isValidBundleId,
  parseIosSigningCatalog,
  parsePreviewFunctions,
  readBaseBundleId,
  readEffectiveBundleId,
  readLocalBundleId,
  resourceIdentifier,
  ResourceIndex,
  resourceReferenceAt,
  SourceFiles,
  suggestUniqueBundleId,
  writeLocalBundleId,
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

test('iOS signing catalog parsing, argument building, and Zed iOS task generation', () => {
  const now = Date.parse('2026-06-01T00:00:00Z');
  const catalog = parseIosSigningCatalog(JSON.stringify({
    schema: 1,
    platform: 'ios',
    bundleIdentifier: 'com.example.demo',
    teams: [
      { id: '2ZNSKQLPTK', name: 'Acme Corp', freeProvisioning: false },
      { id: '7FBWN97Q4S', name: 'Personal Team', type: 'Personal Team', freeProvisioning: true },
    ],
    certificates: [
      { sha1: 'B990F8A9209FDF3CDD5F3D71200EF2AE27E2C7A1', name: 'Apple Development: Acme', teamId: '2ZNSKQLPTK' },
    ],
    profiles: [
      { uuid: 'expired-1', name: 'Old', teamId: '2ZNSKQLPTK', teamName: 'Acme', bundleIdPattern: 'com.example.demo', exportMethod: 'development', expires: '2024-03-27T06:49:50Z', xcodeManaged: false, matchesProject: true },
      { uuid: 'valid-match', name: 'Current', teamId: '2ZNSKQLPTK', teamName: 'Acme', bundleIdPattern: 'com.example.*', exportMethod: 'development', expires: '2027-03-27T07:09:18Z', xcodeManaged: false, matchesProject: true },
    ],
  }), now);

  assert.equal(catalog.bundleIdentifier, 'com.example.demo');
  assert.deepEqual(catalog.profiles.map(p => p.uuid), ['valid-match', 'expired-1']);
  assert.equal(catalog.profiles[0].expired, false);
  assert.equal(catalog.profiles[1].expired, true);
  assert.match(formatIosSigningSummary(catalog), /Bundle ID: com\.example\.demo/);
  assert.match(formatIosSigningSummary(catalog), /1 active \(1 matching project\)/);

  assert.deepEqual(iosSigningArgs({
    iosTeam: '2ZNSKQLPTK',
    iosSignIdentity: 'B990F8A9209FDF3CDD5F3D71200EF2AE27E2C7A1',
    iosProvisioningProfile: 'valid-match',
    iosExportOptions: '/tmp/ExportOptions.plist',
  }, { forPackage: true, format: 'ad-hoc' }), [
    '--format', 'ad-hoc',
    '--team', '2ZNSKQLPTK',
    '--sign-identity', 'B990F8A9209FDF3CDD5F3D71200EF2AE27E2C7A1',
    '--provisioning-profile', 'valid-match',
    '--export-options', '/tmp/ExportOptions.plist',
  ]);
  assert.deepEqual(iosSigningArgs({
    iosTeam: '2ZNSKQLPTK',
    iosSignIdentity: 'B990F8A9209FDF3CDD5F3D71200EF2AE27E2C7A1',
    iosExportOptions: '/tmp/ExportOptions.plist',
  }, { forPackage: true, format: 'simulator' }), ['--format', 'simulator']);
  assert.deepEqual(iosSigningArgs({
    iosTeam: '2ZNSKQLPTK',
    iosSignIdentity: 'B990F8A9209FDF3CDD5F3D71200EF2AE27E2C7A1',
    iosExportOptions: '/tmp/ExportOptions.plist',
  }, { forPackage: true, format: 'xcarchive' }), ['--format', 'xcarchive', '--team', '2ZNSKQLPTK']);
  assert.deepEqual(iosSigningArgs({
    iosTeam: '7FBWN97Q4S',
    iosSignIdentity: '0CB923E224EB6F2BADFDBF11443CED7C35A4256C',
  }, { forPackage: false }), ['--team', '7FBWN97Q4S']);

  if (process.platform === 'darwin') {
    const project = {
      workspaceRoot: '/work',
      root: '/work/Demo',
      buildSystem: 'cmake',
      platforms: ['ios'],
      runnable: true,
    };
    const tasks = buildZedTasks(project, undefined, {
      iosTeam: '7FBWN97Q4S',
      iosSignIdentity: '0CB923E224EB6F2BADFDBF11443CED7C35A4256C',
      iosPackageFormat: 'ad-hoc',
      iosExportOptions: '/tmp/ExportOptions.plist',
    });
    const runTask = tasks.find(t => t.label === 'HuxerUI (Demo): Run iOS (Debug)');
    assert.ok(runTask);
    assert.ok(runTask.args.includes('--team') && runTask.args.includes('7FBWN97Q4S'));
    assert.ok(!runTask.args.includes('--sign-identity'));

    const manualTasks = buildZedTasks(project, undefined, {
      iosTeam: '2ZNSKQLPTK',
      iosSignIdentity: 'B990F8A9209FDF3CDD5F3D71200EF2AE27E2C7A1',
      iosProvisioningProfile: 'valid-match',
    });
    const manualRun = manualTasks.find(t => t.label === 'HuxerUI (Demo): Run iOS (Debug)');
    assert.ok(manualRun);
    assert.ok(manualRun.args.includes('--sign-identity') && manualRun.args.includes('--provisioning-profile'));

    const ipaTask = tasks.find(t => t.label === 'HuxerUI (Demo): Package iOS (ad-hoc IPA)');
    assert.ok(ipaTask);
    assert.ok(ipaTask.args.includes('--format') && ipaTask.args.includes('ad-hoc'));
    assert.ok(ipaTask.args.includes('--export-options') && ipaTask.args.includes('/tmp/ExportOptions.plist'));

    const simTask = tasks.find(t => t.label === 'HuxerUI (Demo): Package iOS (Simulator)');
    assert.ok(simTask);
    assert.ok(simTask.args.includes('--format') && simTask.args.includes('simulator'));
    assert.ok(!simTask.args.includes('--export-options'));

    assert.ok(tasks.some(t => t.label === 'HuxerUI (Demo): Inspect iOS Signing'));
    assert.ok(tasks.some(t => t.label === 'HuxerUI (Demo): Open iOS in Xcode'));
  }
});

test('Local.xcconfig bundle ID helpers read, write, reset, and validate cleanly', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'huxerui-zed-ios-local-'));
  try {
    const configDir = path.join(dir, 'platform', 'ios', 'Config');
    await fs.mkdir(configDir, { recursive: true });
    await fs.writeFile(path.join(configDir, 'Base.xcconfig'), 'PRODUCT_BUNDLE_IDENTIFIER = com.example.demo // comment\n', 'utf8');
    await fs.writeFile(path.join(configDir, 'Local.xcconfig'), 'DEVELOPMENT_TEAM = 7FBWN97Q4S\n', 'utf8');

    assert.equal(await readBaseBundleId(dir), 'com.example.demo');
    assert.equal(await readLocalBundleId(dir), undefined);
    assert.equal(await readEffectiveBundleId(dir), 'com.example.demo');
    assert.equal(isPlaceholderBundleId('com.example.demo'), true);
    assert.equal(isValidBundleId('com.alice.demo'), true);
    assert.equal(isValidBundleId('bad id'), false);
    assert.equal(suggestUniqueBundleId('com.example.demo', '7FBWN97Q4S', 'Alice'), 'com.alice.demo');

    await writeLocalBundleId(dir, 'com.alice.demo');
    assert.equal(await readLocalBundleId(dir), 'com.alice.demo');
    assert.equal(await readEffectiveBundleId(dir), 'com.alice.demo');
    assert.match(await fs.readFile(path.join(configDir, 'Local.xcconfig'), 'utf8'), /DEVELOPMENT_TEAM = 7FBWN97Q4S/);

    await writeLocalBundleId(dir, '');
    assert.equal(await readLocalBundleId(dir), undefined);
    assert.equal(await readEffectiveBundleId(dir), 'com.example.demo');
    await assert.rejects(() => writeLocalBundleId(dir, 'bad id'), /reverse-domain/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
