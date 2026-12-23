import { asc, count, eq, inArray, isNotNull, like } from 'drizzle-orm';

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
    .where(inArray(settings.key, [KEY.url, KEY.lastError, KEY.lastSyncedAt]));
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

/** Queues one finished workout. Queuing it again before it's sent does nothing. */
export async function queueWorkout(workoutId: number) {
  await db.insert(sheetOutbox).values({ workoutId }).onConflictDoNothing();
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

/** The oldest queued workout ids. */
export async function nextQueuedWorkoutIds(limit: number) {
  const rows = await db
    .select({ workoutId: sheetOutbox.workoutId })
    .from(sheetOutbox)
    .orderBy(asc(sheetOutbox.queuedAt), asc(sheetOutbox.workoutId))
    .limit(limit);
  return rows.map((r) => r.workoutId);
}

export async function removeFromOutbox(workoutIds: number[]) {
  if (workoutIds.length === 0) return;
  await db.delete(sheetOutbox).where(inArray(sheetOutbox.workoutId, workoutIds));
}

export async function finishedWorkoutCount() {
  const [row] = await db
    .select({ n: count() })
    .from(workouts)
    .where(isNotNull(workouts.finishedAt));
  return row.n;
}
