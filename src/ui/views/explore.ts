import { icon } from '../icons';
import { t, type MessageKey } from '../../i18n';
import type { CHChannel, FeedTopic } from '../../api/types';
import { avatarHtml } from '../avatar';
import { html, safeUrl, type SafeHtml } from '../html';
import {
  channelHasFriendSpeaker,
  hallwayPrivacyCounts,
  hallwayRoomPrivacy,
  roomTitleKeywordHits,
  speakerIsFriend,
  splitKeywordHighlight,
  visiblePrivacyChips,
  type HallwayPrivacy,
  type HallwayPrivacyChip,
} from '../../hallway/hallwayDisplay';
import type { HallwayPrefs } from '../../hallway/hallwayPrefs';

// Preview listening and "in a house" stay hidden until a capture shows those requests.

function privacyLabelKey(privacy: HallwayPrivacyChip): MessageKey {
  if (privacy === 'public') return 'roomTypePublic';
  if (privacy === 'friend_of_friend') return 'roomTypeFriendOfFriend';
  if (privacy === 'friend') return 'roomTypeFriend';
  return 'roomTypeHouse';
}

function privacyLine(channel: CHChannel): SafeHtml | string {
  const label = channel.privacy_label && channel.privacy_label !== channel.club_name ? channel.privacy_label : '';
  const tooltip = channel.privacy_tooltip || '';
  const text = label || tooltip;
  if (!text) return '';
  return html`<div class="room-card-privacy" title="${tooltip || text}">${text}</div>`;
}

function privacyBadge(channel: CHChannel): SafeHtml | string {
  const privacy = hallwayRoomPrivacy(channel);
  if (privacy === 'dm' || privacy === 'other') return '';
  return html`<span class="room-type-badge" data-room-type="${privacy}" data-privacy="${privacy}">${t(privacyLabelKey(privacy))}</span>`;
}

function housePhoto(channel: CHChannel): SafeHtml | string {
  const photo = safeUrl(channel.club_photo_url);
  if (!photo) return '';
  return html`<img class="house-photo" src="${photo}" alt="" />`;
}

function roomSpeakers(channel: CHChannel) {
  const speakers = channel.users.filter((user) => user.is_speaker);
  return speakers.length > 0 ? speakers : channel.users;
}

function renderTopicTitle(topic: string, keywords: string[]): SafeHtml {
  const hits = roomTitleKeywordHits(topic, keywords);
  if (hits.length === 0) return html`${topic}`;
  const keyword = hits[0];
  const parts = splitKeywordHighlight(topic, keyword);
  return html`${parts.map((part) => part.hit ? html`<span class="keyword-hit">${part.text}</span>` : part.text)}`;
}

function speakerName(user: CHChannel['users'][number]): SafeHtml {
  const friend = speakerIsFriend(user);
  return html`${user.name}${friend ? html`<span class="friend-star" title="${t('friendsHere')}">★</span>` : ''}`;
}

function formatRunningFor(iso: string | undefined): string {
  if (!iso) return '';
  const started = Date.parse(iso);
  if (!Number.isFinite(started)) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - started) / 60_000));
  if (minutes < 60) return t('runningForMinutes', { count: minutes });
  const hours = Math.floor(minutes / 60);
  return t('runningForHours', { count: hours });
}

function chipLabel(privacy: HallwayPrivacyChip | null, count: number): string {
  if (privacy == null) return `${t('roomTypeAll')} ${count}`;
  return `${t(privacyLabelKey(privacy))} ${count}`;
}

export function exploreView(
  channels: CHChannel[],
  topics: FeedTopic[],
  notices: string[],
  access: {
    canJoin: boolean;
    canCreate: boolean;
    canHide: boolean;
    canLoadMore?: boolean;
    loadingMore?: boolean;
  },
  hallway: HallwayPrefs,
  selectedTopicKey: string | null = null,
  options: {
    allChannels: CHChannel[];
    selectedPrivacy: HallwayPrivacy | null;
    pagesChecked: number;
    emptyMessage: string | null;
  } = {
    allChannels: channels,
    selectedPrivacy: null,
    pagesChecked: 0,
    emptyMessage: null,
  },
): SafeHtml {
  const counts = hallwayPrivacyCounts(options.allChannels);
  const privacyChips = visiblePrivacyChips(counts, options.selectedPrivacy);
  const view = html`
    <div class="hallway-page">
      <div class="hallway-heading">
        <div>
          <h2>${t('liveRooms')}</h2>
          <p>${t('liveRoomsHelp')}</p>
        </div>
        <div class="hallway-tools">
          <button class="btn btn-secondary" type="button" data-action="open-studio-tools">${icon('headphones', 18)} ${t('v3StudioQuick')}</button>
          <button class="btn btn-secondary" data-action="refresh-explore">${t('refresh')}</button>
        </div>
      </div>
      <div class="hallway-layout">
      <aside class="hallway-control-panel" aria-label="${t('v3HallwayFilters')}">
        <h3 class="hallway-panel-title">${t('v3HallwayFilters')}</h3>
      <div class="hallway-filters">
        <div class="hallway-keyword-group">
          <label class="hallway-filter-label" for="hallway-keyword-input">${t('hallwayKeywords')}</label>
          <div class="hallway-keyword-entry">
            ${icon('search', 16)}
            <input class="form-input" id="hallway-keyword-input" placeholder="${t('hallwayKeywordPlaceholder')}" />
            <button class="btn btn-secondary" type="button" data-action="add-hallway-keyword">${t('addKeyword')}</button>
          </div>
        </div>
        ${hallway.keywords.map((keyword) => html`
          <span class="hallway-keyword-chip">${keyword}
            <button type="button" class="top-icon-btn" data-action="remove-hallway-keyword" data-keyword="${keyword}">×</button>
          </span>
        `)}
        ${hallway.keywords.length ? html`
          <label class="hallway-filter-toggle">
            <input type="checkbox" id="hallway-only-keywords" data-action="toggle-hallway-only-keywords" ${hallway.onlyKeywordMatches ? 'checked' : ''} />
            ${t('onlyKeywordRooms')}
          </label>
        ` : ''}
        <label class="hallway-filter-toggle">
          <input type="checkbox" id="hallway-show-nsfw" data-action="toggle-hallway-nsfw" ${hallway.showNsfw ? 'checked' : ''} />
          ${t('showNsfwRooms')}
        </label>
      </div>
      <div class="hallway-chip-rows">
        ${topics.length ? html`
        <div class="topic-chips">
            <button class="topic-chip ${selectedTopicKey ? '' : 'active'}" type="button" data-action="select-hallway-topic" aria-pressed="${String(!selectedTopicKey)}">${t('forYou')}</button>
            ${topics.map((topic) => html`
              <button class="topic-chip ${selectedTopicKey === topic.key ? 'active' : ''}" type="button" data-action="select-hallway-topic" data-topic-key="${topic.key}" aria-pressed="${String(selectedTopicKey === topic.key)}">${topic.display_name}</button>
            `)}
        </div>
        <p class="list-note">${t('topicFilterLocalHelp')}</p>
        ` : ''}
        <div class="topic-chips privacy-chips" data-privacy-chips>
          ${privacyChips.map((chip) => html`
            <button
              class="topic-chip ${options.selectedPrivacy === chip.privacy ? 'active' : ''}"
              type="button"
              data-action="select-hallway-privacy"
              data-privacy="${chip.privacy ?? ''}"
              aria-pressed="${String(options.selectedPrivacy === chip.privacy)}"
            >${chipLabel(chip.privacy, chip.count)}</button>
          `)}
        </div>
        ${options.pagesChecked > 0 && options.selectedPrivacy ? html`
          <p class="list-note" data-privacy-pages-checked>${t('roomTypeCheckedPages', { count: options.pagesChecked })}</p>
        ` : ''}
      </div>
        <div class="hallway-audio-tools">
          <button class="btn btn-secondary" type="button" data-action="open-audio-setup">${icon('music', 18)} ${t('audioSetupOpen')}</button>
        </div>
      </aside>
      <section class="hallway-feed" aria-label="${t('liveRooms')}">
      ${notices.map((notice) => html`<p class="list-note">${notice}</p>`)}

      ${channels.length === 0 ? html`
        <div class="explore-empty" data-hallway-empty>
          <p>${options.emptyMessage || t('noLiveRooms')}</p>
          <button class="btn btn-secondary" data-action="refresh-explore" type="button">${t('refresh')}</button>
        </div>
      ` : html`
      <div class="rooms-grid">
        ${channels.map((ch) => {
          const speakers = roomSpeakers(ch);
          const shown = speakers.slice(0, 6);
          const extra = speakers.length - shown.length;
          const talking = speakers.filter((user) => user.is_speaking).map((user) => user.name).filter(Boolean);
          const channelId = ch.channel || ch.channel_id;
          const friendSpeaker = channelHasFriendSpeaker(ch.users);
          const runningFor = formatRunningFor(ch.time_created);
          return html`
          <article class="room-card ${ch.visited ? 'is-visited' : ''} ${access.canJoin ? '' : 'is-static'}" ${access.canJoin ? html`data-action="join-room" data-channel-id="${channelId}"` : ''} data-room-topic="${ch.topic}">
            <div>
              <div class="room-card-header">
                <span class="room-card-club">${housePhoto(ch)} ${ch.club_name || 'Clubhouse'}</span>
                <div class="room-card-stats">
                  ${privacyBadge(ch)}
                  <span>${icon('users', 14)} ${ch.num_all}</span>
                  <span>${icon('mic', 14)} ${ch.num_speakers}</span>
                </div>
              </div>
              <h3 class="room-card-topic">${renderTopicTitle(ch.topic, hallway.keywords)}</h3>
              ${privacyLine(ch)}
              <div class="room-card-meta">
              <div class="replay-note">${ch.is_replay_enabled ? t('replaysOn') : t('replaysOff')}</div>
              <div class="replay-note">${ch.is_clips_enabled ? t('clipsOn') : t('clipsOff')}</div>
              ${runningFor ? html`<div class="replay-note">${runningFor}</div>` : ''}
              ${ch.is_active_trending_topic_channel ? html`<div class="replay-note">${t('trending')}</div>` : ''}
              ${ch.is_social_mode ? html`<div class="replay-note">${t('socialRoom')}</div>` : ''}
              ${ch.is_nsfw ? html`<div class="replay-note">${t('showNsfwRooms')}</div>` : ''}
              ${friendSpeaker ? html`<div class="replay-note">${t('friendsHere')}: ${friendSpeaker.name}★</div>` : ''}
              </div>
            </div>

            <div class="room-card-bottom">
              <div class="room-card-speakers">
                <div class="speaker-avatar-overlap">
                  ${shown.map((user) => avatarHtml(user, 44))}
                  ${extra > 0 ? html`<span class="room-card-more">${t('moreSpeakers', { count: extra })}</span>` : ''}
                </div>
                <div class="speaker-names-list">
                  ${shown.map((user, index) => html`${index > 0 ? ', ' : ''}${speakerName(user)}${ch.creator_user_profile_id === user.user_id ? html` <span class="host-tag">${t('host')}</span>` : ''}`)}
                </div>
              </div>
              ${talking.length > 0 ? html`<div class="room-card-speaking">${icon('mic', 14)}<span>${t('speakingNow', { names: talking.join(', ') })}</span></div>` : ''}
              <div class="room-card-actions">
              ${access.canJoin ? html`
                <button class="btn btn-primary" type="button" data-action="join-room" data-channel-id="${channelId}">
                  ${t('joinStage')}
                </button>
              ` : html`
                <button class="btn btn-secondary" type="button" disabled title="${t('notVerifiedHint')}">${t('notVerifiedYet')}</button>
              `}
              ${safeUrl(ch.url) ? html`<button class="btn btn-secondary room-share" type="button" data-action="copy-room-link" data-channel-id="${ch.channel || ch.channel_id}">${t('copyLink')}</button>` : ''}
              ${access.canHide ? html`<button class="btn btn-secondary room-share" type="button" data-action="hide-room" data-channel-id="${ch.channel || ch.channel_id}">${t('hide')}</button>` : ''}
              </div>
            </div>
          </article>
        `;
        })}
      </div>
      ${access.canLoadMore ? html`
        <div class="hallway-load-more">
          <button class="btn btn-secondary" type="button" data-action="load-more-hallway" ${access.loadingMore ? 'disabled' : ''}>
            ${t('loadMoreRooms')}
          </button>
        </div>
      ` : ''}
      `}
      </section>
      </div>
    </div>
  `;
  queueMicrotask(() => {
    document.getElementById('view-root')?.classList.remove('has-fab-pad');
  });
  return view;
}
