import { View } from 'react-native';

import { Card } from '@/components/ui/card';
import { AppText } from '@/components/ui/text';
import { cn } from '@/lib/utils';

/** Sunday to Saturday of this week; days with a workout are filled. */
export function WeekStrip({ workoutDates, now }: { workoutDates: Date[]; now: Date }) {
  const done = new Set(workoutDates.map((d) => d.toDateString()));
  const days = Array.from(
    { length: 7 },
    (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay() + i),
  );
  return (
    <Card className="flex-row justify-between">
      {days.map((day) => {
        const trained = done.has(day.toDateString());
        const today = day.toDateString() === now.toDateString();
        const name = day.toLocaleDateString('en-US', { weekday: 'long' });
        return (
          <View
            key={day.getTime()}
            accessible
            accessibilityLabel={`${name}${today ? ', today' : ''}${trained ? ', trained' : ''}`}
            className="items-center gap-1.5"
          >
            <AppText variant="footnote" tone={today ? 'accent' : 'secondary'}>
              {name[0]}
            </AppText>
            <View
              className={cn(
                'h-[34px] w-[34px] items-center justify-center rounded-full border',
                trained
                  ? 'border-accent bg-accent'
                  : today
                    ? 'border-2 border-accent'
                    : 'border-separator',
              )}
            >
              <AppText
                variant="subheadline"
                tone={trained ? 'onAccent' : today ? 'primary' : 'secondary'}
                numeric
              >
                {day.getDate()}
              </AppText>
            </View>
          </View>
        );
      })}
    </Card>
  );
}
