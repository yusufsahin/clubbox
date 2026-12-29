export { RoomEffectRunner, type RoomEffectDeps } from './roomEffectRunner.ts';
import { ClubhouseApiError, clubhouseClient } from '../api/client.ts';
import { beginJoin, commitJoin, finishLeave, localClipAllowed, roleSyncDecision, roomAudience } from '../api/guards.ts';
import { leaveClosesRoom, planLeaveServer, roomHasOthers } from '../api/roomActions.ts';
import { visibilityChangeEndpoint } from '../api/moderationExtras.ts';
import { mergePingCandidates, readSearchPingCandidates, readSuggestedInvites } from '../api/pingInvites.ts';
import { readUserCapabilities, roomControlFlags } from '../api/roomControls.ts';
import { roomSync } from '../api/roomSync.ts';
import { pendingSpeakerInvite } from '../api/speakerInvite.ts';
import { audioEngine } from '../audio/audioEngine.ts';
import { agoraVoice } from '../audio/agoraVoice.ts';
import { clipEvidenceKeys } from '../audio/clipRules.ts';
import { textPrompt } from '../ui/components/textPrompt.ts';
import { AGORA_LEAVE_QUIT_CAP_MS, raceWithTimeout } from '../audio/agoraLifecycle.ts';
import type { CHChannelDetail, CHChatMessage } from '../api/types.ts';
import { t } from '../i18n/index.ts';
import { closePingPanel, mountPingPanel, refreshPingPanel } from '../ui/components/pingPanel.ts';
import { mountSpeakerInvite } from '../ui/components/speakerInvite.ts';
import { safeUrl } from '../ui/html.ts';
import type { ClubboxApp } from './clubboxApp.ts';
import { electronAPI } from './electronApi.ts';
import { recordingFilename } from './recordingFilename.ts';
import { warnMusicHeadphones } from './studioCtl.ts';
import { popView } from './viewStack.ts';

const CHAT_POLL_MS = 15_000;

type RejoinFlight = { generation: number; fresh: boolean; done: Promise<void> };
const rejoinFlights = new WeakMap<ClubboxApp, RejoinFlight>();
const RECORDING_QUIT_CAP_MS = 1500;
const leaveFlights = new WeakMap<ClubboxApp, Promise<void>>();

function inRoomSession(app: ClubboxApp, generation: number): boolean {
  return app.roomSession.generation === generation && app.roomSession.inRoom && !!app.currentChannel;
}

function reportMicFailure(app: ClubboxApp): void {
  if (audioEngine.lastMicError === 'system') {
    app.showToast(t('micPermissionDenied'), '🔇');
    void electronAPI()?.openMicrophoneSettings?.();
    return;
  }
  app.showToast(t('micStageFailed'), '🔇');
}


export function handleBeforeUnload(this: ClubboxApp) : void {
    void this.handleLifecycleEvent({ action: 'quit' });
  }

/**
 * 24.6 lifecycle: quit/close → leave room (Agora + leave_channel, 2 s cap in main);
 * suspend → Agora leave only; resume → fresh-token rejoin if still in a room.
 */
export async function handleLifecycleEvent(
  this: ClubboxApp,
  payload: { action?: string },
): Promise<boolean> {
  const action = String(payload?.action || '');
  if (action === 'suspend') {
    audioEngine.stopProStems(true);
    const wasRecording = audioEngine.getIsRecording();
    const saved = audioEngine.stopRecording();
    if (wasRecording) this.showToast(t('recordingSuspended'), '🔴');
    if (agoraVoice.getIsJoined()) {
      await agoraVoice.leave();
      this.audioConnected = false;
    }
    await saved;
    return true;
  }
  if (action === 'resume') {
    if (this.currentChannel && this.me && !clubhouseClient.getConfig().useSandbox) {
      void this.rejoinAgoraAfterDrop(true);
    }
    return true;
  }
  if (action === 'quit' || action === 'close') {
    // Main finalizes the file itself if this runs out of time.
    await Promise.all([
      raceWithTimeout(audioEngine.stopRecording(), RECORDING_QUIT_CAP_MS, undefined),
      raceWithTimeout(
        this.leaveRoom({ silent: true }).catch(() => undefined),
        AGORA_LEAVE_QUIT_CAP_MS,
        undefined,
      ),
    ]);
    return true;
  }
  return true;
}

export function startRoomPresence(this: ClubboxApp, channelId: string) : void {
    this.stopRoomPresence();
    // active_ping lives in RealtimeRoomCoordinator only (avoid double 30s pings).
    const channel = this.currentChannel;
    if (channel) this.pubnubSource.setChannel(channel);
    const pubnubToken = channel?.pubnub_token;
    this.pubnubSource.setToken(pubnubToken);
    this.pubnubSource.setChatOpen(this.chatOpen);
    this.pubnubSource.start(channelId);
    if (this.pollsPaused) return;
    this.syncChatPolling();
  }

export function stopChatPolling(this: ClubboxApp) : void {
    if (this.chatTimer !== null) {
      clearInterval(this.chatTimer);
      this.chatTimer = null;
    }
  }

export function syncChatPolling(this: ClubboxApp) : void {
    this.pubnubSource.setChatOpen(this.chatOpen);
    // roomSession.inRoom is false as soon as leave starts — blocks PubNub
    // onReconnecting from restarting HTTP chat after stopRoomPresence().
    const open = !!this.currentChannel
      && this.roomSession.inRoom
      && !this.pollsPaused
      && this.chatOpen
      && this.currentChannel.is_chat_enabled !== false
      && this.pubnubSource.shouldPollChat();
    if (!open) {
      this.stopChatPolling();
      return;
    }
    if (this.chatTimer !== null) return;
    void this.refreshChat();
    this.chatTimer = window.setInterval(() => {
      void this.refreshChat();
    }, CHAT_POLL_MS);
  }

export function stopRoomPresence(this: ClubboxApp) : void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.stopChatPolling();
    this.pubnubSource.stop();
    roomSync.stop();
  }

export async function refreshChat(this: ClubboxApp) : Promise<void> {
    const chatEvidence = clubhouseClient.evidence('get_channel_messages');
    const channel = this.currentChannel;
    if (!channel || !this.roomSession.inRoom || (chatEvidence !== 'observed' && chatEvidence !== 'bundle')) {
      return;
    }
    const generation = this.roomSession.generation;
    const channelId = this.channelApiId(channel);
    try {
      const chat = await clubhouseClient.getChannelMessages(channelId);
      // Leave raced ahead — drop the response (and never apply UI).
      if (!this.roomSession.inRoom || this.roomSession.generation !== generation || !this.currentChannel) {
        return;
      }
      if (this.channelApiId(this.currentChannel) !== channelId) return;
      const next = chat.messages || [];
      const same = next.length === this.chatMessages.length
        && next.every((message, index) => message.id === this.chatMessages[index]?.id && message.message === this.chatMessages[index]?.message);
      if (same) return;
      const known = new Set(this.chatMessages.map((message) => message.id));
      const added = next.filter((message) => !known.has(message.id)).length;
      this.chatMessages = next;
      if (this.currentTab !== 'stage' || !this.chatOpen) {
        if (added > 0) {
          this.unreadChat += added;
          if (this.currentTab !== 'stage') this.renderSidebar();
        }
        this.renderCockpit();
        return;
      }
      this.renderChat();
    } catch (err) {
      // Expected when leave_channel wins the race against an in-flight poll.
      if (!this.roomSession.inRoom || this.roomSession.generation !== generation) return;
      console.warn('[Clubbox] chat refresh failed:', err);
    }
  }

export function channelApiId(this: ClubboxApp, channel: { channel?: string; channel_id: string | number }) : string {
    return channel.channel || String(channel.channel_id);
  }

export function applyRoomUpdate(this: ClubboxApp, detail: CHChannelDetail) : void {
    if (!this.currentChannel) return;
    const sameRoom =
      String(detail.channel_id) === String(this.currentChannel.channel_id) ||
      detail.channel === this.currentChannel.channel;
    if (!sameRoom || !detail.users) return;

    this.currentChannel.users = detail.users;
    const focused = audioEngine.getFocusedRemote();
    if (focused !== null && !detail.users.some((user) => user.is_speaker && String(user.user_id) === focused)) {
      audioEngine.setFocusedRemote(null);
    }
    this.currentChannel.num_all = detail.num_all;
    this.currentChannel.num_speakers = detail.num_speakers;
    this.currentChannel.has_raised_hands = detail.has_raised_hands;
    if (typeof detail.is_handraise_enabled === 'boolean') this.currentChannel.is_handraise_enabled = detail.is_handraise_enabled;
    if (typeof detail.handraise_permission === 'number') this.currentChannel.handraise_permission = detail.handraise_permission;
    if (typeof detail.is_replay_enabled === 'boolean') this.currentChannel.is_replay_enabled = detail.is_replay_enabled;
    if (typeof detail.is_clips_enabled === 'boolean') this.currentChannel.is_clips_enabled = detail.is_clips_enabled;
    if (detail.privacy_settings) this.currentChannel.privacy_settings = detail.privacy_settings;
    syncRecordingPermission(this);
    this.syncClipArm();
    this.syncSelectedProfileFromRoom();
    this.maybeShowSpeakerInvite();
    this.syncAgoraRole();
    const meId = String(this.me?.user_id ?? '');
    const mine = detail.users.find((user) => String(user.user_id) === meId);
    if (mine?.is_speaker || mine?.is_moderator) clubhouseClient.setHandRaised(false);
    else if (typeof mine?.is_hand_raised === 'boolean' && this.handRaisePendingGeneration !== this.roomSession.generation) clubhouseClient.setHandRaised(mine.is_hand_raised);

    if (this.isProfileDrawerOpen) this.renderProfileDrawer();
    // Rebuilding an unchanged bar between mousedown and mouseup swallows mic clicks.
    this.renderCockpit({ onlyIfChanged: true });
    if (this.selfProfileOpen || this.currentTab !== 'stage') return;
    this.renderStage();
  }

export function isMeSpeaker(this: ClubboxApp) : boolean {
    if (!this.currentChannel || !this.me) return false;
    const meId = String(this.me.user_id);
    return this.currentChannel.users.some(
      (user) => String(user.user_id) === meId && (!!user.is_speaker || !!user.is_moderator),
    );
  }

export function isMeModerator(this: ClubboxApp) : boolean {
    if (!this.currentChannel || !this.me) return false;
    const meId = String(this.me.user_id);
    return this.currentChannel.users.some((user) => String(user.user_id) === meId && !!user.is_moderator);
  }

export function syncAgoraRole(this: ClubboxApp) : void {
    if (clubhouseClient.getConfig().useSandbox || !agoraVoice.getIsJoined() || !this.me) return;
    // acceptSpeakerInvite owns the role change; promoting here would reuse the revoked token.
    if (this.agoraRoleSyncing || this.acceptingInvite) return;
    const decision = roleSyncDecision(this.agoraPromoteFailures, this.isMeSpeaker() === agoraVoice.getIsSpeaker());
    if (decision === 'reset') {
      this.agoraPromoteFailures = 0;
      return;
    }
    if (decision === 'give-up') return;
    this.agoraPromoteFailures += 1;
    this.agoraRoleSyncing = true;
    void this.runAgoraRoleSync();
  }

export async function runAgoraRoleSync(this: ClubboxApp) : Promise<void> {
    try {
      if (this.currentChannel && agoraVoice.getIsJoined()) {
        const wantSpeaker = this.isMeSpeaker();
        if (wantSpeaker !== agoraVoice.getIsSpeaker()) {
          if (wantSpeaker) {
            const ok = await agoraVoice.promoteToSpeaker();
            this.audioConnected = ok;
            if (ok) warnMusicHeadphones(this);
            else this.showToast(t('micStageFailed'), '🔇');
          } else {
            await agoraVoice.demoteToAudience();
            audioEngine.releaseExternal();
            audioEngine.setMuted(true);
            this.showToast(t('movedToAudience'), '🎙️');
          }
          this.renderCockpit();
          this.renderStage();
        }
      }
    } catch (err) {
      this.reportApiError(err);
    }
    this.agoraRoleSyncing = false;
    if (!this.currentChannel || !agoraVoice.getIsJoined() || clubhouseClient.getConfig().useSandbox) return;
    const decision = roleSyncDecision(this.agoraPromoteFailures, this.isMeSpeaker() === agoraVoice.getIsSpeaker());
    if (decision === 'reset') {
      this.agoraPromoteFailures = 0;
      return;
    }
    if (decision === 'give-up') {
      this.audioConnected = false;
      this.showToast(t('agoraPromoteStopped'), '🔇');
      return;
    }
    this.syncAgoraRole();
  }

export async function inviteToStage(this: ClubboxApp, userId: number) : Promise<void> {
    if (!this.currentChannel || !this.isMeModerator()) return;
    if (!this.allowAction('invite_speaker')) return;
    try {
      await clubhouseClient.inviteSpeaker(this.channelApiId(this.currentChannel), userId);
      const invited = this.currentChannel.users.find((user) => user.user_id === userId);
      if (invited) invited.is_invited_to_speak = true;
      this.showToast(t('invitedToSpeakToast'), '🎙️');
      await this.refreshCurrentRoom();
    } catch (err) {
      this.reportApiError(err);
    }
  }

export async function moderateSpeaker(this: ClubboxApp, userId: number, action: 'mute' | 'moderator' | 'audience' | 'block') : Promise<void> {
    if (!this.currentChannel || !this.isMeModerator()) return;
    const channelId = this.channelApiId(this.currentChannel);
    const endpoint = action === 'mute' ? 'mute_speaker'
      : action === 'moderator' ? 'make_moderator'
        : action === 'block' ? 'block_from_channel'
          : 'uninvite_speaker';
    if (!this.allowAction(endpoint)) return;
    if (action === 'block' && !window.confirm(t('blockFromRoomConfirm'))) return;
    try {
      if (action === 'mute') await clubhouseClient.muteSpeaker(channelId, userId);
      else if (action === 'moderator') await clubhouseClient.makeModerator(channelId, userId);
      else if (action === 'block') await clubhouseClient.blockFromChannel(channelId, userId);
      else await clubhouseClient.uninviteSpeaker(channelId, userId);
      this.openSpeakerMenuId = null;
      const target = this.currentChannel.users.find((user) => user.user_id === userId);
      if (action === 'block') {
        this.currentChannel.users = this.currentChannel.users.filter((user) => user.user_id !== userId);
      } else if (target) {
        if (action === 'mute') target.is_muted = true;
        else if (action === 'moderator') target.is_moderator = true;
        else if (action === 'audience') {
          target.is_speaker = false;
          target.is_moderator = false;
        }
      }
      await this.refreshCurrentRoom();
    } catch (err) {
      this.reportApiError(err);
    }
  }

export function maybeShowSpeakerInvite(this: ClubboxApp) : void {
    if (!this.me || !this.currentChannel || this.acceptingInvite) return;
    if (this.speakerInviteVisible) {
      if (!pendingSpeakerInvite(this.currentChannel.users, this.me.user_id)) this.closeSpeakerInvite(false);
      return;
    }
    if (!pendingSpeakerInvite(this.currentChannel.users, this.me.user_id)) {
      this.dismissedSpeakerInvite = false;
      return;
    }
    if (this.dismissedSpeakerInvite) return;
    this.speakerInviteVisible = true;
    this.renderSpeakerInvite();
  }

export function renderSpeakerInvite(this: ClubboxApp) : void {
    mountSpeakerInvite();
  }

export function closeSpeakerInvite(this: ClubboxApp, dismiss = true) : void {
    this.speakerInviteVisible = false;
    if (dismiss) this.dismissedSpeakerInvite = true;
    document.getElementById('speaker-invite-overlay')?.remove();
  }

export async function acceptSpeakerInvite(this: ClubboxApp, options: { live?: boolean } = {}) : Promise<void> {
    if (!this.currentChannel || !this.me || this.acceptingInvite || this.isMeSpeaker()) return;
    if (!this.allowAction('become_speaker')) return;
    const generation = this.roomSession.generation;
    const acceptBtn = document.getElementById('accept-speak-btn') as HTMLButtonElement | null;
    const barAcceptBtn = document.getElementById('accept-invite-btn') as HTMLButtonElement | null;
    if (acceptBtn) acceptBtn.disabled = true;
    if (barAcceptBtn) barAcceptBtn.disabled = true;
    this.acceptingInvite = true;
    try {
      const granted = await clubhouseClient.becomeSpeaker(this.channelApiId(this.currentChannel));
      if (this.roomSession.generation !== generation || !this.currentChannel) return;
      this.closeSpeakerInvite();
      const meId = String(this.me.user_id);
      const mine = this.currentChannel.users.find((user) => String(user.user_id) === meId);
      if (mine) {
        mine.is_speaker = true;
        mine.is_invited_to_speak = false;
        mine.is_hand_raised = false;
      }
      clubhouseClient.setHandRaised(false);
      this.pubnubSource.setChannel(this.currentChannel);
      this.pubnubSource.rememberToken(granted?.pubnub_token);
      audioEngine.setMuted(options.live !== true);
      this.renderCockpit();
      this.renderStage();
      if (clubhouseClient.supports('get_channel')) {
        await this.refreshCurrentRoom().catch((err: unknown) => this.reportApiError(err));
        if (this.roomSession.generation !== generation || !this.currentChannel) return;
      }

      if (!clubhouseClient.getConfig().useSandbox) {
        let ok = true;
        if (typeof granted?.token === 'string' && granted.token) {
          // Clubhouse revokes the listener token about 5 s after become_speaker (UID_BANNED).
          // The web client leaves Agora and joins again with the new token.
          this.currentChannel.token = granted.token;
          await this.connectRoomAudio(generation);
          if (this.roomSession.generation !== generation) return;
          if (!agoraVoice.getIsJoined()) return;
          ok = await agoraVoice.ensurePublished(audioEngine.getIsMusicMode());
        } else if (agoraVoice.getIsJoined()) {
          ok = await agoraVoice.promoteToSpeaker({ keepMute: true });
          this.audioConnected = ok;
        }
        if (!ok) {
          audioEngine.setMuted(true);
          reportMicFailure(this);
          return;
        }
      }
      this.showToast(t('onStage'), '🎙️');
      warnMusicHeadphones(this);
    } catch (err) {
      this.reportApiError(err);
      if (acceptBtn) acceptBtn.disabled = false;
      if (barAcceptBtn) barAcceptBtn.disabled = false;
    } finally {
      if (this.roomSession.generation === generation) {
        this.acceptingInvite = false;
        this.agoraPromoteFailures = 0;
        this.syncAgoraRole();
        this.renderCockpit();
        this.renderStage();
      }
    }
  }

export function muteByModerator(this: ClubboxApp): void {
    if (!this.currentChannel || !this.isMeSpeaker()) return;
    const wasLive = !audioEngine.getIsMuted();
    audioEngine.setMuted(true);
    void agoraVoice.setMuted(true);
    this.renderCockpit();
    this.renderStage();
    if (wasLive) this.showToast(t('mutedByModerator'), '🔇');
  }

export async function declineSpeakerInvite(this: ClubboxApp) : Promise<void> {
    if (!this.currentChannel || !this.me || !pendingSpeakerInvite(this.currentChannel.users, this.me.user_id)) return;
    if (!this.allowAction('reject_speaker_invite')) {
      this.closeSpeakerInvite();
      return;
    }
    try {
      const generation = this.roomSession.generation;
      const result = await clubhouseClient.rejectSpeakerInvite(this.channelApiId(this.currentChannel), this.me.user_id);
      if (this.roomSession.generation !== generation || !this.currentChannel) return;
      if (result.success === false) {
        this.showToast(t('somethingWrong'), '⚠️');
        return;
      }
      const mine = this.currentChannel.users.find((user) => String(user.user_id) === String(this.me?.user_id));
      if (mine) mine.is_invited_to_speak = false;
      this.closeSpeakerInvite(false);
      this.renderCockpit({ onlyIfChanged: true });
      this.renderStage();
    } catch (err) {
      this.reportApiError(err);
    }
  }

export async function setHandRaisePermission(this: ClubboxApp, mode: string): Promise<void> {
    if (!this.currentChannel || !this.isMeModerator()) return;
    if (!this.allowAction('change_handraise_settings')) return;
    const isEnabled = mode !== 'off';
    const handraisePermission = mode === '2' ? 2 : 1;
    try {
      await clubhouseClient.changeHandraiseSettings(this.channelApiId(this.currentChannel), {
        isEnabled,
        handraisePermission,
      });
      this.currentChannel = {
        ...this.currentChannel,
        is_handraise_enabled: isEnabled,
        handraise_permission: handraisePermission,
      };
      this.renderStage();
      this.showToast(
        !isEnabled ? t('handRaiseOff') : handraisePermission === 2 ? t('handRaiseFriendsOfSpeakers') : t('handRaiseEveryone'),
        '✋',
      );
    } catch (err) {
      this.reportApiError(err);
    }
  }

export async function renameRoom(this: ClubboxApp): Promise<void> {
    if (!this.currentChannel || !this.isMeModerator()) return;
    if (!this.allowAction('set_channel_title')) return;
    const generation = this.roomSession.generation;
    const next = await textPrompt({ title: t('renameRoomPrompt'), value: this.currentChannel.topic || '' });
    if (next == null || !inRoomSession(this, generation) || !this.currentChannel || !this.isMeModerator()) return;
    const title = next.trim();
    if (!title || title === this.currentChannel.topic) return;
    try {
      await clubhouseClient.setChannelTitle(this.channelApiId(this.currentChannel), title);
      if (!inRoomSession(this, generation) || !this.currentChannel) return;
      this.currentChannel = { ...this.currentChannel, topic: title };
      this.render();
      this.showToast(t('roomRenamed'), '✏️');
    } catch (err) {
      this.reportApiError(err);
    }
  }

/** A host renamed the room. Only the title surfaces re-render, so a chat draft survives. */
export function applyLiveRoomTitle(app: ClubboxApp, title: string): void {
    if (!app.currentChannel || app.currentChannel.topic === title) return;
    app.currentChannel.topic = title;
    app.renderTopBar();
    app.renderCockpit({ onlyIfChanged: true });
  }

export function showLiveReaction(app: ClubboxApp, emoji: string, target: string, fromName: string): void {
    const from = fromName || t('liveReactionSomeone');
    app.showToast(target ? t('liveReactionTo', { from, target }) : t('liveReaction', { from }), emoji);
  }

export async function sendReaction(this: ClubboxApp, emoji: string | undefined): Promise<void> {
    if (!this.currentChannel || !emoji) return;
    if (!this.allowAction('emoji_reaction')) return;
    try {
      await clubhouseClient.emojiReaction(this.channelApiId(this.currentChannel), emoji);
      this.showToast(emoji, emoji);
    } catch (err) {
      this.reportApiError(err);
    }
  }

export async function sendGifReaction(this: ClubboxApp): Promise<void> {
  if (!this.currentChannel) return;
  if (!this.allowAction('gif_reaction')) return;
  const input = document.getElementById('gif-reaction-input') as HTMLInputElement | null;
  const pasted = input?.value.trim() || '';
  if (!pasted) return;
  try {
    await clubhouseClient.gifReaction(this.channelApiId(this.currentChannel), pasted);
    if (input) input.value = '';
    this.showToast(t('gifReactionSent'), '🎞');
  } catch (err) {
    this.reportApiError(err);
  }
}

function pingPanelState(app: ClubboxApp) {
  return {
    query: app.pingQuery,
    candidates: app.pingCandidates,
    selectedIds: app.pingSelectedIds,
    loading: app.pingLoading,
  };
}

export async function openPingPanel(this: ClubboxApp): Promise<void> {
    if (!this.currentChannel || !this.isMeModerator()) return;
    if (!this.allowAction('invite_to_existing_channel')) return;
    this.pingPanelOpen = true;
    this.pingQuery = '';
    this.pingSelectedIds = [];
    this.pingLoading = true;
    mountPingPanel(pingPanelState(this));
    try {
      const suggested = clubhouseClient.supports('get_group_suggested_invites')
        ? readSuggestedInvites(await clubhouseClient.getGroupSuggestedInvites())
        : [];
      this.pingCandidates = suggested;
    } catch (err) {
      this.pingCandidates = [];
      this.reportApiError(err);
    } finally {
      this.pingLoading = false;
      if (this.pingPanelOpen) refreshPingPanel(pingPanelState(this));
    }
  }

export function closePingInvitePanel(this: ClubboxApp): void {
    this.pingPanelOpen = false;
    this.pingLoading = false;
    closePingPanel();
  }

export async function searchPingCandidates(this: ClubboxApp): Promise<void> {
    if (!this.pingPanelOpen) return;
    const input = document.getElementById('ping-search-input') as HTMLInputElement | null;
    const query = (input?.value || this.pingQuery).trim();
    this.pingQuery = query;
    this.pingLoading = true;
    refreshPingPanel(pingPanelState(this));
    try {
      const suggested = clubhouseClient.supports('get_group_suggested_invites')
        ? readSuggestedInvites(await clubhouseClient.getGroupSuggestedInvites())
        : [];
      let searched = [] as ReturnType<typeof readSearchPingCandidates>;
      if (query) {
        const res = await clubhouseClient.search(query, ['UserProfile']);
        searched = readSearchPingCandidates(res.hits?.length ? res.hits : res.users);
      }
      this.pingCandidates = mergePingCandidates(suggested, searched);
    } catch (err) {
      this.reportApiError(err);
    } finally {
      this.pingLoading = false;
      if (this.pingPanelOpen) refreshPingPanel(pingPanelState(this));
    }
  }

export function togglePingSelect(this: ClubboxApp, userIdRaw: string | undefined): void {
    const userId = Number(userIdRaw);
    if (!Number.isFinite(userId)) return;
    if (this.pingSelectedIds.includes(userId)) {
      this.pingSelectedIds = this.pingSelectedIds.filter((id) => id !== userId);
    } else {
      this.pingSelectedIds = [...this.pingSelectedIds, userId];
    }
    if (this.pingPanelOpen) refreshPingPanel(pingPanelState(this));
  }

export async function sendPings(this: ClubboxApp): Promise<void> {
    if (!this.currentChannel || this.pingSelectedIds.length === 0) return;
    if (!this.allowAction('invite_to_existing_channel')) return;
    const channelId = this.channelApiId(this.currentChannel);
    let sent = 0;
    for (const userId of this.pingSelectedIds) {
      try {
        await clubhouseClient.inviteToExistingChannel(channelId, userId);
        sent += 1;
        await new Promise((resolve) => window.setTimeout(resolve, 300));
      } catch (err) {
        this.reportApiError(err);
      }
    }
    this.closePingInvitePanel();
    if (sent > 0) this.showToast(t('pingSent', { count: sent }), '📣');
  }

export async function setRoomVisibility(this: ClubboxApp, visibility: string): Promise<void> {
    if (!this.currentChannel || !this.isMeModerator()) return;
    if (visibility !== 'open' && visibility !== 'social') return;
    const endpoint = visibilityChangeEndpoint(visibility);
    if (!endpoint || !this.allowAction(endpoint)) return;
    const generation = this.roomSession.generation;
    try {
      if (visibility === 'open') await clubhouseClient.makeChannelPublic(this.channelApiId(this.currentChannel));
      else await clubhouseClient.makeChannelSocial(this.channelApiId(this.currentChannel));
      if (!inRoomSession(this, generation) || !this.currentChannel) return;
      this.currentChannel = {
        ...this.currentChannel,
        is_private: false,
        is_social_mode: visibility === 'social',
      };
      if (visibility === 'social') madeSocial.add(this);
      else madeSocial.delete(this);
      this.syncClipArm();
      this.renderStage();
      this.renderCockpit();
      this.showToast(t('roomVisibilityChanged'), '👁');
    } catch (err) {
      this.reportApiError(err);
    }
  }

export async function muteEveryone(this: ClubboxApp) : Promise<void> {
    if (!this.currentChannel || !this.isMeModerator()) return;
    if (!this.allowAction('mute_speaker')) return;
    const myId = this.me?.user_id ?? clubhouseClient.getCurrentUserId();
    const speakers = this.currentChannel.users.filter(
      (user) => user.is_speaker && user.user_id !== myId && !user.is_muted,
    );
    for (const speaker of speakers) {
      try {
        await clubhouseClient.muteSpeaker(this.channelApiId(this.currentChannel), speaker.user_id);
        speaker.is_muted = true;
        await new Promise((resolve) => window.setTimeout(resolve, 300));
      } catch (err) {
        this.reportApiError(err);
      }
    }
    await this.refreshCurrentRoom();
  }

export async function refreshStageManual(this: ClubboxApp) : Promise<void> {
    if (!this.currentChannel) return;
    try {
      await this.refreshCurrentRoom();
      await this.refreshChat();
      this.renderStage();
    } catch (err) {
      this.reportApiError(err);
    }
  }

export async function toggleHandRaise(this: ClubboxApp) {
    if (!this.currentChannel || !this.me || !this.roomSession.inRoom || this.isMeSpeaker()) return;
    if (pendingSpeakerInvite(this.currentChannel.users, this.me.user_id)) return;
    if (!this.allowAction('audience_reply')) return;
    const generation = this.roomSession.generation;
    if (this.handRaisePendingGeneration === generation) return;
    const raised = clubhouseClient.isHandRaised();
    if (!raised && (this.currentChannel.is_handraise_enabled === false || this.currentChannel.handraise_permission === 0)) {
      this.showToast(t('handOff'), '✋');
      return;
    }
    const channelId = this.channelApiId(this.currentChannel);
    const current = () => this.roomSession.inRoom && this.roomSession.generation === generation && !!this.currentChannel;
    this.handRaisePendingGeneration = generation;
    this.renderCockpit({ onlyIfChanged: true });
    this.renderStage();
    try {
      const ack = await clubhouseClient.raiseHand(channelId, !raised, () => current() && !this.isMeSpeaker());
      if (!current() || !this.currentChannel || this.isMeSpeaker()) return;
      if (ack.success === false) {
        this.showToast(t('v3HandFailed'), '✋');
        return;
      }
      const mine = this.currentChannel.users.find((user) => String(user.user_id) === String(this.me?.user_id));
      if (mine) mine.is_hand_raised = !raised;
      this.currentChannel.has_raised_hands = this.currentChannel.users.some((user) => user.is_hand_raised);
      this.showToast(raised ? t('handLowered') : t('handRaisedToast'), raised ? '👇' : '✋');
    } catch (err) {
      if (current()) this.reportApiError(err);
    } finally {
      if (this.handRaisePendingGeneration === generation) this.handRaisePendingGeneration = null;
      if (current()) {
        this.renderCockpit({ onlyIfChanged: true });
        this.renderStage();
      }
    }
  }

function canRecordNow(app: ClubboxApp): boolean {
    const channel = app.currentChannel;
    if (!channel || !app.roomSession.inRoom) return false;
    if (clubhouseClient.getConfig().allowLocalRecording !== true) return false;
    return channel.is_replay_enabled === true;
  }

export function recordingAllowed(this: ClubboxApp) : boolean {
    return canRecordNow(this);
  }

/** Stop and keep an active recording once its permission is gone. */
export function syncRecordingPermission(app: ClubboxApp): void {
    if (!audioEngine.getIsRecording() && !audioEngine.hasProStems()) return;
    if (!app.roomSession.inRoom || canRecordNow(app)) return;
    audioEngine.stopProStems(true);
    if (!audioEngine.getIsRecording()) return;
    void audioEngine.stopRecording();
    app.showToast(t('recordingRevoked'), '🔴');
  }

export function syncRecBanner(this: ClubboxApp) : void {
    const banner = document.getElementById('rec-banner');
    if (!banner) return;
    banner.hidden = !audioEngine.getIsRecording();
    banner.textContent = t('recBanner');
  }

export function toggleRecording(this: ClubboxApp) {
    const state = audioEngine.getRecorderState();
    if (state === 'starting' || state === 'stopping') return;
    const starting = state === 'idle';
    if (starting && !this.recordingAllowed()) {
      const allowed = clubhouseClient.getConfig().allowLocalRecording === true;
      this.showToast(t(allowed ? 'recordingNeedsReplay' : 'recordingNeedsConsent'), '🔴');
      return;
    }
    if (starting && audioEngine.hasProStems()) {
      this.showToast(t('proStemRecording'), '');
      return;
    }
    if (starting && !window.confirm(t('recordingConfirm'))) return;
    audioEngine.toggleRecording(recordingFilename(this.currentChannel?.topic));
  }

/** Room updates can still carry the old public audience after we made the room social. */
const madeSocial = new WeakSet<ClubboxApp>();

export function clipsAllowed(this: ClubboxApp) : boolean {
    const channel = this.currentChannel;
    if (!channel || !this.roomSession.inRoom || madeSocial.has(this)) return false;
    return localClipAllowed({
      allowLocalRecording: clubhouseClient.getConfig().allowLocalRecording === true,
      replayEnabled: channel.is_replay_enabled === true,
      hostClipsEnabled: channel.is_clips_enabled === true,
      audience: roomAudience(channel),
    });
  }

export function syncClipArm(this: ClubboxApp) : void {
    audioEngine.armClip(this.clipsAllowed());
    const badge = document.getElementById('clip-armed-badge');
    if (badge) badge.hidden = !audioEngine.isClipArmed();
  }

export async function saveClip(this: ClubboxApp) : Promise<void> {
    const channel = this.currentChannel;
    if (!channel) return;
    if (!this.clipsAllowed()) {
      this.showToast(t('clipUnavailable'), '✂');
      return;
    }
    if (clipSaves.has(this)) return;
    clipSaves.add(this);
    const generation = this.roomSession.generation;
    const result = await audioEngine.saveClip().finally(() => clipSaves.delete(this));
    if (!inRoomSession(this, generation) || !this.clipsAllowed()) return;
    switch (result.kind) {
      case 'too_short':
        this.showToast(t('clipTooShort'), '✂');
        return;
      case 'empty':
        this.showToast(t('clipEmpty'), '✂');
        return;
      case 'ok': {
        const url = URL.createObjectURL(result.blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = recordingFilename(channel.topic, 'clip');
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        this.showToast(t('clipSaved', { seconds: Math.floor(result.seconds) }), '✂');
        return;
      }
      default: {
        const unreachable: never = result;
        return unreachable;
      }
    }
  }

const clipSaves = new WeakSet<ClubboxApp>();

function logClipEvidence(channel: CHChannelDetail): void {
  const config = clubhouseClient.getConfig();
  if (config.useSandbox || config.requestLogging === false) return;
  void electronAPI()?.appendApiLog?.({
    endpoint: 'room_clip_flags',
    status: 200,
    ok: true,
    bodyKeys: clipEvidenceKeys(channel),
    kind: 'room-flags',
    appVersion: config.appVersion,
  })?.catch(() => undefined);
}

export function allowAction(this: ClubboxApp, endpoint: string) : boolean {
    if (!clubhouseClient.supports(endpoint)) {
      const evidence = clubhouseClient.evidence(endpoint);
      const key = evidence === 'unsupported'
        ? 'unsupportedAction'
        : evidence === 'community'
          ? 'availableInClubhouseApp'
          : 'unverifiedAction';
      this.showToast(t(key), '🔒');
      return false;
    }
    if (clubhouseClient.needsExperimentalConfirmation(endpoint)) {
      if (!window.confirm(t('experimentalConfirm'))) return false;
      clubhouseClient.confirmExperimental(endpoint);
    }
    return true;
  }

export async function joinRoom(this: ClubboxApp, channelId: string, preset?: CHChannelDetail) {
    if (!preset && !this.allowAction('join_channel')) return;
    if (this.currentChannel) {
      const currentId = this.channelApiId(this.currentChannel);
      // Already in this room but still on hallway (e.g. audio hung) — show the stage.
      if (currentId === channelId || String(this.currentChannel.channel_id) === channelId) {
        if (this.currentTab !== 'stage') this.pushCurrentView();
        this.currentTab = 'stage';
        this.render();
        this.maybeShowSpeakerInvite();
        if (this.audioConnected === false && !clubhouseClient.getConfig().useSandbox) {
          void this.connectRoomAudio(this.roomSession.generation);
        }
        return;
      }
      await this.leaveRoom({ silent: true });
    }

    // A parallel join_channel for the same room gets a 429, and the stale one then leaves the room.
    if (!preset && this.joinInFlight && this.joiningChannelId === channelId) return;
    const begun = beginJoin(this.roomSession);
    this.roomSession = begun.session;
    const generation = begun.generation;
    this.joinInFlight = true;
    this.joiningChannelId = channelId;

    try {
      const joined = preset ?? await clubhouseClient.joinChannel(channelId);
      const committed = commitJoin(this.roomSession, generation);
      if (!committed) {
        // Leave raced ahead of join — drop the server-side ghost presence,
        // unless the user has since chosen this same room again.
        const wantedAgain = (this.joinInFlight && this.joiningChannelId === channelId)
          || (this.roomSession.inRoom && !!this.currentChannel
            && (this.channelApiId(this.currentChannel) === channelId || String(this.currentChannel.channel_id) === channelId));
        if (!preset && !wantedAgain && clubhouseClient.supports('leave_channel')) {
          void clubhouseClient.leaveChannel(channelId).catch(() => undefined);
        }
        return;
      }
      this.roomSession = committed;
      const listed = this.channelsList.find((channel) => channel.channel === channelId || String(channel.channel_id) === channelId);
      if (listed) {
        if (!safeUrl(joined.url) && safeUrl(listed.url)) joined.url = listed.url;
        if (!joined.club_name && listed.club_name) joined.club_name = listed.club_name;
        if (!joined.club_photo_url && listed.club_photo_url) joined.club_photo_url = listed.club_photo_url;
        if (!joined.privacy_tooltip && listed.privacy_tooltip) joined.privacy_tooltip = listed.privacy_tooltip;
        if (!joined.privacy_label && listed.privacy_label) joined.privacy_label = listed.privacy_label;
        if (joined.is_replay_enabled == null && listed.is_replay_enabled != null) joined.is_replay_enabled = listed.is_replay_enabled;
        if (joined.is_active_trending_topic_channel == null && listed.is_active_trending_topic_channel != null) {
          joined.is_active_trending_topic_channel = listed.is_active_trending_topic_channel;
        }
      }
      audioEngine.setFocusedRemote(null);
      audioEngine.setAdaptiveListening(false);
      this.currentChannel = joined;
      this.pubnubSource.setChannel(joined);
      if (joined.agora_native_mute === true) agoraVoice.setNativeMuteSignalling(true);
      if (joined.is_chat_enabled === false) this.chatOpen = false;
      // Speakers/hosts default live in the studio. should_join_muted only for
      // non-moderator speakers (Clubhouse audience→stage etiquette).
      const asSpeaker = this.isMeSpeaker();
      const asMod = this.isMeModerator();
      console.log(
        '[Clubbox] join mute decision',
        `should_join_muted=${String(joined.should_join_muted)}`,
        `speaker=${asSpeaker}`,
        `mod=${asMod}`,
        `me=${String(this.me?.user_id ?? '')}`,
      );
      if (joined.should_join_muted === true && asSpeaker && !asMod) {
        audioEngine.setMuted(true);
      } else {
        audioEngine.setMuted(!asSpeaker);
      }
    } catch (err) {
      if (this.roomSession.generation !== generation) return;
      if (err instanceof ClubhouseApiError && (err.status === 404 || err.status === 405)) {
        this.showToast(t('joinUnavailableOnWeb'), '🔒');
      } else {
        this.reportApiError(err);
      }
      this.render();
      return;
    } finally {
      if (this.roomSession.generation === generation) this.joinInFlight = false;
    }

    if (this.roomSession.generation !== generation || !this.currentChannel) return;
    // Enter the stage UI immediately — do not wait for Agora (DNS hangs left the
    // Clubhouse session joined while the desktop still showed the hallway card).
    madeSocial.delete(this);
    this.syncClipArm();
    logClipEvidence(this.currentChannel);
    this.audioConnected = clubhouseClient.getConfig().useSandbox ? null : false;
    this.startRoomPresence(this.channelApiId(this.currentChannel));
    this.chatMessages = [];
    if (this.currentTab !== 'stage') this.pushCurrentView();
    this.currentTab = 'stage';
    this.unreadChat = 0;
    if (this.currentChannel.is_chat_enabled !== false) this.chatOpen = true;
    this.render();
    this.maybeShowSpeakerInvite();
    this.showToast(t('joinedRoom', { topic: this.currentChannel.topic }), '🎙️');
    if (audioEngine.getIsMuted() && this.isMeSpeaker()) {
      this.showToast(t('joinMuted'), '🔇');
    }

    void (async () => {
      // Re-apply after stage render — id/type mismatches can miss the earlier unmute.
      if (this.isMeSpeaker() && (this.isMeModerator() || this.currentChannel?.should_join_muted !== true)) {
        audioEngine.setMuted(false);
      }
      if (this.isMeSpeaker()) {
        const micOk = await audioEngine.startMicrophone();
        if (!micOk) {
          reportMicFailure(this);
          // OS denied mic — skip Agora publish retries (they cannot succeed).
          if (audioEngine.lastMicError === 'system') {
            await this.connectRoomAudio(generation);
            this.renderCockpit();
            return;
          }
        }
      }
      if (this.roomSession.generation !== generation || !this.currentChannel) return;
      await this.connectRoomAudio(generation);
      if (this.roomSession.generation !== generation || !this.currentChannel) return;
      // An invite accepted while audio was connecting runs its own rejoin.
      if (this.acceptingInvite) return;
      // Host may have joined while mic was still denied — retry publish once.
      if (this.isMeSpeaker() && agoraVoice.getIsJoined()) {
        if (!agoraVoice.getIsSpeaker()) this.syncAgoraRole();
        else if (!await agoraVoice.ensurePublished(audioEngine.getIsMusicMode())) reportMicFailure(this);
        else warnMusicHeadphones(this);
      } else if (this.isMeSpeaker() && clubhouseClient.getConfig().useSandbox) {
        warnMusicHeadphones(this);
      }
      this.renderCockpit();
      this.renderStage();
    })();

    {
      const chatEvidence = clubhouseClient.evidence('get_channel_messages');
      if (chatEvidence === 'observed' || chatEvidence === 'bundle') {
        try {
          const chat = await clubhouseClient.getChannelMessages(this.channelApiId(this.currentChannel));
          if (this.roomSession.generation !== generation || !this.currentChannel) return;
          this.chatMessages = chat.messages || [];
          if (this.chatOpen) this.renderChat();
        } catch (err) {
          this.reportApiError(err);
        }
      }
    }
  }

/**
 * 24.3: the only source of a fresh Agora token is join_channel, and calling it while connected
 * makes Agora kick the session (UID_BANNED). Leave first, then rejoin with the new token.
 */
export async function renewAgoraToken(this: ClubboxApp): Promise<void> {
  await this.rejoinAgoraAfterDrop(true);
}

/** After an Agora drop (24.2) or token did-expire (24.3): optionally refresh token, then rejoin. */
export async function rejoinAgoraAfterDrop(this: ClubboxApp, freshToken: boolean): Promise<void> {
  const generation = this.roomSession.generation;
  if (!inRoomSession(this, generation) || !this.me || clubhouseClient.getConfig().useSandbox) return;
  // Resume, drop recovery and token expiry can fire together; a second join_channel gets us kicked.
  const running = rejoinFlights.get(this);
  const same = running?.generation === generation ? running : null;
  if (same && (same.fresh || !freshToken)) return same.done;
  const flight: RejoinFlight = {
    generation,
    fresh: freshToken,
    done: (same ? same.done : Promise.resolve())
      .then(() => runRejoin.call(this, generation, freshToken))
      .finally(() => {
        if (rejoinFlights.get(this) === flight) rejoinFlights.delete(this);
      }),
  };
  rejoinFlights.set(this, flight);
  return flight.done;
}

async function runRejoin(this: ClubboxApp, generation: number, freshToken: boolean): Promise<void> {
  if (!inRoomSession(this, generation) || !this.currentChannel) return;
  try {
    if (freshToken) {
      const channelId = this.channelApiId(this.currentChannel);
      this.audioConnected = false;
      await agoraVoice.leave();
      if (this.roomSession.generation !== generation || !this.currentChannel) return;
      const joined = await clubhouseClient.joinChannel(channelId);
      if (this.roomSession.generation !== generation || !this.currentChannel) return;
      if (joined?.token) {
        this.currentChannel = { ...this.currentChannel, token: joined.token };
      }
      if (Array.isArray(joined?.users) && joined.users.length > 0) {
        this.applyRoomUpdate(joined);
        this.pubnubSource.setChannel(this.currentChannel);
      }
      this.pubnubSource.rememberToken(joined?.pubnub_token);
    }
    await this.connectRoomAudio(generation);
    if (this.roomSession.generation !== generation) return;
    this.syncAgoraRole();
    this.renderCockpit();
    this.renderStage();
  } catch (err) {
    this.reportApiError(err);
    this.showToast(t('agoraConnectionLost'), '🔇');
  }
}

export async function connectRoomAudio(this: ClubboxApp, generation: number) : Promise<void> {
    if (!inRoomSession(this, generation) || !this.currentChannel || clubhouseClient.getConfig().useSandbox) return;
    if (!this.me) {
      this.audioConnected = false;
      this.showToast(t('signInToHear'), '🔑');
      return;
    }
    console.log(
      `[Clubbox] connectRoomAudio web_listening=${String(this.currentChannel.is_web_listening_enabled)}`
        + ` tokenLen=${this.currentChannel.token?.length ?? 0}`
        + ` channel=${this.currentChannel.channel}`,
    );
    if (this.currentChannel.is_web_listening_enabled === false && this.isMeSpeaker()) {
      this.showToast(t('webListeningOffHint'), '🌐');
    }
    if (!clubhouseClient.getConfig().agoraAppId) {
      this.audioConnected = false;
      clubhouseClient.noteApiHealth('agora', t('audioKeyNotFound'));
      this.showToast(t('audioKeyNotFound'), '🔇');
      return;
    }
    if (!this.currentChannel.token) {
      this.audioConnected = false;
      this.showToast(t('noAudioToken'), '🔇');
      return;
    }
    const ok = await agoraVoice.join(
      this.currentChannel.channel,
      this.currentChannel.token,
      this.me.user_id,
      { isSpeaker: this.isMeSpeaker(), isMusicMode: audioEngine.getIsMusicMode(), keepMute: true }
    );
    if (this.roomSession.generation !== generation) {
      await agoraVoice.leave();
      return;
    }
    this.audioConnected = ok;
    if (!ok) {
      const result = agoraVoice.getLastJoinResult();
      if (result?.kind === 'banned') this.showToast(t('agoraBanned'), '🔇');
      else if (result?.kind === 'device') this.showToast(t('micPermissionDenied'), '🔇');
      else this.showToast(t('audioTokenGap'), '🔇');
    }
    void this.refreshConnectionStatus();
  }

export async function releaseRoomLocally(this: ClubboxApp, options: { skipServer?: boolean } = {}) : Promise<void> {
    const running = leaveFlights.get(this);
    if (running) return running;
    const done = runRelease.call(this, options).finally(() => leaveFlights.delete(this));
    leaveFlights.set(this, done);
    return done;
  }

async function runRelease(this: ClubboxApp, options: { skipServer?: boolean }) : Promise<void> {
    const channel = this.currentChannel;
    const channelId = channel ? this.channelApiId(channel) : null;
    this.privateVoice = false;
    this.privateLines = [];
    this.closeProfileDrawer();
    audioEngine.setFocusedRemote(null);
    audioEngine.setAdaptiveListening(false);
    audioEngine.setRoomHeard(true);
    audioEngine.stopVoiceNote();
    this.roomSession = finishLeave(this.roomSession);
    this.handRaisePendingGeneration = null;
    this.joinInFlight = false;
    this.agoraRoleSyncing = false;
    this.acceptingInvite = false;
    this.agoraPromoteFailures = 0;
    // Stop presence first so active_ping cannot re-assert us while we leave.
    this.stopRoomPresence();
    this.dismissedSpeakerInvite = false;
    this.closeSpeakerInvite(false);
    clubhouseClient.setHandRaised(false);
    audioEngine.stopProStems(true);
    void audioEngine.stopRecording();
    audioEngine.armClip(false);
    audioEngine.stopMicrophone();
    audioEngine.releaseExternal();
    try {
      await agoraVoice.leave();
    } catch {
      // Local publishing still stops below if leave throws.
    }
    // Tell Clubhouse we left before clearing UI state so the request always has a channel id.
    if (!options.skipServer && channelId && clubhouseClient.supports('leave_channel')) {
      try {
        await clubhouseClient.leaveChannel(channelId);
      } catch (err) {
        this.reportApiError(err);
      }
    }
    this.currentChannel = null;
    this.chatMessages = [];
    this.unreadChat = 0;
    this.audioConnected = null;
    this.openSpeakerMenuId = null;
  }

export async function leaveRoom(this: ClubboxApp, options: { silent?: boolean; end?: boolean } = {}) {
    const running = leaveFlights.get(this);
    if (running) {
      await running;
      return;
    }
    const channel = this.currentChannel;
    const hadRoom = !!channel;
    const generation = this.roomSession.generation;
    const releasedElsewhere = () => this.roomSession.generation !== generation;
    if (!hadRoom && !this.joinInFlight && !agoraVoice.getIsJoined() && !audioEngine.getIsRecording()) return;
    const myId = this.me?.user_id ?? clubhouseClient.getCurrentUserId();
    const closes = !!channel && myId != null && leaveClosesRoom(channel.users, myId);
    const sandbox = clubhouseClient.getConfig().useSandbox;
    let wantEnd = options.end === true;
    if (!options.silent && !options.end && closes) {
      if (!window.confirm(t('leaveEndsRoomConfirm'))) return;
      wantEnd = true;
    } else if (!options.silent && !options.end && hadRoom) {
      if (!window.confirm(t('leaveRoomConfirm'))) return;
    } else if (options.silent && !options.end && closes && sandbox) {
      wantEnd = true;
    }

    const endSupported = sandbox || clubhouseClient.supports('end_channel');
    const plan = planLeaveServer({ wantEnd, endSupported });

    if (plan.action === 'end_then_local' && channel) {
      try {
        await clubhouseClient.endChannel(this.channelApiId(channel));
        // The end_channel echo may already have released this room.
        if (releasedElsewhere()) {
          await leaveFlights.get(this);
          return;
        }
        await this.releaseRoomLocally({ skipServer: true });
        this.afterRoomExit(hadRoom, options.silent === true, true);
        return;
      } catch (err) {
        this.reportApiError(err);
        // Fall through: leave_channel so we do not stay ghosted in the room.
      }
    } else if (wantEnd && !endSupported) {
      this.showToast(t('availableInClubhouseApp'), '📱');
    }

    if (releasedElsewhere()) {
      await leaveFlights.get(this);
      return;
    }
    // Always best-effort leave_channel (never skipServer on Leave quietly).
    await this.releaseRoomLocally();
    this.afterRoomExit(hadRoom, options.silent === true, false);
  }

export function afterRoomExit(this: ClubboxApp, hadRoom: boolean, silent: boolean, ended: boolean) : void {
    const { stack, previous } = popView(this.viewStack);
    this.viewStack = stack;
    if (previous) this.restoreView(previous);
    else this.currentTab = 'explore';
    this.chatOpen = true;
    this.audienceSearchQuery = '';
    this.render();
    if (hadRoom && !silent) this.showToast(ended ? t('endedRoom') : t('leftRoom'), ended ? '⏹' : '👋');
    if (!hadRoom) return;
    void this.reloadChannels().then(() => {
      if (this.currentTab === 'explore') this.render();
    }).catch((err) => this.reportApiError(err));
  }

export async function endRoom(this: ClubboxApp) : Promise<void> {
    const channel = this.currentChannel;
    const myId = this.me?.user_id ?? clubhouseClient.getCurrentUserId();
    if (!channel || !this.isMeModerator() || myId == null) return;
    if (!this.allowAction('end_channel')) return;
    if (roomHasOthers(channel.users, myId) && !window.confirm(t('endRoomConfirm'))) return;
    await this.leaveRoom({ silent: true, end: true });
  }

export async function sendChatMessage(this: ClubboxApp) {
    const input = document.getElementById('chat-input') as HTMLInputElement;
    if (!input || !input.value.trim() || !this.currentChannel) return;
    if (this.currentChannel.is_chat_enabled === false) {
      this.showToast(t('chatOff'), '💬');
      return;
    }

    if (!this.me) {
      this.showToast(t('signInToChat'), '🔑');
      this.currentTab = 'login';
      this.render();
      return;
    }

    const text = input.value.trim();
    if (!clubhouseClient.getConfig().useSandbox) {
      if (!this.allowAction('send_channel_message')) return;
      try {
        await clubhouseClient.sendChannelMessage(this.channelApiId(this.currentChannel), text);
      } catch (err) {
        this.reportApiError(err);
        return;
      }
      input.value = '';
      await this.refreshChat();
      return;
    }

    const newMsg: CHChatMessage = {
      id: 'msg-' + Date.now(),
      user_id: this.me.user_id,
      name: this.me.name,
      username: this.me.username,
      photo_url: this.me.photo_url,
      message: text,
      timestamp: 'Just now',
    };

    this.chatMessages.push(newMsg);
    input.value = '';
    this.renderChat();
    const scrollEl = document.getElementById('chat-scroll');
    if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight;
  }

export async function confirmCreateRoom(this: ClubboxApp) : Promise<void> {
    const topic = (document.getElementById('new-room-topic') as HTMLInputElement | null)?.value.trim();
    const privacy = (document.getElementById('new-room-privacy') as HTMLInputElement | HTMLSelectElement | null)?.value;
    const audience = privacy === 'friends' || privacy === 'friends-of-friends' || privacy === 'house'
      || privacy === 'social' || privacy === 'closed' ? privacy : 'public';
    const clubField = document.getElementById('new-room-house') as HTMLInputElement | HTMLSelectElement | null;
    const socialClubId = audience === 'house' && clubField?.value ? Number(clubField.value) : undefined;
    const disableReplay = document.getElementById('new-room-disable-replay') as HTMLInputElement | null;
    const replaysEl = document.getElementById('new-room-replays') as HTMLInputElement | null;
    const replayEnabled = disableReplay
      ? !disableReplay.checked
      : replaysEl
        ? (replaysEl.type === 'checkbox' ? replaysEl.checked : replaysEl.value !== '0')
        : true;
    const chatEnabled = (document.getElementById('new-room-chat') as HTMLInputElement | null)?.checked !== false;
    const handraiseRaw = (document.getElementById('new-room-handraise') as HTMLSelectElement | null)?.value;
    const handraisePermission = handraiseRaw === '2' ? 2 : handraiseRaw === '1' ? 1 : undefined;
    const link = (document.getElementById('new-room-link') as HTMLInputElement | null)?.value.trim() || undefined;
    const confirmBtn = document.querySelector('[data-action="confirm-create"]') as HTMLButtonElement | null;
    if (!topic) {
      this.showToast(t('enterTopic'), '⚠️');
      return;
    }
    if (!this.allowAction('create_channel')) return;
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = t('starting');
    }
    try {
      const newChan = await clubhouseClient.createChannel(topic, {
        audience,
        replayEnabled,
        chatEnabled,
        ...(typeof socialClubId === 'number' && Number.isFinite(socialClubId) ? { socialClubId } : {}),
        ...(handraisePermission != null ? { handraisePermission } : {}),
        ...(link ? { link } : {}),
      });
      this.channelsList.unshift(newChan);
      this.closeCreateModal();
      await this.joinRoom(newChan.channel || newChan.channel_id.toString(), newChan);
    } catch (err) {
      this.reportApiError(err);
      if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.textContent = t('goLive');
      }
    }
  }

export function stageControlFlags(app: ClubboxApp) {
  return roomControlFlags(
    readUserCapabilities(app.currentChannel),
    (endpoint) => clubhouseClient.supports(endpoint),
  );
}

export function wireRoomCtl(proto: ClubboxApp): void {
  proto.handleBeforeUnload = handleBeforeUnload;
  proto.handleLifecycleEvent = handleLifecycleEvent;
  proto.startRoomPresence = startRoomPresence;
  proto.stopChatPolling = stopChatPolling;
  proto.syncChatPolling = syncChatPolling;
  proto.stopRoomPresence = stopRoomPresence;
  proto.refreshChat = refreshChat;
  proto.channelApiId = channelApiId;
  proto.applyRoomUpdate = applyRoomUpdate;
  proto.isMeSpeaker = isMeSpeaker;
  proto.isMeModerator = isMeModerator;
  proto.syncAgoraRole = syncAgoraRole;
  proto.runAgoraRoleSync = runAgoraRoleSync;
  proto.inviteToStage = inviteToStage;
  proto.moderateSpeaker = moderateSpeaker;
  proto.maybeShowSpeakerInvite = maybeShowSpeakerInvite;
  proto.renderSpeakerInvite = renderSpeakerInvite;
  proto.closeSpeakerInvite = closeSpeakerInvite;
  proto.acceptSpeakerInvite = acceptSpeakerInvite;
  proto.muteByModerator = muteByModerator;
  proto.declineSpeakerInvite = declineSpeakerInvite;
  proto.muteEveryone = muteEveryone;
  proto.setHandRaisePermission = setHandRaisePermission;
  proto.renameRoom = renameRoom;
  proto.sendReaction = sendReaction;
  proto.sendGifReaction = sendGifReaction;
  proto.openPingPanel = openPingPanel;
  proto.closePingInvitePanel = closePingInvitePanel;
  proto.searchPingCandidates = searchPingCandidates;
  proto.togglePingSelect = togglePingSelect;
  proto.sendPings = sendPings;
  proto.setRoomVisibility = setRoomVisibility;
  proto.refreshStageManual = refreshStageManual;
  proto.toggleHandRaise = toggleHandRaise;
  proto.recordingAllowed = recordingAllowed;
  proto.syncRecBanner = syncRecBanner;
  proto.toggleRecording = toggleRecording;
  proto.clipsAllowed = clipsAllowed;
  proto.syncClipArm = syncClipArm;
  proto.saveClip = saveClip;
  proto.allowAction = allowAction;
  proto.joinRoom = joinRoom;
  proto.connectRoomAudio = connectRoomAudio;
  proto.rejoinAgoraAfterDrop = rejoinAgoraAfterDrop;
  proto.renewAgoraToken = renewAgoraToken;
  proto.releaseRoomLocally = releaseRoomLocally;
  proto.leaveRoom = leaveRoom;
  proto.afterRoomExit = afterRoomExit;
  proto.endRoom = endRoom;
  proto.sendChatMessage = sendChatMessage;
  proto.confirmCreateRoom = confirmCreateRoom;
}
