import { exerciseNudge, homeInsights, isActive, newBest, trend } from './insights';
import { history, NOW } from './testing/history';

const raise = (usual: number) =>
  history('Cable Lat Raise', [
    ['2026-06-07', `20x${usual}`],
    ['2026-07-29', `20x${usual}`],
    ['2026-08-04', `20x${usual}`],
    ['2026-12-01', '20x8 20x8 20x15'],
    ['2026-12-07', '20x9'],
    ['2026-12-22', '20x8 20x8 20x8'],
  ]);
const slippingRaise = raise(12);
// One great day at 15, then back to the usual 8.
const backToNormal = raise(8);

describe('isActive', () => {
  it('needs 3 sessions in 6 weeks and one in the last 3', () => {
    expect(isActive(slippingRaise, NOW)).toBe(true);
    // Consistent, but dropped a month ago.
    const dropped = history('Row', [
      ['2026-11-13', '100x8'],
      ['2026-11-17', '100x8'],
      ['2026-11-21', '100x8'],
    ]);
    expect(isActive(dropped, NOW)).toBe(false);
    // Recent, but only twice.
    const rare = history('Row', [
      ['2026-12-10', '100x8'],
      ['2026-12-20', '100x8'],
    ]);
    expect(isActive(rare, NOW)).toBe(false);
  });
});

describe('trend', () => {
  const run = (sets: string[], dates = ['2026-11-20', '2026-11-30', '2026-12-10', '2026-12-20']) =>
    trend(
      history(
        'Bench Press',
        dates.map((d, i) => [d, sets[i]]),
      ),
      NOW,
    ).kind;

  it('tells progress, plateau and decline apart', () => {
    expect(run(['155x5', '155x5', '160x5', '165x5'])).toBe('progressing');
    expect(run(['155x5', '155x5', '155x5', '155x5'])).toBe('plateaued');
    expect(run(['155x8', '155x8', '155x5', '155x5'])).toBe('declining');
  });
  it('waits for 4 sessions over 14 days', () => {
    expect(run(['155x5', '155x5', '155x5'], ['2026-12-01', '2026-12-10', '2026-12-20'])).toBe(
      'too_soon',
    );
    expect(
      run(
        ['155x5', '155x5', '155x5', '155x5'],
        ['2026-12-14', '2026-12-16', '2026-12-18', '2026-12-20'],
      ),
    ).toBe('too_soon');
  });
  it('leaves out light days', () => {
    // Without the light day there are only 3 sessions.
    expect(run(['155x5', '155x5', '95x5', '155x5'])).toBe('too_soon');
  });
});

describe('exerciseNudge', () => {
  it('spots reps slipping below the usual', () => {
    const n = exerciseNudge(slippingRaise, NOW)!;
    expect(n).toMatchObject({ kind: 'slipping', title: 'Reps slipping at 20 lb' });
    expect(n.bars!.map((b) => b.reps)).toEqual([15, 9, 8]);
    expect(n.next).toBe('You usually get 12. Next time, stay at 20 lb and aim for 9.');
  });
  it('is silent when one great day is followed by normal ones', () => {
    expect(exerciseNudge(backToNormal, NOW)).toBeNull();
    // The dip from Nov 28 to Dec 22 also reads as a decline, but 8 is the usual.
    const withDecline = {
      ...backToNormal,
      sessions: [
        ...backToNormal.sessions.slice(0, 3),
        ...history('x', [['2026-11-28', '20x12']]).sessions,
        ...backToNormal.sessions.slice(3),
      ],
    };
    expect(trend(withDecline, NOW).kind).toBe('declining');
    expect(exerciseNudge(withDecline, NOW)).toBeNull();
  });
  it('does not call it slipping without enough history to know the usual', () => {
    const sessions = slippingRaise.sessions.slice(-3);
    expect(exerciseNudge({ ...slippingRaise, sessions }, NOW)).toBeNull();
  });
  it('spots the same top set three times', () => {
    const n = exerciseNudge(
      history('Curl', [
        ['2026-12-01', '45x8'],
        ['2026-12-10', '45x8'],
        ['2026-12-20', '45x8 45x5'],
      ]),
      NOW,
    );
    expect(n).toMatchObject({ kind: 'repeat', next: 'Try for 9 next time.' });
  });
  it('spots reps fading across sets', () => {
    const n = exerciseNudge(
      history('Curl', [
        ['2026-12-01', '40x8'],
        ['2026-12-10', '45x7'],
        ['2026-12-20', '45x8 45x5 45x5'],
      ]),
      NOW,
    );
    expect(n?.kind).toBe('fading');
  });
  it('is silent for inactive exercises and power lifts', () => {
    const dates: [string, string][] = [
      ['2026-12-01', '185x3'],
      ['2026-12-10', '185x3'],
      ['2026-12-20', '185x3'],
    ];
    expect(exerciseNudge(history('Power Cleans', dates), NOW)).toBeNull();
    expect(exerciseNudge(history('Bench Press', dates), NOW)).not.toBeNull();
    expect(exerciseNudge(history('Bench Press', dates), new Date(2027, 1, 20))).toBeNull();
  });
});

describe('newBest', () => {
  const sessions: [string, string][] = [
    ['2025-12-11', '100x9'],
    ['2026-08-25', '90x8'],
    ['2026-09-07', '108x7'],
    ['2026-12-07', '100x12'],
  ];
  it('compares with everything before it', () => {
    expect(newBest(history('Incline Press', sessions, 'dumbbell'), NOW)!.detail).toBe(
      '100 × 12, about a 144 lb max. Was 130.',
    );
  });
  it('does not call 9 reps a best after 15 at the same weight', () => {
    expect(newBest(slippingRaise, NOW)).toBeNull();
  });
  it('needs 3 earlier sessions and goes away after 3 weeks', () => {
    expect(newBest(history('Incline Press', sessions.slice(1), 'dumbbell'), NOW)).toBeNull();
    expect(
      newBest(history('Incline Press', sessions, 'dumbbell'), new Date(2026, 11, 29)),
    ).toBeNull();
  });
});

describe('homeInsights', () => {
  const dates = (n: number, daysAgo: number) =>
    Array.from({ length: n }, () => new Date(2026, 11, 23 - daysAgo, 9));
  const workouts = [...dates(11, 5), ...dates(4, 40)];

  it('leads with a nudge and mixes in wins', () => {
    const { main, others } = homeInsights([slippingRaise], workouts, NOW);
    expect(main?.kind).toBe('slipping');
    expect(others[0]).toMatchObject({ kind: 'momentum', title: '11 workouts in 4 weeks' });
  });
  it('respects hidden insights for 2 weeks, and muted exercises', () => {
    const key = homeInsights([slippingRaise], [], NOW).main!.key;
    const hide = (daysAgo: number) =>
      homeInsights([slippingRaise], [], NOW, {
        keys: { [key]: new Date(2026, 11, 23 - daysAgo).getTime() },
        mutedExercises: [],
      }).main;
    expect(hide(3)).toBeNull();
    expect(hide(20)?.key).toBe(key);
    expect(
      homeInsights([slippingRaise], [], NOW, { keys: {}, mutedExercises: [1] }).main,
    ).toBeNull();
  });
  it('shows nothing when there is nothing to say', () => {
    expect(homeInsights([], [], NOW)).toEqual({ main: null, others: [] });
  });
});
