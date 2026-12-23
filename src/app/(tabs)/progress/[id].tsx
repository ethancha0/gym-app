import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { Screen } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { GroupedList, ListRow } from '@/components/ui/grouped-list';
import { InfoButton } from '@/components/ui/info-button';
import { LineChart } from '@/components/ui/line-chart';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { AppText } from '@/components/ui/text';
import {
  getHiddenInsights,
  getPlans,
  loadHistories,
  setExerciseMuted,
} from '@/db/repositories/training';
import { formatVolume, formatWeight } from '@/domain/format';
import { trend } from '@/domain/insights';
import { defaultFocus, focusGuide } from '@/domain/progression';
import {
  bestSet,
  currentMax,
  daysBetween,
  lbOf,
  personalRecords,
  sessionVolume,
  setsLabel,
  shortDate,
  topSets,
  weightKey,
  workingSets,
  type Confidence,
  type ExerciseHistory,
  type Explanation,
  type Session,
} from '@/domain/training';
import { useFocusLoad } from '@/hooks/use-focus-load';

type Metric = 'Est. 1RM' | 'Volume' | 'Heaviest' | 'Best Set' | 'Total Reps';

/** What a session scores on each metric; null leaves it off the chart. */
const METRIC: Record<Metric, (s: Session) => number | null> = {
  'Est. 1RM': (s) => bestSet(s)?.value ?? null,
  Volume: (s) => sessionVolume(s) || null,
  Heaviest: (s) => lbOf(topSets(s)[0]) || null,
  'Best Set': (s) => Math.max(...workingSets(s).map((x) => x.reps!)),
  'Total Reps': (s) => workingSets(s).reduce((sum, x) => sum + x.reps!, 0),
};

const BARS: Record<Confidence, number> = { low: 1, medium: 2, high: 3 };
const CHART_DAYS = 365;

async function loadExercise(id: number) {
  const now = new Date();
  const [[history], plans, hidden] = await Promise.all([
    loadHistories([id]),
    getPlans(),
    getHiddenInsights(),
  ]);
  if (!history) return { now, history: null };
  // The target for the kind of day you did last, the same as the workout shows.
  const focus = defaultFocus(history, null);
  return {
    now,
    history,
    muted: hidden.mutedExercises.includes(id),
    max: currentMax(history, now),
    trend: trend(history, now),
    focus,
    target: focusGuide(history, plans.get(id) ?? null, focus, now).target,
    records: personalRecords(history),
  };
}

export default function ExerciseDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const exerciseId = Number(id);
  const load = useCallback(() => loadExercise(exerciseId), [exerciseId]);
  const data = useFocusLoad(load);
  const [picked, setPicked] = useState<Metric | null>(null);
  const [mutedHere, setMutedHere] = useState<boolean | null>(null);

  if (!data) return <Screen />;
  if (!data.history) {
    return (
      <Screen>
        <AppText tone="secondary">No finished sets for this exercise yet.</AppText>
      </Screen>
    );
  }

  const { now, history, max, target, records } = data;
  const sessions = history.sessions.filter((s) => workingSets(s).length > 0);
  const weighted = sessions.some((s) => lbOf(topSets(s)[0]) > 0);
  const metrics: Metric[] = !weighted
    ? ['Best Set', 'Total Reps']
    : max
      ? ['Est. 1RM', 'Volume', 'Heaviest']
      : ['Heaviest', 'Volume'];
  const metric = picked && metrics.includes(picked) ? picked : metrics[0];
  const showsMax = metric === 'Est. 1RM' && max != null;
  const muted = mutedHere ?? data.muted;

  return (
    <Screen>
      <Stack.Screen options={{ title: '' }} />
      <View>
        <AppText variant="largeTitle">{history.name}</AppText>
        <AppText variant="subheadline" tone="secondary">
          {history.equipment.replaceAll('_', ' ')} · {sessions.length}{' '}
          {sessions.length === 1 ? 'session' : 'sessions'}
        </AppText>
      </View>

      {sessions.length > 0 ? (
        <>
          <SegmentedControl
            options={metrics}
            value={metric}
            onChange={setPicked}
            accessibilityLabel="Chart"
          />
          <Card className="gap-3">
            <View className="-mr-2.5 flex-row items-start justify-between">
              <Headline metric={metric} sessions={sessions} now={now} maxValue={max?.value} />
              {showsMax ? <InfoButton explanation={max.explanation} about="estimated 1RM" /> : null}
            </View>
            {showsMax ? (
              <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <AppText variant="subheadline" numeric>
                  Likely {max.low} to {max.high}
                </AppText>
                <View className="flex-row items-center gap-2">
                  <View className="flex-row gap-[3px]">
                    {[1, 2, 3].map((n) => (
                      <View
                        key={n}
                        className={
                          n <= BARS[max.confidence]
                            ? 'h-1.5 w-3 rounded-full bg-accent'
                            : 'h-1.5 w-3 rounded-full bg-surface-high'
                        }
                      />
                    ))}
                  </View>
                  <AppText variant="subheadline">
                    {max.confidence[0].toUpperCase() + max.confidence.slice(1)} confidence
                  </AppText>
                </View>
              </View>
            ) : null}
            <Chart
              history={history}
              metric={metric}
              now={now}
              range={showsMax ? { low: max.low, high: max.high, value: max.value } : null}
            />
          </Card>
        </>
      ) : null}

      <GroupedList>
        <ClaimRow
          title={data.trend.title}
          detail={data.trend.detail}
          explanation={data.trend.explanation}
          about="trend"
        />
        {target ? (
          <ClaimRow
            title={`Next ${data.focus} day: ${target.short}`}
            detail={target.line}
            explanation={target.explanation}
            about="next target"
          />
        ) : null}
      </GroupedList>

      <RecordTiles history={history} records={records} now={now} />

      <GroupedList header="Recent sessions">
        {sessions
          .slice(-5)
          .reverse()
          .map((s) => {
            const best = max ? bestSet(s) : null;
            return (
              <ListRow
                key={s.workoutId}
                title={shortDate(s.date, now)}
                subtitle={setsLabel(workingSets(s))}
                value={best ? String(Math.round(best.value)) : undefined}
              />
            );
          })}
      </GroupedList>

      {muted ? (
        <Button
          variant="secondary"
          onPress={async () => {
            await setExerciseMuted(exerciseId, false);
            setMutedHere(false);
          }}
        >
          <AppText>Turn Nudges Back On</AppText>
        </Button>
      ) : null}
    </Screen>
  );
}

function Headline({
  metric,
  sessions,
  now,
  maxValue,
}: {
  metric: Metric;
  sessions: Session[];
  now: Date;
  maxValue: number | undefined;
}) {
  const last = sessions[sessions.length - 1];
  const value = metric === 'Est. 1RM' && maxValue != null ? maxValue : (METRIC[metric](last) ?? 0);
  const unit = metric === 'Best Set' || metric === 'Total Reps' ? 'reps' : 'lb';
  return (
    <View className="flex-1">
      <AppText variant="subheadline" tone="secondary">
        {metric === 'Est. 1RM' ? 'Estimated 1RM' : `${metric}, ${shortDate(last.date, now)}`}
      </AppText>
      <View className="flex-row items-baseline gap-1.5">
        <AppText numeric className="text-[48px] font-bold leading-[56px]">
          {metric === 'Heaviest' ? formatWeight(value) : formatVolume(value)}
        </AppText>
        <AppText variant="title3" tone="secondary">
          {unit}
        </AppText>
      </View>
    </View>
  );
}

function Chart({
  history,
  metric,
  now,
  range,
}: {
  history: ExerciseHistory;
  metric: Metric;
  now: Date;
  range: { low: number; high: number; value: number } | null;
}) {
  const all = history.sessions
    .filter((s) => workingSets(s).length > 0)
    .flatMap((s) => {
      const value = METRIC[metric](s);
      return value == null ? [] : [{ date: s.date, value }];
    });
  // The last year, or everything if there's hardly anything in it.
  const lastYear = all.filter((p) => daysBetween(p.date, now) < CHART_DAYS);
  const points = lastYear.length >= 2 ? lastYear : all;
  if (points.length < 2) {
    return (
      <AppText variant="subheadline" tone="secondary">
        One more session and there’ll be a chart here.
      </AppText>
    );
  }
  const at = range ? points.findLast((p) => Math.round(p.value) === range.value) : undefined;
  const longest = points
    .slice(1)
    .map((p, i) => daysBetween(points[i].date, p.date))
    .reduce((a, b) => Math.max(a, b), 0);
  return (
    <View className="gap-2">
      <LineChart
        points={points}
        range={range && at ? { date: at.date, low: range.low, high: range.high } : null}
        accessibilityLabel={`${metric} over ${points.length} sessions, from ${Math.round(points[0].value)} to ${Math.round(points[points.length - 1].value)}`}
      />
      {longest >= 60 ? (
        <AppText variant="footnote" tone="secondary">
          Dashed line: a break of up to {Math.round(longest / 30)} months
        </AppText>
      ) : null}
    </View>
  );
}

/** A claim with its info icon. */
function ClaimRow({
  title,
  detail,
  explanation,
  about,
}: {
  title: string;
  detail: string;
  explanation: Explanation | null;
  about: string;
}) {
  return (
    <View className="min-h-[58px] flex-row items-center py-2 pl-4 pr-1.5">
      <View className="flex-1">
        <AppText variant="headline">{title}</AppText>
        <AppText variant="subheadline" tone="secondary" numeric>
          {detail}
        </AppText>
      </View>
      {explanation ? <InfoButton explanation={explanation} about={about} /> : null}
    </View>
  );
}

function RecordTiles({
  history,
  records,
  now,
}: {
  history: ExerciseHistory;
  records: ReturnType<typeof personalRecords>;
  now: Date;
}) {
  const when = (r: { date: Date; matched: boolean }) =>
    `${r.matched ? 'Matched ' : ''}${shortDate(r.date, now)}`;
  const last = history.sessions.findLast((s) => workingSets(s).length > 0);
  const top = last ? topSets(last)[0] : null;
  const repsAt = top && lbOf(top) > 0 ? records.repsAt.get(weightKey(lbOf(top))) : null;

  const tiles: { label: string; value: ReactNode; detail: string }[] = [];
  if (records.estimate) {
    tiles.push({
      label: 'Estimated 1RM',
      value: `${Math.round(records.estimate.value)} lb`,
      detail: when(records.estimate),
    });
  }
  if (records.heaviest) {
    tiles.push({
      label: 'Heaviest set',
      value: setsLabel([records.heaviest.set]),
      detail: when(records.heaviest),
    });
  }
  if (records.mostReps) {
    tiles.push({
      label: 'Most reps',
      value: String(records.mostReps.value),
      detail: when(records.mostReps),
    });
  }
  if (repsAt && top) {
    tiles.push({
      label: `Most reps at ${formatWeight(top.weight!)}`,
      value: String(repsAt.reps),
      detail: shortDate(repsAt.date, now),
    });
  }
  if (records.volume) {
    tiles.push({
      label: 'Session volume',
      value: `${formatVolume(records.volume.value)} lb`,
      detail: shortDate(records.volume.date, now),
    });
  }
  if (tiles.length === 0) return null;

  return (
    <View className="gap-3">
      <AppText variant="title3" className="pt-1.5">
        Personal records
      </AppText>
      <View className="flex-row flex-wrap gap-3">
        {tiles.map((t) => (
          <Card key={t.label} className="min-w-[45%] flex-1 px-3.5 py-3">
            <AppText variant="footnote" tone="secondary">
              {t.label}
            </AppText>
            <AppText variant="title2" numeric>
              {t.value}
            </AppText>
            <AppText variant="footnote" tone="secondary">
              {t.detail}
            </AppText>
          </Card>
        ))}
      </View>
    </View>
  );
}
