const BACKOFF_MS = [1000, 2000, 4000, 8000, 16000, 32000, 60000];
const AUTH_HTTP = new Set([401, 403]);

/**
 * Classify a PubNub poll failure for api-log (shapes only — no URLs).
 * reason: http_<n> | invalid_json | network | timeout | aborted
 */
function classifyPubNubDrop(err) {
  const message = err instanceof Error ? err.message : String(err || '');
  const http = /^PubNub HTTP (\d{3})$/.exec(message);
  if (http) {
    const httpStatus = Number(http[1]);
    return { reason: `http_${httpStatus}`, httpStatus };
  }
  if (/invalid JSON/i.test(message)) {
    return { reason: 'invalid_json', httpStatus: 0 };
  }
  if (err && typeof err === 'object' && (err.name === 'AbortError' || /aborted/i.test(message))) {
    return { reason: 'aborted', httpStatus: 0 };
  }
  if (/timeout|timed out|TimeoutError/i.test(message) || (err && err.name === 'TimeoutError')) {
    return { reason: 'timeout', httpStatus: 0 };
  }
  return { reason: 'network', httpStatus: 0 };
}

/** Drop channel_speakers.* after a 400 grant failure (26.2). */
function dropSpeakersChannels(channels) {
  if (!Array.isArray(channels)) return channels;
  return channels.filter((name) => typeof name === 'string' && !name.startsWith('channel_speakers.'));
}

/**
 * Main-process PubNub REST long-poll subscriber (DESIGN §5.1).
 */
function createPubNubClient(options) {
  const {
    fetchFn,
    onMessage,
    onStatus,
  } = options;

  let stopped = true;
  let inflight = null;
  let loopRunning = false;
  let backoffIndex = 0;
  let reconnectTimer = null;
  let config = null;
  let subscribeKey = null;
  let timeToken = '0';
  let region = null;
  let backgroundPaused = false;
  let authEmitted = false;

  const emitStatus = (partial) => {
    onStatus?.({
      connected: !stopped && !reconnectTimer && !backgroundPaused,
      reconnecting: !!reconnectTimer,
      reconnectDelayMs: partial?.reconnectDelayMs,
      ...partial,
    });
  };

  const clearReconnect = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const scheduleReconnect = (err) => {
    if (stopped || !config || backgroundPaused) return;
    const drop = classifyPubNubDrop(err);

    // 401/403: stop the retry loop; renderer refreshes the token (26.2).
    if (AUTH_HTTP.has(drop.httpStatus)) {
      clearReconnect();
      if (inflight) {
        try { inflight.abort(); } catch { /* ignore */ }
      }
      // Keep config so the renderer can restart with a fresh token via start().
      stopped = true;
      if (!authEmitted) {
        authEmitted = true;
        emitStatus({
          connected: false,
          reconnecting: false,
          reason: 'auth',
          httpStatus: drop.httpStatus,
        });
      }
      return;
    }

    // 400 with channel_speakers.*: drop the ungranted channel and retry once without it.
    if (
      drop.httpStatus === 400
      && Array.isArray(config.channels)
      && config.channels.some((name) => typeof name === 'string' && name.startsWith('channel_speakers.'))
    ) {
      config.channels = dropSpeakersChannels(config.channels);
      backoffIndex = 0;
      clearReconnect();
      emitStatus({
        connected: false,
        reconnecting: true,
        reconnectDelayMs: 0,
        reason: 'channel_grant',
        httpStatus: 400,
      });
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        void pollLoop();
      }, 0);
      return;
    }

    const delay = BACKOFF_MS[Math.min(backoffIndex, BACKOFF_MS.length - 1)];
    backoffIndex = Math.min(backoffIndex + 1, BACKOFF_MS.length - 1);
    clearReconnect();
    emitStatus({
      connected: false,
      reconnecting: true,
      reconnectDelayMs: delay,
      reason: drop.reason,
      httpStatus: drop.httpStatus,
    });
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      void pollLoop();
    }, delay);
  };

  const buildUrl = () => {
    const origin = config.origin.replace(/^https?:\/\//, '');
    // Room channels as the official clients use them; a bare room id is not a Clubhouse channel.
    const list = Array.isArray(config.channels) && config.channels.length
      ? config.channels
      : [`channel_all.${config.channelId}`];
    const channel = list.map((name) => encodeURIComponent(name)).join(',');
    const params = new URLSearchParams();
    params.set('auth', config.token);
    params.set('uuid', config.uuid);
    if (config.heartbeat != null) params.set('heartbeat', String(config.heartbeat));
    if (timeToken) params.set('tt', String(timeToken));
    if (region != null) params.set('tr', String(region));
    return `https://${origin}/v2/subscribe/${subscribeKey}/${channel}/0?${params.toString()}`;
  };

  const pollOnce = async () => {
    if (stopped || !config || !subscribeKey || backgroundPaused) return;
    const url = buildUrl();
    const controller = new globalThis.AbortController();
    inflight = controller;
    try {
      const response = await fetchFn(url, {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error(`PubNub HTTP ${response.status}`);
      const text = await response.text();
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('PubNub invalid JSON');
      }
      if (parsed && !Array.isArray(parsed) && typeof parsed === 'object' && parsed.t) {
        // v2 subscribe: { t: { t: timetoken, r: region }, m: [ { c: channel, d: payload } ] }
        if (parsed.t.t != null) timeToken = String(parsed.t.t);
        if (parsed.t.r != null) region = parsed.t.r;
        for (const envelope of Array.isArray(parsed.m) ? parsed.m : []) {
          if (!envelope || typeof envelope !== 'object') continue;
          const payload = envelope.d;
          if (payload && typeof payload === 'object') onMessage?.(payload);
        }
      } else if (Array.isArray(parsed) && parsed.length >= 2) {
        const messages = parsed[0];
        const nextTt = parsed[1];
        if (nextTt != null) timeToken = String(nextTt);
        if (Array.isArray(messages)) {
          for (const envelope of messages) {
            if (!envelope || typeof envelope !== 'object') continue;
            const payload = envelope.d ?? envelope.message ?? envelope;
            if (payload && typeof payload === 'object') onMessage?.(payload);
          }
        }
      }
      backoffIndex = 0;
      authEmitted = false;
      emitStatus({ connected: true, reconnecting: false, reason: undefined, httpStatus: 0 });
    } catch (err) {
      if (stopped || backgroundPaused) return;
      if (controller.signal.aborted) {
        // Explicit stop/resubscribe/pause abort — not a drop to log as reconnect.
        return;
      }
      scheduleReconnect(err);
      return;
    } finally {
      inflight = null;
    }
  };

  const pollLoop = async () => {
    if (loopRunning) return;
    loopRunning = true;
    try {
      while (!stopped && config && !backgroundPaused) {
        await pollOnce();
        if (stopped || reconnectTimer || backgroundPaused) break;
      }
    } finally {
      loopRunning = false;
    }
  };

  return {
    start(nextConfig, nextSubscribeKey) {
      this.stop();
      stopped = false;
      authEmitted = false;
      backgroundPaused = false;
      config = { ...nextConfig };
      if (Array.isArray(nextConfig.channels)) {
        config.channels = [...nextConfig.channels];
      }
      subscribeKey = nextSubscribeKey;
      timeToken = nextConfig.timeToken ? String(nextConfig.timeToken) : '0';
      region = null;
      backoffIndex = 0;
      emitStatus({ connected: true, reconnecting: false });
      void pollLoop();
    },
    resubscribe() {
      if (!config || stopped || backgroundPaused) return;
      backoffIndex = 0;
      clearReconnect();
      // Abort the in-flight long-poll so the existing loop (or a new one) continues once —
      // never start a second pollLoop while the first is still awaiting.
      if (inflight) inflight.abort();
      emitStatus({ connected: true, reconnecting: false });
      void pollLoop();
    },
    stop() {
      stopped = true;
      clearReconnect();
      if (inflight) inflight.abort();
      config = null;
      subscribeKey = null;
      emitStatus({ connected: false, reconnecting: false });
    },
    /** Pause long-poll when the window is hidden > 2 min and the user is not in a room (26.2). */
    setBackgroundPaused(paused) {
      const next = !!paused;
      if (backgroundPaused === next) return;
      backgroundPaused = next;
      if (next) {
        clearReconnect();
        if (inflight) {
          try { inflight.abort(); } catch { /* ignore */ }
        }
        emitStatus({ connected: false, reconnecting: false, reason: 'paused' });
        return;
      }
      if (!stopped && config) {
        void pollLoop();
      }
    },
    isConnected() {
      return !stopped && !!config && !!subscribeKey && !reconnectTimer && !backgroundPaused;
    },
  };
}

module.exports = { createPubNubClient, BACKOFF_MS, classifyPubNubDrop, dropSpeakersChannels };
