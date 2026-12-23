// Works out what changed when a past workout is edited. Pure; tested in
// workout-edit.test.ts. Sets you don't touch are never rewritten or checked,
// so imported sets without a weight or reps (e.g. timed planks) stay as they are.
import type { Effort, Focus, WeightUnit } from './exercise';
import { parseReps, parseWeight } from './format';
import type { SetEntry } from './progression';

export type EditableSet = {
  id: number;
  exerciseOrder: number;
  exerciseId: number;
  // Text as typed.
  weight: string;
  reps: string;
  weightUnit: WeightUnit;
  effort: Effort | null;
  focus: Focus;
};

export type SetPatch = {
  weight?: number | null;
  reps?: number | null;
  exerciseId?: number;
  effort?: Effort | null;
  focus?: Focus;
};

export type NewSet = {
  exerciseOrder: number;
  exerciseId: number;
  weight: number | null;
  reps: number | null;
  weightUnit: WeightUnit;
  effort: Effort | null;
  focus: Focus;
};

export type WorkoutChanges = {
  updates: { id: number; patch: SetPatch }[];
  inserts: NewSet[];
  deletes: number[];
};

export function workoutChanges(
  before: EditableSet[],
  after: (EditableSet & { entry: SetEntry })[],
): WorkoutChanges & {
  /** Sets that can't be saved yet: half-filled, or an existing one emptied. */
  incomplete: number;
  changed: boolean;
} {
  const updates: WorkoutChanges['updates'] = [];
  const inserts: NewSet[] = [];
  let incomplete = 0;

  for (const s of after) {
    const old = before.find((b) => b.id === s.id);
    if (!old) {
      // A set that was added but never filled in is simply not saved.
      if (s.entry === 'done') {
        inserts.push({
          exerciseOrder: s.exerciseOrder,
          exerciseId: s.exerciseId,
          weight: parseWeight(s.weight),
          reps: parseReps(s.reps),
          weightUnit: s.weightUnit,
          effort: s.effort,
          focus: s.focus,
        });
      } else if (s.entry !== 'empty') incomplete++;
      continue;
    }
    const patch: SetPatch = {};
    if (s.weight !== old.weight) patch.weight = parseWeight(s.weight);
    if (s.reps !== old.reps) patch.reps = parseReps(s.reps);
    if (('weight' in patch || 'reps' in patch) && s.entry !== 'done') incomplete++;
    if (s.exerciseId !== old.exerciseId) patch.exerciseId = s.exerciseId;
    if (s.effort !== old.effort) patch.effort = s.effort;
    if (s.focus !== old.focus) patch.focus = s.focus;
    if (Object.keys(patch).length > 0) updates.push({ id: s.id, patch });
  }

  const kept = new Set(after.map((s) => s.id));
  const deletes = before.filter((b) => !kept.has(b.id)).map((b) => b.id);
  return {
    updates,
    inserts,
    deletes,
    incomplete,
    changed: updates.length + inserts.length + deletes.length + incomplete > 0,
  };
}
