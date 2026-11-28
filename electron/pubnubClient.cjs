const BACKOFF_MS = [1000, 2000, 4000, 8000, 16000, 32000, 60000];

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

  const emitStatus = (partial) => {
    onStatus?.({
      connected: !stopped && !reconnectTimer,
      reconnecting: !!reconnectTimer,
      reconnectDelayMs: partial?.reconnectDelayMs,
      ...partial,
    });
  };

  const scheduleReconnect = (err) => {
    if (stopped || !config) return;
    const delay = BACKOFF_MS[Math.min(backoffIndex, BACKOFF_MS.length - 1)];
    backoffIndex = Math.min(backoffIndex + 1, BACKOFF_MS.length - 1);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    const drop = classifyPubNubDrop(err);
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
    if (stopped || !config || !subscribeKey) return;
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
      emitStatus({ connected: true, reconnecting: false });
    } catch (err) {
      if (stopped) return;
      if (controller.signal.aborted) {
        // Explicit stop/resubscribe abort — not a drop to log as reconnect.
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
      while (!stopped && config) {
        await pollOnce();
        if (stopped || reconnectTimer) break;
      }
    } finally {
      loopRunning = false;
    }
  };

  return {
    start(nextConfig, nextSubscribeKey) {
      this.stop();
      stopped = false;
      config = { ...nextConfig };
      subscribeKey = nextSubscribeKey;
      timeToken = nextConfig.timeToken ? String(nextConfig.timeToken) : '0';
      region = null;
      backoffIndex = 0;
      emitStatus({ connected: true, reconnecting: false });
      void pollLoop();
    },
    resubscribe() {
      if (!config || stopped) return;
      backoffIndex = 0;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      // Abort the in-flight long-poll so the existing loop (or a new one) continues once —
      // never start a second pollLoop while the first is still awaiting.
      if (inflight) inflight.abort();
      emitStatus({ connected: true, reconnecting: false });
      void pollLoop();
    },
    stop() {
      stopped = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (inflight) inflight.abort();
      config = null;
      subscribeKey = null;
      emitStatus({ connected: false, reconnecting: false });
    },
    isConnected() {
      return !stopped && !!config && !!subscribeKey && !reconnectTimer;
    },
  };
}

module.exports = { createPubNubClient, BACKOFF_MS, classifyPubNubDrop };
