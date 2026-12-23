import { isSameDay, weekDays } from './week';

describe('weekDays', () => {
  it('runs Sunday to Saturday around the given day', () => {
    const days = weekDays(new Date(2026, 11, 23, 18, 30)); // a Wednesday
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual(new Date(2026, 11, 20));
    expect(days[6]).toEqual(new Date(2026, 11, 26));
  });
  it('starts on the day itself on a Sunday, and crosses months', () => {
    expect(weekDays(new Date(2026, 11, 20, 23, 59))[0]).toEqual(new Date(2026, 11, 20));
    expect(weekDays(new Date(2027, 0, 1))[0]).toEqual(new Date(2026, 11, 27));
  });
});

describe('isSameDay', () => {
  it('compares the calendar day, not the time', () => {
    expect(isSameDay(new Date(2026, 11, 23, 0, 1), new Date(2026, 11, 23, 23, 59))).toBe(true);
    expect(isSameDay(new Date(2026, 11, 23, 23, 59), new Date(2026, 11, 24, 0, 1))).toBe(false);
  });
});
