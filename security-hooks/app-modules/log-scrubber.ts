// Hook 8. Keeps a short list of safe fields and drops everything else.
// It does not hunt for private data, because names cannot be recognized reliably. It only lets known-safe things through.

export interface ScrubberSettings { fields_to_keep: string[] }
export type Sink = (line: string) => void;

const CODE = /^[A-Za-z][A-Za-z0-9_.]{0,59}$/;
const ID = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi;
const SHAPES: Record<string, (v: unknown) => unknown> = {
  event: (v) => (typeof v === 'string' && CODE.test(v) ? v : undefined),
  error_code: (v) => (typeof v === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(v) ? v : undefined),
  request_id: (v) => (typeof v === 'string' && new RegExp(`^${ID.source}$`, 'i').test(v) ? v : undefined),
  method: (v) => (typeof v === 'string' && /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(v) ? v : undefined),
  status: (v) => (Number.isInteger(v) && (v as number) >= 100 && (v as number) <= 599 ? v : undefined),
  duration_ms: (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined),
  // Address templates only, such as /clients/{clientId}. Real ids and anything after "?" are removed.
  route: (v) => (typeof v === 'string' ? v.split(/[?#]/)[0]!.replace(ID, '{id}').split('/').map((p) => (p === '' || /^\{\w+\}$/.test(p) || /^[a-z][a-z-]{0,29}$/.test(p) || p === 'v1' ? p : '{removed}')).join('/') : undefined),
};

export function scrub(record: Record<string, unknown>, settings: ScrubberSettings): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  let dropped = 0;
  for (const [k, v] of Object.entries(record)) {
    const safe = settings.fields_to_keep.includes(k) && Object.hasOwn(SHAPES, k) ? SHAPES[k]!(v) : undefined;
    if (safe === undefined) dropped++; else out[k] = safe;
  }
  if (dropped) out.fields_removed = dropped;
  return out;
}

export function createLogger(settings: ScrubberSettings, sink: Sink) {
  return (record: Record<string, unknown>) => sink(JSON.stringify({ at: new Date().toISOString(), ...scrub(record, settings) }));
}

// An error's message can quote a client's data, so keep only its type, its database code and where in the code it happened.
export function describeError(e: unknown): Record<string, unknown> {
  if (!(e instanceof Error)) return { event: 'error', error_code: 'unknown' };
  const code = (e as { code?: unknown }).code;
  return { event: 'error', error_code: typeof code === 'string' ? code : e.constructor.name };
}

// Call once when the server starts. Stray console lines and crash reports lose their contents too.
export function guardConsole(settings: ScrubberSettings, sink: Sink, target: Console = console): void {
  const log = createLogger(settings, sink);
  for (const level of ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table'] as const) {
    target[level] = (...args: unknown[]) => {
      const err = args.find((a) => a instanceof Error);
      log(err ? describeError(err) : { event: 'console_text_removed' });
    };
  }
}
export function guardCrashes(settings: ScrubberSettings, sink: Sink): void {
  const log = createLogger(settings, sink);
  const stop = (e: unknown) => { log(describeError(e)); process.exit(1); };
  process.on('uncaughtException', stop);
  process.on('unhandledRejection', stop);
}
