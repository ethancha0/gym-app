import {
  isWeightOptional,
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
