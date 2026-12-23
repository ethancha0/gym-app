import { CSV_COLUMNS, type ExportWorkout } from './csv';
import {
  buildSheetsPayload,
  isSheetsWebAppUrl,
  parseSheetsReply,
  sheetsScript,
  SheetsSyncError,
} from './sheets';

const workout = (day: number, sets: [string, number | null, number | null][]): ExportWorkout => ({
  startedAt: new Date(2026, 11, day, 18, 0),
  finishedAt: new Date(2026, 11, day, 19, 5),
  name: null,
  sets: sets.map(([exerciseName, weight, reps]) => ({
    exerciseName,
    category: 'Chest',
    weight,
    weightUnit: 'lb' as const,
    reps,
    isWarmup: false,
    notes: null,
    durationSeconds: null,
  })),
});

describe('buildSheetsPayload', () => {
  it('keys each workout by start minute and sends numbers as numbers', () => {
    const payload = buildSheetsPayload('s3cret', [workout(22, [['Bench Press', 185, 5]])]);
    expect(payload.secret).toBe('s3cret');
    expect(payload.workouts[0].start).toBe('2026-12-22 18:00');
    const row = payload.workouts[0].rows[0];
    expect(row).toHaveLength(CSV_COLUMNS.length);
    expect(row.slice(0, 5)).toEqual([
      '2026-12-22 18:00',
      '2026-12-22 19:05',
      'Bench Press',
      185,
      5,
    ]);
  });
  it('leaves empty numbers empty (bodyweight sets)', () => {
    const row = buildSheetsPayload('s', [workout(22, [['Dips', null, 10]])]).workouts[0].rows[0];
    expect(row[3]).toBe('');
    expect(row[4]).toBe(10);
  });
});

describe('parseSheetsReply', () => {
  it('accepts ok', () => {
    expect(() => parseSheetsReply(200, '{"ok":true}')).not.toThrow();
  });
  it('explains a wrong secret', () => {
    expect(() => parseSheetsReply(200, '{"ok":false,"error":"wrong-secret"}')).toThrow(
      /different secret/,
    );
  });
  it('explains an HTML page (deployment not public)', () => {
    expect(() => parseSheetsReply(200, '<!DOCTYPE html><html>Sign in</html>')).toThrow(/Anyone/);
  });
  it('rejects garbage', () => {
    expect(() => parseSheetsReply(500, 'oops')).toThrow(SheetsSyncError);
  });
});

describe('isSheetsWebAppUrl', () => {
  it.each([
    ['https://script.google.com/macros/s/AKfycbx-abc_123/exec', true],
    ['https://script.google.com/a/example.com/macros/s/AKfy/exec', true],
    ['https://script.google.com/macros/s/AKfycbx/dev', false],
    ['https://docs.google.com/spreadsheets/d/abc/edit', false],
    ['http://script.google.com/macros/s/abc/exec', false],
  ])('%s → %s', (url, ok) => {
    expect(isSheetsWebAppUrl(url)).toBe(ok);
  });
});

// ─── The Apps Script, run against a fake spreadsheet ────────────────────────

type Cell = string | number;

function fakeSheet() {
  const cells: Cell[][] = [];
  let maxRows = 2; // Small, so writes must add rows first.
  const lastRow = () => {
    for (let r = cells.length - 1; r >= 0; r--) if (cells[r]?.some((v) => v !== '')) return r + 1;
    return 0;
  };
  const sheet = {
    cells,
    textRanges: [] as string[],
    getLastRow: lastRow,
    getMaxRows: () => maxRows,
    insertRowsAfter: (_after: number, n: number) => {
      maxRows += n;
    },
    appendRow: (row: Cell[]) => {
      cells[lastRow()] = [...row];
    },
    setFrozenRows: () => {},
    getRange: (row: number, col: number, numRows: number, numCols: number) => {
      if (row + numRows - 1 > maxRows) throw new Error('Range outside the sheet');
      const each = (fn: (r: number, c: number) => void) => {
        for (let r = row - 1; r < row - 1 + numRows; r++) {
          cells[r] ??= [];
          for (let c = col - 1; c < col - 1 + numCols; c++) fn(r, c);
        }
      };
      return {
        getValues: () => {
          const out: Cell[][] = [];
          each((r, c) => {
            (out[r - row + 1] ??= [])[c - col + 1] = cells[r][c] ?? '';
          });
          return out;
        },
        setValues: (values: Cell[][]) =>
          each((r, c) => (cells[r][c] = values[r - row + 1][c - col + 1])),
        clearContent: () => each((r, c) => (cells[r][c] = '')),
        setNumberFormat: (format: string) => sheet.textRanges.push(`${format}:${col}`),
      };
    },
  };
  return sheet;
}

function loadScript(secret: string) {
  const sheets: Record<string, ReturnType<typeof fakeSheet>> = {};
  const SpreadsheetApp = {
    getActiveSpreadsheet: () => ({
      getSheetByName: (name: string) => sheets[name] ?? null,
      insertSheet: (name: string) => (sheets[name] = fakeSheet()),
    }),
  };
  const LockService = { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) };
  const ContentService = {
    MimeType: { JSON: 'json' },
    createTextOutput(text: string) {
      return { text, setMimeType: () => ({ text }) };
    },
  };

  const { doPost } = new Function(
    'SpreadsheetApp',
    'LockService',
    'ContentService',
    `${sheetsScript(secret)}\nreturn { doPost };`,
  )(SpreadsheetApp, LockService, ContentService);

  const post = (body: unknown) =>
    JSON.parse(doPost({ postData: { contents: JSON.stringify(body) } }).text);
  const rows = () =>
    sheets.Workouts.cells
      .slice(1)
      .filter((r) => r.some((v) => v !== ''))
      .map((r) => `${r[0]} ${r[2]} ${r[3]}x${r[4]}`);
  return { post, rows, sheets };
}

describe('Apps Script', () => {
  const secret = 'abc-123';

  it('rejects the wrong secret without touching the sheet', () => {
    const { post, sheets } = loadScript(secret);
    expect(post({ secret: 'nope', workouts: [] })).toEqual({ ok: false, error: 'wrong-secret' });
    expect(sheets.Workouts).toBeUndefined();
  });

  it('creates the tab with the CSV header and writes newest first', () => {
    const { post, rows, sheets } = loadScript(secret);
    const reply = post(
      buildSheetsPayload(secret, [
        workout(20, [['Squat', 225, 5]]),
        workout(22, [
          ['Bench Press', 185, 5],
          ['Bench Press', 185, 4],
        ]),
      ]),
    );
    expect(reply).toMatchObject({ ok: true, workouts: 2, rows: 3 });
    expect(sheets.Workouts.cells[0]).toEqual([...CSV_COLUMNS]);
    expect(rows()).toEqual([
      '2026-12-22 18:00 Bench Press 185x5',
      '2026-12-22 18:00 Bench Press 185x4',
      '2026-12-20 18:00 Squat 225x5',
    ]);
    // Text columns are formatted as plain text before writing.
    expect(sheets.Workouts.textRanges).toContain('@:1');
  });

  it('replaces a workout sent again instead of duplicating it', () => {
    const { post, rows } = loadScript(secret);
    post(buildSheetsPayload(secret, [workout(20, [['Squat', 225, 5]])]));
    post(
      buildSheetsPayload(secret, [
        workout(22, [
          ['Bench Press', 185, 5],
          ['Bench Press', 185, 4],
          ['Bench Press', 185, 3],
        ]),
      ]),
    );
    // Same workout again, now with one set fewer: the leftover row must go.
    post(
      buildSheetsPayload(secret, [
        workout(22, [
          ['Bench Press', 190, 5],
          ['Bench Press', 190, 4],
        ]),
      ]),
    );
    expect(rows()).toEqual([
      '2026-12-22 18:00 Bench Press 190x5',
      '2026-12-22 18:00 Bench Press 190x4',
      '2026-12-20 18:00 Squat 225x5',
    ]);
  });

  it('removes a deleted workout and leaves the others', () => {
    const { post, rows } = loadScript(secret);
    post(
      buildSheetsPayload(secret, [
        workout(20, [['Squat', 225, 5]]),
        workout(22, [['Bench Press', 185, 5]]),
      ]),
    );
    post(buildSheetsPayload(secret, [], ['2026-12-22 18:00']));
    expect(rows()).toEqual(['2026-12-20 18:00 Squat 225x5']);
  });

  it('accepts an empty test request', () => {
    const { post } = loadScript(secret);
    expect(post({ secret, workouts: [] })).toMatchObject({ ok: true, rows: 0 });
  });
});
