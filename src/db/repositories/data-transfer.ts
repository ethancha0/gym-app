import { and, asc, count, inArray, isNotNull } from 'drizzle-orm';

import { db } from '@/db/client';
import { exercises, sets, workouts } from '@/db/schema';
import {
  buildWorkoutCsv,
  categoryForMuscle,
  cleanExerciseName,
  normalizeExerciseName,
  type ExportWorkout,
  type ImportWorkout,
  type ParsedImport,
} from '@/domain/csv';
import { customExerciseSlug } from '@/domain/exercise';
import { guessEquipment, guessPrimaryMuscle } from '@/domain/exercise-guess';

// CSV import and export (Milestone 7). The CSV format itself lives in
// src/domain/csv.ts; this file turns it into rows and back.

/** What's on this device: finished workouts, logged sets, exercises. */
export async function getDataCounts() {
  const [[w], [s], [e]] = await Promise.all([
    db.select({ n: count() }).from(workouts).where(isNotNull(workouts.finishedAt)),
    db.select({ n: count() }).from(sets).where(isNotNull(sets.completedAt)),
    db.select({ n: count() }).from(exercises),
  ]);
  return { workouts: w.n, sets: s.n, exercises: e.n };
}

// ─── Import ─────────────────────────────────────────────────────────────────

/** Workouts are matched to the minute, the precision the CSV has. */
const minuteKey = (d: Date) => Math.floor(d.getTime() / 60_000);

export type ImportPlan = {
  /** Workouts that will be added, oldest first. */
  workouts: ImportWorkout[];
  setCount: number;
  /** Workouts skipped because one already starts at the same minute. */
  duplicateWorkouts: number;
  /** Exercise names not in the app yet; each becomes a custom exercise. */
  newExerciseNames: string[];
  /** How many distinct CSV exercises matched one already in the app. */
  matchedExercises: number;
  firstDate: Date | null;
  lastDate: Date | null;
  parsed: ParsedImport;
};

/**
 * Works out what an import would do, without writing anything: which
 * workouts are already here (so importing the same file twice is harmless)
 * and which exercises need creating.
 */
export async function planImport(parsed: ParsedImport): Promise<ImportPlan> {
  const [existingWorkouts, existingExercises] = await Promise.all([
    db.select({ startedAt: workouts.startedAt }).from(workouts),
    db.select({ name: exercises.name }).from(exercises),
  ]);
  const taken = new Set(existingWorkouts.map((w) => minuteKey(w.startedAt)));
  const known = new Set(existingExercises.map((e) => normalizeExerciseName(e.name)));

  const fresh = parsed.workouts.filter((w) => !taken.has(minuteKey(w.startedAt)));
  const newNames = new Map<string, string>();
  const matched = new Set<string>();
  for (const w of fresh) {
    for (const block of w.exercises) {
      const key = normalizeExerciseName(block.name);
      if (known.has(key)) matched.add(key);
      else if (!newNames.has(key)) newNames.set(key, block.name);
    }
  }

  return {
    workouts: fresh,
    setCount: fresh.reduce((n, w) => n + w.exercises.reduce((m, b) => m + b.sets.length, 0), 0),
    duplicateWorkouts: parsed.workouts.length - fresh.length,
    newExerciseNames: [...newNames.values()].sort((a, b) => a.localeCompare(b)),
    matchedExercises: matched.size,
    firstDate: fresh[0]?.startedAt ?? null,
    lastDate: fresh.at(-1)?.startedAt ?? null,
    parsed,
  };
}

// Rows per INSERT. SQLite caps the number of ? placeholders in one statement.
const CHUNK = 200;

/**
 * Writes the planned workouts in one transaction: if anything fails, nothing
 * is saved. Duplicates are checked again inside it, in case data changed
 * since the preview.
 *
 * Drizzle's expo-sqlite transactions are synchronous: inside the callback,
 * queries run with .all() / .get() / .run() instead of `await`.
 */
export function runImport(plan: ImportPlan) {
  return db.transaction((tx) => {
    const taken = new Set(
      tx
        .select({ startedAt: workouts.startedAt })
        .from(workouts)
        .all()
        .map((w) => minuteKey(w.startedAt)),
    );
    const toAdd = plan.workouts.filter((w) => !taken.has(minuteKey(w.startedAt)));

    // Exercise ids by normalized name; create the missing ones.
    const existing = tx
      .select({ id: exercises.id, name: exercises.name, slug: exercises.slug })
      .from(exercises)
      .all();
    const idByName = new Map(existing.map((e) => [normalizeExerciseName(e.name), e.id]));
    const slugs = new Set(existing.map((e) => e.slug));
    let exercisesCreated = 0;

    for (const w of toAdd) {
      for (const block of w.exercises) {
        const key = normalizeExerciseName(block.name);
        if (idByName.has(key)) continue;

        const name = cleanExerciseName(block.name);
        const base = customExerciseSlug(name);
        let slug = base;
        for (let n = 2; slugs.has(slug); n++) slug = `${base}-${n}`;
        slugs.add(slug);

        const row = tx
          .insert(exercises)
          .values({
            name,
            slug,
            isCustom: true,
            primaryMuscle: guessPrimaryMuscle(name, block.category),
            equipment: guessEquipment(name),
            importCategory: block.category || null,
          })
          .returning({ id: exercises.id })
          .get();
        idByName.set(key, row.id);
        exercisesCreated++;
      }
    }

    const setRows: (typeof sets.$inferInsert)[] = [];
    for (const w of toAdd) {
      const { id: workoutId } = tx
        .insert(workouts)
        .values({
          startedAt: w.startedAt,
          // The app treats finished_at IS NULL as "in progress", so every
          // imported workout gets one, even when the CSV had no end time.
          finishedAt: w.finishedAt ?? w.startedAt,
          name: w.name,
        })
        .returning({ id: workouts.id })
        .get();

      w.exercises.forEach((block, exerciseOrder) => {
        const exerciseId = idByName.get(normalizeExerciseName(block.name))!;
        block.sets.forEach((s, setOrder) => {
          setRows.push({
            workoutId,
            exerciseId,
            exerciseOrder,
            setOrder,
            isWarmup: s.isWarmup,
            weight: s.weight,
            weightUnit: 'lb',
            reps: s.reps,
            notes: s.notes,
            durationSeconds: s.durationSeconds,
            // History and the Previous column only count checked-off sets.
            completedAt: w.startedAt,
          });
        });
      });
    }
    for (let i = 0; i < setRows.length; i += CHUNK) {
      tx.insert(sets)
        .values(setRows.slice(i, i + CHUNK))
        .run();
    }

    return {
      workoutsAdded: toAdd.length,
      setsAdded: setRows.length,
      exercisesCreated,
      duplicatesSkipped: plan.duplicateWorkouts + (plan.workouts.length - toAdd.length),
    };
  });
}

// ─── Export ─────────────────────────────────────────────────────────────────

/**
 * Finished workouts with their logged sets, ready for the CSV or the sheet.
 * Pass ids to load only those (still only if finished); each result keeps its id.
 */
export async function loadExportWorkouts(ids?: number[]) {
  const finished = isNotNull(workouts.finishedAt);
  const rows = await db.query.workouts.findMany({
    where: ids ? and(finished, inArray(workouts.id, ids)) : finished,
    with: {
      routine: { columns: { name: true } },
      sets: {
        where: isNotNull(sets.completedAt),
        orderBy: [asc(sets.exerciseOrder), asc(sets.setOrder)],
        with: { exercise: true },
      },
    },
  });

  return rows.map((w): ExportWorkout & { id: number } => ({
    id: w.id,
    startedAt: w.startedAt,
    finishedAt: w.finishedAt,
    name: w.name ?? w.routine?.name ?? null,
    sets: w.sets.map((s) => ({
      exerciseName: s.exercise.name,
      category: s.exercise.importCategory ?? categoryForMuscle(s.exercise.primaryMuscle),
      weight: s.weight,
      weightUnit: s.weightUnit,
      reps: s.reps,
      isWarmup: s.isWarmup,
      notes: s.notes,
      durationSeconds: s.durationSeconds,
    })),
  }));
}

/** Every finished workout's logged sets, as CSV text in the old app's format. */
export async function buildExportCsv() {
  const withSets = (await loadExportWorkouts()).filter((w) => w.sets.length > 0);
  return { csv: buildWorkoutCsv(withSets), workoutCount: withSets.length };
}
