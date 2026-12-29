# Clubbox — Cursor Task List

Each task below is a self-contained prompt. Paste one task at a time into Cursor (Agent mode), in order. Tasks build on each other, so finish and verify one before starting the next.

_Last reviewed: 2026-11-29 (code re-baseline, see "Re-baseline 2026-11-29" below). “Uygulandı” means the code is in the tree. “Canlı doğrulandı” means it was exercised against the official Clubhouse web session._

### Next run (owner instruction, 2026-12-29 #18)

- [x] Merge `feature/studio-pro-v3` (PR #10) with Phase 33 on the local branch `integrate/phase-33-studio-pro`, then **STOP** (owner runs LIVE-CHECK §6 and §7)
  - Recording stays on the Phase 33 recorder and disk writer. The Studio Pro writer and `recordingQueue.ts` were dropped.
  - Separate stem recordings tap the remote source, so listening volume does not affect them. Revocation, suspend and leaving discard them. Stems and the main recording exclude each other.
  - Kept the Phase 33 Node range and Playwright version; `scripts/check-runtime.mjs` now accepts `>=` ranges.
  - Fixed low contrast on archived conversations and the Invite to Stage button.
  - The main README stays; the Studio Pro guide is in `docs/studio-pro/README.md`.

### Previous run (owner instruction, 2026-12-29 #17)

Phase 33 — Recording, diagnostics and room reliability, on branch `fix/reliability-phase-33`:

- [x] 33.1–33.8 — Stage A: Electron, room lifecycle, recording permission, independent record path, clips, text prompt, API Health, RTC stats
- [x] 33.9–33.10 — Stage B: recorder state machine, disk recording
- [x] 33.11–33.12 — Stage C: release gates, live check steps, then **STOP** (owner runs them)

### Previous run (owner instruction, 2026-12-29 #14)

Phase 32 — Microphone, music and audio setup, on branch `fix/audio-phase-32`. Run in this order, one commit per task:

- [x] 32.1 — microphone reliability
- [x] 32.2 — separate external and pad tracks
- [x] 32.3 — Windows system audio
- [x] 32.4 — voice effects
- [x] 32.5 — music setup wizard
- [x] 32.6 — persistence and upload
- [x] 32.7 — live check steps, then **STOP** (owner runs them)

### Previous run (owner instruction, 2026-11-29 #9)

Re-baselined against the code on 2026-11-29. Read "Re-baseline 2026-11-29" first; do not re-investigate what it lists as verified. Run in this order:
Owner direction (2026-11-29): Clubbox is a **broadcast studio for Clubhouse**, not a full Clubhouse client. Focus on
"what the studio sends reaches the room, and the room connection stays up". Moderation/social stay "Available in the
Clubhouse app" unless Phase 29 proves otherwise.

- [x] ~~31.1 mobile API spike~~ — **Won't (measured 2026-11-29): mobile sign-in is reCAPTCHA-gated, see Phase 31 header.** All of Phase 31 is closed; do not start it.
- [x] 25.2 — classify Agora errors, log level toggle, rename agoraDnsFailed
- [x] 24.1b — pads and voice effects reach the room; measure that the extras track sends (G-19…G-21)
- [x] 24.2 — reconnect + quality
- [x] 24.3 — token lifecycle
- [x] 24.6 — leave on quit/suspend
- [x] 26.1 — PubNub drop reasons
- [x] 26.2 — PubNub auth recovery
- [x] 27.1 — sandbox the sign-in windows
- [x] 25.1 — docs re-baseline
- [x] 25.3 — voice cleanup
- [x] 25.4 — api-log retention
- [x] 24.4 — device hot-swap
- [x] 29.1 — write LIVE-CHECK.md, then **STOP** (owner runs it; 29.2 after the report)
- [x] 29.2 — apply live-check-2026-11-29 (partial session: join/leave/audio/music)
- [x] 27.2 — IPC and CSP review
- [x] 24.5 — speaking indicators
- [x] 24.7 — noise suppression
- Phase 30: Won't for now — live-check 2026-11-29 saw no community moderation 2xx on `/web_api/` (checklist M*/S* NOT SEEN).
- **Parked (owner, 2026-11-29) — do not start:** Phase 28 (file split; do a split only when a task above must touch
  that file anyway, as a separate pure-move commit), Phase 30 (community features; reopen only if 29.2 shows a
  community route answering 2xx on `/web_api/` AND the owner asks), 23.5, ST-9.
- Phase 23.3–23.8 are closed: owner confirmed live room audio works on the web SDK path (Q-23, 2026-11-29). Do not start them.

### Last autonomous run (2026-12-29 #17)

- Done: Phase 33 (33.1–33.12) on `fix/reliability-phase-33`, not pushed. Skipped in 33.2: a stale Agora leave closing the next room did not reproduce. Not applied in 33.11: moving build output to `release/` (see 33.11 notes).
- Tests: `npm test` green (unit 66 + 420, BDD 197 scenarios / 1141 steps); `tsc`/`lint`/`build` green; 37 e2e tests and the packaged smoke test. Latest gate results: `reports/release.json`.
- Blocked: none. Waiting for the owner's LIVE-CHECK §6 (A1–A8) and §7 (R1–R7). Live clips stay off (G-29). CI has not run. Parked: 28 / 30 / 23.5 / ST-9.
- Questions for the owner: Q-33.5; earlier Q-25.2 / Q-24.2 / Q-26.2 / Q-19.

### Previous autonomous run (2026-12-29 #16)

- Done: live `set_channel_title` and `new_channel_reaction` events (Q-RT-1); shared-device warning instead of a block in the setup wizard (Q-32.5). `api:triage` → NO NEW FAILURES.
- Tests: `npm test` green (unit 56 + 358, BDD 197 scenarios / 1141 steps); `tsc`/`lint`/`build` green; e2e 20 passed.
- Blocked: none. Still waiting for the owner's LIVE-CHECK §6 (A1–A8). Parked: 28 / 30 / 23.5 / ST-9.
- Questions for the owner: earlier Q-25.2 / Q-24.2 / Q-26.2 / Q-19.

### Previous autonomous run (2026-12-29 #15)

- Done: no open tasks in the Active order. `api:triage` on the 2026-12-15 … 12-29 log:
  - `join_channel` 429 (2×, each followed ~200 ms later by a second, successful join): a repeated join for the same room is now ignored while one is in flight (2abdc51).
  - `pubnub_status` 403 (16×, 12-24 … 12-29): already fixed by cd1f4ee (production PubNub keys); regression test added.
  - Triage table no longer reports stale pending failures or incoming PubNub events as failed API calls (8624758).
  - `become_speaker` and `audience_reply` → observed. Three new unhandled PubNub events recorded in `docs/api/realtime.md`.
- Tests: `npm test` green (unit 56 + 350, BDD 197 scenarios / 1141 steps); `tsc`/`lint`/`build` green.
- Blocked: none. Still waiting for the owner's LIVE-CHECK §6 (A1–A8). Parked: 28 / 30 / 23.5 / ST-9.
- Questions for the owner: Q-32.5, Q-RT-1; earlier Q-25.2 / Q-24.2 / Q-26.2 / Q-19.

### Previous autonomous run (2026-12-29 #14)

- Done: **32.1–32.7** on `fix/audio-phase-32` (not pushed). Stopped after 32.7; the owner runs `docs/product/LIVE-CHECK.md` §6 (A1–A8).
- Tests: `npm test` green (unit 56 + 344, BDD 197 scenarios / 1141 steps); `tsc`/`lint`/`build` green; e2e 18 passed.
- Skipped: 32.3a — did not reproduce (Electron asks for `"media"`, which is already allowed).
- Blocked: none.
- Questions for the owner: Q-32.5 (groupId matching for headsets).

### Previous autonomous run (2026-11-29 #13)

- Stopped: Next-run all [x]; `api:triage` → NO NEW FAILURES; Active order empty. Parked only (28 / 30 / 23.5 / ST-9).
- Owner gates anything further: unpark a phase, answer Q-25.2 / Q-24.2 / Q-26.2 / Q-19, or run live AI NS / LIVE-CHECK M*/S*.

### Previous autonomous run (2026-11-29 #12)

- Done: room-bar 1024 overflow fix (Phase 18.4 foldable + `⋯` menu + container queries). `room-bar-layout` e2e 8/8 green.
- Active order still empty (parked only). Optional owner: live-toggle AI NS; full LIVE-CHECK M*/S*; Q-25.2 / Q-24.2 / Q-26.2 / Q-19.
- Blocked / deferred: ST-9; parked Phase 28/23.5/30.

### Previous autonomous run (2026-11-29 #11)

- Done: re-checked Next-run checklist (all [x]); `npm run api:triage` → **NO NEW FAILURES**.
- Stopped: Active order complete through 24.7; only parked items remain (Phase 28 / 30 / 23.5 / ST-9) — do not start.
- Note: `room-bar-layout` e2e still fails at 1024px (pre-existing). Optional owner: live-toggle AI NS; full LIVE-CHECK M*/S*;
  answer Q-25.2 / Q-24.2 / Q-26.2 / Q-19.
- Blocked / deferred: ST-9; parked Phase 28/23.5/30.

### Previous autonomous run (2026-11-29 #10)

- Done: **24.7** AI noise suppression (agora-extension-ai-denoiser 2.0.2; Settings › Audio off-by-default;
  music-mode bypass; CSP `script-src 'wasm-unsafe-eval' blob:`; WASM ~6 MB copied to `dist/denoiser`).
- Tests: `npm test` green (unit 50+243, BDD 197); `tsc`/`lint`/`build` green; theme e2e settings screenshots refreshed.
- Note: `room-bar-layout` e2e still fails at 1024px (scrollWidth 597 > 463) light+dark — pre-existing, unrelated to 24.7.
- Next: Status Active order empty (parked only).

### Previous run (owner instruction, 2026-10-12 #8)

Owner added Phase 23 (live room audio / Agora). Superseded by the 2026-11-29 re-baseline:
- [x] 23.1 Remove the DNS workarounds (wrong diagnosis) — done in code (no agoraEdge / AsyncDns / host resolver / USE_TURN_IP; CLUBBOX_NETLOG opt-in present)
- [~] 23.2 Make the real Agora join result visible — partly done; leftovers moved to 25.2
- [x] 23.3 A/B reference — not needed: owner confirmed live audio works (Q-23, 2026-11-29)
- [x] 23.4, 23.6–23.8 — closed (web path decided); 23.5 optional, unscheduled
- [~] Phase 24 — 24.1 partly done (second extras track for VB-Cable / system audio, commits 08d8344, 8d86c0d, 49f967a); rest open

## Re-baseline 2026-11-29 (verified facts — do not re-investigate)

```text
Checks (2026-11-29, main @ ef5de6d, v2.4.10): tsc 0 errors; eslint clean; unit 29 + 209 pass; BDD 197 scenarios /
1141 steps pass; only ST-9 @pending. webApiRoutes.json: 81 routes = 19 observed, 42 bundle, 15 community, 5 in-bundle.

Voice (src/audio/agoraVoice.ts, 559 lines):
- Web SDK path is the one in use. join() = setClientRole + client.join(appId, channel, token, uid); NO join timeout and
  NO cloud proxy, on purpose (comment at the top of the file: a timeout that calls leave() hides the real gateway
  result). Phase 23.2 steps 3–4 (20 s timeout, proxy) are therefore SUPERSEDED — do not reintroduce them.
- Mic: AgoraRTC.createMicrophoneAudioTrack (SDK capture; Clubbox's own getUserMedia is stopped first), profile from
  src/audio/agoraPublishPlan.ts agoraMicProfile(). audioEngine.adoptMicrophoneTrack() feeds it into Web Audio for the
  VU meter / monitor / recording.
- Extras: ensureExtrasPublished() publishes a SECOND track only when an external device is chosen
  (src/audio/audioSetupWizard.ts extrasCaptureMode): device id → createMicrophoneAudioTrack on that device (VB-Cable);
  SYSTEM_AUDIO_DEVICE_ID → createCustomAudioTrack(audioEngine.getBroadcastExtrasTrack()); no device → 'none'.
- CONSEQUENCES (open gaps):
  G-19 Soundboard pads reach the room ONLY in 'custom-dest' (system audio) mode. With no external device they are
       local-only, although the room bar shows Sounds (RH-15) and room_host.feature expects the pad in the broadcast mix.
  G-20 Voice effects (audioEngine.wireMicEffects) never reach the room: the published mic is the raw SDK capture.
  G-21 Whether a createCustomAudioTrack actually carries audio has never been measured (the old comment says custom
       tracks "stayed silent"). No getLocalAudioStats() check exists.
- Present: connection-state-change + exception → api-log ('agora_connection'), volume-indicator, remote mute,
  music-mode republish keeping mute (keepMicMuteOnRepublish).
- Missing: token-privilege-will-expire / did-expire + renewToken; auto-rejoin; network-quality; getRTCStats /
  getRemoteAudioStats; AgoraRTC.onMicrophoneChanged / onPlaybackDeviceChanged / track.setDevice; leave on
  before-quit / powerMonitor suspend; AI denoiser; src/audio/agoraErrors.ts (classifier) does not exist.
- setLogLevel(1) (INFO) is hard-coded in loadSdk() with the comment "revert to 3 when stable".
- clubboxApp.ts onConnectionProblem shows i18n key `agoraDnsFailed` — the key name repeats the wrong DNS diagnosis
  (the text itself is fine).
- agoraVoice.appId has a hard-coded fallback literal; config (crawler) value wins when present.

Realtime / API (owner's local redacted api-log, 2026-11-14 … 11-27, shapes and counts only):
- Seen: me, get_channels(→feed) 200×40 / 403×6, search_users 200×53, get_profile, get_conversation(s),
  get_create_channel_targets, get_edge_stories, get_group_suggested_invites, get_user_social_clubs, bundle_crawl.
- 403s are "Authentication credentials were not provided." (dead web session; recovery shipped in ef5de6d).
- pubnub_status logged 5× { status: 0, error: "disconnected" } — reason/category is not logged, so the cause is unknown.
- NOT seen in that window: join_channel, active_ping, audience_reply, become_speaker, any agora_* row, any community
  route. So the room / hand / invite / moderation paths have no fresh live evidence.

Product decisions already final (do not reopen): web client has no moderation, unfollow, followers lists, events,
notifications (docs/api/web-client-methods.md "Not in the web client"); no auto-update / publishing (Task 0.6 step 5);
no mobile API; no reCAPTCHA.

Electron: main window contextIsolation:true, nodeIntegration:false (sandbox default). Sign-in window and its popups
(electron/main.cjs ~L655–L690) set sandbox:false although electron/signinPreload.cjs only requires `webFrame`
(available in sandboxed preloads).

Size hot spots: src/app/clubboxApp.ts 2408 lines, electron/main.cjs 1646, src/api/client.ts 1538,
src/audio/audioEngine.ts 1514.
```

### Previous run (owner instruction, 2026-10-12 #7)

Owner added Phase 22 (HAL-9 room type chips). Continue from there:
- [x] Phases 18–21 (see history above)
- [x] Phase 22 — hallway room types (HAL-9): chips, sparse load-more, badges, empty state
- [x] npm test + e2e + light/dark hallway screenshots; PRD HAL-9 Today; commit; stop

### Last autonomous run (2026-11-29 #9)

- Done: **29.2** (partial live-check) + **27.2** IPC/CSP review.
- Next: 24.5 → 24.7.
- Blocked / deferred: ST-9; parked Phase 28/23.5. Optional live: full M*/S* checklist, G-21 bitrate, 24.4/27.1.
- Questions: Q-25.2; Q-24.2; Q-26.2; Q-19.

### Questions for the owner

- **Q-33.5 (2026-12-29) — which `clips_permission` value allows clips?** Live `join_channel` responses carry a numeric `clips_permission` and no `is_clips_enabled`, so clips stay off in live rooms. The only known value is 0 in a room with replays off. Each live join now writes a `room_clip_flags` line to the local api-log with just that number and `is_replay_enabled`. Could you join one public room where the Clubhouse app allows clips and one where the host turned them off, and note which is which? Clips stay off until that mapping is known.

- **Q-RT-1 (2026-12-29) — unhandled live PubNub events.** The log shows `set_channel_title` (4×), `new_channel_reaction` (9×) and `update_user_capabilities` (1×), listed in `docs/api/realtime.md`. The log keeps key names only, so value types are unknown. Should a later task apply live title changes and reactions? Answered 2026-12-29: **add both** — done.
- **Q-32.5 (2026-12-29) — groupId matching for unknown devices.** The wizard blocks an external input and speakers that share a groupId when neither has a known cable label. That also blocks a USB interface or headset used as both External and speakers. Keep blocking, or only warn for those? Answered 2026-12-29: **warn and allow Apply** — done.
- **Q-25.2 (2026-11-29) — voice failure BDD?** `room_listener.feature` has no "voice failure shows its reason" scenario. 25.2 covered INVALID_TOKEN via `tests/agoraErrors.test.ts`. Add a BDD scenario (fakeAgora INVALID_TOKEN), or keep unit-only?
- **Q-24.2 (2026-11-29) — network drop BDD?** `room_listener.feature` has no "network drop reconnects" scenario. 24.2 covered `planConnectionDrop` in unit tests. Add the BDD scenario, or keep unit-only?
- **Q-26.2 (2026-11-29) — PubNub 403 BDD?** `room_realtime.feature` has no auth-recovery scenario. 26.2 covered 403/400/pause in `pubnubClient.test.cjs`; `FakePubNub.simulateAuthFailureOnce` is ready. Add a BDD scenario, or keep unit-only?
- **Q-23 (2026-11-29) — does live room audio work today?** Answered 2026-11-29: **yes, live room audio works** (web SDK path). 23.3, 23.4, 23.6, 23.7, 23.8 are closed as "web path, decided — not needed". 23.5 (rooms with is_web_listening_enabled=false) stays optional and unscheduled. Phase 24 runs on the web path only; ignore every "Native equivalent" line.
- **Q-31 (2026-11-29) — mobile API spike.** Approved by the owner ("evet", 2026-11-29). Known blocker to check first: clubhouse-py's `complete_phone_number_auth` body has `rc_token` (reCAPTCHA), `safety_net_nonce`, `safety_net_response`, sent as null. If the server now rejects sign-in without them, Phase 31 ends as "Won't" — the agent must not build reCAPTCHA or attestation workarounds. Use a spare Clubhouse account for the first sign-in if you have one (the phone app may be signed out).
- **Q-19 (2026-11-29) — pads without an external device.** 24.1b makes pads reach the room through a mixed extras track. If 24.1b's measurement (G-21) proves custom tracks stay silent, choose: (a) remove Sounds from the room bar (feature change by the owner), or (b) keep pads as "local only" with a visible label.
- **Q-29 (2026-11-29) — LIVE-CHECK.** Partial answer 2026-11-29: join/leave/audio/music OK (`docs/history/live-check-2026-11-29.md`). Moderation + social panels still NOT SEEN — optional second pass.

- **ACC-1 wording:** Sign-in is now a visible Clubhouse `/signin` surface embedded in the main window (BrowserView), not a separate BrowserWindow. Should `features/account.feature` ACC-1 say “visible Clubhouse sign-in surface” instead of “visible window”? (Feature file not edited by the agent.)
- **RH-15 vs studio cockpit (2026-10-26):** Answered — restore the pre–Phase 18 studio bar. Feature + PRD + NAVIGATION updated so Hear myself and Music Mode are on the bar.
- **In-room Sounds / pads (2026-10-26):** Pads play only on this computer. Agora publishes mic + VB-Cable; custom Web Audio dest tracks stay silent, so Clubhouse mobile never hears Applause/Airhorn/etc. Owner said they can go if they do not work. RH-15 still requires a Sounds button — feature file not edited. Drop Sounds from the room bar?


## Status

Legend: **Uygulandı** = code is in the tree. **Canlı doğrulandı** = exercised against a real clubhouse.com session and present in docs/api. Nothing is "Canlı doğrulandı" yet except sign-in, home feed and `me`.

| Order | Task | Status |
| --- | --- | --- |
| 000 | **Phase 33 Recording, diagnostics and room reliability** — room lifecycle, recording permission, independent record path, clips, diagnostics, disk recording, release gates | 33.1–33.12 Uygulandı and merged with Studio Pro V3.1; owner live check R1–R9 pending |
| 00 | **Phase 32 Microphone, music and audio setup** — mic reliability, separate external/pad tracks, system audio, voice effects, setup wizard, persistence, live check | 32.1–32.7 Uygulandı (32.3a skipped: not reproduced); owner live check A1–A8 pending |
| 0a | **Phase 23 Live room audio (Agora)** — DNS -105 is a red herring; web vs native SDK decision gate at 23.3 | 23.1 Uygulandı; 23.2 partly (leftovers → 25.2); live audio confirmed by owner 2026-11-29 → web path decided, 23.3/23.4/23.6–23.8 closed, 23.5 optional |
| 0b | **Phase 24 Agora feature completeness** — re-scoped 2026-11-29: 24.1b (pads without external device, voice effects, prove custom track sends), reconnect + quality, token lifecycle, device hot-swap, speaking rings, lifecycle, AI noise suppression | 24.1–24.7 Uygulandı (live checks pending for some) |
| 0c | **Phase 25 State truth + voice diagnostics** | 25.1–25.4 Uygulandı |
| 0d | **Phase 26 PubNub robustness** · **Phase 27 Electron hardening** | 26.1–26.2, 27.1–27.2 Uygulandı |
| 0e | **Phase 29 Owner live-verification pass** | 29.1–29.2 Uygulandı (partial live-check; M*/S* optional) |
| — | **Phase 28 File split** · **Phase 30 Community feature candidates** | Parked by owner 2026-11-29 (studio focus). Phase 30's features move to the mobile transport (31.4) if 31.1 succeeds. |
| — | **Phase 31 Mobile API transport (Clubdeck path)** | **Won't (2026-11-29)** — mobile sign-in is reCAPTCHA-gated; code never delivered without a valid `rc_token`; faking it is forbidden |
| 1 | **0.7 Review fixes (2026-10-11 #2)** — navigation guard, packaged recorder, clip worklet path, auto-armed clip buffer, 429/visibility, CORS proxy token leak | Uygulandı |
| 1b | **0.8 Followers / following / friends lists** — bundle scan + labeled UI hunt; live UI uses only counts + mutual lists | Uygulandı for counts, mutual names, and chat people. The public web bundle does not contain get_followers, get_following, or get_online_friends. get_friend_zone_match and get_social_club_members are in-bundle and not called. The labeled click-through still needs a signed-in session. |
| 0 | **Autonomous plan** (see `.cursor/rules/clubbox.mdc`): 10.1 → 11.8 (warn mode) → 10.2 → 10.5 → 11.0 → 11.1 → 11.2 → 11.3 → 11.4 → 10.4 → 11.5 → 11.6 → 11.7 → 11.9 → 11.10 → 11.8 (strict). Acceptance files: account, hallway, room_listener, room_realtime, room_host, room_moderation, audio_studio, studio, social, messages, houses_events_replays, api_health. Requirements: `docs/product/PRD.md`; design + gap list G-01…G-18: `docs/product/DESIGN.md`; acceptance: `features/*.feature` | Phases 12–22 done; 24.1–24.7 done. **Active order (2026-12-29):** 32.1 → 32.2 → 32.3 → 32.4 → 32.5 → 32.6 → 32.7 done; 33.1 → 33.12 done; STOPPED until the owner runs LIVE-CHECK §6 and §7. Parked: Phase 28, Phase 30, 23.5, ST-9. |
| — | **10.1** / **10.2** / **10.4** / **10.5** / **11.0** / **11.8 (warn)** | Uygulandı |
| 1c | **0.9 / 12.2 Verified by use** — request log + in-app triage (no recorder) | Uygulandı. Verified by use: endpoints the owner exercises become `observed` via userData `api-log` + startup triage / `npm run api:triage` (list grows with normal use). |
| 2 | **0.6 Community Guidelines risk** — hidden reCAPTCHA sign-in, polling, recording, distribution | Uygulandı (code). Sign-in is a visible clubhouse.com window, polling pauses when the window is hidden, recording is opt-in, and there is no publish config. A public release is still your decision. |
| 3 | **0.5 Capture gaps** — labeled sessions, two-party protocol, evidence sync, room smoke test | `create_channel` observed (FoF, chat/replays off). Join/leave/active_ping/chat promoted to **observed** via triage. Further promotions: Verified by use (12.2), not capture-first. |
| — | 0.1–0.4 Rename, mock data, recorder, web-session regressions | Uygulandı |
| — | 1–4 Audio, live API, identity, UI wiring | Uygulandı; live room parts not verified |
| — | 5 / 7 Security and review bugs | Uygulandı; see 0.7 for what is still open |
| — | 8 Clubhouse parity | Uygulandı for captured fields only. Help Center copy applied for audiences, Messages (VM/House + archive), replays-default note, and local-vs-Clubhouse Clips. Pinned link + hand-raise at create are wired (`create_channel` body). Moderator chat segment delete has no body in the web client (`delete_conversation_segment` stays unsupported). |
| — | 9 Studio features (devices, soundboard, global shortcuts, packaging) | Uygulandı (packaging + updater: see 0.6 step 5) |

## Project context (include with every task)

```
Project: Clubbox (formerly "Clubdeck Next-Gen") — unofficial Clubhouse desktop studio. Not affiliated with Clubhouse or with the separate clubdeck.app product. Personal, non-commercial use until the owner decides otherwise (see Task 0.6).
Stack: Electron 44, Vite 8, TypeScript 6, vanilla DOM (no framework), agora-rtc-sdk-ng 4.x, Web Audio API, electron-builder. Tests: npm test (= test:unit + test:bdd). Lint: npm run lint.
Key files:
  - src/app/clubboxApp.ts + src/app/*Ctl.ts — app controller (shell + controllers); chrome in shellChrome.ts
  - src/ui/views/*.ts, src/ui/components/*.ts — render functions; src/ui/html.ts (html`` escaping, safeUrl), src/ui/avatar.ts
  - src/i18n/{en,tr}.ts         — all user-facing strings
  - src/api/client.ts           — ClubhouseApiClient: transports sandbox | web-session | mobile-token, parseLiveResponse, sandbox handler
  - src/api/capabilities.ts     — canCall(endpoint, transport): evidence gating from electron/webApiRoutes.json
  - src/api/guards.ts           — pure helpers (room session generations, failure classification) + tests/
  - src/api/roomSync.ts         — polls get_channel (only where supported); RoomUpdateSource boundary for PubNub
  - src/api/sandboxData.ts      — all mock data (sandbox only)
  - src/audio/audioEngine.ts    — Web Audio graph, recorder, clip worklet (public/clip-processor.js), soundboard
  - src/audio/agoraVoice.ts     — Agora live client, host/audience roles, SDK mic track + optional extras track
  - src/audio/agoraPublishPlan.ts — pure publish decisions (mic/extras profiles, republish rules); unit-tested
  - src/audio/audioSetupWizard.ts — extrasCaptureMode (which extras path), cable check
  - electron/pubnubClient.cjs   — PubNub v2 long-poll subscribe + backoff; electron/ipcGuard.cjs — IPC sender checks
  - electron/main.cjs — windows, IPC, bundle crawl → userData/realtime-config.json only (api:discover writes project artifacts), PubNub, api-log
  - electron/apiRecorder.cjs, electron/redact.cjs, scripts/api-docs.mjs — capture + redaction + docs (docs/api/*.md)
Rules:
  - Keep vanilla TS + DOM; no React/Vue/state library. Match existing style.
  - Sandbox mode must keep working end-to-end. Every new endpoint needs a sandbox case.
  - A route is "observed" only if a redacted capture proves it. Never mark evidence by hand; never invent endpoints.
  - Escape every API-controlled string (html``); URLs through safeUrl().
  - Never ask the user for phone numbers, SMS codes or tokens; never write them to files, logs or commits.
  - Respect rate limits; no background polling while the window is hidden (see 0.6/0.7).
  - npx tsc --noEmit, npm run lint, npm test and npm run build must pass. Commit after each task.
```

---


Completed phases 0–17 live in [docs/history/cursor-tasks-0-17.md](docs/history/cursor-tasks-0-17.md).

## Phase 18 — Room-centred controls (NAVIGATION.md §4, v2.1)

Owner review 2026-10-12: Soundboard is a sidebar place although pads only matter in a room; voice effect and spatial audio sit in Settings; Music mode, Mute everyone and the chat toggle each exist twice; the stage page carries a moderator toolbar, a reactions row and a GIF field. Acceptance: `features/room_controls.feature` (all @pending) + NAV-1 and NAV-9 (re-pended: four places, no Soundboard badge). Prefer moving and deleting code over adding.

### Task 18.1 — Room bar and Sounds panel (RH-15, ST-3)

```
1. Room bar order: ● room title (→ room page) · Mic · Hand · Reactions · Sounds · Record/Clip · Chat · Details · Leave. Remove Music Mode and Hear myself from the bar.
2. Reactions = popover with the free emoji reactions and the GIF input (moved from the stage page).
3. Sounds = panel with all pads (+ hotkeys), soundpad volume, Stop all, Duck — the play part of today's Soundboard page. Hotkeys 1–9 only fire while in a room as a speaker.
4. Remove the Soundboard sidebar place and its page.
```

### Task 18.2 — Room details holds audio and moderation (RH-13, RH-15)

```
1. Room details sections: About (replay status, share) · Audio (quality Normal/High/Music — the only music-mode control —, Hear myself, voice effect, spatial audio) · Moderation (moderators only: rename, visibility, hand raise, invite people, mute everyone, end room) · Audience search.
2. Delete the stage-page moderator toolbar, reactions row and GIF field; Refresh stage stays as Ctrl+P.
3. Each control exactly once (scenario outline in room_controls.feature).
```

### Task 18.3 — Settings › Sounds and settings cleanup (ST-10)

```
1. Settings › Sounds: upload, rename, icon, hotkey, volume, loop, delete, preview (local output only — never into a room).
2. Remove voice effect and spatial audio from Settings (now in Room details › Audio); keep audio devices and the recording permission.
3. NAV-1 / NAV-9: sidebar Hallway, Discover, Messages, Activity; badges only on Messages and Activity.
Acceptance (Phase 18): room_controls.feature and navigation.feature green; npm run test:e2e green with the new room bar; fresh light/dark screenshots of the room page, Sounds panel, Reactions popover, Room details (all sections) and Settings › Sounds.
```

### Task 18.4 — Room bar layout and button bugs (owner screenshot 2026-10-12)

```
Seen in the current (pre-18) room bar at ~1490 px wide, light mode:
- A lone "F" at the left: .room-bar-title shrinks to one character (flex child with no min-width).
- The right side is cut off (the chat button is half visible): .cockpit-bar has a fixed 76 px height, space-between and no overflow strategy; 5 pads + Hear myself + Music Mode do not fit.
- Labels break onto two lines ("Hear myself", "Music Mode", "Bell Ding", "Laugh Track", "Raise Hand"): buttons shrink and have no white-space: nowrap.
- "Raise Hand", "Clip", "REC" are 45 % opacity with no reason shown; Raise Hand is meaningless while I am a speaker.
- Mic cluster stacks "MUTED", the VU meter and a gain slider in a tiny box.
- Top-bar "Start a room": the ➕ emoji ignores the theme and is invisible on the purple button (the SVG icon pass in 15.2 missed it). Same check for every remaining emoji used as a button icon.

Rules for the new room bar (18.1) — enforce them, do not just restyle:
1. Room bar items are compact icon buttons (SVG, currentColor) with the label in a tooltip and aria-label; text labels only from ≥ 1600 px. One line, white-space: nowrap everywhere.
2. Room title: min-width 120 px, max-width 260 px, ellipsis, full title in the tooltip.
3. Never overflow: at widths < 1200 px the less-used items (Record/Clip, Chat ticker) fold into a "⋯" menu. No horizontal scroll, no clipping.
4. Hide what does not apply instead of disabling it: no Hand while I am a speaker; no Clip/Record when the room does not allow them. If a control must stay disabled, show why in its tooltip.
5. Mic: one round button with the VU level as a ring around it and the mute state in the icon; the gain slider moves to Room details › Audio.
6. Replace every emoji used as a button/icon in the top bar, room bar, room details and Start-a-room with the SVG icon set; emoji stay only for user content and soundpad icons.

Tests (write first):
- e2e at 1024, 1280, 1490 and 1920 px, light and dark: for the room bar and the top bar assert scrollWidth <= clientWidth, every button's text is one line (height of label ≤ line-height), the room title shows ≥ 10 characters when the title is longer, and axe colour-contrast passes (disabled controls included).
- A unit/lint check that no `data-action` button template contains an emoji as its only icon (allow-list soundpad icons).
Acceptance: screenshots of the room bar at the four widths in both themes in reports/theme/.

---

## Phase 19 — Profiles: actions, sections and honest lists

Owner review 2026-10-12 + research. Acceptance: `features/profile.feature` (all @pending). Data: the web client's own `parseUserProfile` reads bio, can_dm, can_wave, displayname, follow_status (following / not_following / requested), follows_me, has_protected_profile, instagram, twitter, mutual_follows(+count), mutual_cofollows(+count), num_followers, num_following, num_cofollows, social_clubs, url and chatting_with. Help Center: the friends list is shown on profiles; private profiles hide friends list and houses from non-friends; "recently chatting with" shows the last 5 VM partners. There is no followers/following/friends list endpoint on web and no polls/clips/replays/karma in web profile data.

Today: messaging from a profile only works while in a room (`canMessage: !isSelf && !!this.currentChannel`); "Talk live" exists only in the presence row and is blocked in live mode although create_channel with user_ids is documented; houses, recently chatting, social links and private-profile state are not shown; "+N others" in mutual lines is plain text; count boxes are inert.

### Task 19.1 — Profile actions (SO-8)

```
1. Action row on someone's profile: Message (if can_dm), Talk live (if can_wave), follow control, Share (url). Same component in the side sheet everywhere.
2. Message: open the existing DM (match conversation participants) or create one with create_conversation {privacy_level, social_club_id: null, is_private: true, user_ids: [id], source} using the source value the web client passes (find it at the createConversation call sites in bundle-src and document it in web-client-methods.md Notes). Then navigate to Messages with that conversation open. Keep the in-room private chat as is.
3. Talk live: create_channel with privacy_level "friend" and user_ids [id] (documented keys) — remove the sandbox-only guard in talkLive(); join the created room.
4. Follow control labels from follow_status + follows_me: Follow / Follow back / Following / Friends / Requested (has_protected_profile → follow sends a request). Unfollow stays non-clickable (not in web client).
```

### Task 19.2 — Profile sections and lists (SO-9, SO-2)

```
1. Sections: Houses (social_clubs → cards → house page), Recently chatting with (chatting_with, max 5 → profile), X / Instagram links (open in the system browser through the allow-listed shell.openExternal), "In a room now · Join" when the person is in a hallway room's users.
2. Mutual friends / mutual follows: the label is a button that opens a people list (sub-page with ← back) showing the returned people; add "and N more not shown by Clubhouse web" when count > returned.
3. Followers / following / friends counts: clicking shows one clear message "Clubhouse web does not provide this list" (no empty page, no disabled-looking box).
4. Private profile (has_protected_profile and not friends): show "Private profile", hide houses and recently chatting, follow control = Request.
5. My profile: counts, bio, my houses via get_user_social_clubs, recently chatting, share, account settings. Do not show polls, clips, replays, karma, earnings (not in web data).
Acceptance (Phase 19): profile.feature green; e2e opens a profile sheet and my profile in light and dark mode; screenshots in reports/theme/.
```

---

## Phase 20 — External audio into the room (ST-11)

Clubdeck tells users to install Loopback / BlackHole / VB-Audio Cable / Voicemeeter to mix voice + external audio. Clubbox owns the broadcast mix (mic + pads → broadcastDest; remote audio → recording), so it can add a second source natively. Today it opens one input only (`audioEngine.inputDeviceId`). Acceptance: `features/external_audio.feature` (all @pending). TDD: unit-test the audio graph routing first.

### Task 20.1 — External input channel

```
1. AudioEngine: an "external" channel — getUserMedia({ deviceId: chosen, echoCancellation:false, noiseSuppression:false, autoGainControl:false, channelCount:2 }) → externalGain → broadcastDest and recordMix; → monitorGain only when "Monitor external" is on. Independent of mic mute.
2. Own volume, mute and level meter (AnalyserNode). Release the stream on leaving the room / becoming a listener; re-offer when speaking again. Persist the chosen device id in audioPrefs.
3. UI: Room details › Audio gets "External audio" (device select — every audioinput except the current mic —, volume, mute, Monitor external, Duck under voice). Show it only while I am a speaker.
4. Starting external audio while quality is Normal offers Music quality (existing headphones warning).
5. One-time copyright reminder (i18n en + tr).
```

### Task 20.2 — Auto-duck and system audio

```
1. Duck under voice: when the mic level (existing analyser) is above the voice threshold, ramp externalGain down by the duck amount (default -12 dB, setting 0…-24 dB) with ~80 ms attack and ~500 ms release. Pure function for the envelope + unit tests.
2. System audio (Windows, beta): session.setDisplayMediaRequestHandler in main.cjs granting { audio: 'loopback' } for a renderer request from the trusted main window only; the renderer uses getDisplayMedia({ audio: true, video: false-equivalent }) and feeds the same external channel. Echo guard: loopback also captures Clubbox's own playback (the room), so enable "System audio" only when Clubbox's output device (setSinkId) differs from the system default output; otherwise show the reason. macOS: show the virtual-device guide (BlackHole / Loopback) instead, unless Electron's loopback is supported on the running macOS version.
3. Short in-app guide (Settings › Audio › "Using a virtual cable"): choose Voicemeeter / VB-Cable / BlackHole output as External audio — no need to replace the mic.
Acceptance (Phase 20): external_audio.feature green; unit tests prove the routing (broadcast + recording, no monitor by default, mic mute independent) and the duck envelope; e2e (sandbox) shows the External audio section for a speaker in light and dark mode.
```

---

## Phase 21 — Live reliability (owner review 2026-10-12, from the real request log)

Good news from `<userData>/api-log`: live use works — join_channel ×4, leave_channel ×3, active_ping ×52, get_channel_messages ×50, send_channel_message ×1, all 200, and the routes were promoted to observed. But the log also shows that **realtime never ran** in the owner's sessions. Fix these before Phase 20.

### Task 21.1 — Crawler must run for already signed-in users, and must not write into the app

```
Evidence: <userData>/realtime-config.json and <userData>/bundle-cache are missing on the owner's machine. scheduleBundleCrawl() is only called when the official sign-in window navigates away from /signin (electron/main.cjs ~456). A user whose web session is adopted at startup never triggers it → no PubNub subscribe key → no live stage updates.
Also: createBundleCrawler writes api-captures/bundle-callsites.json, api-captures/bundle-discovery.md and electron/webApiRoutes.json under projectRoot — inside app.asar (read-only) in the packaged app, and changing the shipped route table at runtime is wrong.
Do:
1. Run the crawl (cache-aware, extractor-versioned) after every successful adoptWebSession / me at startup and after sign-in; at most once per build id; retry with backoff on failure.
2. Split outputs: runtime (packaged and dev) writes ONLY userData/realtime-config.json (+ bundle-cache). Writing api-captures/* and promoting electron/webApiRoutes.json happens only in dev scripts (npm run api:discover), never from the running app. Guard with app.isPackaged.
3. Test: unit test that startup with an adopted session calls the crawler; unit test that the packaged mode never writes outside userData.
```

### Task 21.2 — Realtime and audio must never fail silently

```
1. clubbox:pubnub-subscribe returns { ok:false } without a reason when the subscribe key is missing (main.cjs ~659); the renderer ignores it. Return a reason; show it in API Health and as the room's "Live updates unavailable — retrying" note; trigger the crawl (21.1) and resubscribe when the key arrives.
2. Task 10.5 item 2 was not done: the request log has zero realtime/audio records. Log (redacted, shape only): PubNub connect/disconnect/error with status, unknown message actions (action + keys), Agora join result (ok / error code), Agora app id source (config / fallback).
3. Settings › Advanced › "Connection status": Web session ✓/✗, Realtime keys ✓/✗ (no values), PubNub connected ✓/✗, Agora joined ✓/✗ for the current room. One glance tells the owner what works.
```

### Task 21.3 — Unread summary bug and housekeeping

```
1. get_conversation_unread_summary returned 400 "Conversation id is required." with an EMPTY body (api-log): a call is made without conversation_id. Add a guard + a failing test that reproduces it; keep the 404 soft-skip.
2. Housekeeping so the autonomous loop stays reliable:
   - CURSOR_TASKS.md is 1,300+ lines. Move phases 0–17 (done) to docs/history/cursor-tasks-0-17.md; keep Status, Project context, Next run, open phases and Questions here.
   - src/app/clubboxApp.ts is back to ~1,930 lines (target was < 600 in Task 11.2): move view-specific handlers into the matching controllers; no behaviour change, tests stay green.
   - Update the Project context block (file list and line counts are stale).
Acceptance (Phase 21): with an already signed-in session, starting the app creates realtime-config.json, the room shows live updates (sandbox + fake PubNub in tests), the request log contains PubNub/Agora records, and Connection status shows all green in a live room.
```

## Phase 22 — Hallway room types (HAL-9, owner report 2026-10-12: "public, friends ve friends of friends odalarını göremiyorum")

```
Context (verified, do not re-investigate):
- Nothing in Clubbox drops rooms by privacy. The cause is the web feed: across 52 captured first pages of get_feed_v3,
  house = 535 rooms (86 %), public = 79 (13 %), friend_of_friend = 10 (1.6 %), friend = 0. Every house room in the
  captures has the tooltip "this room is open to everyone" and is_private: true.
- So a first page has about 10 house rooms, 1–2 public rooms and almost never a friends-of-friends room, and they are
  unlabelled and mixed in, so the owner cannot find them.
- Web bundle enum ChannelPrivacyLevel: dm="dm", friend="friend", friend_of_friend="friend_of_friend", house="house";
  the feed also sends "public". Legacy app types (social, closed) do not exist on web.
- Already done (commit with this phase's spec): src/hallway/hallwayDisplay.ts exports HALLWAY_PRIVACIES, HallwayPrivacy,
  hallwayRoomPrivacy(room), hallwayPrivacyCounts(rooms) and prepareHallwayChannels(channels, prefs, topicKey, privacy).
  Tests: tests/hallwayDisplay.test.ts. Use these; do not add a second classifier.

22.1 State + chips
- Add selectedPrivacy: HallwayPrivacy | null to the app (default null = All). displayedHallwayChannels passes it.
- Above the room list, next to the topic chips, show chips "All N", "Public N", "Friends of friends N", "Friends N",
  "Houses N" from hallwayPrivacyCounts(channelsList). Hide a chip whose count is 0, except the selected one.
  Persist the choice in hallway prefs (localStorage, try/catch as hallwayPrefs already does).
- i18n en + tr: roomTypeAll, roomTypePublic ("Herkese açık"), roomTypeFriendOfFriend ("Arkadaşların arkadaşları"),
  roomTypeFriend ("Arkadaşlar"), roomTypeHouse ("Evler").

22.2 Load more for sparse types
- When a type is selected and fewer than 5 rooms of it are listed and feedNextCursor exists, call loadMoreChannels
  repeatedly until 5 are listed, the cursor ends, or 8 pages total (FEED_MAX_PAGES) are loaded. Respect feedLoadingMore,
  the polling limits rule and the 429 handling (stop on rate-limit). Show "Checked N pages" under the chips.
- Never auto-load when no type is selected.

22.3 Card badge + empty state
- Each room card shows a small badge with the type label (same i18n keys), coloured via existing theme tokens only
  (run test:theme-audit). House rooms keep the house name/photo line; the badge says "House".
- Empty state for a selected type after loading stops:
  friend → "Clubhouse web does not list rooms only for friends. Rooms your friends start for you appear in Activity or as an invite."
  others → "No <type> rooms in the first N pages of the feed right now."

Acceptance: features/hallway.feature @HAL-9 scenarios pass via real functions (remove @pending as each passes) (no shortcut steps), unit tests green,
npm run test:e2e green with a hallway fixture containing all three types, fresh light + dark screenshots of the chips
and a badge, PRD HAL-9 Today column set. Then stop.
```

## Phase 23 — Live room audio (Agora) (owner report 2026-10-12: "join 200 but no audio")

```text
Context (verified 2026-10-12, do not re-investigate — full evidence: docs/history/agora-voice-dns-fix.md):
- The Clubhouse side works: join_channel 200, token + user_profile_id arrive, the user lands on stage.
- Agora never connects: CONNECTING → our own 12 s timeout → LEAVE → cloud proxy mode 5 → NETWORK_ERROR / JOIN_TIMEOUT.
  Agora's actual join verdict (INVALID_TOKEN, INVALID_VENDOR_KEY, UID_BANNED, CAN_NOT_GET_GATEWAY_SERVER, …) has
  never been logged, because our timeout aborts first.
- "Failed to resolve address for 148-153-93-xx.edge.agora.io., errorcode: -105" is NOT the cause. Proven in a plain
  Electron 44 with no app switches: Chromium's P2P layer (services/network/p2p/socket_manager.cc) resolves STUN/TURN
  hosts once per local socket, in that socket's address family. The edge hosts have an A record (148.153.93.25) and
  NO AAAA record, so each IPv6 socket logs -105 (5 IPv6 addresses → exactly 5 errors) while IPv4 succeeds (srflx
  candidate gathered). System DNS, 1.1.1.1 and 8.8.8.8 all resolve the host. Chrome logs the same noise.
- The workarounds built on that wrong diagnosis make things worse: CONNECT_GATEWAY_WITHOUT_DOMAIN makes the SDK open
  wss://<IP>:<port>, which the CSP in index.html (connect-src wss://*.agora.io …) blocks — see <userData>/chromium-net.log.
- History: Clubhouse once closed its channels to WebRTC (web SDK) clients, which is why known desktop clients used the
  native Agora SDK (github.com/seovchinnikov/clubhouse-web). clubhouse.com now ships an Agora web key
  (NEXT_PUBLIC_AGORA_KEY) and join_channel returns is_web_listening_enabled, so the web path may work, at least for
  some rooms. Task 23.3 decides which path we take.
Rules for this phase (in addition to Project context):
- Never log tokens, rtm/pubnub tokens, full app ids, phone numbers or cookies. Log lengths, prefixes (max 4 chars)
  and key names only.
- No DNS switches, host-resolver-rules, DoH changes, network-service sandbox changes, or stdout/stderr monkeypatching.
- No CSP widening (no bare wss: or https: sources).
```

### Task 23.1 — Remove the DNS workarounds

```text
Delete (wrong diagnosis; harmful or no effect):
1. electron/main.cjs
   - app.commandLine 'disable-features' AsyncDns,DnsOverHttps,NetworkServiceSandbox
   - app.commandLine 'enable-features' NetworkServiceInProcess2
   - the app.configureHostResolver({ enableBuiltInResolver:false, secureDnsMode:'off' }) block in whenReady
   - enableChromiumNetLog(), applyAgoraEdgeMaps(), watchChromiumLogFile(), watchStderrForEdgeDnsFailures() and their
     require. Keep an opt-in: when process.env.CLUBBOX_NETLOG === '1', append enable-logging + log-file
     (<userData>/chromium-net.log). Nothing in the app reads that file.
   - KEEP the 'disk-cache-dir' switch (separate, real Windows cache-lock fix).
2. Delete electron/agoraEdgeDns.cjs, electron/agoraEdgeHost.cjs and tests/agoraEdgeHost.test.ts; remove them from any
   test script or package.json list.
3. src/audio/agoraVoice.ts loadSdk(): remove the setParameter block (CONNECT_GATEWAY_WITHOUT_DOMAIN, USE_TURN_IP) and
   the comment that blames DNS. Also remove other comments that call -105 the cause (e.g. at joinWithTimeout).
4. One-time startup migration: delete <userData>/agora-edge-maps.json and <userData>/chromium-net.log if present
   (try/catch, silent when missing). Keep chromium-net.log when CLUBBOX_NETLOG=1.
5. README troubleshooting gets a short "Known log noise" note: -105 for *.edge.agora.io = IPv6 AAAA lookups, harmless.
Acceptance: grep finds no host-resolver-rules / AsyncDns / CONNECT_GATEWAY_WITHOUT_DOMAIN / agoraEdge; tsc, lint,
npm test and npm run build green; the app starts, and sign-in and hallway still work (sandbox e2e green). Commit.
```

### Task 23.2 — Make the real Agora join result visible

```text
src/audio/agoraVoice.ts (audioEngine only if needed):
1. Client listeners, logged through the existing logger + api-log (Task 21.2 shape, kind 'agora'):
   - connection-state-change (cur, prev, reason)
   - exception (code, msg, uid)
   - user-joined / user-left counts (no names)
2. join(): on failure log AgoraRTCError.code, .message and the key names of .data; on success log
   "Joined <channel> uid=<number|string> role=<audience|host> mode=<direct|proxy>".
   Before join, log the shape of the inputs: appId prefix (4 chars) + length + source (config | signin-extract |
   fallback), token length, typeof uid, channel length. Never the values.
3. Timeout: raise JOIN_MS from 12 s to 20 s. When it fires, log the last connection-state reason and the last exception
   BEFORE calling leave(), so the abort is no longer the only thing in the log.
4. Cloud proxy (startProxyServer(5)) only after an Agora error that indicates a network block
   (CAN_NOT_GET_GATEWAY_SERVER, WS_ERR / ws close 1006, NETWORK_ERROR from the gateway). Never after our own timeout,
   and at most once per join attempt. Remove the extra retry loop that re-joins after LEAVE.
5. AgoraRTC.setLogLevel: 1 (INFO) in dev builds or when localStorage 'clubbox.agoraDebug' === '1', else 3.
   Settings › Advanced gets a "Verbose voice log" toggle bound to that key (en + tr strings).
6. Settings › Advanced › Connection status (Task 21.2): the Agora row shows the last join result code, not only ✓/✗.
7. Tests: unit-test the error classification (network-block vs auth vs timeout) as a pure function in a new
   src/audio/agoraErrors.ts; BDD room_listener scenario "voice failure shows its reason" (the sandbox transport
   simulates an Agora error code; the room shows the reason, not a spinner).
Acceptance: in a live room the log holds exactly one "Joined …" line or one AgoraRTCError code per attempt. Commit.
```

### Task 23.3 — A/B reference: does clubhouse.com play this room inside our Electron? (DECISION GATE)

```text
Goal: tell "Electron/network cannot do Agora web" apart from "our join parameters are wrong".
1. Dev-only action (Settings › Advanced; hidden unless dev build or 'clubbox.agoraDebug' = 1):
   "Open current room on clubhouse.com". It opens https://www.clubhouse.com/room/<channel> in a separate BrowserWindow
   on session.defaultSession (same web session), with PAGE_UA, no preload, navigation limited to clubhouse.com
   (reuse isClubhouseHttps and the will-navigate guard), and the media permission allowed only for this window.
2. Passive observation via webContents.debugger (CDP), same pattern as attachSignInAuthDebugger in main.cjs:
   - Network.enable; log Network.webSocketCreated for *.agora.io / *.sd-rtn.com (host + port only).
   - Network.webSocketFrameSent / Received on those sockets: parse JSON. For join frames (or frames that carry
     cname / uid / token keys) log ONLY: key names, appid prefix (4) + length, cname length, typeof uid + digit count,
     token length, sdk version, role. For the received join result log success or the error code.
   - Do not inject scripts into the page. Detach the debugger on close.
3. The owner runs it once, in a room that Clubbox cannot play, and reports (a) whether audio is audible in that window
   and (b) the logged join shape. The agent then writes a table "clubhouse.com vs Clubbox" (appid prefix/len, token
   len, uid type, cname len, role, mode, result) into docs/history/agora-voice-dns-fix.md under a new "A/B" section,
   including is_web_listening_enabled for that room from our join_channel response.
4. STOP. Do not start 23.4+ until the owner picks the path:
   - clubhouse.com plays → web path (23.4, 23.5).
   - clubhouse.com fails too, or Agora answers a vendor/permission error for web → native path (23.6–23.8).
Acceptance: the A/B table exists with real values (shapes only). Commit.
```

### Task 23.4 — Web path: align join parameters with clubhouse.com

```text
Only if 23.3 shows that clubhouse.com plays. Change Clubbox's join to match the reference, row by row:
- App ID: prefer the id extracted from the signed-in clubhouse.com page (extractAgoraAppIdFromSignIn → config) over
  the hard-coded default; drop stale ids; log the source (23.2).
- Token: the RTC join uses join_channel.token (never rtm_token or pubnub_token).
- UID: user_profile_id as a number when the reference uses a number (a string UID does not match a numeric token).
- Channel: join_channel.channel verbatim.
- Client: the same mode/codec/role order as the reference (start as audience; setClientRole('host') after promotion).
Tests: unit-test the join-parameter builder (pure function) against a fixture shaped like the A/B row.
Acceptance: the owner hears audio in the same room in Clubbox; the log shows "Joined …". Commit.
```

### Task 23.5 — Web path: rooms that are not web-listenable

```text
Only if 23.3 shows that rooms with is_web_listening_enabled=false fail on clubhouse.com too.
- Do not call Agora join for such rooms. The room shows "This room can't be listened to on the web" (tr: "Bu oda web
  üzerinden dinlenemiyor"); chat, stage and PubNub keep working.
- Hallway card: a small muted "Web listening off" badge when the feed payload carries the flag; otherwise show the
  notice only inside the room.
- BDD: room_listener scenario for a non-listenable room (sandbox fixture with the flag set to false).
Acceptance: no Agora attempts for flagged rooms in the log; tests green. Commit.
```

### Task 23.6 — Native path: spike on a branch (agora-electron-sdk)

```text
Only if the owner picks the native path. Branch: spike/agora-native. Goal: hear one live room and speak with the mic.
No Web Audio integration yet.
1. Dependency: agora-electron-sdk (v4.x). Check for a prebuilt addon for our Electron (44.x, win x64); if there is
   none, set prebuilt=false and build locally (document the toolchain in README: VS 2022 C++ build tools, Python).
   If the addon cannot load in Electron 44 at all, STOP and report the exact error. Do not downgrade Electron on your own.
2. Process model (security): the addon needs Node in a renderer. Do NOT enable nodeIntegration in the main window.
   Create a hidden "voice host" BrowserWindow (show:false) that loads ONLY a local file (dist/voice-host.html), with
   nodeIntegration:true, contextIsolation:false, webSecurity:true, a strict CSP (default-src 'self'), all navigation
   and window.open denied, and never any remote content. The main window talks to it over a MessageChannelMain pair
   brokered by main.cjs (one port per side); accept only validated message types.
3. Voice host protocol (shared TypeScript types in src/audio/voiceProtocol.ts):
   commands: join {appId, channel, token, uid, role}, leave, setRole, muteLocal, setRemoteVolume {uid, vol},
   setDevices {input, output};
   events: joined {uid}, error {code, msg}, connectionState {state, reason}, userJoined / userOffline {uid},
   remoteAudioState {uid, muted}, volumes [{uid, level}].
4. Engine calls (these are the v4 names; verify them against the installed typings):
   createAgoraRtcEngine(); initialize({ appId, channelProfile: LiveBroadcasting });
   registerEventHandler({ onJoinChannelSuccess, onError, onConnectionStateChanged, onUserJoined, onUserOffline,
   onRemoteAudioStateChanged, onAudioVolumeIndication }); enableAudio(); enableAudioVolumeIndication(200, 3, true);
   setClientRole(Audience | Broadcaster); joinChannel(token, channel, uid, { clientRoleType, publishMicrophoneTrack });
   leaveChannel(); release() on app quit.
5. Use the same token/appId/uid/channel as the web path (from the join_channel response). Log shapes only (23.2 rules).
Acceptance (spike): the owner hears a live room and is heard after promotion; join result codes are visible; a short
SPIKE.md on the branch lists what worked, the addon size, the startup cost and the open problems. STOP for owner review.
```

### Task 23.7 — Native path: VoiceTransport abstraction + full parity

```text
After the owner approves the spike.
1. Add src/audio/voiceTransport.ts: interface VoiceTransport { join, leave, promote, demote, setMuted,
   onVolumeLevels, onRemoteMute, onConnectionProblem, isJoined, isSpeaker, currentChannel }. agoraVoice becomes a thin
   facade that delegates to WebVoiceTransport (today's agora-rtc-sdk-ng code, moved) or NativeVoiceTransport (the voice
   host). Controllers (roomCtl, studioCtl, settingsCtl) keep calling agoraVoice; no call-site changes beyond imports.
   Selection: Settings › Advanced "Voice engine: Web | Native" (default Native once 23.8 passes); sandbox keeps a fake
   transport.
2. Remote audio into the Web Audio graph (recording, per-user volume, spatial audio, meters): use the native audio
   frame observer (onPlaybackAudioFrameBeforeMixing, per uid, 48 kHz, 10 ms frames); stream PCM to the main window over
   the MessagePort as transferable ArrayBuffers; feed an AudioWorklet (public/remote-pcm-processor.js, ~100 ms ring
   buffer, drop on overflow) through a new audioEngine.addRemotePcmSource(uid) that returns a node. Silence native
   playout (e.g. adjustPlaybackSignalVolume(0)) so audio is not heard twice.
3. Local broadcast (effects, soundpad, music mode, external input): capture audioEngine's broadcast mix with an
   AudioWorklet (public/broadcast-pcm-processor.js) → 10 ms PCM frames → voice host → external/custom audio source
   (pushAudioFrame in the v4 media engine; publish the custom audio track instead of the microphone track). Mic capture
   stays in Web Audio (device selection, effects); the native engine must not open the mic itself.
4. Remote mute badges from onRemoteAudioStateChanged / onUserMuteAudio; volumes from onAudioVolumeIndication.
5. Latency budget: at most 150 ms added on the remote path; log underruns/overruns per minute (shape only).
6. Tests: unit-test the PCM ring buffer and frame chunking (pure TS); BDD audio_studio and room_listener scenarios run
   against the fake transport; existing tests stay green.
Acceptance: every room/studio feature works on Native exactly as on Web (record a room, per-user volume, effects heard
by others, soundpad, external input); no double audio; under 10 % CPU on the owner's machine while listening.
Commit per sub-step.
```

### Task 23.8 — Native path: packaging and release

```text
1. electron-builder: asarUnpack the agora addon and its DLLs (node_modules/agora-electron-sdk/**/*.node, **/*.dll);
   add voice-host.html and its bundle to files. Keep the web SDK chunk while the Web engine exists.
2. npm run dist:dir, then test:e2e:packaged covers: the app starts, the voice host window loads the addon, a sandbox
   room works.
3. Record the installer size before/after in README. Windows x64 first; macOS only after a separate owner decision.
4. Crash safety: if the addon fails to load, fall back to the Web engine automatically and show a one-line notice.
Acceptance: the packaged app plays a live room with the Native engine on a clean Windows user account. Commit.
```

## Phase 24 — Agora feature completeness (owner review 2026-10-12: "agora implementasyonu eksik")

> **2026-11-29 re-scope.** Web path confirmed by the owner (Q-23: live room audio works). Ignore every "Native
> equivalent" line. 24.1 steps 1 and 3 are partly done (extras track exists for VB-Cable / system audio) — run
> **Task 24.1b** below instead of 24.1. 24.2–24.7 are unchanged and still open. The gap analysis below is from
> 2026-10-12; the current one is "Re-baseline 2026-11-29" (G-19 … G-21).

### Task 24.1b — Pads and voice effects into the room; prove the extras track sends (G-19, G-20, G-21)

```text
Files: src/audio/agoraVoice.ts, src/audio/audioSetupWizard.ts (extrasCaptureMode), src/audio/agoraPublishPlan.ts,
src/audio/audioEngine.ts (getBroadcastExtrasTrack, refreshExtrasDestination, wireMicEffects, soundpadGain),
src/app/settingsCtl.ts (Connection status), src/i18n/{en,tr}.ts, features/room_host.feature (read only).

1. Measurement first (G-21). Add agoraVoice.getSendStats(): for each published local track return
   { kind: 'mic'|'extras', sendBitrate, sendVolumeLevel, muted } from client.getLocalAudioStats() and
   track.getVolumeLevel(). Settings › Advanced › Connection status shows "Broadcast extras: sending ✓/✗"
   (✓ = sendBitrate > 0 AND sendVolumeLevel > 0 within the last 3 s while a pad plays). Refresh every 1 s only while the
   panel is open and the window is visible. Log the shape (numbers only) once per publish to api-log kind 'audio'.
   Before creating a custom track: await audioEngine.ensureAudioContext(); the AudioContext must be 'running' and
   48000 Hz — log both.
2. Pads without an external device (G-19). Change extrasCaptureMode to return 'custom-dest' when no external device
   is chosen BUT the user is a speaker and audioEngine has pads loaded (new pure fn
   extrasCaptureModeFor({deviceId, systemId, padsLoaded, isSpeaker}) in agoraPublishPlan.ts; keep the old function as a
   wrapper so callers compile). Publish lazily: create/publish the extras custom track on the FIRST pad play in a room
   (not at join), unpublish after 60 s of silence on the extras bus (avoid an always-on second stream).
   Ensure soundpadGain → extrasDest is connected in refreshExtrasDestination for this mode.
3. If step 1 shows custom tracks send 0 bitrate on this machine: STOP, revert step 2, write the numbers under Q-19
   in "Questions for the owner" and continue with 24.2.
4. Voice effects (G-20). When voiceEffects.applied !== 'none' and the user is a speaker:
   - preferred: build the processed voice from the SDK mic MediaStreamTrack (already adopted into Web Audio) →
     effect chain → a MediaStreamAudioDestinationNode → createCustomAudioTrack, publish it, and
     localAudioTrack.setEnabled(false) on the raw mic (keep the raw track object so mute signalling still works via
     setMuted on the custom track). When the effect goes back to 'none', republish the raw mic (reuse the music-mode
     republish path; keep mute with keepMicMuteOnRepublish).
   - Pure helper voicePublishPlan({effect, musicMode, customTrackSends}) → 'raw-mic' | 'processed-custom'
     in agoraPublishPlan.ts with unit tests. If customTrackSends is false (step 1), always 'raw-mic' and show
     "Voice effects are heard only by you" (en) / "Ses efektleri yalnızca sana duyulur" (tr) next to the effect picker.
5. Tests: unit tests for extrasCaptureModeFor and voicePublishPlan (tests/agoraPublishPlan.test.ts); BDD
   room_host "the broadcast mix sent to Agora contains the soundboard signal" must pass with the fake transport
   asserting the extras track is published after a pad plays (features/support/fakeAgora.ts may gain a
   publishedTracks list; do not edit the .feature).
Acceptance: Connection status shows "sending ✓" while a pad plays with NO external device; owner's phone in the same
room hears the pad and the voice effect (manual, note result in the commit message). tsc, lint, npm test, build green.
Commit "24.1b: pads and voice effects reach the room".
```

```text
Context: Phase 23 only makes the voice connection work. This phase covers what Agora gives us once connected.
Gap analysis of src/audio/agoraVoice.ts (2026-10-12, 429 lines):
- Present: join/leave, audience↔host, createMicrophoneAudioTrack publish (AEC/ANS/AGC, music profile), local mute,
  remote mute (user-published/unpublished, user-info-updated), volume-indicator, connection-state + exception logging.
- Missing or broken:
  1. Only the raw mic is published. Soundboard, music mode, external input (Phase 20) and voice effects never reach the
     room — features/room_host.feature "the broadcast mix sent to Agora contains the soundboard signal" is not met.
  2. No token lifecycle (token-privilege-will-expire / did-expire): long rooms drop silently.
  3. No reconnect strategy and no quality signal (network-quality, RECONNECTING, getRTCStats / remote audio stats).
  4. No device hot-swap (AgoraRTC.onMicrophoneChanged / onPlaybackDeviceChanged, track.setDevice).
  5. Speaking rings use volume-indicator, which fires only every ~2 s — too slow for "who is talking".
  6. No lifecycle hygiene: leave on quit / sleep, rejoin on resume.
  7. No noise suppression beyond the browser's ANS.
Order: run after 23.4 (web path). If the owner picked the native path, do each task against NativeVoiceTransport
(23.7); each task names the native equivalent. Same logging rules as Phase 23 (shapes only, no tokens or app ids).
```

### Task 24.1 — Publish the whole broadcast mix, not only the mic

```text
1. Keep createMicrophoneAudioTrack for the voice (it gives Agora's AEC/ANS/AGC and the "native" mute signalling).
   Publish a SECOND audio track built from audioEngine's broadcast bus WITHOUT the mic: soundboard, music bed,
   voice-note playback, external input (Phase 20). Agora Web publishes several audio tracks and mixes them
   (client.publish([micTrack, mixTrack])). Expose audioEngine.getBroadcastExtrasTrack(): MediaStreamTrack from a
   MediaStreamAudioDestinationNode fed by those sources only.
2. Voice effects: when a broadcast voice effect is active, the processed voice must be what others hear. Do it with
   the SDK's audio processing pipe if available in the installed version (localAudioTrack.pipe(processor)
   .pipe(track.processorDestination)) — otherwise publish the processed voice as the custom track and set the mic track
   to setEnabled(false) while the effect is on. Pick one, document it in a comment.
3. The old comment says custom tracks were "joining + flipping mute badges but remotes heard nothing". Before
   shipping, prove the mix track carries audio: log getLocalAudioStats()[trackId].sendBitrate > 0 and
   sendVolumeLevel > 0 while a soundboard pad plays; AudioContext must be 'running' (resume on first user gesture)
   and use 48 kHz. Add that check to Connection status ("Broadcast extras: sending ✓/✗").
4. Mute semantics: local mute mutes the mic track only; soundboard/music keep playing unless "Mute everything" is used
   (match the existing studio UI; ask the owner if the UI does not define it).
5. Native equivalent: mic via the engine; extras via pushAudioFrame on a custom audio track (23.7 step 3).
Acceptance: a second account (or the owner's phone) in the same room hears voice + a soundboard pad + music mode;
room_host.feature soundboard scenario passes (sandbox: the fake transport asserts two published tracks). Commit.
```

### Task 24.2 — Reconnect and connection quality

```text
1. connection-state-change: RECONNECTING → room banner "Reconnecting…" (en + tr: "Yeniden bağlanılıyor…"),
   CONNECTED clears it. DISCONNECTED with a reason other than LEAVE / UID_BANNED / CHANNEL_BANNED → auto-rejoin with
   backoff (2 s, 5 s, 15 s; max 3), fetching a fresh token through the existing join_channel call (observed route).
   UID_BANNED / CHANNEL_BANNED → leave the room UI with a clear message, no retry.
2. network-quality event (uplink/downlink 0–6): small quality dot in the room bar (theme tokens only) with a tooltip.
3. Connection status (Settings › Advanced): getRTCStats() (RTT, send/recv bitrate, duration) and, per remote speaker,
   getRemoteAudioStats() packet loss + end-to-end delay; refresh every 2 s only while the panel is open and the window
   is visible (polling rule).
4. Cloud proxy: only on CAN_NOT_GET_GATEWAY_SERVER or repeated gateway ws failures (see 23.2); log is-using-cloud-proxy.
5. Native equivalent: onConnectionStateChanged, onNetworkQuality, onRtcStats, onRemoteAudioStats; setCloudProxy.
6. Tests: pure reconnect policy (reason → action, backoff schedule) in src/audio/agoraErrors.ts; BDD room_listener
   "network drop reconnects" with the fake transport.
Acceptance: unplugging the network for 10 s shows the banner and recovers without user action. Commit.
```

### Task 24.3 — Token lifecycle

```text
1. Handle token-privilege-will-expire and token-privilege-did-expire. Log when they fire relative to join (minutes),
   shape only — this is the first evidence of the token lifetime; note it in docs/api/realtime.md.
2. will-expire → get a fresh token from join_channel (the only observed source; do not invent a refresh endpoint) and
   call client.renewToken(token). If join_channel side effects make that unacceptable (check api-log: does a second
   join_channel change speaker status or post a system message?), fall back to a clean leave + join at did-expire,
   preserving role and mute state.
3. Native equivalent: onTokenPrivilegeWillExpire / onRequestToken → renewToken.
Acceptance: a room kept open past the token lifetime keeps audio (or recovers within 5 s); evidence recorded. Commit.
```

### Task 24.4 — Device hot-swap

```text
1. AgoraRTC.onMicrophoneChanged: if the active mic is unplugged, switch to the default via localAudioTrack.setDevice()
   (no unpublish/republish); toast "Microphone changed to <label>". A newly plugged device does not auto-switch.
2. Settings › Audio input change while in a room → setDevice() on the live track, not a republish.
3. AgoraRTC.onPlaybackDeviceChanged: remote audio plays through the Web Audio graph, so route it with
   audioEngine.setOutputDevice (setSinkId); fall back to default when the chosen output disappears.
4. Native equivalent: getAudioDeviceManager().setRecordingDevice / setPlaybackDevice, onAudioDeviceStateChanged.
Acceptance: unplugging a USB mic mid-room keeps the owner audible on the built-in mic within 2 s. Commit.
```

### Task 24.5 — Responsive speaking indicators

```text
1. volume-indicator stays as a fallback, but speaking rings come from per-remote levels sampled every ~150 ms:
   remoteTrack.getVolumeLevel() (or the AnalyserNode audioEngine already has per remote track — prefer one source,
   do not run both). Local speaker: localAudioTrack.getVolumeLevel().
2. Threshold + 300 ms hold so rings do not flicker; update only changed avatars (no full re-render); pause when the
   window is hidden.
3. Native equivalent: enableAudioVolumeIndication(150, 3, true) + onAudioVolumeIndication.
Acceptance: rings follow speech with no visible lag; CPU unchanged within noise. Commit.
```

### Task 24.6 — Lifecycle hygiene

```text
1. Leave the Agora channel on: app before-quit (main → renderer IPC, await leave with a 2 s cap), main window close,
   and powerMonitor 'suspend'. On 'resume', if the room is still open, rejoin with a fresh token (24.2 path).
2. Exactly one client instance; join while joined awaits the previous leave (already partly done — add a test).
3. No ghost users: verify the user disappears from the stage for others after quit (manual check, note in PR).
Acceptance: quitting mid-room removes the owner from the room for others within a few seconds. Commit.
```

### Task 24.7 — Noise suppression option

```text
1. Evaluate agora-extension-ai-denoiser (Agora's web AI noise suppression). Check: package size, WASM loading under our
   CSP (needs 'wasm-unsafe-eval' in script-src only — no other CSP change), license terms for this app.
   If any check fails, STOP and report instead of adding it.
2. If OK: Settings › Audio "AI noise suppression" (off by default), applied via the track processor pipe; disabled
   automatically in music mode.
3. Native equivalent: setAINSMode(true, mode).
Acceptance: toggle works live without republish; music mode bypasses it. Commit.
```

### Out of scope for Phase 24 (document, do not build)

```text
- Agora cloud recording, RTMP push / live streaming (ST-9 Restream), channel media relay: need Clubhouse's App
  Certificate or server-side permissions we do not have. Local recording through Web Audio already exists.
- Agora RTM: join_channel returns rtm_token, but realtime currently comes from PubNub. Only investigate RTM through a
  capture (does clubhouse.com open an RTM connection in the 23.3 A/B window?) — never invent RTM usage.
- Channel encryption: if the 23.3 capture shows clubhouse.com calling setEncryptionConfig, that becomes a Phase 23.4
  item (join would succeed but audio would be silent without it).
```

---

## Phase 25 — State truth + voice diagnostics leftovers (2026-11-29)

```text
Context: "Re-baseline 2026-11-29" at the top of this file. No owner involvement. No live traffic.
Rules: Project context + Phase 23 logging rules (shapes only: lengths, ≤4-char prefixes, key names; never tokens,
app ids, phone numbers, cookies).
```

### Task 25.1 — Make the docs match the code

```text
1. docs/product/PRD.md §4 catalog "Today" column — change ONLY rows where the code proves a different state, and add
   a footnote "re-baselined 2026-11-29 from code; live state per Phase 29":
   - ST-3 soundboard: add "(local only unless an external/system-audio device is chosen — G-19)".
   - ST-7 voice effects: add "(local only — G-20)".
   - RH-2 speak: keep ✅*.
   Do not promote any 🧪 row to ✅ — that needs live evidence (Phase 29).
2. docs/product/DESIGN.md §8 gap table: add rows G-19, G-20, G-21 (text from the re-baseline block), status Open,
   owner "24.1b". Add G-22 "PubNub disconnect reason not logged" (→ 26.1) and G-23 "Sign-in window sandbox:false"
   (→ 27.1).
3. docs/product/DESIGN.md §5.2 Agora: one paragraph describing the current publish model (SDK mic track + optional
   extras track; when each is published), copied from the re-baseline facts.
Acceptance: npm run test:trace green (trace links PRD ↔ features ↔ tasks). Commit "25.1: re-baseline docs".
```

### Task 25.2 — Voice diagnostics leftovers from 23.2

```text
Files: src/audio/agoraVoice.ts, new src/audio/agoraErrors.ts, src/app/settingsCtl.ts, src/ui/views/settings.ts,
src/app/clubboxApp.ts, src/i18n/{en,tr}.ts, tests/agoraErrors.test.ts, features/room_listener.feature (read only).
1. src/audio/agoraErrors.ts (pure, no SDK import):
   classifyAgoraError(code: string | undefined, reason?: string):
     'network-block' (CAN_NOT_GET_GATEWAY_SERVER, WS_ERR, WS_ABORT not caused by LEAVE, NETWORK_ERROR, NETWORK_TIMEOUT)
     | 'auth' (INVALID_TOKEN, TOKEN_EXPIRED, INVALID_VENDOR_KEY, INVALID_APP_ID, DYNAMIC_KEY_*)
     | 'banned' (UID_BANNED, CHANNEL_BANNED, IP_BANNED)
     | 'device' (NOT_READABLE, PERMISSION_DENIED, DEVICE_NOT_FOUND, MEDIA_OPTION_INVALID)
     | 'left' (LEAVE)
     | 'unknown'.
   reconnectPolicy(kind, attempt) → { action: 'rejoin' | 'fresh-token-rejoin' | 'stop' | 'none', delayMs } with
   backoff 2 s, 5 s, 15 s and max 3 attempts (used by 24.2). Unit-test every branch.
2. join() failure and connection-state-change log the classification next to the code (api-log kind 'audio').
3. Log level: setLogLevel(3) by default; setLogLevel(1) only in dev builds (import.meta.env.DEV) or when
   localStorage 'clubbox.agoraDebug' === '1'. Settings › Advanced gets "Verbose voice log" (tr: "Ayrıntılı ses
   günlüğü") bound to that key; takes effect on the next room join (say so in the hint text).
4. Rename i18n key agoraDnsFailed → agoraConnectionLost in en.ts, tr.ts and clubboxApp.ts. When the classification is
   'banned' show a new key agoraBanned ("You can't join this room's audio." / "Bu odanın sesine katılamıyorsun.") and
   do not suggest rejoining; 'device' → the existing microphone error strings.
5. Settings › Advanced › Connection status: the Agora row shows the last join result as "<classification> · <code>"
   (or "Joined"), not only ✓/✗.
6. BDD: if room_listener.feature already has a "voice failure shows its reason" scenario, make it pass via
   features/support/fakeAgora.ts (simulate code INVALID_TOKEN). If it does not exist, do NOT add it to the feature
   file — add a unit test instead and write a question for the owner.
Acceptance: tsc, lint, npm test, build green; grep finds no agoraDnsFailed. Commit "25.2: classify Agora errors".
```

### Task 25.3 — Remove stale comments and dead fallbacks in the voice path

```text
1. agoraVoice.ts: delete the "INFO while diagnosing live join; revert to 3 when stable" comment (25.2 handles level).
   Keep the top-of-file comment about no join timeout (it is the decision record) and append
   "(decided 2026-10, see CURSOR_TASKS re-baseline 2026-11-29)".
2. Hard-coded appId fallback: keep it, but (a) move it to a named constant AGORA_APP_ID_FALLBACK next to the other
   bundle-derived config defaults in src/api/client.ts, (b) verify logAgora logs 'source=fallback' when it is used,
   (c) never print the value. Unit test: the config (crawler) value wins over the fallback.
3. README: "Known log noise" note — Agora "-105 Failed to resolve address … edge.agora.io" lines come from IPv6 AAAA
   lookups and are harmless (see docs/history/agora-voice-dns-fix.md). Only if README has no such note yet.
Acceptance: green suite. Commit "25.3: voice path cleanup".
```

### Task 25.4 — Keep enough request-log history to verify

```text
Problem: the owner's api-log holds only three day files (11-14, 11-26, 11-27); room paths were never logged in that
window, so triage cannot promote them.
1. electron/apiLog.cjs: read the current pruning rule (unlinkSync of the oldest file). Keep at least 14 day files or
   5 MB total, whichever is smaller; make both named constants and unit-test the pruning (electron/apiLog.test.cjs).
2. Settings › Advanced › API Health: a line "Request log: N days, X KB" and a button "Open log folder"
   (shell.openPath on userData/api-log via an IPC that takes no arguments; add it to the electron/ipcGuard.cjs
   allow-list). en + tr strings.
Acceptance: green suite. Commit "25.4: api-log retention".
```

## Phase 26 — Realtime (PubNub) robustness (2026-11-29)

```text
Evidence: the owner's api-log has 5× pubnub_status { status: 0, error: "disconnected" } and no reason.
electron/pubnubClient.cjs pollOnce() catches the error and calls scheduleReconnect(reason), but the reason never
reaches main.cjs logRealtimeShape (it only logs 'reconnecting' / 'disconnected'). A 401/403 (expired pubnub_token)
is retried forever with backoff instead of refreshing the token.
```

### Task 26.1 — Log why PubNub dropped

```text
1. pubnubClient.cjs: emitStatus carries { reason, httpStatus } from scheduleReconnect (httpStatus parsed from
   "PubNub HTTP <n>"; reason one of: http_<n>, invalid_json, network, timeout, aborted).
2. main.cjs onStatus: logRealtimeShape gets error: reason and status: httpStatus || 0. Shapes only — never the URL
   (it contains the subscribe key and the auth token).
3. Unit tests in electron/pubnubClient.test.cjs for each reason.
Acceptance: green suite. Commit "26.1: PubNub drop reasons".
```

### Task 26.2 — Recover from auth failures instead of looping

```text
1. On httpStatus 401 or 403: stop the loop, emit { connected:false, reason:'auth' } once, and let the renderer
   refresh (existing 'clubbox:pubnub-status' channel). The renderer re-reads pubnub_token from POST /web_api/me
   (observed; me returns pubnub_token + pubnub_origin) or from the room's join_channel snapshot, then restarts the
   subscription (src/api/realtimeRoomCoordinator.ts / src/api/pubnubRoomSource.ts). At most one refresh per 5 min;
   after a second auth failure show the existing realtimeReconnecting banner with the Refresh (Ctrl+P) hint and stop.
2. On 400 caused by a channel without grant (channel_speakers.* when not a moderator): drop that channel and
   resubscribe without it (docs/api/realtime.md already says subscribing without the grant fails) — test it.
3. Pause the loop when the window has been hidden > 2 min and the user is not in a room (polling rule).
4. Tests: unit (pubnubClient), BDD room_realtime with features/support/fakePubnub.ts returning 403 once.
Acceptance: green suite; no tight retry loop on 403 in the fake. Commit "26.2: PubNub auth recovery".
```

## Phase 27 — Electron hardening (2026-11-29)

### Task 27.1 — Sandbox the sign-in window and its popups

```text
electron/main.cjs ~L655–L690: signInWindow and its child windows set sandbox:false. electron/signinPreload.cjs only
requires `webFrame` from 'electron', which sandboxed preloads may use.
1. Set sandbox:true on both. If signinPreload.cjs uses anything not available in a sandboxed preload (fs, path,
   process.env beyond what is exposed), move that to main via ipcRenderer and validate the channel in
   electron/ipcGuard.cjs.
2. Popups from the sign-in window: keep setWindowOpenHandler; make sure every child also gets the will-navigate
   guard (isClubhouseHttps) — add it if missing.
3. Extract all webPreferences objects into named constants in a new electron/windowPrefs.cjs and unit-test that each
   has contextIsolation:true, nodeIntegration:false and sandbox !== false (electron/windowPrefs.test.cjs, added to
   test:unit in package.json).
4. Manual: the owner signs in once with the TR phone flow (phoneAuthFix still works); note it in the commit.
Acceptance: test:unit green; e2e sandbox-smoke green. Commit "27.1: sandbox sign-in windows".
```

### Task 27.2 — IPC and CSP review

```text
1. List every ipcMain.handle / ipcMain.on in electron/main.cjs (22 today). For each: sender check through ipcGuard
   (app origin only), argument validation (type, length caps), and no path/URL taken from the renderer without an
   allow-list. Fix gaps; one guard test per handler group.
2. index.html CSP: confirm no bare https:/wss: sources and no 'unsafe-eval'. ('wasm-unsafe-eval' belongs to 24.7.)
3. Write the table (channel → guard → validation) into docs/product/DESIGN.md §1 Constraints as "IPC surface".
Acceptance: green suite. Commit "27.2: IPC surface review".
```

## Phase 28 — Split the four largest files, no behaviour change (2026-11-29)

```text
Rule for every 28.x task: pure moves. No renamed public methods, no logic edits, no new features. Before: run
npm test and note the counts. After: identical counts; tsc, lint, build and test:e2e green. One commit per task.
If a move needs a logic change to compile, stop and leave it for a separate task.
```

### Task 28.1 — src/app/clubboxApp.ts (2408 lines → ≤ 900)

```text
Move cohesive blocks next to the existing controllers and wire them through src/app/wireControllers.ts:
- Agora / PubNub event wiring (onRemoteMute, onConnectionProblem, pubnub status) → src/app/realtimeWiring.ts
- toast / banner / render scheduling helpers → src/app/uiFeedback.ts
- sign-in window state + auth gate glue → src/app/authCtl.ts (src/app/authGate.ts stays pure)
- keyboard shortcut registration → src/app/shortcutsCtl.ts (src/shortcuts.ts stays the key map)
```

### Task 28.2 — electron/main.cjs (1646 lines → ≤ 700)

```text
CommonJS modules under electron/: windows.cjs (main + sign-in windows, navigation guards; uses windowPrefs.cjs from
27.1), ipcHandlers.cjs (all ipcMain registrations), webSession.cjs (cookies, session adoption, dead-session recovery
from ef5de6d), realtime.cjs (PubNub wiring, bundle crawl → realtime-config.json), media.cjs (permission and
display-media handlers). The "electron/**/*" glob in package.json build.files already ships them — verify, and keep
"!electron/**/*.test.cjs".
```

### Task 28.3 — src/api/client.ts (1538 lines → ≤ 800)

```text
Move feature groups into src/api/client/*.ts as plain functions that take the client/transport: rooms
(join/leave/ping/hand/speaker/title/reactions), messages (conversations, house messages), social (profile, follow,
search), houses/replays. ClubhouseApiClient keeps request(), config, health and delegates with the same method names.
tests/contract.test.ts must pass unchanged.
```

### Task 28.4 — src/audio/audioEngine.ts (1514 lines → ≤ 800)

```text
Extract: soundpad (pads, hotkeys, soundpadGain) → src/audio/soundpad.ts; recorder + clip buffer →
src/audio/recorder.ts; external input (startExternal, adoptExternalTrack, duck) → src/audio/externalInput.ts.
audioEngine stays the graph owner and facade with the same public API. scripts/check-clip-worklet.mjs stays green.
```

## Phase 29 — Owner live-verification pass (decision gate) (2026-11-29)

```text
Why: the room paths (join, ping, hand, become_speaker, chat) and every community moderation route have no fresh live
evidence (re-baseline). The Hard rules forbid automating live actions, so the owner does this by hand; Clubbox only
logs (Verified by use, Task 12.2) and triage promotes or disables routes.
```

### Task 29.1 — Write the checklist and the triage expectations, then STOP

```text
1. Create docs/product/LIVE-CHECK.md: a numbered checklist the owner follows in ONE session (~20 min). Each line
   names the expected api-log endpoint and what "pass" looks like:
   Listener: join a public room (join_channel, agora_join ok) · hear audio · send a chat line (send_channel_message)
   · react (emoji_reaction) · raise + lower hand (audience_reply) · leave (leave_channel).
   Host (own room, friends-only, replays off): create (create_channel) · speak, the phone hears you · play a pad, the
   phone hears it (24.1b) · voice effect, the phone hears it · rename (set_channel_title).
   Moderation (Experimental actions ON; second account = the owner's phone): invite_speaker · mute_speaker ·
   make_moderator · uninvite_speaker · change_handraise_settings · invite_to_existing_channel · end_channel. Once each.
   Social: open the panels that call get_online_friends, get_notifications, get_events (Experimental ON).
   After: Settings › Advanced › API Health → "Copy redacted report", paste into docs/history/live-check-<date>.md
   (redacted shapes only).
2. npm run api:triage prints one row per checklist line: PASS (2xx seen), FAIL (status + classification) or
   NOT SEEN. Community routes with 2xx are promoted to observed in electron/webApiRoutes.json; 404/405 become
   unsupported (existing promotion logic — add a test if the "unsupported on 404" write-back is missing).
3. STOP. Under "Last autonomous run" write: "Waiting for owner LIVE-CHECK (Q-29)".
Acceptance: LIVE-CHECK.md exists; a triage dry-run on tests/fixtures/api-log/sample.jsonl prints the table.
Commit "29.1: live check protocol".
```

### Task 29.2 — Apply the owner's results

```text
Run only after docs/history/live-check-<date>.md exists.
1. npm run api:triage; commit the evidence changes in webApiRoutes.json plus regenerated docs (npm run api:docs).
2. Every FAIL becomes a failing test in tests/live-failures/ (existing pattern), then a fix, then a commit.
3. PRD "Today": rows whose endpoints all PASSED → ✅; rows whose community endpoints 404'd → "Available in the
   Clubhouse app" (the unsupported UI exists) and Priority "Won't (web)".
4. Phase 30 stays parked either way (owner, 2026-11-29). Record the fact only: if ANY community route answered 2xx,
   write "Phase 30 possible — ask owner" under Questions for the owner; otherwise write
   "Phase 30: Won't — /web_api does not accept mobile endpoint names (live-check <date>)" in the Status table.
Acceptance: green suite; Status table updated. One commit per step.
```

## Phase 30 — Community feature candidates (gated by 29.2) (2026-11-29)

```text
Source: stypr/clubhouse-py (PRD §1 source C). These names exist there and are NOT in electron/webApiRoutes.json
today (diff made 2026-11-29). Register each as evidence `community`, correct mutation flag, Experimental only, with a
sandbox case and a contract test that pins the body keys clubhouse-py sends. Never add anything from the PRD
"Won't do" table (unfollow, followers/following lists, talk/*, mobile host). UI only behind Experimental, with the
existing "Experimental" badge and first-use confirmation. One commit per task.
Acceptance for each task: route + contract test + sandbox case; BDD only if a matching scenario already exists in
features/ (otherwise unit tests + an owner question); tsc, lint, npm test, build green; PRD catalog row added with
Today 🧪 and Evidence C.
```

### Task 30.1 — Topics for the composer (DX-1)

```text
Route: get_all_topics (mutation:false). The composer topic picker appears only when the route is callable and
returns a non-empty list; selected ids go into create_channel.topic_ids (already an observed key). Cache the list in
localStorage for 24 h.
```

### Task 30.2 — Safety: block / unblock / report

```text
Routes: block, unblock (body user_id), report_incident (keep only the keys clubhouse-py sends). UI: profile drawer ⋯
menu → Block / Unblock (confirm), Report (reason text, confirm). Use blocked_ids from /me for the current state.
```

### Task 30.3 — Events: edit, delete, my events (HAL-8 extension)

```text
Routes: get_event, edit_event, delete_event, get_events_for_user, get_events_to_start. Edit/delete only for events
the user hosts, with confirmation, in Activity › Events. If an event-create name is not in clubhouse-py, do not
invent one.
```

### Task 30.4 — Profile editing

```text
Routes: update_bio, update_name, update_username, update_twitter_username, update_instagram_username (no photo
upload — multipart, no evidence). Own profile → Edit (inline fields, save per field, confirm on username change).
The bundle's talk/update_name and talk/update_username are Talk-only; do not reuse them here.
```

## Phase 31 — Mobile API transport, the Clubdeck path — WON'T (closed 2026-11-29)

```text
OUTCOME (measured 2026-11-29, do not retry): clubhouseapi.com is alive but mobile sign-in is reCAPTCHA-gated.
start_phone_number_auth returns success:true with a `send_rc_token` field, and NO SMS / voice call / resend is ever
delivered without a valid reCAPTCHA token (rc_token). The 2021 build (3389) is rejected as mandatory-update; the
current Android build (1026421 / 23.08.31) is accepted by check_for_update but that does not help: the code is still
withheld. The official app mints rc_token with Google's invisible reCAPTCHA bound to its own app signature; a
third-party client cannot obtain a legitimate token, and generating/solving/faking it is forbidden (Hard rules).
=> Phase 31 is closed as Won't. The tasks below are kept only as a record. Do NOT implement them. Moderation, events,
profile editing and block/report stay "Available in the Clubhouse app"; they only return if Clubhouse ships a web API.

--- original plan (not to be built) ---
Why: the web client cannot moderate, edit/delete events, edit the profile, or block/report (PRD §4.10). Clubdeck did
these through the mobile API (https://www.clubhouseapi.com/api). The owner accepted the risks (account action, phone
app signed out — "one active device", client-impersonation headers). PRD §4.10 MOB-1…MOB-3.

Hard limits for every 31.x task (from .cursor/rules/clubbox.mdc):
- Web session stays the default and keeps rooms, Agora audio, chat, hallway, studio. Mobile is used ONLY for actions
  the web cannot do, ONLY when the owner clicks, ONLY when Settings → Advanced "Mobile API (experimental)" is on.
- Never generate, solve, replay or fake reCAPTCHA (rc_token) or device attestation (SafetyNet / Play Integrity /
  App Attest). Send them as null exactly like clubhouse-py. If the server requires them → STOP, report, Phase = Won't.
- The phone number is typed by the owner into the app's own field and sent once; never stored, logged or committed.
  The SMS code likewise. The auth token is stored only with Electron safeStorage (encrypted) in userData; never logged
  (log length + "Token" prefix presence only), never sent to the renderer.
- No background polling on the mobile host and no calls at startup — the first call happens on a user action.
- Reference for names, headers and bodies: stypr/clubhouse-py clubhouse/clubhouse.py (PRD source C). Do not invent
  endpoints or keys that are not there.
```

### Task 31.1 — Feasibility spike (branch spike/mobile-api), then STOP

```text
Goal: answer one question with one read-only call — does the 2026 mobile API still let this app sign in without
reCAPTCHA/attestation, and answer an authenticated request?

1. electron/mobileApi.cjs (main process only; the renderer never sees the token):
   - Base URL https://www.clubhouseapi.com/api. Headers as clubhouse-py HEADERS: CH-Languages, CH-Locale,
     CH-AppBuild, CH-AppVersion, User-Agent, CH-DeviceId, CH-UserID, Authorization "Token <t>", Content-Type
     application/json, Accept application/json. Put build/version/UA in ONE constants block at the top.
     MEASURED 2026-11-29 (unauthenticated GET check_for_update, Android headers):
       - API alive (HTTP 200 via Cloudflare). Unauthenticated calls answer 401 {"detail":"Authentication credentials
         were not provided."} — same shape as the web API.
       - clubhouse-py's build 3389 / 1.0.1 → has_update:true, is_mandatory:TRUE (rejected). The server named
         app_version "23.08.31 (1026421)".
       - build 1026421 / version 23.08.31 / UA "clubhouse/android/1026421" → is_mandatory:FALSE (accepted); latest
         app_build reported: 1039007 (version string not returned).
     Use CH-AppBuild 1026421, CH-AppVersion 23.08.31, User-Agent "clubhouse/android/1026421". On startup of the mobile
     section (user click), call check_for_update; if is_mandatory becomes true, show "Mobile API needs a newer app
     version" and disable the mobile transport (no automatic version bumping).
   - CH-DeviceId: random UUID (upper case) created once and persisted in userData/mobile-device.json.
   - TR phone numbers (owner report 2026-11-29: no SMS otherwise): normalize BEFORE sending, same rule as
     electron/phoneAuthFix.cjs — accept 5xxxxxxxxx, 05xxxxxxxxx, 905…, +905…, +9005… and send "+90" + 10 digits.
     Export a pure normalizeTrPhone() from phoneAuthFix.cjs and reuse it (unit tests for all five input forms).
     Also offer "Resend SMS" (resend_phone_number_auth) and "Call me" (call_phone_number_auth) buttons.
   - Functions: startPhoneAuth(phone), resendPhoneAuth(phone), completePhoneAuth(phone, code) with body
     { device_token:null, rc_token:null, safety_net_nonce:null, safety_net_response:null, phone_number,
     verification_code }, checkForUpdate() (GET check_for_update?is_testflight=0 — read-only, tells us if the build is
     too old), getProfile(userId) (read-only), logout().
   - Token + user_id from complete_phone_number_auth → safeStorage.encryptString → userData/mobile-auth.bin.
   - Every response logged to the existing api-log with kind 'mobile', endpoint name, status, top-level key names
     (no values), and for errors the server's error_message text (it carries no secrets) — run it through
     electron/redact.cjs anyway.
2. IPC (validated in electron/ipcGuard.cjs; args type/length-checked): mobile:status, mobile:start-auth,
   mobile:resend, mobile:complete-auth, mobile:check-update, mobile:get-profile-self, mobile:logout. Returns only
   { ok, status, errorMessage?, keys? } — never the token.
3. UI: Settings → Advanced → "Mobile API (experimental)" toggle (off by default). When on: a short warning (en + tr):
   "Unofficial. Signing in here may sign your phone out of Clubhouse and may break Clubhouse rules. Use a spare
   account first." / "Resmi değil. Burada giriş yapmak telefonundaki Clubhouse oturumunu kapatabilir ve Clubhouse
   kurallarına aykırı olabilir. Önce yedek bir hesapla dene." Then: phone field, "Send code", code field, "Sign in",
   "Check app version", "Test: read my profile", "Sign out", and a status line (signed in / not, last status + error).
4. No sandbox/BDD changes needed for the spike beyond a unit test for header building and body shapes
   (electron/mobileApi.test.cjs, fetch stubbed). Do not add it to the release build yet: exclude
   electron/mobileApi.cjs from package.json build.files on this branch.
5. STOP. Write under "Last autonomous run": "31.1 ready on spike/mobile-api — owner: sign in and press the three test
   buttons, then paste the redacted API Health report". Then switch back to main and continue the Next run list.
Owner result → decision:
   - completePhoneAuth OK + getProfile 200 → "31.1 OK": continue 31.2.
   - check_for_update says an update is required, or 4xx "please update" → the owner looks up the current Android
     app version string in the Play Store and gives it to the agent; the agent updates the constants once and the
     owner retries. Second failure → Won't.
   - error mentions captcha / attestation / integrity / device verification → Phase 31 = Won't. Record it in PRD §4.10
     (MOB-1 Today "Won't — needs reCAPTCHA/attestation") and in this file. Delete nothing on main.
Acceptance: unit tests green on the branch; the owner can run the flow; commit on the branch only.
```

### Task 31.2 — Mobile transport inside the app (after "31.1 OK")

```text
1. electron/mobileApiRoutes.json: own route list with evidence 'mobile' for the routes Phase 31 uses (from
   clubhouse-py only): invite_speaker, uninvite_speaker, mute_speaker, make_moderator, block_from_channel,
   end_channel, change_handraise_settings, accept_speaker_invite, reject_speaker_invite, block, unblock,
   report_incident, get_event, edit_event, delete_event, get_events_for_user, update_bio, update_name,
   update_username, update_twitter_username, update_instagram_username, get_all_topics, get_followers,
   get_following, get_online_friends, get_notifications. Correct mutation flags; body keys pinned by contract tests
   (tests/mobileContract.test.ts) to clubhouse-py's bodies.
2. src/api/capabilities.ts: canCall(endpoint) resolves in this order — web route (observed/bundle) → mobile route
   (only when signed in to mobile and the toggle is on) → community web route (Experimental) → unsupported.
   Never send the same action to both transports. Same circuit breaker / 429 backoff / API Health for 'mobile'.
3. src/api/client.ts: a MobileTransport that calls the new IPC 'mobile:call' (route name + body; main validates the
   name against mobileApiRoutes.json and the body keys against the pinned list).
4. Sandbox: mobile routes answer from sandboxTransport like the community ones (sandbox must keep working).
5. Merge policy: when 31.2 is green, open a PR from spike/mobile-api to main; the owner merges (the agent never
   merges). Include electron/mobileApi.cjs in build.files in this PR.
Acceptance: tsc, lint, npm test, build green; with the toggle off, behaviour is identical to main (BDD unchanged).
```

### Task 31.3 — Moderation through mobile (MOB-2)

```text
1. Room details › Moderation and the stage context menus call the mobile routes when available: invite to stage,
   move to audience (uninvite_speaker), mute speaker, mute everyone (mute_speaker × N, 300 ms apart), make moderator,
   remove/block from room, hand-raise setting, end room (confirm). Body key `channel` = the room's channel string
   from the web join; user_id from the PubNub/web user list.
2. Unknown to verify on the first live use (log only, do not work around): does the mobile API accept a moderation
   call for a room this user joined through the web session? If it answers 4xx "not in channel" (or similar), STOP
   and write the exact status + error_message under Questions for the owner — do NOT add a mobile join_channel
   (that would put a second session of the same user in the room) without the owner's answer.
3. Feedback: each action ends in a toast (success / the server's error_message) and the PubNub stage update; no
   silent no-ops (PRD §6 Reliability).
4. BDD: features/room_moderation.feature scenarios run against the sandbox with the mobile transport selected
   (features/support may gain a "mobile signed in" world flag); do not edit the .feature files.
Acceptance: owner moderates a real room once (own room, phone as second account) — note the result per action in
docs/history/live-check-<date>.md; green suite. One commit per action group.
```

### Task 31.4 — Social extras through mobile (MOB-3)

```text
Re-use the UI specs of Phase 30 (30.1 topics, 30.2 block/unblock/report, 30.3 events edit/delete, 30.4 profile
edit), but bound to the mobile routes from 31.2 instead of community web routes. Followers/following lists
(get_followers, get_following) only for the signed-in user's own profile and only on click (no bulk crawling of
other users — PRD "Won't do" about scraping still applies). Same acceptance as Phase 30, evidence 'mobile'.
```

## Phase 32 — Microphone, music and audio setup (owner instruction, 2026-12-29)

```text
Branch fix/audio-phase-32. Order 32.1 → 32.7.
- Write failing tests first, then fix. Do not edit features/*.feature.
- Existing BDD steps for external audio only check flags in the test world. Test the real AgoraVoiceEngine /
  AudioEngine with fakes.
- Extend the fake SDK in tests/roomMic.test.ts: setVolume, track-ended, setEnabled(false) stops capture,
  createCustomAudioTrack, unpublish. Put 32.2–32.4 tests in tests/broadcastTracks.test.ts.
- npm test, npx tsc --noEmit, npm run lint, npm run build. If UI changed, also npm run test:e2e.
- One commit per task: "32.x: <summary>". Do not push. All UI strings in src/i18n/en.ts and tr.ts.
```

### Task 32.1 — Microphone reliability

```text
Files: src/audio/agoraVoice.ts, src/audio/audioEngine.ts, src/app/studioCtl.ts, src/app/clubboxApp.ts
1. Mic level never reaches the room: setMicVolume only changes the local micGain. Add agoraVoice.setMicSendVolume()
   and apply it on publish, device switch and slider input. After setVolume, the SDK's getMediaStreamTrack() returns
   the post-gain track. So call setVolume before adoptMicrophoneTrack, and use local gain 1 for an externally owned
   mic (0 when muted). Never apply gain twice, including on the processed-voice path.
2. ensurePublished returns true for a dead track. Listen to "track-ended", invalidate the track and republish. Do not
   rely on readyState: the setVolume output track always looks live.
3. Unplugging the default mic is missed, because activeMicDeviceId is "default" but the event carries the real device
   id. Recover to the default mic through the track-ended path and keep the mute state.
4. If the music-mode republish fails, the mic is lost while the UI shows it live. Retry once with the previous
   profile. If that fails, mute, show micStageFailed and re-render the cockpit. Do not report it as an API error.
5. republish can close a track that is still being published, or share an in-flight publish with the old profile.
   Serialize publish, republish, demote and device switch with ExclusiveAsync. Use a gate separate from sessionGate
   and never re-enter the same gate (deadlock).
6. setMusicMode opens the mic for listeners. Only restart the local mic if it is already live.
7. demoteToAudience must also call audioEngine.stopMicrophone() and releaseExternal().
8. When a mic switch in Settings fails: show a toast, restore the select and the saved preference to the device in
   use, and adopt the track the SDK reopened.
```

### Task 32.2 — Separate external and pad tracks

```text
Files: src/audio/agoraVoice.ts, agoraPublishPlan.ts, audioEngine.ts, src/app/clubboxApp.ts, studioCtl.ts
Bugs: pads never reach the room while a cable is selected; the 60 s timer unpublishes pads that are still playing;
the start of the first pad is lost while the track publishes; toggling music mode drops a playing pad.
1. Replace extrasAudioTrack with independent externalTrack and padsTrack. The SDK mixes multiple published audio
   tracks. extrasDest carries the soundpad only.
2. External mute, volume and ducking affect externalTrack only, applied once.
3. Start the 60 s pad timer only when activeVoices is empty.
4. Use one pad-play helper for clicks, hotkeys and global shortcuts: publish first (wait at most 1.5 s), then play.
   If publishing fails, play locally.
5. Keep or restore padsTrack across a music-mode change.
6. getSendStats reports external and pads separately and reads track.muted. Only a real custom track may set
   customTrackSends (today a cable mic track sets it too).
7. Call setVolume / setMuted only when the value changes, not every animation frame.
```

### Task 32.3 — Windows system audio

```text
Files: electron/main.cjs, src/audio/audioEngine.ts, agoraVoice.ts, externalDuck.ts, src/app/clubboxApp.ts
Items a and b were found by reading the code but not run. Reproduce them in real Electron first and record the
actual error in CURSOR_TASKS.md. If one does not reproduce, skip that fix and say so.
a. The permission request handler rejects "display-capture". Allow it for the main window on win32 only.
b. The renderer requests video but the handler returns only { audio: 'loopback' }; Electron can reject with "Video
   was requested, but no video stream was provided". Return a screen source too, and stop the video track
   immediately in the renderer.
c. In a room, startExternal is never called for system audio, and refreshExtrasDestination(true) does not reconnect
   the external source, so a silent track is published. Start capture when it is missing, and publish the loopback
   track directly with createCustomAudioTrack. On failure show a toast and never show it as live.
d. The echo guard compares against the literal "default". Resolve the default output to the real device by
   groupId/label before calling systemAudioCaptureAllowed. Block if it cannot be resolved. Keep that function's id
   comparison unchanged.
```

Measured 2026-12-29 in the real app (Electron 44, win32, sandbox profile), `getDisplayMedia({ audio: true, video: true })`:
- **a. Not reproduced — skipped.** The permission request handler receives `"media"` (mediaTypes `[]`), which it
  already allows. `"display-capture"` is never requested, and capture works without allowing it.
- **b. Reproduced — fixed.** Main: `TypeError: Video was requested, but no video stream was provided`
  (electron/main.cjs:242). Renderer: `AbortError: Invalid capture constraints`. With a screen source added, capture
  works and the audio track stays live after the video track is stopped.
- Also seen: loopback defaults to echoCancellation/noiseSuppression/autoGainControl on, mono. The renderer now asks
  for the same unprocessed stereo constraints as a cable input.

### Task 32.4 — Voice effects

```text
Files: src/audio/agoraVoice.ts, audioEngine.ts, agoraPublishPlan.ts
1. localAudioTrack.setEnabled(false) stops mic capture in the SDK, which starves the effect chain. Unpublish the raw
   track but keep it open, then publish the processed track. On error, publish the raw track again. Keep the mute
   state both ways.
2. Call syncVoiceEffectPublish after the first publish, so a saved effect works on join.
3. If customTrackSends is unmeasured, try the processed track and measure it while the user is unmuted and speaking.
   Fall back to raw if it sends nothing. Silence from a muted or quiet user is not a failure.
4. Rebuild voiceDest when its track has ended.
```

### Task 32.5 — Music setup wizard

```text
Files: src/audio/audioSetupWizard.ts, src/ui/components/audioSetupWizard.ts, src/app/clubboxApp.ts, src/i18n/en.ts, tr.ts
1. The loop guard compares an output id with an input id, but CABLE Input and CABLE Output have different ids. Match
   by groupId and cable label, and resolve the system default to the real device. Two "default" ids must not count
   as a match by themselves.
2. Setup 2 (mixer as mic) must offer music mode; otherwise AEC/ANS/AGC damage the music.
3. The cable check gives false passes. Open the draft device briefly with externalInputConstraints, measure level
   for 3 s and read its real getSettings(), then close it. If the device is already live, use its live level instead
   of opening it again. The send path passes only when sendBitrate > 0; outside a room show "will be tested in a
   room". Replace the "local tone" text with "play music into the cable".
4. Apply always reports success. Make setExternalAudioDevice and switchMicDevice results visible to applyAudioSetup.
   On failure keep the wizard open and name the device. Skip setDevice when the mic did not change. Route music
   changes through musicModeChain.
5. Add System audio to the external list; today the wizard shows "Off" but applies system audio.
```

Note 2026-12-29: on this machine Windows reports the same groupId for CABLE Output and the Realtek speakers. A known
cable label therefore decides first. When neither device has a known cable label, a shared groupId only warns (Q-32.5).

### Task 32.6 — Persistence and upload

```text
Files: src/audio/audioPrefs.ts, src/app/studioCtl.ts, src/app/clubboxApp.ts
1. Owner decision 2026-12-29: music mode is remembered after restart. Persist musicMode and soundpadVolume.
   Restoring music mode must not open the mic. Show the headphones warning when going on stage with music mode on.
2. Sound upload failures are silent. Catch them and show a clear toast. Use 🎵 instead of ⚠️ on success, and reset
   the input so the same file can be chosen again.
```

Also fixed 2026-12-29: toast text was white on white in the light theme (pre-existing), and the sounds panel still
described the old shared extras track.

### Task 32.7 — Live check, then STOP

```text
Add these steps to the live-check document under docs/ for the owner to run while listening on a second device.
Do not join rooms or mark results yourself.
1. Mic slider at 20% and 100% is clearly different.
2. Toggling music mode keeps audio and mute state.
3. Pads are heard while VB-Cable music plays, and a 90 s pad is not cut off.
4. Music mute does not silence pads or the mic.
5. System audio is heard without room echo.
6. Unplugging a USB mic recovers on the default mic within 2 s.
7. A voice effect is heard in the room.
8. The wizard blocks speakers set to CABLE Input.
```

## Phase 33 — Recording, diagnostics and room reliability (owner instruction, 2026-12-29)

```text
Branch fix/reliability-phase-33, from fix/audio-phase-32. Follows the ARCH-000 review (aefa9ea).
Owner decisions: reliability scope only; per-speaker volume and the private voice mode change listening only,
never the recording or clips.
- Failing tests first. Do not edit features/*.feature. One commit per task ("33.x: ..."). Do not push.
- Out of scope: single room kernel, Phase 28, new audio features, captions/AI, sign-in flow.
Baseline: unit 56 + 358, BDD 197 / 1141; npm audit 27 (2 critical, 8 high, 17 moderate).
```

Stage A
- 33.1 Electron 44 patch, install-electron before packaging, .nvmrc/engines, explicit strict.
- 33.2 Tests on the real roomCtl lifecycle; fix confirmed races and duplicate chat polling.
- 33.3 Stop an active recording when permission is gone.
- 33.4 Independent recording path.
- 33.5 Clip buffer, 5–55 s rule, evidence for the live clip permission.
- 33.6 In-app text prompt instead of window.prompt.
- 33.7 Bounded, redacted API Health; clipboard check.
- 33.8 Unknown RTC values.

Stage B
- 33.9 Recorder state machine.
- 33.10 Stream recordings to disk (Music/Clubbox), shutdown and recovery.

Stage C
- 33.11 Remaining dependencies, release output, release gates, CI.
- 33.12 Live check steps, then STOP.

### 33.11 notes
- `npm audit fix` (no `--force`) took the audit from 26 to 9 findings; runtime dependencies have 0. axios 1.23.0, follow-redirects 1.16.3.
- Remaining, all dev-only and not shipped in the app:
  - `tar` 7.x (high) under electron-builder 26 / node-gyp. The fix is tar 8, a major bump outside their range. It only unpacks build tooling.
  - `minimatch` and `semver` (moderate) under electron-builder and @cucumber/cucumber. npm's only offers are downgrades to electron-builder 25 and cucumber 7.
- Build output stays in `../clubdeck-app/release`. `release/` inside the repo was tried, but Cursor keeps the `.asar` files there open and the next packaging run fails with EBUSY.
- `npm run release:check` writes `reports/release.json`. `.github/workflows/ci.yml` has not run yet because nothing was pushed.
