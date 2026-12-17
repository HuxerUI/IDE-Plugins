const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  formatUnavailableDetail,
  parseDeviceOutput,
} = require('../out/deviceFormat');
const {
  extractProjectIdPrefix,
  hasProjectIosSigning,
  iosSigningArguments,
  isExpiredDate,
  isIosFormat,
  isIosIpaFormat,
  isLinuxFormat,
  isPlaceholderBundleId,
  isValidBundleId,
  parseIosSigningCatalog,
  readEffectiveBundleId,
  readLocalBundleId,
  sortIosProfiles,
  suggestUniqueBundleId,
  writeLocalBundleId,
} = require('../out/signing');

test('parseIosSigningCatalog parses teams, certificates, and sorted profiles with expiration', () => {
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
      { sha1: 'B990F8A9209FDF3CDD5F3D71200EF2AE27E2C7A1', name: 'Apple Development: Acme', teamId: '2ZNSKQLPTK', teamName: 'Acme Corp', expires: 'Mar 27 06:58:45 2027 GMT' },
    ],
    profiles: [
      { uuid: 'expired-match', name: 'Old Match', teamId: '2ZNSKQLPTK', teamName: 'Acme Corp', bundleIdPattern: 'com.example.demo', exportMethod: 'development', expires: '2025-01-01T00:00:00Z', xcodeManaged: false, matchesProject: true },
      { uuid: 'valid-other', name: 'Other App', teamId: '7FBWN97Q4S', teamName: 'Personal', bundleIdPattern: 'com.other.*', exportMethod: 'development', expires: '2027-01-01T00:00:00Z', xcodeManaged: true, matchesProject: false },
      { uuid: 'valid-match', name: 'Demo Dev', teamId: '2ZNSKQLPTK', teamName: 'Acme Corp', bundleIdPattern: 'com.example.*', exportMethod: 'development', expires: '2027-03-27T07:09:18Z', xcodeManaged: false, matchesProject: true },
    ],
  }), now);

  assert.equal(catalog.bundleIdentifier, 'com.example.demo');
  assert.equal(catalog.teams.length, 2);
  assert.equal(catalog.teams[1].freeProvisioning, true);
  assert.equal(catalog.certificates.length, 1);
  assert.deepEqual(catalog.profiles.map(p => p.uuid), ['valid-match', 'valid-other', 'expired-match']);
  assert.equal(catalog.profiles[0].expired, false);
  assert.equal(catalog.profiles[2].expired, true);

  assert.deepEqual(
    sortIosProfiles(catalog.profiles, '7FBWN97Q4S').map(p => p.uuid),
    ['valid-match', 'valid-other', 'expired-match'],
  );
  assert.equal(isExpiredDate('2025-01-01T00:00:00Z', now), true);
  assert.equal(isExpiredDate('2027-01-01T00:00:00Z', now), false);
  assert.equal(isExpiredDate(undefined, now), false);
});

test('iosSigningArguments builds and validates Linux and iOS formats and signing flags', () => {
  assert.equal(isLinuxFormat('deb'), true);
  assert.equal(isIosFormat('ad-hoc'), true);
  assert.equal(isIosIpaFormat('app-store'), true);
  assert.equal(isIosIpaFormat('simulator'), false);
  assert.equal(isIosIpaFormat('xcarchive'), false);

  assert.deepEqual(iosSigningArguments({
    action: 'run',
    target: 'ios',
    team: '7FBWN97Q4S',
    signIdentity: '0CB923E224EB6F2BADFDBF11443CED7C35A4256C',
    provisioningProfile: 'cf1a13d7-197f-47ef-a177-cb375f90027a',
  }), [
    '--team', '7FBWN97Q4S',
    '--sign-identity', '0CB923E224EB6F2BADFDBF11443CED7C35A4256C',
    '--provisioning-profile', 'cf1a13d7-197f-47ef-a177-cb375f90027a',
  ]);

  assert.deepEqual(iosSigningArguments({
    action: 'package',
    target: 'ios',
    format: 'ad-hoc',
    team: '2ZNSKQLPTK',
    exportOptions: '/tmp/ExportOptions.plist',
  }), [
    '--format', 'ad-hoc',
    '--team', '2ZNSKQLPTK',
    '--export-options', '/tmp/ExportOptions.plist',
  ]);

  assert.deepEqual(iosSigningArguments({
    action: 'package',
    target: 'ios',
    format: 'simulator',
  }), ['--format', 'simulator']);

  assert.deepEqual(iosSigningArguments({
    action: 'package',
    target: 'linux',
    format: 'rpm',
  }), ['--format', 'rpm']);

  assert.throws(() => iosSigningArguments({
    action: 'package',
    target: 'ios',
    format: 'simulator',
    exportOptions: '/tmp/ExportOptions.plist',
  }), /--export-options/);

  assert.throws(() => iosSigningArguments({
    action: 'package',
    target: 'ios',
    format: 'simulator',
    team: '7FBWN97Q4S',
  }), /Simulator packaging does not accept/);

  assert.throws(() => iosSigningArguments({
    action: 'package',
    target: 'ios',
    format: 'xcarchive',
    exportOptions: '/tmp/ExportOptions.plist',
  }), /--export-options/);

  assert.throws(() => iosSigningArguments({
    action: 'build',
    target: 'android',
    team: '7FBWN97Q4S',
  }), /require ios/);

  assert.throws(() => iosSigningArguments({
    action: 'run',
    target: 'ios',
    team: '7FBWN97Q4S',
    signIdentity: '0CB923E224EB6F2BADFDBF11443CED7C35A4256C',
  }), /manual signing/);

  assert.throws(() => iosSigningArguments({
    action: 'package',
    target: 'ios',
    format: 'deb',
  }), /iOS package format/);
});

test('Local.xcconfig bundle ID read, write, reset, suggestion, and prefix memory', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'huxerui-ios-local-'));
  try {
    const configDir = path.join(dir, 'platform', 'ios', 'Config');
    await fs.mkdir(configDir, { recursive: true });
    await fs.writeFile(path.join(configDir, 'Base.xcconfig'), 'PRODUCT_BUNDLE_IDENTIFIER = com.example.myapp\n', 'utf8');
    await fs.writeFile(path.join(configDir, 'Local.xcconfig'), '// Local\nDEVELOPMENT_TEAM = 7FBWN97Q4S\n', 'utf8');

    assert.equal(await hasProjectIosSigning(dir), true);
    assert.equal(await readEffectiveBundleId(dir), 'com.example.myapp');
    assert.equal(await readLocalBundleId(dir), undefined);
    assert.equal(isPlaceholderBundleId('com.example.myapp'), true);
    assert.equal(isValidBundleId('com.alice.myapp'), true);
    assert.equal(isValidBundleId('invalid id!'), false);
    assert.equal(suggestUniqueBundleId('com.example.myapp', '7FBWN97Q4S', 'Alice'), 'com.alice.myapp');
    assert.equal(suggestUniqueBundleId('com.example.myapp', '7FBWN97Q4S', 'root'), 'com.dev7fbwn97q4s.myapp');
    assert.equal(extractProjectIdPrefix('com.alice.myapp'), 'com.alice');
    assert.equal(extractProjectIdPrefix('com.example.myapp'), undefined);
    assert.equal(extractProjectIdPrefix('com.example.demo.myapp'), undefined);

    await writeLocalBundleId(dir, 'com.alice.myapp');
    assert.equal(await readLocalBundleId(dir), 'com.alice.myapp');
    assert.equal(await readEffectiveBundleId(dir), 'com.alice.myapp');
    const updated = await fs.readFile(path.join(configDir, 'Local.xcconfig'), 'utf8');
    assert.match(updated, /DEVELOPMENT_TEAM = 7FBWN97Q4S/);
    assert.match(updated, /PRODUCT_BUNDLE_IDENTIFIER = com\.alice\.myapp/);

    await writeLocalBundleId(dir, '');
    assert.equal(await readLocalBundleId(dir), undefined);
    assert.equal(await readEffectiveBundleId(dir), 'com.example.myapp');
    assert.match(await fs.readFile(path.join(configDir, 'Local.xcconfig'), 'utf8'), /DEVELOPMENT_TEAM = 7FBWN97Q4S/);

    await assert.rejects(() => writeLocalBundleId(dir, 'bad id'), /reverse-domain/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('parseDeviceOutput sorts unavailable devices and summarizes offline iOS simulators compactly', () => {
  const sample = [
    'Platform ios:',
    '  [offline] C9713E6C-47F9-4FBF-866F-C81B66D0B944 (iPhone 15 Pro — iOS 17.4)',
    '  [offline] 2C13BC72-E89C-4493-A232-75E532A2F26A (iPhone 15 Pro Max — iOS 17.4)',
    '  [ready] 00008130-000C048A1A90001C (iPhone)',
    '  [unavailable] AC622B12-7BDD-5F92-9091-A0673B827C3A (Old iPhone)',
  ].join('\n');
  const parsed = parseDeviceOutput(sample);
  assert.deepEqual(parsed.ready, [{ id: '00008130-000C048A1A90001C', label: 'iPhone' }]);
  assert.equal(parsed.unavailable.length, 3);
  assert.equal(parsed.unavailable[0].state, 'unavailable');
  assert.equal(parsed.unavailable[0].label, 'Old iPhone');
  assert.equal(parsed.unavailable[1].state, 'offline');

  const detail = formatUnavailableDetail(parsed.unavailable, 'ios');
  assert.match(detail, /Unavailable: Old iPhone \(AC622B12-7BDD-5F92-9091-A0673B827C3A\)/);
  assert.match(detail, /2 offline iOS simulators\./);
  assert.doesNotMatch(detail, /C9713E6C-47F9-4FBF-866F-C81B66D0B944/);
});
