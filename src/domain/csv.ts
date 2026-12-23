// CSV import and export in the format of the workout-log CSV Ethan's old app
// exports (one row per set). Pure TypeScript: no React, files, or database,
// so it can be unit tested. The repository in src/db/repositories/data-transfer.ts
// does the reading and writing.
//
// Format, exactly as that app writes it:
//   Workout Start,Workout End,Exercise,Weight,Reps,Notes,Kcal,Distance,Duration,Category,Name,Bodyweight,Set type
//   2026-12-22 21:42,,"cable lat raise (vdc)",20,8,"",,,,"Shoulders","",,"normal"
// - Dates are local time, 'YYYY-MM-DD HH:mm'. Workout End is often empty.
// - Text columns are always double-quoted, numbers and dates never are.
// - Weight has no unit column; it's read and written as lb.
// - Name is a title for the whole workout, repeated on each of its rows.
import { LB_PER_KG } from './format';
import type { Muscle, WeightUnit } from './exercise';

export const CSV_COLUMNS = [
  'Workout Start',
  'Workout End',
  'Exercise',
  'Weight',
  'Reps',
  'Notes',
  'Kcal',
  'Distance',
  'Duration',
  'Category',
  'Name',
  'Bodyweight',
  'Set type',
] as const;
type Column = (typeof CSV_COLUMNS)[number];

/** Columns the old app wraps in quotes even when empty. */
const QUOTED_COLUMNS = new Set<Column>(['Exercise', 'Notes', 'Category', 'Name', 'Set type']);

export class CsvFormatError extends Error {}

// ─── Low-level CSV ──────────────────────────────────────────────────────────

/**
 * Splits CSV text into rows of fields (RFC 4180): quoted fields may hold
 * commas, newlines, and "" for a literal quote. Handles \n and \r\n line
 * endings and a leading byte-order mark. Blank lines are dropped.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;

  const endRow = () => {
    row.push(field);
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
    field = '';
  };

  for (; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      endRow();
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      endRow();
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) endRow();
  return rows;
}

function quote(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

/** 2026-12-22 21:42 (local time), the format the old app uses. */
export function formatCsvDate(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ` +
    `${p(date.getHours())}:${p(date.getMinutes())}`
  );
}

/** Reads 'YYYY-MM-DD HH:mm' (seconds and a 'T' separator also accepted) as local time. */
export function parseCsvDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(
    value.trim(),
  );
  if (!m) return null;
  const [, y, mo, d, h = '0', mi = '0', s = '0'] = m;
  const date = new Date(+y, +mo - 1, +d, +h, +mi, +s);
  // new Date rolls over bad values (month 13 → next year); reject those.
  if (date.getMonth() !== +mo - 1 || date.getDate() !== +d) return null;
  return date;
}

function parseNumber(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/** Lowercase, trimmed, single-spaced: "Tricep  Extension " → "tricep extension". */
export function normalizeExerciseName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Trimmed and single-spaced, case kept: the name a new exercise is saved under. */
export function cleanExerciseName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

const WARMUP_SET_TYPES = new Set(['warmup', 'warm-up', 'warm up', 'warm_up', 'w']);

// ─── Import ─────────────────────────────────────────────────────────────────

export type ImportSet = {
  weight: number | null;
  reps: number | null;
  isWarmup: boolean;
  notes: string | null;
  durationSeconds: number | null;
};

/** One run of consecutive rows for the same exercise. */
export type ImportExerciseBlock = {
  /** Display name, trimmed (case kept). */
  name: string;
  /** Category column as written, e.g. 'Legs' or 'Power'. Empty when missing. */
  category: string;
  sets: ImportSet[];
};

export type ImportWorkout = {
  startedAt: Date;
  /** null when the CSV had no (valid) end time. */
  finishedAt: Date | null;
  name: string | null;
  exercises: ImportExerciseBlock[];
};

export type ParsedImport = {
  /** Oldest first. Only workouts with at least one set. */
  workouts: ImportWorkout[];
  rowCount: number;
  /** Rows with no weight, reps, notes, or duration: sets the old app never filled in. */
  emptyRowsSkipped: number;
  /** Workouts whose rows were all empty. */
  emptyWorkoutsSkipped: number;
  /** Rows whose Workout Start couldn't be read. */
  badDateRows: number;
  /** Non-empty values in columns this app doesn't store (Kcal, Distance, Bodyweight). */
  droppedValues: number;
};

/**
 * Turns the old app's CSV into workouts. Rows are grouped into workouts by
 * Workout Start; consecutive rows for the same exercise form one block
 * (an exercise done twice with something in between becomes two blocks,
 * as it would if you'd logged it here).
 *
 * Throws CsvFormatError if the header is missing a column it needs.
 */
export function parseWorkoutCsv(text: string): ParsedImport {
  const [header, ...rows] = parseCsv(text);
  if (!header) throw new CsvFormatError('The file is empty.');

  const index = new Map(header.map((h, i) => [h.trim(), i]));
  for (const required of ['Workout Start', 'Exercise'] as const) {
    if (!index.has(required)) {
      throw new CsvFormatError(`This file has no "${required}" column.`);
    }
  }
  const get = (row: string[], column: Column) => {
    const i = index.get(column);
    return i === undefined ? '' : (row[i] ?? '');
  };

  const byStart = new Map<string, ImportWorkout & { lastKey: string | null }>();
  let emptyRowsSkipped = 0;
  let badDateRows = 0;
  let droppedValues = 0;

  for (const row of rows) {
    const startRaw = get(row, 'Workout Start').trim();
    const startedAt = parseCsvDate(startRaw);
    if (!startedAt) {
      badDateRows++;
      continue;
    }

    let workout = byStart.get(startRaw);
    if (!workout) {
      const endRaw = get(row, 'Workout End').trim();
      const end = endRaw ? parseCsvDate(endRaw) : null;
      workout = {
        startedAt,
        finishedAt: end && end.getTime() >= startedAt.getTime() ? end : null,
        name: get(row, 'Name').trim() || null,
        exercises: [],
        lastKey: null,
      };
      byStart.set(startRaw, workout);
    }

    for (const column of ['Kcal', 'Distance', 'Bodyweight'] as const) {
      if (get(row, column).trim() !== '') droppedValues++;
    }

    const name = cleanExerciseName(get(row, 'Exercise'));
    const weight = parseNumber(get(row, 'Weight'));
    const rawReps = parseNumber(get(row, 'Reps'));
    const reps = rawReps === null ? null : Math.round(rawReps);
    const notes = get(row, 'Notes').trim() || null;
    const durationSeconds = parseNumber(get(row, 'Duration'));

    if (!name || (weight === null && reps === null && notes === null && durationSeconds === null)) {
      emptyRowsSkipped++;
      continue;
    }

    const key = normalizeExerciseName(name);
    if (workout.lastKey !== key) {
      workout.exercises.push({ name, category: get(row, 'Category').trim(), sets: [] });
      workout.lastKey = key;
    }
    workout.exercises[workout.exercises.length - 1].sets.push({
      weight,
      reps,
      isWarmup: WARMUP_SET_TYPES.has(get(row, 'Set type').trim().toLowerCase()),
      notes,
      durationSeconds,
    });
  }

  const all = [...byStart.values()];
  const workouts = all
    .filter((w) => w.exercises.length > 0)
    .map(({ startedAt, finishedAt, name, exercises }) => ({
      startedAt,
      finishedAt,
      name,
      exercises,
    }))
    .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());

  return {
    workouts,
    rowCount: rows.length,
    emptyRowsSkipped,
    emptyWorkoutsSkipped: all.length - workouts.length,
    badDateRows,
    droppedValues,
  };
}

// ─── Export ─────────────────────────────────────────────────────────────────

export type ExportSet = {
  exerciseName: string;
  category: string;
  weight: number | null;
  weightUnit: WeightUnit;
  reps: number | null;
  isWarmup: boolean;
  notes: string | null;
  durationSeconds: number | null;
};

export type ExportWorkout = {
  startedAt: Date;
  finishedAt: Date | null;
  name: string | null;
  /** In the order they were done. */
  sets: ExportSet[];
};

/** Category label the old app would use for an exercise's main muscle. */
export function categoryForMuscle(muscle: Muscle): string {
  switch (muscle) {
    case 'chest':
      return 'Chest';
    case 'lats':
    case 'upper_back':
    case 'traps':
    case 'lower_back':
      return 'Back';
    case 'front_delts':
    case 'side_delts':
    case 'rear_delts':
      return 'Shoulders';
    case 'biceps':
    case 'forearms':
      return 'Biceps';
    case 'triceps':
      return 'Triceps';
    case 'abs':
      return 'Abs';
    case 'glutes':
    case 'quads':
    case 'hamstrings':
    case 'adductors':
    case 'calves':
      return 'Legs';
  }
}

function formatNumber(n: number | null): string {
  if (n === null) return '';
  // Round away float noise (102.49999999) without adding trailing zeros.
  return String(Math.round(n * 100) / 100);
}

/** Lb for the CSV (it has no unit column); kg sets are converted. */
function weightInLb(weight: number | null, unit: WeightUnit): number | null {
  if (weight === null) return null;
  return unit === 'kg' ? Math.round(weight * LB_PER_KG * 10) / 10 : weight;
}

/**
 * One workout's rows as strings, in CSV_COLUMNS order (no quoting). Shared by
 * the CSV export and the Google Sheets sync, so both have the same columns.
 * An end time equal to the start time (an import that had none) is left empty.
 */
export function workoutCells(w: ExportWorkout): string[][] {
  const start = formatCsvDate(w.startedAt);
  const end =
    w.finishedAt && w.finishedAt.getTime() !== w.startedAt.getTime()
      ? formatCsvDate(w.finishedAt)
      : '';
  return w.sets.map((s) => {
    const values: Record<Column, string> = {
      'Workout Start': start,
      'Workout End': end,
      Exercise: s.exerciseName,
      Weight: formatNumber(weightInLb(s.weight, s.weightUnit)),
      Reps: formatNumber(s.reps),
      Notes: s.notes ?? '',
      Kcal: '',
      Distance: '',
      Duration: formatNumber(s.durationSeconds),
      Category: s.category,
      Name: w.name ?? '',
      Bodyweight: '',
      'Set type': s.isWarmup ? 'warmup' : 'normal',
    };
    return CSV_COLUMNS.map((c) => values[c]);
  });
}

/** Writes workouts as the old app's CSV, newest workout first like its exports. */
export function buildWorkoutCsv(workouts: ExportWorkout[]): string {
  const lines = [CSV_COLUMNS.join(',')];
  const ordered = [...workouts].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
  for (const w of ordered) {
    for (const cells of workoutCells(w)) {
      lines.push(
        cells.map((v, i) => (QUOTED_COLUMNS.has(CSV_COLUMNS[i]) ? quote(v) : v)).join(','),
      );
    }
  }
  return lines.join('\n') + '\n';
}
