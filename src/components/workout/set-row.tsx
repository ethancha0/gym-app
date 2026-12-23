import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import { IconButton } from '@/components/ui/icon-button';
import { NumberField } from '@/components/ui/number-field';
import { AppText } from '@/components/ui/text';
import { formatWeight } from '@/domain/format';
import { placeholderForRow, type PlaceholderSet } from '@/domain/progression';
import { cn } from '@/lib/utils';
import { selectRecordTag, useActiveWorkout, type PreviousSet } from '@/stores/active-workout';

type SetRowProps = {
  setId: number;
  /** Position in the exercise, from 0. */
  index: number;
  previous?: PreviousSet;
  /** The past sets behind the gray numbers: latest or best. */
  suggested: PlaceholderSet[];
};

/**
 * One set. There's no checkmark: it's done once it has its numbers. The gray
 * numbers are only suggestions (placeholders), so they never count as done.
 */
export function SetRow({ setId, index, previous, suggested }: SetRowProps) {
  // Selector: this row re-renders only when *its* set changes, not when any
  // other cell in the workout does.
  const draft = useActiveWorkout((s) => s.sets[setId]);
  const tag = useActiveWorkout((s) => selectRecordTag(s, setId));
  const setField = useActiveWorkout((s) => s.setField);
  const removeSet = useActiveWorkout((s) => s.removeSet);
  const editingPast = useActiveWorkout((s) => s.editing);
  const [editing, setEditing] = useState(false);
  const wasDone = useRef(false);

  if (!draft) return null;

  const number = index + 1;
  const done = draft.entry === 'done';
  const previousWeight = previous?.weight ? formatWeight(previous.weight) : '';
  const previousReps = previous?.reps != null ? String(previous.reps) : '';
  const previousLabel = previous ? `${previousWeight || 'BW'} × ${previousReps}` : '—';

  const hint = placeholderForRow(suggested, index, draft.weightUnit);
  const weightHint = hint ? (hint.weight ? formatWeight(hint.weight) : 'BW') : '';
  const repsHint = hint?.reps != null ? String(hint.reps) : '';

  // Only after leaving the row, so it doesn't nag while you're still typing.
  const missing =
    editing || done || draft.entry === 'empty'
      ? null
      : draft.entry === 'needs_reps'
        ? 'Needs reps to save'
        : 'Needs lb to save';

  function handleFocus() {
    setEditing(true);
    wasDone.current = done;
  }
  function handleBlur() {
    setEditing(false);
    // A light tap when leaving a field that completed the set.
    if (done && !wasDone.current) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }

  return (
    <View
      className={cn('flex-row items-center gap-2 rounded-input px-1', done && 'bg-completed-row')}
    >
      {editingPast ? (
        <IconButton
          icon="minus.circle.fill"
          accessibilityLabel={`Delete set ${number}`}
          onPress={() => removeSet(setId)}
          className="w-8"
          iconClassName="text-destructive"
        />
      ) : (
        <>
          {/* Long-press the set number to delete the set. */}
          <Pressable
            onLongPress={() => removeSet(setId)}
            accessibilityLabel={`Set ${number}, ${done ? 'done' : 'not done'}`}
            accessibilityHint="Long press to delete this set"
            className="h-11 w-8 items-center justify-center"
          >
            <AppText variant="headline" tone={done ? 'accent' : 'primary'} numeric>
              {number}
            </AppText>
          </Pressable>
        </>
      )}
      <View className="flex-1">
        <AppText variant="subheadline" tone="secondary" numeric numberOfLines={1}>
          {editingPast ? `${number}${draft.detail ? ` · ${draft.detail}` : ''}` : previousLabel}
        </AppText>
        {tag || missing ? (
          <AppText variant="footnote" tone={missing ? 'warning' : 'accent'} numberOfLines={1}>
            {missing ?? tag}
          </AppText>
        ) : null}
      </View>
      <NumberField
        kind="weight"
        value={draft.weight}
        placeholder={weightHint}
        onChangeText={(t) => setField(setId, 'weight', t)}
        onFocus={handleFocus}
        onBlur={handleBlur}
        // Number pads have no Return key, so ask iOS for a Done bar above them.
        inputAccessoryViewButtonLabel="Done"
        accessibilityLabel={`Set ${number} weight${weightHint ? `, suggested ${weightHint}` : ''}`}
        className="w-[80px]"
      />
      <NumberField
        kind="reps"
        value={draft.reps}
        placeholder={repsHint}
        onChangeText={(t) => setField(setId, 'reps', t)}
        onFocus={handleFocus}
        onBlur={handleBlur}
        inputAccessoryViewButtonLabel="Done"
        accessibilityLabel={`Set ${number} reps${repsHint ? `, suggested ${repsHint}` : ''}`}
        className="w-[66px] min-w-0"
      />
    </View>
  );
}
