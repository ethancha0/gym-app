import { Stack } from 'expo-router';

import { largeTitleOptions } from '@/theme/navigation';

// Opening a workout from Today loads the list first, so Back returns to it.
export const unstable_settings = { anchor: 'index' };

// Each tab has its own stack so screens can push inside the tab
// while the tab bar stays visible.
export default function HistoryLayout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: 'History', ...largeTitleOptions }} />
      <Stack.Screen name="[id]" options={{ title: 'Workout' }} />
    </Stack>
  );
}
