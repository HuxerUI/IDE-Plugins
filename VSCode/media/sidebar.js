/* global acquireVsCodeApi */
const vscode = acquireVsCodeApi();
const byId = (id) => document.getElementById(id);
const value = (id) => byId(id).value;
const platformNames = { windows: 'Windows', macos: 'macOS', linux: 'Linux', android: 'Android', ios: 'iOS', web: 'Web' };
const draft = vscode.getState();
let projects = [];
let project;
let creating = draft?.creating;
let sourceSdk = false;
let statusReady = false;
const abiChoicesByProject = new Map();
let deviceChoices = [];
let signingCatalog = { teams: [], certificates: [], profiles: [] };
let signingHelp = '';
let localBundleId = '';
let baseBundleId = '';
let suggestedBundleId = '';
let suggestUserPrefix = '';
let savedProjectIdPrefix = '';
let projectIdManuallyEdited = Boolean(draft?.projectIdManuallyEdited);
let signingPanelToggledByUser = false;
let signingPanelAutoOpenedKey = '';
let request = 0;
let signingRequest = 0;
const busy = new Set();

function updateBusy() {
  for (const button of document.querySelectorAll('[data-action]')) {
    button.disabled = button.dataset.action !== 'stop' && (busy.has(project?.id) || byId('project-sdk').disabled);
  }
}

function sessions() {
  const stop = document.querySelector('[data-action="stop"]');
  stop.hidden = !project?.stops.length;
  stop.textContent = project?.stops.length === 1 ? project.stops[0] : 'Stop…';
  const status = project?.status;
  setStatus('project', status?.message ?? '', status?.error);
  byId('problems').hidden = !status?.error;
  updateBusy();
}

function send(type, data = {}) {
  vscode.postMessage({ type, project: project?.id, area: creating ? 'create' : 'project', ...data });
}

function setStatus(area, message, error = false) {
  const label = byId(area + '-status');
  label.textContent = message;
  label.classList.toggle('error', error);
}

function selectedPlatforms(group) {
  return [...byId(group).querySelectorAll('input:checked')].map((input) => input.value);
}

function kind() {
  return document.querySelector('input[name="kind"]:checked').value;
}

function saveDraft() {
  vscode.setState({
    name: value('name'),
    projectId: value('project-id'),
    projectIdManuallyEdited,
    kind: kind(),
    buildSystem: value('build-system'),
    template: value('template'),
    appPlatforms: selectedPlatforms('platforms'),
    libraryPlatforms: selectedPlatforms('library-platforms'),
    includeAgentSkills: byId('agent-skills').checked,
    creating,
  });
}

function renderCreationOptions() {
  const app = kind() === 'app';
  const cmake = value('build-system') === 'cmake';
  byId('project-id-field').hidden = !cmake;
  byId('project-id').disabled = !cmake;
  const prefix = savedProjectIdPrefix || 'com.example';
  const slug = value('name').toLowerCase().replace(/[^a-z0-9]/g, '');
  byId('project-id').placeholder = prefix + '.' + (slug || (app ? 'myapp' : 'mylibrary'));
  if (cmake && savedProjectIdPrefix && !projectIdManuallyEdited) {
    byId('project-id').value = slug && /^[a-z]/.test(slug) ? savedProjectIdPrefix + '.' + slug : '';
  }
  byId('platform-field').hidden = !app || !cmake;
  byId('library-platform-field').hidden = app || !cmake;
  byId('template-field').hidden = !app || cmake;
  byId('source-note').hidden = cmake || !sourceSdk;
  byId('create').textContent = app ? 'Create App' : 'Create Library';
  byId('name').placeholder = app ? 'MyApp' : 'MyLibrary';
}

function makePlatformOptions(group, platforms, defaults, checked = defaults) {
  byId(group).replaceChildren(...platforms.map((platform) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = platform;
    input.defaultChecked = defaults.includes(platform);
    input.checked = checked.includes(platform);
    label.append(input, platformNames[platform]);
    return label;
  }));
}

function showMode(load = true) {
  byId('create-section').hidden = !creating;
  byId('project-section').hidden = creating || !project;
  byId('back').hidden = !project;
  if (load) {
    renderCreationOptions();
    byId('project-rebuild-cli').hidden = true;
    send('sdkList');
  }
}

function changeMode(next) {
  creating = next;
  showMode();
  saveDraft();
}

function renderProject() {
  const cmake = project?.buildSystem === 'cmake';
  byId('target-field').hidden = !project?.targets.length;
  byId('project-sdk-field').hidden = !cmake && !project?.targets.length;
  byId('project-advanced').hidden = !project?.targets.length;
  byId('mcpp-note').hidden = cmake;
  byId('packaging').hidden = !project?.actions.includes('package');
  if (!project) {
    return;
  }
  const settings = project.settings;
  byId('target').replaceChildren(...project.targets.map((target) => new Option(platformNames[target], target)));
  if (project.targets.includes(settings.target)) {
    byId('target').value = settings.target;
  }
  byId('configuration').value = settings.configuration ?? '';
  byId('format').value = settings.format ?? 'appimage';
  byId('ios-format').value = settings.iosFormat ?? 'development';
  byId('ios-export-options').value = settings.iosExportOptions ?? '';
  byId('clear-export-options').hidden = !settings.iosExportOptions;
  byId('ios-manual-signing').open = Boolean(settings.iosProvisioningProfile);
  byId('optimization').value = settings.optimization ?? '';
  byId('lto').value = settings.lto ?? '';
  byId('configuration-note').hidden = Boolean(settings.configuration);
  const buttons = document.querySelectorAll('[data-action]');
  for (const button of buttons) {
    const action = button.dataset.action;
    button.hidden = !(project.actions.includes(action) ||
      (action === 'debug' && project.debugTargets.length > 0) || (action === 'artifacts' && project.actions.includes('package')) || (action === 'preview' && project.preview) ||
      (action === 'setup' && project.targets.length > 0) || (action === 'openIos' && project.targets.includes('ios')) || action === 'stop');
  }
  updateTargetControls();
  sessions();
}

function isIosIpaFormat(fmt) {
  return fmt !== 'simulator' && fmt !== 'xcarchive';
}

function isPhysicalIosSelected() {
  if (value('target') !== 'ios') return false;
  const selected = value('device');
  if (selected) {
    return deviceChoices.some(d => d.id === selected && d.kind === 'physical');
  }
  return deviceChoices.length === 1 && deviceChoices[0].kind === 'physical';
}

function updateTargetControls() {
  const target = value('target');
  const ios = target === 'ios';
  const iosFmt = value('ios-format');
  byId('device-field').hidden = !mobileTarget();
  byId('ios-signing-field').hidden = !ios;
  byId('format-field').hidden = target !== 'linux';
  byId('ios-format-field').hidden = !ios;
  byId('ios-format-help').hidden = !ios || iosFmt !== 'simulator';
  byId('ios-export-options-field').hidden = !ios || !isIosIpaFormat(iosFmt);
  byId('clear-export-options').hidden = !value('ios-export-options').trim();
  const physical = isPhysicalIosSelected();
  document.querySelector('[data-action="debug"]').hidden = physical || !project?.debugTargets.includes(target);
  const autoOpenKey = (project?.id ?? '') + ':' + (physical ? 'phys' : 'sim') + ':' + (project?.settings.iosProvisioningProfile ? 'man' : 'auto');
  if (ios && (physical || project?.settings.iosProvisioningProfile)) {
    if (!signingPanelToggledByUser || signingPanelAutoOpenedKey !== autoOpenKey) {
      byId('ios-signing-field').open = true;
      signingPanelAutoOpenedKey = autoOpenKey;
    }
  }
  updateIosSigningHelp();
  renderAbi();
}

function renderAbi() {
  const target = value('target');
  const available = abiChoicesByProject.get(project?.id)?.[target] ?? [];
  const physical = isPhysicalIosSelected();
  const choices = physical ? available.filter(abi => abi === 'arm64') : available;
  byId('abi-field').hidden = !choices.length;
  const options = [new Option('Auto', '')];
  if (target === 'android') {
    options.push(new Option('Follow Device', 'device'));
  }
  options.push(...choices.map(abi => new Option(abi, abi)));
  if (choices.length > 1) {
    options.push(new Option(choices.join(' + '), choices.join(',')));
  }
  const select = byId('abi');
  select.replaceChildren(...options);
  const preferred = project?.settings.abiByTarget?.[target] ?? '';
  select.value = options.some(option => option.value === preferred) ? preferred : '';
  updateAbiHelp();
}

function updateAbiHelp() {
  const target = value('target');
  byId('abi-help').textContent = target === 'android' && value('abi') === 'device'
    ? 'Build and Run follow the device. Package uses project defaults.'
    : {
        android: 'Auto follows the device for Run. Build and Package use project defaults.',
        ios: 'Physical devices require arm64. Auto uses the Xcode destination settings.',
        linux: 'Run uses one ABI. Cross-builds use the configured CMake toolchain.',
        macos: 'Universal builds require dependencies for both architectures.',
      }[target] ?? '';
}

function currentPreferences() {
  const target = value('target');
  const ios = target === 'ios';
  return {
    target,
    configuration: value('configuration'),
    format: target === 'linux' ? value('format') : undefined,
    iosFormat: ios ? value('ios-format') : undefined,
    iosTeam: ios && !byId('ios-team').disabled ? value('ios-team') : undefined,
    iosSignIdentity: ios && !byId('ios-provisioning-profile').disabled
      ? (value('ios-provisioning-profile') && !byId('ios-sign-identity').disabled ? value('ios-sign-identity') : '')
      : undefined,
    iosProvisioningProfile: ios && !byId('ios-provisioning-profile').disabled ? value('ios-provisioning-profile') : undefined,
    iosExportOptions: ios ? value('ios-export-options').trim() : undefined,
    optimization: value('optimization'),
    lto: value('lto'),
    abi: byId('abi-field').hidden ? undefined : value('abi'),
    device: byId('device').disabled ? project?.settings.devices?.[target] : value('device'),
  };
}

function savePreferences(targetChanged = false) {
  if (!project) {
    return;
  }
  const values = currentPreferences();
  if (targetChanged) {
    delete values.device;
    delete values.abi;
    delete values.format;
    delete values.iosFormat;
    delete values.iosTeam;
    delete values.iosSignIdentity;
    delete values.iosProvisioningProfile;
    delete values.iosExportOptions;
  }
  const devices = { ...project.settings.devices };
  const abiByTarget = { ...project.settings.abiByTarget };
  if (typeof values.device === 'string' && mobileTarget()) {
    devices[values.target] = values.device;
  }
  if (typeof values.abi === 'string') {
    abiByTarget[values.target] = values.abi;
  }
  const defined = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined));
  project.settings = { ...project.settings, ...defined, devices, abiByTarget };
  send('preferences', values);
}

function mobileTarget() {
  const target = value('target');
  return target === 'android' || target === 'ios';
}

function refreshDevices() {
  deviceChoices = [];
  const mobile = mobileTarget();
  request++;
  byId('device-field').hidden = !mobile;
  if (mobile) {
    byId('device').replaceChildren(new Option('Loading devices…', ''));
    byId('device').disabled = true;
    byId('device-help').hidden = true;
    byId('device-unavailable').hidden = true;
    byId('device-unavailable').open = false;
    send('devices', { target: value('target'), request });
  }
  renderAbi();
}

function shortDate(iso) {
  return typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : '';
}

function isPlaceholderBundleId(id) {
  const lower = String(id ?? '').trim().toLowerCase();
  return lower.startsWith('com.example.') || lower.startsWith('org.example.');
}

function computeSuggestedBundleId(currentBundleId, teamId) {
  let suffix = 'myapp';
  const trimmed = String(currentBundleId ?? '').trim();
  if (trimmed) {
    const dot = trimmed.lastIndexOf('.');
    const tail = (dot >= 0 ? trimmed.slice(dot + 1) : trimmed).toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (tail && /^[a-z]/.test(tail)) suffix = tail;
  }
  if (suggestUserPrefix) {
    return suggestUserPrefix + '.' + suffix;
  }
  const team = String(teamId ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (team) {
    return 'com.dev' + team + '.' + suffix;
  }
  return suggestedBundleId || ('com.local.' + suffix);
}

function updateBundleIdControls() {
  const input = byId('ios-bundle-id');
  const current = input.value.trim();
  const committed = localBundleId || signingCatalog.bundleIdentifier || baseBundleId || '';
  const team = byId('ios-team').disabled ? project?.settings.iosTeam : value('ios-team');
  const suggestion = computeSuggestedBundleId(current || committed, team);
  suggestedBundleId = suggestion;
  const dirty = Boolean(current) && current !== committed;
  byId('save-bundle-id').hidden = input.disabled || !dirty;
  byId('suggest-bundle-id').hidden = input.disabled || !suggestion || !isPlaceholderBundleId(current);
  byId('suggest-bundle-id').title = suggestion ? 'Set to ' + suggestion + ' in Local.xcconfig' : '';
  byId('reset-bundle-id').hidden = input.disabled || !localBundleId;
}

function updateIosSigningHelp() {
  const helpEl = byId('ios-signing-help');
  const summaryEl = byId('ios-signing-summary');
  if (value('target') !== 'ios') {
    helpEl.hidden = true;
    return;
  }
  const team = byId('ios-team').disabled ? project?.settings.iosTeam : value('ios-team');
  const profileId = byId('ios-provisioning-profile').disabled
    ? project?.settings.iosProvisioningProfile : value('ios-provisioning-profile');
  const profile = signingCatalog.profiles.find(p => p.uuid === profileId || p.name === profileId);
  const effectiveBundleId = value('ios-bundle-id').trim() || localBundleId || signingCatalog.bundleIdentifier || baseBundleId;

  if (profileId) {
    summaryEl.textContent = 'iOS signing · Manual' + (profile?.name ? ' (' + profile.name + ')' : '');
  } else if (team) {
    summaryEl.textContent = 'iOS signing · ' + team + ' (Auto)';
  } else {
    summaryEl.textContent = 'iOS signing · Project default';
  }

  const notes = [];
  let hasWarning = false;
  if (profileId) {
    const inferred = !team && profile?.teamId ? ' · Team ' + profile.teamId : '';
    notes.push('Manual signing' + inferred);
    if (profile?.expired) {
      hasWarning = true;
      const date = shortDate(profile.expires);
      notes.push('Warning: selected provisioning profile expired' + (date ? ' on ' + date : '') + '.');
    } else if (effectiveBundleId && profile && profile.matchesProject === false) {
      hasWarning = true;
      notes.push('Warning: profile bundle ID (' + profile.bundleIdPattern + ') does not match ' + effectiveBundleId + '.');
    }
  } else {
    if (team) {
      notes.push('Automatic signing (Xcode manages certificate & profile)');
    } else {
      if (isPhysicalIosSelected()) {
        notes.push('Select a signing team or profile to build for a physical iOS device.');
      }
    }
    if (isPlaceholderBundleId(effectiveBundleId)) {
      hasWarning = true;
      notes.push('Bundle ID "' + effectiveBundleId + '" is usually taken on Apple Developer Portal. Click Suggest or edit it above (saved to Local.xcconfig).');
    }
  }
  if (signingHelp) {
    notes.push(signingHelp);
  }
  helpEl.textContent = notes.join('\n');
  helpEl.classList.toggle('error', hasWarning);
  helpEl.hidden = !notes.length;
  updateBundleIdControls();
}

function renderSigningOptions() {
  const settings = project?.settings ?? {};
  const savedTeam = settings.iosTeam ?? '';
  const savedCert = settings.iosSignIdentity ?? '';
  const savedProfile = settings.iosProvisioningProfile ?? '';

  const teamOptions = [new Option('Project default (Auto)', '', !savedTeam, !savedTeam)];
  for (const team of signingCatalog.teams) {
    const tag = team.freeProvisioning ? 'Personal Team' : team.type;
    const label = [team.id, team.name, tag ? '[' + tag + ']' : ''].filter(Boolean).join(' · ');
    const opt = new Option(label, team.id, false, team.id === savedTeam);
    opt.title = label;
    teamOptions.push(opt);
  }
  if (savedTeam && !signingCatalog.teams.some(t => t.id === savedTeam)) {
    teamOptions.splice(1, 0, new Option(savedTeam + ' (saved)', savedTeam, false, true));
  }
  byId('ios-team').replaceChildren(...teamOptions);
  byId('ios-team').disabled = false;

  renderSigningDetails(savedTeam, savedCert, savedProfile);
  updateIosSigningHelp();
}

function renderSigningCertificates(selectedTeam, selectedProfile, savedCert) {
  const select = byId('ios-sign-identity');
  if (!selectedProfile) {
    select.replaceChildren(new Option('Managed by Xcode (Automatic)', '', true, true));
    select.disabled = true;
    return;
  }
  const profileTeam = selectedTeam || signingCatalog.profiles.find(
    p => p.uuid === selectedProfile || p.name === selectedProfile,
  )?.teamId || '';
  const certs = profileTeam
    ? signingCatalog.certificates.filter(c => !c.teamId || c.teamId === profileTeam || c.sha1 === savedCert || c.name === savedCert)
    : signingCatalog.certificates;
  const certOptions = [new Option('Automatic', '', !savedCert, !savedCert)];
  for (const cert of certs) {
    const label = cert.name + (cert.teamId ? ' (' + cert.teamId + ')' : '');
    const opt = new Option(label, cert.sha1, false, cert.sha1 === savedCert || cert.name === savedCert);
    opt.title = [cert.name, cert.sha1, cert.expires ? 'Expires ' + cert.expires : ''].filter(Boolean).join('\n');
    certOptions.push(opt);
  }
  if (savedCert && !certOptions.some(o => o.selected)) {
    certOptions.splice(1, 0, new Option(savedCert + ' (saved)', savedCert, false, true));
  }
  select.replaceChildren(...certOptions);
  select.disabled = false;
}

function renderSigningDetails(selectedTeam, savedCert, savedProfile) {
  const profiles = selectedTeam
    ? signingCatalog.profiles.filter(p => !p.teamId || p.teamId === selectedTeam || p.uuid === savedProfile || p.name === savedProfile)
    : signingCatalog.profiles;
  const profileOptions = [new Option('Automatic (Xcode managed)', '', !savedProfile, !savedProfile)];
  for (const profile of profiles) {
    const expDate = profile.expired ? shortDate(profile.expires) : '';
    const expiredTag = profile.expired ? (expDate ? 'expired ' + expDate : 'expired') : '';
    const tags = [profile.exportMethod, profile.matchesProject ? 'matches' : '', expiredTag].filter(Boolean);
    const label = profile.name + (tags.length ? ' [' + tags.join(', ') + ']' : '') +
      (profile.bundleIdPattern ? ' · ' + profile.bundleIdPattern : '');
    const selected = profile.uuid === savedProfile || profile.name === savedProfile;
    const opt = new Option(label, profile.uuid, false, selected);
    if (profile.expired && !selected) {
      opt.disabled = true;
    }
    opt.title = [profile.name, profile.uuid, profile.bundleIdPattern, profile.teamId ? 'Team ' + profile.teamId : '',
      profile.expires ? 'Expires ' + profile.expires : ''].filter(Boolean).join('\n');
    profileOptions.push(opt);
  }
  if (savedProfile && !profileOptions.some(o => o.selected)) {
    profileOptions.splice(1, 0, new Option(savedProfile + ' (saved)', savedProfile, false, true));
  }
  byId('ios-provisioning-profile').replaceChildren(...profileOptions);
  byId('ios-provisioning-profile').disabled = false;

  const activeProfile = value('ios-provisioning-profile');
  renderSigningCertificates(selectedTeam, activeProfile, activeProfile ? savedCert : '');
}

function refreshSigning() {
  signingCatalog = { teams: [], certificates: [], profiles: [] };
  signingHelp = '';
  localBundleId = '';
  baseBundleId = '';
  suggestedBundleId = '';
  suggestUserPrefix = '';
  signingRequest++;
  const ios = value('target') === 'ios';
  byId('ios-signing-field').hidden = !ios;
  if (!ios) {
    return;
  }
  byId('ios-bundle-id').value = '';
  byId('ios-bundle-id').disabled = true;
  byId('save-bundle-id').hidden = true;
  byId('suggest-bundle-id').hidden = true;
  byId('reset-bundle-id').hidden = true;
  byId('ios-team').replaceChildren(new Option('Loading teams…', ''));
  byId('ios-team').disabled = true;
  byId('ios-sign-identity').replaceChildren(new Option('Loading certificates…', ''));
  byId('ios-sign-identity').disabled = true;
  byId('ios-provisioning-profile').replaceChildren(new Option('Loading profiles…', ''));
  byId('ios-provisioning-profile').disabled = true;
  byId('ios-signing-help').hidden = true;
  send('signing', { request: signingRequest });
}

function renderSdk(message) {
  if (message.area === 'project' && message.project !== project?.id) {
    return;
  }
  const select = byId(message.area + '-sdk');
  const options = message.choices.map((choice, index) => {
    const label = choice.root && choice.detail ? choice.label + ' · ' + choice.detail : choice.label;
    const option = new Option(label, String(index));
    option.title = choice.detail ?? choice.label;
    if (choice.root && choice.root === message.current) {
      option.selected = true;
    }
    return option;
  });
  if (!options.some((option) => option.selected)) {
    const active = message.current ? 'Current SDK · ' + message.current : 'Select an SDK…';
    options.unshift(new Option(active, '', true, true));
  }
  select.replaceChildren(...options);
  select.disabled = false;
  if (message.area === 'create') {
    byId('create').disabled = false;
    sourceSdk = message.source;
    renderCreationOptions();
  } else {
    abiChoicesByProject.set(message.project, message.abiChoices);
    renderAbi();
    const rebuild = byId('project-rebuild-cli');
    rebuild.hidden = !message.rebuildSource;
    rebuild.disabled = false;
    byId('stale').hidden = !message.stale;
    updateBusy();
    if (!creating) {
      refreshDevices();
      refreshSigning();
    }
  }
}

window.addEventListener('message', ({ data: message }) => {
  if (message.type === 'state') {
    const previous = project?.id;
    projects = message.projects;
    project = projects.find((item) => item.id === message.project) ?? projects[0];
    creating = message.create || !project || (previous || !statusReady ? creating ?? false : false);
    byId('pin').textContent = message.pinned ? 'Unpin' : 'Pin';
    byId('pin').setAttribute('aria-pressed', String(message.pinned));
    byId('pin').title = message.pinned ? 'Follow the active editor' : 'Keep this project selected';
    const choices = projects.map((item) => {
      const name = item.name + (item.buildSystem === 'mcpp' ? ' · mcpp' : '');
      const option = new Option(name, item.id);
      option.title = item.detail;
      return option;
    });
    byId('project').replaceChildren(...choices);
    byId('project').value = project?.id ?? '';
    byId('parent').value = message.parent ?? '';
    savedProjectIdPrefix = message.projectIdPrefix ?? '';
    byId('trust').hidden = message.trusted;
    byId('create-fields').disabled = !message.trusted;
    byId('project-fields').disabled = !message.trusted;
    if (!statusReady) {
      makePlatformOptions('platforms', message.platforms, message.defaultAppPlatforms, draft?.appPlatforms);
      makePlatformOptions('library-platforms', message.platforms, [], draft?.libraryPlatforms);
    }
    if (previous !== project?.id) {
      signingPanelToggledByUser = false;
      signingPanelAutoOpenedKey = '';
      byId('ios-signing-field').open = false;
    }
    renderProject();
    showMode(!statusReady || previous !== project?.id);
    statusReady = true;
  } else if (message.type === 'reloadSdk') {
    send('sdkList');
  } else if (message.type === 'showCreate') {
    changeMode(true);
    byId('name').focus();
  } else if (message.type === 'idle') {
    busy.delete(message.project);
    updateBusy();
  } else if (message.type === 'sessions') {
    const item = projects.find(p => p.id === message.project);
    if (item) {
      item.stops = message.stops;
      item.status = message.status;
      if (item === project) sessions();
    }
  } else if (message.type === 'sdk') {
    renderSdk(message);
  } else if (message.type === 'parent') {
    byId('parent').value = message.value;
    byId('create-sdk').disabled = true;
    byId('create').disabled = true;
    byId('create-sdk').replaceChildren(new Option('Finding SDKs…', ''));
    send('sdkList');
  } else if (message.type === 'devices' && request === message.request && message.project === project?.id && message.target === value('target')) {
    const { devices, target } = message;
    deviceChoices = devices;
    const last = project.settings.devices?.[target];
    const supported = abiChoicesByProject.get(message.project)?.[target] ?? [];
    const deviceAbi = device => device.abis?.find(abi => supported.includes(abi));
    const options = devices.map(device => {
      const kindTag = target === 'ios'
        ? (device.kind === 'physical' ? 'Device' : device.kind === 'simulator' ? 'Simulator' : '')
        : '';
      return new Option([device.label, kindTag, deviceAbi(device)].filter(Boolean).join(' · '),
        device.id, false, device.id === last);
    });
    const automaticAbi = devices.length === 1 ? deviceAbi(devices[0]) : undefined;
    const automatic = automaticAbi ? 'Auto · ' + automaticAbi : 'Auto';
    options.unshift(new Option(devices.length ? automatic : 'No ready devices', '', !last, !last));
    if (last && !devices.some(device => device.id === last)) {
      options.splice(1, 0, new Option('Selected device is unavailable', last, false, true));
    }
    byId('device').replaceChildren(...options);
    byId('device').disabled = false;
    const unavailable = Array.isArray(message.unavailable) ? message.unavailable : [];
    const unauthorized = unavailable.filter(d => d.state === 'unauthorized');
    const helpLines = [];
    for (const item of unauthorized.slice(0, 3)) {
      helpLines.push('Unauthorized: ' + (item.label || item.id));
    }
    if (unauthorized.length > 3) {
      const extra = unauthorized.length - 3;
      helpLines.push('…and ' + extra + ' more unauthorized ' + (extra === 1 ? 'device' : 'devices'));
    }
    if (!devices.length && message.help) {
      helpLines.push(message.help);
    }
    byId('device-help').textContent = helpLines.join('\n');
    byId('device-help').hidden = !helpLines.length;
    const collapsed = unavailable.filter(d => d.state !== 'unauthorized');
    const unavailableBox = byId('device-unavailable');
    if (collapsed.length) {
      const unavailCount = collapsed.filter(d => d.state !== 'offline').length;
      const offlineCount = collapsed.length - unavailCount;
      const summaryParts = [];
      if (unavailCount) summaryParts.push(unavailCount + ' unavailable');
      if (offlineCount) {
        summaryParts.push(offlineCount + (target === 'ios'
          ? (offlineCount === 1 ? ' offline simulator' : ' offline simulators')
          : ' offline'));
      }
      byId('device-unavailable-summary').textContent = summaryParts.join(' · ');
      const items = collapsed.map(item => {
        const li = document.createElement('li');
        li.title = (item.label && item.label !== item.id ? item.label + '\n' : '') + item.id + ' (' + item.state + ')';
        const name = document.createElement('span');
        name.className = 'device-name';
        name.textContent = item.label || item.id;
        const state = document.createElement('span');
        state.className = 'device-state';
        state.textContent = item.state;
        li.append(name, state);
        return li;
      });
      byId('device-unavailable-list').replaceChildren(...items);
      unavailableBox.open = false;
      unavailableBox.hidden = false;
    } else {
      unavailableBox.open = false;
      unavailableBox.hidden = true;
      byId('device-unavailable-list').replaceChildren();
    }
    updateTargetControls();
  } else if (message.type === 'signing' && (message.force || signingRequest === message.request) && message.project === project?.id && value('target') === 'ios') {
    signingCatalog = message.catalog ?? { teams: [], certificates: [], profiles: [] };
    signingHelp = message.help ?? '';
    localBundleId = message.localBundleId ?? '';
    baseBundleId = message.baseBundleId ?? '';
    suggestedBundleId = message.suggestedBundleId ?? '';
    suggestUserPrefix = message.suggestUserPrefix ?? '';
    byId('ios-bundle-id').disabled = false;
    byId('ios-bundle-id').value = localBundleId || signingCatalog.bundleIdentifier || baseBundleId || '';
    renderSigningOptions();
  } else if (message.type === 'syncSigning' && message.project === project?.id) {
    if (project && message.settings) {
      project.settings = { ...project.settings, ...message.settings };
    }
    if (value('target') === 'ios') {
      renderSigningOptions();
      refreshSigning();
    }
  } else if (message.type === 'exportOptions' && message.project === project?.id) {
    byId('ios-export-options').value = message.value ?? '';
    byId('clear-export-options').hidden = !message.value;
    if (project) {
      project.settings = { ...project.settings, iosExportOptions: message.value || undefined };
    }
  } else if (message.type === 'error') {
    const area = message.area === 'create' ? 'create' : 'project';
    if (area === 'project' && ((message.project && message.project !== project?.id) ||
        (message.target && message.target !== value('target')))) {
      return;
    }
    setStatus(area, message.message, true);
    byId(area + '-sdk').disabled = false;
    if (message.restoreSdk) send('sdkList', { area });
    updateBusy();
    if (area === 'project') {
      byId('project-rebuild-cli').disabled = false;
    }
    byId('create').disabled = false;
    byId('open-existing').hidden = !message.existing;
  } else if (message.type === 'projectStatus' && message.project === project?.id &&
      (!message.target || message.target === value('target'))) {
    setStatus('project', message.message);
    byId('problems').hidden = true;
  } else if (message.type === 'created') {
    byId('create').disabled = false;
    byId('name').value = '';
    byId('project-id').value = '';
    projectIdManuallyEdited = false;
    if (typeof message.projectIdPrefix === 'string') {
      savedProjectIdPrefix = message.projectIdPrefix;
    }
    for (const input of document.querySelectorAll('#platforms input, #library-platforms input')) {
      input.checked = input.defaultChecked;
    }
    byId('agent-skills').checked = byId('agent-skills').defaultChecked;
    setStatus('create', '');
    changeMode(false);
  }
});

if (draft) {
  byId('name').value = draft.name;
  byId('project-id').value = draft.projectId ?? '';
  const type = [...document.querySelectorAll('input[name="kind"]')].find((radio) => radio.value === draft.kind);
  if (type) type.checked = true;
  byId('build-system').value = draft.buildSystem;
  byId('template').value = draft.template;
  if (typeof draft.includeAgentSkills === 'boolean') {
    byId('agent-skills').checked = draft.includeAgentSkills;
  }
}
byId('project-id').addEventListener('input', () => {
  projectIdManuallyEdited = Boolean(value('project-id').trim());
});
byId('create-form').addEventListener('input', () => {
  renderCreationOptions();
  saveDraft();
});
byId('create-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!value('parent')) {
    setStatus('create', 'Choose a parent folder.', true);
    byId('browse').focus();
    return;
  }
  byId('create').disabled = true;
  byId('open-existing').hidden = true;
  setStatus('create', 'Creating project…');
  send('create', {
    name: value('name'), projectId: value('project-id'), kind: kind(), buildSystem: value('build-system'),
    platforms: selectedPlatforms(kind() === 'app' ? 'platforms' : 'library-platforms'),
    template: value('template'),
    includeAgentSkills: byId('agent-skills').checked,
  });
});
byId('browse').addEventListener('click', () => send('browseParent'));
byId('open-existing').addEventListener('click', () => send('openExisting'));
byId('new').addEventListener('click', () => changeMode(true));
byId('back').addEventListener('click', () => changeMode(false));
byId('project').addEventListener('change', () => {
  project = projects.find((item) => item.id === value('project'));
  send('selectProject');
  renderProject();
  showMode();
});
byId('pin').addEventListener('click', () => send('selectProject', { follow: byId('pin').getAttribute('aria-pressed') === 'true' }));
byId('problems').addEventListener('click', () => send('problems'));
for (const area of ['create', 'project']) {
  const select = byId(area + '-sdk');
  select.addEventListener('change', () => {
    if (select.value !== '') {
      select.disabled = true;
      updateBusy();
      if (area === 'create') byId('create').disabled = true;
      if (area === 'project') {
        byId('project-rebuild-cli').disabled = true;
      }
      setStatus(area, '');
      send('sdkSelect', { area, index: Number(select.value) });
    }
  });
}
byId('project-rebuild-cli').addEventListener('click', () => {
  byId('project-rebuild-cli').disabled = true;
  byId('project-sdk').disabled = true;
  updateBusy();
  setStatus('project', 'Rebuilding the source CLI…');
  send('sdkRebuild');
});
byId('target').addEventListener('change', () => {
  savePreferences(true);
  updateTargetControls();
  refreshDevices();
  refreshSigning();
});
for (const id of ['configuration', 'optimization', 'lto', 'device', 'abi', 'format', 'ios-format', 'ios-team', 'ios-sign-identity', 'ios-provisioning-profile', 'ios-export-options']) {
  byId(id).addEventListener('change', () => {
    if (id === 'ios-team') {
      const nextTeam = value('ios-team');
      let profile = byId('ios-provisioning-profile').disabled ? project?.settings.iosProvisioningProfile ?? '' : value('ios-provisioning-profile');
      let cert = byId('ios-sign-identity').disabled ? project?.settings.iosSignIdentity ?? '' : value('ios-sign-identity');
      if (nextTeam && profile) {
        const matched = signingCatalog.profiles.find(p => p.uuid === profile || p.name === profile);
        if (matched?.teamId && matched.teamId !== nextTeam) {
          profile = '';
          cert = '';
        }
      }
      if (nextTeam && cert) {
        const matchedCert = signingCatalog.certificates.find(c => c.sha1 === cert || c.name === cert);
        if (matchedCert?.teamId && matchedCert.teamId !== nextTeam) {
          cert = '';
        }
      }
      renderSigningDetails(nextTeam, cert, profile);
    } else if (id === 'ios-provisioning-profile') {
      const cert = byId('ios-sign-identity').disabled ? '' : value('ios-sign-identity');
      renderSigningCertificates(value('ios-team'), value('ios-provisioning-profile'), cert);
    }
    savePreferences();
    if (id === 'device' || id === 'ios-format' || id === 'ios-export-options') {
      updateTargetControls();
      if (id === 'device') savePreferences();
    } else if (id === 'abi') {
      updateAbiHelp();
    } else if (id === 'ios-team' || id === 'ios-sign-identity' || id === 'ios-provisioning-profile') {
      updateIosSigningHelp();
    }
    byId('configuration-note').hidden = Boolean(value('configuration'));
  });
}
byId('ios-signing-field').addEventListener('toggle', () => {
  if (!byId('ios-signing-field').open) {
    signingPanelToggledByUser = true;
  }
});
byId('ios-export-options').addEventListener('input', () => {
  byId('clear-export-options').hidden = !value('ios-export-options').trim();
});
byId('refresh-devices').addEventListener('click', refreshDevices);
byId('refresh-signing').addEventListener('click', refreshSigning);
function saveIosBundleId(nextValue) {
  send('setIosBundleId', { value: nextValue });
}
byId('ios-bundle-id').addEventListener('input', () => updateIosSigningHelp());
byId('ios-bundle-id').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    saveIosBundleId(value('ios-bundle-id').trim());
  }
});
byId('save-bundle-id').addEventListener('click', () => saveIosBundleId(value('ios-bundle-id').trim()));
byId('suggest-bundle-id').addEventListener('click', () => {
  if (!suggestedBundleId) return;
  byId('ios-bundle-id').value = suggestedBundleId;
  saveIosBundleId(suggestedBundleId);
});
byId('reset-bundle-id').addEventListener('click', () => {
  byId('ios-bundle-id').value = baseBundleId || '';
  saveIosBundleId('');
});
byId('browse-export-options').addEventListener('click', () => send('browseExportOptions'));
byId('clear-export-options').addEventListener('click', () => {
  byId('ios-export-options').value = '';
  byId('clear-export-options').hidden = true;
  savePreferences();
});
for (const button of document.querySelectorAll('[data-action]')) {
  button.addEventListener('click', () => {
    setStatus('project', '');
    if (button.dataset.action !== 'stop') busy.add(project.id);
    updateBusy();
    send('action', { ...currentPreferences(), action: button.dataset.action });
  });
}
send('ready');
