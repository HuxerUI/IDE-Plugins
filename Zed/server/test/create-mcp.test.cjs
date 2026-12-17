const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  createArguments,
  defaultProjectId,
  isProjectName,
  parseCreateCliArgs,
  projectIdError,
  renderCreateWizardHtml,
} = require('../out/testing.cjs');
const { createSampleWorkspace } = require('./helpers.cjs');

test('project creation argument builder, validation, slash command parser, and wizard HTML', () => {
  assert.equal(isProjectName('MyApp_1'), true);
  assert.equal(isProjectName('123App'), false);
  assert.equal(defaultProjectId('My-App'), 'com.example.myapp');
  assert.equal(projectIdError('com.example.myapp'), undefined);
  assert.ok(projectIdError('InvalidID'));

  const cmakeArgs = createArguments(
    {
      kind: 'app',
      name: 'Demo',
      projectId: 'com.example.demo',
      parent: '/tmp',
      buildSystem: 'cmake',
      platforms: ['macos', 'android'],
    },
    'Usage: huxerui create --build-system --yes',
  );
  assert.deepEqual(cmakeArgs, [
    'create', 'app', 'Demo', '--build-system', 'cmake', '--yes',
    '--id', 'com.example.demo', '--platform', 'macos,android',
  ]);

  const noSkillsArgs = createArguments(
    {
      kind: 'app',
      name: 'Demo',
      projectId: 'com.example.demo',
      parent: '/tmp',
      buildSystem: 'cmake',
      platforms: ['macos'],
      includeAgentSkills: false,
    },
    'Usage: huxerui create --build-system --yes',
  );
  assert.deepEqual(noSkillsArgs, [
    'create', 'app', 'Demo', '--build-system', 'cmake', '--agent', 'none', '--yes',
    '--id', 'com.example.demo', '--platform', 'macos',
  ]);

  const legacyMcppArgs = createArguments(
    {
      kind: 'app',
      name: 'NavApp',
      projectId: 'com.example.navapp',
      parent: '/tmp',
      buildSystem: 'mcpp',
      platforms: [],
      template: 'navigation',
      includeAgentSkills: false,
    },
    'Usage: huxerui create --build',
  );
  assert.deepEqual(legacyMcppArgs, [
    'create', 'app', 'NavApp', '--build', 'mcpp', '--agent', 'none', '--template', 'navigation',
  ]);

  assert.deepEqual(parseCreateCliArgs([], '/work'), { mode: 'wizard', parent: '/work', sdk: undefined });
  assert.deepEqual(parseCreateCliArgs(['wizard'], '/work'), { mode: 'wizard', parent: '/work', sdk: undefined });
  const parsed = parseCreateCliArgs(
    ['library', 'UiKit', '--build-system', 'cmake', '--platforms', 'macos,web', '--id', 'org.demo.uikit'],
    '/work',
  );
  assert.equal(parsed.mode, 'create');
  assert.equal(parsed.kind, 'library');
  assert.equal(parsed.name, 'UiKit');
  assert.deepEqual(parsed.platforms, ['macos', 'web']);
  assert.equal(parsed.projectId, 'org.demo.uikit');
  assert.equal(parsed.includeAgentSkills, true);

  const parsedNoAgent = parseCreateCliArgs(['app', 'Plain', '--no-agent'], '/work');
  assert.equal(parsedNoAgent.mode, 'create');
  assert.equal(parsedNoAgent.includeAgentSkills, false);

  const html = renderCreateWizardHtml('tok123', '/work');
  assert.match(html, /Create HuxerUI Project/);
  assert.match(html, /includeAgentSkills/);
  assert.match(html, /"tok123"/);
  assert.match(html, /value="\/work"/);
});

test('bundled dist/server.cjs MCP server end-to-end and extension workdir guard', async () => {
  const dir = await createSampleWorkspace();
  const fakeWorkDir = await fs.mkdtemp(path.join(os.tmpdir(), 'huxerui-zed-ext-workdir-'));
  const serverPath = path.resolve(__dirname, '..', 'dist', 'server.cjs');
  const child = spawn(process.execPath, [serverPath, 'mcp', '--cwd', dir], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, HUXERUI_ZED_WORKDIR: fakeWorkDir },
  });

  const responses = new Map();
  let buf = '';
  child.stdout.setEncoding('utf8').on('data', chunk => {
    buf += chunk;
    while (true) {
      const nl = buf.indexOf('\n');
      if (nl === -1) break;
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      const resolver = responses.get(msg.id);
      if (resolver) {
        responses.delete(msg.id);
        resolver(msg);
      }
    }
  });

  let nextId = 1;
  const call = (method, params) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => reject(new Error(`MCP timeout for ${method}`)), 5000);
    responses.set(id, msg => {
      clearTimeout(timer);
      resolve(msg);
    });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });

  try {
    const init = await call('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } });
    assert.equal(init.result.serverInfo.name, 'huxerui-zed-mcp');

    const listed = await call('tools/list', {});
    const createTool = listed.result.tools.find(t => t.name === 'huxerui_create_project');
    assert.ok(createTool);
    assert.deepEqual(createTool.inputSchema.required, ['name', 'parentDir']);
    const signingTool = listed.result.tools.find(t => t.name === 'huxerui_signing');
    assert.ok(signingTool);
    const bundleTool = listed.result.tools.find(t => t.name === 'huxerui_set_ios_bundle_id');
    assert.ok(bundleTool);

    // Reject non-iOS directory without fabricating platform/ios
    const noIosBundle = await call('tools/call', {
      name: 'huxerui_set_ios_bundle_id',
      arguments: { projectDir: dir, bundleId: 'com.alice.demo' },
    });
    assert.equal(noIosBundle.result.isError, true);
    assert.match(noIosBundle.result.content[0].text, /No iOS platform directory/);

    // Reject missing bundleId and extension workdir
    const missingBundleArg = await call('tools/call', {
      name: 'huxerui_set_ios_bundle_id',
      arguments: { projectDir: dir },
    });
    assert.equal(missingBundleArg.result.isError, true);
    const blockedBundleDir = await call('tools/call', {
      name: 'huxerui_set_ios_bundle_id',
      arguments: { projectDir: fakeWorkDir, bundleId: 'com.alice.demo' },
    });
    assert.equal(blockedBundleDir.result.isError, true);
    assert.match(blockedBundleDir.result.content[0].text, /Refusing to use Zed extension internal work directory/);

    // Happy path on an iOS-enabled project directory
    const iosProjectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'huxerui-zed-mcp-ios-'));
    try {
      await fs.mkdir(path.join(iosProjectDir, 'platform', 'ios', 'Config'), { recursive: true });
      await fs.writeFile(
        path.join(iosProjectDir, 'platform', 'ios', 'Config', 'Base.xcconfig'),
        'PRODUCT_BUNDLE_IDENTIFIER = com.example.demo\n',
        'utf8',
      );
      const setBundle = await call('tools/call', {
        name: 'huxerui_set_ios_bundle_id',
        arguments: { projectDir: iosProjectDir, bundleId: 'com.alice.demo' },
      });
      assert.equal(setBundle.result.isError, undefined);
      const setBundlePayload = JSON.parse(setBundle.result.content[0].text);
      assert.equal(setBundlePayload.bundleId, 'com.alice.demo');
      assert.match(await fs.readFile(setBundlePayload.xcconfigPath, 'utf8'), /PRODUCT_BUNDLE_IDENTIFIER = com\.alice\.demo/);

      // Setting back to Base.xcconfig clears Local.xcconfig
      const resetToBase = await call('tools/call', {
        name: 'huxerui_set_ios_bundle_id',
        arguments: { projectDir: iosProjectDir, bundleId: 'com.example.demo' },
      });
      assert.equal(resetToBase.result.isError, undefined);
      assert.equal(JSON.parse(resetToBase.result.content[0].text).bundleId, null);
    } finally {
      await fs.rm(iosProjectDir, { recursive: true, force: true });
    }

    const genTool = listed.result.tools.find(t => t.name === 'huxerui_generate_zed_configs');
    assert.ok(genTool.inputSchema.properties.iosTeam);
    assert.ok(genTool.inputSchema.properties.iosPackageFormat);

    // Invalid iosPackageFormat rejected
    const badFormat = await call('tools/call', {
      name: 'huxerui_generate_zed_configs',
      arguments: { workspaceDir: dir, iosPackageFormat: 'deb' },
    });
    assert.equal(badFormat.result.isError, true);
    assert.match(badFormat.result.content[0].text, /Unsupported iosPackageFormat/);

    // Guard: refusing to create inside Zed extension internal work directory
    const blocked = await call('tools/call', {
      name: 'huxerui_create_project',
      arguments: { name: 'BadApp', parentDir: fakeWorkDir },
    });
    assert.equal(blocked.result.isError, true);
    assert.match(blocked.result.content[0].text, /Refusing to use Zed extension internal work directory/);

    // Guard: missing parentDir rejected
    const missingParent = await call('tools/call', {
      name: 'huxerui_create_project',
      arguments: { name: 'NoParentApp' },
    });
    assert.equal(missingParent.result.isError, true);
    assert.match(missingParent.result.content[0].text, /parentDir/);

    // Happy path: generate Zed configs
    const gen = await call('tools/call', {
      name: 'huxerui_generate_zed_configs',
      arguments: { workspaceDir: dir },
    });
    assert.equal(gen.result.isError, undefined);
    const payload = JSON.parse(gen.result.content[0].text);
    assert.ok(payload.taskCount > 0);
    assert.ok(payload.debugCount > 0);
  } finally {
    child.kill();
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(fakeWorkDir, { recursive: true, force: true });
  }
});
