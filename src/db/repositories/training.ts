import { and, asc, eq, inArray, isNotNull, max } from 'drizzle-orm';

import { db } from '@/db/client';
import { exercises, routineExercises, routines, sets, settings, workouts } from '@/db/schema';
import type { HiddenInsights } from '@/domain/insights';
import type { Plan } from '@/domain/progression';
import { buildHistories, type ExerciseHistory } from '@/domain/training';

// Loads logged sets for the training math in src/domain. The math itself never
// touches the database; this file never does math.

/** Every finished session per exercise, oldest first. Pass ids to load only those. */
export async function loadHistories(exerciseIds?: number[]): Promise<ExerciseHistory[]> {
  if (exerciseIds?.length === 0) return [];
  const rows = await db
    .select({
      workoutId: workouts.id,
      startedAt: workouts.startedAt,
      exerciseId: exercises.id,
      exerciseName: exercises.name,
      equipment: exercises.equipment,
      category: exercises.importCategory,
      weight: sets.weight,
      unit: sets.weightUnit,
      reps: sets.reps,
      isWarmup: sets.isWarmup,
      effort: sets.effort,
      focus: sets.focus,
      exerciseOrder: sets.exerciseOrder,
    })
    .from(workouts)
    .innerJoin(sets, eq(sets.workoutId, workouts.id))
    .innerJoin(exercises, eq(sets.exerciseId, exercises.id))
    .where(
      and(
        isNotNull(workouts.finishedAt),
        isNotNull(sets.completedAt),
        exerciseIds ? inArray(sets.exerciseId, exerciseIds) : undefined,
      ),
    )
    .orderBy(
      asc(workouts.startedAt),
      asc(workouts.id),
      asc(sets.exerciseOrder),
      asc(sets.setOrder),
    );
  return buildHistories(rows);
}

/** Start times of finished workouts, oldest first. */
export async function getWorkoutDates(): Promise<Date[]> {
  const rows = await db
    .select({ startedAt: workouts.startedAt })
    .from(workouts)
    .where(isNotNull(workouts.finishedAt))
    .orderBy(asc(workouts.startedAt));
  return rows.map((r) => r.startedAt);
}

/** Rep range and increment per exercise id, from one routine (or from any routine). */
export async function getPlans(routineId?: number): Promise<Map<number, Plan>> {
  const rows = await db
    .select()
    .from(routineExercises)
    .where(routineId == null ? undefined : eq(routineExercises.routineId, routineId))
    .orderBy(asc(routineExercises.routineId), asc(routineExercises.position));
  const plans = new Map<number, Plan>();
  for (const r of rows) {
    if (plans.has(r.exerciseId)) continue;
    plans.set(r.exerciseId, {
      repMin: r.repMin,
      repMax: r.repMax,
      increment: r.increment,
      incrementUnit: r.incrementUnit,
      rule: r.progressionRule,
    });
  }
  return plans;
}

/** When each routine was last done, by routine id. */
export async function getRoutineLastDone(): Promise<Map<number, Date>> {
  const rows = await db
    .select({ id: routines.id, last: max(workouts.startedAt) })
    .from(routines)
    .innerJoin(workouts, eq(workouts.routineId, routines.id))
    .where(isNotNull(workouts.finishedAt))
    .groupBy(routines.id);
  return new Map(rows.flatMap((r) => (r.last ? [[r.id, r.last] as const] : [])));
}

// ─── Hidden insights ────────────────────────────────────────────────────────

const HIDDEN_KEY = 'insights.hidden';

export async function getHiddenInsights(): Promise<HiddenInsights> {
  const [row] = await db.select().from(settings).where(eq(settings.key, HIDDEN_KEY));
  const none: HiddenInsights = { keys: {}, mutedExercises: [] };
  if (!row) return none;
  try {
    return { ...none, ...(JSON.parse(row.value) as Partial<HiddenInsights>) };
  } catch {
    return none;
  }
}

async function saveHidden(hidden: HiddenInsights) {
  const value = JSON.stringify(hidden);
  await db
    .insert(settings)
    .values({ key: HIDDEN_KEY, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}

/** Hides one insight. homeInsights brings it back after 2 weeks, or with new data. */
export async function hideInsight(key: string, now = new Date()) {
  const hidden = await getHiddenInsights();
  // Drop old entries so the list can't grow forever.
  const cutoff = now.getTime() - 60 * 86_400_000;
  const keys = Object.fromEntries(Object.entries(hidden.keys).filter(([, at]) => at > cutoff));
  await saveHidden({ ...hidden, keys: { ...keys, [key]: now.getTime() } });
}

export async function setExerciseMuted(exerciseId: number, muted: boolean) {
  const hidden = await getHiddenInsights();
  const others = hidden.mutedExercises.filter((id) => id !== exerciseId);
  await saveHidden({ ...hidden, mutedExercises: muted ? [...others, exerciseId] : others });
}
