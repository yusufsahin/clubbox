/** Bitrates are in bps, delays in ms, duration in s and loss in percent. null means unknown. */
export type RtcSnapshot = {
  rtt: number | null;
  sendBitrate: number | null;
  recvBitrate: number | null;
  duration: number | null;
  remotes: Array<{ uid: string; packetLoss: number | null; delay: number | null }>;
};

type RawRtc = { RTT?: number; SendBitrate?: number; RecvBitrate?: number; Duration?: number };
type RawRemote = { receivePackets?: number; receivePacketsLost?: number; end2EndDelay?: number };

function known(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function lossPercent(stats: RawRemote | undefined): number | null {
  const received = known(stats?.receivePackets);
  const lost = known(stats?.receivePacketsLost);
  if (received === null || lost === null || received + lost === 0) return null;
  return (lost / (received + lost)) * 100;
}

export function readRtcSnapshot(
  rtc: RawRtc | null | undefined,
  remotes: Record<string, RawRemote> | null | undefined,
): RtcSnapshot {
  return {
    rtt: known(rtc?.RTT),
    sendBitrate: known(rtc?.SendBitrate),
    recvBitrate: known(rtc?.RecvBitrate),
    duration: known(rtc?.Duration),
    remotes: Object.entries(remotes ?? {}).map(([uid, stats]) => ({
      uid,
      packetLoss: lossPercent(stats),
      delay: known(stats?.end2EndDelay),
    })),
  };
}

export function formatRtc(value: number | null, unit: string): string {
  return value === null ? '—' : `${Math.round(value)} ${unit}`;
}

export function formatKbps(bps: number | null): string {
  return formatRtc(bps === null ? null : bps / 1000, 'kbps');
}

export function formatPercent(value: number | null): string {
  return value === null ? '—' : `${Math.round(value * 10) / 10}%`;
}
