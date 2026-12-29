'use strict';

/**
 * Checklist rows for docs/product/LIVE-CHECK.md ↔ api:triage (29.1).
 * endpoint null = qualitative (no single api-log key); reported as NOT SEEN unless notes match.
 */

const LIVE_CHECK_ROWS = [
  { id: 'L1', label: 'Join public room', endpoint: 'join_channel', also: ['agora_join'] },
  { id: 'L2', label: 'Hear remote audio', endpoint: null },
  { id: 'L3', label: 'Send chat', endpoint: 'send_channel_message' },
  { id: 'L4', label: 'Emoji reaction', endpoint: 'emoji_reaction' },
  { id: 'L5', label: 'Raise/lower hand', endpoint: 'audience_reply' },
  { id: 'L6', label: 'Leave quietly', endpoint: 'leave_channel' },
  { id: 'H1', label: 'Create room', endpoint: 'create_channel', also: ['agora_join'] },
  { id: 'H2', label: 'Speak (phone hears)', endpoint: null },
  { id: 'H3', label: 'Pad reaches room', endpoint: null },
  { id: 'H4', label: 'Voice effect reaches room', endpoint: null },
  { id: 'H5', label: 'Rename room', endpoint: 'set_channel_title' },
  { id: 'M1', label: 'Invite speaker', endpoint: 'invite_speaker' },
  { id: 'M2', label: 'Mute speaker', endpoint: 'mute_speaker' },
  { id: 'M3', label: 'Make moderator', endpoint: 'make_moderator' },
  { id: 'M4', label: 'Uninvite speaker', endpoint: 'uninvite_speaker' },
  { id: 'M5', label: 'Handraise settings', endpoint: 'change_handraise_settings' },
  { id: 'M6', label: 'Ping into room', endpoint: 'invite_to_existing_channel' },
  { id: 'M7', label: 'End room', endpoint: 'end_channel' },
  { id: 'S1', label: 'Online friends panel', endpoint: 'get_online_friends' },
  { id: 'S2', label: 'Notifications panel', endpoint: 'get_notifications' },
  { id: 'S3', label: 'Events panel', endpoint: 'get_events' },
];

function latestByEndpoint(records) {
  const map = new Map();
  for (const record of records) {
    const endpoint = String(record.endpoint || '');
    // Incoming PubNub events share names with API routes but are not calls.
    if (!endpoint || record.kind === 'pubnub-unknown') continue;
    map.set(endpoint, record);
  }
  return map;
}

/**
 * @returns {{ id: string, label: string, endpoint: string | null, result: 'PASS' | 'FAIL' | 'NOT SEEN', detail: string }[]}
 */
function evaluateLiveCheck(records) {
  const byEndpoint = latestByEndpoint(records);
  return LIVE_CHECK_ROWS.map((row) => {
    if (!row.endpoint) {
      return {
        id: row.id,
        label: row.label,
        endpoint: null,
        result: 'NOT SEEN',
        detail: 'qualitative — owner notes',
      };
    }
    const primary = byEndpoint.get(row.endpoint);
    if (!primary) {
      return {
        id: row.id,
        label: row.label,
        endpoint: row.endpoint,
        result: 'NOT SEEN',
        detail: '',
      };
    }
    const status = Number(primary.status) || 0;
    const ok = status >= 200 && status < 300;
    let detail = `status=${status}`;
    if (Array.isArray(row.also)) {
      for (const extra of row.also) {
        const other = byEndpoint.get(extra);
        if (!other) {
          detail += `; ${extra}=NOT SEEN`;
          continue;
        }
        const otherStatus = Number(other.status) || 0;
        const otherOk = otherStatus >= 200 && otherStatus < 300
          || (other.ok === true)
          || /source=/.test(String(other.error || ''));
        detail += `; ${extra}=${otherOk ? 'ok' : `status=${otherStatus}`}`;
        if (!otherOk) {
          return {
            id: row.id,
            label: row.label,
            endpoint: row.endpoint,
            result: 'FAIL',
            detail,
          };
        }
      }
    }
    return {
      id: row.id,
      label: row.label,
      endpoint: row.endpoint,
      result: ok ? 'PASS' : 'FAIL',
      detail: ok ? detail : `${detail}; ${String(primary.error || primary.message || '').slice(0, 80)}`,
    };
  });
}

function formatLiveCheckTable(rows) {
  const lines = [
    '# Live check triage',
    '',
    '| ID | Step | Endpoint | Result | Detail |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const row of rows) {
    lines.push(
      `| ${row.id} | ${row.label} | ${row.endpoint || '—'} | ${row.result} | ${row.detail || '—'} |`,
    );
  }
  lines.push('');
  return lines.join('\n');
}

module.exports = {
  LIVE_CHECK_ROWS,
  evaluateLiveCheck,
  formatLiveCheckTable,
};
