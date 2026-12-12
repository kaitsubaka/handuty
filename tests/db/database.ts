import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';

const ROOT = join(import.meta.dirname, '..', '..');

/** A fresh in-process Postgres with the platform stand-in and every migration applied. */
export async function createDatabase() {
  const db = await PGlite.create({ extensions: { btree_gist } });
  await db.exec(readFileSync(join(import.meta.dirname, 'platform.sql'), 'utf8'));
  const dir = join(ROOT, 'migrations');
  for (const file of readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    await db.exec(readFileSync(join(dir, file), 'utf8'));
  }
  return db;
}

export type Database = Awaited<ReturnType<typeof createDatabase>>;

/**
 * Runs `sql` as the data API would for `userId` (`null` for a signed-out visitor): in its own
 * transaction, with the `authenticated` or `anon` role and the caller's id.
 */
export async function asUser<T = Record<string, unknown>>(
  db: Database,
  userId: string | null,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId ?? '']);
    await tx.exec(`set local role ${userId ? 'authenticated' : 'anon'}`);
    const result = await tx.query<T>(sql, params);
    return result.rows;
  });
}

/** The `HANDUTY:<CODE>` code a call fails with, or `undefined` when it succeeds. */
export async function codeOf(call: Promise<unknown>): Promise<string | undefined> {
  try {
    await call;
    return undefined;
  } catch (error) {
    const message = (error as Error).message;
    const match = /HANDUTY:([A-Z_]+)/.exec(message);
    return match ? match[1] : message;
  }
}

export async function createUser(db: Database, id: string) {
  await db.query(`insert into auth."user" (id, name, email) values ($1, $1, $1 || '@test')`, [id]);
}
