import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Keyboard, ScrollView, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { Button } from '@/components/ui/button';
import { AppText } from '@/components/ui/text';
import { ExerciseCard } from '@/components/workout/exercise-card';
import { saveWorkoutEdits } from '@/lib/edit-history';
import { selectChanges, useActiveWorkout } from '@/stores/active-workout';

// Edits a finished workout with the same cards as the live one. Unlike the
// live one, nothing is written until Save, so Cancel (or the app being killed)
// leaves the saved workout exactly as it was.
export default function EditWorkoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const workoutId = Number(id);
  const load = useActiveWorkout((s) => s.load);
  const close = useActiveWorkout((s) => s.close);
  const title = useActiveWorkout((s) => s.title);
  const startedAt = useActiveWorkout((s) => s.startedAt);
  const ready = useActiveWorkout((s) => s.editing && s.workoutId === workoutId);
  const exerciseOrders = useActiveWorkout(
    useShallow((s) => s.exercises.map((e) => e.exerciseOrder)),
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    load(workoutId, { editing: true });
    return close;
  }, [load, close, workoutId]);

  function handleCancel() {
    Keyboard.dismiss();
    if (!selectChanges(useActiveWorkout.getState()).changed) return router.back();
    Alert.alert('Discard changes?', 'The workout will stay as it was.', [
      { text: 'Keep Editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => router.back() },
    ]);
  }

  async function handleSave() {
    Keyboard.dismiss();
    const state = useActiveWorkout.getState();
    const { changed, incomplete, ...changes } = selectChanges(state);
    if (incomplete > 0) {
      Alert.alert(
        incomplete === 1 ? 'A set is missing a number' : `${incomplete} sets are missing a number`,
        'Fill in pounds and reps, or delete the set.',
      );
      return;
    }
    const existing = Object.keys(state.sets).filter((key) => Number(key) > 0).length;
    if (existing + changes.inserts.length === 0) {
      Alert.alert(
        'No sets left',
        'Add a set, or cancel and delete the workout from its page instead.',
      );
      return;
    }
    if (!changed) return router.back();
    setSaving(true);
    try {
      await saveWorkoutEdits(workoutId, changes);
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert('Couldn’t save', (e as Error).message);
    }
  }

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen
        options={{
          title: 'Edit Workout',
          headerLeft: () => (
            <Button variant="plain" size="compact" onPress={handleCancel}>
              <AppText>Cancel</AppText>
            </Button>
          ),
          headerRight: () => (
            <Button size="compact" disabled={!ready || saving} onPress={handleSave}>
              <AppText>Save</AppText>
            </Button>
          ),
        }}
      />
      {ready ? (
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          automaticallyAdjustKeyboardInsets
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-4 px-4 pb-32 pt-2"
        >
          <View className="pb-1">
            <AppText variant="title2">{title}</AppText>
            <AppText variant="subheadline" tone="secondary">
              {startedAt?.toLocaleDateString('en-US', {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
                year: 'numeric',
              })}
            </AppText>
          </View>
          {exerciseOrders.map((order) => (
            <ExerciseCard key={order} exerciseOrder={order} />
          ))}
          <Button
            variant="secondary"
            onPress={() =>
              router.push({ pathname: '/exercise-picker', params: { target: 'workout' } })
            }
          >
            <AppText>Add Exercise</AppText>
          </Button>
        </ScrollView>
      ) : null}
    </View>
  );
}
