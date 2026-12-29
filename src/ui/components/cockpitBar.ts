import { t } from '../../i18n';
import type { SoundEffectItem } from '../../api/types';
import { html, type SafeHtml } from '../html';
import { icon } from '../icons';

export interface CockpitState {
  muted: boolean;
  musicMode: boolean;
  recording: boolean;
  handRaised: boolean;
  handDisabled: boolean;
  handPending?: boolean;
  canRaiseHand: boolean;
  showAudioRetry: boolean;
  isSpeaker: boolean;
  inRoom: boolean;
  roomTitle: string;
  effects: SoundEffectItem[];
  latestChat: string;
  unreadChat: number;
  chatOpen: boolean;
  canChat: boolean;
  canClip: boolean;
  canRecord: boolean;
  recordHint: string;
  micVolume: number;
  monitorEnabled: boolean;
  reactionsOpen: boolean;
  soundsOpen: boolean;
  canReact: boolean;
  canGifReact: boolean;
  overflowOpen: boolean;
  showMusicMute: boolean;
  musicMuted: boolean;
  soundpadVolume: number;
  onStage: boolean;
  /** Listener still has a pending speaker invite. */
  invitePending?: boolean;
  /** Agora uplink/downlink 0–6; 0 = unknown. */
  networkQuality?: { uplink: number; downlink: number };
}

function toggleBtn(
  action: string,
  label: string,
  iconName: Parameters<typeof icon>[0],
  opts: {
    item?: string;
    active?: boolean;
    disabled?: boolean;
    title?: string;
    extraClass?: string;
    extra?: string;
    badge?: number;
  } = {},
): SafeHtml {
  const item = opts.item ? html`data-room-bar-item="${opts.item}"` : '';
  const active = opts.active ? 'active' : '';
  const disabled = opts.disabled ? 'disabled' : '';
  const extraClass = opts.extraClass ?? '';
  const badge = opts.badge && opts.badge > 0
    ? html`<span class="room-bar-badge">${String(opts.badge)}</span>`
    : '';
  return html`
    <button
      class="toggle-state-btn ${active} ${extraClass}"
      type="button"
      data-action="${action}"
      ${item}
      aria-label="${label}"
      title="${opts.title ?? label}"
      ${disabled}
      ${opts.extra ?? ''}
    >${icon(iconName)}<span class="room-bar-label visually-hidden">${label}</span>${badge}</button>
  `;
}

export function cockpitBar(state: CockpitState): SafeHtml {
  const showAcceptInvite = !!state.invitePending && !state.isSpeaker;
  const showHand = state.inRoom && state.canRaiseHand && !state.isSpeaker && !showAcceptInvite;
  const handLabel = state.handPending ? t('v3HandPending') : state.handRaised ? t('v3LowerHand') : t('raiseHand');
  const showRecord = state.canRecord || state.recording || state.canClip;
  const micLabel = state.isSpeaker ? (!state.muted ? t('liveBadge') : t('mutedLabel')) : t('micLabel');
  const nq = state.networkQuality;
  const nqScore = nq ? Math.max(nq.uplink, nq.downlink) : 0;
  const nqLevel = !nq || nqScore <= 0 ? 'unknown' : nqScore <= 2 ? 'good' : nqScore <= 4 ? 'fair' : 'poor';
  const nqTitle = nq
    ? t('networkQualityTitle', { up: nq.uplink, down: nq.downlink })
    : '';
  return html`
    <div class="cockpit-bar" data-cockpit="room">
      ${state.inRoom && state.roomTitle ? html`
        <button
          class="room-bar-title ${state.onStage ? '' : 'is-away'}"
          type="button"
          data-action="nav"
          data-tab="stage"
          data-room-title
          data-room-bar-item="title"
          title="${state.onStage ? state.roomTitle : t('backToRoom')}"
        >${!state.onStage ? html`<span class="room-bar-back" aria-hidden="true">←</span>` : ''}<span class="room-bar-title-text">${state.roomTitle}</span></button>
      ` : ''}
      ${state.inRoom && nq ? html`<span
        class="network-quality-dot network-quality-${nqLevel}"
        data-network-quality
        title="${nqTitle}"
        aria-label="${nqTitle}"
      ></span>` : ''}
      ${state.latestChat ? html`
        <button class="chat-ticker room-bar-foldable" type="button" data-action="nav" data-tab="stage" title="${state.latestChat}">${state.latestChat}</button>
      ` : ''}
      ${state.showAudioRetry ? html`
        <button class="btn btn-secondary audio-retry-btn" data-action="retry-audio" type="button">${t('retryAudio')}</button>
      ` : ''}

      <div class="cockpit-left">
        <div class="mic-control-cluster">
          <button
            class="mic-toggle-btn ${!state.muted ? 'unmuted' : ''}"
            id="mic-toggle-btn"
            type="button"
            data-action="toggle-mic"
            data-room-bar-item="mic"
            aria-label="${t('mic')}"
            title="${t('toggleMic')}"
          >${icon(state.muted ? 'micOff' : 'mic', 22)}</button>
          <div class="mic-meter-box">
            <span class="mic-meter-label">${micLabel}</span>
            <div class="meter-bar-track">
              <div class="meter-bar-fill" id="vu-meter-fill"></div>
            </div>
            <input type="range" id="mic-vol-slider" min="0" max="1" step="0.05" value="${String(state.micVolume)}" title="${t('micLevel')}" />
          </div>
        </div>

        ${toggleBtn('toggle-monitor', t('hearMyself'), 'headphones', {
          active: state.monitorEnabled,
          title: t('hearMyself'),
        })}
        ${toggleBtn('toggle-music', t('musicMode'), 'music', {
          active: state.musicMode,
          extra: 'id="music-mode-btn"',
          title: t('musicModeTitle'),
        })}
        ${state.showMusicMute ? toggleBtn('toggle-music-mute', t('cockpitMusic'), state.musicMuted ? 'speakerOff' : 'speaker', {
          active: !state.musicMuted,
          extraClass: `room-bar-secondary${state.musicMuted ? ' is-muted' : ''}`,
          title: t('cockpitMusicTitle'),
        }) : ''}
      </div>

      <div class="cockpit-right">
        ${showAcceptInvite ? toggleBtn('accept-invite', t('acceptInvite'), 'hand', {
          item: 'hand',
          active: true,
          title: t('acceptInviteTitle'),
          extra: 'id="accept-invite-btn"',
        }) : ''}
        ${showHand ? html`
          <button class="toggle-state-btn room-hand-control ${state.handRaised ? 'active' : ''}" id="hand-btn" type="button"
            data-action="toggle-hand" data-room-bar-item="hand" aria-label="${handLabel}"
            aria-pressed="${state.handRaised ? 'true' : 'false'}" aria-busy="${state.handPending ? 'true' : 'false'}"
            title="${state.handDisabled && !state.handRaised ? t('handOff') : handLabel}"
            ${state.handPending || (state.handDisabled && !state.handRaised) ? 'disabled' : ''}>
            ${icon('hand', 18)}<span class="room-hand-label">${handLabel}</span>
          </button>
        ` : ''}

        ${state.inRoom ? toggleBtn('toggle-reactions', t('reactions'), 'smile', {
          item: 'reactions',
          extraClass: 'room-bar-secondary',
          active: state.reactionsOpen,
          disabled: !state.canReact,
        }) : ''}

        ${state.inRoom ? toggleBtn('toggle-sounds', t('sounds'), 'pads', {
          item: 'sounds',
          extraClass: 'room-bar-secondary',
          active: state.soundsOpen,
        }) : ''}

        ${state.inRoom ? toggleBtn('save-clip', t('clip'), 'clip', {
          extraClass: 'room-bar-foldable',
          disabled: !state.canClip,
          title: state.canClip ? t('clipTitle') : t('clipUnavailable'),
        }) : ''}

        ${state.inRoom && showRecord ? html`
          <button
            class="toggle-state-btn room-bar-foldable ${state.recording ? 'record-active' : ''}"
            type="button"
            data-action="toggle-record"
            data-room-bar-item="record"
            id="record-btn"
            aria-label="${t('record')}"
            title="${state.recordHint}"
            ${state.canRecord || state.recording ? '' : 'disabled'}
          >${icon('record')}<span class="room-bar-label visually-hidden">${t('record')}</span><span class="room-bar-timer" id="record-timer" ${state.recording ? '' : 'hidden'}>${state.recording ? '00:00' : ''}</span></button>
        ` : ''}

        ${state.inRoom ? toggleBtn('toggle-chat', t('chat'), 'chat', {
          item: 'chat',
          extraClass: 'room-bar-foldable',
          active: state.chatOpen,
          disabled: !state.canChat,
          title: state.unreadChat > 0 ? t('unreadChat', { count: state.unreadChat }) : (state.canChat ? t('chat') : t('chatOff')),
          badge: state.unreadChat,
        }) : ''}

        ${state.inRoom ? toggleBtn('open-room-details', t('details'), 'details', { item: 'details' }) : ''}

        ${state.inRoom ? html`
          <button
            class="toggle-state-btn room-bar-more ${state.overflowOpen ? 'active' : ''}"
            type="button"
            data-action="toggle-room-bar-more"
            aria-label="${t('moreOptions')}"
            title="${t('moreOptions')}"
            aria-expanded="${state.overflowOpen ? 'true' : 'false'}"
          >${icon('more')}<span class="room-bar-label visually-hidden">${t('moreOptions')}</span></button>
        ` : ''}

        ${state.inRoom ? html`
          <button class="btn btn-danger room-bar-leave" type="button" data-action="leave-room" data-room-bar-item="leave" aria-label="${t('leave')}" title="${t('leave')}">
            ${icon('leave')}<span class="room-bar-label visually-hidden">${t('leave')}</span>
          </button>
        ` : ''}
      </div>

      ${state.overflowOpen && state.inRoom ? html`
        <div class="room-bar-popover" data-room-bar-overflow>
          ${state.latestChat ? html`
            <button class="room-bar-overflow-item" type="button" data-action="nav" data-tab="stage">${t('chat')}: ${state.latestChat}</button>
          ` : ''}
          ${state.showMusicMute ? html`
            <button class="room-bar-overflow-item" type="button" data-action="toggle-music-mute">${icon(state.musicMuted ? 'speakerOff' : 'speaker')}${t('cockpitMusic')}</button>
          ` : ''}
          <button class="room-bar-overflow-item" type="button" data-action="toggle-reactions" ${state.canReact ? '' : 'disabled'}>${icon('smile')}${t('reactions')}</button>
          <button class="room-bar-overflow-item" type="button" data-action="toggle-sounds">${icon('pads')}${t('sounds')}</button>
          <button class="room-bar-overflow-item" type="button" data-action="save-clip" ${state.canClip ? '' : 'disabled'}>${icon('clip')}${t('clip')}</button>
          ${showRecord ? html`
            <button class="room-bar-overflow-item" type="button" data-action="toggle-record" ${state.canRecord || state.recording ? '' : 'disabled'}>${icon('record')}${t('record')}</button>
          ` : ''}
          <button class="room-bar-overflow-item" type="button" data-action="toggle-chat" ${state.canChat ? '' : 'disabled'}>${icon('chat')}${t('chat')}</button>
        </div>
      ` : ''}

      ${state.reactionsOpen ? html`
        <div class="room-bar-popover" data-reactions-popover>
          <div class="reaction-pad" role="group" aria-label="${t('sendReaction')}">
            ${['👏', '❤️', '🔥', '😂'].map((emoji) => html`
              <button class="btn btn-secondary reaction-btn" type="button" data-action="send-reaction" data-emoji="${emoji}">${emoji}</button>
            `)}
          </div>
          ${state.canGifReact ? html`
            <div class="gif-reaction-row">
              <input class="form-input" id="gif-reaction-input" type="url" placeholder="${t('gifReactionPlaceholder')}" aria-label="${t('gifReactionLabel')}" />
              <button class="btn btn-secondary" type="button" data-action="send-gif-reaction">${t('gifReactionSend')}</button>
            </div>
          ` : ''}
        </div>
      ` : ''}

      ${state.soundsOpen ? html`
        <div class="room-bar-popover room-sounds-panel" data-sounds-panel>
          <p class="room-sounds-note">${t('soundboardLocalOnly')}</p>
          <div class="soundboard-grid">
            ${state.effects.map((fx) => html`
              <button class="soundpad-play" type="button" data-action="play-sound" data-fx-id="${fx.id}">
                <span class="soundpad-hotkey">${fx.hotkey || t('noHotkey')}</span>
                <span class="soundpad-icon">${fx.icon}</span>
                <span class="soundpad-name">${fx.name}</span>
              </button>
            `)}
          </div>
          <div class="room-sounds-controls">
            <label class="form-label" for="soundpad-vol-slider">${t('soundpadVolume')}</label>
            <input type="range" id="soundpad-vol-slider" min="0" max="1" step="0.05" value="${String(state.soundpadVolume)}" />
            <span id="soundpad-vol-label">${String(Math.round(state.soundpadVolume * 100))}%</span>
            <button class="btn btn-secondary" type="button" data-action="stop-sounds">${t('stopSounds')}</button>
            <button class="btn btn-secondary" type="button" data-action="duck-sounds" title="${t('duckSounds')}">${t('duckSounds')}</button>
          </div>
        </div>
      ` : ''}
    </div>
  `;
}
