/** Midnight at the start of each day, Sunday to Saturday, of the week `now` is in. */
export function weekDays(now: Date): Date[] {
  return Array.from(
    { length: 7 },
    (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay() + i),
  );
}

/** Whether two times fall on the same calendar day, in local time. */
export function isSameDay(a: Date, b: Date): boolean {
  return a.toDateString() === b.toDateString();
}
