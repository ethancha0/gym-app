import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { formatCsvDate } from '@/domain/csv';

// The app's own files live in a sandbox no other app can see. Exporting
// writes the CSV there (in the cache folder) and hands it to the share sheet,
// which can save it to Files, AirDrop it, mail it… Importing goes the other
// way: the document picker copies the chosen file into the sandbox for us.

/** Lets the user pick a CSV; returns its text, or null if they cancelled. */
export async function pickCsvText(): Promise<{ name: string; text: string } | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['text/csv', 'text/comma-separated-values', 'application/csv', 'text/plain'],
    copyToCacheDirectory: true,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  const file = new File(asset.uri);
  try {
    return { name: asset.name, text: await file.text() };
  } finally {
    // The picker's copy has done its job.
    if (file.exists) file.delete();
  }
}

/** Saves the CSV to a temporary file and opens the share sheet for it. */
export async function shareCsv(csv: string) {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing isn’t available on this device.');
  }
  const stamp = formatCsvDate(new Date()).slice(0, 10);
  const file = new File(Paths.cache, `workouts-${stamp}.csv`);
  file.create({ overwrite: true });
  // Async: sharing before this finishes would export an empty or partial file.
  await file.write(csv);
  await Sharing.shareAsync(file.uri, {
    mimeType: 'text/csv',
    UTI: 'public.comma-separated-values-text',
    dialogTitle: 'Export workouts',
  });
}
