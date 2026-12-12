// IPC carries document fields once per record. The calendar and direct service
// callers still consume one event per date, with deadlines first on ties.
export function expandYearCalendar({ closed, records }) {
  const events = [];
  for (const { record, deadline, recordCompleted, pendingDates, markedDates } of records) {
    if (deadline) events.push({ ...record, date: deadline, kind: 'deadline', completed: closed || recordCompleted });
    const checkpoint = recordCompleted ? { ...record, recordCompleted } : record;
    for (const date of pendingDates) events.push({ ...checkpoint, date, kind: 'checkpoint', completed: false });
    for (const date of markedDates) events.push({ ...checkpoint, date, kind: 'checkpoint', completed: true });
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  return { events };
}
