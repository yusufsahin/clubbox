const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRecordingWriter, recordingsDir, MAX_CHUNK_BYTES } = require('./recordingWriter.cjs');
const { isTrustedChannel } = require('./ipcGuard.cjs');

const NAME = 'clubbox-recording-room-a-20261229-1930.webm';
const CHAPTERS = 'clubbox-recording-room-a-20261229-1930.chapters.txt';
const bytes = (text) => new Uint8Array(Buffer.from(text));

function setup(io) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'clubbox-writer-'));
  const dir = path.join(root, 'Clubbox');
  return { root, dir, writer: createRecordingWriter({ dir: () => dir, io }) };
}

test('the folder is created by the first recording only', () => {
  assert.equal(recordingsDir({ userDataOverride: '/tmp/x', music: '/m' }), path.join('/tmp/x', 'recordings'));
  assert.equal(recordingsDir({ music: '/m' }), path.join('/m', 'Clubbox'));
  const { dir, writer } = setup();
  assert.deepEqual(writer.recover(), []);
  assert.equal(fs.existsSync(dir), false);
});

test('chunks go to a .part file that is renamed at the end', () => {
  const { dir, writer } = setup();
  const { id } = writer.start(NAME);
  assert.equal(writer.start(NAME).reason, 'busy');
  assert.equal(writer.append(id, 0, bytes('ab')).ok, true);
  assert.equal(writer.append(id, 1, bytes('cd')).ok, true);
  assert.equal(fs.readFileSync(path.join(dir, `${NAME}.part`), 'utf8'), 'abcd');
  assert.equal(writer.writeChapters(id, '00:00:00 Intro\n').ok, true);
  assert.equal(fs.readFileSync(path.join(dir, CHAPTERS), 'utf8'), '00:00:00 Intro\n');
  assert.deepEqual(writer.finish(id), { ok: true, name: NAME });
  assert.deepEqual(fs.readdirSync(dir).sort(), [CHAPTERS, NAME]);
  assert.equal(writer.append(id, 2, bytes('x')).ok, false);
});

test('an existing recording is never overwritten', () => {
  const { dir, writer } = setup();
  for (const text of ['one', 'two']) {
    const { id } = writer.start(NAME);
    writer.append(id, 0, bytes(text));
    writer.finish(id);
  }
  assert.equal(fs.readFileSync(path.join(dir, NAME), 'utf8'), 'one');
  assert.equal(fs.readFileSync(path.join(dir, NAME.replace('.webm', '-2.webm')), 'utf8'), 'two');
});

test('bad names, chunks and order are refused', () => {
  const { dir, writer } = setup();
  for (const bad of ['../x.webm', `..\\${NAME}`, `${NAME}.exe`, 'clubbox-recording-a/b-20261229-1930.webm', 42, null]) {
    assert.equal(writer.start(bad).reason, 'invalid-name');
  }
  const { id } = writer.start(NAME);
  assert.equal(writer.append('other', 0, bytes('a')).ok, false);
  assert.equal(writer.append(id, 1, bytes('a')).reason, 'out-of-order');
  assert.equal(writer.append(id, 0, 'text').reason, 'invalid-chunk');
  assert.equal(writer.append(id, 0, new Uint8Array(MAX_CHUNK_BYTES + 1)).reason, 'invalid-chunk');
  assert.equal(writer.writeChapters(id, 5).ok, false);
  assert.deepEqual(writer.finish(id), { ok: true, name: '' });
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('a full disk keeps what was written', () => {
  let full = false;
  const io = {
    ...fs,
    writeSync: (...args) => {
      if (full) throw Object.assign(new Error('full'), { code: 'ENOSPC' });
      return fs.writeSync(...args);
    },
  };
  const { dir, writer } = setup(io);
  const { id } = writer.start(NAME);
  writer.append(id, 0, bytes('kept'));
  full = true;
  assert.equal(writer.append(id, 1, bytes('lost')).reason, 'write-failed');
  assert.equal(writer.finish(id).name, NAME);
  assert.equal(fs.readFileSync(path.join(dir, NAME), 'utf8'), 'kept');
});

test('an unwritable folder is reported', () => {
  const { root } = setup();
  const blocker = path.join(root, 'file');
  fs.writeFileSync(blocker, '');
  const writer = createRecordingWriter({ dir: () => path.join(blocker, 'Clubbox') });
  assert.equal(writer.start(NAME).reason, 'unwritable');
  assert.deepEqual(writer.recover(), []);
});

test('leftover .part files are recovered once', () => {
  const { dir, writer } = setup();
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, `${NAME}.part`), 'audio');
  fs.writeFileSync(path.join(dir, 'other.webm.part'), 'mine');
  fs.writeFileSync(path.join(dir, 'clubbox-recording-empty-20261229-1930.webm.part'), '');
  assert.deepEqual(writer.recover(), [NAME]);
  assert.deepEqual(writer.takeRecovered(), [NAME]);
  assert.deepEqual(writer.takeRecovered(), []);
  assert.deepEqual(fs.readdirSync(dir).sort(), [NAME, 'other.webm.part']);
});

test('abandoning an open recording finalizes it', () => {
  const { dir, writer } = setup();
  const { id } = writer.start(NAME);
  writer.append(id, 0, bytes('abc'));
  writer.finalizeOpen({ recovered: true });
  assert.ok(fs.existsSync(path.join(dir, NAME)));
  assert.deepEqual(writer.takeRecovered(), [NAME]);
  assert.equal(writer.start(NAME).ok, true);
  writer.finalizeOpen();
});

test('recording channels are registered', () => {
  for (const name of ['start', 'append', 'chapters', 'finish', 'recovered', 'open-folder']) {
    assert.equal(isTrustedChannel(`clubbox:recording-${name}`), true);
  }
});
