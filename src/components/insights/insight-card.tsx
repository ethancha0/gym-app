import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Card } from '@/components/ui/card';
import { InfoButton } from '@/components/ui/info-button';
import { AppText } from '@/components/ui/text';
import type { Insight } from '@/domain/insights';

/** Opens the exercise an insight is about, in the Progress tab. */
function openExercise(insight: Insight) {
  if (insight.exerciseId == null) return;
  // withAnchor loads the Progress list underneath, so Back has somewhere to go.
  router.push(`/progress/${insight.exerciseId}`, { withAnchor: true });
}

/** The homepage's main insight, with a small bar chart when it has one. */
export function InsightCard({ insight }: { insight: Insight }) {
  const most = Math.max(1, ...(insight.bars ?? []).map((b) => b.reps));
  return (
    <Card className="gap-3 pr-1.5">
      <View className="flex-row items-start">
        <Pressable
          onPress={() => openExercise(insight)}
          disabled={insight.exerciseId == null}
          role="button"
          className="flex-1 active:opacity-70"
        >
          {insight.exerciseName && insight.kind !== 'new_best' ? (
            <AppText variant="subheadline" tone="secondary">
              {insight.exerciseName}
            </AppText>
          ) : null}
          <AppText variant="title2">{insight.title}</AppText>
          {insight.bars ? null : (
            <AppText variant="subheadline" tone="secondary" className="pt-1">
              {insight.detail}
            </AppText>
          )}
        </Pressable>
        <InfoButton explanation={insight.explanation} insight={insight} about={insight.title} />
      </View>
      {insight.bars ? (
        <View accessible accessibilityLabel={insight.detail} className="gap-2 pr-2.5">
          {insight.bars.map((bar, i) => (
            <View key={bar.label} className="flex-row items-center gap-2.5">
              <AppText variant="footnote" tone="secondary" numeric className="w-12">
                {bar.label}
              </AppText>
              <View className="flex-1">
                <View
                  className={
                    i === insight.bars!.length - 1
                      ? 'h-[22px] rounded bg-accent'
                      : 'h-[22px] rounded bg-label-tertiary'
                  }
                  style={{ width: `${(bar.reps / most) * 100}%` }}
                />
              </View>
              <AppText variant="subheadline" numeric className="w-14 text-right">
                {bar.reps} {bar.reps === 1 ? 'rep' : 'reps'}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
      {insight.next ? (
        <AppText variant="subheadline" className="pr-2.5">
          {insight.next}
        </AppText>
      ) : null}
    </Card>
  );
}

/** A smaller insight, one row in a GroupedList. */
export function InsightRow({ insight }: { insight: Insight }) {
  return (
    <View className="flex-row items-center py-2 pl-4 pr-1.5">
      <Pressable
        onPress={() => openExercise(insight)}
        disabled={insight.exerciseId == null}
        role="button"
        className="flex-1 active:opacity-70"
      >
        {insight.tone === 'nudge' && insight.exerciseName ? (
          <AppText variant="footnote" tone="secondary" numberOfLines={1}>
            {insight.exerciseName}
          </AppText>
        ) : null}
        <AppText variant="headline">{insight.title}</AppText>
        <AppText variant="subheadline" tone="secondary" numeric>
          {insight.detail}
        </AppText>
      </Pressable>
      <InfoButton explanation={insight.explanation} insight={insight} about={insight.title} />
    </View>
  );
}
