import { Pressable, View } from 'react-native';

import { InfoButton } from '@/components/ui/info-button';
import { AppText } from '@/components/ui/text';
import { EFFORT_LABELS, EFFORTS } from '@/domain/exercise';
import type { Explanation } from '@/domain/training';
import { cn } from '@/lib/utils';
import { useActiveWorkout } from '@/stores/active-workout';

const EXPLANATION: Explanation = {
  claim: 'Your rating makes the 1RM more accurate',
  looked: [
    { label: 'Light', value: 'Clean reps left' },
    { label: 'Till failure', value: 'No clean reps left' },
    { label: 'Beyond failure', value: 'Partials at the end' },
  ],
  how: 'The 1RM formula assumes failure. Skip this and so does the app.',
  caveat: 'Log only clean reps, or your 1RM reads too high.',
};

/** Shown under an exercise once all its sets are done. Skipping it is fine. */
export function EffortPicker({ exerciseOrder }: { exerciseOrder: number }) {
  const effort = useActiveWorkout(
    (s) => s.exercises.find((e) => e.exerciseOrder === exerciseOrder)?.effort ?? null,
  );
  const setEffort = useActiveWorkout((s) => s.setEffort);

  return (
    <View className="mt-2 gap-1.5 border-t-[0.5px] border-separator px-1 pt-1">
      <View className="flex-row items-center justify-between">
        <AppText variant="subheadline" className="font-semibold">
          How hard was your last set?
        </AppText>
        <InfoButton explanation={EXPLANATION} about="effort rating" />
      </View>
      <View className="flex-row gap-2">
        {EFFORTS.map((value) => {
          const selected = effort === value;
          // Dashed = what's assumed if you don't tap anything.
          const assumed = effort == null && value === 'till_failure';
          const { title, detail } = EFFORT_LABELS[value];
          const tone = selected ? 'onAccent' : assumed ? 'secondary' : 'primary';
          return (
            <Pressable
              key={value}
              // Tapping the selected one clears it.
              onPress={() => setEffort(exerciseOrder, selected ? null : value)}
              role="button"
              accessibilityLabel={`${title}. ${detail}${assumed ? '. Assumed if skipped' : ''}`}
              accessibilityState={{ selected }}
              className={cn(
                'min-h-[56px] flex-1 items-center justify-center rounded-input border px-1 py-2 active:opacity-70',
                selected && 'border-transparent bg-accent',
                assumed && 'border-dashed border-label-secondary',
                !selected && !assumed && 'border-transparent bg-surface-raised',
              )}
            >
              <AppText variant="subheadline" tone={tone} className="text-center font-semibold">
                {title}
              </AppText>
              <AppText variant="footnote" tone={tone} className="text-center">
                {detail}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      <AppText variant="footnote" tone="secondary">
        {effort
          ? 'Saved as your rating. Tap it again to clear.'
          : 'Skip this and it counts as Till failure, assumed.'}
      </AppText>
    </View>
  );
}
