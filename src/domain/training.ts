// Strength math from logged sets: estimated 1RM, its range and confidence, and
// personal records. Pure functions (no React, no database); tested in
// training.test.ts. Everything here is compared in lb, whatever unit was typed.
import type { Effort, Equipment, Focus, WeightUnit } from './exercise';
import { formatWeight, toLb } from './format';

export type LoggedSet = {
  weight: number | null;
  unit: WeightUnit;
  /** 0 = a missed lift. null = not a rep-based set (e.g. a timed plank). */
  reps: number | null;
  isWarmup: boolean;
  effort: Effort | null;
  /** As picked on the day, or worked out from the reps (see inferFocus). */
  focus: Focus;
};

/** One exercise inside one finished workout. */
export type Session = { workoutId: number; date: Date; sets: LoggedSet[] };

export type ExerciseHistory = {
  id: number;
  name: string;
  equipment: Equipment;
  /** Category label from the CSV import, e.g. 'Power'. */
  category: string | null;
  /** Oldest first. */
  sessions: Session[];
  /** Set when this is only the strength or only the hypertrophy half of the log. */
  focus?: Focus;
};

/**
 * What the info icon shows for every number or claim the app works out.
 * Meant to be read in 5 to 10 seconds: rows of numbers, then two short
 * sentences. explanation.test.ts keeps it under MAX_WORDS.
 */
export type Explanation = {
  claim: string;
  /** The sets and the math, one per row. */
  looked: { label: string; value: string }[];
  /** The rule, in one sentence. */
  how: string;
  /** Why it could be wrong, in one sentence. */
  caveat: string;
};

/** "Recent" for estimates, trends and nudges. */
export const WINDOW_DAYS = 42;
/** The 1RM formula isn't used above this many reps. */
export const MAX_FORMULA_REPS = 12;

// ─── Dates ──────────────────────────────────────────────────────────────────

/** Calendar days from a to b in local time (yesterday 11 pm → today 1 am = 1). */
export function daysBetween(a: Date, b: Date): number {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((day(b) - day(a)) / 86_400_000);
}

/** "Dec 15", or "Dec 15, 2025" when it isn't this year. */
export function shortDate(date: Date, now: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

// ─── Grouping ───────────────────────────────────────────────────────────────

export type HistoryRow = Omit<LoggedSet, 'focus'> & {
  /** null = logged before focus existed, or imported. */
  focus: Focus | null;
  workoutId: number;
  exerciseOrder: number;
  startedAt: Date;
  exerciseId: number;
  exerciseName: string;
  equipment: Equipment;
  category: string | null;
};

/** Turns flat rows (ordered by date, then set order) into one history per exercise. */
export function buildHistories(rows: HistoryRow[]): ExerciseHistory[] {
  const byId = new Map<number, ExerciseHistory>();
  // An exercise can come up twice in a workout (heavy first, lighter later), so
  // focus belongs to each block of sets, not to the whole session.
  const blocks = new Map<string, { focus: Focus | null; sets: LoggedSet[] }>();
  for (const r of rows) {
    let h = byId.get(r.exerciseId);
    if (!h) {
      h = {
        id: r.exerciseId,
        name: r.exerciseName,
        equipment: r.equipment,
        category: r.category,
        sessions: [],
      };
      byId.set(r.exerciseId, h);
    }
    let session = h.sessions[h.sessions.length - 1];
    if (session?.workoutId !== r.workoutId) {
      session = { workoutId: r.workoutId, date: r.startedAt, sets: [] };
      h.sessions.push(session);
    }
    const set: LoggedSet = {
      // The old app exported pull-ups as 0 lb. Both mean "no weight".
      weight: r.weight || null,
      unit: r.unit,
      reps: r.reps,
      isWarmup: r.isWarmup,
      effort: r.effort,
      focus: r.focus ?? 'hypertrophy',
    };
    session.sets.push(set);
    const key = `${r.workoutId}:${r.exerciseOrder}:${r.exerciseId}`;
    const block = blocks.get(key) ?? { focus: null, sets: [] };
    blocks.set(key, block);
    block.focus ??= r.focus;
    block.sets.push(set);
  }
  for (const { focus, sets } of blocks.values()) {
    const resolved = focus ?? inferFocus(sets);
    for (const s of sets) s.focus = resolved;
  }
  return [...byId.values()];
}

// ─── Strength and hypertrophy ───────────────────────────────────────────────

/** Up to this many reps at the top weight looks like strength work. */
export const STRENGTH_MAX_REPS = 5;

/** A best guess for sets with no focus saved: 5 reps or fewer at the top weight is strength. */
export function inferFocus(sets: Omit<LoggedSet, 'focus' | 'effort'>[]): Focus {
  const done = sets.filter((s) => !s.isWarmup && s.reps != null && s.reps > 0);
  if (done.length === 0) return 'hypertrophy';
  const top = Math.max(...done.map(lbOf));
  const reps = done.filter((s) => Math.abs(lbOf(s) - top) < 0.05).map((s) => s.reps!);
  return Math.max(...reps) <= STRENGTH_MAX_REPS ? 'strength' : 'hypertrophy';
}

/** Only the sets done with one focus, as if that were its own exercise. */
export function historyFor(h: ExerciseHistory, focus: Focus): ExerciseHistory {
  return {
    ...h,
    focus,
    sessions: h.sessions
      .map((s) => ({ ...s, sets: s.sets.filter((x) => x.focus === focus) }))
      .filter((s) => s.sets.length > 0),
  };
}

/** The focus this exercise was last done with, or null if it's new. */
export const lastFocus = (h: ExerciseHistory): Focus | null =>
  h.sessions.at(-1)?.sets.at(-1)?.focus ?? null;

/** The latest session's sets, without warm-ups: the Previous column. */
export function lastSets(h: ExerciseHistory): LoggedSet[] {
  const last = h.sessions.findLast((session) => session.sets.some((s) => !s.isWarmup));
  return last?.sets.filter((s) => !s.isWarmup) ?? [];
}

// ─── Kinds of exercise ──────────────────────────────────────────────────────

/**
 * Cleans, snatches and jerks. They stop on technique, not muscle failure, so
 * rep-based formulas and "do one more rep" advice don't apply.
 */
export function isPowerLift(h: Pick<ExerciseHistory, 'name' | 'category'>): boolean {
  return h.category?.toLowerCase() === 'power' || /\b(cleans?|snatch(es)?|jerks?)\b/i.test(h.name);
}

/** Body weight isn't stored, so a 1RM for pull-ups or dips would be wrong. */
export function hasOneRepMax(h: ExerciseHistory): boolean {
  return h.equipment !== 'bodyweight' && !isPowerLift(h);
}

// ─── Sets and sessions ──────────────────────────────────────────────────────

/** Brzycki: weight × 36 / (37 − reps), for 1–12 reps. Otherwise null. */
export function estimateOneRepMax(weight: number | null, reps: number | null): number | null {
  if (weight == null || reps == null || weight <= 0) return null;
  if (reps < 1 || reps > MAX_FORMULA_REPS) return null;
  return (weight * 36) / (37 - reps);
}

export const lbOf = (s: Pick<LoggedSet, 'weight' | 'unit'>) =>
  s.weight == null ? 0 : toLb(s.weight, s.unit);

/** Sets that count: not warm-ups, and at least one rep done. */
export const workingSets = (session: Session) =>
  session.sets.filter((s) => !s.isWarmup && s.reps != null && s.reps > 0);

/** The working sets at the session's heaviest weight, in order. */
export function topSets(session: Session): LoggedSet[] {
  const sets = workingSets(session);
  const top = Math.max(...sets.map(lbOf));
  return sets.filter((s) => Math.abs(lbOf(s) - top) < 0.05);
}

/** The set with the best estimated 1RM, or null if no set fits the formula. */
export function bestSet(session: Session): { set: LoggedSet; value: number } | null {
  let best: { set: LoggedSet; value: number } | null = null;
  for (const set of workingSets(session)) {
    const value = estimateOneRepMax(lbOf(set), set.reps);
    if (value != null && (!best || value > best.value)) best = { set, value };
  }
  return best;
}

export const sessionEffort = (session: Session): Effort | null =>
  session.sets.findLast((s) => s.effort != null)?.effort ?? null;

export const sessionVolume = (session: Session) =>
  workingSets(session).reduce((sum, s) => sum + lbOf(s) * s.reps!, 0);

/** "155 × 6, 5" (one weight), "9, 8, 8 reps" (no weight). */
export function setsLabel(sets: LoggedSet[]): string {
  if (sets.length === 0) return 'No sets';
  const parts: string[] = [];
  let weight: string | null = null;
  for (const s of sets) {
    const w = s.weight == null ? '' : `${formatWeight(s.weight)}${s.unit === 'kg' ? ' kg' : ''} × `;
    parts.push(w === weight ? String(s.reps) : `${w}${s.reps}`);
    weight = w;
  }
  const text = parts.join(', ');
  return sets.every((s) => s.weight == null) ? `${text} reps` : text;
}

export const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** How many earlier sessions "usual" is based on, and the fewest it needs. */
const USUAL_SESSIONS = 8;
const USUAL_MIN = 3;

/** Your usual level from earlier sessions (oldest first), or null if too few. */
export const usualOf = (earlier: number[]): number | null =>
  earlier.length < USUAL_MIN ? null : median(earlier.slice(-USUAL_SESSIONS));

export const recentSessions = (h: ExerciseHistory, now: Date, days = WINDOW_DAYS) =>
  h.sessions.filter((s) => daysBetween(s.date, now) < days);

// ─── Estimated 1RM with range and confidence ────────────────────────────────

export type Confidence = 'low' | 'medium' | 'high';

export type MaxEstimate = {
  value: number;
  low: number;
  high: number;
  confidence: Confidence;
  explanation: Explanation;
};

/** Used until there are enough sessions to measure the person's own variation. */
const DEFAULT_CHANGE = 0.06;

/** How much the estimate usually moves between sessions, as a fraction. */
export function typicalChange(h: ExerciseHistory): { change: number; measured: boolean } {
  const values = h.sessions.flatMap((s) => bestSet(s)?.value ?? []);
  const changes = values.slice(1).map((v, i) => Math.abs(v / values[i] - 1));
  if (changes.length < 3) return { change: DEFAULT_CHANGE, measured: false };
  return { change: Math.max(0.02, median(changes)), measured: true };
}

/** The current 1RM: the best set from the last 6 weeks, or else the last session. */
export function currentMax(h: ExerciseHistory, now: Date): MaxEstimate | null {
  if (!hasOneRepMax(h)) return null;
  const scored = h.sessions.flatMap((session) => {
    const best = bestSet(session);
    return best ? [{ session, ...best }] : [];
  });
  if (scored.length === 0) return null;

  const recent = scored.filter((s) => daysBetween(s.session.date, now) < WINDOW_DAYS);
  const pool = recent.length > 0 ? recent : scored.slice(-1);
  // >= so that a tie goes to the more recent session.
  const best = pool.reduce((a, b) => (b.value >= a.value ? b : a));

  const { change, measured } = typicalChange(h);
  const value = Math.round(best.value);
  const margin = Math.max(1, Math.round(best.value * change));
  const reps = best.set.reps!;
  const age = daysBetween(best.session.date, now);
  const effort = sessionEffort(best.session);
  const values = pool.map((s) => s.value);
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const varied = (max - min) / max > 0.1;

  // Each factor moves confidence up or down by one, or not at all.
  const factors: { effect: -1 | 0 | 1; label: string }[] = [
    {
      effect: reps <= 5 ? 1 : reps > 10 ? -1 : 0,
      label: reps <= 5 ? 'low reps' : reps > 10 ? 'high reps' : 'medium reps',
    },
    {
      effect: age <= 14 ? 1 : age > 28 ? -1 : 0,
      label: age <= 14 ? 'recent' : 'older',
    },
    {
      effect: recent.length >= 4 ? 1 : -1,
      label: recent.length >= 4 ? 'enough sessions' : 'few sessions',
    },
    ...(pool.length >= 2
      ? [
          {
            effect: varied ? (-1 as const) : (1 as const),
            label: varied ? 'varied' : 'steady',
          },
        ]
      : []),
    effort == null
      ? { effect: -1, label: 'not rated' }
      : effort === 'light'
        ? { effect: -1, label: 'rated Light' }
        : { effect: 1, label: 'effort rated' },
  ];
  const score = factors.reduce((sum, f) => sum + f.effect, 0);
  // Nothing in 6 weeks means it's a guess, however good the old set was.
  const confidence: Confidence =
    recent.length === 0 || score < -2 ? 'low' : score >= 2 ? 'high' : 'medium';

  const same = topSets(best.session).filter((s) => s.reps === reps && s.weight === best.set.weight);
  const setText = `${formatWeight(best.set.weight!)}${best.set.unit === 'kg' ? ' kg' : ''} × ${reps}`;
  const caveat =
    effort === 'light'
      ? 'You rated that day Light, so your max is probably higher.'
      : effort === 'beyond_failure'
        ? 'Too high if partial reps were logged as full ones.'
        : same.length >= 2
          ? `You did ${same.length} sets of it, so it may be higher.`
          : reps > 10
            ? 'The formula is less accurate at high reps.'
            : 'If you stopped early, your max is higher.';
  // The reasons that matter: what holds it back, or for high, what backs it up.
  const reasons = factors
    .filter((f) => f.effect === (confidence === 'high' ? 1 : -1))
    .slice(0, 3)
    .map((f) => f.label)
    .join(', ');

  return {
    value,
    low: value - margin,
    high: value + margin,
    confidence,
    explanation: {
      claim: `Probably ${value - margin} to ${value + margin} lb`,
      looked: [
        {
          label: recent.length > 0 ? 'Best in 6 weeks' : 'Last session',
          value: `${setText}, ${shortDate(best.session.date, now)}`,
        },
        {
          label: 'Formula',
          value: `${formatWeight(lbOf(best.set))} × 36 ÷ (37 − ${reps}) = ${value}`,
        },
        {
          label: `${confidence[0].toUpperCase()}${confidence.slice(1)} confidence`,
          value: reasons,
        },
      ],
      how: measured
        ? `±${margin} lb is your usual variation.`
        : `±${margin} lb is a default until you log more.`,
      caveat,
    },
  };
}

// ─── Personal records ───────────────────────────────────────────────────────

export type RecordEntry = { set: LoggedSet; value: number; date: Date; matched: boolean };

export type Records = {
  estimate: RecordEntry | null;
  heaviest: RecordEntry | null;
  /** Most reps in one set, for exercises done without weight. */
  mostReps: RecordEntry | null;
  volume: { value: number; date: Date } | null;
  /** Most reps ever at each weight (key: weight in lb, 1 decimal). */
  repsAt: Map<string, { reps: number; date: Date }>;
};

export const weightKey = (lb: number) => lb.toFixed(1);

/** Bests across every session. `matched` = reached again later, on `date`. */
export function personalRecords(h: ExerciseHistory): Records {
  const r: Records = {
    estimate: null,
    heaviest: null,
    mostReps: null,
    volume: null,
    repsAt: new Map(),
  };
  const update = (
    current: RecordEntry | null,
    set: LoggedSet,
    value: number | null,
    date: Date,
  ): RecordEntry | null => {
    if (value == null || value <= 0) return current;
    if (!current || value > current.value + 0.01) return { set, value, date, matched: false };
    if (Math.abs(value - current.value) <= 0.01 && date > current.date) {
      return { ...current, date, matched: true };
    }
    return current;
  };

  for (const session of h.sessions) {
    for (const set of workingSets(session)) {
      const lb = lbOf(set);
      if (hasOneRepMax(h)) {
        r.estimate = update(r.estimate, set, estimateOneRepMax(lb, set.reps), session.date);
      }
      // More reps at the same weight counts as heavier: 185 × 3 beats 185 × 2.
      r.heaviest = update(
        r.heaviest,
        set,
        lb > 0 ? Math.round(lb * 10) * 1000 + set.reps! : null,
        session.date,
      );
      if (lb === 0) r.mostReps = update(r.mostReps, set, set.reps, session.date);
      const at = r.repsAt.get(weightKey(lb));
      if (!at || set.reps! >= at.reps) {
        r.repsAt.set(weightKey(lb), { reps: set.reps!, date: session.date });
      }
    }
    const volume = sessionVolume(session);
    if (volume > 0 && (!r.volume || volume > r.volume.value)) {
      r.volume = { value: volume, date: session.date };
    }
  }
  return r;
}

export type BestDay = { session: Session; sets: LoggedSet[]; explanation: Explanation };

/**
 * The all-time best session, for days you plan to go hard. Ranked by its best
 * set: estimated 1RM, or heaviest for power lifts, or most reps without weight.
 * Ties go to the session with more volume, then the more recent one.
 */
export function bestDay(h: ExerciseHistory, now: Date): BestDay | null {
  const sessions = h.sessions.filter((s) => workingSets(s).length > 0);
  const weighted = sessions.some((s) => workingSets(s).some((x) => lbOf(x) > 0));
  const by = !weighted || h.equipment === 'bodyweight' ? 'reps' : isPowerLift(h) ? 'weight' : 'max';
  const rank = (s: LoggedSet) =>
    by === 'max'
      ? // Over 12 reps counts as 12, the least it proves.
        (estimateOneRepMax(lbOf(s), Math.min(s.reps!, MAX_FORMULA_REPS)) ?? 0)
      : by === 'weight'
        ? lbOf(s) * 1000 + s.reps!
        : s.reps!;
  const total = (s: Session) =>
    by === 'reps' ? workingSets(s).reduce((sum, x) => sum + x.reps!, 0) : sessionVolume(s);
  const top = (s: Session) => workingSets(s).reduce((a, b) => (rank(b) > rank(a) ? b : a));

  let best: Session | null = null;
  for (const s of sessions) {
    const ahead = best ? rank(top(s)) - rank(top(best)) : 1;
    if (ahead > 0.01 || (Math.abs(ahead) <= 0.01 && total(s) >= total(best!))) best = s;
  }
  if (!best) return null;
  const set = top(best);
  const age = daysBetween(best.date, now);
  return {
    session: best,
    sets: workingSets(best),
    explanation: {
      claim: `Your best day was ${shortDate(best.date, now)}`,
      looked: [
        { label: 'Best set', value: setsLabel([set]) },
        ...(by === 'max' ? [{ label: 'Est. 1RM', value: `${Math.round(rank(set))} lb` }] : []),
        {
          label: 'Compared',
          value: `${sessions.length} ${h.focus ? `${h.focus} ` : ''}${sessions.length === 1 ? 'session' : 'sessions'}`,
        },
      ],
      how: {
        max: 'Picks the session with your highest estimated 1RM.',
        weight: 'Picks the session with your heaviest set.',
        reps: 'Picks the session with your most reps in one set.',
      }[by],
      caveat:
        age > WINDOW_DAYS
          ? 'You may not be at that level now, so work up to it.'
          : 'It may have been an unusually good day.',
    },
  };
}

/**
 * A short label for each set in progress that beats a record, else null.
 * A later set only gets one if it also beats the earlier ones in this workout.
 */
export function recordTags(
  h: ExerciseHistory,
  records: Records,
  sets: { weightLb: number; reps: number }[],
): (string | null)[] {
  if (h.sessions.length === 0) return sets.map(() => null);
  let bestEstimate = records.estimate?.value ?? Infinity;
  const repsAt = new Map([...records.repsAt].map(([k, v]) => [k, v.reps]));
  return sets.map(({ weightLb, reps }) => {
    if (reps < 1) return null;
    const key = weightKey(weightLb);
    const before = repsAt.get(key);
    const beatsReps = before != null && reps > before;
    if (before == null || beatsReps) repsAt.set(key, reps);

    const estimate = hasOneRepMax(h) ? estimateOneRepMax(weightLb, reps) : null;
    if (estimate != null && estimate > bestEstimate + 0.5) {
      bestEstimate = estimate;
      return 'Best est. 1RM';
    }
    if (!beatsReps) return null;
    return weightLb === 0 ? 'Most reps' : `Best at ${formatWeight(weightLb)}`;
  });
}
