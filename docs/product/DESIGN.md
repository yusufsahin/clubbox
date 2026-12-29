# Clubbox — Technical Design & Gap Analysis

_Version 1.0 · 2026-10-11 · Companion to `docs/product/PRD.md` (requirements) and `features/*.feature` (acceptance)._

This document describes how Clubbox binds to the Clubhouse web API, what the target architecture is, and which gaps exist in the code today. Every gap has an ID (G-xx) and maps to a task in `CURSOR_TASKS.md` Phase 11.

---

## 1. Constraints

| # | Constraint | Consequence |
| --- | --- | --- |
| C1 | No official API. Sources: captures (O), web bundle call sites (B), community clients (C) | Evidence ladder (PRD §2); endpoint registry carries evidence |
| C2 | Web session only (cookies + csrftoken in Electron's default session) | All calls go through the main-process `ch:request` IPC; no tokens in the renderer |
| C3 | Community Guidelines forbid bots/scripts/browser automation against the service | No scripted live actions, no reCAPTCHA automation, official polling rates |
| C4 | Owner should not be needed in the loop | Discovery from static bundles (§6), self-healing log + triage (Task 10.5), BDD on fakes |
| C5 | One active Clubhouse device at a time (Clubdeck manual) | Tell the user at sign-in that the phone may be signed out |
| C6 | Live sign-in uses a visible clubhouse.com `/signin` surface (BrowserView in the login shell); cookies + `POST /web_api/me`. No hidden reCAPTCHA automation, no mobile-token path. Desktop without `webSession` and without sandbox is login-only. | ACC-1 / ACC-7 |

### IPC surface (27.2)

Every `ipcMain.handle` / `on` used by the renderer: `isTrustedSender` (main window main frame + app document URL). No renderer-supplied filesystem paths. URLs opened via shell are hardcoded allow-lists (`ms-settings` / macOS privacy pane) or fixed `userData/api-log`.

| Channel | Guard | Validation |
| --- | --- | --- |
| `ch:request` | trusted sender | endpoint allow-list (`ipcGuard.isAllowedEndpoint`); `isPlainPayload` body; `pickHeaders` |
| `clubbox:pubnub-subscribe` | trusted sender | origin allow-list; channel name regex; token/channelId required |
| `clubbox:pubnub-resubscribe` / `unsubscribe` / `set-paused` | trusted sender | boolean pause only |
| `clubbox:api-log-append` | trusted sender | `sanitizeApiLogAppend` (length caps, keys only) |
| `clubbox:api-log-stats` / `open-api-log-folder` | trusted + `SHELL_CHANNELS` | no args; opens `userData/api-log` only |
| `clubbox:run-api-triage` | trusted sender | no args |
| `clubbox:shortcuts-get` / `set` | trusted sender | `sanitizeShortcuts` |
| `clubbox:set-zoom` | trusted sender | finite number clamped 0.5–2 |
| `clubbox:set-native-theme` | trusted sender | `system` \| `light` \| `dark` |
| `clubbox:desktop-notification` | trusted sender | title ≤120 / body ≤500 |
| `clubbox:open-signin` / embedded-signin-* / `close-signin` | trusted sender | bounds normalized |
| `clubbox:has-web-session` / `clear-web-session` / `connection-status` / `ensure-realtime-config` / `mic-access-status` | trusted sender | no free-form paths |
| `clubbox:open-mic-settings` | trusted sender | OS settings URL hardcoded |
| `clubbox:lifecycle-done` | trusted sender | main→renderer lifecycle reply |

CSP (`index.html`): no bare `https:` / `wss:` in `img-src` / `connect-src`; no `'unsafe-eval'`. `'wasm-unsafe-eval'` (+ `blob:`) is in `script-src` for Agora AI denoiser WASM (24.7).

---

## 2. Target architecture

```
┌──────────── Renderer (Vite, vanilla TS) ─────────────────────────────────────┐
│ Views (src/ui/views/*)  ← render(state) only, no API calls                    │
│        ▲ state                    │ intents (data-action)                     │
│ Controllers (src/app/*)  HallwayCtl · RoomCtl · MessagesCtl · ProfileCtl ·    │
│                          ActivityCtl · StudioCtl · SettingsCtl                │
│        │ use cases                                                            │
│ Domain services (src/domain/*)                                                │
│   RoomSession (state machine §4) · Presence · ChatStream · Reactions ·        │
│   ConversationService · DiscoveryService                                       │
│        │                                                                      │
│ API layer (src/api/*)                                                         │
│   EndpointRegistry ← electron/webApiRoutes.json (path, method, evidence,      │
│                      mutation, request schema, response mapper)               │
│   ApiClient.call(name, params) → guard (canCall, breaker, backoff) →          │
│   Transport (IPC) → mapper → typed result | ApiError                          │
│   RealtimeHub: PubNubClient (via main) + AgoraFacade                          │
│   Sandbox = a Transport implementation (fixtures), not if-branches            │
└───────────────────────────────────────────────────────────────────────────────┘
┌──────────── Main process (Electron) ─────────────────────────────────────────┐
│ ch:request (allowlist from webApiRoutes.json) · pubnub:subscribe/publish IPC  │
│ request log (redacted, Task 10.5) · bundle crawler (§6) · safeStorage         │
└───────────────────────────────────────────────────────────────────────────────┘
```

Key decisions:
- **D1 Endpoint registry as single source.** Every endpoint is declared once: `{name, path, method, evidence, mutation, request: zod-like schema, map: (json) => Domain}`. `ApiClient` has no per-endpoint methods with hand-built bodies; controllers call `api.call('join_channel', {channel})`. Contract tests iterate the registry.
- **D2 Sandbox is a transport.** Remove `if (useSandbox)` branches and `sandbox*` methods from `ClubhouseApiClient`; the sandbox becomes `SandboxTransport` answering the same endpoint names from `sandboxData.ts`. Live and sandbox then run the same code path, which is what the BDD suite exercises.
- **D3 Room lifecycle is a state machine** (§4), not flags spread over `main.ts`.
- **D4 Realtime first, polling as fallback.** PubNub drives stage/chat/reactions; polling only when PubNub is unavailable, at ≥ 15 s.
- **D5 Split `main.ts` (~2,300 lines)** into controllers; views stay pure render functions.

---

## 3. API binding map

Legend — Evidence: O observed · B bundle call site · C community · ? to discover (§6). Status today: ✅ wired live · 🟡 wired but blocked/partial · 🧪 sandbox only · ❌ none.

### 3.1 Session & profile

| Endpoint | Method | Request | Response → domain | Evid. | Today | Used by |
| --- | --- | --- | --- | --- | --- | --- |
| me | POST | {} | user_profile, pubnub_token, pubnub_origin, feature_flags, user_settings, has_unread_notifications, default_room_title_options | O | ✅ | Session, Realtime |
| get_profile | POST | user_id | profile counts, mutual_follows[], mutual_cofollows[], social_clubs[], follows_me, chatting_with | O | ✅ | ProfileCtl |
| follow | POST | `{user_id, source}` (source: 4) | ack | B | ✅ ProfileCtl | ProfileCtl |
| unfollow | — | not in web client | — | — | Decided: non-clickable “Following” in live (SO-1) | — |
| search | POST | query, limit_to_object_types | hits (users/rooms/clubs) | O | ✅ | Discovery |

### 3.2 Hallway & discovery

| Endpoint | Method | Request | Response → domain | Evid. | Today | Used by |
| --- | --- | --- | --- | --- | --- | --- |
| get_feed_v3 | POST | `{next_cursor}` only (no server topic filter — local chips final) | items[].channel, available_topics, next_cursor | O | ✅ first page + load-more scroll | HallwayCtl |
| get_create_channel_targets | POST | {} | channel_capabilities per privacy type, clubs[], events[], web_listening_default_on, channel_chat_default_on | O | ✅ drives composer (G-11 closed) | Composer |
| get_edge_stories | GET | – | activities | O | ✅ | ActivityCtl |
| get_group_suggested_invites | POST | {} | suggestions, next_cursor | O | ✅ | Ping picker |
| hide_channel | POST | channel, hide | ack | C | ✅ hallway hide | HallwayCtl |
| get_events | GET | is_filtered, page_size, page | events | C | ✅ experimental Events tab | Events |
| get_notifications | GET | page_size, page | notifications | C | ✅ experimental merge into Activity | ActivityCtl |
| get_online_friends | POST | {} | users + current channel | C | ✅ experimental presence (G-07 closed) | Presence |

### 3.3 Room

| Endpoint | Method | Request | Response → domain | Evid. | Today | Used by |
| --- | --- | --- | --- | --- | --- | --- |
| create_channel | POST | documented keys + optional `social_club_id`, `handraise_permission`, `link` | full channel incl. token, rtm_token, pubnub_*, users, user_capabilities | O/B | ✅ composer incl. house / handraise / pin link | RoomCtl |
| join_channel | POST | channel | channel detail incl. token, pubnub_* (assumed same shape as create) | O | ✅ | RoomCtl |
| leave_channel | POST | channel | ack | O | ✅ | RoomCtl |
| active_ping | POST | channel | ack | O | ✅ | RoomSession |
| audience_reply | POST | channel, raise_hands, unraise_hands | ack | B | ✅ raise/lower hand | RoomCtl |
| become_speaker | POST | channel | ack | B | ✅ registry key `become_speaker` (G-08 closed) | RoomCtl |
| reject_speaker_invite | POST | channel, user_id | ack | C | ✅ decline invite (experimental) | RoomCtl |
| send_channel_message | POST | channel, message | ack | O | ✅ | ChatStream |
| get_channel_messages | GET | channel | messages[] | O | ✅ | ChatStream (fallback) |
| emoji_reaction | POST | channel, emoji | ack | B | ✅ stage reaction pad | Reactions |
| gif_reaction | POST | `{channel, giphy_id}` | ack | B | ✅ paste Giphy URL/id on stage (no third-party key) | Stage |
| set_channel_title | POST | channel, title | ack | B | ✅ rename on stage | RoomCtl |
| invite_speaker / uninvite_speaker / mute_speaker / make_moderator / block_from_channel | POST | channel, user_id | ack | C | ✅ experimental mod menu + mute everyone | RoomCtl (mod) |
| invite_to_existing_channel | POST | channel, user_id | ack | C | ✅ Invite people panel (RH-9) | Ping |
| change_handraise_settings | POST | channel, is_enabled, handraise_permission (1=everyone, 2=friends of speakers) | ack | C | ✅ experimental stage select (RH-7) | RoomCtl (mod) |
| end_channel | POST | channel, channel_id | ack | C | ✅ experimental + capabilities (G-04 closed) | RoomCtl |
| make_channel_public / make_channel_social | POST | channel, channel_id | ack | C | ✅ stage visibility select (RH-10) | RoomCtl (mod) |
| get_channel | POST | channel | channel detail | C (not in web bundle) | ❌ unused on web — PubNub is the room source (G-03 closed) | — |
| get_replay_channel | GET | path `{channel}` (no body) | replay meta (+ chunk_count) | B | ✅ replay player (rate/skip) | Replays |
| get_replay_channel_chunk | GET | path `{channel}/{chunk}` (no body) | audio chunk | B | ✅ chunk 0 fetched on play | Replays |
| web_listener_* , guest_* | POST | session_id, staff_token, recaptcha_token… | — | B | won't do (reCAPTCHA) | — |

### 3.4 Messages (VMs, house chats)

| Endpoint | Method | Request | Response → domain | Evid. | Today | Used by |
| --- | --- | --- | --- | --- | --- | --- |
| get_conversations | POST | is_private_only | conversations[] (permissions, preview, segments_authors) | O | ✅ list | MessagesCtl |
| get_conversation | POST | conversation_id | segments[] (+ transcription, reactions), emoji_reaction_options | O | ✅ live thread via readConversationThread (G-05) | MessagesCtl |
| mark_conversation_segment_listened | POST | conversation_id, segment_id | ack | O | ✅ on voice play | MessagesCtl |
| add_conversation_segment | POST | documented keys in documentedBodies | segment | B | ✅ live send when supported (G-05 closed) | Composer |
| create_conversation | POST | documented keys in documentedBodies | conversation | B | ✅ new VM when supported (G-05 closed) | New VM |
| send_conversation_emoji_reaction | POST | conversation_id, segment_id, emoji | ack | B (400 observed historically) | ✅ thread react pad; failures → API Health | Thread |
| update_conversation_title | POST | `{conversation_id, title}` | ack | B | ✅ thread rename | MessagesCtl |
| delete_conversation | POST | `{conversation_id}` | ack | B | ✅ thread delete + confirm | MessagesCtl |
| delete_conversation_segment | POST | ? | ack | in-bundle | ❌ | — |
| get_conversation_unread_summary | POST | `{conversation_id}` | unread_count | B | ✅ per visible row (max 10, skip when hidden); nav badge still `me.unread_conversations_count` | MessagesCtl |

### 3.5 Houses

| Endpoint | Method | Request | Evid. | Today |
| --- | --- | --- | --- | --- |
| get_user_social_clubs | POST | ? | O | ✅ Houses tab |
| get_social_club / get_social_club_members | POST | ? | B | ✅ detail + members toast |
| get_social_club_messages / send_social_club_message | POST | social_club_id, social_club_slug (, message) | B | ✅ Houses chat panel |
| get_social_club_message_thread / send threaded/emoji / update_last_read_social_club_message | POST | message_id(_str), social_club_id (, message / emoji_id) | B | ✅ thread panel, react pad, mark-read on open |

"?" bodies are filled automatically by the bundle crawler (§6) before implementation.

---

## 4. Room lifecycle (state machine)

```
            create_channel ok                       join_channel ok
 Idle ───────────────────────────► Hosting ◄──── Joining ◄──────────── Idle
   ▲                                  │   ▲          │ 4xx/404            
   │ leave/end ok, kicked,            │   │become_   └──► Idle (+API Health)
   │ 401, room ended (PubNub)         ▼   │speaker ok
   └──────────────────────────── Listening ──audience_reply──► HandRaised
                                      ▲                              │
                                      └────── invite declined ◄──────┤
                                                 invited (PubNub) ───┘► Invited ──accept──► Speaking
```

Rules:
- One `RoomSession` object owns: channel id, generation counter, role (audience/speaker/moderator), Agora state, PubNub subscription, ping timer, chat subscription, recording/clip permission.
- Entering a room (create or join) → Agora join with the response token and the app id (§5.2) → PubNub subscribe → ping every 30 s.
- Leaving always: stop ping → PubNub unsubscribe → Agora leave → stop recording (save) → leave_channel (best effort) → Idle. Same path on 401, "room ended" events, or window close.
- Role changes from realtime events or API responses drive Agora `setClientRole` + publish/unpublish; muted by default after promotion.
- Every transition is a pure function `next(state, event) → {state, effects[]}` with unit tests (TDD).

**As built (2026-12-29):** the pure machine `src/domain/roomSession.ts`, `RoomEffectRunner` and `RoomSessionController` run only in BDD and unit tests. The app runs `src/app/roomCtl.ts` with the generation guards in `src/api/guards.ts`; `RealtimeRoomCoordinator` owns `active_ping` and `roomCtl` owns the chat fallback. Rejoins and leaves are single-flight. `tests/roomLifecycle.test.ts` covers this path.

---

## 5. Realtime

### 5.1 PubNub
- Origin `clubhouse.pubnubapi.com` (B). Credentials per user/room from `me` and create/join responses: `pubnub_token`, `pubnub_origin`, `pubnub_heartbeat_value`, `pubnub_heartbeat_interval`, `pubnub_time_token`, `pubnub_enable`.
- Subscribe / publish keys: production config block in the web bundle (the object whose Stripe key is `pk_live_…`; see §5.2). Values go only to `userData/realtime-config.json` — never to docs or git.
- Implementation: main-process `PubNubClient` using PubNub REST v2 subscribe (`/v2/subscribe/{sub_key}/{channels}/0?auth=…&uuid=…&heartbeat=…&tt=…&tr=…`) — response shape `{ t: { t, r }, m: [ { c, d } ] }`; echo `tt`/`tr` on the next poll. No SDK in the renderer, no secrets in the renderer. Emits typed events over IPC.
- Room channels (C — Houseclub / clubhouse-web; confirm in live log): `users.{myUserId}`, `channel_user.{channel}.{myUserId}`, `channel_all.{channel}`, and `channel_speakers.{channel}` for moderators only (subscribing without the grant fails the whole request). Details: `docs/api/realtime.md`.
- Bundle-known message types (B): `channel_message`, `channel_reaction`. Stage updates use Clubhouse `action` payloads (`join_channel`, `leave_channel`, `raise_hands`, `add_speaker`, …) matched by `user_id`; ignore envelopes whose `channel` is another room. Unknown actions are logged as shape only to API Health.

### 5.2 Agora
- App id: production config block in the bundle (same live-Stripe block as PubNub keys; clubhouse-py `AGORA_KEY` matches). Loaded into `userData/realtime-config.json` via the bundle crawler + IPC `clubbox:agora-app-id` (G-06 closed in bbd3369). A saved dev/staging id is migrated to production.
- Token: from create/join response (`token`); `rtm_token` reserved for Agora RTM if the room chunks show RTM usage.
- `agora_native_mute` from the response decides whether mute is signalled through Agora (`setMuted` on the track) instead of only the local gain — G-09.
- Remote mute / speaking: Agora `user-info-updated` (`mute-audio` / `unmute-audio`), audio publish/unpublish, and `volume-indicator` — not PubNub (Phase 14.1).
- SDK lazy-loaded on first room entry.
- **Publish model (24.1b):** speakers publish the SDK mic track (raw capture, or a processed custom mic when a voice effect is applied — G-20) plus an optional second **extras** track. Extras come from `extrasCaptureMode`: external device id → SDK mic on that device; system-audio id → `createCustomAudioTrack` on the engine's broadcast-extras MediaStreamTrack; otherwise a lazy custom-dest that carries pads/music (G-19). `getSendStats()` records bytes/s per published track for the G-21 live check. Listeners publish nothing.
- **Recording (33.4–33.10):** remote sources feed the record mix directly, so per-speaker volume and private listening do not affect recordings or clips. `src/audio/recorder.ts` owns the states idle → starting → recording → stopping. On desktop `electron/recordingWriter.cjs` appends to a `.webm.part` in `Music/Clubbox` and renames it when done; the main process finalizes on close, crash or reload and recovers leftovers at startup. The browser build still downloads.

---

## 6. Discovery without the owner: bundle crawler

Today the recorder only scans scripts the owner's browsing happened to load (1 chunk, homepage). Room pages, houses and replays live in lazy chunks.

Design:
1. Main process fetches `https://www.clubhouse.com/` (already loaded at sign-in), reads the Next.js build id and `/_next/static/<buildId>/_buildManifest.js`, and downloads every listed chunk from `/_next/static/chunks/…` — static code, not user content; once per build id; ≤ 1 request/second; cached in userData.
2. For every chunk: extract `/web_api/<name>` call sites with method and body keys (reuse `electron/bundleScan.cjs`), PubNub channel templates and message `type` strings, Agora `createClient` options and key env names.
3. Output: `api-captures/bundle-callsites.json` (local) → `npm run api:docs` → `docs/api/bundle-callsites.md`, `docs/api/realtime.md`; `webApiRoutes.json` evidence `bundle` for routes with bodies.
4. Runs automatically when the build id changes (Clubhouse deploy) and in `npm run api:discover` for Cursor.
This removes the manual "record a room" step for discovery; captures/logs are still the proof (`observed`).

---

## 7. Error model

| Condition | Classification | Behaviour |
| --- | --- | --- |
| HTTP 200 `success:false` | business | Show `error_message`; no breaker |
| 401 | auth | End session → sign-in |
| 403 | permission | Show message; route stays enabled |
| 404 / 405 | unsupported | Route → unsupported (persisted per app version); control shows "Available in the Clubhouse app" |
| other 4xx ×2 | client | Disable route for session |
| 429 / "high usage" | rate-limit | Backoff 1→30 min |
| 5xx / network / timeout | transient | One retry for reads, none for mutations; message |
All failures → API Health + redacted request log (Task 10.5).

---

## 8. Gap analysis

Severity: **S1** blocks a P0 flow · **S2** wrong/unsafe behaviour · **S3** missing P1/P2 capability · **S4** tech debt.

| ID | Gap | Where | Sev. | Fix (task) |
| --- | --- | --- | --- | --- |
| G-01 | Live `create_channel` only accepts friends-of-friends + replays off + chat off; any other choice throws "Not captured". All body keys are observed — only values vary. | `src/api/roomActions.ts capturedCreateBody` | S1 | Closed in a8c8ad2 — `createComposer` + registry body for all privacy levels; house uses `social_club_id` when clubs[] present |
| G-02 | `join_channel`, `leave_channel`, `active_ping`, `audience_reply`, `become_speaker`, chat send/read are blocked as "configured-unverified" though the bundle gives exact bodies | capabilities / routes | S1 | Closed in 0fcb781 (10.2 evidence `bundle`) |
| G-03 | RoomSync polls `get_channel`, which the web bundle does not contain → stage never updates on web | `src/api/roomSync.ts` | S1 | Closed in 4700857 / bbd3369 — real PubNub room channels + v2 subscribe + Clubhouse `action` payloads; earlier hub in 6ba85d9 |
| G-04 | `endChannel` throws in live mode; hosts cannot end rooms | `client.ts endChannel` | S1 | Closed in a8c8ad2 — registry `end_channel` + experimental + `user_capabilities.can_end_room` |
| G-05 | Messages: thread, send text/voice, add member, start VM are sandbox-only (`sandboxThread`, `sandboxAppendSegment`, `sandboxStartVm`…); live users see an empty thread | `client.ts`, `messagesCtl.ts` | S1 (R4) / S3 | Closed in Task 11.6 — live `get_conversation`, mark listened, bundle send/react/VM via registry |
| G-06 | Agora app id is a code constant; it must follow the bundle value `NEXT_PUBLIC_AGORA_KEY` per Clubhouse build | `agoraVoice.ts`, `client.ts` | S1 | Closed in 4700857 / bbd3369 — production config block (live Stripe) for Agora/PubNub keys; crawl + IPC from 6ba85d9 |
| G-07 | Presence (online friends, "in a room → join") is sandbox-only | `client.sandboxPresence` | S3 | Closed in Task 11.5 — experimental `get_online_friends` + BDD panel; messages presence row uses live API when on |
| G-08 | `acceptSpeakerInvite` maps to `/web_api/become_speaker` with `{channel}` but the name/route mixes app and web semantics; decline missing | `client.ts`, routes | S2 | Closed in a8c8ad2 — route key `become_speaker` (B) + `reject_speaker_invite` (C) |
| G-09 | Mute is only a local gain ramp; others never see my mute state; `agora_native_mute` ignored | `agoraVoice.setMuted` | S2 | Closed in 6ba85d9 — `agora_native_mute` enables Agora track mute alongside local gain |
| G-10 | No `emoji_reaction`, `set_channel_title`, `change_handraise_settings`, `invite_to_existing_channel`, `hide_channel` | client | S3 | Closed in Task 11.5 — hide on hallway cards; ping multi-select (RH-9) via suggested invites + search |
| G-11 | Composer ignores `get_create_channel_targets` (capabilities, defaults, house targets, events to start) | createModal | S3 | Closed in a8c8ad2 — composer driven by targets; events-to-start still 11.7 |
| G-12 | Houses, events, notifications, replays absent | — | S3 | Closed in Task 11.7 — bundle house/replay/highlight routes + BDD; events/notifications via experimental GET |
| G-13 | Mutation flags wrong for all in-bundle routes | webApiRoutes.json | S2 | Closed in 0fcb781 (10.2) |
| G-14 | Sandbox implemented as if-branches + public `sandbox*` methods in the live client | client.ts (~1,140 lines) | S4 | Closed in 500df0a (11.1) |
| G-15 | `main.ts` ~2,300 lines mixes state, timers, API calls, rendering | main.ts | S4 | Closed in 11.2 — `src/app/*Ctl.ts`; `main.ts` bootstrap only. The domain `roomSession` is test-only (see §4) |
| G-16 | No log out | — | S3 | Closed in 66c8c22 (10.3 / ACC-3) |
| G-17 | Discovery depends on the owner browsing; only 1 chunk scanned | recorder | S2 (process) | Closed in aab24e4 (11.0 bundle crawler) |
| G-18 | Clubdeck-level studio features missing: chapters, paste link, audience search, keyword filters, mute everyone, ping multi-select | — | S3 | Closed in Task 11.5 — ping multi-select (RH-9); mute everyone was 11.3 |
| G-19 | Soundboard pads reached the room only in system-audio (`custom-dest`) mode; with no external device they were local-only while the room bar still showed Sounds | `agoraVoice` / `audioSetupWizard` extras | S2 | Closed in 0002193 (24.1b) — pads mix into a lazy extras custom-dest; live bytes/s still Phase 29 |
| G-20 | Voice effects (`wireMicEffects`) never reached the room; published mic was raw SDK capture | `agoraVoice` / `agoraPublishPlan` | S2 | Closed in 0002193 (24.1b) — applied effect publishes processed custom mic when speaking; live verify Phase 29 |
| G-21 | Whether `createCustomAudioTrack` actually carries audio was never measured (older comment: custom tracks stayed silent); no `getLocalAudioStats` check | `agoraVoice.getSendStats` | S2 | Open — owner 24.1b / Phase 29 LIVE-CHECK (bytesSent > 0 while a pad plays) |
| G-22 | PubNub disconnect reason not logged (`pubnub_status` only said "disconnected") | `pubnubClient.cjs` / main api-log | S2 | Closed in 024968d (26.1) — `http_<n>` / invalid_json / network / timeout / aborted |
| G-23 | Sign-in window and popups used `sandbox:false` | `electron/main.cjs` / `windowPrefs.cjs` | S2 | Closed in cd49319 (27.1) — sandbox:true + shared prefs |
| G-24 | Coordinator ran a second, unused chat poller that ignored the hidden-window pause | `realtimeRoomCoordinator.ts` | S2 | Closed in 33.2 |
| G-25 | Overlapping rejoins and leaves sent duplicate `join_channel` / `leave_channel`; late events acted during a leave | `roomCtl.ts` | S2 | Closed in 33.2 — single-flight rejoin and leave |
| G-26 | An active recording kept running after its permission was removed | `roomCtl.ts` | S2 | Closed in 33.3 |
| G-27 | No known PubNub event reports replays being turned off mid-room; live, the change is seen only on a token-renewal `join_channel` | `realtime` | S2 | Open — needs a live observation; do not guess the event |
| G-28 | Every room update wiped the clip buffer; clips ignored the 5–55 s rule | `audioEngine.ts`, `clip-processor.js` | S2 | Closed in 33.5 |
| G-29 | Live clips never turn on: rooms send a numeric `clips_permission` with an unknown meaning | `roomCtl.ts` | S2 | Open — Q-33.5; values are logged as `room_clip_flags` |
| G-30 | `window.prompt` does not exist in Electron, so chapters and renaming failed | `studioCtl.ts`, `roomCtl.ts`, `messagesCtl.ts` | S2 | Closed in 33.6 |
| G-31 | API Health grew without limit and copy buttons were denied clipboard access | `apiHealth.ts`, `main.cjs` | S2 | Closed in 33.7 |
| G-32 | Recordings lived in memory and were lost on close or crash | `recorder.ts`, `recordingWriter.cjs` | S2 | Closed in 33.10 |

### Phase 12 decisions (closed — not blockers)

Recorded from `docs/api/web-client-methods.md` (Task 12.1). Do not re-open as capture waits.

| Decision | Final behaviour |
| --- | --- |
| Topic chips (HAL-1) | `get_feed_v3` body is `{next_cursor}` only — no server topic filter. Chips filter the loaded feed locally. |
| Unfollow (SO-1) | Not in the web client. Live profile shows non-clickable “Following”; no unfollow call. |
| Mid-room mod / end / hide / online friends / events / notifications / `get_channel` | Not in the web client → stay `community` (experimental) or unused (`get_channel`: PubNub is the room source). |
| Clubhouse Talk (`talk/*`) | Out of scope (payments) — PRD DX-15 Won't. |
| `gif_reaction` | Body `{channel, giphy_id}` documented (bundle). Stage paste field accepts a Giphy URL or raw id — no third-party API key. |
| Guest / web-listener joins | reCAPTCHA — out of scope. |
| `delete_conversation_segment` | In-bundle name only; no body in the web API module → unsupported. |

---

## 9. Implementation order

1. Phase 10.1 harness → 10.2 evidence/breaker → 10.5 self-healing log.
2. Phase 11 in order 11.0 → 11.7 (see `CURSOR_TASKS.md`).
3. Phase 10.4 studio quick wins can run in parallel after 11.2.
