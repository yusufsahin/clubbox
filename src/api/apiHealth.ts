export type ApiHealthFailure = {
  endpoint: string;
  method: string;
  status: number;
  message: string;
  bodyKeys: string[];
  time: string;
  /** Set when repeated realtime notes share one row. */
  count?: number;
};

export type RedactedRequestLogEntry = {
  endpoint: string;
  method: string;
  path: string;
  status: number;
  bodyKeys: string[];
  evidence: string;
  appVersion: string;
  timestamp: string;
};

/** Redacted clipboard / report text — keys only, never values. */
export function formatHealthReport(failure: ApiHealthFailure): string {
  return [
    `endpoint=${failure.endpoint}`,
    `method=${failure.method}`,
    `status=${failure.status}`,
    `body_keys=${failure.bodyKeys.join(',')}`,
    `error=${failure.message}`,
  ].join('\n');
}

export function reportLooksSafe(report: string): boolean {
  return !/token|cookie|phone|\+1|@|\bname=/i.test(report);
}

const MAX_FAILURES = 200;
const MAX_REQUESTS = 1000;
const MAX_MESSAGE = 200;
const MASK = '<redacted>';
const SECRET_PAIR = /\b([\w-]*(?:token|secret|password|passwd|cookie|session|csrf|signature|api[_-]?key|authorization|auth|phone|email|otp|code)[\w-]*["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|(?:(?:bearer|token|basic)\s+)?[^\s,;&}"']+)/gi;

function redactMessage(raw: string, status: number): string {
  const text = String(raw ?? '').trim();
  if (/^<(!doctype|html|head|body|\?xml)/i.test(text) || /<(html|body)[\s>]/i.test(text)) return `HTTP ${status}`;
  return text
    .slice(0, 4000)
    .replace(/((?:https?|wss?):\/\/[^\s?#"']+|\/[\w\-./]*)[?#][^\s"']+/gi, `$1?${MASK}`)
    .replace(/\b(?:cookie|set-cookie)\s*:\s*[^\r\n]+/gi, MASK)
    .replace(SECRET_PAIR, `$1${MASK}`)
    .replace(/\bbearer\s+\S+/gi, MASK)
    .replace(/eyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, MASK)
    .replace(/[\w.%+-]+@[\w-]+(?:\.[\w-]+)+/g, MASK)
    .replace(/\+?\(?\d[\d\s().-]{7,}\d/g, (run) => (run.replace(/\D/g, '').length >= 10 ? MASK : run))
    .replace(/[A-Za-z0-9+/_=-]{24,}/g, (run) => (/\d/.test(run) && /[A-Za-z]/.test(run) ? MASK : run))
    .replace(/\s+/g, ' ')
    .slice(0, MAX_MESSAGE);
}

function pushBounded<T>(list: T[], entry: T, max: number): void {
  list.push(entry);
  if (list.length > max) list.splice(0, list.length - max);
}

export class ApiHealthStore {
  readonly failures: ApiHealthFailure[] = [];
  readonly requestLog: RedactedRequestLogEntry[] = [];
  /** Survives request log trimming, so an early success can still promote a route. */
  private readonly succeeded = new Set<string>();

  recordFailure(entry: ApiHealthFailure): void {
    const next = { ...entry, message: redactMessage(entry.message, entry.status) };
    if (next.method === 'NOTE' && next.endpoint === 'pubnub') {
      const seen = this.failures.find((row) => row.method === 'NOTE' && row.endpoint === 'pubnub' && row.message === next.message);
      if (seen) {
        seen.count = (seen.count ?? 1) + 1;
        seen.time = next.time;
        return;
      }
    }
    pushBounded(this.failures, next, MAX_FAILURES);
  }

  recordSuccess(entry: RedactedRequestLogEntry): void {
    if (entry.status >= 200 && entry.status < 300) this.succeeded.add(entry.endpoint);
    pushBounded(this.requestLog, entry, MAX_REQUESTS);
  }

  hasSucceeded(endpoint: string): boolean {
    return this.succeeded.has(endpoint);
  }

  copyReport(index = this.failures.length - 1): string {
    const failure = this.failures[index];
    if (!failure) return '';
    return formatHealthReport(failure);
  }

  reset(): void {
    this.failures.length = 0;
  }
}
