const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

async function createSampleWorkspace() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'huxerui-zed-test-'));
  await fs.mkdir(path.join(dir, 'src'), { recursive: true });
  await fs.mkdir(path.join(dir, 'resources', 'strings'), { recursive: true });
  await fs.mkdir(path.join(dir, 'resources', 'images'), { recursive: true });
  await fs.mkdir(path.join(dir, 'resources', 'raw'), { recursive: true });
  await fs.mkdir(path.join(dir, 'platform', 'macos'), { recursive: true });
  await fs.mkdir(path.join(dir, 'platform', 'android'), { recursive: true });
  await fs.mkdir(path.join(dir, 'platform', 'web'), { recursive: true });

  await fs.writeFile(
    path.join(dir, 'CMakeLists.txt'),
    'cmake_minimum_required(VERSION 3.25)\n' +
    'huxerui_add_app(demo RESOURCE_NAMESPACE app)\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(dir, 'resources', 'strings', 'default.properties'),
    '# App strings\napp_name = HuxerUI Demo\nclass = Reserved\n',
    'utf8',
  );
  await fs.writeFile(path.join(dir, 'resources', 'images', 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  await fs.writeFile(path.join(dir, 'resources', 'images', 'logo@2x.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  await fs.writeFile(path.join(dir, 'resources', 'raw', 'sample-config.json'), '{"ok":true}\n', 'utf8');
  await fs.writeFile(
    path.join(dir, 'src', 'app.cpp'),
    [
      '#include <huxerui/huxerui.h>',
      '#include <string>',
      '',
      '[[huxerui::composable]]',
      'huxerui::View Counter(int value, std::string title = "Hi") {',
      '  auto s = app::strings::app_name;',
      '  auto missing = app::strings::does_not_exist;',
      '  return huxerui::Text(std::to_string(value));',
      '}',
      '',
      'namespace ui {',
      'auto Banner(const std::string& label, bool active) -> huxerui::View {',
      '  return huxerui::Text(label);',
      '}',
      '}',
      '',
      '[[huxerui::composable]]',
      'huxerui::View App() {',
      '  return Counter(1);',
      '}',
    ].join('\n') + '\n',
    'utf8',
  );
  return dir;
}

module.exports = { createSampleWorkspace };
