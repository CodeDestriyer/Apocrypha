// Marks for Ascesis — a small, optional category on each quit-counter. Unlike
// Tareas types these carry no done/missed state (habits just count days); the
// mark only groups and colours the list. Shapes are deliberately different from
// the Tareas set (square/triangle/circle/star) and chosen to fit their meaning:
// a diamond for Nutrición, an hourglass (rest/time) for Descanso, a checkbox
// for Tareas, a four-point spark for Eventos. Otros is the catch-all: unmarked habits group under it too.
// Tareas is the one mark with behaviour: those habits are handed out daily as
// tasks (see habitTasks.js).
export const HABIT_TYPES = {
  nutricion: { shape: 'diamond',   color: '#3aa06a', labelKey: 'habits.mark.nutricion' },
  descanso:  { shape: 'hourglass', color: '#7b5cc4', labelKey: 'habits.mark.descanso' },
  tareas:    { shape: 'check',     color: '#d2782a', labelKey: 'habits.mark.tareas' },
  evento:    { shape: 'spark',     color: '#c2457e', labelKey: 'habits.mark.evento' },
  otros:     { shape: 'diamond',   color: '#8a7d63', labelKey: 'habits.mark.otros' },
};

export const HABIT_TYPE_ORDER = ['nutricion', 'descanso', 'tareas', 'evento', 'otros'];

// A habit's mark is optional: an unknown/absent type reads as "no mark".
export const habitTypeOf = (habit) => (HABIT_TYPES[habit?.type] ? habit.type : null);

// The mark's shape, in its colour. Solid-filled when `filled` (the assigned
// mark on a card, or a selected chip), outlined otherwise.
export function HabitShape({ type, filled = true, size = 22 }) {
  const def = HABIT_TYPES[type];
  if (!def) return null;
  const { shape, color } = def;
  const props = { fill: filled ? color : 'none', stroke: color, strokeWidth: 2, strokeLinejoin: 'round' };
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      {shape === 'diamond' && <polygon points="12,2.5 21.5,12 12,21.5 2.5,12" {...props} />}
      {shape === 'hourglass' && <polygon points="5,4 19,4 13,12 19,20 5,20 11,12" {...props} />}
      {shape === 'spark' && <path d="M12 2.5 L14.3 9.7 L21.5 12 L14.3 14.3 L12 21.5 L9.7 14.3 L2.5 12 L9.7 9.7 Z" {...props} />}
      {shape === 'check' && (
        <>
          <rect x="3.5" y="3.5" width="17" height="17" rx="3.5" {...props} />
          <path d="M8 12.2l2.8 2.8 5.2-5.6" fill="none" stroke={filled ? '#fff' : color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}
