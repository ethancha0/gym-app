import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { router } from 'expo-router';
import { useState } from 'react';

import { InsightCard, InsightRow } from '@/components/insights/insight-card';
import { WeekStrip } from '@/components/insights/week-strip';
import { Screen } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { GroupedList, ListRow } from '@/components/ui/grouped-list';
import { AppText } from '@/components/ui/text';
import { ElapsedTime } from '@/components/workout/elapsed-time';
import { routinesWithExercisesQuery } from '@/db/repositories/routines';
import {
  getHiddenInsights,
  getRoutineLastDone,
  getWorkoutDates,
  loadHistories,
} from '@/db/repositories/training';
import { activeWorkoutQuery, historyQuery } from '@/db/repositories/workouts';
import { workoutLine } from '@/domain/format';
import { homeInsights } from '@/domain/insights';
import { isSameDay, weekDays } from '@/domain/week';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { startOrResumeWorkout } from '@/lib/start-workout';

async function loadToday() {
  const now = new Date();
  const [histories, workoutDates, hidden, lastDone, weekWorkouts] = await Promise.all([
    loadHistories(),
    getWorkoutDates(),
    getHiddenInsights(),
    getRoutineLastDone(),
    historyQuery(weekDays(now)[0]),
  ]);
  return {
    now,
    workoutDates,
    lastDone,
    weekWorkouts,
    insights: homeInsights(histories, workoutDates, now, hidden),
  };
}

export default function TodayScreen() {
  const { data: active } = useLiveQuery(activeWorkoutQuery());
  const { data: routines } = useLiveQuery(routinesWithExercisesQuery());
  const today = useFocusLoad(loadToday);
  const inProgress = active[0];

  // The day tapped in the week strip. Null means today, so the selection moves
  // on by itself at midnight; a day from a week that has ended is ignored.
  const [pickedDay, setPickedDay] = useState<Date | null>(null);

  // Up next: the routine done longest ago (never done comes first). sort() is
  // stable, so ties keep the order of the Routines tab.
  const lastDone = (id: number) => today?.lastDone.get(id)?.getTime() ?? 0;
  const [upNext, ...otherRoutines] = [...routines]
    .filter((r) => r.exercises.length > 0)
    .sort((a, b) => lastDone(a.id) - lastDone(b.id));

  return (
    <Screen>
      {today ? (
        <AppText variant="subheadline" tone="secondary" className="-mt-2">
          {today.now.toLocaleDateString('en-US', {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
          })}
        </AppText>
      ) : null}

      {inProgress ? (
        <Card className="gap-3">
          <AppText variant="footnote" tone="secondary">
            Workout in progress
          </AppText>
          <AppText variant="title2">{inProgress.routineName ?? 'Workout'}</AppText>
          <ElapsedTime startedAt={inProgress.startedAt} />
          <Button onPress={() => router.push('/workout')}>
            <AppText>Resume Workout</AppText>
          </Button>
        </Card>
      ) : upNext && today ? (
        <Card className="gap-3.5">
          <AppText variant="footnote" tone="secondary" className="-mb-2.5">
            Up next
          </AppText>
          <AppText variant="title2" className="-mb-2.5">
            {upNext.name}
          </AppText>
          <AppText variant="subheadline" tone="secondary" numberOfLines={2}>
            {upNext.exercises.map((e) => e.exercise.name).join(', ')}
          </AppText>
          <Button onPress={() => startOrResumeWorkout(upNext.id)}>
            <AppText>Start Workout</AppText>
          </Button>
        </Card>
      ) : null}

      {today && today.workoutDates.length > 0 ? (
        <WeekWorkouts
          now={today.now}
          workoutDates={today.workoutDates}
          workouts={today.weekWorkouts}
          picked={pickedDay}
          onPick={setPickedDay}
        />
      ) : null}

      {today?.insights.main ? (
        <>
          <AppText variant="title3" className="pt-1.5">
            From your log
          </AppText>
          <InsightCard insight={today.insights.main} />
          {today.insights.others.length > 0 ? (
            <GroupedList>
              {today.insights.others.map((i) => (
                <InsightRow key={i.key} insight={i} />
              ))}
            </GroupedList>
          ) : null}
        </>
      ) : null}

      {!inProgress && otherRoutines.length > 0 ? (
        <GroupedList header="Other routines">
          {otherRoutines.map((r) => (
            <ListRow
              key={r.id}
              title={r.name}
              subtitle={`${r.exercises.length} ${r.exercises.length === 1 ? 'exercise' : 'exercises'}`}
              chevron
              onPress={() => startOrResumeWorkout(r.id)}
            />
          ))}
        </GroupedList>
      ) : null}

      {!inProgress ? (
        <Button variant="secondary" onPress={() => startOrResumeWorkout()}>
          <AppText>Start Empty Workout</AppText>
        </Button>
      ) : null}
    </Screen>
  );
}

type WeekWorkoutsProps = {
  now: Date;
  workoutDates: Date[];
  workouts: Awaited<ReturnType<typeof loadToday>>['weekWorkouts'];
  picked: Date | null;
  onPick: (day: Date | null) => void;
};

/** The week strip, with the selected day's workouts under it. */
function WeekWorkouts({ now, workoutDates, workouts, picked, onPick }: WeekWorkoutsProps) {
  const day = weekDays(now).find((d) => picked && isSameDay(d, picked)) ?? now;
  const isToday = isSameDay(day, now);
  const onDay = workouts.filter((w) => isSameDay(w.startedAt, day));
  const dayName = day.toLocaleDateString('en-US', { weekday: 'long' });

  return (
    <>
      <WeekStrip
        workoutDates={workoutDates}
        now={now}
        selected={day}
        onSelect={(d) => onPick(isSameDay(d, now) ? null : d)}
      />
      {onDay.length > 0 ? (
        <GroupedList header={isToday ? 'Done today' : dayName}>
          {onDay.map((w) => (
            <ListRow
              key={w.id}
              title={w.routineName ?? w.name ?? 'Workout'}
              subtitle={workoutLine(w)}
              chevron
              onPress={() => router.push(`/history/${w.id}`, { withAnchor: true })}
            />
          ))}
        </GroupedList>
      ) : !isToday ? (
        <GroupedList header={dayName}>
          <ListRow title="No workout" />
        </GroupedList>
      ) : null}
    </>
  );
}
