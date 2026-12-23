// Best guesses at muscle and equipment for an exercise that arrives by CSV
// import with only a name and a broad Category ('Legs', 'Back', 'Power'…).
// They are only guesses.
import type { Equipment, Muscle } from './exercise';

type Rule<T> = [RegExp, T];

const first = <T>(name: string, rules: Rule<T>[]): T | undefined =>
  rules.find(([re]) => re.test(name))?.[1];

const LEG_RULES: Rule<Muscle>[] = [
  [/\bcal(f|ve)s?\b|\btib\b/, 'calves'],
  [/hamstring|leg curl|nordic|\brdl\b|good morning|straight leg dead|\bcurl/, 'hamstrings'],
  [/inner thigh|adduct/, 'adductors'],
  [/hip thrust|glute|abduct|kick|multi.?hip|deadlift|clean|jerk|pull/, 'glutes'],
];

const RULES_BY_CATEGORY: Record<string, { rules: Rule<Muscle>[]; fallback: Muscle }> = {
  chest: { rules: [], fallback: 'chest' },
  shoulders: {
    rules: [
      [/rear delt|face pull|reverse fly/, 'rear_delts'],
      [/press|front (shoulder )?raise/, 'front_delts'],
    ],
    fallback: 'side_delts',
  },
  back: {
    rules: [
      [/shrug/, 'traps'],
      [/deadlift|low back|back extension|hyperextension|good morning/, 'lower_back'],
      [/face pull|rear delt/, 'rear_delts'],
      [/press/, 'front_delts'],
      [/\brows?\b/, 'upper_back'],
    ],
    fallback: 'lats',
  },
  biceps: { rules: [[/wrist|forearm|turnover/, 'forearms']], fallback: 'biceps' },
  triceps: { rules: [], fallback: 'triceps' },
  abs: { rules: [], fallback: 'abs' },
  legs: { rules: LEG_RULES, fallback: 'quads' },
  power: { rules: LEG_RULES, fallback: 'glutes' },
};

/** For names with no usable Category: look for the muscle in the name itself. */
const NAME_ONLY_RULES: Rule<Muscle>[] = [
  [/tricep|dip|pushdown|skull/, 'triceps'],
  [/bicep|hammer curl|preacher/, 'biceps'],
  [/wrist|forearm/, 'forearms'],
  [/chest|bench|pec\b|fly/, 'chest'],
  [/rear delt|face pull/, 'rear_delts'],
  [/lateral raise|lat raise|upright row/, 'side_delts'],
  [/shoulder|overhead press|military|ohp/, 'front_delts'],
  [/shrug/, 'traps'],
  [/pulldown|pull down|pull.?up|chin.?up/, 'lats'],
  [/\brows?\b/, 'upper_back'],
  [/crunch|plank|sit.?up|\babs?\b|oblique/, 'abs'],
  ...LEG_RULES,
  [/squat|leg press|leg extension|lunge|step.?up/, 'quads'],
];

export function guessPrimaryMuscle(name: string, category: string): Muscle {
  const n = name.toLowerCase();
  const byCategory = RULES_BY_CATEGORY[category.trim().toLowerCase()];
  if (byCategory) return first(n, byCategory.rules) ?? byCategory.fallback;
  return first(n, NAME_ONLY_RULES) ?? 'quads';
}

const EQUIPMENT_RULES: Rule<Equipment>[] = [
  [/smith/, 'smith_machine'],
  [/trap.?bar|hex bar/, 'trap_bar'],
  [/\bez\b|ez.?bar/, 'ez_bar'],
  [/kettlebell|\bkb\b/, 'kettlebell'],
  [/\bbands?\b/, 'band'],
  [/cable|face pull|pallof|pushdown/, 'cable'],
  [/dumb.?b?ell|\bdb\b|goblet|farmer|hammer curl|lateral raise/, 'dumbbell'],
  [/barbell/, 'barbell'],
  [
    /machine|leg press|hack squat|v squat|pulldown|pull down|pec fly|leg (curl|extension)/,
    'machine',
  ],
  [
    /pull.?ups?\b|chin.?up|\bdips?\b|push.?up|plank|crunch|sit.?ups?|v.?ups?|russian twist|jump|plyo|nordic|step.?ups?|hip flexor|sled/,
    'bodyweight',
  ],
  [
    /barbell|bench press|squat|deadlift|\brdl\b|clean|jerk|military press|shoulder press standing|good morning|bent over row/,
    'barbell',
  ],
];

export function guessEquipment(name: string): Equipment {
  return first(name.toLowerCase(), EQUIPMENT_RULES) ?? 'machine';
}
