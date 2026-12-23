import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useState } from 'react';
import { ActivityIndicator, Alert, Share, TextInput, View } from 'react-native';

import { Screen } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { GroupedList, ListRow } from '@/components/ui/grouped-list';
import { AppText } from '@/components/ui/text';
import {
  disconnectSheets,
  finishedWorkoutCount,
  outboxCountQuery,
  queueAllFinishedWorkouts,
  readSheetsStatus,
  sheetsSettingsQuery,
} from '@/db/repositories/sheets-sync';
import { isSheetsWebAppUrl, sheetsScript } from '@/domain/sheets';
import { connectSheets, createSheetsSecret, syncToSheets } from '@/lib/sheets-sync';
import { colors } from '@/theme/tokens';

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

const timeLabel = (d: Date) =>
  d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

async function shareSetupScript() {
  const secret = await createSheetsSecret();
  // The share sheet can copy it (Universal Clipboard pastes it on a Mac),
  // AirDrop it, or save it to Notes.
  await Share.share({ message: sheetsScript(secret) });
}

/** Sends the outbox and reports the outcome in an alert. */
async function sendNow() {
  const result = await syncToSheets();
  if ('error' in result) Alert.alert('Couldn’t reach the sheet', result.error);
  else if ('sent' in result)
    Alert.alert(
      'Sheet updated',
      result.sent ? `Sent ${plural(result.sent, 'workout')}.` : 'Nothing new to send.',
    );
}

export default function GoogleSheetsScreen() {
  const { data: settingRows } = useLiveQuery(sheetsSettingsQuery());
  const { data: outbox } = useLiveQuery(outboxCountQuery());
  const status = readSheetsStatus(settingRows);
  const pending = outbox[0]?.n ?? 0;
  const [busy, setBusy] = useState(false);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    try {
      await task();
    } catch (e) {
      Alert.alert('Something went wrong', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function confirmDisconnect() {
    Alert.alert(
      'Stop syncing?',
      'Workouts stop going to the sheet. Nothing already in the sheet or on this phone is deleted.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Stop Syncing', style: 'destructive', onPress: () => run(disconnectSheets) },
      ],
    );
  }

  function confirmResendAll() {
    Alert.alert(
      'Send all workouts?',
      'Every finished workout is sent again. Rows already in the sheet are replaced, not duplicated.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send All',
          onPress: () =>
            run(async () => {
              await queueAllFinishedWorkouts();
              await sendNow();
            }),
        },
      ],
    );
  }

  if (!status.url) return <SetUp busy={busy} run={run} />;

  return (
    <Screen>
      <GroupedList
        header="Status"
        footer={
          status.lastError ??
          'Each workout is sent when you finish it. Without signal it waits here and goes out the next time you open the app.'
        }
      >
        <ListRow
          title="Waiting to send"
          value={pending === 0 ? 'None' : plural(pending, 'workout')}
        />
        <ListRow
          title="Last sent"
          value={status.lastSyncedAt ? timeLabel(status.lastSyncedAt) : 'Never'}
        />
      </GroupedList>

      <GroupedList>
        <ListRow
          title="Send Now"
          onPress={busy ? undefined : () => run(sendNow)}
          trailing={busy ? <ActivityIndicator /> : undefined}
        />
        <ListRow title="Send All Workouts Again" onPress={busy ? undefined : confirmResendAll} />
      </GroupedList>

      <GroupedList footer="Needed again only if you set up a new sheet or replace the script.">
        <ListRow title="Share Setup Script" onPress={() => run(shareSetupScript)} />
      </GroupedList>

      <GroupedList>
        <ListRow title="Stop Syncing" onPress={busy ? undefined : confirmDisconnect} />
      </GroupedList>
    </Screen>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <View className="flex-row gap-3">
      <AppText variant="headline" tone="accent" className="w-5">
        {n}
      </AppText>
      <View className="flex-1 gap-2">{children}</View>
    </View>
  );
}

function SetUp({ busy, run }: { busy: boolean; run: (task: () => Promise<void>) => void }) {
  const [url, setUrl] = useState('');
  const trimmed = url.trim();
  const looksRight = isSheetsWebAppUrl(trimmed);

  function connect() {
    run(async () => {
      try {
        await connectSheets(trimmed);
      } catch (e) {
        Alert.alert('Couldn’t connect', (e as Error).message);
        return;
      }
      const total = await finishedWorkoutCount();
      if (total === 0) return;
      Alert.alert(
        'Connected',
        `Send the ${plural(total, 'workout')} already on this phone too, or only new ones from now on?`,
        [
          { text: 'Only New Ones', style: 'cancel' },
          {
            text: 'Send All',
            onPress: () =>
              run(async () => {
                await queueAllFinishedWorkouts();
                await sendNow();
              }),
          },
        ],
      );
    });
  }

  return (
    <Screen>
      <AppText tone="secondary">
        Sends every workout you finish to a Google Sheet of your own, in the same columns as the CSV
        export. Setup takes about five minutes, easiest on a computer.
      </AppText>

      <Card className="gap-4">
        <Step n={1}>
          <AppText>Create a Google Sheet (sheets.new in a browser).</AppText>
        </Step>
        <Step n={2}>
          <AppText>
            In the sheet, open Extensions → Apps Script. Replace the code there with the setup
            script, then save.
          </AppText>
          <Button variant="secondary" onSurface onPress={() => run(shareSetupScript)}>
            <AppText>Share Setup Script</AppText>
          </Button>
          <AppText variant="footnote" tone="secondary">
            Copy it here and paste on your Mac, or AirDrop it. It holds a secret key only this phone
            knows, so keep it to yourself.
          </AppText>
        </Step>
        <Step n={3}>
          <AppText>
            Deploy → New deployment. Type: Web app. Execute as: Me. Who has access: Anyone. Then
            Deploy and allow access.
          </AppText>
          <AppText variant="footnote" tone="secondary">
            Google warns that the app isn’t verified, because it’s your own script: choose Advanced
            → Go to (your project).
          </AppText>
        </Step>
        <Step n={4}>
          <AppText>Copy the Web app URL and paste it here.</AppText>
          <TextInput
            value={url}
            onChangeText={setUrl}
            placeholder="https://script.google.com/macros/s/…/exec"
            placeholderTextColor={colors.textTertiary}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="done"
            className="min-h-[44px] rounded-input bg-surface-high px-3 text-body text-label"
          />
          {trimmed && !looksRight ? (
            <AppText variant="footnote" tone="warning">
              That doesn’t look like a web app URL. It should start with
              https://script.google.com/macros/s/ and end with /exec.
            </AppText>
          ) : null}
          <Button onPress={connect} disabled={busy || !looksRight}>
            {busy ? <ActivityIndicator color={colors.onAccent} /> : <AppText>Connect</AppText>}
          </Button>
        </Step>
      </Card>
    </Screen>
  );
}
