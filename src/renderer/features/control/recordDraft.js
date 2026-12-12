import { CONTROL_FIELDS } from '../../../shared/constants/control.js';
import { emptyControlSchedule } from '../../../shared/controlSchedule.js';

export function snapshotControlSchedule({ frequency, firstDate, customDates, marks, moves, dayOfMonth, dayOfWeek, monthOfYear, periodDates }) {
  return {
    frequency, firstDate, customDates: [...customDates],
    marks: marks.map(({ date, text, actualDate }) => ({ date, text, ...(actualDate === undefined ? {} : { actualDate }) })),
    ...(moves === undefined ? {} : { moves: moves.map(({ from, to }) => ({ from, to })) }),
    ...(dayOfMonth === undefined ? {} : { dayOfMonth }),
    ...(dayOfWeek === undefined ? {} : { dayOfWeek }),
    ...(monthOfYear === undefined ? {} : { monthOfYear }),
    ...(periodDates === undefined ? {} : { periodDates: { ...periodDates } }),
  };
}

export function createRecordDraft(record) {
  return {
    ...Object.fromEntries(CONTROL_FIELDS.map(field => [field, record[field] ?? ''])),
    controlSchedule: snapshotControlSchedule(record.controlSchedule ?? emptyControlSchedule()),
  };
}

export function snapshotRecord(values) {
  const data = Object.fromEntries(CONTROL_FIELDS.map(field => [field, values[field]]));
  if (values.controlSchedule !== undefined) data.controlSchedule = snapshotControlSchedule(values.controlSchedule);
  return data;
}

// The editor omits an unchanged schedule. Compare only fields the user touched,
// so a concurrent change to a different field (e.g. an executor rename) survives.
export function controlUpdate({ id, generation, original }, values) {
  if (!original) return { id, generation, data: values };
  const data = {};
  const expected = { createdAt: original.createdAt, closedAt: original.closedAt ?? null };
  for (const [field, value] of Object.entries(values)) {
    if (value === undefined || value === original[field]) continue;
    data[field] = value;
    expected[field] = field === 'controlSchedule'
      ? snapshotControlSchedule(original.controlSchedule ?? emptyControlSchedule())
      : original[field];
  }
  return { id, generation, data, expected };
}
