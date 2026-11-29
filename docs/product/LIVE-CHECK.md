# Clubbox live check (owner)

One session, ~20 minutes. Use your real Clubhouse web session in Clubbox — do **not** automate the service. After each action, Settings › Advanced › API Health should show a redacted row (or the request log under Open log folder).

When finished: **Copy redacted report** and paste into `docs/history/live-check-YYYY-MM-DD.md` (shapes only — no phones, tokens, cookies, or names). Then run `npm run api:triage` (or tell the agent to run Task 29.2).

Pass = api-log shows the named endpoint with HTTP 2xx (or `agora_join` / realtime with `ok` / `source=…`). Fail = 4xx/5xx or classification in API Health. Not seen = you skipped the step or logging was off.

---

## 1. Listener (public room)

| # | Action | Expected api-log / pass |
| --- | --- | --- |
| L1 | Join a public room | `join_channel` 2xx · `agora_join` ok |
| L2 | Hear remote audio | Agora inbound (no error toast; optional `agora_connection` ok) |
| L3 | Send a chat line | `send_channel_message` 2xx |
| L4 | React with an emoji | `emoji_reaction` 2xx |
| L5 | Raise hand, then lower | `audience_reply` 2xx (twice) |
| L6 | Leave quietly | `leave_channel` 2xx |

## 2. Host (own room — friends-only, replays off)

| # | Action | Expected api-log / pass |
| --- | --- | --- |
| H1 | Create the room | `create_channel` 2xx · `agora_join` ok |
| H2 | Speak — phone hears you | Mic published (no mic-permission toast) |
| H3 | Play a soundboard pad — phone hears it | Extras sending (Settings › Connection: broadcast extras ok) — G-21 |
| H4 | Apply a voice effect — phone hears it | Processed mic path (24.1b / G-20) |
| H5 | Rename the room | `set_channel_title` 2xx |

## 3. Moderation (Experimental actions ON; second account = your phone)

Once each:

| # | Action | Expected api-log / pass |
| --- | --- | --- |
| M1 | Invite to stage | `invite_speaker` 2xx |
| M2 | Mute a speaker | `mute_speaker` 2xx |
| M3 | Make moderator | `make_moderator` 2xx |
| M4 | Move to audience | `uninvite_speaker` 2xx |
| M5 | Change hand-raise permission | `change_handraise_settings` 2xx |
| M6 | Ping someone into the room | `invite_to_existing_channel` 2xx |
| M7 | End the room | `end_channel` 2xx |

## 4. Social panels (Experimental ON)

| # | Action | Expected api-log / pass |
| --- | --- | --- |
| S1 | Open online / presence panel | `get_online_friends` 2xx (or unsupported UI) |
| S2 | Open notifications | `get_notifications` 2xx (or unsupported UI) |
| S3 | Open events | `get_events` 2xx (or unsupported UI) |

## 5. After the session

1. Settings › Advanced › API Health → note **Request log: N days, X KB**.
2. **Copy redacted report** → `docs/history/live-check-<date>.md`.
3. Optionally **Open log folder** and confirm day files exist.
4. Tell the agent: **29.2** (or paste the report path).

Manual ghost checks from earlier phases (optional same session): quit mid-room (24.6), unplug USB mic (24.4), TR phone sign-in once (27.1).
