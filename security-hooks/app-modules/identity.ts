// Hook 7. No data loads until the app knows who is asking.
// Every signed-in request goes through withPerson(). It opens one transaction, sets the person inside it, and closes it.

export interface Connection { query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>; release(destroy?: boolean): void }
export interface Pool { connect(): Promise<Connection> }
export interface Query { (text: string, values?: unknown[]): Promise<Record<string, unknown>[]> }
export interface IdentitySettings { max_seconds: number }

export class NotSignedIn extends Error { override name = 'NotSignedIn'; readonly status = 401; }
export class UnsafeSetup extends Error { override name = 'UnsafeSetup'; readonly status = 500; }

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// The app's own queries may never change who is asking or end the transaction early.
const TAMPER = /app\.person_id|\bset_config\b|\bset\s+(local\s+|session\s+)?(role|session)|\breset\b|^\s*(begin|start|commit|end|rollback|abort|savepoint|release)\b|;\s*\S/i;

// Call once when the server starts. An administrator or table owner skips every database rule, so refuse to run as one.
export async function assertSafeLogin(pool: Pool): Promise<void> {
  const c = await pool.connect();
  try {
    const { rows } = await c.query(`select
      (select bool_or(rolsuper or rolbypassrls) from pg_roles r where pg_has_role(current_user, r.oid, 'member')) as skips_rules,
      exists (select from pg_tables where schemaname = 'app' and pg_has_role(current_user, tableowner, 'member')) as owns_tables,
      (select count(*) from pg_class where relnamespace = 'app'::regnamespace and relkind = 'r' and not relrowsecurity) as unprotected`);
    const r = rows[0];
    if (!r || r.skips_rules !== false || r.owns_tables !== false || Number(r.unprotected) !== 0) throw new UnsafeSetup('This database login can skip the row rules. Connect as portal_api.');
  } finally { c.release(); }
}

export function createIdentityGate(pool: Pool, settings: IdentitySettings) {
  // personId must come from the verified session on the server, never from the address, form or a header.
  return async function withPerson<T>(personId: string | null | undefined, work: (query: Query) => Promise<T>): Promise<T> {
    if (typeof personId !== 'string' || !UUID.test(personId)) throw new NotSignedIn('Not signed in');
    const c = await pool.connect();
    let open = true;
    let clean = false;
    try {
      await c.query('begin');
      await c.query("select set_config('app.person_id', $1, true), set_config('statement_timeout', $2, true)", [personId, String(settings.max_seconds * 1000)]);
      const result = await work(async (text, values) => {
        if (!open) throw new UnsafeSetup('This request has already ended.');
        if (TAMPER.test(text)) throw new UnsafeSetup('A query tried to change who is asking.');
        return (await c.query(text, values)).rows;
      });
      open = false;
      await c.query('commit');
      const { rows } = await c.query("select coalesce(current_setting('app.person_id', true), '') as left_over");
      clean = rows[0]?.left_over === '';
      if (!clean) throw new UnsafeSetup('The last person was still set on this connection.');
      return result;
    } catch (e) {
      open = false;
      await c.query('rollback').then(() => { clean = true; }, () => { clean = false; });
      throw e;
    } finally { c.release(!clean); } // an uncertain connection is thrown away, never reused
  };
}
