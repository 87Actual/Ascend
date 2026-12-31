// Hook 9. Every download and export is written down before the file leaves. Unusual volume alerts you, and too much is refused.

export type ExitKind = 'download' | 'export' | 'not_found';
export interface Limit { per_minutes: number; alert_at: number; stop_at: number }
export interface ExitWatchSettings { limits: Record<ExitKind, Limit> }
// Ids and counts only. No file names, amounts or client names.
export interface ExitEvent { at: Date; person_id: string; kind: ExitKind; item_id: string | null }
export interface ExitStore { add(e: ExitEvent): Promise<void>; count(person_id: string, kind: ExitKind, since: Date): Promise<number> }
export type Alert = (a: { person_id: string; kind: ExitKind; count: number; per_minutes: number; stopped: boolean }) => Promise<void>;

export class TooMany extends Error { override name = 'TooMany'; readonly status = 429; }

export function createExitWatch(settings: ExitWatchSettings, store: ExitStore, alert: Alert, now: () => Date = () => new Date()) {
  // Call this before sending the file. If it cannot be written down, it throws and the file does not leave.
  return async function beforeExit(person_id: string, kind: ExitKind, item_id: string | null = null): Promise<void> {
    const limit = settings.limits[kind];
    const at = now();
    await store.add({ at, person_id, kind, item_id });
    // Written down first and counted second, so several at once cannot slip under the limit.
    const count = await store.count(person_id, kind, new Date(at.getTime() - limit.per_minutes * 60_000));
    const stopped = limit.stop_at > 0 && count > limit.stop_at;
    // Alert on reaching the limit and on every refusal. "At least" catches several arriving together.
    if (count >= limit.alert_at) await alert({ person_id, kind, count, per_minutes: limit.per_minutes, stopped }).catch(() => { if (stopped) return; throw new Error('The alert could not be sent.'); });
    if (stopped) throw new TooMany('Too many downloads. Try again later.');
  };
}

// For tests and the sample-data version of the app only. It forgets everything on restart.
export class MemoryStore implements ExitStore {
  readonly events: ExitEvent[] = [];
  async add(e: ExitEvent) { this.events.push(e); }
  async count(p: string, k: ExitKind, since: Date) { return this.events.filter((e) => e.person_id === p && e.kind === k && e.at > since).length; }
}
