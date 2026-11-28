# Live check — 2026-11-29

Source: local redacted `userData/api-log` (2026-11-26…28) + owner verbal notes from the same session.  
Shapes / counts only — no phones, tokens, cookies, or names.

## Owner notes (qualitative)

- Join / room audio: OK (hears the room).
- Music / pads into the room: OK (“müzik dinletebiliyorum”).
- Full moderation / social checklist: not completed in this pass.

## api-log shapes seen this window

| endpoint | status | kind | count (approx) |
| --- | --- | --- | --- |
| join_channel | 200 | web_api | 1 |
| leave_channel | 200 | web_api | 1 |
| agora_join | 200 | audio | 1 |
| active_ping | 200 | web_api | 9 |
| get_channel_messages | 200 | web_api | 6 |
| get_channels | 200 | web_api | many |
| get_channels | 403 | web_api | 3 (older days) |
| pubnub_subscribe | 200 | realtime | 1 |
| pubnub_status | 0 | realtime | disconnected |
| agora_extras_stats | 0 | audio | bitrate=0; vol>0 (owner still heard music) |
| cumulative_count_update | 0 | pubnub-unknown | 2 |
| update_speaker_call_status | 0 | pubnub-unknown | 1 |

Not seen in log: `send_channel_message`, `emoji_reaction`, `audience_reply`, `create_channel`, `set_channel_title`, any moderation (`invite_speaker`…), `get_online_friends` / `get_notifications` / `get_events`.

## LIVE-CHECK table

| ID | Step | Result | Basis |
| --- | --- | --- | --- |
| L1 | Join public room | PASS | join_channel 200 · agora_join ok |
| L2 | Hear remote audio | PASS | owner note |
| L3 | Send chat | NOT SEEN | — |
| L4 | Emoji reaction | NOT SEEN | — |
| L5 | Raise/lower hand | NOT SEEN | — |
| L6 | Leave quietly | PASS | leave_channel 200 |
| H1 | Create room | NOT SEEN | — |
| H2 | Speak (phone hears) | PASS | owner note (session audio OK) |
| H3 | Pad / music reaches room | PASS | owner note; extras_stats had vol>0 |
| H4 | Voice effect | NOT SEEN | — |
| H5 | Rename room | NOT SEEN | — |
| M1–M7 | Moderation | NOT SEEN | Experimental path not exercised |
| S1–S3 | Social panels | NOT SEEN | — |

## Follow-ups for agent (29.2)

1. `npm run api:triage` against the local api-log.
2. Promote any bundle/community 2xx; 404/405 → unsupported.
3. PRD Today: only rows fully backed by PASS (join/leave/listen; studio send qualitative).
4. Phase 30: no community moderation 2xx in this check — keep parked / record Won't unless later run shows 2xx.
