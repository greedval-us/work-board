import { controlPeriodForDate, isControlPeriodOverridden, isScheduledDate } from '../../../../shared/controlSchedule.js';

export function effectiveCustomDates(schedule) {
  if (!schedule.frequency) return [];
  const moves = new Map((schedule.moves ?? []).map(move => [move.from, move.to]));
  return schedule.customDates.map(date => moves.get(date) ?? date).filter(date => !isControlPeriodOverridden(schedule, date)).sort();
}

function retainManualMoves(schedule) {
  if (!schedule.moves?.length) return;
  const manualDates = new Set(schedule.customDates);
  const moves = new Map(schedule.moves.filter(move => manualDates.has(move.from)).map(move => [move.from, move]));
  const predecessors = new Map([...moves.values()].map(({ from, to }) => [to, from]));
  for (const { from, to } of moves.values()) {
    if (moves.has(to) || !isScheduledDate(schedule, to)) continue;
    // Restoring an original date can also block a move into that date.
    let blocked = from;
    while (moves.delete(blocked)) blocked = predecessors.get(blocked);
  }
  if (moves.size) schedule.moves = [...moves.values()];
  else delete schedule.moves;
}

function datesForFrequency(previous, frequency) {
  const explicit = new Set([...effectiveCustomDates(previous), ...Object.values(previous.periodDates ?? {}).filter(Boolean)]);
  const dates = [...explicit].sort();
  if (frequency === 'custom') return { customDates: dates };
  if (!frequency) return { customDates: [] };

  const byPeriod = new Map();
  for (const date of dates) {
    const { start } = controlPeriodForDate(frequency, date);
    const assigned = byPeriod.get(start) ?? [];
    assigned.push(date);
    byPeriod.set(start, assigned);
  }
  const periodDates = {};
  const customDates = [];
  for (const [start, assigned] of byPeriod) {
    if (assigned.length === 1) periodDates[start] = assigned[0];
    else customDates.push(...assigned);
  }
  return { customDates, periodDates };
}

export function changeScheduleFrequency(schedule, frequency) {
  return { frequency, firstDate: '', ...datesForFrequency(schedule, frequency), marks: schedule.marks };
}

export function changeScheduleFirstDate(schedule, firstDate) {
  const updated = { ...schedule, firstDate };
  retainManualMoves(updated);
  return updated;
}

export function changeScheduleOverride(schedule, field, value, automaticValue) {
  if (value === schedule[field]) return { schedule, anchorChanged: false };
  const anchorChanged = (value ?? automaticValue) !== (schedule[field] ?? automaticValue);
  const updated = { ...schedule };
  if (value === undefined) delete updated[field];
  else updated[field] = value;
  if (anchorChanged) retainManualMoves(updated);
  return { schedule: updated, anchorChanged };
}

export function addScheduleCustomDate(schedule, date) {
  return { ...schedule, customDates: [...schedule.customDates, date].sort() };
}

export function removeScheduleCustomDate(schedule, date) {
  const originalDate = schedule.moves?.find(move => move.to === date)?.from ?? date;
  const updated = { ...schedule, customDates: schedule.customDates.filter(value => value !== originalDate) };
  return updated.moves && !isScheduledDate(updated, originalDate) ? removeScheduleMove(updated, originalDate) : updated;
}

export function removeScheduleMove(schedule, originalDate) {
  const updated = { ...schedule, moves: schedule.moves.filter(move => move.from !== originalDate) };
  if (!updated.moves.length) delete updated.moves;
  return updated;
}

export function setSchedulePeriodDate(schedule, start, date) {
  return { ...schedule, periodDates: { ...schedule.periodDates, [start]: date } };
}

export function setScheduleMark(schedule, date, text, actualDate) {
  const marks = schedule.marks.filter(mark => mark.date !== date);
  if (text) marks.push({ date, text, ...(actualDate !== undefined ? { actualDate } : {}) });
  return { ...schedule, marks: marks.sort((left, right) => left.date.localeCompare(right.date)) };
}
