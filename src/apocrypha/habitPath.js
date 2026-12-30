import { localISO, shiftISO } from './taskTypes.jsx';
import { habitLog, isTaskHabit } from './habitTasks.js';
import { precedentsOf, streaksOf } from './precedents.js';

const dayOf = (v) => localISO(new Date(v));

// A habit's days, for the calendar in its detail:
// { from, to, state: Map(day → …), marks: Set(day), best, streak?, missed? }
// state: cur | past (before the last restart) | slip (Dejar) | miss (tareas:
// not done); days without one haven't started or are still to come. marks =
// days with a precedente. best = longest run.
export function pathOf(habit, tasks, today) {
  const state = new Map();
  const slips = precedentsOf(habit).map((p) => dayOf(p.at));

  if (isTaskHabit(habit)) {
    const log = habitLog(habit, tasks) ?? {};
    const since = dayOf(habit.since);
    const first = Object.keys(log).sort()[0] ?? today;
    let run = 0, best = 0, missed = 0;
    for (let d = first; d <= today; d = shiftISO(d, 1)) {
      if (log[d]) {
        state.set(d, d >= since ? 'cur' : 'past');
        run += 1;
        best = Math.max(best, run);
      } else if (d < today) { // today can still be done
        state.set(d, 'miss');
        if (d >= since) missed += 1;
        run = 0;
      }
    }
    const from = [first, today, ...slips].sort()[0];
    return { from, to: today, state, marks: new Set(slips), streak: run, best, missed };
  }

  const evento = habit.type === 'evento';
  const end = evento && habit.ended ? new Date(habit.ended).getTime() : Date.now();
  // Only on Dejar does a precedente break the count.
  const streaks = streaksOf(evento ? { ...habit, precedents: [] } : habit, end);
  streaks.forEach((s, i) => {
    const last = dayOf(s.to);
    for (let d = dayOf(s.from); d <= last; d = shiftISO(d, 1)) {
      if (state.get(d) !== 'slip') state.set(d, i === streaks.length - 1 ? 'cur' : 'past');
    }
    if (s.slip) state.set(last, 'slip');
  });
  const marks = new Set(evento ? slips : streaks.flatMap((s) => (s.slip ? [dayOf(s.to)] : [])));
  return {
    from: [dayOf(streaks[0].from), ...marks].sort()[0],
    to: [dayOf(end), ...marks].sort().at(-1),
    state,
    marks,
    best: Math.max(...streaks.map((s) => s.days)),
  };
}
