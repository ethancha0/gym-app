import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { SectionHeader } from '@/components/ui/section-header';
import { AppText } from '@/components/ui/text';
import { loadHistories } from '@/db/repositories/training';
import { isActive, trend } from '@/domain/insights';
import { currentMax, shortDate } from '@/domain/training';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { cn } from '@/lib/utils';

type Row = { id: number; name: string; detail: string; value: string };
type Item =
  | { type: 'header'; key: string; title: string }
  | { type: 'row'; key: string; row: Row; first: boolean; last: boolean };

async function loadItems(): Promise<Item[]> {
  const now = new Date();
  const histories = (await loadHistories()).sort(
    (a, b) => +b.sessions[b.sessions.length - 1].date - +a.sessions[a.sessions.length - 1].date,
  );
  const section = (title: string, list: typeof histories, active: boolean): Item[] =>
    list.length === 0
      ? []
      : [
          { type: 'header', key: title, title },
          ...list.map((h, i): Item => {
            const last = shortDate(h.sessions[h.sessions.length - 1].date, now);
            const sessions = `${h.sessions.length} ${h.sessions.length === 1 ? 'session' : 'sessions'}`;
            const max = active ? currentMax(h, now) : null;
            return {
              type: 'row',
              key: String(h.id),
              first: i === 0,
              last: i === list.length - 1,
              row: {
                id: h.id,
                name: h.name,
                detail: active ? trend(h, now).title : `${sessions} · ${last}`,
                value: max ? `${max.value} lb` : '',
              },
            };
          }),
        ];
  return [
    ...section(
      'Training now',
      histories.filter((h) => isActive(h, now)),
      true,
    ),
    ...section(
      'Everything else',
      histories.filter((h) => !isActive(h, now)),
      false,
    ),
  ];
}

export default function ProgressScreen() {
  const items = useFocusLoad(loadItems);
  if (!items) return <View className="flex-1 bg-background" />;
  if (items.length === 0) {
    return (
      <View className="flex-1 bg-background px-4 pt-40">
        <AppText tone="secondary" className="text-center">
          Finish a workout to see your progress here.
        </AppText>
      </View>
    );
  }

  return (
    <FlashList
      data={items}
      keyExtractor={(item) => item.key}
      getItemType={(item) => item.type}
      contentInsetAdjustmentBehavior="automatic"
      className="bg-background"
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
      renderItem={({ item }) => {
        if (item.type === 'header') return <SectionHeader title={item.title} className="pt-5" />;
        const { row } = item;
        return (
          <Pressable
            onPress={() => router.push(`/progress/${row.id}`)}
            role="button"
            className={cn(
              'min-h-[58px] flex-row items-center gap-3 bg-surface px-4 py-2.5 active:bg-surface-raised',
              item.first && 'rounded-t-card',
              item.last ? 'rounded-b-card' : 'border-b-[0.5px] border-separator',
            )}
          >
            <View className="flex-1">
              <AppText numberOfLines={1}>{row.name}</AppText>
              <AppText variant="subheadline" tone="secondary" numeric numberOfLines={1}>
                {row.detail}
              </AppText>
            </View>
            {row.value ? (
              <AppText tone="secondary" numeric>
                {row.value}
              </AppText>
            ) : null}
            <Icon
              name="chevron.right"
              size={13}
              weight="semibold"
              className="text-label-tertiary"
            />
          </Pressable>
        );
      }}
    />
  );
}
