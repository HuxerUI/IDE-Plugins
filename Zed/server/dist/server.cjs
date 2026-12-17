"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf, __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from == "object" || typeof from == "function")
    for (let key of __getOwnPropNames(from))
      !__hasOwnProp.call(to, key) && key !== except && __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: !0 }) : target,
  mod
));

// src/create/create.ts
var import_node_child_process3 = require("node:child_process"), import_node_crypto2 = require("node:crypto"), fs5 = __toESM(require("node:fs/promises")), http = __toESM(require("node:http")), path6 = __toESM(require("node:path")), import_node_util2 = require("node:util");

// assets/create/wizard.html
var wizard_default = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Create HuxerUI Project \xB7 Zed</title>
  <style>
    :root { color-scheme: dark light; --bg: #14171d; --card: #1d212b; --border: #313847; --fg: #eef1f6; --muted: #98a2b3; --accent: #3b82f6; --ok: #22c55e; --err: #ef4444; }
    @media (prefers-color-scheme: light) {
      :root { --bg: #f3f5f8; --card: #ffffff; --border: #d0d7e2; --fg: #111827; --muted: #667085; --accent: #2563eb; }
    }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; background: var(--bg); color: var(--fg); font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; display: grid; place-items: center; padding: 24px; }
    .card { width: 100%; max-width: 560px; background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 24px; box-shadow: 0 12px 40px rgba(0,0,0,0.28); }
    h1 { margin: 0 0 4px; font-size: 20px; }
    .sub { margin: 0 0 18px; color: var(--muted); font-size: 13px; }
    .field { margin-bottom: 14px; }
    label.title { display: block; font-weight: 600; margin-bottom: 5px; font-size: 13px; }
    input[type=text], select { width: 100%; background: var(--bg); color: var(--fg); border: 1px solid var(--border); border-radius: 6px; padding: 8px 10px; font: inherit; }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; }
    .chip { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); cursor: pointer; font-size: 13px; }
    .hint { color: var(--muted); font-size: 12px; margin-top: 4px; }
    .actions { display: flex; gap: 10px; justify-content: flex-end; margin-top: 20px; }
    button { border: 1px solid var(--border); background: var(--bg); color: var(--fg); border-radius: 6px; padding: 8px 16px; font: inherit; font-weight: 600; cursor: pointer; }
    button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
    button:disabled { opacity: 0.6; cursor: wait; }
    pre#result { margin: 16px 0 0; padding: 12px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; word-break: break-word; }
    pre#result[hidden] { display: none; }
    pre#result.ok { border-color: var(--ok); }
    pre#result.err { border-color: var(--err); color: #fca5a5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Create HuxerUI Project</h1>
    <p class="sub">__SDK_HINT__</p>
    <form id="form">
      <div class="row">
        <div class="field">
          <label class="title" for="kind">Project Type</label>
          <select id="kind" name="kind">
            <option value="app" selected>Application</option>
            <option value="library">Library (with Preview App)</option>
          </select>
        </div>
        <div class="field">
          <label class="title" for="buildSystem">Build System</label>
          <select id="buildSystem" name="buildSystem">
            <option value="cmake" selected>CMake</option>
            <option value="mcpp">mcpp</option>
          </select>
        </div>
      </div>
      <div class="field">
        <label class="title" for="name">Project Name</label>
        <input id="name" name="name" type="text" placeholder="MyHuxerApp" required autofocus />
      </div>
      <div class="field">
        <label class="title" for="parent">Parent Directory</label>
        <input id="parent" name="parent" type="text" value="__DEFAULT_PARENT__" required />
      </div>
      <div class="field" id="idField">
        <label class="title" for="projectId">Project ID (CMake)</label>
        <input id="projectId" name="projectId" type="text" placeholder="com.example.myhuxerapp" />
      </div>
      <div class="field" id="platformsField">
        <label class="title">Target Platforms</label>
        <div class="chips">
          __PLATFORM_CHECKBOXES__
        </div>
        <div class="hint" id="platformHint">Choose target shells for the application.</div>
      </div>
      <div class="field" id="templateField" hidden>
        <label class="title" for="template">mcpp Template</label>
        <select id="template" name="template">
          <option value="app" selected>App</option>
          <option value="navigation">Navigation</option>
        </select>
      </div>
      <div class="field">
        <label class="title">AI Skills</label>
        <div class="chips">
          <label class="chip"><input id="includeAgentSkills" name="includeAgentSkills" type="checkbox" checked /> Include AI agent skills (.agents/skills)</label>
        </div>
      </div>
      <div class="field">
        <label class="title" for="sdk">SDK Path Override (optional)</label>
        <input id="sdk" name="sdk" type="text" placeholder="__SDK_PLACEHOLDER__" />
      </div>
      <div class="actions">
        <button type="button" id="cancel">Close</button>
        <button type="submit" class="primary" id="submit">Create Project</button>
      </div>
    </form>
    <pre id="result" hidden></pre>
  </div>
  <script>
    const token = __TOKEN_JSON__;
    const form = document.querySelector('#form');
    const kind = document.querySelector('#kind');
    const buildSystem = document.querySelector('#buildSystem');
    const nameInput = document.querySelector('#name');
    const idInput = document.querySelector('#projectId');
    const idField = document.querySelector('#idField');
    const platformsField = document.querySelector('#platformsField');
    const platformHint = document.querySelector('#platformHint');
    const templateField = document.querySelector('#templateField');
    const result = document.querySelector('#result');
    const submitBtn = document.querySelector('#submit');
    let idTouched = false;

    function deriveId(name) {
      const cleaned = name.toLowerCase().replace(/[^a-z0-9]/g, '');
      const seg = cleaned && /^[a-z]/.test(cleaned) ? cleaned : 'app' + cleaned;
      return 'com.example.' + seg;
    }

    nameInput.addEventListener('input', () => {
      if (!idTouched) idInput.value = nameInput.value ? deriveId(nameInput.value) : '';
    });
    idInput.addEventListener('input', () => { idTouched = idInput.value.trim().length > 0; });

    function updateVisibility() {
      const isCmake = buildSystem.value === 'cmake';
      const isApp = kind.value === 'app';
      idField.hidden = !isCmake;
      platformsField.hidden = !isCmake;
      templateField.hidden = isCmake || !isApp;
      platformHint.textContent = isApp
        ? 'Choose target shells for the application.'
        : 'Optional native integration platforms (leave empty for a common library).';
      if (!isApp) {
        for (const box of form.querySelectorAll('input[name="platforms"]')) box.checked = false;
      }
    }
    kind.addEventListener('change', updateVisibility);
    buildSystem.addEventListener('change', updateVisibility);

    document.querySelector('#cancel').addEventListener('click', () => {
      fetch('/api/close?token=' + encodeURIComponent(token), { method: 'POST' }).finally(() => window.close());
    });

    form.addEventListener('submit', async e => {
      e.preventDefault();
      submitBtn.disabled = true;
      result.hidden = false;
      result.className = '';
      result.textContent = 'Creating HuxerUI project\u2026';
      try {
        const platforms = [...form.querySelectorAll('input[name="platforms"]:checked')].map(el => el.value);
        const body = {
          kind: kind.value,
          buildSystem: buildSystem.value,
          name: nameInput.value.trim(),
          parent: document.querySelector('#parent').value.trim(),
          projectId: idInput.value.trim(),
          platforms,
          template: document.querySelector('#template').value,
          includeAgentSkills: document.querySelector('#includeAgentSkills').checked,
          sdk: document.querySelector('#sdk').value.trim() || undefined,
        };
        const resp = await fetch('/api/create?token=' + encodeURIComponent(token), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || 'Project creation failed.');
        result.className = 'ok';
        result.textContent = 'Project created at:\\n' + data.root + '\\n\\n' +
          'Generated Zed tasks & debug configs in .zed/.\\n' +
          'Open this folder in Zed (File -> Open) to start developing.';
      } catch (err) {
        result.className = 'err';
        result.textContent = String(err.message || err);
      } finally {
        submitBtn.disabled = false;
      }
    });
  </script>
</body>
</html>
`;

// src/core/projects.ts
var fs = __toESM(require("node:fs/promises")), path2 = __toESM(require("node:path"));

// src/core/util.ts
var import_node_child_process = require("node:child_process"), import_node_fs = require("node:fs"), path = __toESM(require("node:path")), import_node_url = require("node:url");
function pathToFileUri(filePath) {
  return (0, import_node_url.pathToFileURL)(path.resolve(filePath)).toString();
}
function fileUriToPath(uri) {
  if (uri.startsWith("file://"))
    try {
      return (0, import_node_url.fileURLToPath)(uri);
    } catch {
      return;
    }
}
function isPathInside(root, candidate) {
  let relative7 = path.relative(root, candidate);
  return !!relative7 && relative7 !== ".." && !relative7.startsWith(".." + path.sep) && !path.isAbsolute(relative7);
}
function isSameOrInside(root, candidate) {
  let relative7 = path.relative(root, candidate);
  return relative7 === "" || relative7 !== ".." && !relative7.startsWith(".." + path.sep) && !path.isAbsolute(relative7);
}
function realpathOrSame(filePath) {
  try {
    return import_node_fs.realpathSync.native(filePath);
  } catch {
    return path.resolve(filePath);
  }
}
function computeLineStarts(text) {
  let starts = [0];
  for (let i = 0; i < text.length; i++) {
    let ch = text.charCodeAt(i);
    ch === 13 ? (text.charCodeAt(i + 1) === 10 && i++, starts.push(i + 1)) : ch === 10 && starts.push(i + 1);
  }
  return starts;
}
function offsetAt(text, position, lineStarts) {
  let starts = lineStarts ?? computeLineStarts(text);
  if (position.line <= 0)
    return Math.max(0, Math.min(text.length, position.character));
  if (position.line >= starts.length)
    return text.length;
  let lineStart = starts[position.line], nextLineStart = position.line + 1 < starts.length ? starts[position.line + 1] : text.length;
  return Math.max(lineStart, Math.min(nextLineStart, lineStart + position.character));
}
function positionAt(text, offset, lineStarts) {
  let starts = lineStarts ?? computeLineStarts(text), clamped = Math.max(0, Math.min(text.length, offset)), low = 0, high = starts.length - 1;
  for (; low < high; ) {
    let mid = low + high + 1 >> 1;
    starts[mid] <= clamped ? low = mid : high = mid - 1;
  }
  return { line: low, character: clamped - starts[low] };
}
function lineTextAt(text, line, lineStarts) {
  let starts = lineStarts ?? computeLineStarts(text);
  if (line < 0 || line >= starts.length) return "";
  let start = starts[line], end = line + 1 < starts.length ? starts[line + 1] : text.length;
  return end > start && text.charCodeAt(end - 1) === 10 && end--, end > start && text.charCodeAt(end - 1) === 13 && end--, text.slice(start, end);
}
var ContentLengthReader = class {
  constructor(onMessage) {
    this.onMessage = onMessage;
  }
  buffer = Buffer.alloc(0);
  feed(chunk) {
    for (this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk; ; ) {
      let headerEnd = this.buffer.indexOf(`\r
\r
`);
      if (headerEnd === -1) return;
      let header = this.buffer.subarray(0, headerEnd).toString("ascii"), match = /Content-Length:\s*(\d+)/i.exec(header);
      if (!match) {
        this.buffer = this.buffer.subarray(headerEnd + 4);
        continue;
      }
      let length = Number(match[1]), messageStart = headerEnd + 4;
      if (this.buffer.length < messageStart + length) return;
      let body = this.buffer.subarray(messageStart, messageStart + length).toString("utf8");
      this.buffer = this.buffer.subarray(messageStart + length);
      try {
        this.onMessage(JSON.parse(body));
      } catch {
      }
    }
  }
};
function encodeContentLengthMessage(payload) {
  let body = Buffer.from(JSON.stringify(payload), "utf8"), header = Buffer.from(`Content-Length: ${body.length}\r
\r
`, "ascii");
  return Buffer.concat([header, body]);
}
function openUrlInBrowser(url) {
  try {
    process.platform === "darwin" ? (0, import_node_child_process.spawn)("open", [url], { stdio: "ignore", detached: !0 }).unref() : process.platform === "win32" ? (0, import_node_child_process.spawn)("cmd", ["/c", "start", "", url], { stdio: "ignore", detached: !0, windowsHide: !0 }).unref() : (0, import_node_child_process.spawn)("xdg-open", [url], { stdio: "ignore", detached: !0 }).unref();
  } catch {
  }
}

// src/core/projects.ts
var targets = ["windows", "macos", "linux", "android", "ios", "web"], hostTargets = {
  win32: "windows",
  darwin: "macos",
  linux: "linux"
}, hostTarget = hostTargets[process.platform];
function isTarget(value) {
  return typeof value == "string" && targets.includes(value);
}
function isMobile(target) {
  return target === "android" || target === "ios";
}
function canBuild(target) {
  return target === hostTarget || hostTarget !== void 0 && (target === "android" || target === "web") || hostTarget === "macos" && target === "ios";
}
function debugTargets(project) {
  return project.buildSystem !== "cmake" ? [] : project.platforms.filter((target) => target !== "web" && (target === hostTarget || isMobile(target) && canBuild(target)));
}
var ignoredDirectoryNames = /* @__PURE__ */ new Set([
  ".git",
  ".huxerui",
  ".zed",
  ".vscode",
  "build",
  "dist",
  "node_modules",
  "_deps",
  "out",
  "target"
]);
function isIgnoredDirectoryName(name) {
  return ignoredDirectoryNames.has(name) || name.startsWith("build-") || name.startsWith("cmake-build-");
}
async function readText(directory, filename) {
  return fs.readFile(path2.join(directory, filename), "utf8").catch(() => "");
}
async function readPlatforms(directory) {
  return (await fs.readdir(path2.join(directory, "platform"), { withFileTypes: !0 }).catch(() => [])).filter((entry) => entry.isDirectory() || entry.isSymbolicLink()).map((entry) => entry.name).filter(isTarget).sort();
}
async function inspectProjects(workspaceRoot, root = workspaceRoot) {
  let [cmake, cmakeProject, manifest, rules] = await Promise.all([
    readText(root, "CMakeLists.txt"),
    readText(root, "HuxerUIProject.cmake"),
    readText(root, "mcpp.toml"),
    readText(root, "build.mcpp")
  ]), projects = [];
  if (cmake && (cmakeProject || /\b(?:huxerui_add_(?:app|library)|find_package\s*\(\s*HuxerUI|HuxerUI::)/i.test(cmake))) {
    let previewRoot = path2.join(root, "examples", "preview"), preview = await readText(previewRoot, "CMakeLists.txt") ? previewRoot : void 0, platforms = await readPlatforms(preview ?? root);
    projects.push({
      workspaceRoot,
      root,
      buildSystem: "cmake",
      platforms,
      preview,
      runnable: platforms.length > 0
    });
  }
  if (manifest && (/\bhuxerui\.huxerui\b/.test(manifest) || /\bhuxerui\s*=\s*\{\s*path\s*=/.test(manifest) || /\bimport\s+huxerui\.rules\s*;/.test(rules))) {
    let runnable = /^\s*(?:kind|type)\s*=\s*["'](?:app|bin|exe)["']/m.test(manifest);
    projects.push({
      workspaceRoot,
      root,
      buildSystem: "mcpp",
      platforms: runnable ? await readPlatforms(root) : [],
      runnable
    });
  }
  return projects;
}
var markerFiles = /* @__PURE__ */ new Set(["HuxerUIProject.cmake", "CMakeLists.txt", "mcpp.toml", "build.mcpp"]);
async function collectCandidateDirs(workspaceRoot, maxDepth = 5) {
  let roots = /* @__PURE__ */ new Set([path2.resolve(workspaceRoot)]), queue = [{ dir: path2.resolve(workspaceRoot), depth: 0 }];
  for (; queue.length; ) {
    let { dir, depth } = queue.shift(), entries = await fs.readdir(dir, { withFileTypes: !0 }).catch(() => []);
    for (let entry of entries)
      entry.isFile() && markerFiles.has(entry.name) ? roots.add(dir) : entry.isDirectory() && depth < maxDepth && !isIgnoredDirectoryName(entry.name) && queue.push({ dir: path2.join(dir, entry.name), depth: depth + 1 });
  }
  return [...roots];
}
async function discoverProjects(workspaceRoots) {
  let found = [];
  for (let workspaceRoot of workspaceRoots) {
    let resolvedRoot = path2.resolve(workspaceRoot), candidates = await collectCandidateDirs(resolvedRoot), batches = await Promise.all(candidates.map((dir) => inspectProjects(resolvedRoot, dir)));
    found.push(...batches.flat());
  }
  let previews = new Set(found.map((project) => project.preview && realpathOrSame(project.preview)).filter(Boolean));
  return found.filter((project) => !previews.has(realpathOrSame(project.root))).sort((a, b) => a.root.localeCompare(b.root));
}
function findOwnerProject(projects, filePath) {
  let target = realpathOrSame(filePath), matches = projects.filter((project) => isSameOrInside(realpathOrSame(project.root), target));
  if (matches.length)
    return matches.sort((a, b) => b.root.length - a.root.length), matches[0];
}

// src/core/sdk.ts
var import_node_child_process2 = require("node:child_process"), import_node_fs2 = require("node:fs"), fs2 = __toESM(require("node:fs/promises")), os = __toESM(require("node:os")), path3 = __toESM(require("node:path")), import_node_util = require("node:util"), execFileAsync = (0, import_node_util.promisify)(import_node_child_process2.execFile), executableName = process.platform === "win32" ? "huxerui.exe" : "huxerui", targetAbis = {
  android: ["arm64-v8a", "x86_64"],
  ios: ["arm64", "x86_64"]
};
var iosIpaFormats = ["development", "ad-hoc", "app-store", "enterprise"], iosPackageFormats = [...iosIpaFormats, "xcarchive", "simulator"], pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
function sdkEnvironment(sdk, baseEnv = process.env) {
  return {
    ...baseEnv,
    HUXERUI_HOME: sdk.root,
    [pathKey]: [path3.dirname(sdk.cli), baseEnv[pathKey]].filter(Boolean).join(path3.delimiter)
  };
}
async function sdkCommand(sdk, args, cwd, timeout = 15e3) {
  let { stdout } = await execFileAsync(sdk.cli, args, {
    cwd,
    env: sdkEnvironment(sdk),
    timeout,
    windowsHide: !0
  });
  return stdout;
}
function isSupportedSdkVersion(version) {
  let match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  if (!match) return !1;
  let [, major, minor] = match.map(Number);
  return major > 0 || minor >= 5;
}
function supportsLivePreview(version) {
  let match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  if (!match) return !1;
  let [, major, minor] = match.map(Number);
  return major > 0 || minor >= 6;
}
async function fileExists(filePath) {
  return fs2.stat(filePath).then((stat7) => stat7.isFile(), () => !1);
}
async function directoryExists(dirPath) {
  return fs2.stat(dirPath).then((stat7) => stat7.isDirectory(), () => !1);
}
async function hasInstalledLayout(root) {
  let configPath = path3.join("cmake", "HuxerUI", "HuxerUIConfig.cmake"), lib = path3.join(root, "lib"), subdirs = await fs2.readdir(lib, { withFileTypes: !0 }).catch(() => []), prefixes = [
    lib,
    path3.join(root, "lib64"),
    path3.join(root, "share"),
    ...subdirs.filter((entry) => entry.isDirectory()).map((entry) => path3.join(lib, entry.name))
  ], share = path3.join(root, "share", "huxerui");
  return await fileExists(path3.join(root, "include", "huxerui", "huxerui.h")) && await fileExists(path3.join(share, "resources", "huxerui", "resources.bin")) && await directoryExists(path3.join(share, "tools")) && await directoryExists(path3.join(share, "skills", "huxerui-app-development")) && (await Promise.all(prefixes.map((prefix) => fileExists(path3.join(prefix, configPath))))).some(Boolean);
}
async function isSourceCheckout(root) {
  try {
    let markers = await Promise.all([
      fs2.stat(path3.join(root, "CMakeLists.txt")),
      fs2.stat(path3.join(root, "cmake", "HuxerUIApp.cmake")),
      fs2.stat(path3.join(root, "include", "huxerui", "huxerui.h")),
      fs2.stat(path3.join(root, "tools", "huxerui_cli", "CMakeLists.txt")),
      fs2.stat(path3.join(root, "tools", "prebuilt"))
    ]);
    return markers.slice(0, -1).every((marker) => marker.isFile()) && markers[4].isDirectory();
  } catch {
    return !1;
  }
}
function cliOutputs(buildDir) {
  return [
    path3.join(buildDir, executableName),
    path3.join(buildDir, "Release", executableName),
    path3.join(buildDir, "Debug", executableName),
    path3.join(buildDir, "bin", executableName),
    path3.join(buildDir, "bin", "Release", executableName),
    path3.join(buildDir, "bin", "Debug", executableName)
  ];
}
async function sourceCliCandidates(root, explicit) {
  let entries = await fs2.readdir(root, { withFileTypes: !0 }).catch(() => []), builds = [
    "build",
    "out",
    path3.join("out", "huxerui-cli"),
    ...entries.filter((entry) => entry.isDirectory() && entry.name.startsWith("cmake-build-")).map((entry) => entry.name)
  ];
  return [explicit, ...builds.flatMap((build) => cliOutputs(path3.join(root, build)))].filter((file) => !!file);
}
async function inspectSdk(directory, sourceCli) {
  if (!(!path3.isAbsolute(directory) || sourceCli && !path3.isAbsolute(sourceCli)))
    try {
      let root = await fs2.realpath(directory), type = sourceCli ? "source" : "installed", cli = await fs2.realpath(sourceCli ?? path3.join(root, "bin", executableName));
      if (type === "source") {
        if (!await isSourceCheckout(root)) return;
      } else if (!await hasInstalledLayout(root))
        return;
      await fs2.access(cli, import_node_fs2.constants.X_OK);
      let sdk = { root, cli, type, version: "" }, versionOutput = await sdkCommand(sdk, ["--version"], root), version = /^huxerui\s+(\d+\.\d+\.\d+)\s*$/.exec(versionOutput)?.[1];
      return !version || type === "installed" && !isSupportedSdkVersion(version) ? void 0 : (sdk.version = version, sdk);
    } catch {
      return;
    }
}
function defaultSdkDirectory() {
  switch (process.platform) {
    case "darwin":
      return path3.join(os.homedir(), "Library", "Developer", "HuxerUI");
    case "linux":
      return path3.join(os.homedir(), ".local", "share", "HuxerUI");
    case "win32":
      return process.env.LOCALAPPDATA ? path3.join(process.env.LOCALAPPDATA, "HuxerUI") : void 0;
    default:
      return;
  }
}
async function resolveSdk(projectRoot, settings = {}) {
  let required = (settings.sdkVersion ?? "").trim(), matchesVersion = (sdk) => !required || sdk.type === "installed" && sdk.version === required;
  if (settings.sdk && path3.isAbsolute(settings.sdk)) {
    let installed = await inspectSdk(settings.sdk);
    if (installed && matchesVersion(installed)) return installed;
    if (!required && await isSourceCheckout(settings.sdk))
      for (let cli of await sourceCliCandidates(settings.sdk, settings.sourceCli)) {
        let sourceSdk = await inspectSdk(settings.sdk, cli);
        if (sourceSdk) return sourceSdk;
      }
  }
  let installedDirs = new Set(
    (settings.sdkPaths ?? []).filter((entry) => typeof entry == "string" && path3.isAbsolute(entry))
  );
  process.env.HUXERUI_HOME && path3.isAbsolute(process.env.HUXERUI_HOME) && installedDirs.add(process.env.HUXERUI_HOME);
  for (let dir of (process.env[pathKey] ?? "").split(path3.delimiter).filter(path3.isAbsolute)) {
    let cli = await fs2.realpath(path3.join(dir, executableName)).catch(() => {
    });
    cli && path3.basename(path3.dirname(cli)).toLowerCase() === "bin" && installedDirs.add(path3.dirname(path3.dirname(cli)));
  }
  let standard = defaultSdkDirectory();
  if (standard) {
    installedDirs.add(standard);
    let versionsDir = standard + "-versions", versions = await fs2.readdir(versionsDir, { withFileTypes: !0 }).catch(() => []);
    for (let entry of versions.filter((item) => item.isDirectory()))
      installedDirs.add(path3.join(versionsDir, entry.name));
  }
  let matchingInstalled = (await Promise.all([...installedDirs].map((dir) => inspectSdk(dir)))).filter((sdk) => !!(sdk && matchesVersion(sdk)));
  if (matchingInstalled.length) {
    let envHome = process.env.HUXERUI_HOME ? await fs2.realpath(process.env.HUXERUI_HOME).catch(() => {
    }) : void 0, fromEnv = envHome && matchingInstalled.find((sdk) => sdk.root === envHome);
    return fromEnv || (matchingInstalled.sort((a, b) => b.version.localeCompare(a.version, "en", { numeric: !0 })), matchingInstalled[0]);
  }
  if (required) return;
  let parent = path3.dirname(projectRoot), checkoutCandidates = [
    settings.sourceCheckout,
    process.env.HUXERUI_HOME,
    projectRoot,
    parent,
    path3.join(projectRoot, "HuxerUI"),
    path3.join(parent, "HuxerUI")
  ].filter((dir) => !!(dir && path3.isAbsolute(dir)));
  for (let dir of checkoutCandidates) {
    if (!await isSourceCheckout(dir)) continue;
    let canonical = await fs2.realpath(dir).catch(() => dir), explicitCli = settings.sourceCheckout && canonical === await fs2.realpath(settings.sourceCheckout).catch(() => "") ? settings.sourceCli : void 0;
    for (let cli of await sourceCliCandidates(canonical, explicitCli)) {
      let sdk = await inspectSdk(canonical, cli);
      if (sdk) return cli === explicitCli ? { ...sdk, externalCli: !0 } : sdk;
    }
  }
}
async function readyDevices(sdk, projectRoot, target) {
  let output = await sdkCommand(sdk, ["devices", target], projectRoot), ready = [];
  for (let line of output.split(/\r?\n/)) {
    let match = /^\s*\[ready\]\s+(\S+)(?:\s+\((.+)\))?\s*$/.exec(line);
    match && ready.push({ id: match[1], label: match[2] ?? match[1] });
  }
  if (!ready.length) return ready;
  if (target === "ios") {
    let simulators = await execFileAsync("xcrun", ["simctl", "list", "devices", "--json"], {
      cwd: projectRoot,
      env: sdkEnvironment(sdk),
      timeout: 5e3
    }).then((result) => {
      let parsed = JSON.parse(result.stdout);
      return new Set(Object.values(parsed.devices).flat().map((device) => device.udid.toLowerCase()));
    }).catch(() => {
    });
    return simulators ? ready.map((device) => ({ ...device, kind: simulators.has(device.id.toLowerCase()) ? "simulator" : "physical" })) : ready;
  }
  let adbPath = await sdkCommand(
    sdk,
    ["doctor", "android", "--operation", "devices", "--sdk", sdk.root, "--json"],
    projectRoot,
    3e4
  ).then((json) => {
    let plan = JSON.parse(json);
    return plan.schema === 1 ? plan.checks?.find((check) => check.id === "android.platform_tools" && check.status === "ready")?.path : void 0;
  }).catch(() => {
  });
  return typeof adbPath != "string" || !path3.isAbsolute(adbPath) ? ready : Promise.all(ready.map(async (device) => {
    for (let prop of ["ro.product.cpu.abilist", "ro.product.cpu.abi"]) {
      let abis = (await execFileAsync(adbPath, ["-s", device.id, "shell", "getprop", prop], {
        cwd: projectRoot,
        windowsHide: !0,
        timeout: 3e3
      }).catch(() => {
      }))?.stdout.trim().split(",").map((abi) => abi.trim()).filter(Boolean);
      if (abis?.length && abis.every((abi) => /^[a-z0-9_-]+$/.test(abi)))
        return { ...device, abis };
    }
    return device;
  }));
}
function isIosPackageFormat(value) {
  return typeof value == "string" && iosPackageFormats.includes(value);
}
function isExpiredDate(value, now = Date.now()) {
  if (!value) return !1;
  let timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && timestamp < now;
}
function parseIosSigningCatalog(json, now = Date.now()) {
  let parsed = JSON.parse(json);
  if (parsed?.schema !== 1 || parsed.platform !== "ios" || !Array.isArray(parsed.teams) || !Array.isArray(parsed.certificates) || !Array.isArray(parsed.profiles))
    throw new Error("The HuxerUI CLI returned an invalid iOS signing catalog.");
  let teams = [];
  for (let entry of parsed.teams) {
    if (!entry || typeof entry != "object") continue;
    let raw = entry;
    typeof raw.id != "string" || !raw.id || teams.push({
      id: raw.id,
      name: typeof raw.name == "string" ? raw.name : "",
      type: typeof raw.type == "string" && raw.type ? raw.type : void 0,
      freeProvisioning: raw.freeProvisioning === !0
    });
  }
  let certificates = [];
  for (let entry of parsed.certificates) {
    if (!entry || typeof entry != "object") continue;
    let raw = entry;
    typeof raw.sha1 != "string" || !raw.sha1 || typeof raw.name != "string" || certificates.push({
      sha1: raw.sha1,
      name: raw.name,
      teamId: typeof raw.teamId == "string" && raw.teamId ? raw.teamId : void 0,
      teamName: typeof raw.teamName == "string" && raw.teamName ? raw.teamName : void 0,
      expires: typeof raw.expires == "string" && raw.expires ? raw.expires : void 0
    });
  }
  let profiles = [];
  for (let entry of parsed.profiles) {
    if (!entry || typeof entry != "object") continue;
    let raw = entry;
    if (typeof raw.uuid != "string" || !raw.uuid || typeof raw.name != "string") continue;
    let expires = typeof raw.expires == "string" ? raw.expires : "";
    profiles.push({
      uuid: raw.uuid,
      name: raw.name,
      teamId: typeof raw.teamId == "string" ? raw.teamId : "",
      teamName: typeof raw.teamName == "string" ? raw.teamName : "",
      bundleIdPattern: typeof raw.bundleIdPattern == "string" ? raw.bundleIdPattern : "",
      exportMethod: typeof raw.exportMethod == "string" ? raw.exportMethod : "",
      expires,
      xcodeManaged: raw.xcodeManaged === !0,
      matchesProject: typeof raw.matchesProject == "boolean" ? raw.matchesProject : void 0,
      expired: isExpiredDate(expires, now)
    });
  }
  return profiles.sort((a, b) => {
    if (a.expired !== b.expired) return a.expired ? 1 : -1;
    let aMatch = a.matchesProject === !0 ? 1 : 0, bMatch = b.matchesProject === !0 ? 1 : 0;
    return aMatch !== bMatch ? bMatch - aMatch : a.name.localeCompare(b.name) || a.uuid.localeCompare(b.uuid);
  }), {
    bundleIdentifier: typeof parsed.bundleIdentifier == "string" && parsed.bundleIdentifier ? parsed.bundleIdentifier : void 0,
    teams,
    certificates,
    profiles
  };
}
async function discoverIosSigning(sdk, projectRoot) {
  let output = await sdkCommand(sdk, ["signing", "ios", "--json"], projectRoot, 3e4);
  return parseIosSigningCatalog(output);
}
function iosSigningArgs(settings = {}, options = {}) {
  let args = [], format = options.format ?? (options.forPackage ? settings.iosPackageFormat : void 0);
  if (options.forPackage && format && (args.push("--format", format), format === "simulator"))
    return args;
  let team = settings.iosTeam?.trim(), signIdentity = settings.iosSignIdentity?.trim(), provisioningProfile = settings.iosProvisioningProfile?.trim(), exportOptions = settings.iosExportOptions?.trim();
  return team && args.push("--team", team), provisioningProfile && (signIdentity && args.push("--sign-identity", signIdentity), args.push("--provisioning-profile", provisioningProfile)), options.forPackage && exportOptions && format !== "simulator" && format !== "xcarchive" && args.push("--export-options", exportOptions), args;
}
function formatIosSigningSummary(catalog) {
  let activeProfiles = catalog.profiles.filter((profile) => !profile.expired), matching = activeProfiles.filter((profile) => profile.matchesProject), teams = catalog.teams.map((team) => `${team.id}${team.name ? ` (${team.name})` : ""}`).join(", ") || "none", placeholderHint = isPlaceholderBundleId(catalog.bundleIdentifier) ? ` | Warning: ${catalog.bundleIdentifier} is usually taken on Apple Developer Portal (suggested: ${suggestUniqueBundleId(catalog.bundleIdentifier, catalog.teams[0]?.id)})` : "";
  return [
    catalog.bundleIdentifier ? `Bundle ID: ${catalog.bundleIdentifier}` : "",
    `Teams (${catalog.teams.length}): ${teams}`,
    `Certificates: ${catalog.certificates.length}`,
    `Profiles: ${activeProfiles.length} active${matching.length ? ` (${matching.length} matching project)` : ""}`
  ].filter(Boolean).join(" | ") + placeholderHint;
}
var bundleIdPattern = /^[A-Za-z][A-Za-z0-9-]*(?:\.[A-Za-z0-9-]+)+$/, genericUsernames = /* @__PURE__ */ new Set([
  "root",
  "admin",
  "administrator",
  "user",
  "runner",
  "runneradmin",
  "default",
  "mac",
  "macos",
  "apple"
]);
function isValidBundleId(value) {
  return bundleIdPattern.test(value.trim());
}
function isPlaceholderBundleId(value) {
  if (!value) return !1;
  let lower = value.trim().toLowerCase();
  return lower.startsWith("com.example.") || lower.startsWith("org.example.");
}
function suggestUniqueBundleId(currentBundleId, teamId, username) {
  let suffix = "myapp";
  if (currentBundleId?.trim()) {
    let trimmed = currentBundleId.trim(), dot = trimmed.lastIndexOf("."), tail = (dot >= 0 ? trimmed.slice(dot + 1) : trimmed).toLowerCase().replace(/[^a-z0-9-]/g, "");
    tail && /^[a-z]/.test(tail) && (suffix = tail);
  }
  let cleanUser = (username ?? (() => {
    try {
      return os.userInfo().username;
    } catch {
      return process.env.USER ?? "";
    }
  })()).toLowerCase().replace(/[^a-z0-9]/g, "");
  if (cleanUser && /^[a-z]/.test(cleanUser) && !genericUsernames.has(cleanUser))
    return `com.${cleanUser}.${suffix}`;
  let cleanTeam = (teamId ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return cleanTeam ? `com.dev${cleanTeam}.${suffix}` : `com.local.${suffix}`;
}
function isUsableSigningValue(value) {
  return !!(value && value.trim() && value.trim() !== "YOUR_TEAM_ID" && !value.trim().startsWith("$("));
}
function isXcconfigAssignment(rawLine, key) {
  let comment = rawLine.indexOf("//"), line = (comment >= 0 ? rawLine.slice(0, comment) : rawLine).trim();
  if (!line || line.startsWith("#")) return !1;
  let eq = line.indexOf("=");
  if (eq < 0) return !1;
  let lhsRaw = line.slice(0, eq).trim(), bracket = lhsRaw.indexOf("[");
  return (bracket >= 0 ? lhsRaw.slice(0, bracket) : lhsRaw).trim() === key;
}
async function readXcconfigValue(file, key) {
  let content = await fs2.readFile(file, "utf8").catch(() => {
  });
  if (content === void 0) return;
  let found;
  for (let rawLine of content.split(/\r?\n/)) {
    let comment = rawLine.indexOf("//"), line = (comment >= 0 ? rawLine.slice(0, comment) : rawLine).trim();
    if (!line || line.startsWith("#")) continue;
    let eq = line.indexOf("=");
    if (eq < 0) continue;
    let lhsRaw = line.slice(0, eq).trim(), bracket = lhsRaw.indexOf("[");
    if ((bracket >= 0 ? lhsRaw.slice(0, bracket) : lhsRaw).trim() !== key) continue;
    let rhs = line.slice(eq + 1).trim();
    rhs.length >= 2 && rhs.startsWith('"') && rhs.endsWith('"') && (rhs = rhs.slice(1, -1).trim()), found = rhs;
  }
  return found;
}
async function readLocalBundleId(appRoot) {
  let value = await readXcconfigValue(path3.join(appRoot, "platform", "ios", "Config", "Local.xcconfig"), "PRODUCT_BUNDLE_IDENTIFIER");
  return isUsableSigningValue(value) ? value.trim() : void 0;
}
async function readBaseBundleId(appRoot) {
  let value = await readXcconfigValue(path3.join(appRoot, "platform", "ios", "Config", "Base.xcconfig"), "PRODUCT_BUNDLE_IDENTIFIER");
  return isUsableSigningValue(value) ? value.trim() : void 0;
}
async function readEffectiveBundleId(appRoot) {
  return await readLocalBundleId(appRoot) ?? await readBaseBundleId(appRoot);
}
async function writeLocalBundleId(appRoot, bundleId) {
  let cleaned = bundleId.trim();
  if (cleaned && !isValidBundleId(cleaned))
    throw new Error("Bundle ID must be a reverse-domain identifier (for example com.yourname.myapp).");
  let file = path3.join(appRoot, "platform", "ios", "Config", "Local.xcconfig"), existing = await fs2.readFile(file, "utf8").catch(() => {
  }), lines = existing !== void 0 ? existing.split(/\r?\n/) : [];
  lines.length && lines[lines.length - 1] === "" && lines.pop();
  let replaced = !1, output = [];
  for (let line of lines)
    isXcconfigAssignment(line, "PRODUCT_BUNDLE_IDENTIFIER") ? cleaned && !replaced && (output.push(`PRODUCT_BUNDLE_IDENTIFIER = ${cleaned}`), replaced = !0) : output.push(line);
  return cleaned && !replaced && output.push(`PRODUCT_BUNDLE_IDENTIFIER = ${cleaned}`), output.every((line) => !line.trim()) ? (await fs2.rm(file, { force: !0 }), file) : (await fs2.mkdir(path3.dirname(file), { recursive: !0 }), await fs2.writeFile(file, output.join(`
`) + `
`, "utf8"), file);
}

// src/editor/tasks.ts
var fs4 = __toESM(require("node:fs/promises")), path5 = __toESM(require("node:path"));

// src/core/generated.ts
var import_node_crypto = require("node:crypto"), fs3 = __toESM(require("node:fs/promises")), path4 = __toESM(require("node:path"));
var generatedPattern = /[\\/]hcg[\\/][^\\/]+[\\/]([a-f0-9]{16})[\\/]([^\\/]+)$/i, sourceExtensionPattern = /\.(?:cc|cpp|cxx|mm|cppm)$/i;
function sourceKey(filePath) {
  return (0, import_node_crypto.createHash)("sha256").update(filePath.replaceAll("\\", "/")).digest("hex").slice(0, 16) + "/" + path4.basename(filePath);
}
async function walkSourceFiles(root, ignoreGenerated) {
  let files = [], queue = [root];
  for (; queue.length; ) {
    let dir = queue.shift(), entries = await fs3.readdir(dir, { withFileTypes: !0 }).catch(() => []);
    for (let entry of entries) {
      let fullPath = path4.join(dir, entry.name);
      entry.isDirectory() ? (!ignoreGenerated || !isIgnoredDirectoryName(entry.name)) && queue.push(fullPath) : entry.isFile() && sourceExtensionPattern.test(entry.name) && files.push(fullPath);
    }
  }
  return files;
}
var SourceFiles = class {
  constructor(root) {
    this.root = root;
  }
  candidates;
  async scan() {
    let result = /* @__PURE__ */ new Map(), files = await walkSourceFiles(this.root, !0), realRoot = await fs3.realpath(this.root).catch(() => this.root);
    for (let file of files) {
      result.set(sourceKey(file), file);
      let canonical = path4.join(realRoot, path4.relative(this.root, file));
      result.set(sourceKey(canonical), file);
    }
    return result;
  }
  async original(filePath) {
    let match = generatedPattern.exec(filePath);
    if (match)
      return this.candidates ??= this.scan(), (await this.candidates).get(`${match[1]}/${match[2]}`);
  }
  async debuggerMappings(buildDir) {
    let hcgDir = path4.join(buildDir, "hcg"), files = await walkSourceFiles(hcgDir, !1), result = {};
    for (let file of files) {
      let source = await this.original(file);
      if (!source) continue;
      let [generatedText, sourceText] = await Promise.all([
        fs3.readFile(file, "utf8").catch(() => {
        }),
        fs3.readFile(source, "utf8").catch(() => {
        })
      ]);
      generatedText && generatedText === sourceText && (result[file] = source);
    }
    return result;
  }
};

// src/editor/tasks.ts
var targetLabels = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
  android: "Android",
  ios: "iOS",
  web: "Web"
}, debugTargetLabels = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
  android: "Android",
  ios: "iOS Simulator"
};
function buildZedTasks(project, sdk, settings) {
  let cwd = project.preview ?? project.root, relCwd = path5.relative(project.workspaceRoot, cwd).split(path5.sep).join("/"), zedCwd = relCwd ? `$ZED_WORKTREE_ROOT/${relCwd}` : "$ZED_WORKTREE_ROOT", cli = sdk?.cli ?? "huxerui", env = sdk ? { HUXERUI_HOME: sdk.root } : void 0, sdkArgs = project.buildSystem === "cmake" && sdk ? ["--sdk", sdk.root] : [], projectLabel = path5.basename(project.root), tasks = [];
  if (project.buildSystem === "mcpp" && !project.platforms.length)
    return tasks.push(
      {
        label: `HuxerUI (${projectLabel}): Build (mcpp)`,
        command: "mcpp",
        args: ["build"],
        cwd: zedCwd,
        env,
        use_new_terminal: !1
      },
      {
        label: `HuxerUI (${projectLabel}): Run (mcpp)`,
        command: "mcpp",
        args: ["run"],
        cwd: zedCwd,
        env,
        use_new_terminal: !1
      }
    ), tasks;
  let buildable = project.platforms.filter(canBuild), orderedTargets = hostTarget && buildable.includes(hostTarget) ? [hostTarget, ...buildable.filter((t) => t !== hostTarget)] : buildable, extraBuildSystem = project.buildSystem === "mcpp" ? ["--build-system", "mcpp"] : [];
  for (let target of orderedTargets) {
    let label = targetLabels[target], iosSign = target === "ios" ? iosSigningArgs(settings, { forPackage: !1 }) : [];
    if (tasks.push(
      {
        label: `HuxerUI (${projectLabel}): Build ${label} (Debug)`,
        command: cli,
        args: ["build", target, "--config", "debug", ...extraBuildSystem, ...sdkArgs, ...iosSign],
        cwd: zedCwd,
        env,
        use_new_terminal: !1
      },
      {
        label: `HuxerUI (${projectLabel}): Run ${label} (Debug)`,
        command: cli,
        args: ["run", target, "--config", "debug", ...extraBuildSystem, ...sdkArgs, ...iosSign],
        cwd: zedCwd,
        env,
        use_new_terminal: !1
      },
      {
        label: `HuxerUI (${projectLabel}): Run ${label} with Watch`,
        command: cli,
        args: ["run", target, "--config", "debug", "--watch", ...extraBuildSystem, ...sdkArgs, ...iosSign],
        cwd: zedCwd,
        env,
        use_new_terminal: !0,
        allow_concurrent_runs: !1
      }
    ), target === "ios") {
      let configuredFormat = settings?.iosPackageFormat, deviceFormat = configuredFormat && configuredFormat !== "simulator" ? configuredFormat : "development", iosPackageSign = iosSigningArgs(settings, { forPackage: !0, format: deviceFormat }), packageLabel = deviceFormat === "xcarchive" ? `HuxerUI (${projectLabel}): Package iOS (xcarchive)` : `HuxerUI (${projectLabel}): Package iOS (${deviceFormat} IPA)`;
      tasks.push(
        {
          label: packageLabel,
          command: cli,
          args: ["package", "ios", "--config", "release", ...extraBuildSystem, ...sdkArgs, ...iosPackageSign],
          cwd: zedCwd,
          env,
          use_new_terminal: !1
        },
        {
          label: `HuxerUI (${projectLabel}): Package iOS (Simulator)`,
          command: cli,
          args: ["package", "ios", "--config", "release", ...extraBuildSystem, ...sdkArgs, "--format", "simulator"],
          cwd: zedCwd,
          env,
          use_new_terminal: !1
        },
        {
          label: `HuxerUI (${projectLabel}): Inspect iOS Signing`,
          command: cli,
          args: ["signing", "ios"],
          cwd: zedCwd,
          env,
          use_new_terminal: !1
        },
        {
          label: `HuxerUI (${projectLabel}): Open iOS in Xcode`,
          command: cli,
          args: ["open", "ios", ...extraBuildSystem, ...sdkArgs, ...iosSign],
          cwd: zedCwd,
          env,
          use_new_terminal: !1
        }
      );
    } else
      tasks.push({
        label: `HuxerUI (${projectLabel}): Package ${label} (Release)`,
        command: cli,
        args: ["package", target, "--config", "release", ...extraBuildSystem, ...sdkArgs],
        cwd: zedCwd,
        env,
        use_new_terminal: !1
      });
    tasks.push({
      label: `HuxerUI (${projectLabel}): Diagnose ${label}`,
      command: cli,
      args: ["doctor", target, ...sdkArgs],
      cwd: zedCwd,
      env,
      use_new_terminal: !1
    });
  }
  return tasks;
}
function buildZedDebugScenarios(project, sdk) {
  let relProject = path5.relative(project.workspaceRoot, project.root).split(path5.sep).join("/"), projectLabel = path5.basename(project.root), targets2 = debugTargets(project);
  return (hostTarget && targets2.includes(hostTarget) ? [hostTarget, ...targets2.filter((t) => t !== hostTarget)] : targets2).map((target) => ({
    label: `HuxerUI (${projectLabel}): Debug ${debugTargetLabels[target]}`,
    adapter: "huxerui",
    request: "launch",
    target,
    ...relProject ? { project: relProject } : {},
    ...sdk ? { sdk: sdk.root } : {}
  }));
}
function isStaleIosPackageTask(label, projectLabels) {
  if (!label) return !1;
  for (let name of projectLabels) {
    let prefix = `HuxerUI (${name}): Package iOS (`;
    if (label.startsWith(prefix) && label.endsWith(")") && label !== `${prefix}Simulator)`)
      return !0;
  }
  return !1;
}
function mergeByLabel(existing, incoming, dropStale) {
  let incomingLabels = new Set(incoming.map((item) => item.label).filter(Boolean));
  return [...existing.filter(
    (item) => (!item.label || !incomingLabels.has(item.label)) && !(dropStale && dropStale(item))
  ), ...incoming];
}
async function writeZedWorkspaceConfigs(workspaceRoot, projects, sdk, settings) {
  let zedDir = path5.join(workspaceRoot, ".zed");
  await fs4.mkdir(zedDir, { recursive: !0 });
  let tasksPath = path5.join(zedDir, "tasks.json"), debugPath = path5.join(zedDir, "debug.json"), newTasks = projects.flatMap((project) => buildZedTasks(project, sdk, settings)), newDebug = projects.flatMap((project) => buildZedDebugScenarios(project, sdk)), existingTasks = await fs4.readFile(tasksPath, "utf8").then((text) => JSON.parse(text)).catch(() => []), existingDebug = await fs4.readFile(debugPath, "utf8").then((text) => JSON.parse(text)).catch(() => []), iosProjectLabels = new Set(
    projects.filter((p) => p.platforms.includes("ios")).map((p) => path5.basename(p.root))
  ), mergedTasks = mergeByLabel(
    Array.isArray(existingTasks) ? existingTasks : [],
    newTasks,
    (item) => isStaleIosPackageTask(item.label, iosProjectLabels)
  ), mergedDebug = mergeByLabel(Array.isArray(existingDebug) ? existingDebug : [], newDebug);
  return await fs4.writeFile(tasksPath, JSON.stringify(mergedTasks, null, 2) + `
`, "utf8"), await fs4.writeFile(debugPath, JSON.stringify(mergedDebug, null, 2) + `
`, "utf8"), {
    tasksPath,
    debugPath,
    taskCount: newTasks.length,
    debugCount: newDebug.length
  };
}
async function findCompileCommandsFiles(buildRoot) {
  let found = [], queue = [buildRoot];
  for (; queue.length; ) {
    let dir = queue.shift(), entries = await fs4.readdir(dir, { withFileTypes: !0 }).catch(() => []);
    for (let entry of entries) {
      let fullPath = path5.join(dir, entry.name);
      if (entry.isDirectory())
        queue.push(fullPath);
      else if (entry.isFile() && entry.name === "compile_commands.json") {
        let stat7 = await fs4.stat(fullPath).catch(() => {
        });
        stat7 && found.push({ file: fullPath, mtimeMs: stat7.mtimeMs });
      }
    }
  }
  return found.sort((a, b) => b.mtimeMs - a.mtimeMs), found;
}
async function exportCompileCommands(project) {
  let baseRoot = project.preview ?? project.root, searchDirs = [
    path5.join(baseRoot, ".huxerui", "build"),
    path5.join(project.root, "build", "zed-live-preview"),
    path5.join(baseRoot, "build")
  ], candidates = (await Promise.all(searchDirs.map(findCompileCommandsFiles))).flat();
  if (candidates.sort((a, b) => b.mtimeMs - a.mtimeMs), !candidates.length)
    throw new Error("No compile_commands.json found in build output. Run a HuxerUI CMake build first.");
  let raw = JSON.parse(await fs4.readFile(candidates[0].file, "utf8")), sources = new SourceFiles(project.root), remapped = [];
  for (let entry of raw) {
    let absoluteFile = path5.isAbsolute(entry.file) ? entry.file : path5.resolve(entry.directory, entry.file), original = await sources.original(absoluteFile);
    if (!original) {
      remapped.push(entry);
      continue;
    }
    let updated = { ...entry, file: original };
    Array.isArray(entry.arguments) && (updated.arguments = entry.arguments.map((arg) => arg === entry.file || arg === absoluteFile ? original : arg)), typeof entry.command == "string" && (updated.command = entry.command.replaceAll(entry.file, original)), remapped.push(updated);
  }
  let outputPath = path5.join(project.root, "compile_commands.json");
  return await fs4.writeFile(outputPath, JSON.stringify(remapped, null, 2) + `
`, "utf8"), { outputPath, count: remapped.length };
}

// src/create/create.ts
var execFileAsync2 = (0, import_node_util2.promisify)(import_node_child_process3.execFile), defaultAppPlatforms = targets.filter((target) => target !== "web");
function isProjectName(name) {
  return /^[A-Za-z][A-Za-z0-9_-]*$/.test(name);
}
function defaultProjectId(name) {
  let cleaned = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  return `com.example.${cleaned && /^[a-z]/.test(cleaned) ? cleaned : "app" + cleaned}`;
}
function projectIdError(id) {
  if (!id) return "Enter a project ID.";
  if (!/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/.test(id))
    return "Use a lowercase reverse-domain project ID such as com.example.myapp. Start each segment with a letter.";
}
function createArguments(input, help) {
  let flag = help.includes("--build-system") ? "--build-system" : "--build", args = ["create", input.kind, input.name, flag, input.buildSystem];
  if (input.includeAgentSkills === !1 && args.push("--agent", "none"), help.includes("--yes") && args.push("--yes"), input.buildSystem === "cmake") {
    if (args.push("--id", input.projectId), input.kind === "app" && !input.platforms.length)
      throw new Error("Select at least one application platform.");
    input.platforms.length && args.push("--platform", input.platforms.join(","));
  }
  return input.kind === "app" && input.buildSystem === "mcpp" && input.template && args.push("--template", input.template), args;
}
async function validateProjectInput(input) {
  if (!isProjectName(input.name))
    throw new Error("Start the project name with a letter and use only letters, digits, underscores, or hyphens.");
  if (input.kind === "library" && /[-_](?:[-_]|$)/.test(input.name))
    throw new Error("Use single separators between words in a library name.");
  if (input.buildSystem === "cmake") {
    let idErr = projectIdError(input.projectId);
    if (idErr) throw new Error(idErr);
  }
  let parent = path6.resolve(input.parent);
  if (!(await fs5.stat(parent).catch(() => {
  }))?.isDirectory())
    throw new Error(`Parent directory does not exist: ${parent}`);
  let destination = path6.join(parent, input.name);
  if (await fs5.stat(destination).catch(() => {
  }))
    throw new Error(`Target path already exists: ${destination}`);
  return destination;
}
async function createProject(partial, sdkSettings = {}) {
  let kind = partial.kind ?? "app", buildSystem = partial.buildSystem ?? "cmake", platforms = partial.platforms ? partial.platforms.filter(isTarget) : kind === "app" && buildSystem === "cmake" ? [...defaultAppPlatforms] : [], projectId = (partial.projectId?.trim() || defaultProjectId(partial.name)).toLowerCase(), input = {
    kind,
    name: partial.name.trim(),
    projectId,
    parent: path6.resolve(partial.parent),
    buildSystem,
    platforms,
    template: partial.template,
    includeAgentSkills: partial.includeAgentSkills ?? !0
  }, destination = await validateProjectInput(input), sdk = partial.sdk ?? await resolveSdk(input.parent, sdkSettings);
  if (!sdk)
    throw new Error(
      "Could not find a HuxerUI SDK (0.5.0+). Install the HuxerUI SDK or set HUXERUI_HOME / lsp.huxerui.settings.sdk."
    );
  let help = await sdkCommand(sdk, ["--help"], sdk.root), args = createArguments(input, help), { stdout, stderr } = await execFileAsync2(sdk.cli, args, {
    cwd: input.parent,
    env: sdkEnvironment(sdk),
    timeout: 12e4,
    windowsHide: !0
  }).catch((error) => {
    let failure = error;
    throw new Error(
      `HuxerUI project creation failed: ${failure.stderr?.trim() || failure.stdout?.trim() || failure.message || String(error)}`
    );
  });
  if (input.kind === "library" && input.buildSystem === "cmake" && input.platforms.includes("web")) {
    let webSources = path6.join(destination, "platform", "web", "src");
    await fs5.stat(webSources).then((stat7) => stat7.isDirectory(), () => !1) || (await fs5.mkdir(webSources, { recursive: !0 }), await fs5.writeFile(path6.join(webSources, ".gitkeep"), "", "utf8"));
  }
  let tasksPath, debugPath, discovered = await discoverProjects([destination]);
  if (discovered.length) {
    let configs = await writeZedWorkspaceConfigs(destination, discovered, sdk, sdkSettings);
    tasksPath = configs.tasksPath, debugPath = configs.debugPath;
  }
  return {
    root: destination,
    kind,
    buildSystem,
    platforms,
    projectId,
    sdk: `${sdk.version} (${sdk.root})`,
    tasksPath,
    debugPath,
    output: [stdout.trim(), stderr.trim()].filter(Boolean).join(`
`)
  };
}
function parseCreateCliArgs(args, defaultParent) {
  let parent = defaultParent, sdk, buildSystem = "cmake", platforms, projectId, template, includeAgentSkills = !0, positional = [];
  for (let i = 0; i < args.length; i++) {
    let token = args[i];
    if (token === "--parent" && i + 1 < args.length)
      parent = args[++i];
    else if (token === "--sdk" && i + 1 < args.length)
      sdk = args[++i];
    else if ((token === "--build-system" || token === "--build") && i + 1 < args.length) {
      let value = args[++i].toLowerCase();
      if (value !== "cmake" && value !== "mcpp")
        throw new Error(`Invalid build system "${value}": expected cmake or mcpp.`);
      buildSystem = value;
    } else if ((token === "--platform" || token === "--platforms") && i + 1 < args.length) {
      let list = args[++i].split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
      for (let item of list)
        if (!isTarget(item)) throw new Error(`Unknown platform "${item}". Valid: ${targets.join(", ")}`);
      platforms = list;
    } else if (token === "--id" && i + 1 < args.length)
      projectId = args[++i];
    else if (token === "--template" && i + 1 < args.length) {
      let value = args[++i].toLowerCase();
      if (value !== "app" && value !== "navigation")
        throw new Error(`Invalid mcpp template "${value}": expected app or navigation.`);
      template = value;
    } else token === "--no-agent" || token === "--no-skills" ? includeAgentSkills = !1 : token === "--agent" && i + 1 < args.length ? includeAgentSkills = args[++i].toLowerCase() !== "none" : token.startsWith("-") || positional.push(token);
  }
  if (!positional.length || positional[0] === "wizard" || positional[0] === "ui")
    return { mode: "wizard", parent, sdk };
  let kind = "app", name;
  if (positional[0] === "app" || positional[0] === "library" ? (kind = positional[0], name = positional[1]) : name = positional[0], !name)
    throw new Error("Specify a project name, e.g. `/huxerui-create app MyApp` or `/huxerui-create` to open the wizard.");
  return { mode: "create", kind, name, parent, buildSystem, platforms, projectId, template, includeAgentSkills, sdk };
}
function escapeHtml(text) {
  return text.replace(/[<>&"]/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[ch]);
}
function renderCreateWizardHtml(token, defaultParent, detectedSdk) {
  let defaultChecked = new Set(defaultAppPlatforms), platformCheckboxes = targets.map((t) => {
    let checked = defaultChecked.has(t) ? " checked" : "";
    return `<label class="chip"><input type="checkbox" name="platforms" value="${t}"${checked} /> ${t}</label>`;
  }).join(`
          `), sdkHint = detectedSdk ? `Detected SDK ${escapeHtml(detectedSdk.version)} (${escapeHtml(detectedSdk.root)})` : "No SDK auto-detected; enter an SDK path below or install the HuxerUI SDK first.", sdkPlaceholder = detectedSdk ? escapeHtml(detectedSdk.root) : "/path/to/HuxerUI";
  return wizard_default.replaceAll("__SDK_HINT__", sdkHint).replaceAll("__DEFAULT_PARENT__", escapeHtml(defaultParent)).replaceAll("__PLATFORM_CHECKBOXES__", platformCheckboxes).replaceAll("__SDK_PLACEHOLDER__", sdkPlaceholder).replaceAll("__TOKEN_JSON__", JSON.stringify(token));
}
async function runCreateWizardServer(defaultParent, sdkSettings = {}) {
  let token = (0, import_node_crypto2.randomBytes)(16).toString("hex"), detectedSdk = await resolveSdk(defaultParent, sdkSettings).catch(() => {
  }), server = http.createServer(async (req, res) => {
    let reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    if (reqUrl.searchParams.get("token") !== token) {
      res.writeHead(403, { "Content-Type": "text/plain" }), res.end("Forbidden");
      return;
    }
    if (req.method === "GET" && reqUrl.pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }), res.end(renderCreateWizardHtml(token, defaultParent, detectedSdk));
      return;
    }
    if (req.method === "POST" && reqUrl.pathname === "/api/close") {
      res.writeHead(200, { "Content-Type": "application/json" }), res.end('{"closed":true}'), setTimeout(() => {
        server.close(), process.exit(0);
      }, 50);
      return;
    }
    if (req.method === "POST" && reqUrl.pathname === "/api/create") {
      let chunks = [];
      for await (let chunk of req) chunks.push(chunk);
      try {
        let body = JSON.parse(Buffer.concat(chunks).toString("utf8")), { sdk: sdkPath, ...projectFields } = body, created = await createProject(projectFields, { ...sdkSettings, ...sdkPath ? { sdk: sdkPath } : {} });
        res.writeHead(200, { "Content-Type": "application/json" }), res.end(JSON.stringify(created));
      } catch (error) {
        res.writeHead(400, { "Content-Type": "application/json" }), res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
      }
      return;
    }
    res.writeHead(404, { "Content-Type": "text/plain" }), res.end("Not found");
  });
  await new Promise((resolve10, reject) => {
    server.once("error", reject), server.listen(0, "127.0.0.1", resolve10);
  });
  let addr = server.address();
  if (!addr || typeof addr == "string")
    throw new Error("Could not bind HuxerUI project wizard port.");
  let url = `http://127.0.0.1:${addr.port}/?token=${token}`;
  process.stdout.write(`READY ${url}
`), openUrlInBrowser(url), setTimeout(() => {
    server.close(), process.exit(0);
  }, 15 * 6e4).unref();
}
async function spawnCreateWizard(scriptPath, defaultParent, sdk) {
  let args = [scriptPath, "create-wizard-daemon", "--parent", defaultParent];
  return sdk && args.push("--sdk", sdk), new Promise((resolve10, reject) => {
    let child = (0, import_node_child_process3.spawn)(process.execPath, args, {
      detached: !0,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: !0
    }), stderr = "", timer = setTimeout(() => {
      child.kill(), reject(new Error(`Timed out starting HuxerUI project creation wizard. ${stderr}`.trim()));
    }, 1e4);
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
      stderr += chunk;
    }), child.stdout.setEncoding("utf8").on("data", (chunk) => {
      let match = /READY (http:\/\/127\.0\.0\.1:\d+\/\?token=[a-f0-9]+)/.exec(chunk);
      match && (clearTimeout(timer), child.stdout.destroy(), child.stderr.destroy(), child.unref(), resolve10(match[1]));
    }), child.once("error", (err) => {
      clearTimeout(timer), reject(err);
    }), child.once("exit", (code) => {
      clearTimeout(timer), reject(new Error(`Project creation wizard exited early (${code}): ${stderr.trim()}`));
    });
  });
}

// src/debug/dap.ts
var import_node_child_process4 = require("node:child_process"), import_node_crypto3 = require("node:crypto"), import_node_fs3 = require("node:fs"), fs6 = __toESM(require("node:fs/promises")), import_node_net = require("node:net"), os2 = __toESM(require("node:os")), path7 = __toESM(require("node:path")), import_promises = require("node:stream/promises"), import_promises2 = require("node:timers/promises"), import_node_util3 = require("node:util");
var execFileAsync3 = (0, import_node_util3.promisify)(import_node_child_process4.execFile);
function makeTool(executable, cwd, env, signal, prefix = []) {
  return async (args, { timeout = 15e3, finishOnCancel, input } = {}) => {
    let result = execFileAsync3(executable, [...prefix, ...args], {
      cwd,
      env,
      timeout,
      signal: finishOnCancel ? void 0 : signal,
      windowsHide: !0
    });
    try {
      if (input) {
        let upload = (0, import_promises.pipeline)((0, import_node_fs3.createReadStream)(input), result.child.stdin, { signal });
        await Promise.all([upload, result]);
      }
      return (await result).stdout.trim();
    } catch (error) {
      input && result.child.kill();
      let failure = error;
      throw new Error(
        `${[path7.basename(executable), ...args].join(" ")}: ` + (failure.stderr?.trim() || failure.stdout?.trim() || failure.message || String(error))
      );
    }
  };
}
function cacheValue(cache, key) {
  return new RegExp("^" + key + ":[^=]+=(.*)$", "m").exec(cache)?.[1];
}
function quoteLldb(value) {
  return '"' + value.replaceAll("\\", "\\\\").replaceAll('"', '\\"') + '"';
}
function fnv1a64Hex(input) {
  let hash = 0xcbf29ce484222325n;
  for (let byte of Buffer.from(input, "utf8"))
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  return hash.toString(16).padStart(16, "0");
}
async function isExecutable(filePath) {
  try {
    return (await fs6.stat(filePath)).isFile() ? (await fs6.access(filePath, import_node_fs3.constants.X_OK), !0) : !1;
  } catch {
    return !1;
  }
}
async function findInPath(names, env) {
  let pathKey2 = Object.keys(env).find((key) => key.toUpperCase() === "PATH") ?? "PATH", dirs = (env[pathKey2] ?? "").split(path7.delimiter).filter(path7.isAbsolute), exts = process.platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""];
  for (let name of names)
    for (let dir of dirs)
      for (let ext of exts) {
        let candidate = path7.join(dir, name.endsWith(ext) ? name : name + ext);
        if (await isExecutable(candidate)) return candidate;
      }
}
async function findNativeDebugAdapter(explicit, target, env) {
  if (explicit) {
    let base = path7.basename(explicit).toLowerCase();
    return base.includes("gdb") ? { kind: "gdb", command: explicit, args: ["--interpreter=dap"] } : base.includes("codelldb") ? { kind: "codelldb", command: explicit, args: [] } : { kind: "lldb-dap", command: explicit, args: [] };
  }
  let lldbDap = await findInPath(["lldb-dap", "lldb-vscode"], env);
  if (lldbDap)
    return { kind: "lldb-dap", command: lldbDap, args: [] };
  if (process.platform === "darwin") {
    let xcrunLldbDap = await execFileAsync3("xcrun", ["--find", "lldb-dap"], { timeout: 5e3 }).then((result) => result.stdout.trim()).catch(() => "");
    if (xcrunLldbDap && await isExecutable(xcrunLldbDap))
      return { kind: "lldb-dap", command: xcrunLldbDap, args: [] };
  }
  let codelldb = await findInPath(["codelldb"], env);
  if (codelldb)
    return { kind: "codelldb", command: codelldb, args: [] };
  if (target === "linux" || target === "windows") {
    let gdb = await findInPath(["gdb"], env);
    if (gdb)
      return { kind: "gdb", command: gdb, args: ["--interpreter=dap"] };
  }
  throw new Error(
    `No native DAP debugger found for ${target}. Install lldb-dap (Xcode / LLVM), codelldb, or gdb, or set "adapter" in debug.json.`
  );
}
async function findDesktopDebugApp(projectRoot, sdkRoot, target) {
  let [realProjectRoot, realSdkRoot] = await Promise.all([fs6.realpath(projectRoot), fs6.realpath(sdkRoot)]), buildRoot = path7.join(projectRoot, ".huxerui", "build"), builds = await fs6.readdir(buildRoot, { withFileTypes: !0 }).catch(() => []), matching = [];
  for (let entry of builds.filter((item) => item.isDirectory() && item.name.startsWith("home-"))) {
    let directory2 = path7.join(buildRoot, entry.name, target, "debug"), cache = await fs6.readFile(path7.join(directory2, "CMakeCache.txt"), "utf8").catch(() => ""), sourceDirectory2 = cacheValue(cache, "CMAKE_HOME_DIRECTORY"), sdkDirectory = cacheValue(cache, "HUXERUI_HOME");
    if (sourceDirectory2 && sdkDirectory && cacheValue(cache, "CMAKE_BUILD_TYPE") === "Debug") {
      let [source, sdk] = await Promise.all([
        fs6.realpath(sourceDirectory2).catch(() => {
        }),
        fs6.realpath(sdkDirectory).catch(() => {
        })
      ]);
      source === realProjectRoot && sdk === realSdkRoot && matching.push({ directory: directory2, sourceDirectory: sourceDirectory2 });
    }
  }
  if (matching.length !== 1)
    throw new Error(
      matching.length ? "Multiple Debug build directories match this project and SDK. Keep one matching build directory." : "Could not find a Debug build directory for the selected project and SDK."
    );
  let { directory, sourceDirectory } = matching[0], integration = path7.join(directory, "huxerui-integration"), entries = await fs6.readdir(integration, { withFileTypes: !0 }).catch(() => []), available = (await Promise.all(
    entries.filter((item) => item.isDirectory()).map(async (item) => fs6.readFile(path7.join(integration, item.name, "Debug", "app.json"), "utf8").catch(() => {
    }))
  )).filter((raw) => {
    if (!raw) return !1;
    let { target: planTarget, artifact } = JSON.parse(raw);
    return !(typeof planTarget == "string" && planTarget.endsWith("_installer") && /-Installer\.exe$/i.test(artifact) && entries.some((item) => item.name === planTarget.slice(0, -10)));
  });
  if (available.length !== 1)
    throw new Error(
      available.length ? "The Debug build produced more than one HuxerUI application plan." : "The Debug build did not produce a HuxerUI application plan."
    );
  let plan = JSON.parse(available[0]);
  if (plan?.schema !== 1 || typeof plan.artifact != "string" || !path7.isAbsolute(plan.artifact))
    throw new Error("The HuxerUI application plan does not identify a Debug executable.");
  let program = plan.artifact;
  if (!await isExecutable(program))
    throw new Error(`The HuxerUI Debug executable is missing or not executable: ${program}`);
  let name = typeof plan.name == "string" && plan.name ? plan.name : path7.basename(program);
  return { program, name, sourceDirectory, realProjectRoot, directory };
}
async function readMobilePlan(file) {
  let plan = JSON.parse(await fs6.readFile(file, "utf8").catch(() => "null"));
  if (plan?.schema !== 1 || typeof plan.artifact != "string" || !path7.isAbsolute(plan.artifact) || !await fs6.stat(plan.artifact).then((stat7) => stat7.isFile(), () => !1))
    throw new Error(`The mobile Debug build did not produce a valid application plan at ${file}.`);
  return plan;
}
function mobileSourceMap(source, canonical, artifact) {
  let from = [canonical];
  for (let dir = path7.dirname(artifact); dir !== path7.dirname(dir); dir = path7.dirname(dir))
    if (path7.basename(dir) === ".huxerui" || path7.relative(dir, artifact).startsWith(path7.join("platform", "android") + path7.sep)) {
      from.push(path7.basename(dir) === ".huxerui" ? path7.dirname(dir) : dir);
      break;
    }
  return Object.fromEntries(from.filter((root) => root !== source).map((root) => [root, source]));
}
async function findNdkLldbServer(ndkRoot, abi) {
  let prebuilt = path7.join(path7.resolve(ndkRoot, "../../.."), "toolchains", "llvm", "prebuilt"), arch = abi === "arm64-v8a" ? "aarch64" : "x86_64";
  for (let host of await fs6.readdir(prebuilt).catch(() => [])) {
    let clang = path7.join(prebuilt, host, "lib", "clang");
    for (let version of await fs6.readdir(clang).catch(() => [])) {
      let file = path7.join(clang, version, "lib", "linux", arch, "lldb-server");
      if (await fs6.stat(file).then((stat7) => stat7.isFile(), () => !1))
        return file;
    }
  }
  throw new Error(`The Android NDK has no lldb-server for ${abi}.`);
}
async function waitForAndroidPid(adb, packageId, signal) {
  for (let attempt = 0; attempt < 30; attempt++) {
    signal.throwIfAborted();
    let pid = await adb(["shell", "pidof", packageId], { timeout: 3e3 }).catch(() => "");
    if (/^[1-9]\d*$/.test(pid)) return pid;
    await (0, import_promises2.setTimeout)(200, void 0, { signal });
  }
  throw new Error(`The Android application process did not start: ${packageId}.`);
}
function formatSourceMapEntries(sourceMap, kind) {
  let entries = Object.entries(sourceMap);
  return entries.length ? kind === "lldb-dap" ? { sourceMap: entries } : { sourceMap } : {};
}
var HuxerDapProxy = class {
  constructor(worktreeRoot, cliAdapterOverride) {
    this.worktreeRoot = worktreeRoot;
    this.cliAdapterOverride = cliAdapterOverride;
  }
  seq = 1;
  initRequest;
  backend;
  backendKind;
  backendInitialized = !1;
  pendingBackendRequests = /* @__PURE__ */ new Map();
  queuedClientMessages = [];
  cleanups = [];
  controller = new AbortController();
  target;
  isAndroid = !1;
  restartAndroid = !1;
  androidStopRevision = 0;
  closing = !1;
  start() {
    let reader = new ContentLengthReader((msg) => {
      this.onClientMessage(msg).catch((err) => this.logOutput(`HuxerUI DAP error: ${err}
`, "stderr"));
    });
    process.stdin.on("data", (chunk) => reader.feed(chunk)), process.stdin.on("end", () => void this.cleanup());
  }
  sendToClient(message) {
    let full = { seq: this.seq++, ...message };
    process.stdout.write(encodeContentLengthMessage(full));
  }
  logOutput(output, category = "console") {
    this.sendToClient({
      type: "event",
      event: "output",
      body: { category, output }
    });
  }
  sendToBackend(message) {
    !this.backend || this.backend.stdin.destroyed || this.backend.stdin.write(encodeContentLengthMessage(message));
  }
  sendBackendRequest(command, args) {
    return new Promise((resolve10, reject) => {
      if (!this.backend || this.backend.stdin.destroyed) {
        reject(new Error("Native debug adapter is not running."));
        return;
      }
      let reqSeq = 1e6 + this.seq++;
      this.pendingBackendRequests.set(reqSeq, resolve10), this.sendToBackend({ seq: reqSeq, type: "request", command, arguments: args });
    });
  }
  async runCliBuild(sdk, cwd, args) {
    this.logOutput(`$ ${sdk.cli} ${args.join(" ")}
`), await new Promise((resolve10, reject) => {
      let child = (0, import_node_child_process4.spawn)(sdk.cli, args, {
        cwd,
        env: sdkEnvironment(sdk),
        windowsHide: !0
      }), onAbort = () => child.kill();
      this.controller.signal.addEventListener("abort", onAbort, { once: !0 }), child.stdout.setEncoding("utf8").on("data", (chunk) => this.logOutput(chunk, "stdout")), child.stderr.setEncoding("utf8").on("data", (chunk) => this.logOutput(chunk, "stderr")), child.on("error", (err) => {
        this.controller.signal.removeEventListener("abort", onAbort), reject(err);
      }), child.on("close", (code) => {
        this.controller.signal.removeEventListener("abort", onAbort), code === 0 ? resolve10() : reject(new Error(`HuxerUI CLI exited with code ${code}.`));
      });
    });
  }
  async resolveProject(args) {
    if (args.project) {
      let candidate = path7.isAbsolute(args.project) ? args.project : path7.resolve(this.worktreeRoot, args.project), found = (await inspectProjects(this.worktreeRoot, candidate)).find((p) => p.buildSystem === "cmake");
      if (found) return found;
      throw new Error(`No HuxerUI CMake project found at ${candidate}.`);
    }
    let all = (await discoverProjects([this.worktreeRoot])).filter((p) => p.buildSystem === "cmake");
    if (!all.length)
      throw new Error(`No HuxerUI CMake project found under ${this.worktreeRoot}.`);
    return all[0];
  }
  async prepareDesktop(project, sdk, target, adapter, args) {
    let projectDir = project.preview ?? project.root;
    await this.runCliBuild(sdk, projectDir, ["build", target, "--config", "debug", "--sdk", sdk.root]);
    let app = await findDesktopDebugApp(projectDir, sdk.root, target), sourceMap = {};
    for (let dir of [app.sourceDirectory, app.realProjectRoot])
      dir !== projectDir && (sourceMap[dir] = projectDir);
    Object.assign(sourceMap, await new SourceFiles(project.root).debuggerMappings(app.directory));
    let envEntries = {};
    for (let [key, value] of Object.entries(sdkEnvironment(sdk)))
      value !== void 0 && (key === "HUXERUI_HOME" || key.toUpperCase() === "PATH") && (envEntries[key] = value);
    let launchArgs = {
      name: `HuxerUI: ${app.name}`,
      program: app.program,
      cwd: target === "macos" ? projectDir : path7.dirname(app.program),
      args: args.args ?? [],
      stopOnEntry: !!args.stopOnEntry,
      ...formatSourceMapEntries(sourceMap, adapter.kind)
    };
    return adapter.kind === "lldb-dap" ? launchArgs.env = Object.entries(envEntries).map(([k, v]) => `${k}=${v}`) : launchArgs.env = envEntries, { request: "launch", launchArgs };
  }
  async prepareIos(project, sdk, adapter, args) {
    let projectDir = project.preview ?? project.root, devices = (await readyDevices(sdk, projectDir, "ios")).filter((device2) => device2.kind === "simulator");
    if (!devices.length)
      throw new Error("Boot an iOS simulator before starting iOS debugging.");
    let device = args.device ? devices.find((item) => item.id === args.device) : devices[0];
    if (!device)
      throw new Error(`Booted iOS simulator ${args.device} was not found.`);
    let cliArgs = ["build", "ios", "--config", "debug", "--lto", "off", "--sdk", sdk.root, "--device", device.id];
    args.abis?.length && cliArgs.push("--abi", args.abis.join(",")), await this.runCliBuild(sdk, projectDir, cliArgs);
    let [canonical, home] = await Promise.all([fs6.realpath(projectDir), fs6.realpath(sdk.root)]), variant = "ios-simulator" + (args.abis?.length ? "-" + args.abis.join("+") : ""), plan = await readMobilePlan(path7.join(
      projectDir,
      ".huxerui",
      "build",
      "home-" + fnv1a64Hex(home),
      variant,
      "debug-no-lto",
      "huxerui-integration",
      "app.json"
    )), { artifact, bundle, bundleIdentifier } = plan;
    if (typeof bundle != "string" || typeof bundleIdentifier != "string")
      throw new Error("The iOS Debug build did not produce a valid simulator app bundle.");
    let simctl = makeTool("xcrun", projectDir, sdkEnvironment(sdk), this.controller.signal, ["simctl"]);
    this.logOutput(`Installing ${path7.basename(bundle)} on ${device.label}\u2026
`), await simctl(["install", device.id, bundle], { timeout: 12e4 }), this.cleanups.push(async () => {
      await simctl(["terminate", device.id, bundleIdentifier], { timeout: 5e3, finishOnCancel: !0 }).catch(() => {
      });
    });
    let output = await simctl(
      ["launch", "--terminate-running-process", "--wait-for-debugger", device.id, bundleIdentifier],
      { finishOnCancel: !0 }
    ), match = /^(.+): ([1-9]\d*)$/.exec(output);
    if (match?.[1] !== bundleIdentifier)
      throw new Error(`Could not identify the iOS simulator process for ${bundleIdentifier}.`);
    let sm = mobileSourceMap(projectDir, canonical, artifact);
    return {
      request: "attach",
      launchArgs: {
        name: `HuxerUI: ${path7.basename(bundle, ".app")} (iOS)`,
        program: artifact,
        pid: Number(match[2]),
        stopOnEntry: !!args.stopOnEntry,
        ...formatSourceMapEntries(sm, adapter.kind)
      }
    };
  }
  async prepareAndroid(project, sdk, adapter, args) {
    let projectDir = project.preview ?? project.root, devices = await readyDevices(sdk, projectDir, "android");
    if (!devices.length)
      throw new Error("Connect an authorized Android device or start an emulator before debugging.");
    let device = args.device ? devices.find((item) => item.id === args.device) : devices[0];
    if (!device)
      throw new Error(`Android device ${args.device} was not found or is not ready.`);
    let abi = device.abis?.find((item) => (args.abis ?? targetAbis.android).includes(item)) ?? args.abis?.[0] ?? "arm64-v8a";
    await this.runCliBuild(sdk, projectDir, [
      "run",
      "android",
      "--config",
      "debug",
      "--lto",
      "off",
      "--sdk",
      sdk.root,
      "--device",
      device.id,
      "--abi",
      abi
    ]);
    let env = sdkEnvironment(sdk), doctorOut = await makeTool(sdk.cli, projectDir, env, this.controller.signal)(
      ["doctor", "android", "--operation", "run", "--sdk", sdk.root, "--device", device.id, "--abi", abi, "--json"],
      { timeout: 6e4 }
    ), diagnostics = JSON.parse(doctorOut), findTool = (id) => diagnostics.schema === 1 ? diagnostics.checks?.find((check) => check.id === id && check.status === "ready")?.path : void 0, adbPath = findTool("android.platform_tools"), ndkPath = findTool("android.android_ndk");
    if (!adbPath || !ndkPath)
      throw new Error("Android debugging requires ADB and the project\u2019s Android NDK.");
    let adb = makeTool(adbPath, projectDir, env, this.controller.signal, ["-s", device.id]), androidBuild = path7.join(projectDir, "platform", "android", "app", "build"), plan = await readMobilePlan(path7.join(androidBuild, "generated", "huxerui", "integration", "debug", abi, "app.json")), packageId = JSON.parse(await fs6.readFile(path7.join(androidBuild, "outputs", "apk", "debug", "output-metadata.json"), "utf8"))?.applicationId;
    if (typeof packageId != "string" || !/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/.test(packageId))
      throw new Error("The Android Debug build did not produce valid application metadata.");
    let serverBin = await findNdkLldbServer(ndkPath, abi), pid = await waitForAndroidPid(adb, packageId, this.controller.signal), work = await fs6.mkdtemp(path7.join(os2.tmpdir(), "huxerui-zed-android-")), remoteServer = "code_cache/huxerui-zed-" + (0, import_node_crypto3.randomUUID)(), cleanupOpts = { timeout: 4e3, finishOnCancel: !0 }, clients = /* @__PURE__ */ new Set(), relay, connections = Promise.resolve();
    this.cleanups.push(async () => {
      this.controller.abort(), relay && await new Promise((resolve10) => relay.close(() => resolve10()));
      for (let client of clients) client.destroy();
      await connections.catch(() => {
      }), await Promise.all([
        adb(["shell", "run-as", packageId, "rm", "-f", remoteServer], cleanupOpts).catch(() => {
        }),
        fs6.rm(work, { recursive: !0, force: !0 }).catch(() => {
        })
      ]);
    });
    let program = path7.join(work, "app_process64"), processFile = await adb(["shell", "run-as", packageId, "readlink", `/proc/${pid}/exe`]);
    await Promise.all([
      adb(["pull", processFile, program]),
      adb(["pull", "/system/bin/linker64", path7.join(work, "linker64")]),
      adb(
        [
          "shell",
          "-T",
          "run-as",
          packageId,
          "sh",
          "-c",
          `'mkdir -p code_cache && cat > ${remoteServer} && chmod 700 ${remoteServer}'`
        ],
        { input: serverBin, timeout: 6e4 }
      )
    ]);
    let listener = relay = (0, import_node_net.createServer)({ pauseOnConnect: !0 }, (client) => {
      clients.add(client);
      let disconnected = new Promise((resolve10) => client.once("close", () => {
        clients.delete(client), resolve10();
      }));
      client.on("error", () => client.destroy()), connections = connections.then(async () => {
        if (client.destroyed || this.controller.signal.aborted) {
          client.destroy();
          return;
        }
        this.restartAndroid && (this.restartAndroid = !1, await adb(["shell", "am", "start", "-S", "-n", `${packageId}/.MainActivity`]));
        let targetPid = await waitForAndroidPid(adb, packageId, this.controller.signal), socketName = "huxerui-zed-" + (0, import_node_crypto3.randomUUID)(), deviceServer, upstream;
        try {
          let port = await adb(["forward", "tcp:0", `localabstract:${socketName}`], { finishOnCancel: !0 });
          deviceServer = (0, import_node_child_process4.spawn)(adbPath, [
            "-s",
            device.id,
            "shell",
            "-T",
            "-n",
            "run-as",
            packageId,
            `./${remoteServer}`,
            "gdbserver",
            `unix-abstract://${socketName}`,
            "--attach",
            targetPid
          ], { cwd: projectDir, env, windowsHide: !0, stdio: ["ignore", "pipe", "pipe"] });
          let deadline = Date.now() + 1e4;
          for (; !client.destroyed && deviceServer.exitCode === null && Date.now() < deadline; ) {
            let status = await adb(["shell", "run-as", packageId, "cat", `/proc/${targetPid}/status`], { timeout: 3e3 }).catch(() => "");
            if (/^TracerPid:\s+[1-9]\d*/m.test(status) && !client.destroyed) {
              upstream = (0, import_node_net.createConnection)(Number(port), "127.0.0.1"), upstream.on("error", () => client.destroy()), upstream.once("close", () => client.end()), client.pipe(upstream).pipe(client), await disconnected;
              return;
            }
            await (0, import_promises2.setTimeout)(150, void 0, { signal: this.controller.signal });
          }
        } finally {
          upstream?.destroy(), deviceServer?.kill();
          let forwards = await adb(["forward", "--list"], cleanupOpts).catch(() => "");
          for (let line of forwards.split(/\r?\n/)) {
            let [serial, portSpec, targetSpec] = line.trim().split(/\s+/);
            serial === device.id && targetSpec === `localabstract:${socketName}` && /^tcp:\d+$/.test(portSpec) && await adb(["forward", "--remove", portSpec], cleanupOpts).catch(() => {
            });
          }
        }
      }).catch((err) => {
        this.logOutput(`Android debug relay error: ${err}
`, "stderr"), client.destroy();
      });
    });
    await new Promise((resolve10, reject) => {
      listener.once("error", reject), listener.listen(0, "127.0.0.1", resolve10);
    });
    let addr = listener.address();
    if (!addr || typeof addr == "string")
      throw new Error("Could not bind local Android debug relay.");
    let canonical = await fs6.realpath(projectDir), sm = mobileSourceMap(projectDir, canonical, plan.artifact), initCommands = ["platform select remote-android"], attachCommands = [
      "target create " + quoteLldb(program),
      "settings set target.exec-search-paths " + quoteLldb(work) + " " + quoteLldb(path7.dirname(plan.artifact)),
      "target modules add " + quoteLldb(plan.artifact),
      "settings set plugin.process.gdb-remote.packet-timeout 30",
      "process handle -s false -n false -p false SIGSTOP",
      `gdb-remote 127.0.0.1:${addr.port}`
    ];
    this.isAndroid = !0;
    let launchArgs = {
      name: `HuxerUI: ${packageId} (Android)`,
      program,
      ...formatSourceMapEntries(sm, adapter.kind),
      initCommands
    };
    return adapter.kind === "codelldb" ? (launchArgs.targetCreateCommands = attachCommands.slice(0, 3), launchArgs.processCreateCommands = attachCommands.slice(3)) : launchArgs.attachCommands = attachCommands, { request: "attach", launchArgs };
  }
  spawnBackend(adapter, cwd, env) {
    this.backendKind = adapter.kind;
    let child = this.backend = (0, import_node_child_process4.spawn)(adapter.command, adapter.args, { cwd, env, windowsHide: !0 }), reader = new ContentLengthReader((msg) => this.onBackendMessage(msg));
    child.stdout.on("data", (chunk) => reader.feed(chunk)), child.stderr.setEncoding("utf8").on("data", (chunk) => this.logOutput(chunk, "stderr")), child.on("error", (err) => {
      this.logOutput(`Native debugger error: ${err.message}
`, "stderr"), this.sendToClient({ type: "event", event: "terminated" });
    }), child.on("close", () => {
      this.sendToClient({ type: "event", event: "terminated" }), this.cleanup();
    });
  }
  onBackendMessage(msg) {
    if (msg.type === "response" && msg.request_seq !== void 0) {
      let waiter = this.pendingBackendRequests.get(msg.request_seq);
      if (waiter) {
        this.pendingBackendRequests.delete(msg.request_seq), waiter(msg);
        return;
      }
    }
    if (this.isAndroid && msg.type === "event" && (msg.event === "continued" && this.androidStopRevision++, msg.event === "stopped")) {
      let stop = msg.body ?? {}, rev = ++this.androidStopRevision, hitIds = Array.isArray(stop.hitBreakpointIds) ? stop.hitBreakpointIds : [], internal = stop.reason === "breakpoint" && hitIds.length > 0 && hitIds.every((id) => typeof id == "number" && Number.isInteger(id) && id < 0), nullFault = stop.reason === "exception" && /^signal SIGSEGV:.*\bfault address=0x0\)/.test(String(stop.description ?? "")), threadId = typeof stop.threadId == "number" ? stop.threadId : 0;
      if ((internal || nullFault) && threadId > 0) {
        this.maybeAutoContinueAndroidStop(rev, threadId, internal, msg);
        return;
      }
    }
    msg.type === "event" && msg.event === "initialized" || process.stdout.write(encodeContentLengthMessage(msg));
  }
  async maybeAutoContinueAndroidStop(revision, threadId, internal, originalEvent) {
    try {
      let top = ((await this.sendBackendRequest("stackTrace", { threadId, levels: 1 })).body?.stackFrames ?? [])[0], managed = typeof top?.moduleId == "string" && top.moduleId.startsWith("JIT(") && /^(?:java|android)\.[\w.$]+$/.test(top.name ?? "");
      if (revision === this.androidStopRevision && (internal || managed)) {
        await this.sendBackendRequest("continue", { threadId });
        return;
      }
    } catch {
    }
    process.stdout.write(encodeContentLengthMessage(originalEvent));
  }
  async onClientMessage(msg) {
    if (msg.type === "request" && msg.command === "initialize") {
      this.initRequest = msg, this.sendToClient({
        type: "response",
        request_seq: msg.seq,
        command: "initialize",
        success: !0,
        body: {
          supportsConfigurationDoneRequest: !0,
          supportsFunctionBreakpoints: !0,
          supportsConditionalBreakpoints: !0,
          supportsTerminateRequest: !0,
          supportsRestartRequest: !0
        }
      }), this.sendToClient({ type: "event", event: "initialized" });
      return;
    }
    if (msg.type === "request" && (msg.command === "launch" || msg.command === "attach")) {
      let args = msg.arguments ?? {};
      try {
        await this.handleStartDebug(msg, args);
      } catch (error) {
        let message = error instanceof Error ? error.message : String(error);
        this.logOutput(`HuxerUI Debug failed: ${message}
`, "stderr"), this.sendToClient({
          type: "response",
          request_seq: msg.seq,
          command: msg.command,
          success: !1,
          message
        }), await this.cleanup();
      }
      return;
    }
    if (msg.type === "request" && msg.command === "restart" && this.isAndroid && (this.restartAndroid = !0), msg.type === "request" && (msg.command === "disconnect" || msg.command === "terminate")) {
      this.backend && this.backendInitialized ? this.sendToBackend(msg) : this.sendToClient({ type: "response", request_seq: msg.seq, command: msg.command, success: !0 }), await this.cleanup();
      return;
    }
    if (!this.backendInitialized) {
      this.queuedClientMessages.push(msg);
      return;
    }
    this.sendToBackend(msg);
  }
  async handleStartDebug(startMsg, args) {
    if (args.program && !args.target) {
      let adapter2 = await findNativeDebugAdapter(args.adapter ?? this.cliAdapterOverride, hostTarget ?? "macos", process.env);
      this.spawnBackend(adapter2, args.cwd ?? this.worktreeRoot, process.env), await this.initializeBackend(), this.sendToBackend({ ...startMsg, arguments: args }), this.flushQueuedMessages();
      return;
    }
    let project = await this.resolveProject(args), available = debugTargets(project), target = isTarget(args.target) && args.target !== "web" ? args.target : hostTarget && available.includes(hostTarget) ? hostTarget : available[0];
    if (!target || !available.includes(target))
      throw new Error(`Target "${args.target ?? "default"}" is not debuggable for this project on this host.`);
    this.target = target;
    let sdk = await resolveSdk(project.root, { sdk: args.sdk, sdkVersion: args.sdkVersion });
    if (!sdk)
      throw new Error('Could not locate a HuxerUI SDK (0.5.0+). Set HUXERUI_HOME or configure "sdk" in .zed/debug.json.');
    let env = sdkEnvironment(sdk), adapter = await findNativeDebugAdapter(args.adapter ?? this.cliAdapterOverride, target, env), prepared;
    target === "ios" ? prepared = await this.prepareIos(project, sdk, adapter, args) : target === "android" ? prepared = await this.prepareAndroid(project, sdk, adapter, args) : prepared = await this.prepareDesktop(project, sdk, target, adapter, args), this.spawnBackend(adapter, project.preview ?? project.root, env), await this.initializeBackend(), this.sendToBackend({
      seq: startMsg.seq,
      type: "request",
      command: prepared.request,
      arguments: prepared.launchArgs
    }), this.flushQueuedMessages();
  }
  async initializeBackend() {
    let initArgs = this.initRequest?.arguments ?? { adapterID: "huxerui", pathFormat: "path", linesStartAt1: !0, columnsStartAt1: !0 }, resp = await this.sendBackendRequest("initialize", initArgs);
    if (resp.success === !1)
      throw new Error(resp.message ?? "Native debug adapter failed to initialize.");
    this.backendInitialized = !0;
  }
  flushQueuedMessages() {
    let pending = this.queuedClientMessages.splice(0);
    for (let msg of pending)
      this.sendToBackend(msg);
  }
  async cleanup() {
    if (this.closing) return;
    this.closing = !0, this.controller.abort();
    let tasks = this.cleanups.splice(0);
    await Promise.allSettled(tasks.map((fn) => fn())), this.backend && this.backend.exitCode === null && this.backend.kill();
  }
};
function runDapServer(worktreeRoot, adapterOverride) {
  new HuxerDapProxy(worktreeRoot, adapterOverride).start();
}

// src/editor/lsp.ts
var fs9 = __toESM(require("node:fs/promises")), path10 = __toESM(require("node:path"));

// src/editor/cpp.ts
var attributePattern = /\[\[\s*(?:(huxerui)\s*::\s*)?([A-Za-z_]\w*)?$/, resourceReferencePattern = /\b((?:[A-Za-z_]\w*\s*::\s*)*)(images|raw|strings)\s*::\s*([A-Za-z_]\w*)/gd, resourceCompletionPattern = /\b(?:([A-Za-z_]\w*)\s*::\s*)?(images|strings|raw)\s*::\s*(\w*)$/, nonCodePattern = /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|R"([^()\s\\]{0,16})\([\s\S]*?(?:\)\1"|$)|"(?:\\[\s\S]|[^"\\\r\n])*"?|\b\d[\w.']*|'(?:\\[\s\S]|[^'\\\r\n])*'?/g, previewFilePattern = /\.(?:cpp|cc|cxx|c\+\+|h|hh|hpp|hxx|inl|ipp|mm)$/i;
function isCodeOffset(text, offset) {
  for (let match of text.matchAll(nonCodePattern)) {
    if (match.index > offset) break;
    if (match.index + match[0].length > offset) return !1;
  }
  return !0;
}
function attributeCompletion(text, position) {
  let lineStarts = computeLineStarts(text), line = lineTextAt(text, position.line, lineStarts), match = attributePattern.exec(line.slice(0, position.character));
  if (!match) return;
  let typed = match[2] ?? "", completion = match[1] ? "composable" : "huxerui::composable", filter = completion.startsWith(typed) ? completion : "composable";
  if (!filter.startsWith(typed)) return;
  let attrOffset = offsetAt(text, { line: position.line, character: match.index }, lineStarts);
  if (!isCodeOffset(text, attrOffset)) return;
  let suffix = line.slice(position.character), replace = (match[1] ? /^\w*(?:\s*\]){0,2}/ : /^\w*(?:\s*::\s*\w*)?(?:\s*\]){0,2}/).exec(suffix)[0];
  return {
    label: "[[huxerui::composable]]",
    insertText: completion + "]]",
    filterText: filter,
    range: {
      start: { line: position.line, character: position.character - typed.length },
      end: { line: position.line, character: position.character + replace.length }
    }
  };
}
function resourceCompletionContext(text, position) {
  let lineStarts = computeLineStarts(text), prefix = lineTextAt(text, position.line, lineStarts).slice(0, position.character), match = resourceCompletionPattern.exec(prefix);
  if (!match) return;
  let cursorOffset = offsetAt(text, position, lineStarts);
  if (isCodeOffset(text, cursorOffset))
    return {
      namespace: match[1] || void 0,
      kind: match[2],
      typed: match[3],
      range: {
        start: { line: position.line, character: position.character - match[3].length },
        end: { line: position.line, character: position.character }
      }
    };
}
function resourceReferenceAt(text, position) {
  let lineStarts = computeLineStarts(text), line = lineTextAt(text, position.line, lineStarts);
  for (let match of line.matchAll(resourceReferencePattern)) {
    let [start, end] = match.indices[3];
    if (position.character >= start && position.character <= end) {
      let refOffset = offsetAt(text, { line: position.line, character: start }, lineStarts);
      return isCodeOffset(text, refOffset) ? {
        range: {
          start: { line: position.line, character: start },
          end: { line: position.line, character: end }
        },
        fullText: match[0],
        namespace: match[1].replace(/\s/g, "").replace(/::$/, ""),
        kind: match[2],
        identifier: match[3]
      } : void 0;
    }
  }
}
function findAllResourceReferences(text) {
  let lineStarts = computeLineStarts(text), results = [], skip = text.matchAll(nonCodePattern), ignored = skip.next().value;
  for (let match of text.matchAll(resourceReferencePattern)) {
    let [start, end] = match.indices[3];
    for (; ignored && ignored.index + ignored[0].length <= start; )
      ignored = skip.next().value;
    ignored && ignored.index <= start || results.push({
      range: {
        start: positionAt(text, start, lineStarts),
        end: positionAt(text, end, lineStarts)
      },
      fullText: match[0],
      namespace: match[1].replace(/\s/g, "").replace(/::$/, ""),
      kind: match[2],
      identifier: match[3]
    });
  }
  return results;
}
var primitiveSamples = /* @__PURE__ */ new Map([
  ["bool", "false"],
  ["int", "1"],
  ["float", "1.0F"],
  ["double", "1.0"],
  ["long double", "1.0L"],
  ["char", "'A'"],
  ["wchar_t", "L'A'"],
  ["char8_t", "u8'A'"],
  ["char16_t", "u'A'"],
  ["char32_t", "U'A'"]
]), primitiveReturnTypes = /* @__PURE__ */ new Set([
  "void",
  "bool",
  "char",
  "wchar_t",
  "char8_t",
  "char16_t",
  "char32_t",
  "short",
  "int",
  "long",
  "float",
  "double",
  "signed",
  "unsigned"
]), controlKeywords = /* @__PURE__ */ new Set([
  "if",
  "for",
  "while",
  "switch",
  "catch",
  "else",
  "do",
  "return",
  "namespace",
  "class",
  "struct",
  "union",
  "enum"
]);
function blankNonCode(text) {
  let chars = text.split(""), maskPattern = /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|R"([^()\s\\]{0,16})\([\s\S]*?(?:\)\1"|$)|"(?:\\[\s\S]|[^"\\\r\n])*"?|'(?:\\[\s\S]|[^'\\\r\n])*'?/g;
  for (let match of text.matchAll(maskPattern)) {
    let start = match.index, end = start + match[0].length;
    for (let i = start; i < end; i++)
      chars[i] !== `
` && chars[i] !== "\r" && (chars[i] = " ");
  }
  let lines = chars.join("").split(`
`), inDirective = !1, cursor = 0;
  for (let line of lines) {
    let trimmed = line.trimStart();
    if (inDirective || trimmed.startsWith("#")) {
      for (let i = 0; i < line.length; i++)
        chars[cursor + i] !== "\r" && (chars[cursor + i] = " ");
      inDirective = line.trimEnd().endsWith("\\");
    }
    cursor += line.length + 1;
  }
  return chars.join("");
}
function splitTopLevel(input, separator = ",") {
  let parts = [], depthParen = 0, depthAngle = 0, depthBrace = 0, depthBracket = 0, start = 0;
  for (let i = 0; i < input.length; i++) {
    let ch = input[i];
    ch === "(" ? depthParen++ : ch === ")" ? depthParen = Math.max(0, depthParen - 1) : ch === "<" ? depthAngle++ : ch === ">" ? depthAngle = Math.max(0, depthAngle - 1) : ch === "{" ? depthBrace++ : ch === "}" ? depthBrace = Math.max(0, depthBrace - 1) : ch === "[" ? depthBracket++ : ch === "]" ? depthBracket = Math.max(0, depthBracket - 1) : ch === separator && !depthParen && !depthAngle && !depthBrace && !depthBracket && (parts.push(input.slice(start, i)), start = i + 1);
  }
  return parts.push(input.slice(start)), parts;
}
function hasTopLevelEquals(param) {
  let depthParen = 0, depthAngle = 0, depthBrace = 0;
  for (let i = 0; i < param.length; i++) {
    let ch = param[i];
    if (ch === "(") depthParen++;
    else if (ch === ")") depthParen = Math.max(0, depthParen - 1);
    else if (ch === "<") depthAngle++;
    else if (ch === ">") depthAngle = Math.max(0, depthAngle - 1);
    else if (ch === "{") depthBrace++;
    else if (ch === "}") depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === "=" && !depthParen && !depthAngle && !depthBrace) return !0;
  }
  return !1;
}
function sampleForParameter(rawParam) {
  let normalized = rawParam.replace(/\[\[[\s\S]*?\]\]/g, " ").replace(/\s+/g, " ").trim();
  if (!normalized || normalized === "void" || normalized === "...") return;
  let withoutName = normalized.replace(/\s+([A-Za-z_]\w*)$/, (whole, name) => (/* @__PURE__ */ new Set(["const", "volatile", "short", "int", "long", "signed", "unsigned", "char", "bool", "float", "double", "auto"])).has(name) ? whole : "").trim();
  if (/^(?:const\s+char|char\s+const)\s*\*$/.test(withoutName))
    return '"Sample"';
  if (withoutName.includes("*")) return;
  let isConst = /\bconst\b/.test(withoutName);
  if (!/&&$/.test(withoutName) && /&$/.test(withoutName) && !isConst) return;
  if (withoutName = withoutName.replace(/\b(?:const|volatile|constexpr|register)\b/g, " ").replace(/&&|&/g, " ").replace(/\s+/g, " ").trim(), /^(?:::)?std::string(?:_view)?$/.test(withoutName))
    return `${withoutName}{"Sample"}`;
  if (/^(?:::)?std::optional</.test(withoutName))
    return `${withoutName}{}`;
  let direct = primitiveSamples.get(withoutName);
  if (direct) return direct;
  if (/^(?:(?:un)?signed\s+)?(?:short|long(?:\s+long)?)(?:\s+int)?$/.test(withoutName) || /^(?:un)?signed(?:\s+int)?$/.test(withoutName) || /^(?:::)?(?:std::)?(?:u?int(?:8|16|32|64)_t|size_t|ptrdiff_t)$/.test(withoutName))
    return `static_cast<${withoutName}>(1)`;
}
function findMatchingDelimiter(masked, openIndex, openChar, closeChar) {
  let depth = 0;
  for (let i = openIndex; i < masked.length; i++)
    if (masked[i] === openChar) depth++;
    else if (masked[i] === closeChar && (depth--, depth === 0))
      return i;
  return -1;
}
function parseHeaderBeforeParen(rawHeader) {
  let trimmedEnd = rawHeader.replace(/\s+$/, ""), idMatch = /((?:::)?[A-Za-z_]\w*(?:\s*::\s*[A-Za-z_]\w*)*)$/.exec(trimmedEnd);
  if (!idMatch) return;
  let rawName = idMatch[1], compactName = rawName.replace(/\s+/g, ""), lastSegment = compactName.split("::").at(-1);
  if (controlKeywords.has(lastSegment)) return;
  let prefix = trimmedEnd.slice(0, idMatch.index).trim();
  if (!prefix || /\b(?:typedef|using|return|throw|new|delete)\b/.test(prefix)) return;
  let isStatic = /\bstatic\b/.test(prefix), cleanedReturn = prefix.replace(/\[\[[\s\S]*?\]\]/g, " ").replace(/\btemplate\s*<[\s\S]*?>/g, " ").replace(/\b(?:inline|static|constexpr|consteval|virtual|explicit|extern|friend|const|volatile|nodiscard)\b/g, " ").replace(/\s+/g, " ").trim();
  if (!cleanedReturn) return;
  let lastNameOffset = idMatch.index + rawName.lastIndexOf(lastSegment);
  return {
    name: compactName,
    nameOffsetInHeader: lastNameOffset,
    returnType: cleanedReturn,
    isStatic
  };
}
function parsePreviewFunctions(text) {
  let masked = blankNonCode(text), scopes = [], functions = [], currentScopePrefix = () => {
    let parts = scopes.filter((scope) => (scope.kind === "namespace" || scope.kind === "type") && scope.name).map((scope) => scope.name);
    return parts.length ? "::" + parts.join("::") + "::" : "::";
  }, inMemberType = () => scopes.some((scope) => scope.kind === "type"), stmtStart = 0, i = 0;
  for (; i < masked.length; ) {
    let ch = masked[i];
    if (ch === ";") {
      stmtStart = i + 1, i++;
      continue;
    }
    if (ch === "}") {
      scopes.length && scopes.pop(), stmtStart = i + 1, i++;
      continue;
    }
    if (ch === "{") {
      let headerMasked = masked.slice(stmtStart, i), headerTrim = headerMasked.trim(), nsMatch = /\bnamespace(?:\s+([A-Za-z_]\w*(?:\s*::\s*[A-Za-z_]\w*)*))?\s*$/.exec(headerTrim);
      if (nsMatch) {
        scopes.push({ kind: "namespace", name: nsMatch[1]?.replace(/\s+/g, "") }), stmtStart = i + 1, i++;
        continue;
      }
      let typeMatch = /\b(?:class|struct)\s+(?:alignas\s*\([^)]*\)\s*)?(?:[A-Za-z_]\w*\s+)*?([A-Za-z_]\w*)(?:\s+final)?(?:\s*:[^{]*)?$/.exec(headerTrim);
      if (typeMatch && !headerTrim.includes("(")) {
        scopes.push({ kind: "type", name: typeMatch[1] }), stmtStart = i + 1, i++;
        continue;
      }
      if (/^extern\s*$/.test(headerTrim)) {
        scopes.push({ kind: "other" }), stmtStart = i + 1, i++;
        continue;
      }
      let bodyEnd = findMatchingDelimiter(masked, i, "{", "}");
      if (bodyEnd === -1) break;
      let openParen = findFunctionParamParen(headerMasked);
      if (openParen !== -1) {
        let closeParen = findMatchingDelimiter(headerMasked, openParen, "(", ")");
        if (closeParen !== -1) {
          let beforeParenMasked = headerMasked.slice(0, openParen), beforeParenRaw = text.slice(stmtStart, stmtStart + openParen), afterParenMasked = headerMasked.slice(closeParen + 1).trim(), paramsRaw = text.slice(stmtStart + openParen, stmtStart + closeParen + 1), paramsInnerMasked = headerMasked.slice(openParen + 1, closeParen), hasValidSuffix = !afterParenMasked || /^(?:(?:const|volatile|noexcept(?:\s*\([^)]*\))?|override|final|&|&&)\s*)*(?:->\s*[^:{]+)?$/.test(afterParenMasked);
          if (hasValidSuffix && !beforeParenMasked.trimStart().startsWith("template") || hasValidSuffix) {
            let parsed = parseHeaderBeforeParen(beforeParenRaw);
            if (parsed) {
              let trailingMatch = /->\s*([^:{]+)$/.exec(afterParenMasked), effectiveReturn = (trailingMatch ? trailingMatch[1] : parsed.returnType).replace(/\s+/g, ""), isPrimitive = (trailingMatch ? trailingMatch[1] : parsed.returnType).trim().split(/\s+/).every((word) => primitiveReturnTypes.has(word)), hasPointerInTrailing = trailingMatch ? /[*&]/.test(trailingMatch[1]) : !1;
              if (!isPrimitive && !hasPointerInTrailing) {
                let scopePrefix = currentScopePrefix(), fullName = parsed.name.startsWith("::") ? parsed.name : scopePrefix + parsed.name;
                if (fullName !== "::main") {
                  let needsInput = inMemberType() && !parsed.isStatic, args = [], paramRawInner = text.slice(stmtStart + openParen + 1, stmtStart + closeParen), rawParts = splitTopLevel(paramRawInner), maskedParts = splitTopLevel(paramsInnerMasked);
                  for (let idx = 0; idx < rawParts.length; idx++) {
                    let maskedPart = maskedParts[idx]?.trim() ?? "", rawPart = rawParts[idx]?.trim() ?? "";
                    if (!maskedPart || maskedPart === "void" || hasTopLevelEquals(maskedPart)) continue;
                    let sample = sampleForParameter(maskedPart);
                    sample || (needsInput = !0), args.push(sample ?? `/* ${rawPart.replace(/\s+/g, " ").replaceAll("*/", "")} */`);
                  }
                  let leadTrim = text.slice(stmtStart, i).length - text.slice(stmtStart, i).trimStart().length;
                  functions.push({
                    name: fullName,
                    signature: paramsRaw.replace(/\s+/g, " "),
                    start: stmtStart + leadTrim,
                    end: bodyEnd + 1,
                    offset: stmtStart + parsed.nameOffsetInHeader,
                    view: /(?:^|::)View$/.test(effectiveReturn),
                    call: `${fullName}(${args.join(", ")})`,
                    needsInput
                  });
                }
              }
            }
          }
        }
      }
      stmtStart = bodyEnd + 1, i = bodyEnd + 1;
      continue;
    }
    i++;
  }
  return functions;
}
function findFunctionParamParen(header) {
  let idx = header.length - 1;
  for (; idx >= 0 && /\s/.test(header[idx]); ) idx--;
  let arrowIndex = header.lastIndexOf("->"), limit = arrowIndex !== -1 ? arrowIndex - 1 : idx;
  for (let pos = limit; pos >= 0; pos--)
    if (header[pos] === ")") {
      let depth = 0, open = -1;
      for (let j = pos; j >= 0; j--)
        if (header[j] === ")") depth++;
        else if (header[j] === "(" && (depth--, depth === 0)) {
          open = j;
          break;
        }
      if (open === -1) return -1;
      let before = header.slice(0, open).trimEnd();
      if (/\b(?:noexcept|alignas|decltype|requires|__attribute__|static_assert)$/.test(before)) {
        pos = open;
        continue;
      }
      return open;
    }
  return -1;
}
function matchPreviewFunction(functions, target) {
  let named = functions.filter((item) => item.name === target.name), sameSig = named.filter((item) => item.signature === target.signature);
  return sameSig.find((item) => item.offset === target.offset) ?? (sameSig.length === 1 ? sameSig[0] : named.length === 1 ? named[0] : void 0);
}

// src/preview/preview.ts
var import_node_child_process5 = require("node:child_process"), import_node_crypto4 = require("node:crypto"), fs7 = __toESM(require("node:fs/promises")), http2 = __toESM(require("node:http")), import_node_os = require("node:os"), path8 = __toESM(require("node:path")), import_promises3 = require("node:timers/promises"), import_node_util4 = require("node:util");

// assets/preview/preview.cmake
var preview_default = `include_guard(GLOBAL)

# Compile the call in the selected translation unit. This keeps local and
# anonymous-namespace functions visible and preserves the SDK's HCG output.
function(huxerui_preview_function app)
    set(target \${app})
    if(NOT HUXERUI_PREVIEW_OWNER STREQUAL CMAKE_SOURCE_DIR)
        get_property(libraries DIRECTORY "\${HUXERUI_PREVIEW_OWNER}" PROPERTY BUILDSYSTEM_TARGETS)
        foreach(candidate IN LISTS libraries)
            get_target_property(library \${candidate} HUXERUI_LIBRARY)
            if(library)
                set(target \${candidate})
                break()
            endif()
        endforeach()
    endif()

    set(input "\${HUXERUI_PREVIEW_FILE}")
    get_target_property(sources \${target} SOURCES)
    get_target_property(root \${target} SOURCE_DIR)
    file(RELATIVE_PATH relative "\${root}" "\${input}")
    get_filename_component(original "\${root}/\${relative}" ABSOLUTE)
    string(SHA256 hash "\${original}")
    string(SUBSTRING "\${hash}" 0 16 hash)
    foreach(source IN LISTS sources)
        get_filename_component(absolute "\${source}" ABSOLUTE BASE_DIR "\${root}")
        if(absolute STREQUAL original OR absolute MATCHES "/hcg/[^/]+/\${hash}/")
            set(input "\${absolute}")
            set_source_files_properties("\${input}" TARGET_DIRECTORY \${target} PROPERTIES HEADER_FILE_ONLY TRUE)
            break()
        endif()
    endforeach()

    set(wrapper "\${CMAKE_BINARY_DIR}/huxerui-view.cpp")
    file(GENERATE OUTPUT "\${wrapper}" CONTENT "#include \\"\${input}\\"\\n#include \\"sample.inc\\"\\n")
    target_sources(\${target} PRIVATE "\${wrapper}")
endfunction()

function(huxerui_attach_preview)
    get_property(targets DIRECTORY PROPERTY BUILDSYSTEM_TARGETS)
    set(apps)
    foreach(target IN LISTS targets)
        get_target_property(type \${target} TYPE)
        get_target_property(component \${target} HUXERUI_APPLICATION_INSTALL_COMPONENT)
        if(type STREQUAL "EXECUTABLE" AND component)
            list(APPEND apps \${target})
        endif()
    endforeach()
    list(LENGTH apps count)
    if(NOT count EQUAL 1)
        message(FATAL_ERROR "Live Preview requires one top-level huxerui_add_app() target, found \${count}")
    endif()
    list(GET apps 0 app)
    get_target_property(sources \${app} SOURCES)
    list(FILTER sources EXCLUDE REGEX "(^|/)platform/(windows|linux|macos)/main[.](cpp|mm)$")
    set_property(TARGET \${app} PROPERTY SOURCES "\${sources};\${CMAKE_CURRENT_FUNCTION_LIST_DIR}/runner.cpp")
    set_property(TARGET \${app} PROPERTY WIN32_EXECUTABLE FALSE)
    if(MSVC)
        target_link_options(\${app} PRIVATE /INCREMENTAL:NO)
    endif()
    huxerui_preview_function(\${app})

    add_custom_target(huxerui_zed_preview DEPENDS \${app})
    file(GENERATE OUTPUT "\${CMAKE_BINARY_DIR}/preview.txt"
        CONTENT "$<TARGET_FILE:\${app}>\\n$<TARGET_PROPERTY:\${app},HUXERUI_RESOURCE_PACKAGE>\\n")
endfunction()

function(huxerui_schedule_preview)
    cmake_language(DEFER CALL huxerui_attach_preview)
endfunction()
cmake_language(DEFER CALL huxerui_schedule_preview)
`;

// assets/preview/index.html
var preview_default2 = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>HuxerUI Live Preview \xB7 __TITLE__</title>
  <style>
    :root { color-scheme: dark light; --bg: #181a1f; --panel: #22252c; --border: #333842; --fg: #e6e8ec; --muted: #98a2b3; --accent: #3b82f6; }
    @media (prefers-color-scheme: light) {
      :root { --bg: #f3f4f6; --panel: #ffffff; --border: #d0d5dd; --fg: #101828; --muted: #667085; --accent: #2563eb; }
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; height: 100%; background: var(--bg); color: var(--fg); font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; display: flex; flex-direction: column; overflow: hidden; }
    header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; background: var(--panel); border-bottom: 1px solid var(--border); }
    select, input, button { background: var(--bg); color: var(--fg); border: 1px solid var(--border); border-radius: 5px; padding: 4px 8px; font: inherit; }
    button { cursor: pointer; }
    button:hover { border-color: var(--accent); }
    #custom { display: inline-flex; align-items: center; gap: 4px; }
    #custom input { width: 64px; }
    #callForm { display: flex; align-items: center; gap: 6px; padding: 6px 12px; background: var(--panel); border-bottom: 1px solid var(--border); }
    #callForm[hidden] { display: none; }
    #sample { flex: 1; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    #statusBar { display: flex; justify-content: space-between; gap: 12px; padding: 4px 12px; background: var(--panel); border-bottom: 1px solid var(--border); color: var(--muted); font-size: 12px; }
    #errorBox { margin: 0; padding: 8px 12px; background: #451a1a; color: #fecaca; border-bottom: 1px solid #991b1b; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; max-height: 160px; overflow: auto; white-space: pre-wrap; }
    #errorBox[hidden] { display: none; }
    main { flex: 1; display: grid; place-items: center; overflow: auto; position: relative; padding: 16px; }
    canvas { background: #fff; box-shadow: 0 8px 32px rgba(0, 0, 0, 0.35); outline: none; display: block; }
    textarea#ime { position: fixed; left: -9999px; top: -9999px; width: 1px; height: 1px; opacity: 0; }
  </style>
</head>
<body>
  <header>
    <strong id="fnName">__TITLE__</strong>
    <select id="preset" title="Viewport preset">
      <option value="auto">Responsive</option>
      <option value="390x844">Phone (390\xD7844)</option>
      <option value="430x932">Large Phone (430\xD7932)</option>
      <option value="768x1024">Tablet (768\xD71024)</option>
      <option value="1280x800">Desktop (1280\xD7800)</option>
      <option value="custom">Custom\u2026</option>
    </select>
    <span id="custom" hidden>
      <input id="w" type="number" min="1" max="4096" value="390" /> \xD7
      <input id="h" type="number" min="1" max="4096" value="844" />
    </span>
    <select id="zoom" title="Zoom">
      <option value="fit">Fit</option>
      <option value="0.5">50%</option>
      <option value="0.75">75%</option>
      <option value="1" selected>100%</option>
      <option value="1.5">150%</option>
      <option value="2">200%</option>
    </select>
    <button id="edit" type="button" aria-expanded="false">Edit Call</button>
    <button id="refresh" type="button">Refresh</button>
    <button id="stop" type="button">Stop</button>
  </header>
  <form id="callForm" hidden>
    <label for="sample">Sample call:</label>
    <input id="sample" type="text" spellcheck="false" />
    <button type="submit">Apply</button>
    <button id="reset" type="button">Reset</button>
  </form>
  <div id="statusBar">
    <output id="status">Connecting\u2026</output>
    <small id="sdkInfo"></small>
  </div>
  <pre id="errorBox" hidden></pre>
  <main id="viewport">
    <canvas tabindex="0"></canvas>
    <textarea id="ime" aria-hidden="true"></textarea>
  </main>
  <script>
    const token = __TOKEN_JSON__;
    const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws?token=' + encodeURIComponent(token));
    ws.binaryType = 'arraybuffer';

    const canvas = document.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    const editor = document.querySelector('#ime');
    const viewport = document.querySelector('#viewport');
    const preset = document.querySelector('#preset');
    const zoom = document.querySelector('#zoom');
    const custom = document.querySelector('#custom');
    const widthInput = document.querySelector('#w');
    const heightInput = document.querySelector('#h');
    const form = document.querySelector('#callForm');
    const sample = document.querySelector('#sample');
    const editBtn = document.querySelector('#edit');
    const statusText = document.querySelector('#status');
    const sdkInfo = document.querySelector('#sdkInfo');
    const errorBox = document.querySelector('#errorBox');
    const fnName = document.querySelector('#fnName');

    let logicalWidth = 0;
    let logicalHeight = 0;
    let scale = 1;

    function send(msg) {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    }

    function layout() {
      if (!logicalWidth || !logicalHeight) return;
      const availW = Math.max(1, viewport.clientWidth - 32);
      const availH = Math.max(1, viewport.clientHeight - 32);
      scale = zoom.value === 'fit'
        ? Math.min(1, availW / logicalWidth, availH / logicalHeight)
        : Number(zoom.value);
      canvas.style.width = (logicalWidth * scale) + 'px';
      canvas.style.height = (logicalHeight * scale) + 'px';
    }

    function resize() {
      custom.hidden = preset.value !== 'custom';
      const responsive = preset.value === 'auto';
      const factor = Number(zoom.value) || 1;
      const availW = Math.max(64, viewport.clientWidth - 32);
      const availH = Math.max(64, viewport.clientHeight - 32);
      const [w, h] = responsive
        ? [availW / factor, availH / factor]
        : custom.hidden
          ? preset.value.split('x').map(Number)
          : [widthInput.valueAsNumber, heightInput.valueAsNumber];
      if (!(w >= 1 && h >= 1 && w <= 4096 && h <= 4096)) return;
      layout();
      send({ type: 'resize', width: Math.round(w), height: Math.round(h), scale: (window.devicePixelRatio || 1) * Math.max(1, factor) });
    }

    ws.addEventListener('open', () => {
      statusText.textContent = 'Connected';
      resize();
    });
    ws.addEventListener('close', () => {
      statusText.textContent = 'Preview stopped (disconnected)';
    });
    ws.addEventListener('message', ({ data }) => {
      if (data instanceof ArrayBuffer) {
        if (data.byteLength < 16) return;
        const view = new DataView(data);
        const w = view.getUint32(0, true);
        const h = view.getUint32(4, true);
        logicalWidth = view.getUint32(8, true);
        logicalHeight = view.getUint32(12, true);
        layout();
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;
        const pixels = new Uint8ClampedArray(data, 16);
        if (pixels.byteLength === w * h * 4) {
          ctx.putImageData(new ImageData(pixels, w, h), 0, 0);
        }
        requestAnimationFrame(() => send({ type: 'ack' }));
        return;
      }
      const msg = JSON.parse(data);
      if (msg.type === 'target') {
        fnName.textContent = msg.name || fnName.textContent;
        document.title = 'HuxerUI Live Preview \xB7 ' + fnName.textContent;
        if (msg.clear) ctx.clearRect(0, 0, canvas.width, canvas.height);
        sample.defaultValue = msg.defaultCall || msg.call;
        sample.value = msg.call;
        if (msg.expand) {
          form.hidden = false;
          editBtn.setAttribute('aria-expanded', 'true');
        }
      } else if (msg.type === 'status') {
        statusText.textContent = msg.message || '';
        if (msg.sdk) sdkInfo.textContent = msg.sdk;
        if (msg.error) {
          errorBox.hidden = false;
          errorBox.textContent = msg.error;
        } else if (msg.clearError) {
          errorBox.hidden = true;
          errorBox.textContent = '';
        }
      }
    });

    for (const control of [preset, zoom, widthInput, heightInput]) control.addEventListener('change', resize);
    document.querySelector('#refresh').addEventListener('click', () => send({ type: 'refresh' }));
    document.querySelector('#stop').addEventListener('click', () => { send({ type: 'stop' }); window.close(); });
    editBtn.addEventListener('click', () => {
      form.hidden = !form.hidden;
      editBtn.setAttribute('aria-expanded', String(!form.hidden));
      if (!form.hidden) sample.focus();
    });
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (sample.value.trim()) send({ type: 'call', call: sample.value.trim() });
    });
    document.querySelector('#reset').addEventListener('click', () => {
      sample.value = sample.defaultValue;
      send({ type: 'call', call: '' });
    });
    new ResizeObserver(resize).observe(viewport);

    function coordinates(event) {
      const rect = canvas.getBoundingClientRect();
      return [(event.clientX - rect.left) / scale, (event.clientY - rect.top) / scale];
    }
    function modifiers(event) {
      return (event.shiftKey ? 1 : 0) | (event.ctrlKey ? 2 : 0) | (event.altKey ? 4 : 0) | (event.metaKey ? 8 : 0);
    }
    function input(...args) {
      send({ type: 'input', line: args.join(' ') });
    }
    const devices = { mouse: 0, touch: 1, pen: 2 };
    const buttons = [1, 4, 2, 8, 16];
    for (const [phase, name] of ['pointerdown', 'pointerup', 'pointermove', 'pointercancel'].entries()) {
      canvas.addEventListener(name, event => {
        event.preventDefault();
        if (name === 'pointerdown') {
          canvas.setPointerCapture(event.pointerId);
          editor.focus({ preventScroll: true });
        }
        input('pointer', phase, event.pointerId, ...coordinates(event), devices[event.pointerType] ?? 0,
          buttons[event.button] ?? 0, event.buttons, modifiers(event));
      });
    }
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('wheel', event => {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
      input('scroll', ...coordinates(event), event.deltaX * unit / scale, event.deltaY * unit / scale, modifiers(event));
    }, { passive: false });

    for (const name of ['keydown', 'keyup']) {
      editor.addEventListener(name, event => {
        if (event.isComposing || event.keyCode === 229) return;
        const shortcut = event.ctrlKey || event.metaKey;
        if (shortcut && event.code === 'KeyV') return;
        if (!shortcut && event.key !== 'Dead') event.preventDefault();
        const text = name === 'keydown' && !shortcut && [...event.key].length === 1 ? event.key : '';
        input('key', Number(name === 'keyup'), event.code || 'Unknown', modifiers(event), Number(event.repeat), text);
      });
    }
    function commit() {
      const lines = editor.value.split(/\\r?\\n/);
      editor.value = '';
      for (const [index, line] of lines.entries()) {
        if (index) input('key', 0, 'Enter', 0, 0);
        if (line) input('text', line);
      }
    }
    editor.addEventListener('compositionend', commit);
    editor.addEventListener('input', event => { if (!event.isComposing) commit(); });
  </script>
</body>
</html>
`;

// assets/preview/runner.cpp
var runner_default = `#include <huxerui/file.h>
#include <huxerui/huxerui.h>

#include <condition_variable>
#include <cstdint>
#include <cstdio>
#include <iostream>
#include <mutex>
#include <queue>
#include <sstream>
#include <thread>
#include <variant>

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#else
#include <unistd.h>
#endif

namespace huxerui_zed_preview {
huxerui::View Render();
}

namespace {
using namespace huxerui;

// Reserve stdout for raw frames; redirect application logs to stderr.
FILE* OpenFrames() {
  std::cout.flush();
#ifdef _WIN32
  const int fd = _dup(_fileno(stdout));
  if (fd < 0 || _setmode(fd, _O_BINARY) < 0 || _dup2(_fileno(stderr), _fileno(stdout)) < 0) return nullptr;
  return _fdopen(fd, "wb");
#else
  const int fd = dup(STDOUT_FILENO);
  if (fd < 0 || dup2(STDERR_FILENO, STDOUT_FILENO) < 0) return nullptr;
  return fdopen(fd, "wb");
#endif
}

using Work = std::function<void()>;
using Message = std::variant<Work, std::string>;

class Dispatcher {
public:
  void Post(Message message) {
    std::lock_guard guard(mutex_);
    messages_.push(std::move(message));
    ready_.notify_one();
  }

  Message Next() {
    std::unique_lock guard(mutex_);
    ready_.wait(guard, [&] { return !messages_.empty(); });
    auto message = std::move(messages_.front());
    messages_.pop();
    return message;
  }

private:
  std::mutex mutex_;
  std::condition_variable ready_;
  std::queue<Message> messages_;
};

class PreviewRuntime final : public Runtime, public PlatformResources {
public:
  PreviewRuntime(const Application& app, const std::shared_ptr<Dispatcher>& dispatcher, float scale)
      : Runtime([dispatcher](Work work) { dispatcher->Post(std::move(work)); }), scale_(scale) {
    InitializeApplication(app, std::nullopt, ApplicationLifecycleState::Active);
  }

  ~PreviewRuntime() override { Retire(); }
  bool Running() const { return IsInitialized(); }
  PlatformResources* Resources() noexcept override { return this; }
  ResourceConfiguration Configuration() const override { return {.display_scale = scale_}; }

  void SetScale(float scale) {
    if (scale_ == scale) return;
    scale_ = scale;
    UpdateResourceConfiguration(Configuration());
  }

  std::optional<InputStream> OpenRead(std::string_view path) override {
    auto result = resources_.Resolve(path).OpenRead();
    if (result.Succeeded()) return std::move(result).Value();
    if (result.Error().code == IoErrorCode::NotFound) return std::nullopt;
    throw std::runtime_error(result.Error().message);
  }

private:
  void OnRuntimeStopped() override {}
  File resources_{"resources"};
  float scale_;
};

class TextInput final : public PlatformTextInput {
public:
  TextInputSessionId active = 0;

  void Start(TextInputSessionId id, const TextInputConfiguration&, const TextInputState&,
             const TextInputGeometry&) override { active = id; }
  void Update(TextInputSessionId, const TextInputState&, const TextInputGeometry&) override {}
  void Restart(TextInputSessionId, const TextInputConfiguration&, const TextInputState&,
               const TextInputGeometry&) override {}
  void Stop(TextInputSessionId id) override {
    if (active == id) active = 0;
  }
};

Key KeyboardKey(const std::string& code) {
  if (code.size() == 4 && code.starts_with("Key") && code[3] >= 'A' && code[3] <= 'Z') {
    return static_cast<Key>(static_cast<int>(Key::A) + code[3] - 'A');
  }
  if (code.size() == 6 && code.starts_with("Digit") && code[5] >= '0' && code[5] <= '9') {
    return static_cast<Key>(static_cast<int>(Key::Digit0) + code[5] - '0');
  }
  static const std::pair<std::string_view, Key> keys[] = {
      {"Backspace", Key::Backspace}, {"Tab", Key::Tab}, {"Enter", Key::Enter}, {"NumpadEnter", Key::NumpadEnter},
      {"Escape", Key::Escape}, {"Space", Key::Space}, {"Insert", Key::Insert}, {"Delete", Key::Delete},
      {"Home", Key::Home}, {"End", Key::End}, {"PageUp", Key::PageUp}, {"PageDown", Key::PageDown},
      {"ArrowLeft", Key::ArrowLeft}, {"ArrowRight", Key::ArrowRight}, {"ArrowUp", Key::ArrowUp},
      {"ArrowDown", Key::ArrowDown}, {"ShiftLeft", Key::ShiftLeft}, {"ShiftRight", Key::ShiftRight},
      {"ControlLeft", Key::ControlLeft}, {"ControlRight", Key::ControlRight}, {"AltLeft", Key::AltLeft},
      {"AltRight", Key::AltRight}, {"MetaLeft", Key::MetaLeft}, {"MetaRight", Key::MetaRight}};
  for (const auto& [name, key] : keys) {
    if (code == name) return key;
  }
  return Key::Unknown;
}

KeyModifiers Modifiers(int flags) {
  return {bool(flags & 1), bool(flags & 2), bool(flags & 4), bool(flags & 8)};
}

void Input(OffscreenSession& session, const TextInput& text, const std::string& command, std::istream& args) {
  int flags;
  if (command == "pointer") {
    PointerEvent event;
    int phase, device, changed, buttons;
    if (!(args >> phase >> event.pointer_id >> event.position.x >> event.position.y >>
          device >> changed >> buttons >> flags)) return;
    event.type = static_cast<PointerEventType>(phase);
    event.device_kind = static_cast<PointerDeviceKind>(device);
    event.changed_button = static_cast<PointerButton>(changed);
    event.pressed_buttons = static_cast<PointerButton>(buttons);
    event.modifiers = Modifiers(flags);
    session.SendPointerEvent(event);
  } else if (command == "scroll") {
    ScrollInputEvent event;
    if (!(args >> event.position.x >> event.position.y >> event.delta_x >> event.delta_y >> flags)) return;
    event.modifiers = Modifiers(flags);
    session.SendScrollInput(event);
  } else if (command == "key") {
    KeyEvent event;
    std::string code;
    bool up;
    if (!(args >> up >> code >> flags >> event.repeat)) return;
    event.type = up ? KeyEventType::Up : KeyEventType::Down;
    event.key = KeyboardKey(code);
    event.modifiers = Modifiers(flags);
    if (!up && args.get() == ' ') std::getline(args, event.text);
    session.SendKeyEvent(event);
  } else if (command == "text" && text.active && args.get() == ' ') {
    TextInputCommand commit{.kind = TextInputCommandKind::CommitText};
    std::getline(args, commit.text);
    session.SendTextInputCommands({text.active, {std::move(commit)}});
  }
}

void Run(FILE* frames, Size size, float scale) {
  const Application app{huxerui_zed_preview::Render, {.show_debug_overlay = false}};
  auto dispatcher = std::make_shared<Dispatcher>();
  PreviewRuntime runtime(app, dispatcher, scale);
  auto session = UseApplication().CreateOffscreenSession(huxerui_zed_preview::Render, size);
  auto text = std::make_shared<TextInput>();
  session.SetPlatformTextInput(text);

  bool dirty = true;
  bool awaiting = false;
  session.SetFrameCallback([&] { dirty = true; });
  std::thread([dispatcher] {
    std::string line;
    while (std::getline(std::cin, line)) dispatcher->Post(std::move(line));
    dispatcher->Post(std::string{});
  }).detach();

  while (runtime.Running()) {
    if (dirty && !awaiting) {
      dirty = false;
      auto frame = session.RenderBitmap(scale);
      if (!frame.Succeeded()) {
        throw std::runtime_error(frame.Error() == SnapshotError::UnsupportedContent
            ? "The scene contains content unsupported by offscreen rendering." : "Could not render the preview bitmap.");
      }
      const auto& bitmap = frame.Value();
      const std::uint32_t header[] = {bitmap.PixelWidth(), bitmap.PixelHeight(),
          static_cast<std::uint32_t>(size.width), static_cast<std::uint32_t>(size.height)};
      const auto pixels = bitmap.Pixels();
      if (std::fwrite(header, sizeof(header), 1, frames) != 1 ||
          std::fwrite(pixels.data(), 1, pixels.size(), frames) != pixels.size() || std::fflush(frames) != 0) break;
      awaiting = true;
    }

    auto message = dispatcher->Next();
    if (auto work = std::get_if<Work>(&message)) {
      (*work)();
      continue;
    }
    std::istringstream args(std::get<std::string>(message));
    std::string command;
    if (!(args >> command)) break;
    if (command == "ack") {
      awaiting = false;
    } else if (command == "resize") {
      if (!(args >> size.width >> size.height >> scale)) break;
      runtime.SetScale(scale);
      session.Resize(size);
      dirty = true;
    } else {
      Input(session, *text, command, args);
      dirty = true;
    }
  }
}
} // namespace

int main() {
  try {
    auto frames = OpenFrames();
    if (!frames) throw std::runtime_error("Could not open the preview frame pipe.");
    std::string first;
    if (!std::getline(std::cin, first)) return 0;
    std::istringstream args(first);
    std::string command;
    huxerui::Size size;
    float scale;
    if (!(args >> command >> size.width >> size.height >> scale) || command != "resize") return 1;
    Run(frames, size, scale);
    std::fclose(frames);
    return 0;
  } catch (const std::exception& error) {
    std::cerr << error.what() << std::endl;
    return 1;
  }
}
`;

// src/preview/preview.ts
function renderPreviewHtml(token, title) {
  let safeTitle = title.replace(/[<>&"]/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[ch]);
  return preview_default2.replaceAll("__TITLE__", safeTitle).replaceAll("__TOKEN_JSON__", JSON.stringify(token));
}
var execFileAsync4 = (0, import_node_util4.promisify)(import_node_child_process5.execFile), WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
function encodeWsFrame(opcode, payload) {
  let len = payload.length, header;
  return len < 126 ? (header = Buffer.alloc(2), header[0] = 128 | opcode, header[1] = len) : len < 65536 ? (header = Buffer.alloc(4), header[0] = 128 | opcode, header[1] = 126, header.writeUInt16BE(len, 2)) : (header = Buffer.alloc(10), header[0] = 128 | opcode, header[1] = 127, header.writeBigUInt64BE(BigInt(len), 2)), Buffer.concat([header, payload]);
}
var WsClient = class {
  constructor(socket, onText, onClose) {
    this.socket = socket;
    this.onText = onText;
    this.onClose = onClose;
    socket.on("data", (chunk) => this.onData(chunk)), socket.on("error", () => this.close()), socket.on("close", () => {
      this.closed || (this.closed = !0, this.onClose());
    });
  }
  buffer = Buffer.alloc(0);
  closed = !1;
  sendText(text) {
    !this.closed && !this.socket.destroyed && this.socket.write(encodeWsFrame(1, Buffer.from(text, "utf8")));
  }
  sendBinary(data) {
    !this.closed && !this.socket.destroyed && this.socket.write(encodeWsFrame(2, data));
  }
  close() {
    if (!this.closed) {
      this.closed = !0;
      try {
        this.socket.write(encodeWsFrame(8, Buffer.alloc(0)));
      } catch {
      }
      this.socket.destroy(), this.onClose();
    }
  }
  onData(chunk) {
    for (this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk; this.buffer.length >= 2; ) {
      let first = this.buffer[0], second = this.buffer[1], opcode = first & 15, masked = (second & 128) !== 0, length = second & 127, offset = 2;
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2), offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        length = Number(this.buffer.readBigUInt64BE(2)), offset = 10;
      }
      let maskSize = masked ? 4 : 0;
      if (this.buffer.length < offset + maskSize + length) return;
      let payload = Buffer.from(this.buffer.subarray(offset + maskSize, offset + maskSize + length));
      if (masked) {
        let mask = this.buffer.subarray(offset, offset + 4);
        for (let i = 0; i < payload.length; i++)
          payload[i] ^= mask[i & 3];
      }
      if (this.buffer = this.buffer.subarray(offset + maskSize + length), opcode === 8) {
        this.close();
        return;
      }
      if (opcode === 9) {
        this.socket.write(encodeWsFrame(10, payload));
        continue;
      }
      opcode === 1 && this.onText(payload.toString("utf8"));
    }
  }
}, FrameReader = class {
  header = Buffer.alloc(16);
  buffer = this.header;
  offset = 0;
  read(chunk, publish) {
    for (; chunk.length; ) {
      let copied = chunk.copy(this.buffer, this.offset);
      if (this.offset += copied, chunk = chunk.subarray(copied), this.offset < this.buffer.length) return;
      this.offset = 0;
      let width = this.header.readUInt32LE(0), height = this.header.readUInt32LE(4);
      if (this.buffer === this.header) {
        if (!width || !height || width * height > 8 * 1024 * 1024)
          throw new Error("Invalid Live Preview frame dimensions.");
        this.buffer = Buffer.allocUnsafe(width * height * 4);
      } else {
        let rawPacket = Buffer.concat([Buffer.from(this.header), this.buffer]);
        publish({
          width,
          height,
          viewportWidth: this.header.readUInt32LE(8),
          viewportHeight: this.header.readUInt32LE(12),
          rawPacket
        }), this.buffer = this.header;
      }
    }
  }
}, PreviewRunner = class {
  child;
  closed;
  stopping = !1;
  firstFrame;
  constructor(program, initialResize, onFrame, onFailure, log) {
    let child = this.child = (0, import_node_child_process5.spawn)(program.executable, [], {
      cwd: program.directory,
      env: program.env,
      windowsHide: !0
    });
    this.closed = new Promise((resolve10) => child.once("close", () => resolve10())).then(() => program.dispose()).catch((error) => log(`Preview cleanup failed: ${error}
`)), this.firstFrame = new Promise((resolve10, reject) => {
      let reader = new FrameReader(), started = !1, fail = (error) => {
        started ? this.stopping || onFailure(error) : reject(error), this.stop();
      }, timeout = setTimeout(() => fail(new Error("Timed out waiting for the first preview frame.")), 3e4);
      child.on("error", fail), child.stdin.on("error", fail), child.stderr.setEncoding("utf8").on("data", (chunk) => log(chunk)).on("error", fail), child.stdout.on("error", fail).on("data", (chunk) => {
        if (!this.stopping)
          try {
            reader.read(chunk, (frame) => {
              if (started) return onFrame(frame);
              clearTimeout(timeout), started = !0, resolve10(frame);
            });
          } catch (error) {
            fail(error);
          }
      }), child.once("close", (code, signal) => {
        clearTimeout(timeout), fail(new Error(`Live Preview exited (${signal ?? code}).`));
      }), this.send(initialResize);
    });
  }
  send(line) {
    !this.stopping && !this.child.stdin.destroyed && this.child.stdin.write(line + `
`);
  }
  stop() {
    if (!this.stopping) {
      this.stopping = !0, this.child.stdin.end();
      let timer = setTimeout(() => this.child.kill("SIGKILL"), 2e3);
      this.closed.then(() => clearTimeout(timer));
    }
    return this.closed;
  }
};
async function findPreviewToolchain(sdk) {
  let env = sdkEnvironment(sdk), cmake = env.HUXERUI_CMAKE_EXECUTABLE || "cmake", generator = env.CMAKE_GENERATOR;
  return generator || (generator = await execFileAsync4("ninja", ["--version"], { env, windowsHide: !0, timeout: 3e3 }).then(() => !0, () => !1) ? "Ninja" : process.platform === "win32" ? "NMake Makefiles" : "Unix Makefiles"), { cmake, generator, env };
}
async function claimBuildLock(directory) {
  let host = (0, import_node_crypto4.createHash)("sha256").update((0, import_node_os.hostname)()).digest("hex").slice(0, 16), claim = `${host}.${process.pid}.${(0, import_node_crypto4.randomUUID)()}.lock`, lock = path8.join(directory, claim);
  await fs7.writeFile(lock, "", { flag: "wx" });
  try {
    for (let entry of await fs7.readdir(directory)) {
      if (entry === claim || !entry.endsWith(".lock")) continue;
      let owner = /^([a-f0-9]{16})\.(\d+)\.[\da-f-]+\.lock$/.exec(entry);
      if (owner?.[1] === host && Number(owner[2]) > 0)
        try {
          process.kill(Number(owner[2]), 0);
        } catch (error) {
          if (error.code === "ESRCH") {
            await fs7.rm(path8.join(directory, entry), { force: !0 });
            continue;
          }
        }
      throw new Error("Another Live Preview owns build/zed-live-preview. Stop the other preview first.");
    }
    return lock;
  } catch (error) {
    throw await fs7.unlink(lock).catch(() => {
    }), error;
  }
}
function runProcess(executable, args, cwd, env, signal) {
  return new Promise((resolve10, reject) => {
    let child = (0, import_node_child_process5.spawn)(executable, args, { cwd, env, windowsHide: !0 }), output = "", append = (chunk) => {
      output = (output + chunk).slice(-32768);
    };
    child.stdout.setEncoding("utf8").on("data", append), child.stderr.setEncoding("utf8").on("data", append);
    let onAbort = () => child.kill();
    signal.addEventListener("abort", onAbort, { once: !0 }), child.on("error", (err) => {
      signal.removeEventListener("abort", onAbort), reject(err);
    }), child.on("close", (code) => {
      signal.removeEventListener("abort", onAbort), resolve10({ code: code ?? 1, output });
    });
  });
}
var LivePreviewSession = class {
  constructor(project, sdk, file, fn, log, onDisposed) {
    this.project = project;
    this.sdk = sdk;
    this.log = log;
    this.onDisposed = onDisposed;
    this.file = file, this.fn = fn;
  }
  token = (0, import_node_crypto4.randomBytes)(16).toString("hex");
  clients = /* @__PURE__ */ new Set();
  server;
  runner;
  lockFile;
  buildDir;
  templatesDir;
  configuredFile;
  lastFingerprint;
  lastFrame;
  buildController;
  building = !1;
  pendingRebuild = !1;
  resizeCommand = "resize 390 844 1";
  customCall;
  fn;
  file;
  disposed = !1;
  url = "";
  async start() {
    if (!hostTarget)
      throw new Error("Live Preview requires a supported desktop host (macOS, Linux, or Windows).");
    if (this.sdk.type === "installed" && !supportsLivePreview(this.sdk.version))
      throw new Error(`Live Preview requires HuxerUI SDK 0.6.0 or newer (found ${this.sdk.version}).`);
    let root = await fs7.realpath(this.project.root), baseBuild = path8.join(root, "build", "zed-live-preview");
    await fs7.mkdir(baseBuild, { recursive: !0 }), this.lockFile = await claimBuildLock(baseBuild);
    let templatesDir = path8.join(baseBuild, "templates");
    await fs7.mkdir(templatesDir, { recursive: !0 }), await Promise.all([
      fs7.writeFile(path8.join(templatesDir, "preview.cmake"), preview_default, "utf8"),
      fs7.writeFile(path8.join(templatesDir, "runner.cpp"), runner_default, "utf8")
    ]), this.templatesDir = templatesDir;
    let tools = await findPreviewToolchain(this.sdk), key = (0, import_node_crypto4.createHash)("sha256").update(JSON.stringify([this.sdk.root, this.sdk.version, tools.generator, process.platform, process.arch, this.project.preview])).digest("hex").slice(0, 12);
    return this.buildDir = path8.join(baseBuild, "native-" + key), await fs7.mkdir(this.buildDir, { recursive: !0 }), await this.startHttpServer(), openUrlInBrowser(this.url), this.scheduleRebuild(!0), { projectRoot: this.project.root, url: this.url, file: this.file, fn: this.fn };
  }
  updateTarget(file, fn) {
    this.file = file, this.fn = fn, this.customCall = void 0, this.broadcast({
      type: "target",
      name: fn.name,
      call: fn.call,
      defaultCall: fn.call,
      expand: fn.needsInput,
      clear: !0
    }), this.scheduleRebuild(!0);
  }
  async onFileSaved(savedFile, text) {
    if (!this.disposed && isPathInside(this.project.root, savedFile) && !/[\\/](?:build|\.huxerui|dist|node_modules)[\\/]/.test(savedFile)) {
      if (path8.resolve(savedFile) === path8.resolve(this.file)) {
        let content = text ?? await fs7.readFile(savedFile, "utf8").catch(() => ""), updated = matchPreviewFunction(parsePreviewFunctions(content), this.fn);
        updated && (this.fn = updated, this.customCall || this.broadcast({
          type: "target",
          name: updated.name,
          call: updated.call,
          defaultCall: updated.call,
          expand: updated.needsInput,
          clear: !1
        }));
      }
      this.scheduleRebuild(!1);
    }
  }
  startHttpServer() {
    return new Promise((resolve10, reject) => {
      let server = this.server = http2.createServer((req, res) => {
        let reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
        if (reqUrl.pathname === "/" && reqUrl.searchParams.get("token") === this.token) {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }), res.end(renderPreviewHtml(this.token, this.fn.name));
          return;
        }
        res.writeHead(403, { "Content-Type": "text/plain" }), res.end("Forbidden");
      });
      server.on("upgrade", (req, socket) => {
        let reqUrl = new URL(req.url ?? "/", "http://127.0.0.1"), key = req.headers["sec-websocket-key"];
        if (reqUrl.pathname !== "/ws" || reqUrl.searchParams.get("token") !== this.token || typeof key != "string") {
          socket.destroy();
          return;
        }
        let accept = (0, import_node_crypto4.createHash)("sha1").update(key + WS_GUID).digest("base64");
        socket.write(
          `HTTP/1.1 101 Switching Protocols\r
Upgrade: websocket\r
Connection: Upgrade\r
Sec-WebSocket-Accept: ${accept}\r
\r
`
        );
        let client = new WsClient(
          socket,
          (text) => this.onClientMessage(text),
          () => {
            this.clients.delete(client);
          }
        );
        this.clients.add(client), client.sendText(JSON.stringify({
          type: "target",
          name: this.fn.name,
          call: this.customCall ?? this.fn.call,
          defaultCall: this.fn.call,
          expand: this.fn.needsInput || !!this.customCall,
          clear: !1
        })), client.sendText(JSON.stringify({
          type: "status",
          message: this.building ? "Building preview\u2026" : "Preview ready",
          sdk: `${this.sdk.version} \xB7 ${this.sdk.root}`
        })), this.lastFrame && client.sendBinary(this.lastFrame.rawPacket);
      }), server.once("error", reject), server.listen(0, "127.0.0.1", () => {
        let addr = server.address();
        if (!addr || typeof addr == "string") {
          reject(new Error("Could not bind Live Preview server port."));
          return;
        }
        this.url = `http://127.0.0.1:${addr.port}/?token=${this.token}`, resolve10();
      });
    });
  }
  onClientMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    msg.type === "ack" ? this.runner?.send("ack") : msg.type === "resize" && typeof msg.width == "number" && typeof msg.height == "number" && typeof msg.scale == "number" ? (this.resizeCommand = `resize ${Math.round(msg.width)} ${Math.round(msg.height)} ${msg.scale}`, this.runner?.send(this.resizeCommand)) : msg.type === "input" && typeof msg.line == "string" ? this.runner?.send(msg.line) : msg.type === "call" && typeof msg.call == "string" ? (this.customCall = msg.call.trim() || void 0, this.scheduleRebuild(!0)) : msg.type === "refresh" ? this.scheduleRebuild(!0) : msg.type === "stop" && this.dispose();
  }
  broadcast(payload) {
    let serialized = JSON.stringify(payload);
    for (let client of this.clients)
      client.sendText(serialized);
  }
  broadcastFrame(frame) {
    this.lastFrame = frame;
    for (let client of this.clients)
      client.sendBinary(frame.rawPacket);
  }
  async scheduleRebuild(forceRestart) {
    if (!this.disposed) {
      if (this.building) {
        this.pendingRebuild = !0;
        return;
      }
      this.building = !0;
      try {
        await this.rebuildOnce(forceRestart);
      } finally {
        this.building = !1, this.pendingRebuild && !this.disposed && (this.pendingRebuild = !1, this.scheduleRebuild(!1));
      }
    }
  }
  async rebuildOnce(forceRestart) {
    let call = this.customCall ?? this.fn.call;
    if (!this.customCall && this.fn.needsInput) {
      this.broadcast({
        type: "status",
        message: "Complete Sample call and press Apply to render.",
        sdk: `${this.sdk.version} \xB7 ${this.sdk.root}`,
        clearError: !0
      });
      return;
    }
    this.buildController?.abort();
    let signal = (this.buildController = new AbortController()).signal, directory = this.buildDir, cwd = this.project.preview ?? this.project.root, owner = isPathInside(cwd, this.file) ? cwd : this.project.root, selected = this.file.replaceAll("\\", "/"), hook = path8.join(this.templatesDir, "preview.cmake").replaceAll("\\", "/");
    this.broadcast({
      type: "status",
      message: `Building ${this.fn.name}\u2026`,
      sdk: `${this.sdk.version} \xB7 ${this.sdk.root}`
    });
    try {
      let sampleFile = path8.join(directory, "sample.inc"), sampleContent = `#include <huxerui/huxerui.h>
namespace huxerui_zed_preview {
huxerui::View Render() {
  return (
    ${call}
  );
}
}
`;
      await fs7.readFile(sampleFile, "utf8").catch(() => "") !== sampleContent && await fs7.writeFile(sampleFile, sampleContent, "utf8");
      let tools = await findPreviewToolchain(this.sdk);
      if (this.configuredFile !== selected) {
        let cfg = await runProcess(
          tools.cmake,
          [
            "-S",
            cwd,
            "-B",
            directory,
            "-G",
            tools.generator,
            "-DCMAKE_BUILD_TYPE=Debug",
            "-DHUXERUI_PREVIEW_FILE:FILEPATH=" + selected,
            "-DHUXERUI_PREVIEW_OWNER:PATH=" + owner.replaceAll("\\", "/"),
            "-DHUXERUI_HOME=" + this.sdk.root,
            "-DHUXERUI_ENABLE_LTO=OFF",
            "-DCMAKE_EXPORT_COMPILE_COMMANDS=ON",
            "-DCMAKE_PROJECT_INCLUDE:FILEPATH=" + hook
          ],
          cwd,
          tools.env,
          signal
        );
        if (cfg.code !== 0)
          throw this.configuredFile = void 0, new Error(cfg.output.trim() || "CMake configure failed.");
        this.configuredFile = selected;
      }
      let buildArgs = ["--build", directory, "--target", "huxerui_zed_preview"];
      tools.generator !== "NMake Makefiles" && buildArgs.push("--parallel");
      let built = await runProcess(tools.cmake, buildArgs, cwd, tools.env, signal);
      if (built.code !== 0)
        throw this.configuredFile = void 0, new Error(built.output.trim() || "Live Preview compilation failed.");
      let [artifact, resources] = (await fs7.readFile(path8.join(directory, "preview.txt"), "utf8")).split(/\r?\n/);
      if (!artifact || !resources)
        throw new Error("Preview build did not emit preview.txt.");
      let stat7 = await fs7.stat(artifact), fingerprint = `${artifact}:${stat7.size}:${stat7.mtimeMs}:${call}`;
      if (!forceRestart && this.runner && fingerprint === this.lastFingerprint) {
        this.broadcast({ type: "status", message: `Up to date \xB7 ${this.fn.name}`, clearError: !0 });
        return;
      }
      let stageDir = await fs7.mkdtemp(path8.join(directory, "run-")), disposeStage = async () => {
        await fs7.rm(stageDir, { recursive: !0, force: !0, maxRetries: 6, retryDelay: 120 }).catch(() => {
        });
      }, stagedExe = path8.join(stageDir, path8.basename(artifact));
      if (await fs7.copyFile(artifact, stagedExe), await fs7.cp(resources, path8.join(stageDir, "resources"), { recursive: !0 }), process.platform === "win32")
        for (let name of await fs7.readdir(path8.dirname(artifact)))
          /\.dll$/i.test(name) && await fs7.copyFile(path8.join(path8.dirname(artifact), name), path8.join(stageDir, name));
      let nextRunner = new PreviewRunner(
        { directory: stageDir, executable: stagedExe, env: tools.env, dispose: disposeStage },
        this.resizeCommand,
        (frame) => this.broadcastFrame(frame),
        (error) => {
          this.broadcast({ type: "status", message: "Preview process exited", error: error.message });
        },
        (line) => this.log(line)
      ), firstFrame = await nextRunner.firstFrame, previous = this.runner;
      this.runner = nextRunner, this.lastFingerprint = fingerprint, this.broadcastFrame(firstFrame), this.broadcast({
        type: "status",
        message: `Live \xB7 ${this.fn.name}`,
        sdk: `${this.sdk.version} \xB7 ${this.sdk.root}`,
        clearError: !0
      }), previous && await previous.stop();
    } catch (error) {
      if (signal.aborted || this.disposed) return;
      let message = error instanceof Error ? error.message : String(error);
      this.log(`Live Preview build error:
${message}
`), this.broadcast({
        type: "status",
        message: "Build failed (showing last good frame)",
        error: message
      });
    }
  }
  async dispose() {
    if (!this.disposed) {
      this.disposed = !0, this.buildController?.abort();
      for (let client of [...this.clients])
        client.close();
      this.runner && (await this.runner.stop().catch(() => {
      }), this.runner = void 0), this.server && (await new Promise((resolve10) => this.server.close(() => resolve10())), this.server = void 0), this.lockFile && (await fs7.unlink(this.lockFile).catch(() => {
      }), this.lockFile = void 0), await (0, import_promises3.setTimeout)(0), this.onDisposed();
    }
  }
}, PreviewManager = class {
  constructor(log) {
    this.log = log;
  }
  sessions = /* @__PURE__ */ new Map();
  has(projectRoot) {
    return this.sessions.has(path8.resolve(projectRoot));
  }
  async open(project, sdk, file, fn) {
    let key = path8.resolve(project.root), existing = this.sessions.get(key);
    if (existing)
      return existing.updateTarget(file, fn), openUrlInBrowser(existing.url), { projectRoot: project.root, url: existing.url, file, fn };
    let session = new LivePreviewSession(project, sdk, file, fn, this.log, () => {
      this.sessions.get(key) === session && this.sessions.delete(key);
    });
    this.sessions.set(key, session);
    try {
      return await session.start();
    } catch (error) {
      throw this.sessions.delete(key), await session.dispose(), error;
    }
  }
  async onFileSaved(filePath, text) {
    await Promise.all([...this.sessions.values()].map((session) => session.onFileSaved(filePath, text)));
  }
  async stop(projectRoot) {
    if (projectRoot) {
      let session = this.sessions.get(path8.resolve(projectRoot));
      session && await session.dispose();
      return;
    }
    await Promise.all([...this.sessions.values()].map((session) => session.dispose()));
  }
};

// src/editor/resources.ts
var fs8 = __toESM(require("node:fs/promises")), path9 = __toESM(require("node:path"));
var cppKeywords = new Set("alignas alignof and and_eq asm atomic_cancel atomic_commit atomic_noexcept auto bitand bitor bool break case catch char char8_t char16_t char32_t class compl concept const consteval constexpr constinit const_cast continue co_await co_return co_yield decltype default delete do double dynamic_cast else enum explicit export extern false float for friend goto if inline int long mutable namespace new noexcept not not_eq nullptr operator or or_eq private protected public reflexpr register reinterpret_cast requires return short signed sizeof static static_assert static_cast struct switch synchronized template this thread_local throw true try typedef typeid typename union unsigned using virtual void volatile wchar_t while xor xor_eq".split(" "));
function resourceIdentifier(key) {
  let normalized = key.replace(/[^A-Za-z0-9]+/g, "_"), identifier = !normalized || /^\d/.test(normalized) ? "_" + normalized : normalized;
  return /^_[A-Z]/.test(identifier) || cppKeywords.has(identifier) ? "resource_" + identifier : identifier;
}
async function findCMakeLists(root) {
  let results = [], queue = [root];
  for (; queue.length; ) {
    let dir = queue.shift(), entries = await fs8.readdir(dir, { withFileTypes: !0 }).catch(() => []);
    for (let entry of entries)
      entry.isFile() && entry.name === "CMakeLists.txt" ? results.push(path9.join(dir, entry.name)) : entry.isDirectory() && !isIgnoredDirectoryName(entry.name) && queue.push(path9.join(dir, entry.name));
  }
  return results;
}
async function resourceRoots(project) {
  let roots = /* @__PURE__ */ new Map(), add = (namespace, directory) => {
    let resolved = path9.resolve(directory);
    /^[A-Za-z_]\w*$/.test(namespace) && isSameOrInside(path9.resolve(project.root), resolved) && roots.set(`${namespace}:${resolved}`, { namespace, directory: resolved });
  };
  if (project.buildSystem === "mcpp")
    return add("app", path9.join(project.root, "resources")), [...roots.values()];
  let files = await findCMakeLists(project.root);
  for (let file of files) {
    let dir = path9.dirname(file), cmake = (await fs8.readFile(file, "utf8").catch(() => "")).replace(/^[ \t]*#.*$/gm, "");
    for (let match of cmake.matchAll(/\bRESOURCE_NAMESPACE\s+"?([A-Za-z_]\w*)"?\s*(?=\s|\))/g))
      add(match[1], path9.join(dir, "resources"));
    for (let match of cmake.matchAll(/\bhuxerui_add_resources\s*\(([^)]*)\)/gi)) {
      let namespace = /\bNAMESPACE\s+"?([A-Za-z_]\w*)/.exec(match[1])?.[1], location = /\bROOT\s+(?:"([^"]+)"|(\S+))/.exec(match[1]);
      if (!namespace || !location) continue;
      let rawDir = (location[1] ?? location[2]).replace(/^\$\{CMAKE_CURRENT_(?:SOURCE|LIST)_DIR\}\//, "");
      rawDir.includes("$") || add(namespace, path9.isAbsolute(rawDir) ? rawDir : path9.join(dir, rawDir));
    }
  }
  return [...roots.values()];
}
async function readResources({ namespace, directory }) {
  let entries = [], stringsFile = path9.join(directory, "strings", "default.properties"), stringsUri = pathToFileUri(stringsFile), data = await fs8.readFile(stringsFile, "utf8").catch(() => "");
  for (let [line, text] of data.split(/\r?\n/).entries()) {
    let match = /^([ \t]*)([^#=\s][^=]*?)\s*=\s*(.*?)\s*$/.exec(text);
    if (!match) continue;
    let [, indent, key, raw] = match;
    entries.push({
      namespace,
      kind: "strings",
      identifier: resourceIdentifier(key),
      key,
      value: raw.replace(/^"(.*)"$/, "$1"),
      filePath: stringsFile,
      location: {
        uri: stringsUri,
        range: {
          start: { line, character: indent.length },
          end: { line, character: indent.length + key.length }
        }
      }
    });
  }
  for (let kind of ["images", "raw"]) {
    let base = path9.join(directory, kind), dirs = [base];
    for (; dirs.length; ) {
      let dir = dirs.shift(), files = await fs8.readdir(dir, { withFileTypes: !0 }).catch(() => []);
      for (let entry of files) {
        let fullPath = path9.join(dir, entry.name);
        if (entry.isDirectory()) {
          dirs.push(fullPath);
          continue;
        }
        if (!entry.isFile() || entry.name.startsWith(".")) continue;
        let relative7 = path9.relative(base, fullPath).split(path9.sep).join("/");
        if (kind === "images" && !/\.(?:png|jpe?g|svg)$/i.test(relative7)) continue;
        let stem = kind === "images" ? relative7.replace(/\.[^.]+$/, "") : relative7, scale = kind === "images" ? /@(\d+)x$/.exec(stem) : null, key = scale ? stem.slice(0, scale.index) : stem;
        entries.push({
          namespace,
          kind,
          identifier: resourceIdentifier(key),
          key,
          density: scale ? Number(scale[1]) : 1,
          filePath: fullPath,
          location: {
            uri: pathToFileUri(fullPath),
            range: {
              start: { line: 0, character: 0 },
              end: { line: 0, character: 0 }
            }
          }
        });
      }
    }
  }
  return entries;
}
var ResourceIndex = class {
  cache = /* @__PURE__ */ new Map();
  get(project) {
    let key = path9.resolve(project.root), cached = this.cache.get(key);
    if (cached) return cached;
    let loading = resourceRoots(project).then(async (roots) => {
      let items = (await Promise.all(roots.map(readResources))).flat();
      return items.sort((a, b) => (a.density ?? 1) - (b.density ?? 1) || a.filePath.localeCompare(b.filePath)), { roots, items };
    });
    return this.cache.set(key, loading), loading.catch(() => {
      this.cache.get(key) === loading && this.cache.delete(key);
    }), loading;
  }
  clear(projectRoot) {
    projectRoot ? this.cache.delete(path9.resolve(projectRoot)) : this.cache.clear();
  }
};

// src/editor/lsp.ts
var COMMAND_PREVIEW_VIEW = "huxerui.previewView", COMMAND_STOP_PREVIEW = "huxerui.stopPreview", COMMAND_GENERATE_ZED_CONFIGS = "huxerui.generateZedConfigs", COMMAND_EXPORT_COMPILE_COMMANDS = "huxerui.exportCompileCommands", COMMAND_CREATE_PROJECT_WIZARD = "huxerui.createProjectWizard", COMMAND_INSPECT_IOS_SIGNING = "huxerui.inspectIosSigning", COMMAND_OPEN_IOS_XCODE = "huxerui.openIosXcode";
function matchResources(items, namespace, kind, identifier) {
  return items.filter((item) => (!namespace || item.namespace === namespace) && item.kind === kind && item.identifier === identifier);
}
function resourceMarkdown(item, projectRoot) {
  let parts = [`\`\`\`cpp
${item.namespace}::${item.kind}::${item.identifier}
\`\`\``];
  item.value !== void 0 && parts.push(item.value);
  let relPath = path10.relative(projectRoot, item.filePath).split(path10.sep).join("/");
  return parts.push(`Source: \`${relPath}\``), parts.join(`

`);
}
var HuxerLspServer = class {
  constructor(write) {
    this.write = write;
    this.previews = new PreviewManager((message) => this.logMessage(message));
  }
  workspaceRoots = [];
  projects = [];
  settings = {};
  documents = /* @__PURE__ */ new Map();
  resources = new ResourceIndex();
  previews;
  initialized = !1;
  shutdownRequested = !1;
  async handleMessage(raw) {
    let msg = raw;
    if (!(!msg || typeof msg.method != "string"))
      try {
        if (msg.id !== void 0) {
          let result = await this.handleRequest(msg.method, msg.params ?? {});
          this.write({ jsonrpc: "2.0", id: msg.id, result });
        } else
          await this.handleNotification(msg.method, msg.params ?? {});
      } catch (error) {
        let message = error instanceof Error ? error.message : String(error);
        msg.id !== void 0 ? this.write({ jsonrpc: "2.0", id: msg.id, error: { code: -32603, message } }) : this.logMessage(`Error handling ${msg.method}: ${message}`);
      }
  }
  logMessage(message, type = 3) {
    this.write({
      jsonrpc: "2.0",
      method: "window/logMessage",
      params: { type, message }
    });
  }
  showMessage(message, type = 3) {
    this.write({
      jsonrpc: "2.0",
      method: "window/showMessage",
      params: { type, message }
    });
  }
  async refreshProjects() {
    this.projects = await discoverProjects(this.workspaceRoots), this.resources.clear();
  }
  applySettings(raw) {
    if (!raw || typeof raw != "object") return;
    let obj = raw, candidate = obj.huxerui && typeof obj.huxerui == "object" ? obj.huxerui : obj, next = {};
    typeof candidate.sdk == "string" && candidate.sdk.trim() && (next.sdk = candidate.sdk), typeof candidate.sdkVersion == "string" && candidate.sdkVersion.trim() && (next.sdkVersion = candidate.sdkVersion), Array.isArray(candidate.sdkPaths) && (next.sdkPaths = candidate.sdkPaths.filter((item) => typeof item == "string")), typeof candidate.sourceCheckout == "string" && candidate.sourceCheckout.trim() && (next.sourceCheckout = candidate.sourceCheckout), typeof candidate.sourceCli == "string" && candidate.sourceCli.trim() && (next.sourceCli = candidate.sourceCli), typeof candidate.iosTeam == "string" && candidate.iosTeam.trim() && (next.iosTeam = candidate.iosTeam), typeof candidate.iosSignIdentity == "string" && candidate.iosSignIdentity.trim() && (next.iosSignIdentity = candidate.iosSignIdentity), typeof candidate.iosProvisioningProfile == "string" && candidate.iosProvisioningProfile.trim() && (next.iosProvisioningProfile = candidate.iosProvisioningProfile), isIosPackageFormat(candidate.iosPackageFormat) && (next.iosPackageFormat = candidate.iosPackageFormat), typeof candidate.iosExportOptions == "string" && candidate.iosExportOptions.trim() && (next.iosExportOptions = candidate.iosExportOptions), this.settings = next;
  }
  async handleRequest(method, params) {
    switch (method) {
      case "initialize": {
        let folders = params.workspaceFolders;
        if (Array.isArray(folders) && folders.length)
          this.workspaceRoots = folders.map((folder) => fileUriToPath(folder.uri)).filter((dir) => !!dir);
        else if (typeof params.rootUri == "string") {
          let root = fileUriToPath(params.rootUri);
          root && (this.workspaceRoots = [root]);
        } else typeof params.rootPath == "string" && (this.workspaceRoots = [params.rootPath]);
        return this.applySettings(params.initializationOptions), await this.refreshProjects(), this.initialized = !0, {
          capabilities: {
            textDocumentSync: {
              openClose: !0,
              change: 1,
              // Full document sync
              save: { includeText: !0 }
            },
            completionProvider: {
              triggerCharacters: ["[", ":"]
            },
            hoverProvider: !0,
            definitionProvider: !0,
            codeActionProvider: !0,
            executeCommandProvider: {
              commands: [
                COMMAND_PREVIEW_VIEW,
                COMMAND_STOP_PREVIEW,
                COMMAND_GENERATE_ZED_CONFIGS,
                COMMAND_EXPORT_COMPILE_COMMANDS,
                COMMAND_CREATE_PROJECT_WIZARD,
                COMMAND_INSPECT_IOS_SIGNING,
                COMMAND_OPEN_IOS_XCODE
              ]
            }
          },
          serverInfo: { name: "huxerui-zed-lsp", version: "0.1.0" }
        };
      }
      case "shutdown":
        return this.shutdownRequested = !0, await this.previews.stop(), null;
      case "textDocument/completion":
        return this.onCompletion(params);
      case "textDocument/hover":
        return this.onHover(params);
      case "textDocument/definition":
        return this.onDefinition(params);
      case "textDocument/codeAction":
        return this.onCodeAction(params);
      case "workspace/executeCommand":
        return this.onExecuteCommand(params);
      default:
        return null;
    }
  }
  async handleNotification(method, params) {
    switch (method) {
      case "initialized":
        return;
      case "exit":
        await this.previews.stop(), process.exit(this.shutdownRequested ? 0 : 1);
      case "workspace/didChangeConfiguration":
        this.applySettings(params.settings);
        return;
      case "workspace/didChangeWatchedFiles": {
        let paths = (params.changes ?? []).map((change) => fileUriToPath(change.uri)).filter((p) => !!p);
        paths.some((file) => /(?:CMakeLists\.txt|HuxerUIProject\.cmake|mcpp\.toml|build\.mcpp)$/.test(file)) ? await this.refreshProjects() : paths.some((file) => /[\\/]resources[\\/]/.test(file)) && this.resources.clear(), await Promise.all([...this.documents.values()].map((doc) => this.publishDiagnostics(doc)));
        return;
      }
      case "textDocument/didOpen": {
        let td = params.textDocument, filePath = fileUriToPath(td.uri);
        if (!filePath) return;
        let doc = { uri: td.uri, filePath, text: td.text, version: td.version };
        this.documents.set(td.uri, doc), await this.publishDiagnostics(doc);
        return;
      }
      case "textDocument/didChange": {
        let td = params.textDocument, changes = params.contentChanges, existing = this.documents.get(td.uri);
        if (!existing || !changes?.length) return;
        existing.text = changes[changes.length - 1].text, existing.version = td.version, await this.publishDiagnostics(existing);
        return;
      }
      case "textDocument/didSave": {
        let td = params.textDocument, filePath = fileUriToPath(td.uri);
        if (!filePath) return;
        let text = typeof params.text == "string" ? params.text : this.documents.get(td.uri)?.text;
        /(?:CMakeLists\.txt|HuxerUIProject\.cmake|mcpp\.toml|build\.mcpp)$/.test(filePath) ? await this.refreshProjects() : /[\\/]resources[\\/]/.test(filePath) && this.resources.clear();
        let doc = this.documents.get(td.uri);
        doc && await this.publishDiagnostics(doc), await this.previews.onFileSaved(filePath, text);
        return;
      }
      case "textDocument/didClose": {
        let td = params.textDocument;
        this.documents.delete(td.uri), this.write({
          jsonrpc: "2.0",
          method: "textDocument/publishDiagnostics",
          params: { uri: td.uri, diagnostics: [] }
        });
        return;
      }
    }
  }
  async getDocument(uri) {
    let open = this.documents.get(uri);
    if (open) return open;
    let filePath = fileUriToPath(uri);
    if (!filePath) return;
    let text = await fs9.readFile(filePath, "utf8").catch(() => {
    });
    if (text !== void 0)
      return { uri, filePath, text, version: 0 };
  }
  async onCompletion(params) {
    let td = params.textDocument, position = params.position, doc = await this.getDocument(td.uri);
    if (!doc) return [];
    let project = findOwnerProject(this.projects, doc.filePath);
    if (!project) return [];
    let attr = attributeCompletion(doc.text, position);
    if (attr)
      return [{
        label: attr.label,
        kind: 14,
        // Keyword
        filterText: attr.filterText,
        textEdit: { range: attr.range, newText: attr.insertText }
      }];
    let resCtx = resourceCompletionContext(doc.text, position);
    if (!resCtx) return [];
    let { items } = await this.resources.get(project), seen = /* @__PURE__ */ new Set(), completions = [];
    for (let item of items)
      item.kind === resCtx.kind && (resCtx.namespace && item.namespace !== resCtx.namespace || !item.identifier.startsWith(resCtx.typed) || seen.has(item.identifier) || (seen.add(item.identifier), completions.push({
        label: item.identifier,
        kind: 21,
        // Constant
        detail: item.value ?? item.key,
        documentation: { kind: "markdown", value: resourceMarkdown(item, project.root) },
        textEdit: { range: resCtx.range, newText: item.identifier }
      })));
    return completions;
  }
  async onHover(params) {
    let td = params.textDocument, position = params.position, doc = await this.getDocument(td.uri);
    if (!doc) return null;
    let project = findOwnerProject(this.projects, doc.filePath);
    if (!project) return null;
    let ref = resourceReferenceAt(doc.text, position);
    if (!ref) return null;
    let { items } = await this.resources.get(project), found = matchResources(items, ref.namespace || void 0, ref.kind, ref.identifier);
    return found.length ? {
      range: ref.range,
      contents: { kind: "markdown", value: resourceMarkdown(found[0], project.root) }
    } : null;
  }
  async onDefinition(params) {
    let td = params.textDocument, position = params.position, doc = await this.getDocument(td.uri);
    if (!doc) return null;
    let project = findOwnerProject(this.projects, doc.filePath);
    if (!project) return null;
    let ref = resourceReferenceAt(doc.text, position);
    if (!ref) return null;
    let { items } = await this.resources.get(project), found = matchResources(items, ref.namespace || void 0, ref.kind, ref.identifier);
    if (!found.length) return null;
    let target = found[0].location;
    return [{
      originSelectionRange: ref.range,
      targetUri: target.uri,
      targetRange: target.range,
      targetSelectionRange: target.range
    }];
  }
  async publishDiagnostics(doc) {
    if (!this.initialized) return;
    let project = findOwnerProject(this.projects, doc.filePath);
    if (!project) {
      this.write({
        jsonrpc: "2.0",
        method: "textDocument/publishDiagnostics",
        params: { uri: doc.uri, diagnostics: [] }
      });
      return;
    }
    let { items, roots } = await this.resources.get(project), refs = findAllResourceReferences(doc.text), diagnostics = [];
    for (let ref of refs) {
      if (!ref.namespace || !roots.some((root) => root.namespace === ref.namespace)) continue;
      let found = matchResources(items, ref.namespace, ref.kind, ref.identifier), ambiguous = new Set(found.map((item) => item.key)).size > 1 || new Set(found.map((item) => item.density)).size < found.length;
      (!found.length || ambiguous) && diagnostics.push({
        range: ref.range,
        severity: 2,
        // Warning
        source: "HuxerUI",
        message: `${ambiguous ? "Ambiguous resource " : "Unknown resource "}${ref.fullText}`,
        ...ambiguous ? {
          relatedInformation: found.map((item) => ({
            location: item.location,
            message: item.key
          }))
        } : {}
      });
    }
    this.write({
      jsonrpc: "2.0",
      method: "textDocument/publishDiagnostics",
      params: { uri: doc.uri, diagnostics }
    });
  }
  async onCodeAction(params) {
    let td = params.textDocument, range = params.range, doc = await this.getDocument(td.uri);
    if (!doc) return [];
    let project = findOwnerProject(this.projects, doc.filePath);
    if (!project) return [];
    let actions = [];
    if (project.buildSystem === "cmake" && previewFilePattern.test(doc.filePath)) {
      let cursor = offsetAt(doc.text, range.start), atCursor = parsePreviewFunctions(doc.text).find((fn) => cursor >= fn.start && cursor <= fn.end);
      atCursor && actions.push({
        title: `HuxerUI: Preview ${atCursor.name} in Browser`,
        kind: "source",
        command: {
          title: `Preview ${atCursor.name}`,
          command: COMMAND_PREVIEW_VIEW,
          arguments: [doc.uri, atCursor]
        }
      }), this.previews.has(project.root) && actions.push({
        title: "HuxerUI: Stop Live Preview",
        kind: "source",
        command: {
          title: "Stop Live Preview",
          command: COMMAND_STOP_PREVIEW,
          arguments: [project.root]
        }
      });
    }
    return actions.push({
      title: "HuxerUI: Generate .zed/tasks.json & .zed/debug.json",
      kind: "source",
      command: {
        title: "Generate Zed Tasks & Debug Configs",
        command: COMMAND_GENERATE_ZED_CONFIGS,
        arguments: [project.workspaceRoot]
      }
    }), project.buildSystem === "cmake" && actions.push({
      title: "HuxerUI: Export compile_commands.json for clangd",
      kind: "source",
      command: {
        title: "Export Compilation Database",
        command: COMMAND_EXPORT_COMPILE_COMMANDS,
        arguments: [project.root]
      }
    }), hostTarget === "macos" && project.platforms.includes("ios") && actions.push(
      {
        title: "HuxerUI: Inspect iOS Signing (Teams, Certificates & Profiles)",
        kind: "source",
        command: {
          title: "Inspect iOS Signing",
          command: COMMAND_INSPECT_IOS_SIGNING,
          arguments: [project.root]
        }
      },
      {
        title: "HuxerUI: Open iOS Project in Xcode",
        kind: "source",
        command: {
          title: "Open iOS Project in Xcode",
          command: COMMAND_OPEN_IOS_XCODE,
          arguments: [project.root]
        }
      }
    ), actions.push({
      title: "HuxerUI: Create New Project (Browser Wizard)",
      kind: "source",
      command: {
        title: "Create New HuxerUI Project",
        command: COMMAND_CREATE_PROJECT_WIZARD,
        arguments: [project.workspaceRoot]
      }
    }), actions;
  }
  async onExecuteCommand(params) {
    let command = String(params.command ?? ""), args = params.arguments ?? [];
    if (command === COMMAND_PREVIEW_VIEW) {
      let uri = String(args[0] ?? ""), doc = await this.getDocument(uri);
      if (!doc) throw new Error("Open a C++ file containing a HuxerUI View function first.");
      let project = findOwnerProject(this.projects, doc.filePath);
      if (!project || project.buildSystem !== "cmake")
        throw new Error("Live Preview requires a HuxerUI CMake project.");
      let sdk = await resolveSdk(project.root, this.settings);
      if (!sdk)
        throw new Error("Could not find a HuxerUI SDK (0.6.0+ required for Live Preview). Set HUXERUI_HOME or lsp.huxerui.settings.sdk.");
      let fn = args[1] ?? parsePreviewFunctions(doc.text).find((item) => item.view) ?? parsePreviewFunctions(doc.text)[0];
      if (!fn) throw new Error("No previewable C++ View function found in this file.");
      let info = await this.previews.open(project, sdk, doc.filePath, fn);
      return this.showMessage(`HuxerUI Live Preview opened for ${fn.name}: ${info.url}`), info;
    }
    if (command === COMMAND_STOP_PREVIEW) {
      let projectRoot = typeof args[0] == "string" ? args[0] : void 0;
      return await this.previews.stop(projectRoot), this.showMessage("HuxerUI Live Preview stopped."), { stopped: !0 };
    }
    if (command === COMMAND_GENERATE_ZED_CONFIGS) {
      let workspaceRoot = (typeof args[0] == "string" ? args[0] : this.workspaceRoots[0]) ?? "";
      if (!workspaceRoot) throw new Error("No workspace root available.");
      let projects = this.projects.filter((p) => path10.resolve(p.workspaceRoot) === path10.resolve(workspaceRoot)), sdk = projects[0] ? await resolveSdk(projects[0].root, this.settings) : void 0, result = await writeZedWorkspaceConfigs(
        workspaceRoot,
        projects.length ? projects : this.projects,
        sdk,
        this.settings
      );
      return this.showMessage(`Generated ${result.taskCount} tasks and ${result.debugCount} debug scenarios in .zed/.`), result;
    }
    if (command === COMMAND_INSPECT_IOS_SIGNING) {
      let targetRoot = typeof args[0] == "string" ? args[0] : void 0, project = (targetRoot ? this.projects.find((p) => path10.resolve(p.root) === path10.resolve(targetRoot)) : void 0) ?? this.projects.find((p) => p.platforms.includes("ios")), cwd = project ? project.preview ?? project.root : this.workspaceRoots[0] ?? process.cwd(), sdk = await resolveSdk(project?.root ?? cwd, this.settings);
      if (!sdk) throw new Error("Could not find a HuxerUI SDK.");
      let catalog = await discoverIosSigning(sdk, cwd), effectiveBundleId = await readEffectiveBundleId(cwd) ?? catalog.bundleIdentifier, enriched = effectiveBundleId ? { ...catalog, bundleIdentifier: effectiveBundleId } : catalog, summary = formatIosSigningSummary(enriched);
      return this.logMessage(`iOS signing catalog:
${JSON.stringify(enriched, null, 2)}`), this.showMessage(summary), enriched;
    }
    if (command === COMMAND_OPEN_IOS_XCODE) {
      let targetRoot = typeof args[0] == "string" ? args[0] : void 0, project = (targetRoot ? this.projects.find((p) => path10.resolve(p.root) === path10.resolve(targetRoot)) : void 0) ?? this.projects.find((p) => p.platforms.includes("ios"));
      if (!project || !project.platforms.includes("ios"))
        throw new Error("No HuxerUI iOS project found.");
      let sdk = await resolveSdk(project.root, this.settings);
      if (!sdk) throw new Error("Could not find a HuxerUI SDK.");
      let openArgs = [
        "open",
        "ios",
        ...project.buildSystem === "cmake" ? ["--sdk", sdk.root] : ["--build-system", "mcpp"],
        ...iosSigningArgs(this.settings, { forPackage: !1 })
      ];
      return await sdkCommand(sdk, openArgs, project.preview ?? project.root, 3e4), this.showMessage("Opened iOS project in Xcode."), { opened: !0 };
    }
    if (command === COMMAND_EXPORT_COMPILE_COMMANDS) {
      let targetRoot = typeof args[0] == "string" ? args[0] : void 0, project = (targetRoot ? this.projects.find((p) => path10.resolve(p.root) === path10.resolve(targetRoot)) : void 0) ?? this.projects.find((p) => p.buildSystem === "cmake");
      if (!project) throw new Error("No HuxerUI CMake project found.");
      let result = await exportCompileCommands(project);
      return this.showMessage(`Exported ${result.count} remapped entries to ${result.outputPath}`), result;
    }
    if (command === COMMAND_CREATE_PROJECT_WIZARD) {
      let parent = (typeof args[0] == "string" ? args[0] : this.workspaceRoots[0]) ?? process.cwd(), url = await spawnCreateWizard(process.argv[1], parent, this.settings.sdk);
      return this.showMessage(`Opened HuxerUI Create Project Wizard: ${url}`), { url };
    }
    throw new Error(`Unknown HuxerUI command: ${command}`);
  }
};
function runLspServer() {
  let server = new HuxerLspServer((payload) => {
    process.stdout.write(encodeContentLengthMessage(payload));
  }), reader = new ContentLengthReader((message) => {
    server.handleMessage(message);
  });
  process.stdin.on("data", (chunk) => reader.feed(chunk));
}

// src/create/mcp.ts
var fs10 = __toESM(require("node:fs/promises")), path11 = __toESM(require("node:path"));
var TOOLS = [
  {
    name: "huxerui_create_project",
    description: "Create a new HuxerUI CMake or mcpp application or library project using the installed HuxerUI SDK CLI, and generate .zed/tasks.json and .zed/debug.json. Pass parentDir as the absolute path to the user workspace or desired parent directory.",
    inputSchema: {
      type: "object",
      required: ["name", "parentDir"],
      properties: {
        kind: {
          type: "string",
          enum: ["app", "library"],
          default: "app",
          description: "Whether to create an application or a library (with examples/preview)."
        },
        name: {
          type: "string",
          description: "Project directory and target name (starts with a letter; letters, digits, underscores, hyphens)."
        },
        parentDir: {
          type: "string",
          description: "Absolute path to the parent directory (e.g. the open Zed workspace root) in which to create the project folder."
        },
        buildSystem: {
          type: "string",
          enum: ["cmake", "mcpp"],
          default: "cmake",
          description: "Build system for the new project."
        },
        platforms: {
          type: "array",
          items: { type: "string", enum: [...targets] },
          description: "Target platforms for CMake projects (defaults to all native platforms except web for apps, empty for libraries)."
        },
        projectId: {
          type: "string",
          description: "Optional lowercase reverse-domain project ID for CMake (e.g. com.example.myapp)."
        },
        template: {
          type: "string",
          enum: ["app", "navigation"],
          description: "Optional template for mcpp applications."
        },
        includeAgentSkills: {
          type: "boolean",
          default: !0,
          description: "Include AI agent skills (.agents/skills) in the new project (defaults to true; set false to pass --agent none)."
        },
        sdk: {
          type: "string",
          description: "Optional explicit path to an installed HuxerUI SDK or source checkout."
        }
      }
    }
  },
  {
    name: "huxerui_doctor",
    description: "Diagnose the HuxerUI toolchain environment for a target platform (windows, macos, linux, android, ios, web).",
    inputSchema: {
      type: "object",
      properties: {
        target: {
          type: "string",
          enum: [...targets],
          description: "Target platform to diagnose. Defaults to the current host platform."
        },
        projectDir: {
          type: "string",
          description: "Optional HuxerUI project directory. Defaults to the current workspace directory."
        },
        sdk: {
          type: "string",
          description: "Optional explicit HuxerUI SDK path."
        }
      }
    }
  },
  {
    name: "huxerui_devices",
    description: "List ready Android or iOS devices/simulators discovered by the HuxerUI SDK.",
    inputSchema: {
      type: "object",
      required: ["target"],
      properties: {
        target: {
          type: "string",
          enum: ["android", "ios"],
          description: "Mobile platform to scan."
        },
        projectDir: {
          type: "string",
          description: "Optional HuxerUI project directory."
        },
        sdk: {
          type: "string",
          description: "Optional explicit HuxerUI SDK path."
        }
      }
    }
  },
  {
    name: "huxerui_signing",
    description: "Discover local Apple Developer teams, code-signing certificates, and iOS provisioning profiles via `huxerui signing ios --json` (macOS only).",
    inputSchema: {
      type: "object",
      properties: {
        projectDir: {
          type: "string",
          description: "Optional HuxerUI project directory so profiles are matched against the project bundle identifier."
        },
        sdk: {
          type: "string",
          description: "Optional explicit HuxerUI SDK path."
        }
      }
    }
  },
  {
    name: "huxerui_set_ios_bundle_id",
    description: "Set or clear a local PRODUCT_BUNDLE_IDENTIFIER override in platform/ios/Config/Local.xcconfig (gitignored) to avoid com.example.* collisions on physical iOS devices.",
    inputSchema: {
      type: "object",
      required: ["projectDir", "bundleId"],
      properties: {
        projectDir: {
          type: "string",
          description: "Absolute path to the HuxerUI project directory."
        },
        bundleId: {
          type: "string",
          description: "Reverse-domain Bundle ID (e.g. com.yourname.myapp), or empty string to reset to Base.xcconfig."
        }
      }
    }
  },
  {
    name: "huxerui_generate_zed_configs",
    description: "Discover HuxerUI projects in a workspace and generate/update .zed/tasks.json and .zed/debug.json, optionally embedding iOS signing and packaging flags.",
    inputSchema: {
      type: "object",
      required: ["workspaceDir"],
      properties: {
        workspaceDir: {
          type: "string",
          description: "Absolute path to the workspace root directory."
        },
        sdk: {
          type: "string",
          description: "Optional explicit HuxerUI SDK path."
        },
        iosTeam: {
          type: "string",
          description: "Optional Apple Developer team ID (--team) for generated iOS tasks."
        },
        iosSignIdentity: {
          type: "string",
          description: "Optional iOS signing certificate name or SHA-1 (--sign-identity) for manual signing (requires iosProvisioningProfile)."
        },
        iosProvisioningProfile: {
          type: "string",
          description: "Optional iOS provisioning profile name or UUID (--provisioning-profile) for manual signing."
        },
        iosPackageFormat: {
          type: "string",
          enum: [...iosPackageFormats],
          description: "Optional iOS package format (--format) for the generated device/archive package task."
        },
        iosExportOptions: {
          type: "string",
          description: "Optional ExportOptions.plist path (--export-options) for generated iOS .ipa package tasks."
        }
      }
    }
  }
], HuxerMcpServer = class {
  constructor(defaultCwd, writeLine, env = process.env) {
    this.defaultCwd = defaultCwd;
    this.writeLine = writeLine;
    this.defaultSettings = {
      sdk: env.HUXERUI_ZED_SDK || void 0,
      sdkVersion: env.HUXERUI_ZED_SDK_VERSION || void 0,
      sourceCheckout: env.HUXERUI_ZED_SOURCE_CHECKOUT || void 0,
      sourceCli: env.HUXERUI_ZED_SOURCE_CLI || void 0,
      iosTeam: env.HUXERUI_ZED_IOS_TEAM || void 0,
      iosSignIdentity: env.HUXERUI_ZED_IOS_SIGN_IDENTITY || void 0,
      iosProvisioningProfile: env.HUXERUI_ZED_IOS_PROVISIONING_PROFILE || void 0,
      iosPackageFormat: isIosPackageFormat(env.HUXERUI_ZED_IOS_PACKAGE_FORMAT) ? env.HUXERUI_ZED_IOS_PACKAGE_FORMAT : void 0,
      iosExportOptions: env.HUXERUI_ZED_IOS_EXPORT_OPTIONS || void 0
    }, this.extensionWorkDir = env.HUXERUI_ZED_WORKDIR ? realpathOrSame(env.HUXERUI_ZED_WORKDIR) : void 0;
  }
  defaultSettings;
  extensionWorkDir;
  assertNotExtensionWorkDir(dir, label) {
    if (this.extensionWorkDir && isSameOrInside(this.extensionWorkDir, realpathOrSame(dir)))
      throw new Error(
        `Refusing to use Zed extension internal work directory (${dir}) as ${label}. Pass the user's workspace absolute path.`
      );
  }
  async handleMessage(raw) {
    let req = raw;
    if (!(!req || typeof req.method != "string") && !(req.id === void 0 || req.id === null))
      try {
        let result = await this.handleRequest(req.method, req.params ?? {});
        this.writeLine({ jsonrpc: "2.0", id: req.id, result });
      } catch (error) {
        let message = error instanceof Error ? error.message : String(error);
        this.writeLine({
          jsonrpc: "2.0",
          id: req.id,
          error: { code: -32603, message }
        });
      }
  }
  async handleRequest(method, params) {
    switch (method) {
      case "initialize":
        return {
          protocolVersion: typeof params.protocolVersion == "string" ? params.protocolVersion : "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "huxerui-zed-mcp", version: "0.1.0" }
        };
      case "ping":
        return {};
      case "tools/list":
        return { tools: TOOLS };
      case "tools/call":
        return this.callTool(String(params.name ?? ""), params.arguments ?? {});
      default:
        throw new Error(`Unsupported MCP method: ${method}`);
    }
  }
  async callTool(name, args) {
    try {
      let settings = {
        ...this.defaultSettings,
        ...typeof args.sdk == "string" && args.sdk ? { sdk: args.sdk } : {}
      };
      if (name === "huxerui_create_project") {
        let projectName = String(args.name ?? "").trim(), rawParent = typeof args.parentDir == "string" ? args.parentDir.trim() : "";
        if (!rawParent || !path11.isAbsolute(rawParent))
          throw new Error("Specify parentDir as an absolute directory path (for example, the open Zed workspace root).");
        let parentDir = path11.resolve(rawParent);
        this.assertNotExtensionWorkDir(parentDir, "parentDir");
        let kind = args.kind === "library" ? "library" : "app", buildSystem = args.buildSystem === "mcpp" ? "mcpp" : "cmake", platforms = Array.isArray(args.platforms) ? args.platforms.filter(isTarget) : void 0, created = await createProject(
          {
            kind,
            name: projectName,
            parent: parentDir,
            buildSystem,
            platforms,
            projectId: typeof args.projectId == "string" ? args.projectId : void 0,
            template: args.template === "navigation" ? "navigation" : args.template === "app" ? "app" : void 0,
            includeAgentSkills: typeof args.includeAgentSkills == "boolean" ? args.includeAgentSkills : !0
          },
          settings
        );
        return {
          content: [{
            type: "text",
            text: JSON.stringify(created, null, 2)
          }]
        };
      }
      if (name === "huxerui_doctor") {
        let projectDir = typeof args.projectDir == "string" && args.projectDir.trim() ? path11.resolve(args.projectDir) : this.defaultCwd, target = isTarget(args.target) ? args.target : hostTarget ?? "macos", sdk = await resolveSdk(projectDir, settings);
        if (!sdk) throw new Error("Could not find a HuxerUI SDK (0.5.0+).");
        return { content: [{ type: "text", text: (await sdkCommand(sdk, ["doctor", target, "--sdk", sdk.root], projectDir, 6e4)).trim() || "Doctor completed with no output." }] };
      }
      if (name === "huxerui_devices") {
        let projectDir = typeof args.projectDir == "string" && args.projectDir.trim() ? path11.resolve(args.projectDir) : this.defaultCwd;
        if (!isMobile(args.target)) throw new Error('Specify target as "android" or "ios".');
        let sdk = await resolveSdk(projectDir, settings);
        if (!sdk) throw new Error("Could not find a HuxerUI SDK (0.5.0+).");
        let devices = await readyDevices(sdk, projectDir, args.target);
        return { content: [{ type: "text", text: JSON.stringify(devices, null, 2) }] };
      }
      if (name === "huxerui_signing") {
        let projectDir = typeof args.projectDir == "string" && args.projectDir.trim() ? path11.resolve(args.projectDir) : this.defaultCwd, projects = await discoverProjects([projectDir]).catch(() => []), targetProject = projects.find((p) => p.platforms.includes("ios")) ?? projects[0], appDir = targetProject ? targetProject.preview ?? targetProject.root : projectDir, sdk = await resolveSdk(targetProject?.root ?? projectDir, settings);
        if (!sdk) throw new Error("Could not find a HuxerUI SDK.");
        let catalog = await discoverIosSigning(sdk, appDir), effectiveBundleId = await readEffectiveBundleId(appDir) ?? catalog.bundleIdentifier, enriched = effectiveBundleId ? { ...catalog, bundleIdentifier: effectiveBundleId } : catalog, payload = isPlaceholderBundleId(effectiveBundleId) ? {
          ...enriched,
          placeholderBundleId: !0,
          suggestedBundleId: suggestUniqueBundleId(effectiveBundleId, catalog.teams[0]?.id)
        } : enriched;
        return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
      }
      if (name === "huxerui_set_ios_bundle_id") {
        let rawDir = typeof args.projectDir == "string" ? args.projectDir.trim() : "";
        if (!rawDir || !path11.isAbsolute(rawDir))
          throw new Error("Specify projectDir as an absolute directory path.");
        if (typeof args.bundleId != "string")
          throw new Error("Specify bundleId as a string (or an empty string to reset Local.xcconfig).");
        let projectDir = path11.resolve(rawDir);
        this.assertNotExtensionWorkDir(projectDir, "projectDir");
        let projects = await discoverProjects([projectDir]).catch(() => []), targetProject = projects.find((p) => p.platforms.includes("ios")) ?? projects[0], appDir = targetProject ? targetProject.preview ?? targetProject.root : projectDir, iosDir = path11.join(appDir, "platform", "ios");
        if (!await fs10.stat(iosDir).then((stat7) => stat7.isDirectory()).catch(() => !1))
          throw new Error(`No iOS platform directory found under ${appDir}.`);
        let rawBundleId = args.bundleId.trim(), baseBundleId = await readBaseBundleId(appDir), toWrite = rawBundleId && rawBundleId !== baseBundleId ? rawBundleId : "", xcconfigPath = await writeLocalBundleId(appDir, toWrite);
        return {
          content: [{
            type: "text",
            text: JSON.stringify({ xcconfigPath, bundleId: toWrite || null }, null, 2)
          }]
        };
      }
      if (name === "huxerui_generate_zed_configs") {
        let rawWorkspace = typeof args.workspaceDir == "string" ? args.workspaceDir.trim() : "";
        if (!rawWorkspace || !path11.isAbsolute(rawWorkspace))
          throw new Error("Specify workspaceDir as an absolute workspace path.");
        let workspaceDir = path11.resolve(rawWorkspace);
        this.assertNotExtensionWorkDir(workspaceDir, "workspaceDir");
        let projects = await discoverProjects([workspaceDir]);
        if (!projects.length)
          throw new Error(`No HuxerUI projects found under ${workspaceDir}.`);
        let iosPackageFormatOverride;
        if (args.iosPackageFormat !== void 0) {
          if (typeof args.iosPackageFormat != "string")
            throw new Error("iosPackageFormat must be a string.");
          let trimmedFormat = args.iosPackageFormat.trim();
          if (!trimmedFormat)
            iosPackageFormatOverride = { iosPackageFormat: void 0 };
          else if (isIosPackageFormat(trimmedFormat))
            iosPackageFormatOverride = { iosPackageFormat: trimmedFormat };
          else
            throw new Error(`Unsupported iosPackageFormat "${trimmedFormat}".`);
        }
        let taskSettings = {
          ...settings,
          ...typeof args.iosTeam == "string" ? { iosTeam: args.iosTeam.trim() || void 0 } : {},
          ...typeof args.iosSignIdentity == "string" ? { iosSignIdentity: args.iosSignIdentity.trim() || void 0 } : {},
          ...typeof args.iosProvisioningProfile == "string" ? { iosProvisioningProfile: args.iosProvisioningProfile.trim() || void 0 } : {},
          ...iosPackageFormatOverride ?? {},
          ...typeof args.iosExportOptions == "string" ? { iosExportOptions: args.iosExportOptions.trim() || void 0 } : {}
        }, sdk = await resolveSdk(projects[0].root, taskSettings), result = await writeZedWorkspaceConfigs(workspaceDir, projects, sdk, taskSettings);
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
      }
      throw new Error(`Unknown HuxerUI MCP tool: ${name}`);
    } catch (error) {
      return {
        isError: !0,
        content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }]
      };
    }
  }
};
function runMcpServer(defaultCwd) {
  let server = new HuxerMcpServer(defaultCwd, (payload) => {
    process.stdout.write(JSON.stringify(payload) + `
`);
  }), buffer = "";
  process.stdin.setEncoding("utf8"), process.stdin.on("data", (chunk) => {
    for (buffer += chunk; ; ) {
      let nl = buffer.indexOf(`
`);
      if (nl === -1) break;
      let line = buffer.slice(0, nl).trim();
      if (buffer = buffer.slice(nl + 1), !!line && !/^Content-Length:/i.test(line))
        try {
          server.handleMessage(JSON.parse(line));
        } catch {
        }
    }
  });
}

// src/main.ts
function parseFlag(args, flag) {
  let index = args.indexOf(flag);
  return index !== -1 && index + 1 < args.length ? args[index + 1] : void 0;
}
async function runCreateCommand(args) {
  let defaultParent = parseFlag(args, "--parent") ?? process.cwd(), parsed = parseCreateCliArgs(args, defaultParent);
  if (parsed.mode === "wizard") {
    let url = await spawnCreateWizard(process.argv[1], parsed.parent, parsed.sdk);
    process.stdout.write(`Opened HuxerUI Create Project Wizard:
${url}
`);
    return;
  }
  let result = await createProject(
    {
      kind: parsed.kind,
      name: parsed.name,
      parent: parsed.parent,
      buildSystem: parsed.buildSystem,
      platforms: parsed.platforms,
      projectId: parsed.projectId,
      template: parsed.template,
      includeAgentSkills: parsed.includeAgentSkills
    },
    parsed.sdk ? { sdk: parsed.sdk } : {}
  ), lines = [
    `Created HuxerUI ${result.kind} (${result.buildSystem}) at: ${result.root}`,
    `SDK: ${result.sdk}`
  ];
  result.platforms.length && lines.push(`Platforms: ${result.platforms.join(", ")}`), result.tasksPath && lines.push(`Generated Zed tasks: ${result.tasksPath}`), result.debugPath && lines.push(`Generated Zed debug configs: ${result.debugPath}`), result.output && lines.push("", result.output), process.stdout.write(lines.join(`
`) + `
`);
}
var [, , mode, ...rest] = process.argv;
if (mode === "lsp")
  runLspServer();
else if (mode === "dap") {
  let worktree = parseFlag(rest, "--worktree") ?? process.cwd(), adapter = parseFlag(rest, "--adapter");
  runDapServer(worktree, adapter);
} else if (mode === "mcp") {
  let cwd = parseFlag(rest, "--cwd") ?? process.cwd();
  runMcpServer(cwd);
} else if (mode === "create")
  runCreateCommand(rest).catch((err) => {
    process.stderr.write((err instanceof Error ? err.message : String(err)) + `
`), process.exit(1);
  });
else if (mode === "create-wizard") {
  let parent = parseFlag(rest, "--parent") ?? process.cwd(), sdk = parseFlag(rest, "--sdk");
  spawnCreateWizard(process.argv[1], parent, sdk).then((url) => process.stdout.write(`Opened HuxerUI Create Project Wizard:
${url}
`)).catch((err) => {
    process.stderr.write((err instanceof Error ? err.message : String(err)) + `
`), process.exit(1);
  });
} else if (mode === "create-wizard-daemon") {
  let parent = parseFlag(rest, "--parent") ?? process.cwd(), sdk = parseFlag(rest, "--sdk");
  runCreateWizardServer(parent, sdk ? { sdk } : {}).catch((err) => {
    process.stderr.write((err instanceof Error ? err.message : String(err)) + `
`), process.exit(1);
  });
} else
  process.stderr.write(
    `Usage: huxerui-zed-server <lsp|dap|mcp|create|create-wizard> [options]
`
  ), process.exit(1);
