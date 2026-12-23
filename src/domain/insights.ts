// Notices things in the workout log: plateaus, slipping reps, new bests.
// Pure functions; tested in insights.test.ts. Every insight carries an
// Explanation, which the info icon shows.
import { formatWeight } from './format';
import { bestReps, repsSlipping } from './progression';
import {
  daysBetween,
  estimateOneRepMax,
  hasOneRepMax,
  isPowerLift,
  lbOf,
  MAX_FORMULA_REPS,
  median,
  recentSessions,
  sessionEffort,
  setsLabel,
  shortDate,
  topSets,
  typicalChange,
  usualOf,
  WINDOW_DAYS,
  workingSets,
  type ExerciseHistory,
  type Explanation,
  type LoggedSet,
  type Session,
} from './training';

// ─── Which exercises may be nudged ──────────────────────────────────────────

const ACTIVE_SESSIONS = 3;
const ACTIVE_LAST_DAYS = 21;

/**
 * Nudges are only for exercises done consistently lately: 3+ sessions in the
 * last 6 weeks, one of them in the last 3. Anything dropped goes quiet.
 */
export function isActive(h: ExerciseHistory, now: Date): boolean {
  const recent = recentSessions(h, now).filter((s) => workingSets(s).length > 0);
  const last = recent[recent.length - 1];
  return (
    recent.length >= ACTIVE_SESSIONS &&
    last != null &&
    daysBetween(last.date, now) <= ACTIVE_LAST_DAYS
  );
}

// ─── Trend ──────────────────────────────────────────────────────────────────

export type TrendKind = 'progressing' | 'plateaued' | 'declining' | 'too_soon' | 'untracked';

export type Trend = {
  kind: TrendKind;
  title: string;
  detail: string;
  explanation: Explanation | null;
};

const TREND_SESSIONS = 4;
const TREND_SPAN_DAYS = 14;
/** A gain this small or smaller is a plateau. */
const PLATEAU_GAIN = 0.01;

/**
 * One number for a session: estimated 1RM in lb, or best reps for bodyweight.
 * A set over 12 reps counts as 12: that's the least it proves. Ignoring it
 * would make 20 × 9 look like a best right after 20 × 15.
 */
function score(
  h: ExerciseHistory,
  s: Session,
): { value: number; set: LoggedSet; capped: boolean } | null {
  const weighted = hasOneRepMax(h);
  let best: { value: number; set: LoggedSet; capped: boolean } | null = null;
  for (const set of workingSets(s)) {
    if (!weighted && lbOf(set) > 0) continue;
    const value = weighted
      ? estimateOneRepMax(lbOf(set), Math.min(set.reps!, MAX_FORMULA_REPS))
      : set.reps!;
    if (value != null && (!best || value > best.value)) {
      best = { value, set, capped: weighted && set.reps! > MAX_FORMULA_REPS };
    }
  }
  return best;
}

/** Newer half vs. older half of the last 6 weeks. Light days are left out. */
export function trend(h: ExerciseHistory, now: Date): Trend {
  if (isPowerLift(h)) {
    return {
      kind: 'untracked',
      title: 'No trend for power lifts',
      detail: 'Technique decides these more than reps do',
      explanation: null,
    };
  }
  const unit = hasOneRepMax(h) ? 'lb' : 'reps';
  const scored = recentSessions(h, now).flatMap((session) => {
    const scored = score(h, session);
    return scored ? [{ session, ...scored }] : [];
  });
  const best = Math.max(0, ...scored.map((s) => s.value));
  const isLight = (s: (typeof scored)[number]) =>
    sessionEffort(s.session) === 'light' || s.value < best * 0.8;
  const used = scored.filter((s) => !isLight(s));
  const skipped = scored.length - used.length;
  const lightDays = skipped > 0 ? [{ label: 'Light days skipped', value: String(skipped) }] : [];

  const last = h.sessions[h.sessions.length - 1];
  if (scored.length === 0) {
    return {
      kind: 'too_soon',
      title: 'Nothing recent to compare',
      detail: last ? `Last done ${shortDate(last.date, now)}` : 'Not done yet',
      explanation: null,
    };
  }

  const span = used.length
    ? daysBetween(used[0].session.date, used[used.length - 1].session.date)
    : 0;
  if (used.length < TREND_SESSIONS || span < TREND_SPAN_DAYS) {
    const enough = used.length >= TREND_SESSIONS;
    return {
      kind: 'too_soon',
      title: 'Too soon to call a trend',
      detail: enough
        ? `Needs sessions spread over ${TREND_SPAN_DAYS} days`
        : `${used.length} of the ${TREND_SESSIONS} recent sessions it needs`,
      explanation: {
        claim: 'Not enough recent sessions to compare',
        looked: [
          { label: 'Sessions in 6 weeks', value: `${used.length} of ${TREND_SESSIONS}` },
          { label: 'Spread over', value: `${span} of ${TREND_SPAN_DAYS} days` },
          ...lightDays,
        ],
        how: 'A trend compares newer sessions with older ones.',
        caveat: 'With too few, one good day looks like progress.',
      },
    };
  }

  const half = Math.floor(used.length / 2);
  const older = Math.max(...used.slice(0, half).map((s) => s.value));
  const newer = Math.max(...used.slice(half).map((s) => s.value));
  const change = newer / older - 1;
  const noise = Math.max(0.05, typicalChange(h).change);
  const kind: TrendKind =
    change > PLATEAU_GAIN ? 'progressing' : change < -noise ? 'declining' : 'plateaued';
  const percent = `${change >= 0 ? '+' : '−'}${Math.abs(change * 100).toFixed(1)}%`;
  const title = {
    progressing: 'Progressing',
    plateaued: 'Plateaued',
    declining: 'Below your recent best',
  }[kind];

  return {
    kind,
    title,
    detail: `${Math.round(older)} → ${Math.round(newer)} ${unit} over 6 weeks`,
    explanation: {
      claim: {
        progressing: 'You’re getting stronger',
        plateaued: 'No real change in 6 weeks',
        declining: 'Lower than a few weeks ago',
      }[kind],
      looked: [
        { label: `First ${half} sessions, best`, value: `${Math.round(older)} ${unit}` },
        { label: `Last ${used.length - half}, best`, value: `${Math.round(newer)} ${unit}` },
        { label: 'Change', value: percent },
        ...lightDays,
      ],
      how: {
        progressing: 'Going up more than 1% counts as progress.',
        plateaued: 'Gaining 1% or less counts as a plateau.',
        declining: `Dropping more than ${Math.round(noise * 100)}% counts as lower.`,
      }[kind],
      caveat: hasOneRepMax(h)
        ? 'Sets over 12 reps only count as 12.'
        : 'Added weight isn’t counted, only bodyweight reps.',
    },
  };
}

/** The most likely reason for a plateau, and one thing to try. */
export function diagnosePlateau(h: ExerciseHistory, now: Date): { cause: string; fix: string } {
  const recent = recentSessions(h, now).filter((s) => workingSets(s).length > 0);
  const before = recentSessions(h, now, WINDOW_DAYS * 2).filter(
    (s) => daysBetween(s.date, now) >= WINDOW_DAYS && workingSets(s).length > 0,
  );
  if (
    recent.slice(-2).length === 2 &&
    recent.slice(-2).every((s) => sessionEffort(s) === 'light')
  ) {
    return {
      cause: 'You rated your last two sessions Light.',
      fix: 'Take your last set closer to failure.',
    };
  }
  if (recent.length < before.length * 0.7) {
    return {
      cause: `You did it ${recent.length} times in the last 6 weeks, down from ${before.length}.`,
      fix: 'Try fitting it in more often.',
    };
  }
  const setCount = (list: Session[]) => median(list.map((s) => workingSets(s).length));
  if (before.length >= 3 && setCount(recent) <= setCount(before) - 1) {
    return {
      cause: `You’re doing about ${setCount(recent)} sets a session, down from ${setCount(before)}.`,
      fix: 'Try adding a set back.',
    };
  }
  const drops = recent.flatMap((s) => {
    const top = topSets(s);
    return top.length >= 3 ? [top[top.length - 1].reps! / top[0].reps!] : [];
  });
  if (drops.length >= 2 && median(drops) <= 0.7) {
    return {
      cause: 'Your reps fall quickly from the first set to the last.',
      fix: 'Try resting longer between sets.',
    };
  }
  const weights = recent.map((s) => lbOf(topSets(s)[0]));
  if (weights[0] > 0 && weights.every((w) => Math.abs(w - weights[0]) < 0.05)) {
    return {
      cause: `Every session topped out at ${formatWeight(weights[0])} lb.`,
      fix: 'Try a little more weight for fewer reps.',
    };
  }
  return {
    cause: 'Nothing in your log clearly explains it.',
    fix: 'Try one easier week, then build back up.',
  };
}

// ─── Insights ───────────────────────────────────────────────────────────────

export type InsightKind =
  'slipping' | 'plateau' | 'repeat' | 'fading' | 'new_best' | 'momentum' | 'milestone';

export type Insight = {
  /** Changes when there's new data, so a hidden insight can come back. */
  key: string;
  kind: InsightKind;
  tone: 'nudge' | 'win';
  exerciseId?: number;
  exerciseName?: string;
  title: string;
  detail: string;
  /** Reps per session, drawn as bars. */
  bars?: { label: string; reps: number }[];
  /** What to do about it. */
  next?: string;
  explanation: Explanation;
};

type Found = Insight & { date: Date; strength: number };

/** Whether the last session was below the usual level before it (true if that's unknown). */
function belowUsual(h: ExerciseHistory, now: Date): boolean {
  const earlier = h.sessions.filter((s) => daysBetween(s.date, now) >= WINDOW_DAYS);
  const usual = usualOf(earlier.flatMap((s) => score(h, s)?.value ?? []));
  const latest = h.sessions.flatMap((s) => score(h, s)?.value ?? []).at(-1);
  return usual == null || latest == null || latest < usual;
}

/** The most useful nudge for one exercise, or null. */
export function exerciseNudge(h: ExerciseHistory, now: Date): Found | null {
  if (isPowerLift(h) || !isActive(h, now)) return null;
  const sessions = h.sessions.filter((s) => workingSets(s).length > 0);
  const last = sessions[sessions.length - 1];
  const base = {
    tone: 'nudge' as const,
    exerciseId: h.id,
    exerciseName: h.name,
    date: last.date,
    strength: 0,
  };
  const key = (kind: InsightKind) => `${kind}:${h.id}:${last.workoutId}`;
  const top = topSets(last);
  const lb = lbOf(top[0]);
  const at = lb > 0 ? ` at ${formatWeight(top[0].weight!)} ${top[0].unit}` : '';

  const slipping = repsSlipping(sessions);
  if (slipping) {
    const { reps } = slipping;
    const usual = formatWeight(slipping.usual);
    return {
      ...base,
      key: key('slipping'),
      kind: 'slipping',
      title: `Reps slipping${at}`,
      detail: `${reps.join(' → ')} reps over your last 3 sessions, below your usual ${usual}`,
      bars: slipping.sessions.map((s, i) => ({ label: shortDate(s.date, now), reps: reps[i] })),
      next: `You usually get ${usual}. ${lb > 0 ? `Next time, stay${at} and aim` : 'Next time, aim'} for ${reps[2] + 1}.`,
      explanation: {
        claim: `Reps slipping${at}`,
        looked: [
          ...slipping.sessions.map((s) => ({
            label: shortDate(s.date, now),
            value: setsLabel(topSets(s)),
          })),
          { label: 'Usual best', value: `${usual} reps` },
        ],
        how: 'Shows when reps drop twice, ending below your usual.',
        caveat: 'Poor sleep or stricter form can cause this.',
      },
    };
  }

  const t = trend(h, now);
  // Below a recent best but still at the usual level is just coming down from a good day.
  const backToUsual = t.kind === 'declining' && !belowUsual(h, now);
  if ((t.kind === 'plateaued' || t.kind === 'declining') && t.explanation && !backToUsual) {
    const { cause, fix } = diagnosePlateau(h, now);
    return {
      ...base,
      key: key('plateau'),
      kind: 'plateau',
      title: t.title,
      detail: `${t.detail}. ${cause}`,
      next: fix,
      explanation: t.explanation,
    };
  }

  const lastThree = sessions.slice(-3);
  const tops = lastThree.map(topSets);
  const reps = tops.map(bestReps);
  if (
    lastThree.length === 3 &&
    tops.every((x, i) => Math.abs(lbOf(x[0]) - lb) < 0.05 && reps[i] === reps[0])
  ) {
    const what = lb > 0 ? setsLabel([{ ...top[0], reps: reps[0] }]) : `${reps[0]} reps`;
    return {
      ...base,
      key: key('repeat'),
      kind: 'repeat',
      title: `${what}, three times in a row`,
      detail: 'Same top set in your last 3 sessions',
      next: `Try for ${reps[0] + 1} next time.`,
      explanation: {
        claim: 'Same top set 3 sessions in a row',
        looked: lastThree.map((s, i) => ({
          label: shortDate(s.date, now),
          value: setsLabel(tops[i]),
        })),
        how: 'Not a plateau yet, just a cue to push for one more rep.',
        caveat: 'Ignore this if you’re repeating it on purpose.',
      },
    };
  }

  const drop = top.length >= 3 ? top[top.length - 1].reps! / top[0].reps! : 1;
  if (drop <= 0.7) {
    return {
      ...base,
      key: key('fading'),
      kind: 'fading',
      title: 'Reps dropping fast between sets',
      detail: `${setsLabel(top)} on ${shortDate(last.date, now)}`,
      next: 'Try resting longer between sets.',
      explanation: {
        claim: `Reps fell from ${top[0].reps} to ${top[top.length - 1].reps} in one session`,
        looked: [
          { label: shortDate(last.date, now), value: setsLabel(top) },
          {
            label: 'Last set ÷ first',
            value: `${top[top.length - 1].reps} ÷ ${top[0].reps} = ${Math.round(drop * 100)}%`,
          },
        ],
        how: 'Shows at 70% or less, over 3 or more sets.',
        caveat: 'This is normal if you take every set to failure.',
      },
    };
  }
  return null;
}

const NEW_BEST_DAYS = 21;

/** A new best estimated 1RM (or most reps, for bodyweight) in the last 3 weeks. */
export function newBest(h: ExerciseHistory, now: Date): Found | null {
  if (isPowerLift(h)) return null;
  const scored = h.sessions.flatMap((session) => {
    const scored = score(h, session);
    return scored ? [{ session, ...scored }] : [];
  });
  // Walk forward so a best is only compared with what came before it.
  let best = scored[0];
  type Scored = (typeof scored)[number];
  let found = null as { now: Scored; before: Scored } | null;
  for (let i = 1; i < scored.length; i++) {
    const s = scored[i];
    if (s.value <= best.value + 0.01) continue;
    const recent = daysBetween(s.session.date, now) < NEW_BEST_DAYS;
    // Skip tiny gains, and estimates from sets the formula doesn't fit.
    if (i >= 3 && recent && !s.capped && s.value > best.value + 0.5) {
      found = { now: s, before: found?.before ?? best };
    }
    best = s;
  }
  if (!found) return null;
  const { session, value, set } = found.now;
  const previous = found.before;
  const before = previous.value;
  const weighted = hasOneRepMax(h);
  const what = weighted ? setsLabel([set]) : `${value} reps`;
  const previousSet = weighted ? setsLabel([previous.set]) : `${before} reps`;
  return {
    key: `new_best:${h.id}:${session.workoutId}`,
    kind: 'new_best',
    tone: 'win',
    exerciseId: h.id,
    exerciseName: h.name,
    date: session.date,
    strength: value / before - 1,
    title: `New best on ${h.name}`,
    detail: weighted
      ? `${what}, about a ${Math.round(value)} lb max. Was ${Math.round(before)}.`
      : `${what}. Was ${before}.`,
    explanation: {
      claim: weighted ? 'Your highest estimated 1RM so far' : 'Your most reps so far',
      looked: [
        {
          label: shortDate(session.date, now),
          value: weighted ? `${what} → ${Math.round(value)} lb` : what,
        },
        {
          label: `Before, ${shortDate(previous.session.date, now)}`,
          value: weighted ? `${previousSet} → ${Math.round(before)} lb` : previousSet,
        },
        ...(weighted
          ? [
              {
                label: 'Formula',
                value: `${formatWeight(lbOf(set))} × 36 ÷ (37 − ${set.reps}) = ${Math.round(value)}`,
              },
            ]
          : []),
      ],
      how: 'Beats every earlier session. Shown for 3 weeks.',
      caveat: weighted
        ? set.reps! > 8
          ? 'The 1RM is rough, since the formula weakens at high reps.'
          : 'The 1RM is an estimate, not a lift you’ve done.'
        : 'Strict and loose reps count the same.',
    },
  };
}

function momentum(dates: Date[], now: Date): Insight | null {
  const count = (from: number, to: number) =>
    dates.filter((d) => {
      const ago = daysBetween(d, now);
      return ago >= from && ago < to;
    }).length;
  const [current, before] = [count(0, 28), count(28, 56)];
  if (before === 0 || current - before < 3) return null;
  return {
    key: 'momentum',
    kind: 'momentum',
    tone: 'win',
    title: `${current} workouts in 4 weeks`,
    detail: `Up from ${before} in the 4 weeks before`,
    explanation: {
      claim: `${current - before} more workouts than the 4 weeks before`,
      looked: [
        { label: 'Last 28 days', value: String(current) },
        { label: '28 days before', value: String(before) },
      ],
      how: 'Shows when you did at least 3 more.',
      caveat: 'Short sessions count the same as long ones.',
    },
  };
}

function milestone(total: number): Insight | null {
  const step = total < 100 ? 25 : 100;
  const next = Math.ceil(total / step) * step;
  const left = next - total;
  if (total === 0 || left > 5) return null;
  return {
    key: `milestone:${next}:${left === 0 ? 'hit' : 'near'}`,
    kind: 'milestone',
    tone: 'win',
    title: left === 0 ? `${total} workouts logged` : `${left} to go until workout ${next}`,
    detail: left === 0 ? 'That’s a milestone' : `You’ve logged ${total}`,
    explanation: {
      claim: left === 0 ? `You’ve logged ${total} workouts` : `You’re ${left} away from ${next}`,
      looked: [{ label: 'Finished workouts', value: String(total) }],
      how: `Shows within 5 workouts of the next ${step}.`,
      caveat: 'Only counts workouts in this app, including imports.',
    },
  };
}

const NUDGE_ORDER: InsightKind[] = ['slipping', 'plateau', 'repeat', 'fading'];

export type HiddenInsights = {
  /** Insight key → when it was hidden (ms). */
  keys: Record<string, number>;
  /** Exercises that never get nudges. */
  mutedExercises: number[];
};

const HIDE_DAYS = 14;

/** What the homepage shows: one main insight and up to two smaller ones. */
export function homeInsights(
  histories: ExerciseHistory[],
  workoutDates: Date[],
  now: Date,
  hidden: HiddenInsights = { keys: {}, mutedExercises: [] },
): { main: Insight | null; others: Insight[] } {
  const visible = (i: Insight | null): i is Insight =>
    i != null &&
    !(hidden.keys[i.key] && daysBetween(new Date(hidden.keys[i.key]), now) < HIDE_DAYS);

  const nudges = histories
    .filter((h) => !hidden.mutedExercises.includes(h.id))
    .map((h) => exerciseNudge(h, now))
    .filter((i): i is Found => visible(i))
    .sort((a, b) => NUDGE_ORDER.indexOf(a.kind) - NUDGE_ORDER.indexOf(b.kind) || +b.date - +a.date);
  const bests = histories
    .map((h) => newBest(h, now))
    .filter((i): i is Found => visible(i))
    .sort((a, b) => b.strength - a.strength);
  // One of each kind of win before a second new best.
  const wins: Insight[] = [
    ...bests.slice(0, 1),
    ...[momentum(workoutDates, now), milestone(workoutDates.length)].filter(visible),
    ...bests.slice(1),
  ];

  const main = nudges[0] ?? wins[0] ?? null;
  const rest = [...wins, ...nudges].filter((i) => i !== main);
  return { main, others: rest.slice(0, 2) };
}
