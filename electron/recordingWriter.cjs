'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_CHUNK_BYTES = 1024 * 1024;
const MAX_CHAPTERS_CHARS = 256 * 1024;
const NAME_RE = /^clubbox-recording-[a-z0-9-]{1,40}-\d{8}-\d{4}\.webm$/;
const STORED_RE = /^clubbox-recording-[a-z0-9-]{1,40}-\d{8}-\d{4}(-\d{1,3})?\.webm$/;

function recordingsDir({ userDataOverride, music }) {
  return userDataOverride ? path.join(userDataOverride, 'recordings') : path.join(music, 'Clubbox');
}

const chaptersFor = (name) => name.replace(/\.webm$/, '.chapters.txt');
const fail = (reason) => ({ ok: false, reason });

/** One recording at a time, appended to a .part file inside a fixed folder. */
function createRecordingWriter({ dir, io = fs }) {
  let open = null;
  let recovered = [];

  const taken = (folder, name) => [name, `${name}.part`, chaptersFor(name)].some((file) => io.existsSync(path.join(folder, file)));

  function freeName(folder, name) {
    if (!taken(folder, name)) return name;
    for (let n = 2; n < 1000; n++) {
      const next = name.replace(/\.webm$/, `-${n}.webm`);
      if (!taken(folder, next)) return next;
    }
    throw new Error('no free name');
  }

  function promote(folder, name) {
    let target = name;
    if (io.existsSync(path.join(folder, target))) target = freeName(folder, name.replace(/(-\d{4})-\d{1,3}\.webm$/, '$1.webm'));
    io.renameSync(path.join(folder, `${name}.part`), path.join(folder, target));
    return target;
  }

  function discard(folder, name) {
    for (const file of [`${name}.part`, chaptersFor(name)]) {
      try {
        io.unlinkSync(path.join(folder, file));
      } catch {
        // Already gone.
      }
    }
  }

  function current(id) {
    return open && typeof id === 'string' && open.id === id ? open : null;
  }

  function start(name) {
    if (typeof name !== 'string' || !NAME_RE.test(name)) return fail('invalid-name');
    if (open) return fail('busy');
    try {
      const folder = dir();
      io.mkdirSync(folder, { recursive: true });
      const stored = freeName(folder, name);
      const fd = io.openSync(path.join(folder, `${stored}.part`), 'wx');
      open = { id: crypto.randomUUID(), folder, name: stored, fd, seq: 0, bytes: 0, failed: false };
      return { ok: true, id: open.id, name: stored };
    } catch (err) {
      console.warn('[Clubbox] cannot create recording:', err && err.code);
      return fail('unwritable');
    }
  }

  function append(id, seq, chunk) {
    const rec = current(id);
    if (!rec) return fail('unknown');
    if (rec.failed) return fail('write-failed');
    if (seq !== rec.seq) return fail('out-of-order');
    if (!(chunk instanceof Uint8Array) || chunk.byteLength === 0 || chunk.byteLength > MAX_CHUNK_BYTES) return fail('invalid-chunk');
    try {
      let offset = 0;
      while (offset < chunk.byteLength) {
        const written = io.writeSync(rec.fd, chunk, offset, chunk.byteLength - offset);
        if (written <= 0) throw new Error('short write');
        offset += written;
        rec.bytes += written;
      }
    } catch (err) {
      rec.failed = true;
      console.warn('[Clubbox] recording write failed:', err && err.code);
      return fail('write-failed');
    }
    rec.seq += 1;
    return { ok: true };
  }

  function writeChapters(id, text) {
    const rec = current(id);
    if (!rec) return fail('unknown');
    if (typeof text !== 'string' || text.length > MAX_CHAPTERS_CHARS) return fail('invalid-chapters');
    const file = path.join(rec.folder, chaptersFor(rec.name));
    try {
      io.writeFileSync(`${file}.tmp`, text, 'utf8');
      io.renameSync(`${file}.tmp`, file);
      return { ok: true };
    } catch (err) {
      console.warn('[Clubbox] chapter write failed:', err && err.code);
      return fail('write-failed');
    }
  }

  function close() {
    const rec = open;
    open = null;
    try {
      io.closeSync(rec.fd);
    } catch {
      // The data already reached the OS.
    }
    if (rec.bytes === 0) {
      discard(rec.folder, rec.name);
      return { ok: true, name: '' };
    }
    try {
      return { ok: true, name: promote(rec.folder, rec.name) };
    } catch (err) {
      // The .part file stays for recovery on the next start.
      console.warn('[Clubbox] cannot finalize recording:', err && err.code);
      return fail('write-failed');
    }
  }

  function finish(id) {
    return current(id) ? close() : fail('unknown');
  }

  /** Main-process safety net when the renderer is gone or too slow. */
  function finalizeOpen(options = {}) {
    if (!open) return;
    const result = close();
    if (options.recovered && result.name) recovered.push(result.name);
  }

  function recover() {
    const found = [];
    let folder;
    let files;
    try {
      folder = dir();
      files = io.readdirSync(folder);
    } catch {
      return found;
    }
    for (const file of files) {
      if (!file.endsWith('.part')) continue;
      const name = file.slice(0, -'.part'.length);
      if (!STORED_RE.test(name) || (open && open.name === name)) continue;
      try {
        const stat = io.lstatSync(path.join(folder, file));
        if (!stat.isFile()) continue;
        if (stat.size === 0) discard(folder, name);
        else found.push(promote(folder, name));
      } catch (err) {
        console.warn('[Clubbox] cannot recover recording:', err && err.code);
      }
    }
    recovered.push(...found);
    return found;
  }

  function takeRecovered() {
    const names = recovered;
    recovered = [];
    return names;
  }

  return { start, append, writeChapters, finish, finalizeOpen, recover, takeRecovered };
}

module.exports = { createRecordingWriter, recordingsDir, MAX_CHUNK_BYTES };
