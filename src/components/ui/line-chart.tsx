import { useState } from 'react';
import { View } from 'react-native';

import { AppText } from '@/components/ui/text';
import { layoutChart, type ChartPoint } from '@/domain/chart';
import { formatVolume } from '@/domain/format';

const HEIGHT = 160;
/** Space on the right for the y-axis labels. */
const AXIS = 44;
const DOT = 8;

type LineChartProps = {
  /** Oldest first, at least one. */
  points: ChartPoint[];
  /** Shaded range at the point with this date, e.g. the likely 1RM range. */
  range?: { date: Date; low: number; high: number } | null;
  accessibilityLabel: string;
};

/**
 * Line chart made of plain Views: a line is a 2pt-high View, rotated around
 * its left end. That avoids a drawing library, whose native code would need a
 * new build of the app on the phone.
 */
export function LineChart({ points, range, accessibilityLabel }: LineChartProps) {
  // The width isn't known until iOS has laid the view out.
  const [width, setWidth] = useState(0);
  const plot = Math.max(0, width - AXIS - DOT);
  const chart =
    width > 0 && points.length > 0
      ? layoutChart(points, { width: plot, height: HEIGHT }, range ? [range.low, range.high] : [])
      : null;
  const rangeDot =
    chart && range
      ? chart.dots[points.findIndex((p) => p.date.getTime() === range.date.getTime())]
      : undefined;

  const multiYear =
    points.length > 0 &&
    points[0].date.getFullYear() !== points[points.length - 1].date.getFullYear();
  const dateLabel = (d: Date) =>
    d.toLocaleDateString('en-US', {
      month: 'short',
      ...(multiYear ? { year: '2-digit' } : { day: 'numeric' }),
    });

  return (
    <View
      accessible
      role="img"
      accessibilityLabel={accessibilityLabel}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      <View style={{ height: HEIGHT }}>
        {chart?.ticks.map((tick) => (
          <View
            key={tick}
            className="absolute left-0 right-0 flex-row items-center"
            style={{ top: chart.y(tick) - 8, height: 16 }}
          >
            <View className="h-[0.5px] flex-1 bg-separator" />
            <AppText
              variant="caption"
              tone="secondary"
              numeric
              className="text-right"
              style={{ width: AXIS - 8 }}
            >
              {formatVolume(tick)}
            </AppText>
          </View>
        ))}

        {/* Everything below is shifted by half a dot so the first isn't cut off. */}
        <View className="absolute" style={{ left: DOT / 2, top: 0, width: plot, height: HEIGHT }}>
          {chart && range && rangeDot ? (
            <View
              className="absolute rounded-input bg-accent opacity-25"
              style={{
                left: rangeDot.x - 7,
                width: 14,
                top: chart.y(range.high),
                height: chart.y(range.low) - chart.y(range.high),
              }}
            />
          ) : null}
          {chart?.lines.map((line, i) => (
            <View
              key={i}
              className="absolute h-[2px] flex-row gap-1 overflow-hidden"
              style={{
                left: line.x,
                top: line.y - 1,
                width: line.length,
                transformOrigin: 'left center',
                transform: [{ rotate: `${line.angle}rad` }],
              }}
            >
              {line.gapDays == null ? (
                <View className="flex-1 bg-accent" />
              ) : (
                // Dashes drawn one by one: iOS renders a dashed border on a
                // rotated line as solid at some angles.
                Array.from({ length: Math.ceil(line.length / 8) }, (_, d) => (
                  <View key={d} className="h-[2px] w-1 bg-label-secondary" />
                ))
              )}
            </View>
          ))}
          {chart?.dots.map((dot, i) => (
            <View
              key={i}
              className="absolute rounded-full bg-accent"
              style={{ left: dot.x - DOT / 2, top: dot.y - DOT / 2, width: DOT, height: DOT }}
            />
          ))}
        </View>
      </View>
      {points.length > 1 ? (
        <View className="flex-row justify-between pt-2" style={{ paddingRight: AXIS }}>
          <AppText variant="caption" tone="secondary">
            {dateLabel(points[0].date)}
          </AppText>
          <AppText variant="caption" tone="secondary">
            {dateLabel(points[points.length - 1].date)}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}
