import {
  defaultFocus,
  doneTime,
  focusGuide,
  isWeightOptional,
  isWeightOptionalFor,
  nextTarget,
  placeholderForRow,
  setEntry,
  type Plan,
} from './progression';
import { history, NOW } from './testing/history';

const plan: Plan = { repMin: 5, repMax: 8, increment: 5, incrementUnit: 'lb', rule: 'double' };
const texts = (t: ReturnType<typeof nextTarget>) => t!.sets.map((s) => `${s.weight}x${s.reps}`);

describe('setEntry', () => {
  it('is done only with both numbers', () => {
    expect(setEntry('155', '6', false)).toBe('done');
    expect(setEntry('155', '', false)).toBe('needs_reps');
    expect(setEntry('', '6', false)).toBe('needs_weight');
    expect(setEntry('', '', false)).toBe('empty');
    expect(setEntry(' ', ' ', false)).toBe('empty');
  });
  it('counts 0 reps as a logged miss', () => {
    expect(setEntry('225', '0', false)).toBe('done');
  });
  it('needs only reps for bodyweight, but not a bad weight', () => {
    expect(setEntry('', '8', true)).toBe('done');
    expect(setEntry('25', '8', true)).toBe('done');
    expect(setEntry('25', '', true)).toBe('needs_reps');
    expect(setEntry('2.5.5', '8', true)).toBe('needs_weight');
  });
});

describe('doneTime', () => {
  const at = (seconds: number) => new Date(+NOW + seconds * 1000);
  const none = { completedAt: null, undone: null };

  it('stamps a set when it becomes done, and keeps that time', () => {
    expect(doneTime(none, 'needs_reps', at(0))).toEqual(none);
    const done = doneTime(none, 'done', at(1));
    expect(done.completedAt).toEqual(at(1));
    // The second digit of "12".
    expect(doneTime(done, 'done', at(2)).completedAt).toEqual(at(1));
  });
  it('keeps the time when a number is retyped, but not when it is redone later', () => {
    const cleared = doneTime({ completedAt: at(0), undone: null }, 'needs_reps', at(100));
    expect(cleared.completedAt).toBeNull();
    // Another keystroke while it's still unfinished doesn't lose it.
    const typing = doneTime(cleared, 'needs_reps', at(103));
    expect(doneTime(typing, 'done', at(105)).completedAt).toEqual(at(0));
    expect(doneTime(typing, 'done', at(160)).completedAt).toEqual(at(160));
  });
});

describe('isWeightOptional', () => {
  it('covers bodyweight equipment and exercises logged without weight', () => {
    expect(isWeightOptional('bodyweight', [])).toBe(true);
    expect(isWeightOptional('machine', [{ weight: null }, { weight: 0 }])).toBe(true);
    expect(isWeightOptional('machine', [{ weight: null }, { weight: 20 }])).toBe(false);
    expect(isWeightOptional('barbell', [])).toBe(false);
  });
});

describe('nextTarget', () => {
  it('adds a rep to the top sets and leaves lead-up sets alone', () => {
    const t = nextTarget(
      history('Bench Press', [['2026-12-15', '135x5 135x8 155x6 155x5']]),
      plan,
      NOW,
    );
    expect(texts(t)).toEqual(['135x5', '135x8', '155x7', '155x6']);
    expect(t!.line).toBe('Try 155 × 7, up 1 rep from Dec 15.');
  });
  it('adds weight once every top set reaches the top of the range', () => {
    const t = nextTarget(history('Bench Press', [['2026-12-15', '155x8 155x8']]), plan, NOW);
    expect(texts(t)).toEqual(['160x5', '160x5']);
    expect(t!.line).toContain('You hit 8 on every top set');
  });
  it('keeps the weight when only some sets reach it', () => {
    const t = nextTarget(history('Bench Press', [['2026-12-15', '155x8 155x7']]), plan, NOW);
    expect(texts(t)).toEqual(['155x8', '155x8']);
  });
  it('adds weight after two Light ratings in a row, not one', () => {
    const sessions: [string, string][] = [
      ['2026-12-10', '155x6'],
      ['2026-12-15', '155x6'],
    ];
    const twice = history('Bench Press', sessions, 'barbell', {
      '2026-12-10': 'light',
      '2026-12-15': 'light',
    });
    const once = history('Bench Press', sessions, 'barbell', { '2026-12-15': 'light' });
    expect(texts(nextTarget(twice, plan, NOW))).toEqual(['160x6']);
    expect(texts(nextTarget(once, plan, NOW))).toEqual(['155x7']);
  });
  it('wins back one rep when reps slip below the usual', () => {
    const usual12: [string, string][] = [
      ['2026-10-01', '20x12'],
      ['2026-10-08', '20x12'],
      ['2026-10-15', '20x11'],
    ];
    const t = nextTarget(
      history('Cable Lat Raise', [
        ...usual12,
        ['2026-12-01', '15x8 20x8 20x8 20x12'],
        ['2026-12-07', '15x8 20x9'],
        ['2026-12-22', '20x8 20x8 20x8'],
      ]),
      plan,
      NOW,
    );
    expect(texts(t)).toEqual(['20x9', '20x8', '20x8']);
  });
  it('starts lighter after 4 weeks off', () => {
    const t = nextTarget(history('Squat', [['2026-09-09', '135x5 135x5']]), plan, NOW);
    expect(texts(t)).toEqual(['120x5', '120x5']);
    expect(t!.line).toBe('Start back at 120 × 5. It’s been 15 weeks.');
  });
  it('only adds reps for bodyweight and reps-first exercises', () => {
    const pullUp = nextTarget(
      history('Pull Up', [['2026-12-15', 'x14 x12']], 'bodyweight'),
      plan,
      NOW,
    );
    expect(pullUp!.sets.map((s) => [s.weight, s.reps])).toEqual([
      [null, 15],
      [null, 13],
    ]);
    expect(pullUp!.short).toBe('15 reps');
    const raise = nextTarget(
      history('Raise', [['2026-12-15', '20x8']]),
      { ...plan, rule: 'reps_first' },
      NOW,
    );
    expect(texts(raise)).toEqual(['20x9']);
  });
  it('ignores missed lifts, and gives power lifts and new exercises no target', () => {
    expect(
      texts(nextTarget(history('Bench Press', [['2026-12-15', '155x6 185x0']]), plan, NOW)),
    ).toEqual(['155x7', '155x7']);
    expect(nextTarget(history('Hang Cleans', [['2026-12-15', '165x2']]), plan, NOW)).toBeNull();
    expect(nextTarget(history('Bench Press', []), plan, NOW)).toBeNull();
  });
});

describe('focusGuide', () => {
  // Alternating heavy and lighter days, the newest one lighter.
  const bench = history('Bench Press', [
    ['2026-11-10', '185x4 185x3'],
    ['2026-12-01', '155x9 155x8'],
    ['2026-12-20', '155x10 155x9'],
  ]);
  const guide = (focus: 'strength' | 'hypertrophy', p: Plan | null = null) =>
    focusGuide(bench, p, focus, NOW);

  it('suggests only from sessions with that focus', () => {
    expect(guide('strength').previous.map((s) => `${s.weight}x${s.reps}`)).toEqual([
      '185x4',
      '185x3',
    ]);
    expect(guide('hypertrophy').previous[0]).toMatchObject({ weight: 155, reps: 10 });
    expect(guide('strength').best!.explanation.looked.at(-1)!.value).toBe('1 strength session');
    expect(texts(guide('hypertrophy').target)).toEqual(['155x11', '155x10']);
  });
  it('does not treat 6 weeks without a strength day as time off', () => {
    expect(guide('strength').target!.line).toBe('Try 185 × 5, up 1 rep from Nov 10.');
  });
  it('still starts lighter when the exercise itself was dropped', () => {
    const old = history('Squat', [['2026-09-09', '200x5']]);
    expect(focusGuide(old, null, 'strength', NOW).target!.line).toContain('Start back at 180');
  });
  it('uses low reps for strength, and the routine’s range only where it fits', () => {
    const heavy = history('Bench Press', [['2026-12-15', '185x5 185x5']]);
    const volume: Plan = { ...plan, repMin: 8, repMax: 12, increment: 10 };
    // 8–12 isn't a strength range: use 3–5, but keep the routine's 10 lb jump.
    expect(texts(focusGuide(heavy, volume, 'strength', NOW).target)).toEqual(['195x3', '195x3']);
    // 4–6 suits both, so it's kept.
    const both: Plan = { ...plan, repMin: 4, repMax: 6 };
    expect(texts(focusGuide(heavy, both, 'strength', NOW).target)).toEqual(['185x6', '185x6']);
  });
  it('is empty for a focus never trained', () => {
    const h = history('Bench Press', [['2026-12-15', '155x8']]);
    expect(focusGuide(h, plan, 'strength', NOW)).toEqual({
      previous: [],
      best: null,
      target: null,
    });
  });
});

describe('defaultFocus', () => {
  const heavy = history('Bench Press', [['2026-12-15', '185x3']]);
  it('repeats last time, or follows a low-rep routine', () => {
    expect(defaultFocus(heavy, null)).toBe('strength');
    expect(defaultFocus(heavy, { ...plan, repMin: 8, repMax: 12 })).toBe('strength');
    expect(defaultFocus(null, { ...plan, repMin: 3, repMax: 5 })).toBe('strength');
    expect(defaultFocus(null, plan)).toBe('hypertrophy');
    expect(defaultFocus(null, null)).toBe('hypertrophy');
  });
});

describe('isWeightOptionalFor', () => {
  it('stays optional when only the other focus uses weight', () => {
    const dips = history(
      'Dips',
      [
        ['2026-12-10', 'x12'],
        ['2026-12-15', '45x5'],
      ],
      'machine',
    );
    expect(isWeightOptionalFor('machine', dips)).toBe(true);
    expect(isWeightOptionalFor('machine', null)).toBe(false);
  });
});

describe('placeholderForRow', () => {
  const sets = [
    { weight: 135, unit: 'lb' as const, reps: 8 },
    { weight: 155, unit: 'lb' as const, reps: 6 },
  ];
  it('matches rows in order and repeats the last set for extra rows', () => {
    expect(placeholderForRow(sets, 0, 'lb')).toMatchObject({ weight: 135, reps: 8 });
    expect(placeholderForRow(sets, 4, 'lb')).toMatchObject({ weight: 155, reps: 6 });
    expect(placeholderForRow([], 0, 'lb')).toBeNull();
  });
  it('converts to the row’s unit', () => {
    expect(placeholderForRow(sets, 1, 'kg')!.weight).toBeCloseTo(70.3, 1);
  });
});
