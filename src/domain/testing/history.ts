// Test helper: builds an ExerciseHistory from short text.
import type { Effort, Equipment } from '../exercise';
import { inferFocus, type ExerciseHistory } from '../training';

/** The "today" tests run on: Wed, Dec 23, 2026, noon. */
export const NOW = new Date(2026, 11, 23, 12);

/**
 * history('Bench Press', [['2026-12-15', '135x5 155x6']])
 * 'x8' = no weight, 'w95x5' = warm-up. Efforts are given per date.
 */
export function history(
  name: string,
  sessions: [date: string, sets: string][],
  equipment: Equipment = 'barbell',
  efforts: Record<string, Effort> = {},
): ExerciseHistory {
  return {
    id: 1,
    name,
    equipment,
    category: null,
    sessions: sessions.map(([date, text], i) => {
      const [y, m, d] = date.split('-').map(Number);
      const sets = text.split(' ').map((s) => {
        const [weight, reps] = s.replace('w', '').split('x');
        return {
          weight: weight === '' ? null : Number(weight),
          unit: 'lb' as const,
          reps: Number(reps),
          isWarmup: s.startsWith('w'),
          effort: null as Effort | null,
        };
      });
      sets[sets.length - 1].effort = efforts[date] ?? null;
      const focus = inferFocus(sets);
      return {
        workoutId: i + 1,
        date: new Date(y, m - 1, d, 12),
        sets: sets.map((s) => ({ ...s, focus })),
      };
    }),
  };
}
