import { View } from 'react-native';

import { AppText } from '@/components/ui/text';
import { selectLastSetAt, useActiveWorkout } from '@/stores/active-workout';

import { ElapsedTime } from './elapsed-time';

/**
 * Time since the last finished set. It restarts by itself when a set gets its
 * numbers, and comes from the saved time of that set, so it's still right after
 * locking the phone or closing the app.
 */
export function RestStopwatch() {
  const lastSetAt = useActiveWorkout(selectLastSetAt);
  if (lastSetAt == null) return null;

  return (
    <View className="flex-row items-center justify-between border-b-[0.5px] border-separator px-5 py-2">
      <AppText variant="subheadline" tone="secondary">
        Since last set
      </AppText>
      <ElapsedTime startedAt={new Date(lastSetAt)} variant="title2" tone="accent" role="timer" />
    </View>
  );
}
