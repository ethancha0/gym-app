import { layoutChart, niceTicks } from './chart';

describe('niceTicks', () => {
  it('picks a few round numbers inside the range', () => {
    expect(niceTicks(158, 202)).toEqual([160, 180, 200]);
    expect(niceTicks(0, 4000)).toEqual([0, 1000, 2000, 3000, 4000]);
    expect(niceTicks(7.5, 9.5)).toEqual([7.5, 8, 8.5, 9, 9.5]);
  });
});

describe('layoutChart', () => {
  const at = (m: number, d: number, value: number) => ({ date: new Date(2026, m, d), value });
  const size = { width: 300, height: 100 };

  it('spans the width, with higher values nearer the top', () => {
    const { dots } = layoutChart([at(0, 1, 100), at(0, 11, 120), at(0, 21, 110)], size);
    expect(dots.map((d) => Math.round(d.x))).toEqual([0, 150, 300]);
    expect(dots[1].y).toBeLessThan(dots[2].y);
    expect(dots[2].y).toBeLessThan(dots[0].y);
  });
  it('marks long breaks', () => {
    const { lines } = layoutChart([at(5, 1, 100), at(6, 1, 100), at(10, 1, 100)], size);
    expect(lines[0].gapDays).toBeNull();
    expect(lines[1].gapDays).toBeGreaterThan(100);
  });
  it('handles one point and all-equal values', () => {
    expect(layoutChart([at(0, 1, 100)], size).dots[0]).toEqual({ x: 150, y: 50 });
  });
});
