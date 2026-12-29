'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const MAX_CHUNK = 8 * 1024 * 1024;
const MAX_TOTAL = 4 * 1024 * 1024 * 1024;

/** One explicitly chosen recording, sequential writes, exclusive files, no renderer paths. */
function createRecordingWriter({ maxTotal = MAX_TOTAL } = {}) {
  let active = null;
  let opening = false;
  async function open(destination, owner) {
    if (active || opening || typeof destination !== 'string' || !/\.webm$/i.test(destination)) return { ok: false };
    opening = true;
    const id = randomUUID();
    const partial = `${destination}.${id}.partial`;
    let handle;
    try {
      // Never replace an existing recording, even after an OS overwrite prompt.
      try { await fs.access(destination); return { ok: false }; }
      catch (err) { if (err.code !== 'ENOENT') throw err; }
      handle = await fs.open(partial, 'wx', 0o600);
      active = { id, owner, destination, partial, handle, bytes: 0, busy: false, failed: false };
      return { ok: true, id };
    } catch { if (handle) await handle.close().catch(() => undefined); return { ok: false }; }
    finally { opening = false; }
  }
  async function append(id, owner, data) {
    const a = active;
    if (!a || a.id !== id || a.owner !== owner || a.busy || a.failed) return { ok: false };
    if (!(data instanceof ArrayBuffer) || data.byteLength < 1 || data.byteLength > MAX_CHUNK || a.bytes + data.byteLength > maxTotal) {
      a.failed = true; return { ok: false };
    }
    a.busy = true;
    try {
      const buf = Buffer.from(data);
      let offset = 0;
      while (offset < buf.length) {
        const { bytesWritten } = await a.handle.write(buf, offset, buf.length - offset, null);
        if (!bytesWritten) throw new Error('short write');
        offset += bytesWritten; a.bytes += bytesWritten;
      }
      return { ok: true };
    } catch { a.failed = true; return { ok: false }; }
    finally { a.busy = false; }
  }
  async function finish(id, owner, complete) {
    const a = active;
    if (!a || a.id !== id || a.owner !== owner || a.busy) return { ok: false };
    a.busy = true;
    try {
      await a.handle.sync(); await a.handle.close();
      if (!a.bytes) { await fs.unlink(a.partial); return { ok: false }; }
      if (!complete || a.failed) return { ok: false }; // Preserve partial for manual recovery.
      // Hard-link publishes the final name atomically and never overwrites.
      await fs.link(a.partial, a.destination);
      await fs.unlink(a.partial).catch(() => undefined);
      return { ok: true, savedName: path.basename(a.destination) };
    } catch { await a.handle.close().catch(() => undefined); return { ok: false }; }
    finally { if (active === a) active = null; }
  }
  async function abandon(owner) {
    const a = active;
    if (!a || a.owner !== owner) return;
    // Only a pending filesystem write can be active; never close its handle mid-write.
    for (let i = 0; a.busy && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 50));
    if (active === a && !a.busy) await finish(a.id, owner, false);
  }
  return { open, append, finish, abandon };
}
module.exports = { createRecordingWriter, MAX_CHUNK, MAX_TOTAL };
