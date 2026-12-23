import { router } from 'expo-router';
import { ActionSheetIOS, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { InfoButton } from '@/components/ui/info-button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { AppText } from '@/components/ui/text';
import { FOCUS_LABELS, FOCUSES } from '@/domain/exercise';
import { setsLabel, shortDate, topSets } from '@/domain/training';
import { useActiveWorkout } from '@/stores/active-workout';

import { EffortPicker } from './effort-picker';
import { SetRow } from './set-row';

const MODES = ['Latest', 'Best'] as const;
const FOCUS_OPTIONS = FOCUSES.map((f) => FOCUS_LABELS[f]);

export function ExerciseCard({ exerciseOrder }: { exerciseOrder: number }) {
  const exercise = useActiveWorkout((s) =>
    s.exercises.find((e) => e.exerciseOrder === exerciseOrder),
  );
  const setPlaceholders = useActiveWorkout((s) => s.setPlaceholders);
  const setFocus = useActiveWorkout((s) => s.setFocus);
  const editing = useActiveWorkout((s) => s.editing);
  const removeExercise = useActiveWorkout((s) => s.removeExercise);
  const addSet = useActiveWorkout((s) => s.addSet);
  const allDone = useActiveWorkout((s) => {
    const ids = s.exercises.find((e) => e.exerciseOrder === exerciseOrder)?.setIds ?? [];
    return ids.length > 0 && ids.every((id) => s.sets[id]?.entry === 'done');
  });
  if (!exercise) return null;

  const { best, target, focus } = exercise;
  const useBest = exercise.placeholders === 'best' && best != null;
  const suggested = useBest ? best.sets : exercise.previous;
  // Trained before, but never with this focus: say why there are no gray numbers.
  const firstOfFocus = exercise.history != null && exercise.previous.length === 0;
  const hint = useBest
    ? {
        line: `Your best ${focus} day: ${setsLabel(topSets(best.session))} on ${shortDate(best.session.date, new Date())}.`,
        explanation: best.explanation,
      }
    : target;

  function handleOptions() {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: exercise?.name,
        options: ['Change Exercise', 'Delete Exercise', 'Cancel'],
        destructiveButtonIndex: 1,
        cancelButtonIndex: 2,
      },
      (index) => {
        if (index === 0) {
          router.push({
            pathname: '/exercise-picker',
            params: { target: 'replace', exerciseOrder: String(exerciseOrder) },
          });
        } else if (index === 1) removeExercise(exerciseOrder);
      },
    );
  }

  return (
    <Card className="gap-1 px-3">
      <View className="flex-row items-start gap-3 px-1 pb-2">
        <View className="flex-1">
          <AppText variant="title3">{exercise.name}</AppText>
          <AppText variant="subheadline" tone="secondary">
            {exercise.equipment.replaceAll('_', ' ')}
          </AppText>
        </View>
        {editing ? (
          <IconButton
            icon="ellipsis"
            accessibilityLabel={`Options for ${exercise.name}`}
            onPress={handleOptions}
          />
        ) : null}
        {best ? (
          <View className="w-[140px]">
            <SegmentedControl
              options={MODES}
              value={useBest ? 'Best' : 'Latest'}
              onChange={(m) => setPlaceholders(exerciseOrder, m === 'Best' ? 'best' : 'latest')}
              accessibilityLabel={`Gray numbers for ${exercise.name}`}
            />
          </View>
        ) : null}
      </View>

      <View className="px-1 pb-2">
        <SegmentedControl
          options={FOCUS_OPTIONS}
          value={FOCUS_LABELS[focus]}
          onChange={(label) => {
            const picked = FOCUSES.find((f) => FOCUS_LABELS[f] === label);
            if (picked) setFocus(exerciseOrder, picked);
          }}
          accessibilityLabel={`Training focus for ${exercise.name}`}
        />
      </View>

      {firstOfFocus ? (
        <AppText variant="subheadline" tone="secondary" className="px-1 pb-1">
          No {focus} sessions yet. This one will be your starting point.
        </AppText>
      ) : null}

      {hint ? (
        <View className="flex-row items-center pl-1">
          <AppText variant="subheadline" tone="accent" className="flex-1">
            {hint.line}
          </AppText>
          <InfoButton
            explanation={hint.explanation}
            about={useBest ? 'your best day' : 'this target'}
          />
        </View>
      ) : null}

      {/* Column labels, aligned with the set row widths. */}
      <View className="flex-row items-center gap-2 px-1">
        <AppText variant="footnote" tone="secondary" className="w-8 text-center">
          {editing ? '' : 'SET'}
        </AppText>
        <AppText variant="footnote" tone="secondary" className="flex-1">
          {editing ? 'SET' : 'PREVIOUS'}
        </AppText>
        <AppText variant="footnote" tone="secondary" className="w-[80px] text-center">
          LB
        </AppText>
        <AppText variant="footnote" tone="secondary" className="w-[66px] text-center">
          REPS
        </AppText>
      </View>

      {exercise.setIds.map((setId, i) => (
        <SetRow
          key={setId}
          setId={setId}
          index={i}
          previous={exercise.previous[i]}
          suggested={suggested}
        />
      ))}

      <Button variant="plain" className="self-start" onPress={() => addSet(exerciseOrder)}>
        <Icon name="plus" size={15} className="text-accent" />
        <AppText>Add Set</AppText>
      </Button>

      {allDone ? <EffortPicker exerciseOrder={exerciseOrder} /> : null}
    </Card>
  );
}
