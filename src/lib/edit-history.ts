import { applyWorkoutChanges, discardWorkout } from '@/db/repositories/workouts';
import type { WorkoutChanges } from '@/domain/workout-edit';
import { onWorkoutDeleted, onWorkoutFinished } from '@/lib/sheets-sync';

// Changes to finished workouts. The phone's copy changes first; Google Sheets
// (if set up) catches up on its own, now or when there's a connection.

export async function saveWorkoutEdits(workoutId: number, changes: WorkoutChanges) {
  applyWorkoutChanges(workoutId, changes);
  // Sending a workout again replaces its rows in the sheet.
  onWorkoutFinished(workoutId).catch(() => {});
}

export async function deleteFinishedWorkout(workout: { id: number; startedAt: Date }) {
  await discardWorkout(workout.id);
  onWorkoutDeleted(workout.startedAt).catch(() => {});
}
