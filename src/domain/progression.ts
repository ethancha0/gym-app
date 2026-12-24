// What counts as a finished set, and what to aim for next time.
// Pure functions; tested in progression.test.ts.
import {
  FOCUSES,
  type Equipment,
  type Focus,
  type ProgressionRule,
  type WeightUnit,
} from './exercise';
import { formatWeight, LB_PER_KG, parseReps, parseWeight } from './format';
import {
  bestDay,
  daysBetween,
  historyFor,
  isPowerLift,
  lastFocus,
  lastSets,
  lbOf,
  sessionEffort,
  setsLabel,
  shortDate,
  STRENGTH_MAX_REPS,
  topSets,
  usualOf,
  workingSets,
  type BestDay,
  type ExerciseHistory,
  type Explanation,
  type LoggedSet,
  type Session,
} from './training';

// ─── Is this set done? ──────────────────────────────────────────────────────

export type SetEntry = 'empty' | 'needs_weight' | 'needs_reps' | 'done';

/**
 * There's no "done" button: a set is done once it has both numbers. 0 counts
 * as a number (0 reps = a missed lift). `weightOptional` is for bodyweight
 * exercises, where reps alone are enough.
 */
export function setEntry(weightText: string, repsText: string, weightOptional: boolean): SetEntry {
  const hasWeight = parseWeight(weightText) != null;
  const hasReps = parseReps(repsText) != null;
  if (hasReps && (hasWeight || (weightOptional && weightText.trim() === ''))) return 'done';
  if (hasReps) return 'needs_weight';
  return hasWeight || weightText.trim() !== '' || repsText.trim() !== '' ? 'needs_reps' : 'empty';
}

/** Retyping a number within this long is a correction, not a new set. */
export const RETYPE_MS = 15_000;

export type DoneTime = {
  /** When it first became done, or null if it isn't. */
  completedAt: Date | null;
  /** The time it had before a number was cleared, and when that happened. */
  undone: { completedAt: Date; at: Date } | null;
};

/**
 * When a set counts as finished, after each keystroke. Changing 8 to 10 clears
 * the field for a moment; that keeps the original time, so fixing a typo
 * doesn't restart the stopwatch.
 */
export function doneTime(before: DoneTime, entry: SetEntry, now: Date): DoneTime {
  const { completedAt, undone } = before;
  if (entry !== 'done') {
    return { completedAt: null, undone: completedAt ? { completedAt, at: now } : undone };
  }
  const retyped = undone && Number(now) - Number(undone.at) < RETYPE_MS;
  return { completedAt: completedAt ?? (retyped ? undone.completedAt : now), undone: null };
}

/**
 * Bodyweight equipment, or logged without weight (blank or 0) last time. The second part
 * covers imported exercises whose equipment was guessed wrong.
 */
export function isWeightOptional(
  equipment: Equipment,
  previous: { weight: number | null }[],
): boolean {
  return equipment === 'bodyweight' || (previous.length > 0 && previous.every((p) => !p.weight));
}

/**
 * The same, from the whole log: true if the last session of either focus had no
 * weight. Weighted dips on strength days shouldn't make bodyweight ones need lb.
 */
export const isWeightOptionalFor = (equipment: Equipment, h: ExerciseHistory | null): boolean =>
  isWeightOptional(equipment, []) ||
  (h != null && FOCUSES.some((f) => isWeightOptional(equipment, lastSets(historyFor(h, f)))));

// ─── Next target ────────────────────────────────────────────────────────────

export type Plan = {
  repMin: number;
  repMax: number;
  increment: number;
  incrementUnit: WeightUnit;
  rule: ProgressionRule;
};

/** For exercises done outside a routine. Same defaults as a new routine exercise. */
export const DEFAULT_PLAN: Plan = {
  repMin: 8,
  repMax: 12,
  increment: 5,
  incrementUnit: 'lb',
  rule: 'double',
};

/** Default rep range per focus. */
const FOCUS_REPS: Record<Focus, Pick<Plan, 'repMin' | 'repMax'>> = {
  hypertrophy: { repMin: DEFAULT_PLAN.repMin, repMax: DEFAULT_PLAN.repMax },
  strength: { repMin: 3, repMax: STRENGTH_MAX_REPS },
};

/** Whether a rep range suits a focus. One that crosses 5 reps, like 4–6, suits both. */
const suits = (plan: Plan, focus: Focus) =>
  focus === 'strength' ? plan.repMin <= STRENGTH_MAX_REPS : plan.repMax > STRENGTH_MAX_REPS;

/**
 * What a new workout starts on: strength if the routine only asks for low reps,
 * otherwise whatever you did last time.
 */
export function defaultFocus(h: ExerciseHistory | null, plan: Plan | null): Focus {
  if (plan && !suits(plan, 'hypertrophy')) return 'strength';
  return (h && lastFocus(h)) ?? 'hypertrophy';
}

export type TargetSet = { weight: number | null; unit: WeightUnit; reps: number };

export type Target = {
  /** Suggested sets, matching last session's sets in order. */
  sets: TargetSet[];
  /** One line for the workout card: "Try 155 × 7, up 1 rep from Dec 15." */
  line: string;
  /** Short form for lists: "155 × 7". */
  short: string;
  explanation: Explanation;
};

/** After this many days off, start back lighter. */
export const COMEBACK_DAYS = 28;

const targetText = (t: TargetSet) =>
  t.weight == null
    ? `${t.reps} reps`
    : `${formatWeight(t.weight)}${t.unit === 'kg' ? ' kg' : ''} × ${t.reps}`;

const convert = (value: number, from: WeightUnit, to: WeightUnit) =>
  from === to ? value : from === 'kg' ? value * LB_PER_KG : value / LB_PER_KG;

export type Slip = { sessions: Session[]; reps: number[]; usual: number };

/**
 * Best reps at the top weight fell in each of the last two sessions, and ended
 * below the usual best at that weight. Without the second part, one unusually
 * good day would make the normal days after it look like a slip.
 */
export function repsSlipping(sessions: Session[]): Slip | null {
  const last = sessions.slice(-3);
  if (last.length < 3 || last.some((s) => workingSets(s).length === 0)) return null;
  const tops = last.map(topSets);
  const weight = lbOf(tops[0][0]);
  const sameWeight = (t: LoggedSet[]) => t.length > 0 && Math.abs(lbOf(t[0]) - weight) < 0.05;
  if (!tops.every(sameWeight)) return null;
  const reps = tops.map(bestReps);
  const usual = usualOf(sessions.slice(0, -3).map(topSets).filter(sameWeight).map(bestReps));
  if (usual == null || reps[2] >= usual) return null;
  return reps[0] > reps[1] && reps[1] > reps[2] ? { sessions: last, reps, usual } : null;
}

export const bestReps = (sets: LoggedSet[]) => Math.max(...sets.map((s) => s.reps!));

/**
 * What to aim for next time, or null with no history (or for power lifts).
 * `lastTrained` is for when `h` is only one focus: a break from strength days
 * isn't a break from the exercise.
 */
export function nextTarget(
  h: ExerciseHistory,
  plan: Plan | null,
  now: Date,
  lastTrained?: Date,
): Target | null {
  if (isPowerLift(h)) return null;
  const sessions = h.sessions.filter((s) => workingSets(s).length > 0);
  const last = sessions[sessions.length - 1];
  if (!last) return null;

  // A routine has one rep range. On a day with the other focus, keep its weight
  // jump but use that focus's default reps.
  const ownRange = plan != null && (h.focus == null || suits(plan, h.focus));
  const p: Plan = ownRange
    ? plan
    : { ...(plan ?? DEFAULT_PLAN), ...FOCUS_REPS[h.focus ?? 'hypertrophy'] };
  const top = topSets(last);
  const first = top[0];
  const weighted = lbOf(first) > 0;
  const when = shortDate(last.date, now);
  const step = weighted ? convert(p.increment, p.incrementUnit, first.unit) : 0;
  const daysOff = daysBetween(lastTrained ?? last.date, now);
  const lightTwice =
    sessions.length >= 2 && sessions.slice(-2).every((s) => sessionEffort(s) === 'light');
  const effort = sessionEffort(last);

  const looked = [
    { label: `${when}, top sets`, value: setsLabel(top) },
    ...(weighted && p.rule === 'double'
      ? [
          {
            label: ownRange ? 'Your rep range' : 'Default rep range',
            value: `${p.repMin}–${p.repMax}`,
          },
        ]
      : []),
  ];

  /** Applies a change to the top sets and leaves the lighter lead-up sets alone. */
  const build = (
    change: (s: LoggedSet, i: number) => TargetSet,
    leadUp: (s: LoggedSet) => TargetSet = (s) => ({
      weight: s.weight,
      unit: s.unit,
      reps: s.reps!,
    }),
  ) => {
    let i = 0;
    const extra = change(top[top.length - 1], top.length - 1);
    // One target per row of the Previous column. A missed lift (0 reps) has no
    // reps to build on, so it gets the top set's target.
    const sets = last.sets
      .filter((s) => !s.isWarmup)
      .map((s) => (top.includes(s) ? change(s, i++) : s.reps ? leadUp(s) : extra));
    return { sets, short: targetText(change(first, 0)) };
  };

  // 1. Back after a break: about 10% lighter.
  if (daysOff >= COMEBACK_DAYS && weighted) {
    const lighter = (s: LoggedSet): TargetSet => {
      const inc = convert(p.increment, p.incrementUnit, s.unit);
      const reduced = Math.floor((s.weight! * 0.9) / inc) * inc;
      return { weight: reduced > 0 ? reduced : s.weight, unit: s.unit, reps: s.reps! };
    };
    const t = build(lighter, lighter);
    const weeks = Math.round(daysOff / 7);
    return {
      ...t,
      line: `Start back at ${t.short}. It’s been ${weeks} weeks.`,
      explanation: {
        claim: `Start back at ${t.short}`,
        looked: [
          { label: when, value: setsLabel(top) },
          { label: 'Time off', value: `${daysOff} days` },
          {
            label: '10% off',
            value: `${formatWeight(first.weight!)} × 0.9 = ${formatWeight(first.weight! * 0.9)}`,
          },
        ],
        how: `After ${COMEBACK_DAYS / 7} weeks off, go about 10% lighter for the same reps.`,
        caveat: 'If you trained this elsewhere, you may not need to.',
      },
    };
  }

  // 2. Reps slipping: hold the weight and win one rep back.
  const slipping = repsSlipping(sessions);
  if (slipping) {
    const best = bestReps(top);
    const t = build((s, i) => ({
      weight: s.weight,
      unit: s.unit,
      reps: i === 0 ? best + 1 : s.reps!,
    }));
    return {
      ...t,
      line: `Aim for ${best + 1} on your first ${weighted && workingSets(last).length > top.length ? 'top set' : 'set'}, up from ${best}.`,
      explanation: {
        claim: `Aim for ${best + 1} on your first top set`,
        looked: [
          ...slipping.sessions.map((s) => ({
            label: shortDate(s.date, now),
            value: setsLabel(topSets(s)),
          })),
          { label: 'Usual best', value: `${formatWeight(slipping.usual)} reps` },
        ],
        how: 'Keep the weight and win back one rep.',
        caveat: 'Tired days can look like slipping.',
      },
    };
  }

  // 3. Top of the range on every top set (or Light twice in a row): add weight.
  const reachedTop = top.every((s) => s.reps! >= p.repMax);
  if (weighted && p.rule === 'double' && (reachedTop || lightTwice)) {
    const t = build((s) => ({
      weight: s.weight! + step,
      unit: s.unit,
      reps: reachedTop ? p.repMin : Math.min(s.reps!, p.repMax),
    }));
    const why = reachedTop
      ? `You hit ${p.repMax} on every top set.`
      : 'You rated it Light twice in a row.';
    return {
      ...t,
      line: `Go up to ${t.short}. ${why}`,
      explanation: {
        claim: `Go up to ${t.short}`,
        looked,
        how: reachedTop
          ? `You hit ${p.repMax} on every top set, so add ${formatWeight(p.increment)} ${p.incrementUnit} and restart at ${p.repMin}.`
          : `Two Light ratings in a row mean you can add ${formatWeight(p.increment)} ${p.incrementUnit}.`,
        caveat: 'That’s a big jump on small lifts. Stay put if it’s too much.',
      },
    };
  }

  // 4. Otherwise: one more rep on each top set.
  const capped = weighted && p.rule === 'double';
  const more = (reps: number) => (capped && reps >= p.repMax ? reps : reps + 1);
  const t = build((s) => ({ weight: s.weight, unit: s.unit, reps: more(s.reps!) }));
  const allTime = Math.max(
    ...sessions.flatMap((s) =>
      workingSets(s)
        .filter((x) => Math.abs(lbOf(x) - lbOf(first)) < 0.05)
        .map((x) => x.reps!),
    ),
  );
  const goal = Math.max(...top.map((s) => more(s.reps!)));
  const firstMoves = more(first.reps!) > first.reps!;
  return {
    ...t,
    line: firstMoves
      ? `Try ${t.short}, up 1 rep from ${when}.`
      : `Hold ${t.short} and add a rep to your other sets.`,
    explanation: {
      claim: `Try ${setsLabel(top.map((s) => ({ ...s, reps: more(s.reps!) })))}`,
      looked: [
        ...looked,
        ...(goal > allTime
          ? [{ label: h.focus ? `Most, ${h.focus}` : 'Most ever', value: `${allTime} reps` }]
          : []),
      ],
      how: capped
        ? `Add a rep until every top set hits ${p.repMax}, then add ${formatWeight(p.increment)} ${p.incrementUnit}.`
        : 'Add a rep to each set and keep the weight.',
      caveat:
        effort == null
          ? 'Assumes your last set was till failure. If not, aim higher.'
          : effort === 'light'
            ? 'You rated it Light, so this may be too easy.'
            : 'You can’t add a rep forever. Matching last time is fine.',
    },
  };
}

// ─── One focus at a time ────────────────────────────────────────────────────

export type FocusGuide = {
  /** The sets from the last session with this focus. */
  previous: LoggedSet[];
  /** The best session with this focus. */
  best: BestDay | null;
  target: Target | null;
};

/** Everything a workout card suggests for one focus, from that focus's sessions only. */
export function focusGuide(
  h: ExerciseHistory,
  plan: Plan | null,
  focus: Focus,
  now: Date,
): FocusGuide {
  const own = historyFor(h, focus);
  return {
    previous: lastSets(own),
    best: bestDay(own, now),
    target: nextTarget(own, plan, now, h.sessions.at(-1)?.date),
  };
}

// ─── Gray placeholders ──────────────────────────────────────────────────────

export type PlaceholderSet = { weight: number | null; unit: WeightUnit; reps: number | null };

/** The past set to show in one row, in that row's unit. Extra rows repeat the last one. */
export function placeholderForRow(
  sets: PlaceholderSet[],
  index: number,
  unit: WeightUnit,
): PlaceholderSet | null {
  const s = sets[index] ?? sets[sets.length - 1];
  if (!s) return null;
  return s.weight == null || s.unit === unit
    ? s
    : { ...s, unit, weight: convert(s.weight, s.unit, unit) };
}
