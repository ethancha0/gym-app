import {
  buildWorkoutCsv,
  categoryForMuscle,
  CsvFormatError,
  formatCsvDate,
  parseCsv,
  parseCsvDate,
  parseWorkoutCsv,
  type ExportWorkout,
} from './csv';
import { guessEquipment, guessPrimaryMuscle } from './exercise-guess';

const HEADER =
  'Workout Start,Workout End,Exercise,Weight,Reps,Notes,Kcal,Distance,Duration,Category,Name,Bodyweight,Set type';

// Rows copied from a real export (newest workout first, like the old app writes).
const SAMPLE = [
  HEADER,
  '2026-12-22 21:42,,"cable lat raise (vdc)",20,8,"",,,,"Shoulders","",,"normal"',
  '2026-12-22 21:42,,"cable lat raise (vdc)",20,8,"",,,,"Shoulders","",,"normal"',
  '2026-12-22 21:42,,"low pull (vdc)",90,8,"",,,,"Back","",,"normal"',
  '2026-12-22 21:42,,"low pull (vdc)",,,"",,,,"Back","",,"normal"',
  '2025-01-21 17:37,2025-01-21 22:24,"Multi Hip UCI",47,10,"plat - 1, pad - 5 ",,,,"Legs","max day",,"normal"',
  '2025-01-21 17:37,2025-01-21 22:24,"Leg Extensions (lean back, full rom)",102,10,"",,,,"Legs","max day",,"normal"',
  '2025-01-21 17:37,2025-01-21 22:24,"Assisted Pull Up",-55,8,"",,,,"Back","max day",,"normal"',
  '2025-01-21 17:37,2025-01-21 22:24,"Leg Extensions (lean back, full rom) ",126,10,"",,,,"Legs","max day",,"normal"',
  '2025-01-21 17:37,2025-01-21 22:24,"Side Plank",0,,"",,,60,"Abs","max day",,"normal"',
  '2024-12-01 10:00,,"preacher curl",,,"",,,,"Biceps","",,"normal"',
].join('\n');

describe('parseCsv', () => {
  it('handles quoted commas, escaped quotes, and newlines in quotes', () => {
    expect(parseCsv('a,"b, c","say ""hi""","two\nlines"\n1,,3,')).toEqual([
      ['a', 'b, c', 'say "hi"', 'two\nlines'],
      ['1', '', '3', ''],
    ]);
  });
  it('handles CRLF, a byte-order mark, and blank lines', () => {
    expect(parseCsv('\uFEFFa,b\r\n\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('dates', () => {
  it('reads and writes local YYYY-MM-DD HH:mm', () => {
    const d = parseCsvDate('2026-12-22 21:42')!;
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([
      2026, 11, 22, 21, 42,
    ]);
    expect(formatCsvDate(d)).toBe('2026-12-22 21:42');
  });
  it('rejects invalid dates', () => {
    expect(parseCsvDate('')).toBeNull();
    expect(parseCsvDate('2026-13-01 10:00')).toBeNull();
    expect(parseCsvDate('2026-02-30 10:00')).toBeNull();
    expect(parseCsvDate('yesterday')).toBeNull();
  });
});

describe('parseWorkoutCsv', () => {
  const result = parseWorkoutCsv(SAMPLE);

  it('groups rows into workouts, oldest first, and skips empty ones', () => {
    expect(result.rowCount).toBe(10);
    expect(result.workouts.map((w) => formatCsvDate(w.startedAt))).toEqual([
      '2025-01-21 17:37',
      '2026-12-22 21:42',
    ]);
    expect(result.emptyRowsSkipped).toBe(2);
    expect(result.emptyWorkoutsSkipped).toBe(1);
  });

  it('keeps end time, workout name, notes, negatives, and duration', () => {
    const w = result.workouts[0];
    expect(formatCsvDate(w.finishedAt!)).toBe('2025-01-21 22:24');
    expect(w.name).toBe('max day');
    expect(w.exercises[0].sets[0].notes).toBe('plat - 1, pad - 5');
    expect(w.exercises[2].sets[0].weight).toBe(-55);
    expect(w.exercises[4].sets[0]).toEqual({
      weight: 0,
      reps: null,
      isWarmup: false,
      notes: null,
      durationSeconds: 60,
    });
  });

  it('starts a new block when the exercise changes, even if it comes back later', () => {
    const w = result.workouts[0];
    expect(w.exercises.map((b) => b.name)).toEqual([
      'Multi Hip UCI',
      'Leg Extensions (lean back, full rom)',
      'Assisted Pull Up',
      'Leg Extensions (lean back, full rom)',
      'Side Plank',
    ]);
    expect(result.workouts[1].exercises.map((b) => b.sets.length)).toEqual([2, 1]);
  });

  it('has no end time when the CSV has none', () => {
    expect(result.workouts[1].finishedAt).toBeNull();
    expect(result.workouts[1].name).toBeNull();
  });

  it('reads warmup sets and counts values it drops', () => {
    const r = parseWorkoutCsv(
      [HEADER, '2026-01-01 09:00,,"Squat",135,5,"",120,,,"Legs","",180,"warmup"'].join('\n'),
    );
    expect(r.workouts[0].exercises[0].sets[0].isWarmup).toBe(true);
    expect(r.droppedValues).toBe(2);
  });

  it('rejects a file without the columns it needs', () => {
    expect(() => parseWorkoutCsv('Date,Lift\n2026-01-01,Squat')).toThrow(CsvFormatError);
    expect(() => parseWorkoutCsv('')).toThrow(CsvFormatError);
  });

  it('finds columns by name, in any order', () => {
    const r = parseWorkoutCsv('Exercise,Reps,Workout Start\n"Dips",10,2026-01-01 09:00');
    expect(r.workouts[0].exercises[0]).toMatchObject({ name: 'Dips', category: '' });
    expect(r.workouts[0].exercises[0].sets[0].reps).toBe(10);
  });
});

describe('buildWorkoutCsv', () => {
  const workout: ExportWorkout = {
    startedAt: new Date(2026, 11, 22, 21, 42),
    finishedAt: new Date(2026, 11, 22, 21, 42),
    name: null,
    sets: [
      {
        exerciseName: 'cable lat raise (vdc)',
        category: 'Shoulders',
        weight: 20,
        weightUnit: 'lb',
        reps: 8,
        isWarmup: false,
        notes: null,
        durationSeconds: null,
      },
      {
        exerciseName: 'Bench "Comp" Press',
        category: 'Chest',
        weight: 100,
        weightUnit: 'kg',
        reps: 3,
        isWarmup: true,
        notes: 'paused, 2s',
        durationSeconds: null,
      },
    ],
  };

  it('matches the old app’s quoting exactly', () => {
    const lines = buildWorkoutCsv([workout]).split('\n');
    expect(lines[0]).toBe(HEADER);
    expect(lines[1]).toBe(
      '2026-12-22 21:42,,"cable lat raise (vdc)",20,8,"",,,,"Shoulders","",,"normal"',
    );
    expect(lines[2]).toBe(
      '2026-12-22 21:42,,"Bench ""Comp"" Press",220.5,3,"paused, 2s",,,,"Chest","",,"warmup"',
    );
    expect(lines[3]).toBe('');
  });

  it('round-trips the sample (minus skipped empty rows)', () => {
    const parsed = parseWorkoutCsv(SAMPLE);
    const csv = buildWorkoutCsv(
      parsed.workouts.map((w) => ({
        startedAt: w.startedAt,
        finishedAt: w.finishedAt ?? w.startedAt,
        name: w.name,
        sets: w.exercises.flatMap((b) =>
          b.sets.map((s) => ({
            ...s,
            exerciseName: b.name,
            category: b.category,
            weightUnit: 'lb' as const,
          })),
        ),
      })),
    );
    const kept = SAMPLE.split('\n').filter(
      (l) => !l.includes(',,,"",,,,') && !l.includes('preacher'),
    );
    // The old app kept a trailing space in one name and note; import trims them.
    const expected = kept.map((l) =>
      l.replace('full rom) "', 'full rom)"').replace('pad - 5 "', 'pad - 5"'),
    );
    expect(csv).toBe(expected.join('\n') + '\n');
  });
});

describe('categoryForMuscle', () => {
  it('maps muscles to the old app’s categories', () => {
    expect(categoryForMuscle('side_delts')).toBe('Shoulders');
    expect(categoryForMuscle('upper_back')).toBe('Back');
    expect(categoryForMuscle('hamstrings')).toBe('Legs');
  });
});

describe('exercise guesses', () => {
  it.each([
    ['leg curls', 'Legs', 'hamstrings'],
    ['seated calve raises machine', 'Legs', 'calves'],
    ['hip thrust (smith)', 'Legs', 'glutes'],
    ['inner thigh', 'Legs', 'adductors'],
    ['atg split squat', 'Legs', 'quads'],
    ['cable lat raise (vdc)', 'Shoulders', 'side_delts'],
    ['iso lat shoulder press', 'Shoulders', 'front_delts'],
    ['rear delt fly', 'Shoulders', 'rear_delts'],
    ['iso lat bench press', 'Chest', 'chest'],
    ['bent over rows', 'Back', 'upper_back'],
    ['lat pull down', 'Back', 'lats'],
    ['dumbell shrugs', 'Back', 'traps'],
    ['wrist curls', 'Biceps', 'forearms'],
    ['hang cleans', 'Power', 'glutes'],
    ['overhead triceps', '', 'triceps'],
  ] as const)('%s (%s) → %s', (name, category, muscle) => {
    expect(guessPrimaryMuscle(name, category)).toBe(muscle);
  });

  it.each([
    ['deep squat (smith)', 'smith_machine'],
    ['trap bar jump squats', 'trap_bar'],
    ['dumbell split squat', 'dumbbell'],
    ['cable fly', 'cable'],
    ['chest press machine', 'machine'],
    ['assisted pull up', 'bodyweight'],
    ['back squat (high bar)', 'barbell'],
    ['low pull (vdc)', 'machine'],
    ['cable hammer curls', 'cable'],
    ['barbell step ups', 'barbell'],
  ] as const)('%s → %s', (name, equipment) => {
    expect(guessEquipment(name)).toBe(equipment);
  });
});
