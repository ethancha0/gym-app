import { IconButton } from '@/components/ui/icon-button';
import type { Insight } from '@/domain/insights';
import type { Explanation } from '@/domain/training';
import { openExplanation } from '@/stores/explanation';

type InfoButtonProps = {
  explanation: Explanation;
  insight?: Insight;
  /** What's being explained, for VoiceOver: "estimated 1RM". */
  about: string;
};

/** The ⓘ next to anything the app worked out. Opens how it was worked out. */
export function InfoButton({ explanation, insight, about }: InfoButtonProps) {
  return (
    <IconButton
      icon="info.circle"
      size={20}
      iconClassName="text-label-secondary"
      accessibilityLabel={`How this was worked out: ${about}`}
      onPress={() => openExplanation(explanation, insight)}
    />
  );
}
