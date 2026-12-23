import { and, asc, count, eq, gte, inArray, isNotNull, like, lt } from 'drizzle-orm';

import { db } from '@/db/client';
import { settings, sheetOutbox, workouts } from '@/db/schema';

// Storage for the Google Sheets sync: its settings, and the outbox of
// finished workouts the sheet doesn't have yet. The sending itself is in
// src/lib/sheets-sync.ts.

const KEY = {
  url: 'sheets.url',
  secret: 'sheets.secret',
  lastSyncedAt: 'sheets.lastSyncedAt',
  lastError: 'sheets.lastError',
  deleted: 'sheets.deleted',
} as const;

async function setSetting(key: string, value: string) {
  await db
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}

async function getSetting(key: string) {
  const [row] = await db.select().from(settings).where(eq(settings.key, key));
  return row?.value ?? null;
}

/** All sheets settings, live (for the status screen). Read with readSheetsStatus. */
export function sheetsSettingsQuery() {
  return db.select().from(settings).where(like(settings.key, 'sheets.%'));
}

export function readSheetsStatus(rows: { key: string; value: string }[]) {
  const get = (key: string) => rows.find((r) => r.key === key)?.value ?? null;
  const lastSyncedAt = get(KEY.lastSyncedAt);
  return {
    url: get(KEY.url),
    lastSyncedAt: lastSyncedAt ? new Date(Number(lastSyncedAt)) : null,
    lastError: get(KEY.lastError),
  };
}

/** The web app URL and secret, or null when sync isn't set up. */
export async function getSheetsConfig() {
  const [url, secret] = await Promise.all([getSetting(KEY.url), getSetting(KEY.secret)]);
  return url && secret ? { url, secret } : null;
}

/** This phone's secret, created on first use. It's pasted into the sheet's script. */
export async function getOrCreateSheetsSecret(create: () => string) {
  const existing = await getSetting(KEY.secret);
  if (existing) return existing;
  const secret = create();
  await setSetting(KEY.secret, secret);
  return secret;
}

export async function saveSheetsUrl(url: string) {
  await setSetting(KEY.url, url);
  await db.delete(settings).where(eq(settings.key, KEY.lastError));
}

/** Stops syncing. The secret is kept, so reconnecting works with the same script. */
export async function disconnectSheets() {
  await db
    .delete(settings)
    .where(inArray(settings.key, [KEY.url, KEY.lastError, KEY.lastSyncedAt, KEY.deleted]));
  await db.delete(sheetOutbox);
}

export async function recordSheetsSuccess(at: Date) {
  await setSetting(KEY.lastSyncedAt, String(at.getTime()));
  await db.delete(settings).where(eq(settings.key, KEY.lastError));
}

export async function recordSheetsError(message: string) {
  await setSetting(KEY.lastError, message);
}

// ─── Outbox ─────────────────────────────────────────────────────────────────

/** How many workouts are waiting to be sent, live. */
export function outboxCountQuery() {
  return db.select({ n: count() }).from(sheetOutbox);
}

/** Queues one finished workout, new or edited. Queuing it again refreshes its time. */
export async function queueWorkout(workoutId: number) {
  const queuedAt = new Date();
  await db
    .insert(sheetOutbox)
    .values({ workoutId, queuedAt })
    .onConflictDoUpdate({ target: sheetOutbox.workoutId, set: { queuedAt } });
}

/** Queues every finished workout (to fill a new sheet, or resend everything). */
export async function queueAllFinishedWorkouts() {
  const rows = await db
    .select({ workoutId: workouts.id })
    .from(workouts)
    .where(isNotNull(workouts.finishedAt));
  for (let i = 0; i < rows.length; i += 200) {
    await db
      .insert(sheetOutbox)
      .values(rows.slice(i, i + 200))
      .onConflictDoNothing();
  }
  return rows.length;
}

export type QueuedWorkout = { workoutId: number; queuedAt: Date };

/** The oldest queued workouts. */
export async function nextQueuedWorkouts(limit: number): Promise<QueuedWorkout[]> {
  return db
    .select({ workoutId: sheetOutbox.workoutId, queuedAt: sheetOutbox.queuedAt })
    .from(sheetOutbox)
    .orderBy(asc(sheetOutbox.queuedAt), asc(sheetOutbox.workoutId))
    .limit(limit);
}

/** Removes sent workouts, except any queued again (edited) while they were being sent. */
export async function removeFromOutbox(sent: QueuedWorkout[]) {
  for (const q of sent) {
    await db
      .delete(sheetOutbox)
      .where(and(eq(sheetOutbox.workoutId, q.workoutId), eq(sheetOutbox.queuedAt, q.queuedAt)));
  }
}

// ─── Deleted workouts ───────────────────────────────────────────────────────
// Deleting a workout also deletes its outbox row, so what the sheet still has
// to remove is remembered here, by the start time that identifies its rows.

export async function getDeletedStarts(): Promise<Date[]> {
  const value = await getSetting(KEY.deleted);
  return value ? (JSON.parse(value) as number[]).map((ms) => new Date(ms)) : [];
}

export async function addDeletedStart(startedAt: Date) {
  const starts = (await getDeletedStarts()).map(Number);
  await setSetting(KEY.deleted, JSON.stringify([...new Set([...starts, Number(startedAt)])]));
}

export async function removeDeletedStarts(sent: Date[]) {
  const done = new Set(sent.map(Number));
  const left = (await getDeletedStarts()).map(Number).filter((ms) => !done.has(ms));
  await setSetting(KEY.deleted, JSON.stringify(left));
}

/** Finished workouts that share a start minute, which is how the sheet tells them apart. */
export async function finishedInSameMinute(startedAt: Date): Promise<number[]> {
  const from = new Date(Math.floor(Number(startedAt) / 60_000) * 60_000);
  const rows = await db
    .select({ id: workouts.id })
    .from(workouts)
    .where(
      and(
        isNotNull(workouts.finishedAt),
        gte(workouts.startedAt, from),
        lt(workouts.startedAt, new Date(Number(from) + 60_000)),
      ),
    );
  return rows.map((r) => r.id);
}

export async function finishedWorkoutCount() {
  const [row] = await db
    .select({ n: count() })
    .from(workouts)
    .where(isNotNull(workouts.finishedAt));
  return row.n;
}
