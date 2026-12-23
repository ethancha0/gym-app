import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';

import { Screen } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { GroupedList, ListRow } from '@/components/ui/grouped-list';
import { AppText } from '@/components/ui/text';
import {
  buildExportCsv,
  getDataCounts,
  planImport,
  runImport,
  type ImportPlan,
} from '@/db/repositories/data-transfer';
import { readSheetsStatus, sheetsSettingsQuery } from '@/db/repositories/sheets-sync';
import { CsvFormatError, parseWorkoutCsv } from '@/domain/csv';
import { pickCsvText, shareCsv } from '@/lib/csv-files';

type Counts = Awaited<ReturnType<typeof getDataCounts>>;

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

const shortDate = (d: Date) =>
  d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

// HANDOFF §4 "Your Data": what's stored here, export to CSV, import from CSV
// with a preview before anything is written.
export default function YourDataScreen() {
  const [counts, setCounts] = useState<Counts | null>(null);
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const [preview, setPreview] = useState<{ fileName: string; plan: ImportPlan } | null>(null);
  const { data: sheetsRows } = useLiveQuery(sheetsSettingsQuery());
  const sheets = readSheetsStatus(sheetsRows);

  const refreshCounts = useCallback(() => {
    getDataCounts().then(setCounts);
  }, []);
  useEffect(refreshCounts, [refreshCounts]);

  async function exportCsv() {
    setBusy('export');
    try {
      const { csv, workoutCount } = await buildExportCsv();
      if (workoutCount === 0) {
        Alert.alert('Nothing to export', 'Finish a workout first.');
        return;
      }
      await shareCsv(csv);
    } catch (e) {
      Alert.alert('Export failed', (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function chooseFile() {
    setBusy('import');
    try {
      const picked = await pickCsvText();
      if (!picked) return;
      const plan = await planImport(parseWorkoutCsv(picked.text));
      setPreview({ fileName: picked.name, plan });
    } catch (e) {
      const message =
        e instanceof CsvFormatError
          ? `${e.message} Pick a CSV exported from your old app or from this one.`
          : (e as Error).message;
      Alert.alert('Couldn’t read that file', message);
    } finally {
      setBusy(null);
    }
  }

  function confirmImport() {
    if (!preview) return;
    try {
      const result = runImport(preview.plan);
      setPreview(null);
      refreshCounts();
      Alert.alert(
        'Import complete',
        [
          `Added ${plural(result.workoutsAdded, 'workout')} and ${plural(result.setsAdded, 'set')}.`,
          result.exercisesCreated > 0
            ? `Created ${plural(result.exercisesCreated, 'exercise')}.`
            : null,
        ]
          .filter(Boolean)
          .join(' '),
      );
    } catch (e) {
      // The transaction rolled back: nothing from the file was saved.
      Alert.alert('Import failed', `Nothing was saved. ${(e as Error).message}`);
    }
  }

  return (
    <Screen>
      <GroupedList header="On this phone">
        <ListRow title="Workouts" value={counts ? counts.workouts.toLocaleString() : '–'} />
        <ListRow title="Sets" value={counts ? counts.sets.toLocaleString() : '–'} />
        <ListRow title="Exercises" value={counts ? counts.exercises.toLocaleString() : '–'} />
      </GroupedList>

      <GroupedList
        header="Export"
        footer="Every finished workout as a CSV, in the same format as your old app's export. Save it to Files or send it anywhere from the share sheet."
      >
        <ListRow
          title="Export CSV"
          onPress={busy ? undefined : exportCsv}
          trailing={busy === 'export' ? <ActivityIndicator /> : undefined}
        />
      </GroupedList>

      <GroupedList
        header="Automatic Backup"
        footer={
          sheets.lastError ??
          'Send each workout to a Google Sheet when you finish it, so a copy lives off this phone.'
        }
      >
        <ListRow
          title="Google Sheets"
          value={sheets.url ? (sheets.lastError ? 'Error' : 'On') : 'Off'}
          chevron
          onPress={() => router.push('/google-sheets')}
        />
      </GroupedList>

      <GroupedList
        header="Import"
        footer="Pick a CSV export. You'll see what's in it before anything is saved, and workouts already here are skipped."
      >
        <ListRow
          title="Import CSV…"
          onPress={busy || preview ? undefined : chooseFile}
          trailing={busy === 'import' ? <ActivityIndicator /> : undefined}
        />
      </GroupedList>

      {preview ? (
        <ImportPreview
          fileName={preview.fileName}
          plan={preview.plan}
          onConfirm={confirmImport}
          onCancel={() => setPreview(null)}
        />
      ) : null}
    </Screen>
  );
}

function ImportPreview({
  fileName,
  plan,
  onConfirm,
  onCancel,
}: {
  fileName: string;
  plan: ImportPlan;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { parsed } = plan;
  const nothingNew = plan.workouts.length === 0;
  const shownNames = plan.newExerciseNames.slice(0, 8);
  const moreNames = plan.newExerciseNames.length - shownNames.length;

  const skipped = [
    plan.duplicateWorkouts > 0 && `${plural(plan.duplicateWorkouts, 'workout')} already here`,
    parsed.emptyRowsSkipped > 0 && `${plural(parsed.emptyRowsSkipped, 'empty set')}`,
    parsed.emptyWorkoutsSkipped > 0 &&
      `${plural(parsed.emptyWorkoutsSkipped, 'workout')} with no logged sets`,
    parsed.badDateRows > 0 && `${plural(parsed.badDateRows, 'row')} with an unreadable date`,
    parsed.droppedValues > 0 &&
      `${plural(parsed.droppedValues, 'Kcal, Distance or Bodyweight value')} (not stored here)`,
  ].filter((s): s is string => !!s);

  return (
    <Card className="gap-3">
      <View>
        <AppText variant="headline">{fileName}</AppText>
        <AppText variant="subheadline" tone="secondary">
          {plural(parsed.rowCount, 'row')}
        </AppText>
      </View>

      {nothingNew ? (
        <AppText>Everything in this file is already here.</AppText>
      ) : (
        <View className="gap-1">
          <AppText>
            {plural(plan.workouts.length, 'workout')} · {plural(plan.setCount, 'set')}
          </AppText>
          {plan.firstDate && plan.lastDate ? (
            <AppText variant="subheadline" tone="secondary">
              {shortDate(plan.firstDate)} – {shortDate(plan.lastDate)}
            </AppText>
          ) : null}
          {plan.matchedExercises > 0 ? (
            <AppText variant="subheadline" tone="secondary">
              {plural(plan.matchedExercises, 'exercise')} matched to ones in the app
            </AppText>
          ) : null}
        </View>
      )}

      {!nothingNew && plan.newExerciseNames.length > 0 ? (
        <View className="gap-1">
          <AppText variant="subheadline">
            {plural(plan.newExerciseNames.length, 'new exercise')}
          </AppText>
          <AppText variant="footnote" tone="secondary">
            {shownNames.join(', ')}
            {moreNames > 0 ? `, and ${moreNames} more` : ''}. Their muscle and equipment are guessed
            from the name and category.
          </AppText>
        </View>
      ) : null}

      {skipped.length > 0 ? (
        <View className="gap-1">
          <AppText variant="subheadline">Skipped</AppText>
          <AppText variant="footnote" tone="secondary">
            {skipped.join(' · ')}
          </AppText>
        </View>
      ) : null}

      <AppText variant="footnote" tone="secondary">
        Weights are read as lb.
      </AppText>

      <View className="gap-2">
        {nothingNew ? null : (
          <Button onPress={onConfirm}>
            <AppText>Import {plural(plan.workouts.length, 'workout')}</AppText>
          </Button>
        )}
        <Button variant="plain" onPress={onCancel}>
          <AppText>{nothingNew ? 'Done' : 'Cancel'}</AppText>
        </Button>
      </View>
    </Card>
  );
}
