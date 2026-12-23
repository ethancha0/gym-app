import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { Alert, View } from 'react-native';

import { Screen } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { AppText } from '@/components/ui/text';
import { getWorkoutWithSets } from '@/db/repositories/workouts';
import { formatDuration, formatWeight } from '@/domain/format';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { deleteFinishedWorkout } from '@/lib/edit-history';

// A finished workout. Edit opens it with the same fields as a live workout.
export default function WorkoutDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const workoutId = Number(id);
  // Reloads on return from the edit screen. (A live query here would miss set
  // changes: it only watches the workouts table.)
  const load = useCallback(async () => (await getWorkoutWithSets(workoutId)) ?? null, [workoutId]);
  const workout = useFocusLoad(load);

  if (!workout) return <Screen />;

  // Group the flat, ordered set list into one block per exercise.
  const groups: { order: number; name: string; sets: typeof workout.sets }[] = [];
  for (const s of workout.sets) {
    const last = groups[groups.length - 1];
    if (last?.order === s.exerciseOrder) last.sets.push(s);
    else groups.push({ order: s.exerciseOrder, name: s.exercise.name, sets: [s] });
  }

  const date = workout.startedAt.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
  // Imported workouts with no end time have finishedAt = startedAt.
  const duration =
    workout.finishedAt && workout.finishedAt.getTime() > workout.startedAt.getTime()
      ? ` · ${formatDuration(workout.finishedAt.getTime() - workout.startedAt.getTime())}`
      : '';
  const title = workout.routine?.name ?? workout.name ?? 'Workout';

  function handleDelete() {
    if (!workout) return;
    const count = `${workout.sets.length} ${workout.sets.length === 1 ? 'set' : 'sets'}`;
    Alert.alert(
      'Delete this workout?',
      `${title} on ${date}, with ${count}. This can’t be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteFinishedWorkout(workout);
            router.back();
          },
        },
      ],
    );
  }

  return (
    <Screen>
      <Stack.Screen
        options={{
          title,
          headerRight: () => (
            <Button
              variant="plain"
              size="compact"
              onPress={() =>
                router.push({ pathname: '/edit-workout', params: { id: String(workoutId) } })
              }
            >
              <AppText>Edit</AppText>
            </Button>
          ),
        }}
      />
      <View>
        <AppText variant="title2">{title}</AppText>
        <AppText variant="subheadline" tone="secondary">
          {date}
          {duration}
        </AppText>
      </View>
      {groups.map((g) => (
        <Card key={g.order} className="gap-1">
          <AppText variant="headline" className="pb-1">
            {g.name}
          </AppText>
          {g.sets.map((s, i) => (
            <View key={s.id} className="min-h-[32px] flex-row items-center">
              <AppText tone="secondary" numeric className="w-10">
                {i + 1}
              </AppText>
              <View className="flex-1">
                <AppText numeric>
                  {s.weight != null ? `${formatWeight(s.weight)} ${s.weightUnit}` : 'Bodyweight'}
                  {s.reps != null || s.durationSeconds == null ? ` × ${s.reps ?? 0}` : ''}
                  {s.durationSeconds != null ? ` · ${s.durationSeconds} s` : ''}
                </AppText>
                {s.notes ? (
                  <AppText variant="footnote" tone="secondary">
                    {s.notes}
                  </AppText>
                ) : null}
              </View>
            </View>
          ))}
        </Card>
      ))}
      <Button variant="secondary" onPress={handleDelete}>
        <AppText tone="destructive">Delete Workout</AppText>
      </Button>
    </Screen>
  );
}
