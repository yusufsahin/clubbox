import { t } from '../../i18n';
import { isFriend, relationshipFromStatus } from '../../api/relationship';
import type { CHChannelDetail, CHChatMessage, CHUser } from '../../api/types';
import { audienceMatchesQuery } from '../../studio/audienceSearch';
import { avatarHtml } from '../avatar';
import { icon } from '../icons';
import { html, type SafeHtml } from '../html';

export interface StageState {
  channel: CHChannelDetail;
  me: CHUser | null;
  openSpeakerMenuId: number | null;
  audioDisconnected: boolean;
  moderator: boolean;
  canMute: boolean;
  canMod: boolean;
  canMoveToAudience: boolean;
  canInvite: boolean;
  canEnd: boolean;
  canMuteEveryone: boolean;
  canBlock: boolean;
  canRename: boolean;
  canHandraise: boolean;
  canReact: boolean;
  canGifReact: boolean;
  canPing: boolean;
  canChangeVisibility: boolean;
  canFollow: boolean;
  audienceSearch: string;
  focusedRemoteUid?: string | null;
  adaptiveListening?: boolean;
  handraiseMode: 'off' | '1' | '2';
  handRequest?: { raised: boolean; pending: boolean; available: boolean; disabled: boolean };
  visibilityMode: 'open' | 'social' | 'other';
}

function unverifiedAction(): SafeHtml {
  return html`<span class="invited-tag" title="${t('availableInClubhouseApp')}">${t('availableInClubhouseApp')}</span>`;
}

export function emptyStageView(): SafeHtml {
  return html`
    <div class="empty-stage-v3">
      <div class="empty-stage-icon">${icon('mic', 32)}</div>
      <h2 style="font-size:22px; font-weight:700; margin-bottom:8px;">${t('emptyStageTitle')}</h2>
      <p style="color:var(--text-muted); max-width:440px; margin:0 auto 24px;">${t('emptyStageBody')}</p>
      <button class="btn btn-primary" data-action="nav" data-tab="explore">${icon('home', 18)} ${t('exploreRooms')}</button>
    </div>
  `;
}

export function stageView(column: SafeHtml, messages: SafeHtml, chatOpen: boolean): SafeHtml {
  return html`
    <div class="stage-main-wrapper">
      <div id="realtime-banner" hidden class="rec-banner" style="margin: 0 0 8px;">${t('realtimeReconnecting')}</div>
      <div class="stage-content-col" id="stage-column">
        ${column}
      </div>

      ${chatOpen ? html`
        <aside class="stage-chat-panel">
          <div class="chat-panel-header">
            <span>${t('roomChat')}</span>
            <button class="top-icon-btn" type="button" data-action="toggle-chat" title="${t('close')}" aria-label="${t('close')}">✕</button>
          </div>
          <div class="chat-messages-scroll" id="chat-scroll">
            ${messages}
          </div>
          <div class="chat-input-bar">
            <input class="form-input" id="chat-input" aria-label="${t('chatPlaceholder')}" placeholder="${t('chatPlaceholder')}" style="padding: 8px 12px; font-size: 13px;" />
            <button class="btn btn-primary" data-action="send-chat" style="padding: 8px 12px;">${t('send')}</button>
          </div>
        </aside>
      ` : ''}
    </div>
  `;
}

export function stageColumn(state: StageState): SafeHtml {
  const speakers = state.channel.users.filter((u) => u.is_speaker || u.is_moderator);
  const moderatorSpeakers = speakers.filter((speaker) => speaker.is_moderator);
  const otherSpeakers = speakers.filter((speaker) => !speaker.is_moderator);
  const speakerGroups = [
    { id: 'moderators', label: t('v3Moderators'), people: moderatorSpeakers },
    { id: 'speakers', label: t('v3Speakers'), people: otherSpeakers },
  ].filter((group) => group.people.length > 0);
  const focused = speakers.find((speaker) => String(speaker.user_id) === state.focusedRemoteUid);
  const listeners = state.channel.users.filter((u) => !u.is_speaker && !u.is_moderator);
  const raisedHands = listeners.filter((u) => u.is_hand_raised);
  let audience = listeners.filter((u) => !u.is_hand_raised);
  const hand = state.handRequest;
  const handLabel = hand?.pending ? t('v3HandPending') : hand?.raised ? t('v3LowerHand') : t('raiseHand');
  if (state.audienceSearch.trim()) {
    audience = audience.filter((user) => audienceMatchesQuery(user, state.audienceSearch));
  }
  return html`
        <div class="stage-section">
          <div>
            <div class="stage-header" style="margin-bottom:16px;">
              <div class="section-title">
                <span>${t('stageSpeakers')}</span>
                <span class="badge">${speakers.length}</span>
              </div>
              <div class="stage-listening-tools">
                <button class="btn btn-secondary stage-studio-entry" type="button" data-action="open-studio-tools">${icon('headphones', 16)} ${t('v3StudioQuick')}</button>
                <span style="font-size:12px; color:var(--text-dim);">${state.audioDisconnected ? t('audioDisconnected') : t('roomAudio')}</span>
                <button class="listening-focus-btn" type="button" data-action="toggle-adaptive-listening" aria-pressed="${state.adaptiveListening ? 'true' : 'false'}" title="${t('adaptiveListeningHelp')}">${icon('headphones', 14)} ${t('adaptiveListening')}</button>
              </div>
            </div>
            ${hand ? html`
              <div class="stage-hand-strip ${hand.raised ? 'is-raised' : ''}">
                <div class="stage-hand-copy">
                  <span class="stage-hand-icon">${icon('hand', 20)}</span>
                  <div><strong>${t(hand.raised ? 'v3HandWaiting' : 'v3HandSpeak')}</strong>
                    <p role="status">${t(hand.pending ? 'v3HandPending' : !hand.available ? 'availableInClubhouseApp' : hand.raised ? 'v3HandWaitingHelp' : hand.disabled ? 'handOff' : 'v3HandSpeakHelp')}</p></div>
                </div>
                ${hand.available ? html`<button type="button" class="btn ${hand.raised ? 'btn-secondary' : 'btn-primary'} stage-hand-action"
                  data-action="toggle-stage-hand" aria-pressed="${hand.raised ? 'true' : 'false'}" aria-busy="${hand.pending ? 'true' : 'false'}"
                  ${hand.pending || (hand.disabled && !hand.raised) ? 'disabled' : ''}>${icon('hand', 16)} ${handLabel}</button>` : ''}
              </div>` : ''}
            ${focused ? html`<p class="listening-focus-note" role="status">${t('listeningFocusSelected', { name: focused.name })}</p>` : ''}
            <div class="stage-speaker-groups">${speakerGroups.map((group) => html`
            <section class="stage-people-group" data-stage-group="${group.id}" style="width:min(100%, ${Math.min(group.people.length, 10) * 136 - 8}px);">
              <h3 class="stage-group-label">${group.label} <span>${group.people.length}</span></h3>
            <div class="speakers-grid">
              ${group.people.map((speaker) => html`
                <div class="speaker-card ${speaker.is_speaking ? 'speaking' : ''} ${speaker.user_id === state.me?.user_id ? 'me-speaker' : ''}" data-action="open-profile" data-user-id="${speaker.user_id}">
                  <div class="avatar-wrapper">
                    ${avatarHtml(speaker, 82, 'avatar-img')}
                    ${speaker.is_moderator ? html`<span class="badge-crown" title="${t('moderator')}">👑</span>` : ''}
                    ${speaker.is_muted ? html`<span class="badge-mute" title="${t('muted')}">🔇</span>` : ''}
                    ${showFollow(speaker, state) ? html`
                      <button class="speaker-follow-btn" type="button" data-action="follow-user" data-user-id="${speaker.user_id}" title="${t('relationshipNone')}">+</button>
                    ` : ''}
                  </div>
                  <div class="speaker-name" title="${speaker.name}">${speaker.name}</div>
                  <div class="stage-role-line">${state.channel.creator_user_profile_id === speaker.user_id ? html`<span class="host-tag">${t('host')}</span>` : speaker.is_moderator ? html`<span>${t('moderator')}</span>` : ''}</div>
                  ${speaker.username ? html`<div class="speaker-handle">@${speaker.username}</div>` : ''}
                  ${state.me && speaker.user_id !== state.me.user_id ? html`
                    <button type="button" class="listening-focus-btn" data-action="focus-speaker" data-user-id="${speaker.user_id}"
                      aria-pressed="${String(speaker.user_id) === state.focusedRemoteUid ? 'true' : 'false'}"
                      aria-label="${t('listeningFocusLabel', { name: speaker.name })}" title="${t('listeningFocusHelp')}">
                      ${icon('headphones', 14)} ${t('listeningFocus')}
                    </button>
                  ` : ''}
                  ${state.moderator && speaker.user_id !== state.me?.user_id && !(state.canMute || state.canMod || state.canMoveToAudience || state.canBlock) ? unverifiedAction() : ''}
                  ${state.moderator && speaker.user_id !== state.me?.user_id && (state.canMute || state.canMod || state.canMoveToAudience || state.canBlock) ? html`
                    <button class="speaker-menu-btn" data-action="speaker-menu" data-user-id="${speaker.user_id}" title="${t('speakerActions')}">⋯</button>
                    ${state.openSpeakerMenuId === speaker.user_id ? html`
                      <div class="speaker-menu">
                        ${state.canMute && !speaker.is_muted ? html`<button type="button" data-action="moderate" data-mod-action="mute" data-user-id="${speaker.user_id}">${t('mute')}</button>` : ''}
                        ${state.canMod && !speaker.is_moderator ? html`<button type="button" data-action="moderate" data-mod-action="moderator" data-user-id="${speaker.user_id}">${t('makeModerator')}</button>` : ''}
                        ${state.canMoveToAudience ? html`<button type="button" data-action="moderate" data-mod-action="audience" data-user-id="${speaker.user_id}">${t('moveToAudience')}</button>` : ''}
                        ${state.canBlock ? html`<button type="button" data-action="moderate" data-mod-action="block" data-user-id="${speaker.user_id}">${t('blockFromRoom')}</button>` : ''}
                      </div>
                    ` : ''}
                  ` : ''}
                </div>
              `)}
            </div>
            </section>
            `)}</div>
          </div>

          ${raisedHands.length > 0 ? html`
            <section class="stage-audience-section stage-raised-section" data-stage-group="raised">
              <div class="stage-header" style="margin-bottom:12px;">
                <div class="section-title">
                    <span>${icon('hand', 18)} ${t('raisedHands')}</span>
                  <span class="badge">${raisedHands.length}</span>
                </div>
              </div>
              <div class="audience-grid">
                ${raisedHands.map((listener) => html`
                  <div class="audience-card hand-raised" data-action="open-profile" data-user-id="${listener.user_id}">
                    <div class="audience-avatar-wrapper">
                      ${avatarHtml(listener, 52, 'audience-avatar-img')}
                      <span class="stage-raised-badge" aria-label="${t('raisedHands')}">${icon('hand', 12)}</span>
                    </div>
                    <div class="audience-name">${listener.name}</div>
                    ${listener.user_id === state.me?.user_id ? html`<span class="stage-self-tag">${t('v3You')}</span>` : ''}
                    ${listener.is_invited_to_speak ? html`<div class="invited-tag">${t('invited')}</div>` : ''}
                    ${state.moderator && listener.user_id !== state.me?.user_id && !listener.is_invited_to_speak ? (state.canInvite ? html`<button class="invite-stage-btn" data-action="invite-stage" data-user-id="${listener.user_id}">${t('inviteToStage')}</button>` : unverifiedAction()) : ''}
                  </div>
                `)}
              </div>
            </section>
          ` : ''}

          ${audienceSections(audience, state)}
        </div>
  `;
}

function listenerCards(listeners: CHUser[], state: StageState): SafeHtml {
  return html`
    <div class="audience-grid">
      ${listeners.map((listener) => html`
        <div class="audience-card" data-action="open-profile" data-user-id="${listener.user_id}">
          <div class="audience-avatar-wrapper">
            ${avatarHtml(listener, 52, 'audience-avatar-img')}
          </div>
          <div class="audience-name" title="${listener.name}">${listener.name}</div>
          ${listener.user_id === state.me?.user_id ? html`<span class="stage-self-tag">${t('v3You')}</span>` : ''}
          ${listener.is_invited_to_speak ? html`<div class="invited-tag">${t('invited')}</div>` : ''}
          ${state.moderator && listener.user_id !== state.me?.user_id && !listener.is_invited_to_speak ? (state.canInvite ? html`<button class="invite-stage-btn" data-action="invite-stage" data-user-id="${listener.user_id}">${t('inviteToStage')}</button>` : unverifiedAction()) : ''}
        </div>
      `)}
    </div>
  `;
}

function audienceSection(title: string, listeners: CHUser[], state: StageState, showSearch: boolean): SafeHtml {
  return html`
    <section class="stage-audience-section" data-stage-group="${showSearch ? 'audience' : 'friends'}">
      <div class="stage-header" style="margin-bottom:12px;">
        <div class="section-title">
          <span>${title}</span>
          <span class="badge">${listeners.length}</span>
        </div>
        ${showSearch ? html`
          <input class="form-input" id="audience-search" value="${state.audienceSearch}" placeholder="${t('audienceSearchPlaceholder')}" style="max-width:240px; font-size:12px;" />
        ` : ''}
      </div>
      ${listenerCards(listeners, state)}
      ${listeners.length === 0 && state.audienceSearch.trim() ? html`<p class="list-note">${t('v3NoListeners')}</p>` : ''}
    </section>
  `;
}

function showFollow(user: CHUser, state: StageState): boolean {
  if (!state.canFollow || user.user_id === state.me?.user_id) return false;
  const relationship = relationshipFromStatus(user.follow_status);
  return relationship === 'none' || relationship === 'follower';
}

function audienceSections(listeners: CHUser[], state: StageState): SafeHtml {
  // A house-member section waits until a capture marks membership on each user.
  // Use the documented mutual relationship, not a guessed speaker-follow marker.
  const friends = listeners.filter(isFriend);
  if (friends.length === 0) return audienceSection(t('audience'), listeners, state, true);
  const others = listeners.filter((listener) => !isFriend(listener));
  return html`
    ${audienceSection(t('friendsHere'), friends, state, false)}
    ${audienceSection(t('audience'), others, state, true)}
  `;
}

export function chatList(messages: CHChatMessage[]): SafeHtml {
  if (messages.length === 0) return html`<div class="chat-empty">${t('noMessages')}</div>`;
  return html`${messages.map((msg) => html`
    <div class="chat-message-bubble">
      ${avatarHtml(msg, 28, 'chat-msg-avatar')}
      <div class="chat-msg-content">
        <div class="chat-msg-author">${msg.name}</div>
        <div class="chat-msg-text">${msg.message}</div>
      </div>
    </div>
  `)}`;
}
