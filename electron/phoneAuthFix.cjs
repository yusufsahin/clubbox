'use strict';

/**
 * Turkish users habitually type the national trunk "0" (0532…), which the
 * sign-in form turns into "+900532…": Clubhouse answers success but no SMS
 * is sent. Returns the rewritten JSON body, or null when nothing changes.
 */
function stripTrunkZeroFromAuthBody(text) {
  if (!text) return null;
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (!body || typeof body.phone_number !== 'string') return null;
  const compact = body.phone_number.replace(/[\s()-]/g, '');
  const match = /^\+900(\d{10})$/.exec(compact);
  if (!match) return null;
  body.phone_number = `+90${match[1]}`;
  return JSON.stringify(body);
}

/**
 * CDP Fetch.continueRequest does not rewrite Content-Length when postData
 * changes. A one-byte-shorter +90… body with the old +900… length can make
 * Clubhouse accept the call (HTTP 200) while never sending the SMS.
 */
function headersWithContentLength(requestHeaders, bodyUtf8) {
  const length = Buffer.byteLength(bodyUtf8, 'utf8');
  const entries = [];
  const src = requestHeaders || {};
  if (Array.isArray(src)) {
    for (const header of src) {
      if (!header || !header.name) continue;
      if (/^content-length$/i.test(header.name)) continue;
      entries.push({ name: header.name, value: String(header.value ?? '') });
    }
  } else {
    for (const [name, value] of Object.entries(src)) {
      if (/^content-length$/i.test(name)) continue;
      entries.push({ name, value: String(value) });
    }
  }
  entries.push({ name: 'Content-Length', value: String(length) });
  return entries;
}

module.exports = {
  stripTrunkZeroFromAuthBody,
  headersWithContentLength,
};
