/* global acquireVsCodeApi */
const vscode = acquireVsCodeApi();
const canvas = document.querySelector('canvas');
const context = canvas.getContext('2d');
const editor = document.querySelector('textarea');
const statusText = document.querySelector('output');
const viewport = document.querySelector('main');
const preset = document.querySelector('#preset');
const zoom = document.querySelector('#zoom');
const custom = document.querySelector('span');
const [width, height] = custom.querySelectorAll('input');
const info = document.querySelector('small');
const form = document.querySelector('#call');
const sample = document.querySelector('#sample');
const edit = document.querySelector('#edit');
const saved = vscode.getState();
if (saved) {
  preset.value = saved.preset;
  zoom.value = saved.zoom;
  width.value = saved.width;
  height.value = saved.height;
}
let logicalWidth = 0;
let logicalHeight = 0;
let scale = 1;

window.addEventListener('message', ({ data }) => {
  if (data.type === 'target') {
    if (data.clear) context.clearRect(0, 0, canvas.width, canvas.height);
    if (data.clear || sample.defaultValue !== data.call) {
      sample.defaultValue = sample.value = data.call;
      form.hidden = !data.expand;
      edit.setAttribute('aria-expanded', String(data.expand));
    }
  } else if (data.type === 'status') {
    statusText.textContent = data.message;
    info.textContent = info.title = data.sdk;
  } else if (data.type === 'frame') {
    // Keep the last frame at its original size while the renderer catches up with a panel resize.
    logicalWidth = data.viewportWidth;
    logicalHeight = data.viewportHeight;
    layout();
    if (canvas.width !== data.width) canvas.width = data.width;
    if (canvas.height !== data.height) canvas.height = data.height;
    context.putImageData(new ImageData(new Uint8ClampedArray(data.pixels), data.width, data.height), 0, 0);
    requestAnimationFrame(() => vscode.postMessage({ type: 'ack', id: data.id }));
  }
});

function layout() {
  if (!logicalWidth || !logicalHeight) return;
  scale = zoom.value === 'fit' ? Math.min(1, viewport.clientWidth / logicalWidth, viewport.clientHeight / logicalHeight)
    : Number(zoom.value);
  canvas.style.width = logicalWidth * scale + 'px';
  canvas.style.height = logicalHeight * scale + 'px';
}

function resize() {
  custom.hidden = preset.value !== 'custom';
  const responsive = preset.value === 'auto';
  const factor = Number(zoom.value) || 1;
  const [w, h] = responsive ? [viewport.clientWidth / factor, viewport.clientHeight / factor]
    : custom.hidden ? preset.value.split('x').map(Number) : [width.valueAsNumber, height.valueAsNumber];
  if (!(w >= 1 && h >= 1 && w <= 16384 && h <= 16384) || (!custom.hidden && (!width.validity.valid || !height.validity.valid))) return;
  layout();
  vscode.setState({ preset: preset.value, zoom: zoom.value, width: width.value, height: height.value });
  vscode.postMessage({ type: 'resize', width: Math.round(w), height: Math.round(h), scale: devicePixelRatio * Math.max(1, factor) });
}

function coordinates(event) {
  const rect = canvas.getBoundingClientRect();
  return [(event.clientX - rect.left) / scale, (event.clientY - rect.top) / scale];
}

for (const control of [preset, zoom, width, height]) control.addEventListener('change', resize);
document.querySelector('#refresh').addEventListener('click', () => vscode.postMessage({ type: 'refresh' }));
edit.addEventListener('click', () => {
  form.hidden = !form.hidden;
  edit.setAttribute('aria-expanded', String(!form.hidden));
  if (!form.hidden) sample.focus();
});
form.addEventListener('submit', event => {
  event.preventDefault();
  if (sample.value.trim()) vscode.postMessage({ type: 'call', call: sample.value.trim() });
});
document.querySelector('#reset').addEventListener('click', () => {
  sample.value = sample.defaultValue;
  vscode.postMessage({ type: 'call', call: '' });
});
new ResizeObserver(resize).observe(viewport);

function input(...args) {
  vscode.postMessage({ type: 'input', line: args.join(' ') });
}

function modifiers(event) {
  return event.shiftKey | (event.ctrlKey << 1) | (event.altKey << 2) | (event.metaKey << 3);
}

const devices = { mouse: 0, touch: 1, pen: 2 };
const buttons = [1, 4, 2, 8, 16];
for (const [phase, name] of ['pointerdown', 'pointerup', 'pointermove', 'pointercancel'].entries()) {
  canvas.addEventListener(name, event => {
    event.preventDefault();
    if (name === 'pointerdown') {
      canvas.setPointerCapture(event.pointerId);
      editor.style.left = event.clientX + 'px';
      editor.style.top = event.clientY + 'px';
      editor.focus({ preventScroll: true });
    }
    input('pointer', phase, event.pointerId, ...coordinates(event), devices[event.pointerType] ?? 0,
      buttons[event.button] ?? 0, event.buttons, modifiers(event));
  });
}

canvas.addEventListener('contextmenu', event => event.preventDefault());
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

// Let the browser own IME composition and send the committed UTF-8 text once.
function commit() {
  const lines = editor.value.split(/\r?\n/);
  editor.value = '';
  for (const [index, line] of lines.entries()) {
    if (index) input('key', 0, 'Enter', 0, 0);
    if (line) input('text', line);
  }
}
editor.addEventListener('compositionend', commit);
editor.addEventListener('input', event => {
  if (!event.isComposing) commit();
});

window.addEventListener('resize', resize);
vscode.postMessage({ type: 'ready' });
resize();
