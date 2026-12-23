import {
  bestDay,
  buildHistories,
  currentMax,
  daysBetween,
  estimateOneRepMax,
  historyFor,
  inferFocus,
  lastFocus,
  lastSets,
  personalRecords,
  recordTags,
  setsLabel,
  topSets,
  type HistoryRow,
} from './training';
import { history, NOW } from './testing/history';

// Bench sessions from the real log that the design mockups were based on.
const bench = history('Bench Press', [
  ['2026-06-29', '155x5 155x5 155x5'],
  ['2026-07-21', '155x5 155x5 155x5'],
  ['2026-11-18', '155x3 155x3 155x5 155x5'],
  ['2026-12-09', '185x3 185x3 185x3'],
  ['2026-12-15', '135x5 135x8 155x6 155x5'],
]);

describe('estimateOneRepMax', () => {
  it('uses Brzycki', () => {
    expect(estimateOneRepMax(190, 8)).toBeCloseTo(235.9, 1);
    expect(estimateOneRepMax(185, 1)).toBe(185);
  });
  it('gives nothing outside 1–12 reps, or without weight', () => {
    expect(estimateOneRepMax(100, 0)).toBeNull();
    expect(estimateOneRepMax(100, 13)).toBeNull();
    expect(estimateOneRepMax(null, 8)).toBeNull();
    expect(estimateOneRepMax(0, 8)).toBeNull();
  });
});

describe('daysBetween', () => {
  it('counts calendar days, not 24-hour periods', () => {
    expect(daysBetween(new Date(2026, 11, 22, 23), new Date(2026, 11, 23, 1))).toBe(1);
    expect(daysBetween(new Date(2026, 11, 23, 1), new Date(2026, 11, 23, 23))).toBe(0);
  });
});

describe('buildHistories', () => {
  const row = (patch: Partial<HistoryRow>): HistoryRow => ({
    workoutId: 1,
    exerciseOrder: 0,
    startedAt: NOW,
    exerciseId: 1,
    exerciseName: 'Pull Up',
    equipment: 'bodyweight',
    category: null,
    weight: null,
    unit: 'lb',
    reps: 8,
    isWarmup: false,
    effort: null,
    focus: null,
    ...patch,
  });

  it('groups rows by exercise, then workout', () => {
    const result = buildHistories([
      row({}),
      row({ exerciseId: 2, exerciseName: 'Row' }),
      row({ reps: 6 }),
      row({ workoutId: 2 }),
    ]);
    expect(result.map((h) => h.name)).toEqual(['Pull Up', 'Row']);
    expect(result[0].sessions.map((s) => s.sets.length)).toEqual([2, 1]);
  });
  it('treats 0 lb as no weight', () => {
    expect(buildHistories([row({ weight: 0 })])[0].sessions[0].sets[0].weight).toBeNull();
  });
  it('keeps the saved focus, even when the reps look like the other one', () => {
    const [h] = buildHistories([
      row({ weight: 135, reps: 10, focus: 'strength' }),
      // A set added to that card without a focus follows it.
      row({ weight: 135, reps: 9 }),
    ]);
    expect(h.sessions[0].sets.map((s) => s.focus)).toEqual(['strength', 'strength']);
  });
  it('splits a workout with the same exercise twice, saved or guessed', () => {
    for (const focus of ['strength', null] as const) {
      const [h] = buildHistories([
        row({ weight: 185, reps: 3, focus }),
        row({ weight: 135, reps: 10, exerciseOrder: 2 }),
      ]);
      expect(lastSets(historyFor(h, 'strength')).map((s) => s.weight)).toEqual([185]);
      expect(lastSets(historyFor(h, 'hypertrophy')).map((s) => s.weight)).toEqual([135]);
    }
  });
});

describe('focus', () => {
  const guess = (sets: string, equipment?: 'bodyweight') =>
    inferFocus(history('Bench Press', [['2026-12-15', sets]], equipment).sessions[0].sets);
  it('guesses from the best reps at the top weight', () => {
    expect(guess('w135x10 185x3 185x5')).toBe('strength');
    expect(guess('135x10 185x3')).toBe('strength');
    expect(guess('185x5 185x6')).toBe('hypertrophy');
    expect(guess('x12 x8', 'bodyweight')).toBe('hypertrophy');
  });
  it('falls back to hypertrophy when no reps were done', () => {
    expect(guess('225x0')).toBe('hypertrophy');
    expect(inferFocus([])).toBe('hypertrophy');
  });
  it('gives each focus its own last session', () => {
    const h = history('Bench Press', [
      ['2026-12-09', 'w95x5 185x3 185x3'],
      ['2026-12-15', '155x8 155x7'],
    ]);
    expect(lastFocus(h)).toBe('hypertrophy');
    expect(setsLabel(lastSets(historyFor(h, 'strength')))).toBe('185 × 3, 3');
    expect(setsLabel(lastSets(historyFor(h, 'hypertrophy')))).toBe('155 × 8, 7');
  });
  it('has nothing for an exercise never done that way', () => {
    const h = history('Bench Press', [['2026-12-15', '155x8']]);
    expect(lastSets(historyFor(h, 'strength'))).toEqual([]);
    expect(lastFocus(history('New Lift', []))).toBeNull();
  });
});

describe('sets', () => {
  it('finds the top sets and ignores misses and warm-ups', () => {
    const [session] = history('Squat', [['2026-12-01', 'w225x5 135x5 185x3 185x2 205x0']]).sessions;
    expect(setsLabel(topSets(session))).toBe('185 × 3, 2');
  });
  it('labels bodyweight sets as reps', () => {
    const [session] = history('Pull Up', [['2026-12-01', 'x8 x6']], 'bodyweight').sessions;
    expect(setsLabel(session.sets)).toBe('8, 6 reps');
  });
});

describe('currentMax', () => {
  it('uses the best recent set, not the latest one', () => {
    const max = currentMax(bench, NOW)!;
    expect(max.value).toBe(196);
    expect(max.low).toBeLessThan(196);
    expect(max.high).toBeGreaterThan(196);
  });
  it('never raises confidence for a skipped rating, and does for a real one', () => {
    expect(currentMax(bench, NOW)!.confidence).toBe('medium');
    const looked = currentMax(bench, NOW)!.explanation.looked;
    expect(looked.find((r) => r.label === 'Medium confidence')!.value).toContain('not rated');

    const steady: [string, string][] = [
      ['2026-11-20', '180x5'],
      ['2026-11-30', '180x5'],
      ['2026-12-10', '185x5'],
      ['2026-12-20', '185x5'],
    ];
    const rated = history('Bench Press', steady, 'barbell', { '2026-12-20': 'till_failure' });
    const light = history('Bench Press', steady, 'barbell', { '2026-12-20': 'light' });
    expect(currentMax(rated, NOW)!.confidence).toBe('high');
    expect(currentMax(light, NOW)!.explanation.caveat).toMatch(/rated that day Light/);
  });
  it('falls back to the last session with low confidence when nothing is recent', () => {
    const old = history('Squat', [
      ['2025-01-05', '315x5'],
      ['2026-09-09', '135x5'],
    ]);
    expect(currentMax(old, NOW)).toMatchObject({ value: 152, confidence: 'low' });
  });
  it('has no 1RM for bodyweight or power lifts', () => {
    expect(currentMax(history('Pull Up', [['2026-12-01', 'x8']], 'bodyweight'), NOW)).toBeNull();
    expect(currentMax(history('Power Cleans', [['2026-12-01', '185x3']]), NOW)).toBeNull();
  });
});

describe('personalRecords', () => {
  it('finds bests and when they were last matched', () => {
    const r = personalRecords(
      history('Bench Press', [
        ['2025-10-10', '185x3'],
        ['2026-12-09', '185x3'],
        ['2026-12-15', '155x6'],
      ]),
    );
    expect(Math.round(r.estimate!.value)).toBe(196);
    expect(r.estimate).toMatchObject({ matched: true, date: new Date(2026, 11, 9, 12) });
    expect(setsLabel([r.heaviest!.set])).toBe('185 × 3');
    expect(r.repsAt.get('155.0')?.reps).toBe(6);
  });
  it('counts more reps at the same weight as heavier', () => {
    const r = personalRecords(
      history('Low Pull', [
        ['2026-12-01', '100x8'],
        ['2026-12-06', '100x10'],
        ['2026-12-22', '100x9'],
      ]),
    );
    expect(setsLabel([r.heaviest!.set])).toBe('100 × 10');
    expect(r.heaviest!.matched).toBe(false);
  });
  it('does not count a missed lift', () => {
    const r = personalRecords(history('Power Cleans', [['2026-07-23', '205x1 225x0']]));
    expect(setsLabel([r.heaviest!.set])).toBe('205 × 1');
  });
});

describe('recordTags', () => {
  const records = personalRecords(bench);
  it('tags a rep best at a weight, once', () => {
    expect(
      recordTags(bench, records, [
        { weightLb: 155, reps: 7 },
        { weightLb: 155, reps: 7 },
        { weightLb: 155, reps: 6 },
      ]),
    ).toEqual(['Best at 155', null, null]);
  });
  it('tags a new best 1RM, and stays quiet with no history', () => {
    expect(recordTags(bench, records, [{ weightLb: 190, reps: 3 }])).toEqual(['Best est. 1RM']);
    const none = history('New Lift', []);
    expect(recordTags(none, personalRecords(none), [{ weightLb: 50, reps: 5 }])).toEqual([null]);
  });
});

describe('bestDay', () => {
  const sets = (h: Parameters<typeof bestDay>[0]) =>
    bestDay(h, NOW)?.sets.map((s) => `${s.weight ?? ''}x${s.reps}`);
  it('picks the session with the highest estimated 1RM, without warm-ups', () => {
    expect(
      sets(
        history('Bench Press', [
          ['2026-12-09', 'w95x5 185x3 185x3'],
          ['2026-12-15', '155x6 155x5'],
        ]),
      ),
    ).toEqual(['185x3', '185x3']);
  });
  it('breaks ties by volume, then by date', () => {
    const h = history('Bench Press', [
      ['2026-10-01', '185x3 185x3'],
      ['2026-10-08', '185x3 185x3'],
      ['2026-10-15', '185x3'],
    ]);
    expect(bestDay(h, NOW)!.session.workoutId).toBe(2);
  });
  it('uses reps for bodyweight and the heaviest set for power lifts', () => {
    expect(
      sets(
        history(
          'Pull Up',
          [
            ['2026-12-01', 'x12 x8'],
            ['2026-12-08', 'x10 x10'],
          ],
          'bodyweight',
        ),
      ),
    ).toEqual(['x12', 'x8']);
    expect(
      sets(
        history('Power Cleans', [
          ['2026-12-01', '185x1'],
          ['2026-12-08', '165x5'],
        ]),
      ),
    ).toEqual(['185x1']);
  });
  it('is null without a finished rep', () => {
    expect(bestDay(history('Bench Press', []), NOW)).toBeNull();
    expect(bestDay(history('Bench Press', [['2026-12-15', '225x0']]), NOW)).toBeNull();
  });
});
