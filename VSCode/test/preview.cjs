// Run after npm run compile with HUXERUI_HOME pointing to an installed SDK.
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { EventEmitter, once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { promisify } = require('node:util');
const { PreviewBuild } = require('../out/previewBuild');
const { PreviewRunner } = require('../out/previewRunner');
const { previewFunctions, matchFunction } = require('../out/previewFunctions');
const { msvcEnvironment, executableName } = require('../out/sourceSdk');

const execute = promisify(execFile);

test('View discovery respects C++ scopes, overloads, default arguments and source offsets', async () => {
  const source = `
// 中文 🔍 View Ignore() {}
const char* title = R"(View Ignore() {})";
View Declaration();
namespace demo::cards {
[[huxerui::composable]] static auto Card(const std::string& title, bool enabled, int count = 3) -> huxerui::View { return {}; }
View Card(Model item) { return {}; }
struct Badge {
  View Icon() const { return {}; }
  static View Logo() { return {}; }
};
auto Derived() { return Badge::Logo(); }
}
namespace { View App() { return {}; } }
`;
  const functions = await previewFunctions(source);
  assert.deepEqual(functions.filter(fn => fn.view).map(fn => fn.name), [
    '::demo::cards::Card', '::demo::cards::Card', '::demo::cards::Badge::Icon', '::demo::cards::Badge::Logo', '::App',
  ]);
  assert.equal(functions[0].offset, source.indexOf('Card('));
  assert.equal(functions[0].call, '::demo::cards::Card(std::string{"Sample"}, false)');
  assert.deepEqual(functions.map(fn => fn.needsInput), [false, true, true, false, false, false]);
  assert.equal(functions[4].call, '::demo::cards::Derived()');
  assert.equal(matchFunction(await previewFunctions('\n' + source), functions[1]).signature, '(Model item)');
  assert.equal(matchFunction(await previewFunctions(source.replace('App()', 'App(int n)')), functions[5]).call, '::App(1)');
  assert.equal(matchFunction(await previewFunctions('View Other() { return {}; }'), functions[5]), undefined);
});

test('function preview renders a selected View and keeps the previous frame live during rebuilds', {
  skip: !process.env.HUXERUI_HOME && 'Set HUXERUI_HOME to run the native integration test',
  timeout: 180_000,
}, async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'huxerui preview-'));
  const sdk = { root: process.env.HUXERUI_HOME };
  const windows = process.platform === 'win32';
  const env = windows && !process.env.VCToolsInstallDir ? await msvcEnvironment() : process.env;
  const generator = await execute('ninja', ['--version'], { env, windowsHide: true })
    .then(() => 'Ninja', () => windows ? 'NMake Makefiles' : 'Unix Makefiles');
  const tools = { cmake: 'cmake', generator, env };
  const tasks = {
    async buildForPreview(project, { executable, args, cwd, env }) {
      await execute(executable, args, { cwd, env, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
      return 0;
    },
  };
  const root = path.join(directory, 'sample');
  const project = { root: { fsPath: root } };
  const frames = new EventEmitter();
  const runners = [];
  let build;
  t.after(async () => {
    await Promise.all(runners.map(runner => runner.stop()));
    await build?.close();
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 8 });
  });
  await execute(path.join(sdk.root, 'bin', executableName), ['create', 'app', 'sample',
    '--build-system', 'cmake', '--platform', 'android', '--id', 'org.huxerui.sample', '--agent', 'none', '--yes'],
    { cwd: directory, env, windowsHide: true });
  await fs.writeFile(path.join(root, 'src', 'app.cpp'), `
#include <huxerui/huxerui.h>
#include <app_resources.h>
#include <iostream>

using namespace huxerui;

namespace demo {
[[huxerui::composable]]
static View Counter(int initial) {
  auto count = UseState(initial);
  return Button(UseString(app::strings::app_name) + std::to_string(count.Get())).OnClick([count] {
    std::cout << "clicked" << std::endl;
    count += 1;
  }).With(Frame{.width = 200.0F, .height = 80.0F});
}

}
View App() { return Text("Entry"); }
const Application application{App};
`);
  const templates = path.resolve(__dirname, '../media/preview');
  build = await PreviewBuild.open(project, sdk, tools, templates);
  await assert.rejects(PreviewBuild.open(project, sdk, tools, templates), /Another Live Preview/);
  const launch = async (call, file = path.join(root, 'src', 'app.cpp')) => {
    await build.compile(tasks, t.signal, file, call);
    const program = await build.stage();
    const runner = new PreviewRunner(program, 'resize 200 80 1', frame => frames.emit('frame', frame),
      error => assert.fail(error), line => t.diagnostic(line));
    runners.push(runner);
    const first = await runner.firstFrame;
    assert.equal(first.pixels.byteLength, 200 * 80 * 4);
    assert(new Uint8Array(first.pixels).some(value => value !== 0));
    return { runner, first, program };
  };
  const original = await launch('::demo::Counter(0)');
  if (windows) {
    const buildNormally = tasks.buildForPreview;
    tasks.buildForPreview = async () => {
      tasks.buildForPreview = buildNormally;
      const output = build.lastExecutable;
      assert(output.startsWith(root + path.sep) || path.relative(root, output).startsWith('build' + path.sep));
      await fs.unlink(output);
      return 1;
    };
  }
  const entry = await launch('::App()');
  assert.notDeepEqual(Buffer.from(original.first.pixels), Buffer.from(entry.first.pixels));
  await entry.runner.stop();
  const changed = await launch('::demo::Counter(42)');
  assert.notDeepEqual(Buffer.from(original.first.pixels), Buffer.from(changed.first.pixels));
  await changed.runner.stop();
  await fs.writeFile(path.join(root, 'resources/strings/default.properties'), 'app_name = "Updated"\n');
  const updated = await launch('::demo::Counter(0)');
  assert.notDeepEqual(Buffer.from(original.first.pixels), Buffer.from(updated.first.pixels));

  const { runner } = original;
  const next = async () => {
    const result = once(frames, 'frame', { signal: AbortSignal.timeout(5000) });
    runner.send('ack');
    return (await result)[0];
  };
  runner.send('pointer 0 1 70 34 0 1 1 0');
  runner.send('pointer 1 1 70 34 0 1 0 0');
  assert.notDeepEqual(Buffer.from((await next()).pixels), Buffer.from(original.first.pixels));
  runner.send('resize 320 200 1.5');
  const resized = await next();
  assert.deepEqual([resized.width, resized.height, resized.pixels.byteLength], [480, 300, 480 * 300 * 4]);
  assert.deepEqual([resized.viewportWidth, resized.viewportHeight], [320, 200]);
  runner.send('resize 320 180 1.5');
  runner.send('resize 320 120 1.5');
  const shorter = await next();
  assert.deepEqual([shorter.viewportWidth, shorter.viewportHeight, shorter.width, shorter.height], [320, 120, 480, 180]);
  await runner.stop();
  await assert.rejects(fs.stat(original.program.directory), { code: 'ENOENT' });
});
