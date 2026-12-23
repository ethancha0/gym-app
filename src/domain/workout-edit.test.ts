import { setEntry } from './progression';
import { workoutChanges, type EditableSet } from './workout-edit';

const set = (
  id: number,
  weight: string,
  reps: string,
  more: Partial<EditableSet> = {},
): EditableSet => ({
  id,
  exerciseOrder: 0,
  exerciseId: 7,
  weight,
  reps,
  weightUnit: 'lb' as const,
  effort: null,
  focus: 'hypertrophy' as const,
  ...more,
});
const run = (before: EditableSet[], after: EditableSet[]) =>
  workoutChanges(
    before,
    after.map((s) => ({ ...s, entry: setEntry(s.weight, s.reps, false) })),
  );

describe('workoutChanges', () => {
  const before = [set(1, '155', '6'), set(2, '155', '5', { effort: 'light' })];

  it('finds nothing when nothing changed', () => {
    expect(run(before, before)).toEqual({
      updates: [],
      inserts: [],
      deletes: [],
      incomplete: 0,
      changed: false,
    });
  });
  it('patches only the fields that changed', () => {
    const after = [set(1, '155', '8'), set(2, '157.5', '5', { exerciseId: 9 })];
    expect(run(before, after).updates).toEqual([
      { id: 1, patch: { reps: 8 } },
      { id: 2, patch: { weight: 157.5, exerciseId: 9, effort: null } },
    ]);
  });
  it('adds filled-in sets, skips empty ones, and deletes missing ones', () => {
    const r = run(before, [before[0], set(-1, '160', '4'), set(-2, '', '')]);
    expect(r.inserts).toHaveLength(1);
    expect(r.inserts[0]).toMatchObject({ weight: 160, reps: 4, exerciseId: 7 });
    expect(r.deletes).toEqual([2]);
    expect(r.incomplete).toBe(0);
  });
  it('saves a switched focus on every set, including new ones', () => {
    const after = [...before, set(-1, '185', '3')].map((s) => ({
      ...s,
      focus: 'strength' as const,
    }));
    const r = run(before, after);
    expect(r.updates).toEqual([
      { id: 1, patch: { focus: 'strength' } },
      { id: 2, patch: { focus: 'strength' } },
    ]);
    expect(r.inserts[0].focus).toBe('strength');
  });
  it('blocks half-filled sets and existing sets that were emptied', () => {
    expect(run(before, [set(1, '155', ''), before[1]]).incomplete).toBe(1);
    expect(run(before, [set(1, '', ''), before[1]]).incomplete).toBe(1);
    expect(run(before, [...before, set(-1, '160', '')])).toMatchObject({
      incomplete: 1,
      changed: true,
    });
  });
  it('leaves untouched sets alone even without a weight or reps', () => {
    const imported = [set(1, '', '12'), set(2, '', '')];
    expect(run(imported, imported).changed).toBe(false);
    // Changing the exercise doesn't make them incomplete either.
    const moved = imported.map((s) => ({ ...s, exerciseId: 9 }));
    expect(run(imported, moved)).toMatchObject({ incomplete: 0, updates: [{ id: 1 }, { id: 2 }] });
  });
});
