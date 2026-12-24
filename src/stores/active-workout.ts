import { create } from 'zustand';

import type { Effort, Equipment, Focus, WeightUnit } from '@/domain/exercise';
import { formatWeight, parseReps, parseWeight, toLb } from '@/domain/format';
import {
  defaultFocus,
  doneTime,
  focusGuide,
  isWeightOptional,
  isWeightOptionalFor,
  setEntry,
  type DoneTime,
  type FocusGuide,
  type Plan,
  type SetEntry,
} from '@/domain/progression';
import {
  inferFocus,
  personalRecords,
  recordTags,
  type ExerciseHistory,
  type Records,
} from '@/domain/training';
import { getPlans, loadHistories } from '@/db/repositories/training';
import {
  addExerciseToWorkout,
  addSet,
  deleteSet,
  discardWorkout,
  finishWorkout,
  getWorkoutWithSets,
  setExerciseEffort,
  setExerciseFocus,
  updateSet,
} from '@/db/repositories/workouts';
import { getExercise } from '@/db/repositories/exercises';
import { workoutChanges, type EditableSet } from '@/domain/workout-edit';
import { onWorkoutFinished } from '@/lib/sheets-sync';

// In-memory working copy of the workout that's open on screen: the live one,
// or a finished one being edited (`editing`). While editing, nothing here writes
// to the database; edit-workout.tsx saves everything at once.
//
// Where state lives:
// - SQLite is the source of truth. In a live workout, every keystroke is written there right away
//   (there's no "done" button to wait for), so killing the app loses nothing.
// - This store holds what the screen needs to render fast: the text as typed,
//   and what the app worked out from past sessions (targets, records).
// - Components subscribe with selectors (`useActiveWorkout(s => s.sets[id])`),
//   so typing in one cell re-renders only that row, not the whole workout.

// DoneTime = when it became done. Finishing the workout drops sets without one.
export type SetDraft = DoneTime & {
  id: number;
  exerciseOrder: number;
  // Text as typed; parsed into numbers when saved.
  weight: string;
  reps: string;
  weightUnit: WeightUnit;
  /** Whether it counts yet: a set is done once it has its numbers. */
  entry: SetEntry;
  /** Extra info on an imported set, shown while editing: "60 s", "left side only". */
  detail: string | null;
};

/** Which past sets the gray placeholders show. */
export type PlaceholderMode = 'latest' | 'best';

// FocusGuide = the previous sets, best day and next target for the picked focus.
export type WorkoutExercise = FocusGuide & {
  exerciseOrder: number;
  exerciseId: number;
  name: string;
  equipment: Equipment;
  setIds: number[];
  /** Strength or hypertrophy. Each has its own previous sets, best day and target. */
  focus: Focus;
  /** Bodyweight exercises need only reps. */
  weightOptional: boolean;
  placeholders: PlaceholderMode;
  /** Every past session, both focuses. */
  history: ExerciseHistory | null;
  /** The routine's rep range and weight jump, if it came from one. */
  plan: Plan | null;
  /** All-time records, both focuses: a record is only one if it beats everything. */
  records: Records | null;
  /** How hard the last set was; null = not rated. */
  effort: Effort | null;
};

type State = {
  workoutId: number | null;
  /** Editing a finished workout, instead of logging a live one. */
  editing: boolean;
  /** The sets as saved, to compare with when editing. */
  original: EditableSet[];
  startedAt: Date | null;
  title: string;
  exercises: WorkoutExercise[];
  sets: Record<number, SetDraft>;
};

type Actions = {
  /** Loads a workout from the database into the store. */
  load: (workoutId: number, options?: { editing?: boolean }) => Promise<void>;
  /** Clears the store after editing. */
  close: () => void;
  /** Updates a typed value and saves it. The set is done once its numbers are in. */
  setField: (setId: number, field: 'weight' | 'reps', text: string) => Promise<void>;
  /** Rates how hard an exercise's last set was. null clears it. */
  setEffort: (exerciseOrder: number, effort: Effort | null) => void;
  setPlaceholders: (exerciseOrder: number, mode: PlaceholderMode) => void;
  /** Switches between strength and hypertrophy, and to that focus's past sessions. */
  setFocus: (exerciseOrder: number, focus: Focus) => Promise<void>;
  addSet: (exerciseOrder: number) => Promise<void>;
  removeSet: (setId: number) => Promise<void>;
  addExercise: (exerciseId: number) => Promise<void>;
  /** While editing: swaps in a different exercise and keeps its sets. */
  replaceExercise: (exerciseOrder: number, exerciseId: number) => Promise<void>;
  /** While editing: removes an exercise and all its sets. */
  removeExercise: (exerciseOrder: number) => void;
  /** Returns whether the workout was saved to history (false = no set was done). */
  finish: () => Promise<boolean>;
  discard: () => Promise<void>;
};

const initialState: State = {
  workoutId: null,
  editing: false,
  original: [],
  startedAt: null,
  title: '',
  exercises: [],
  sets: {},
};

const groupOf = (s: State, exerciseOrder: number) =>
  s.exercises.find((e) => e.exerciseOrder === exerciseOrder);

const NO_GUIDE: FocusGuide = { previous: [], best: null, target: null };

const emptySet = (id: number, exerciseOrder: number): SetDraft => ({
  id,
  exerciseOrder,
  weight: '',
  reps: '',
  weightUnit: 'lb',
  entry: 'empty',
  detail: null,
  completedAt: null,
  undone: null,
});

/** A temporary id for a set added while editing: -1, -2, … */
const newSetId = (s: State) => Math.min(0, ...Object.keys(s.sets).map(Number)) - 1;

/** The sets on screen, each with its exercise and (on the last done set) the rating. */
function editableSets(s: Pick<State, 'exercises' | 'sets'>) {
  return s.exercises.flatMap((e) => {
    const rated = e.setIds.findLast((id) => s.sets[id].entry === 'done') ?? e.setIds.at(-1);
    return e.setIds.map((id) => {
      const { weight, reps, weightUnit, entry } = s.sets[id];
      return {
        id,
        exerciseOrder: e.exerciseOrder,
        exerciseId: e.exerciseId,
        weight,
        reps,
        weightUnit,
        entry,
        effort: id === rated ? e.effort : null,
        focus: e.focus,
      };
    });
  });
}

/** What editing has changed so far. */
export const selectChanges = (s: State) => workoutChanges(s.original, editableSets(s));

/** Writes the rating onto the last done set (it moves if that set changes). */
function saveEffort(s: State, exerciseOrder: number) {
  const group = groupOf(s, exerciseOrder);
  if (s.workoutId == null || !group) return;
  const lastDone = group.setIds.findLast((id) => s.sets[id]?.entry === 'done') ?? null;
  setExerciseEffort(s.workoutId, exerciseOrder, lastDone, group.effort);
}

/** When the most recent set was finished (ms), for the stopwatch, or null. */
export const selectLastSetAt = (s: State): number | null =>
  Object.values(s.sets).reduce<number | null>(
    (last, d) => (d.completedAt && +d.completedAt > (last ?? 0) ? +d.completedAt : last),
    null,
  );

/** "Best at 155" and the like for one set, or null. */
export function selectRecordTag(s: State, setId: number): string | null {
  const draft = s.sets[setId];
  const group = draft && groupOf(s, draft.exerciseOrder);
  if (draft?.entry !== 'done' || !group?.history || !group.records) return null;
  const done = group.setIds.filter((id) => s.sets[id].entry === 'done');
  const tags = recordTags(
    group.history,
    group.records,
    done.map((id) => ({
      weightLb: toLb(parseWeight(s.sets[id].weight) ?? 0, s.sets[id].weightUnit),
      reps: parseReps(s.sets[id].reps) ?? 0,
    })),
  );
  return tags[done.indexOf(setId)];
}

export const useActiveWorkout = create<State & Actions>()((set, get) => ({
  ...initialState,

  load: async (workoutId, { editing = false } = {}) => {
    const workout = await getWorkoutWithSets(workoutId);
    if (!workout) {
      set(initialState);
      return;
    }

    const sameWorkout = get().workoutId === workoutId;
    const exercises: WorkoutExercise[] = [];
    const drafts: Record<number, SetDraft> = {};
    const savedFocus = new Map<number, Focus>();
    for (const s of workout.sets) {
      let group = exercises.find((e) => e.exerciseOrder === s.exerciseOrder);
      if (!group) {
        group = {
          exerciseOrder: s.exerciseOrder,
          exerciseId: s.exerciseId,
          name: s.exercise.name,
          equipment: s.exercise.equipment,
          setIds: [],
          ...NO_GUIDE,
          focus: 'hypertrophy',
          weightOptional: false,
          // Adding an exercise reloads the workout; keep what was picked.
          placeholders: (sameWorkout && groupOf(get(), s.exerciseOrder)?.placeholders) || 'latest',
          history: null,
          plan: null,
          records: null,
          effort: null,
        };
        exercises.push(group);
      }
      group.setIds.push(s.id);
      group.effort ??= s.effort;
      if (s.focus && !savedFocus.has(s.exerciseOrder)) savedFocus.set(s.exerciseOrder, s.focus);
      drafts[s.id] = {
        id: s.id,
        exerciseOrder: s.exerciseOrder,
        weight: s.weight == null ? '' : formatWeight(s.weight),
        reps: s.reps == null ? '' : String(s.reps),
        weightUnit: s.weightUnit,
        entry: 'empty',
        detail:
          [s.isWarmup && 'Warm-up', s.durationSeconds != null && `${s.durationSeconds} s`, s.notes]
            .filter(Boolean)
            .join(' · ') || null,
        completedAt: s.completedAt,
        undone: null,
      };
    }

    // Every past session of these exercises: previous sets, targets and records
    // are all worked out from them.
    const [histories, plans] = await Promise.all([
      loadHistories([...new Set(exercises.map((e) => e.exerciseId))]),
      workout.routineId == null || editing ? null : getPlans(workout.routineId),
    ]);
    const historyOf = (e: WorkoutExercise) => histories.find((h) => h.id === e.exerciseId) ?? null;

    if (editing) {
      // No targets, previous sets or records: those are about what to do next.
      for (const e of exercises) {
        const own = e.setIds
          .map((id) => drafts[id])
          .filter((d) => d.reps !== '')
          .map((d) => ({ weight: parseWeight(d.weight) }));
        e.weightOptional =
          own.length > 0
            ? isWeightOptional(e.equipment, own)
            : isWeightOptionalFor(e.equipment, historyOf(e));
        // Older workouts have no focus saved. Show the guess; it's only written
        // if you change it.
        e.focus =
          savedFocus.get(e.exerciseOrder) ??
          inferFocus(
            workout.sets
              .filter((s) => s.exerciseOrder === e.exerciseOrder)
              .map((s) => ({ ...s, unit: s.weightUnit })),
          );
        for (const id of e.setIds) {
          drafts[id].entry = setEntry(drafts[id].weight, drafts[id].reps, e.weightOptional);
        }
      }
      const opened = { exercises, sets: drafts };
      set({
        ...opened,
        workoutId,
        editing: true,
        original: editableSets(opened),
        startedAt: workout.startedAt,
        title: workout.routine?.name ?? workout.name ?? 'Workout',
      });
      return;
    }

    const now = new Date();
    for (const e of exercises) {
      e.history = historyOf(e);
      e.plan = plans?.get(e.exerciseId) ?? null;
      e.weightOptional = isWeightOptionalFor(e.equipment, e.history);
      const saved = savedFocus.get(e.exerciseOrder);
      e.focus = saved ?? defaultFocus(e.history, e.plan);
      // Save the starting focus too, so what the card shows is what gets logged.
      if (!saved) await setExerciseFocus(workoutId, e.exerciseOrder, e.focus);
      if (!e.history) continue;
      e.records = personalRecords(e.history);
      Object.assign(e, focusGuide(e.history, e.plan, e.focus, now));
    }

    // "Done" comes from the numbers, so make completed_at agree with them.
    // They can differ in a workout started before the checkmark was removed.
    for (const e of exercises) {
      for (const id of e.setIds) {
        const d = drafts[id];
        d.entry = setEntry(d.weight, d.reps, e.weightOptional);
        const completedAt = d.entry === 'done' ? (d.completedAt ?? now) : null;
        if (completedAt !== d.completedAt) {
          d.completedAt = completedAt;
          await updateSet(id, { completedAt });
        }
      }
    }

    set({
      workoutId,
      editing: false,
      original: [],
      startedAt: workout.startedAt,
      title: workout.routine?.name ?? 'Workout',
      exercises,
      sets: drafts,
    });
  },

  setField: async (setId, field, text) => {
    const before = get().sets[setId];
    const group = before && groupOf(get(), before.exerciseOrder);
    if (!group) return;
    const draft = { ...before, [field]: text };
    draft.entry = setEntry(draft.weight, draft.reps, group.weightOptional);
    Object.assign(draft, doneTime(before, draft.entry, new Date()));
    // Spread to create new objects: Zustand (like React state) detects
    // changes by reference, so mutating in place wouldn't re-render.
    set((s) => ({ sets: { ...s.sets, [setId]: draft } }));
    if (get().editing) return;
    await updateSet(setId, {
      weight: parseWeight(draft.weight),
      reps: parseReps(draft.reps),
      completedAt: draft.completedAt,
    });
    // A set was finished or emptied, so a different one may now be the last.
    if (draft.entry !== before.entry && group.effort) saveEffort(get(), draft.exerciseOrder);
  },

  setEffort: (exerciseOrder, effort) => {
    set((s) => ({
      exercises: s.exercises.map((e) => (e.exerciseOrder === exerciseOrder ? { ...e, effort } : e)),
    }));
    if (!get().editing) saveEffort(get(), exerciseOrder);
  },

  setPlaceholders: (exerciseOrder, mode) =>
    set((s) => ({
      exercises: s.exercises.map((e) =>
        e.exerciseOrder === exerciseOrder ? { ...e, placeholders: mode } : e,
      ),
    })),

  setFocus: async (exerciseOrder, focus) => {
    const { workoutId, editing } = get();
    const group = groupOf(get(), exerciseOrder);
    if (workoutId == null || !group || group.focus === focus) return;
    // While editing there's no history loaded, and no suggestions to update.
    const guide = group.history
      ? focusGuide(group.history, group.plan, focus, new Date())
      : NO_GUIDE;
    set((s) => ({
      exercises: s.exercises.map((e) =>
        e.exerciseOrder === exerciseOrder ? { ...e, ...guide, focus } : e,
      ),
    }));
    if (!editing) await setExerciseFocus(workoutId, exerciseOrder, focus);
  },

  addSet: async (exerciseOrder) => {
    const { workoutId, exercises, editing } = get();
    const group = exercises.find((e) => e.exerciseOrder === exerciseOrder);
    if (workoutId == null || !group) return;
    const id = editing
      ? newSetId(get())
      : await addSet(workoutId, group.exerciseId, exerciseOrder, group.focus);
    set((s) => ({
      exercises: s.exercises.map((e) =>
        e.exerciseOrder === exerciseOrder ? { ...e, setIds: [...e.setIds, id] } : e,
      ),
      sets: {
        ...s.sets,
        [id]: emptySet(id, exerciseOrder),
      },
    }));
  },

  removeSet: async (setId) => {
    const order = get().sets[setId]?.exerciseOrder;
    const { editing } = get();
    if (!editing) await deleteSet(setId);
    set((s) => {
      const { [setId]: _removed, ...rest } = s.sets;
      return {
        sets: rest,
        exercises: s.exercises
          .map((e) => ({ ...e, setIds: e.setIds.filter((id) => id !== setId) }))
          .filter((e) => e.setIds.length > 0),
      };
    });
    if (!editing && order != null && groupOf(get(), order)?.effort) saveEffort(get(), order);
  },

  addExercise: async (exerciseId) => {
    const { workoutId, load, editing } = get();
    if (workoutId == null) return;
    if (editing) {
      const exercise = await getExercise(exerciseId);
      if (!exercise) return;
      const [history] = await loadHistories([exerciseId]);
      const { exercises, original } = get();
      const orders = [...exercises, ...original].map((e) => e.exerciseOrder);
      const exerciseOrder = Math.max(-1, ...orders) + 1;
      const id = newSetId(get());
      set((s) => ({
        exercises: [
          ...s.exercises,
          {
            exerciseOrder,
            exerciseId,
            name: exercise.name,
            equipment: exercise.equipment,
            setIds: [id],
            ...NO_GUIDE,
            focus: defaultFocus(history ?? null, null),
            weightOptional: isWeightOptional(exercise.equipment, []),
            placeholders: 'latest',
            history: null,
            plan: null,
            records: null,
            effort: null,
          },
        ],
        sets: { ...s.sets, [id]: emptySet(id, exerciseOrder) },
      }));
      return;
    }
    await addExerciseToWorkout(workoutId, exerciseId);
    await load(workoutId);
  },

  replaceExercise: async (exerciseOrder, exerciseId) => {
    const exercise = await getExercise(exerciseId);
    if (!exercise || !get().editing) return;
    set((s) => {
      const group = groupOf(s, exerciseOrder);
      if (!group) return s;
      // Keep "reps are enough" if these sets already have no weight.
      const own = group.setIds
        .map((id) => s.sets[id])
        .filter((d) => d.reps !== '')
        .map((d) => ({ weight: parseWeight(d.weight) }));
      const weightOptional = isWeightOptional(exercise.equipment, own);
      const sets = { ...s.sets };
      for (const id of group.setIds) {
        sets[id] = {
          ...sets[id],
          entry: setEntry(sets[id].weight, sets[id].reps, weightOptional),
        };
      }
      return {
        sets,
        exercises: s.exercises.map((e) =>
          e.exerciseOrder === exerciseOrder
            ? {
                ...e,
                exerciseId,
                name: exercise.name,
                equipment: exercise.equipment,
                weightOptional,
              }
            : e,
        ),
      };
    });
  },

  removeExercise: (exerciseOrder) => {
    if (!get().editing) return;
    set((s) => ({
      exercises: s.exercises.filter((e) => e.exerciseOrder !== exerciseOrder),
      sets: Object.fromEntries(
        Object.entries(s.sets).filter(([, d]) => d.exerciseOrder !== exerciseOrder),
      ),
    }));
  },

  close: () => set(initialState),

  finish: async () => {
    const { workoutId } = get();
    if (workoutId == null) return false;
    const saved = await finishWorkout(workoutId);
    set(initialState);
    // Not awaited: the workout is saved locally either way, and a slow or
    // missing connection shouldn't hold up closing the screen.
    if (saved) onWorkoutFinished(workoutId).catch(() => {});
    return saved;
  },

  discard: async () => {
    const { workoutId } = get();
    if (workoutId != null) await discardWorkout(workoutId);
    set(initialState);
  },
}));
