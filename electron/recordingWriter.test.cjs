const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createRecordingWriter } = require('./recordingWriter.cjs');
const bytes = (...v) => Uint8Array.from(v).buffer;
async function fixture(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cbx-record-'));
  try { await fn(dir); } finally { await fs.rm(dir, { recursive: true, force: true }); }
}
test('recording writer binds session to owner, writes in order and finalizes without partial file', () => fixture(async dir => {
  const writer = createRecordingWriter(); const target = path.join(dir, 'room.webm');
  const opened = await writer.open(target, 3); assert.ok(opened.ok);
  assert.equal((await writer.append(opened.id, 4, bytes(9))).ok, false);
  assert.equal((await writer.finish(opened.id, 4, true)).ok, false);
  assert.equal((await writer.open(path.join(dir,'other.webm'), 3)).ok, false);
  assert.ok((await writer.append(opened.id, 3, bytes(1, 2))).ok);
  assert.ok((await writer.append(opened.id, 3, bytes(3))).ok);
  assert.deepEqual(await writer.finish(opened.id, 3, true), {ok:true,savedName:'room.webm'});
  assert.deepEqual([...await fs.readFile(target)], [1,2,3]); assert.deepEqual(await fs.readdir(dir), ['room.webm']);
}));
test('existing destination and race-created destination are never overwritten', () => fixture(async dir => {
  const writer = createRecordingWriter(); const target = path.join(dir, 'room.webm');
  await fs.writeFile(target, 'old'); assert.equal((await writer.open(target,1)).ok,false);
  await fs.unlink(target); const opened = await writer.open(target,1); assert.ok(opened.ok);
  await writer.append(opened.id,1,bytes(9)); await fs.writeFile(target,'race');
  assert.equal((await writer.finish(opened.id,1,true)).ok,false); assert.equal(await fs.readFile(target,'utf8'),'race');
  assert.ok((await fs.readdir(dir)).some(n=>n.endsWith('.partial')));
}));
test('failed/abandoned recordings keep nonempty partials; empty cancellation removes file', () => fixture(async dir => {
  const writer = createRecordingWriter({maxTotal:3}); const target = path.join(dir,'room.webm');
  let opened = await writer.open(target,1); assert.ok(opened.ok); await writer.finish(opened.id,1,false);
  assert.deepEqual(await fs.readdir(dir), []);
  opened = await writer.open(target,1); await writer.append(opened.id,1,bytes(1,2));
  assert.equal((await writer.append(opened.id,1,bytes(3,4))).ok,false);
  assert.equal((await writer.finish(opened.id,1,true)).ok,false);
  assert.ok((await fs.readdir(dir)).every(n=>n.endsWith('.partial')));
  opened = await writer.open(target,2); await writer.append(opened.id,2,bytes(3)); await writer.abandon(2);
  assert.equal((await fs.readdir(dir)).length,2);
}));
test('invalid suffix and oversized or non-binary data are rejected', () => fixture(async dir => {
  const writer=createRecordingWriter(); assert.equal((await writer.open(path.join(dir,'bad.txt'),1)).ok,false);
  const opened=await writer.open(path.join(dir,'valid.webm'),1);
  assert.equal((await writer.append(opened.id,1,'not binary')).ok,false); await writer.finish(opened.id,1,false);
  assert.deepEqual(await fs.readdir(dir), []);
}));
