import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { AppText } from '@/components/ui/text';
import { hideInsight, setExerciseMuted } from '@/db/repositories/training';
import { useExplanation } from '@/stores/explanation';

// The sheet behind every info icon. Short on purpose: the numbers, the rule,
// and why it could be wrong, readable in 5 to 10 seconds.
export default function ExplanationSheet() {
  const explanation = useExplanation((s) => s.explanation);
  const insight = useExplanation((s) => s.insight);
  if (!explanation) return null;

  return (
    <ScrollView className="flex-1" contentContainerClassName="gap-4 px-5 pb-10 pt-4">
      <View className="flex-row items-start justify-between gap-2">
        <AppText variant="title3" role="heading" className="flex-1 pt-2">
          {explanation.claim}
        </AppText>
        <Button variant="plain" className="px-2" onPress={() => router.back()}>
          <AppText className="font-semibold">Done</AppText>
        </Button>
      </View>

      <View className="rounded-input bg-surface-raised px-3 py-1">
        {explanation.looked.map((row) => (
          <View key={row.label} className="flex-row justify-between gap-4 py-2">
            <AppText variant="subheadline" tone="secondary" className="shrink">
              {row.label}
            </AppText>
            <AppText variant="subheadline" numeric className="shrink text-right">
              {row.value}
            </AppText>
          </View>
        ))}
      </View>

      <View className="gap-1.5">
        <AppText variant="subheadline">{explanation.how}</AppText>
        <AppText variant="subheadline" tone="secondary">
          <AppText variant="subheadline" tone="warning">
            Could be wrong:{' '}
          </AppText>
          {explanation.caveat}
        </AppText>
      </View>

      {insight ? (
        <View className="gap-2">
          <Button
            variant="secondary"
            onPress={async () => {
              await hideInsight(insight.key);
              router.back();
            }}
          >
            <AppText>Hide for 2 Weeks</AppText>
          </Button>
          {insight.tone === 'nudge' && insight.exerciseId != null ? (
            <Button
              variant="plain"
              onPress={async () => {
                await setExerciseMuted(insight.exerciseId!, true);
                router.back();
              }}
            >
              <AppText numberOfLines={1}>Stop nudges for {insight.exerciseName}</AppText>
            </Button>
          ) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}
