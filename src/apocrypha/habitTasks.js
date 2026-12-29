import { useEffect, useState } from 'react';
import { useProfile } from '../ProfileContext.jsx';
import { TASK_TYPES, DEFAULT_TYPE, todayISO, localISO, shiftISO, taskDay } from './taskTypes.jsx';

// Daily ascesis of the Hacer page (`type: 'tareas'`) are daily to-dos: each one is put on
// today's and tomorrow's Tareas list as an ordinary task linked back by `habitId`.
// `habit.taskUntil` is the last day already handed out, so a task deleted in
// Tareas isn't put back. Task ids derive from habit + day, so two devices
// generating the same day merge (tasks merge by id) instead of duplicating.
// `habit.log` = { day: 1 done | 0 not } keeps each handed-out day's result, so
// deleting the task doesn't erase it. Days never handed out aren't in it.

const arr = (v) => (Array.isArray(v) ? v : []);

export const isTaskHabit = (h) => h?.type === 'tareas';
export const habitTaskType = (h) => (TASK_TYPES[h?.taskType] ? h.taskType : DEFAULT_TYPE);
const habitTaskId = (habitId, day) => `hab:${habitId}:${day}`;

// The habit's log brought up to date with its tasks; same object if it already is.
function foldLog(h, tasks) {
  const log = h.log ?? {};
  let next = log;
  for (const x of tasks) {
    if (x.habitId !== h.id) continue;
    const day = taskDay(x), v = x.done ? 1 : 0;
    if (next[day] === v) continue;
    if (next === log) next = { ...log };
    next[day] = v;
  }
  return next === log ? h.log : next;
}

// Days done out of all days up to today, from the start (or last reset) or the
// first day handed out, whichever is later. Days the app wasn't opened count as
// not done.
export function habitScore(h, tasks, today) {
  const since = localISO(new Date(h.since));
  const log = foldLog(h, tasks) ?? {};
  const days = Object.keys(log).filter((d) => d >= since && d <= today).sort();
  if (!days.length) return { done: 0, total: 0 };
  const total = Math.round((new Date(today) - new Date(days[0])) / 86400000) + 1;
  return { done: days.filter((d) => log[d]).length, total };
}
export const habitTaskOn = (h, tasks, day) => tasks.find((x) => x.id === habitTaskId(h.id, day));

// Patch adding the missing tasks up to tomorrow and logging results, or null when nothing is due.
// Days the app wasn't opened are not backfilled.
function planHabitTasks(habits, tasks, today) {
  const tomorrow = shiftISO(today, 1);
  const ids = new Set(tasks.map((x) => x.id));
  const added = [];
  let changed = false;
  const nextHabits = habits.map((prev) => {
    if (!isTaskHabit(prev)) return prev;
    const log = foldLog(prev, tasks);
    const h = log === prev.log ? prev : { ...prev, log };
    if (h !== prev) changed = true;
    if (h.taskUntil >= tomorrow) return h;
    const from = h.taskUntil >= today ? shiftISO(h.taskUntil, 1) : today;
    for (let day = from; day <= tomorrow; day = shiftISO(day, 1)) {
      const id = habitTaskId(h.id, day);
      if (ids.has(id)) continue;
      added.push({
        id, title: h.name, done: false, type: habitTaskType(h), day,
        habitId: h.id, created_at: new Date().toISOString(),
      });
    }
    changed = true;
    return { ...h, taskUntil: tomorrow };
  });
  if (!changed) return null;
  return added.length ? { habits: nextHabits, tasks: [...tasks, ...added] } : { habits: nextHabits };
}

// Runs for the whole app (not just while Ascesis is open) and again when the
// date rolls over with the app left open. Never on the cached boot copy: it can
// be days old, and generating from it re-adds tasks the server already has.
export function useHabitTaskSync(enabled) {
  const { profile, update, stale } = useProfile();
  const [today, setToday] = useState(todayISO);
  useEffect(() => {
    const tick = () => setToday(todayISO());
    const id = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, []);

  const habits = enabled && !stale ? profile?.habits : null;
  useEffect(() => {
    if (!arr(habits).some(isTaskHabit)) return;
    if (!planHabitTasks(arr(habits), arr(profile.tasks), today)) return;
    update((curr) => planHabitTasks(arr(curr.habits), arr(curr.tasks), today) ?? {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [habits, profile?.tasks, today]);
}

// Edit a habit (`changes` = fields to set) or delete it (`changes` = null),
// keeping its tasks in step: from today on they follow the new name/type; once
// it no longer hands out tasks, tomorrow's go. Today's and older stay.
export function habitPatch(curr, id, changes) {
  const today = todayISO();
  let next = null;
  const habits = changes
    ? arr(curr.habits).map((h) => {
        if (h.id !== id) return h;
        next = { ...h, ...changes };
        // Re-marking it later should hand out tomorrow again.
        if (!isTaskHabit(next) && next.taskUntil > today) {
          next.taskUntil = today;
          if (next.log) next.log = Object.fromEntries(Object.entries(next.log).filter(([d]) => d <= today));
        }
        return next;
      })
    : arr(curr.habits).filter((h) => h.id !== id);
  const tasks = arr(curr.tasks);
  if (!tasks.some((x) => x.habitId === id)) return { habits };
  return {
    habits,
    tasks: tasks.flatMap((x) => {
      if (x.habitId !== id || taskDay(x) < today) return [x];
      if (!isTaskHabit(next)) return taskDay(x) > today ? [] : [x];
      return [{ ...x, title: next.name, type: habitTaskType(next) }];
    }),
  };
}
