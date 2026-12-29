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

## 6. Microphone, music and audio setup (Phase 32)

Host your own friends-only room in Clubbox and listen on a second device (your phone, with headphones, away from the PC mic). These steps are judged by ear; the api-log cannot score them. Write pass or fail in the Result column yourself.

Before you start: upload a sound of at least 90 s under Settings › Sounds, and have VB-Cable and a USB mic ready.

| # | Action | Pass when | Result |
| --- | --- | --- | --- |
| A1 | Speak at a steady level with the Mic level slider at 20%, then at 100%. | The second device hears a clearly different loudness. | |
| A2 | Toggle Music Mode on and off while live. Then mute, toggle it again, and unmute. | Audio comes back each time while live. While muted, the mic stays muted and the second device hears nothing. | |
| A3 | Send music through VB-Cable (External audio = CABLE Output). Play a short pad, then the 90 s pad. | Pads are heard over the music, including the start of the first one, and the 90 s pad plays to the end. | |
| A4 | With cable music playing, turn off Music in the room bar. Speak and play a pad. | Only the music stops. The mic and pads are still heard. | |
| A5 | Set Clubbox speakers to an output other than the Windows default, choose System audio (Windows) as External audio, and play music on the default output. Have the second device speak. | The music is heard on the second device, and its own voice does not come back as an echo. | |
| A6 | While speaking into the USB mic, unplug it and keep talking into the fallback mic. | The second device hears you on the default mic within 2 s. | |
| A7 | In Room details, apply a voice effect (for example Robot) and speak for about 10 s. Then apply None. | The effect is heard on the second device, and your normal voice returns afterwards. "Voice effects are heard only by you" means a fail. | |
| A8 | Open music setup › Setup 1. Set External to CABLE Output and Clubbox speakers to CABLE Input (newer drivers call it "Speakers (VB-Audio Virtual Cable)"), then press Apply. | The wizard stays open and says the speakers cannot be the same cable. | |

## 7. Recording and reliability (Phase 33)

Host your own room with replays on and have a second device join as a speaker. Turn on Settings › Advanced › Allow local recording and Log requests for evidence. Recordings are in `Music/Clubbox`. Write pass or fail in the Result column yourself.

| # | Action | Pass when | Result |
| --- | --- | --- | --- |
| R1 | Join a room, speak, leave and join again. Then turn Wi-Fi off for about 15 s and back on. | With the updated Electron, audio works both ways each time and comes back after the outage. | |
| R2 | Start recording. Lower the second speaker's volume to 0 in their profile for 20 s, then switch to private voice mode for 20 s. Stop and play the file. | You stop hearing that speaker live, but the recording has them at the original level throughout. | |
| R3 | Record for at least 60 minutes. Add two chapters with Ctrl+T along the way. | The timer matches the real time, the `.webm` plays to the end, and the `.chapters.txt` lists both chapters. | |
| R4 | While recording, close the Clubbox window. | The recording is in the folder as a playable `.webm` and no `.part` file is left. | |
| R5 | While in a room, open Settings › Advanced › Connection status. | RTT, bitrates in kbps, duration and remote loss in % show plausible values that keep updating. `—` appears only where a value is unknown. | |
| R6 | If the Clubhouse app lets the host turn replays off mid-room, do that from the second device while recording. | Note whether the recording stopped. It is expected to keep running until the next token renewal (G-27). | |
| R7 | Join one room with replays off, one public room with replays on where the Clubhouse app allows clips, and one with replays on where it does not. Note the order. Then open Settings › Advanced › Open log folder. | Each join has a `room_clip_flags` line. Write down the `clips_permission` value for each room and answer Q-33.5. | |
| R8 | In a room with replays on and 1–4 other speakers, turn one speaker down, open Studio tools › Recording and capture separate recordings with their permission. | The turned-down speaker is at full level in their file. The main recorder refuses to start meanwhile. | |
| R9 | As a listener, raise and lower your hand from the stage and the room bar. In a room with several speakers, try focus and adaptive listening. | The hand state matches on the other client. Focus and leveling change only what you hear. |
