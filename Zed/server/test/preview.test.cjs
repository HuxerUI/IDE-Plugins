const assert = require('node:assert/strict');
const test = require('node:test');

const { encodeWsFrame, FrameReader, renderPreviewHtml } = require('../out/testing.cjs');

test('preview FrameReader, WebSocket framing, and HTML asset rendering', () => {
  const reader = new FrameReader();
  const header = Buffer.alloc(16);
  header.writeUInt32LE(2, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(390, 8);
  header.writeUInt32LE(844, 12);
  const pixels = Buffer.alloc(16, 0xaa);
  const frames = [];
  reader.read(Buffer.concat([header, pixels]).subarray(0, 10), f => frames.push(f));
  assert.equal(frames.length, 0);
  reader.read(Buffer.concat([header, pixels]).subarray(10), f => frames.push(f));
  assert.equal(frames.length, 1);
  assert.equal(frames[0].width, 2);
  assert.equal(frames[0].height, 2);
  assert.equal(frames[0].viewportWidth, 390);
  assert.equal(frames[0].viewportHeight, 844);
  assert.equal(frames[0].rawPacket.length, 32);

  const wsFrame = encodeWsFrame(0x1, Buffer.from('hello'));
  assert.equal(wsFrame[0], 0x81);
  assert.equal(wsFrame[1], 5);
  assert.equal(wsFrame.subarray(2).toString('utf8'), 'hello');

  const html = renderPreviewHtml('tok_preview', '::Counter<int>');
  assert.match(html, /::Counter&lt;int&gt;/);
  assert.match(html, /"tok_preview"/);
});
