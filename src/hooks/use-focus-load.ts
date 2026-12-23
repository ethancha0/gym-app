import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

/**
 * Loads data each time the screen comes into view, keeping the old data until
 * the new arrives. Used for the training math instead of useLiveQuery: it reads
 * the whole log, and a CSV import would re-run a live query for every row.
 *
 * `load` must be a stable function (defined outside the component, or useCallback).
 */
export function useFocusLoad<T>(load: () => Promise<T>): T | null {
  const [data, setData] = useState<T | null>(null);
  useFocusEffect(
    useCallback(() => {
      let current = true;
      load().then((result) => {
        // Ignore a slow result that arrives after leaving the screen.
        if (current) setData(result);
      });
      return () => {
        current = false;
      };
    }, [load]),
  );
  return data;
}
