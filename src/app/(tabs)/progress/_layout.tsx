import { Stack } from 'expo-router';

import { largeTitleOptions } from '@/theme/navigation';

// Opening an exercise from Today loads the list first, so Back returns to it.
export const unstable_settings = { anchor: 'index' };

// Each tab has its own stack so screens can push inside the tab
// while the tab bar stays visible.
export default function ProgressLayout() {
  return (
    <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal' }}>
      <Stack.Screen name="index" options={{ title: 'Progress', ...largeTitleOptions }} />
      <Stack.Screen name="[id]" options={{ title: '' }} />
    </Stack>
  );
}
