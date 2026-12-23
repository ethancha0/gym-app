import * as Crypto from 'expo-crypto';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { loadExportWorkouts } from '@/db/repositories/data-transfer';
import {
  addDeletedStart,
  finishedInSameMinute,
  getDeletedStarts,
  getOrCreateSheetsSecret,
  getSheetsConfig,
  nextQueuedWorkouts,
  queueWorkout,
  recordSheetsError,
  recordSheetsSuccess,
  removeDeletedStarts,
  removeFromOutbox,
  saveSheetsUrl,
} from '@/db/repositories/sheets-sync';
import { formatCsvDate } from '@/domain/csv';
import {
  buildSheetsPayload,
  parseSheetsReply,
  SheetsSyncError,
  type SheetsPayload,
} from '@/domain/sheets';

// Sends queued workouts to the Google Sheet. Runs when a workout finishes,
// when the app opens, and when it comes back to the foreground, so anything
// finished without signal goes out later. Failures leave the outbox as is.

/** Workouts per request. Each request rewrites the sheet's tab once. */
const BATCH = 25;
const TIMEOUT_MS = 60_000;

export const createSheetsSecret = () => getOrCreateSheetsSecret(() => Crypto.randomUUID());

async function post(url: string, payload: SheetsPayload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    // Google answers a web app POST with a redirect to the result, which
    // fetch follows. text/plain keeps the request simple for Apps Script.
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    parseSheetsReply(response.status, await response.text());
  } catch (e) {
    if (e instanceof SheetsSyncError) throw e;
    if ((e as Error).name === 'AbortError') {
      throw new SheetsSyncError('The sheet took too long to answer. Will try again later.');
    }
    throw new SheetsSyncError('No connection to Google. Will try again later.');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Checks a web app URL by sending an empty update. Throws SheetsSyncError with
 * a message to show if it doesn't work; saves the URL if it does.
 */
export async function connectSheets(url: string) {
  const secret = await createSheetsSecret();
  await post(url.trim(), { secret, workouts: [] });
  await saveSheetsUrl(url.trim());
}

export type SyncResult = { sent: number } | { error: string } | { notSetUp: true };

let running: Promise<SyncResult> | null = null;

/** Sends everything in the outbox. Safe to call any time: only one sync runs at once. */
export function syncToSheets(): Promise<SyncResult> {
  running ??= runSync().finally(() => {
    running = null;
  });
  return running;
}

async function runSync(): Promise<SyncResult> {
  const config = await getSheetsConfig();
  if (!config) return { notSetUp: true };

  let sent = 0;
  for (;;) {
    const queued = await nextQueuedWorkouts(BATCH);
    const deleted = await getDeletedStarts();
    if (queued.length === 0 && deleted.length === 0) break;
    // Only finished workouts load; any id that doesn't is dropped below.
    const loaded = await loadExportWorkouts(queued.map((q) => q.workoutId));
    try {
      await post(config.url, buildSheetsPayload(config.secret, loaded, deleted.map(formatCsvDate)));
    } catch (e) {
      const message = (e as Error).message;
      await recordSheetsError(message);
      return { error: message };
    }
    await removeFromOutbox(queued);
    if (deleted.length > 0) await removeDeletedStarts(deleted);
    sent += loaded.length;
  }
  await recordSheetsSuccess(new Date());
  return { sent };
}

/** Called when a workout is saved or edited: queue it (if sync is set up) and try to send it. */
export async function onWorkoutFinished(workoutId: number) {
  if (!(await getSheetsConfig())) return;
  await queueWorkout(workoutId);
  await syncToSheets();
}

/** Called after a workout is deleted: remove its rows from the sheet too. */
export async function onWorkoutDeleted(startedAt: Date) {
  if (!(await getSheetsConfig())) return;
  const others = await finishedInSameMinute(startedAt);
  // The sheet can't tell workouts from the same minute apart, so sending the
  // one that's left is what replaces the deleted one's rows.
  if (others.length > 0) for (const id of others) await queueWorkout(id);
  else await addDeletedStart(startedAt);
  await syncToSheets();
}

/** Mount once (root layout): syncs on launch and whenever the app returns to the foreground. */
export function useSheetsAutoSync(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const sync = () => {
      syncToSheets().catch(() => {});
    };
    sync();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    return () => subscription.remove();
  }, [enabled]);
}
