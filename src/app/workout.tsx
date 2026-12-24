import { router, Stack } from 'expo-router';
import { useEffect } from 'react';
import { ActionSheetIOS, Alert, Keyboard, ScrollView, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { AppText } from '@/components/ui/text';
import { ElapsedTime } from '@/components/workout/elapsed-time';
import { ExerciseCard } from '@/components/workout/exercise-card';
import { RestStopwatch } from '@/components/workout/rest-stopwatch';
import { getActiveWorkout } from '@/db/repositories/workouts';
import { formatVolume, parseReps, parseWeight, toLb } from '@/domain/format';
import { useActiveWorkout } from '@/stores/active-workout';

// The active workout, presented full-screen over the tabs (see _layout.tsx).
// It always shows the one unfinished workout in the database.

export default function WorkoutScreen() {
  const load = useActiveWorkout((s) => s.load);
  const workoutId = useActiveWorkout((s) => s.workoutId);
  const startedAt = useActiveWorkout((s) => s.startedAt);
  const title = useActiveWorkout((s) => s.title);
  // useShallow: this selector builds a new array each time; compare its
  // contents instead of its identity, or every store change would re-render.
  const exerciseOrders = useActiveWorkout(
    useShallow((s) => s.exercises.map((e) => e.exerciseOrder)),
  );
  const summary = useActiveWorkout(
    useShallow((s) => {
      const all = Object.values(s.sets);
      const done = all.filter((d) => d.entry === 'done');
      const volume = done.reduce((sum, d) => {
        const w = parseWeight(d.weight);
        const r = parseReps(d.reps);
        return w != null && r != null ? sum + toLb(w, d.weightUnit) * r : sum;
      }, 0);
      const partial = all.filter((d) => d.entry === 'needs_reps' || d.entry === 'needs_weight');
      return { done: done.length, partial: partial.length, total: all.length, volume };
    }),
  );
  const finish = useActiveWorkout((s) => s.finish);
  const discard = useActiveWorkout((s) => s.discard);

  // Load whichever workout is in progress (just started, or recovered after
  // the app was killed).
  useEffect(() => {
    getActiveWorkout().then((w) => {
      if (w) load(w.id);
      else router.back();
    });
  }, [load]);

  function handleFinish() {
    Keyboard.dismiss();
    const { done, partial, total } = summary;
    const empty = total - done - partial;
    const count = (n: number, what: string) => `${n} ${what} ${n === 1 ? 'set' : 'sets'}`;
    // Half-filled sets come first: those are the ones you may have meant to log.
    const dropped = [
      partial > 0 && count(partial, 'half-filled'),
      empty > 0 && count(empty, 'empty'),
    ].filter(Boolean);
    const message =
      done === 0
        ? 'No set has both pounds and reps, so this workout will be discarded.'
        : dropped.length > 0
          ? `${dropped.join(' and ')} won’t be saved.`
          : 'Save this workout to your history?';
    Alert.alert('Finish workout?', message, [
      { text: 'Keep Going', style: 'cancel' },
      {
        text: 'Finish',
        onPress: async () => {
          await finish();
          router.back();
        },
      },
    ]);
  }

  function handleOptions() {
    // Native iOS action sheet (the menu that slides up from the bottom).
    ActionSheetIOS.showActionSheetWithOptions(
      { options: ['Discard Workout', 'Cancel'], destructiveButtonIndex: 0, cancelButtonIndex: 1 },
      async (index) => {
        if (index !== 0) return;
        await discard();
        router.back();
      },
    );
  }

  return (
    <View className="flex-1 bg-background">
      {/* Configure this screen's header from inside the screen, where the
          state it needs (timer, handlers) lives. */}
      <Stack.Screen
        options={{
          headerTitle: () => (startedAt ? <ElapsedTime startedAt={startedAt} /> : null),
          headerLeft: () => (
            <IconButton
              icon="ellipsis"
              accessibilityLabel="Workout options"
              onPress={handleOptions}
            />
          ),
          headerRight: () => (
            <Button size="compact" onPress={handleFinish}>
              <AppText>Finish</AppText>
            </Button>
          ),
        }}
      />

      {/* Above the list, not in it, so it stays put while scrolling and the
          keyboard can't cover it. */}
      <RestStopwatch />

      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        // iOS adds bottom inset while the keyboard is open, so the focused
        // field can scroll above it (instead of wrapping in KeyboardAvoidingView).
        automaticallyAdjustKeyboardInsets
        // Drag the list down to pull the keyboard away, like Messages.
        keyboardDismissMode="interactive"
        // Taps on buttons work while the keyboard is open (first tap isn't
        // swallowed just to dismiss it).
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-4 px-4 pb-32 pt-2"
      >
        <View className="pb-1">
          <AppText variant="largeTitle">{title}</AppText>
          <AppText variant="subheadline" tone="secondary" numeric>
            {summary.done} of {summary.total} sets · {formatVolume(summary.volume)} lb
          </AppText>
        </View>

        {exerciseOrders.map((order) => (
          <ExerciseCard key={order} exerciseOrder={order} />
        ))}

        <Button
          variant="secondary"
          disabled={workoutId == null}
          onPress={() =>
            router.push({ pathname: '/exercise-picker', params: { target: 'workout' } })
          }
        >
          <AppText>Add Exercise</AppText>
        </Button>
      </ScrollView>
    </View>
  );
}
