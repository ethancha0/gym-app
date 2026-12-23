// Google Sheets sync, the pure part: the Apps Script that runs in your sheet,
// what the app sends it, and how its replies are read. No network or database
// here (those are in src/lib/sheets-sync.ts and src/db/repositories/sheets-sync.ts).
//
// Why Apps Script instead of the Sheets API: the API needs Google sign-in,
// which doesn't work in Expo Go, and a personal (unverified) Google app's
// sign-in expires every 7 days. A script deployed from the sheet as a web app
// is just a URL the app can POST to, guarded by a secret only it and the
// script know.
import { CSV_COLUMNS, formatCsvDate, workoutCells, type ExportWorkout } from './csv';

/** Columns sent as numbers so the sheet can sum and chart them. */
const NUMERIC_COLUMNS = new Set<string>(['Weight', 'Reps', 'Duration']);

/** The tab the script writes to. */
const SHEET_NAME = 'Workouts';

/** Bump when the script changes in a way the app depends on. */
export const SHEETS_SCRIPT_VERSION = 1;

export type SheetsWorkout = { start: string; rows: (string | number)[][] };
export type SheetsPayload = { secret: string; workouts: SheetsWorkout[] };

/**
 * The request body for a batch of workouts. Each workout is keyed by its start
 * minute; the script replaces any rows it already has for that key, so
 * sending the same workout twice never duplicates it. A deleted workout is sent
 * with no rows, which removes the ones the sheet has.
 */
export function buildSheetsPayload(
  secret: string,
  workouts: ExportWorkout[],
  deletedStarts: string[] = [],
): SheetsPayload {
  const sent = workouts.map((w) => ({
    start: formatCsvDate(w.startedAt),
    rows: workoutCells(w).map((cells) =>
      cells.map((v, i) => (NUMERIC_COLUMNS.has(CSV_COLUMNS[i]) && v !== '' ? Number(v) : v)),
    ),
  }));
  return { secret, workouts: [...sent, ...deletedStarts.map((start) => ({ start, rows: [] }))] };
}

export class SheetsSyncError extends Error {}

/** Turns the web app's reply into success or a SheetsSyncError worth showing. */
export function parseSheetsReply(status: number, body: string): void {
  const text = body.trim();
  if (text.startsWith('<')) {
    // Google answers with an HTML page (sign-in or "file not found") when the
    // deployment isn't public or the URL is wrong.
    throw new SheetsSyncError(
      'Google sent back a web page instead of a reply. Check the URL ends in /exec and that the deployment’s “Who has access” is “Anyone”.',
    );
  }
  let reply: { ok?: boolean; error?: string };
  try {
    reply = JSON.parse(text);
  } catch {
    throw new SheetsSyncError(`Unexpected reply from the sheet (HTTP ${status}).`);
  }
  if (reply.ok) return;
  if (reply.error === 'wrong-secret') {
    throw new SheetsSyncError(
      'The sheet’s script has a different secret. Share the setup script again, replace the code in Apps Script, then deploy a new version.',
    );
  }
  throw new SheetsSyncError(reply.error ?? `The sheet refused the update (HTTP ${status}).`);
}

/** Apps Script web app URLs look like https://script.google.com/macros/s/<id>/exec. */
export function isSheetsWebAppUrl(url: string): boolean {
  return /^https:\/\/script\.google\.com\/(a\/[^/]+\/)?macros\/s\/[\w-]+\/exec\/?$/.test(
    url.trim(),
  );
}

/** The Apps Script to paste into the sheet (Extensions → Apps Script), with this phone's secret. */
export function sheetsScript(secret: string): string {
  return `// Gym app → Google Sheets sync (script version ${SHEETS_SCRIPT_VERSION}).
//
// Setup: paste this whole file over the code in Extensions → Apps Script and
// save. Then Deploy → New deployment → type "Web app", Execute as "Me",
// Who has access "Anyone" → Deploy. Copy the Web app URL into the gym app.
// After changing this code, deploy again: Deploy → Manage deployments →
// edit (pencil) → Version "New version". The URL stays the same.
//
// The app owns the "${SHEET_NAME}" tab and rewrites it on every sync. Put
// your own charts and formulas on other tabs.

const SECRET = '${secret}';
const SHEET_NAME = '${SHEET_NAME}';
const COLUMNS = ${JSON.stringify(CSV_COLUMNS)};
// Stored as plain text so Sheets doesn't turn dates and names into other types.
const TEXT_COLUMNS = ['Workout Start', 'Workout End', 'Exercise', 'Notes', 'Category', 'Name', 'Set type'];

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply_({ ok: false, error: 'The request wasn’t valid JSON.' });
  }
  if (body.secret !== SECRET) return reply_({ ok: false, error: 'wrong-secret' });

  // One sync at a time, so two phones (or retries) can't interleave writes.
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheet = getSheet_();
    const width = COLUMNS.length;
    const incoming = body.workouts || [];
    const starts = new Set(incoming.map(function (w) { return w.start; }));

    // Keep every row except those of workouts being sent, then add theirs.
    const last = sheet.getLastRow();
    const existing = last > 1 ? sheet.getRange(2, 1, last - 1, width).getValues() : [];
    const rows = existing.filter(function (r) { return !starts.has(String(r[0])); });
    incoming.forEach(function (w) {
      w.rows.forEach(function (r) { rows.push(r); });
    });
    // Newest workout first, like the CSV export. The sort is stable, so each
    // workout's sets stay in order.
    rows.sort(function (a, b) {
      const x = String(a[0]);
      const y = String(b[0]);
      return x < y ? 1 : x > y ? -1 : 0;
    });

    if (last > 1) sheet.getRange(2, 1, last - 1, width).clearContent();
    if (rows.length > 0) {
      if (sheet.getMaxRows() < rows.length + 1) {
        sheet.insertRowsAfter(sheet.getMaxRows(), rows.length + 1 - sheet.getMaxRows());
      }
      TEXT_COLUMNS.forEach(function (name) {
        sheet.getRange(2, COLUMNS.indexOf(name) + 1, rows.length, 1).setNumberFormat('@');
      });
      sheet.getRange(2, 1, rows.length, width).setValues(rows);
    }
    return reply_({ ok: true, version: ${SHEETS_SCRIPT_VERSION}, workouts: incoming.length, rows: rows.length });
  } finally {
    lock.releaseLock();
  }
}

// Opening the URL in a browser shows this, which confirms the deployment works.
function doGet() {
  return ContentService.createTextOutput('Gym app sync is running.');
}

function getSheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(SHEET_NAME) || spreadsheet.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(COLUMNS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function reply_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
`;
}
