import { exerciseNudge, homeInsights, trend } from './insights';
import { focusGuide, nextTarget, type Plan } from './progression';
import { history, NOW } from './testing/history';
import { bestDay, currentMax, type Explanation } from './training';

// About 10 seconds at a relaxed 240 words a minute.
const MAX_WORDS = 45;
const words = (e: Explanation) =>
  [e.claim, ...e.looked.flatMap((r) => [r.label, r.value]), e.how, e.caveat]
    .join(' ')
    .split(/\s+/)
    // Symbols like × and → aren't read as words.
    .filter((w) => /[\p{L}\d]/u.test(w)).length;

const plan: Plan = { repMin: 5, repMax: 8, increment: 5, incrementUnit: 'lb', rule: 'double' };
type Sessions = Parameters<typeof history>[1];
const usual: Sessions = [
  ['2026-10-01', '155x8'],
  ['2026-10-05', '155x8'],
  ['2026-10-10', '155x8'],
];
const cases: Record<string, Sessions> = {
  normal: [['2026-12-15', '135x5 135x8 155x6 155x5']],
  goUp: [['2026-12-15', '155x8 155x8']],
  comeback: [['2026-09-09', '135x5 135x5']],
  slipping: [
    ...usual,
    ['2026-12-01', '155x7'],
    ['2026-12-10', '155x6 155x6'],
    ['2026-12-20', '155x5 155x5 155x5'],
  ],
  repeat: [
    ['2026-12-01', '45x8'],
    ['2026-12-10', '45x8'],
    ['2026-12-20', '45x8 45x5'],
  ],
  fading: [
    ['2026-12-01', '40x8'],
    ['2026-12-10', '45x7'],
    ['2026-12-20', '45x8 45x5 45x5'],
  ],
  plateau: [
    ...usual,
    ['2026-11-20', '185x5'],
    ['2026-11-30', '185x5'],
    ['2026-12-10', '185x5'],
    ['2026-12-20', '95x5'],
    ['2026-12-21', '185x5'],
  ],
  newBest: [...usual, ['2026-12-20', '185x3']],
};

describe('explanations take 10 seconds or less to read', () => {
  it.each(Object.entries(cases))('%s', (_, sessions) => {
    for (const equipment of ['barbell', 'bodyweight'] as const) {
      const h = history('Incline Dumbbell Press', sessions, equipment);
      const dates = Array.from({ length: 99 }, (_, i) => new Date(2026, 11, i < 11 ? 20 : -20));
      const home = homeInsights([h], dates, NOW);
      const all = [
        nextTarget(h, plan, NOW)?.explanation,
        nextTarget(h, null, NOW)?.explanation,
        currentMax(h, NOW)?.explanation,
        bestDay(h, NOW)?.explanation,
        ...(['strength', 'hypertrophy'] as const).flatMap((focus) => {
          const g = focusGuide(h, plan, focus, NOW);
          return [g.target?.explanation, g.best?.explanation];
        }),
        trend(h, NOW).explanation,
        exerciseNudge(h, NOW)?.explanation,
        home.main?.explanation,
        ...home.others.map((i) => i.explanation),
      ].filter((e) => e != null);
      for (const e of all) expect({ e, ok: words(e) <= MAX_WORDS }).toEqual({ e, ok: true });
    }
  });
});
