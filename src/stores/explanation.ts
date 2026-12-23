import { router } from 'expo-router';
import { create } from 'zustand';

import type { Insight } from '@/domain/insights';
import type { Explanation } from '@/domain/training';

// What the "How this was worked out" sheet is showing. The sheet is a route,
// and routes only take text params, so the content is passed through a store.

type State = {
  explanation: Explanation | null;
  /** Set when it came from the homepage, so the sheet can offer to hide it. */
  insight: Insight | null;
};

export const useExplanation = create<State>()(() => ({ explanation: null, insight: null }));

export function openExplanation(explanation: Explanation, insight: Insight | null = null) {
  useExplanation.setState({ explanation, insight });
  router.push('/explanation');
}
