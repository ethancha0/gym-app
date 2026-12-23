import { useIsFocused, useRouter } from 'expo-router';
import { useEffect } from 'react';

// The app launches at "/", but the tabs live at /today, /routines, ...
// Every URL needs a matching file, so this one forwards "/" to the Today tab.
//
// This would normally be `<Redirect href="/today" />`, but in expo-router
// 58.1.x a <Redirect> on a screen that a Stack.Protected guard falls back to
// never runs, leaving a black screen (https://github.com/expo/expo/issues/55445).
// Go back to <Redirect> once that's fixed.
export default function Index() {
  const router = useRouter();
  const isFocused = useIsFocused();

  useEffect(() => {
    if (isFocused) router.replace('/today');
  }, [isFocused, router]);

  return null;
}
