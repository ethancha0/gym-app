import { Pressable, View } from 'react-native';

import { Card } from '@/components/ui/card';
import { AppText } from '@/components/ui/text';
import { isSameDay, weekDays } from '@/domain/week';
import { cn } from '@/lib/utils';

type WeekStripProps = {
  workoutDates: Date[];
  now: Date;
  /** The day whose workouts are showing. */
  selected: Date;
  onSelect: (day: Date) => void;
};

/**
 * Sunday to Saturday of this week; days with a workout are filled. Tap a day
 * to select it. Days that haven't happened yet can't be tapped.
 */
export function WeekStrip({ workoutDates, now, selected, onSelect }: WeekStripProps) {
  const done = new Set(workoutDates.map((d) => d.toDateString()));
  return (
    <Card className="flex-row px-2 py-2.5">
      {weekDays(now).map((day) => {
        const trained = done.has(day.toDateString());
        const today = isSameDay(day, now);
        const isSelected = isSameDay(day, selected);
        const future = day > now;
        const name = day.toLocaleDateString('en-US', { weekday: 'long' });
        return (
          <Pressable
            key={day.getTime()}
            onPress={() => onSelect(day)}
            disabled={future}
            role="button"
            accessibilityLabel={`${name}${today ? ', today' : ''}${trained ? ', trained' : ''}`}
            accessibilityState={{ selected: isSelected, disabled: future }}
            className={cn(
              'flex-1 items-center gap-1.5 rounded-input py-1.5',
              isSelected ? 'bg-surface-raised' : 'active:bg-surface-raised',
            )}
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
          </Pressable>
        );
      })}
    </Card>
  );
}
