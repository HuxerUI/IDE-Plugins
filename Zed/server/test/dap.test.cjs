const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { ContentLengthReader, encodeContentLengthMessage, fnv1a64Hex } = require('../out/testing.cjs');

test('FNV-1a 64-bit hash matches CLI SDK home key', () => {
  assert.equal(fnv1a64Hex(''), 'cbf29ce484222325');
  assert.equal(fnv1a64Hex('foobar'), '85944171f73967e8');
});

test('bundled dist/server.cjs DAP initialize handshake', async () => {
  const serverPath = path.resolve(__dirname, '..', 'dist', 'server.cjs');
  const child = spawn(process.execPath, [serverPath, 'dap', '--worktree', os.tmpdir()], { stdio: ['pipe', 'pipe', 'pipe'] });
  const received = [];
  const got = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('DAP initialize timed out')), 5000);
    const reader = new ContentLengthReader(msg => {
      received.push(msg);
      if (received.some(m => m.type === 'response' && m.command === 'initialize') &&
          received.some(m => m.type === 'event' && m.event === 'initialized')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stdout.on('data', chunk => reader.feed(chunk));
  });

  try {
    child.stdin.write(encodeContentLengthMessage({
      seq: 1,
      type: 'request',
      command: 'initialize',
      arguments: { adapterID: 'huxerui' },
    }));
    await got;
    const initResp = received.find(m => m.type === 'response' && m.command === 'initialize');
    assert.equal(initResp.success, true);
    assert.equal(initResp.body.supportsConfigurationDoneRequest, true);
  } finally {
    child.kill();
  }
});
