import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { migrate, migrations } from '../../src/main/database/migrations.js';
import { InstructionRepository } from '../../src/main/repositories/InstructionRepository.js';
import { TaskRepository } from '../../src/main/repositories/TaskRepository.js';
import { CalendarService } from '../../src/main/services/CalendarService.js';
import { planOccurrenceUpdate } from '../../src/main/domain/taskOccurrences.js';
import { TASK_PAGE_SIZE } from '../../src/shared/constants/taskList.js';

function openConnection(t) {
  const connection = new DatabaseSync(':memory:');
  t.after(() => connection.close());
  migrate(connection);
  return connection;
}

function fixture(t) {
  const connection = openConnection(t);
  return { connection, tasks: new TaskRepository({ connection }) };
}

test('recurring task reads and writes follow the active database when task ids overlap', t => {
  const first = openConnection(t);
  const database = { connection: first };
  const tasks = new TaskRepository(database);
  const date = '2026-11-16';
  const data = { date, title: 'Проверка', recurrence: { frequency: 'weekly' } };
  const id = tasks.create(data).id;
  tasks.moveOccurrence(id, date, '2026-11-17');
  tasks.updateOccurrence(id, '2026-11-17', true);

  database.connection = openConnection(t);
  assert.equal(tasks.create(data).id, id);
  tasks.moveOccurrence(id, date, '2026-11-18');
  assert.deepEqual(tasks.occurrenceMoves(), [{ taskId: id, originalDate: date, date: '2026-11-18' }]);
  const [secondDay] = tasks.list({ agendaDate: date });
  assert.deepEqual([secondDay.date, secondDay.completed], ['2026-11-18', false]);
  assert.equal(tasks.get(id, '2026-11-17'), null);

  database.connection = first;
  const [firstDay] = tasks.occurrences({ from: date, to: '2026-11-18' });
  assert.deepEqual([firstDay.date, firstDay.completed], ['2026-11-17', true]);
  assert.equal(tasks.get(id, '2026-11-18'), null);
});

test('weekly tasks project the selected weekday and preserve the series start', (t) => {
  const { tasks } = fixture(t);
  const date = '2026-11-16';
  const recurrence = { frequency: 'weekly', dayOfWeek: 3 };
  const series = tasks.create({ date, recurrence, title: 'Проверить журнал' });
  assert.deepEqual(series.recurrence, recurrence);
  assert.deepEqual(tasks.occurrences({ from: date, to: '2026-11-25' })
    .map(({ id, date, seriesDate, completed }) => [id, date, seriesDate, completed]), [
    [series.id, '2026-11-18', date, false],
    [series.id, '2026-11-25', date, false],
  ]);
  assert.equal(tasks.get(series.id, '2026-11-19'), null);
  assert.equal(tasks.get(series.id, '2026-11-25').seriesDate, date);
  assert.deepEqual(tasks.list().map(({ id, date }) => [id, date]), [[series.id, date]]);
});

test('the task agenda uses one effective occurrence per series and keeps all one-time tasks', (t) => {
  const { tasks } = fixture(t);
  const old = tasks.create({ date: '2026-10-01', title: 'Старая задача', completed: true });
  const future = tasks.create({ date: '2027-01-03', title: 'Будущая задача' });
  const weekly = tasks.create({ date: '2026-11-16', title: 'Повтор', recurrence: { frequency: 'weekly', dayOfWeek: 3 } });
  const manual = tasks.create({ date: '2026-11-10', title: 'По датам', recurrence: { frequency: 'custom', customDates: ['2026-11-15'] } });
  tasks.updateOccurrence(weekly.id, '2026-11-18', true);
  tasks.moveOccurrence(weekly.id, '2026-11-18', '2026-11-19');
  tasks.moveOccurrence(manual.id, '2026-11-15', '2026-11-17');
  tasks.updateOccurrence(manual.id, '2026-11-17', true);

  assert.deepEqual(tasks.list({ agendaDate: '2026-11-19' }), [
    old, tasks.get(manual.id, '2026-11-17'), tasks.get(weekly.id, '2026-11-19'), future,
  ]);
  assert.deepEqual(tasks.list({ agendaDate: '2026-11-20' }), [
    old, tasks.get(manual.id, '2026-11-17'), tasks.get(weekly.id, '2026-11-25'), future,
  ]);
});

test('the task agenda respects date limits and moves before a series start', (t) => {
  const { tasks } = fixture(t);
  const first = tasks.create({ date: '0001-01-01', title: 'Начало', recurrence: { frequency: 'custom' } });
  const last = tasks.create({ date: '9999-12-31', title: 'Конец', recurrence: { frequency: 'weekly' } });
  tasks.moveOccurrence(last.id, '9999-12-31', '9999-12-30');

  for (const agendaDate of ['0001-01-01', '9999-12-31']) {
    assert.deepEqual(tasks.list({ agendaDate }), [tasks.get(first.id, '0001-01-01'), tasks.get(last.id, '9999-12-30')]);
  }
});

test('task pages filter the effective occurrence of each series and keep month repetitions distinct', t => {
  const { tasks } = fixture(t);
  const agendaDate = '2026-11-16';
  const one = tasks.create({ date: agendaDate, title: 'Без повтора' });
  const weekly = tasks.create({ date: agendaDate, title: 'Повтор', recurrence: { frequency: 'weekly' } });
  tasks.moveOccurrence(weekly.id, agendaDate, '2026-11-17');
  tasks.updateOccurrence(weekly.id, '2026-11-17', true);
  const completed = tasks.list({ agendaDate, status: 'completed', page: 1 });
  assert.equal(completed.total, 1);
  assert.deepEqual(completed.items, [tasks.get(weekly.id, '2026-11-17')]);
  assert.deepEqual(tasks.list({ agendaDate, status: 'open', page: 1 }).items, [one]);
  const month = tasks.list({ month: '2026-11', status: 'open', page: 1 });
  assert.equal(month.total, 3);
  assert.deepEqual(month.items, [one, tasks.get(weekly.id, '2026-11-23'), tasks.get(weekly.id, '2026-11-30')]);
});

test('status filters require an occurrence view while stored series remain available without filtering', t => {
  const { tasks } = fixture(t);
  const date = '2026-12-12';
  const series = tasks.create({ title: 'Готово', date, recurrence: { frequency: 'custom' }, completed: true });
  const occurrence = tasks.get(series.id, date);
  assert.equal(occurrence.completed, true);
  for (const view of [{}, { from: date, to: date }]) {
    for (const status of ['open', 'completed']) {
      assert.throws(() => tasks.list({ ...view, status }), { code: 'VALIDATION' });
      assert.throws(() => tasks.list({ ...view, status, page: 1 }), { code: 'VALIDATION' });
    }
    assert.deepEqual(tasks.list(view), [series]);
    assert.deepEqual(tasks.list({ ...view, status: 'all', page: 1 }).items, [series]);
  }
  assert.deepEqual(tasks.list({ agendaDate: date, status: 'completed', page: 1 }).items, [occurrence]);
  assert.deepEqual(tasks.list({ month: '2026-12', status: 'open' }), []);
});

test('task pages bound the IPC reply, clamp the last page and preserve unpaged reads', t => {
  const { tasks } = fixture(t);
  const agendaDate = '2026-11-16';
  for (let n = 0; n < 101; n++) tasks.create({ date: agendaDate, title: `Задача ${n}` });
  const all = tasks.list({ agendaDate });
  const first = tasks.list({ agendaDate, page: 1, limit: 10_000 });
  const last = tasks.list({ agendaDate, page: 3 });
  assert.equal(all.length, 101);
  assert.equal(first.total, 101);
  assert.equal(first.items.length, 100);
  assert.equal(first.pageCount, 2);
  assert.equal(last.page, 2);
  assert.deepEqual([...first.items, ...last.items], all);
  for (const invalid of [{ page: 0 }, { page: 1.5 }, { page: '1' }, { page: 1, status: 'unknown' }]) {
    assert.throws(() => tasks.list({ agendaDate, ...invalid }), { code: 'VALIDATION' });
  }
});

function countTaskDetails(t, connection) {
  const prepare = connection.prepare.bind(connection);
  let detailsRead = 0;
  t.mock.method(connection, 'prepare', sql => {
    const statement = prepare(sql);
    if (/\bdescription\b/i.test(sql)) {
      const all = statement.all.bind(statement);
      t.mock.method(statement, 'all', (...args) => {
        const rows = all(...args);
        detailsRead += rows.length;
        return rows;
      });
    }
    return statement;
  });
  return () => detailsRead;
}

function checkTaskPages(t, view) {
  const { connection, tasks } = fixture(t);
  const agendaDate = '2026-11-16';
  for (let n = 0; n < 205; n++) {
    tasks.create({ date: n % 3 ? agendaDate : '2026-11-18', title: String(n), description: 'Отчёт', completed: n % 2 === 0 });
  }
  const weekly = tasks.create({ date: agendaDate, title: 'Еженедельно', recurrence: { frequency: 'weekly' } });
  tasks.updateOccurrence(weekly.id, agendaDate, true);
  tasks.moveOccurrence(weekly.id, agendaDate, '2026-11-17');
  tasks.moveOccurrence(weekly.id, '2026-11-30', '2026-12-01');
  const future = tasks.create({ date: '2026-12-01', title: 'Позже', recurrence: { frequency: 'custom' } });
  tasks.updateOccurrence(future.id, '2026-12-01', true);
  tasks.moveOccurrence(future.id, '2026-12-01', '2026-11-16');
  const old = tasks.create({ date: '2026-11-01', title: 'Ранее', recurrence: { frequency: 'custom' } });
  tasks.moveOccurrence(old.id, '2026-11-01', '2026-11-02');
  const expected = ['all', 'open', 'completed'].map(status => [status, tasks.list({ ...view, status })]);
  const detailsRead = countTaskDetails(t, connection);
  for (const [status, rows] of expected) {
    const pageCount = Math.ceil(rows.length / TASK_PAGE_SIZE);
    const items = [];
    for (let page = 1; page <= pageCount; page++) {
      const before = detailsRead();
      const requested = page === pageCount ? page + 1 : page;
      const result = tasks.list({ ...view, status, page: requested });
      assert.equal(detailsRead() - before, result.items.length);
      assert.equal(result.page, page);
      assert.equal(result.total, rows.length);
      assert.equal(result.pageCount, pageCount);
      assert.equal(result.hasSeries, true);
      items.push(...result.items);
    }
    assert.deepEqual(items, rows);
  }
}

test('agenda pages read only the selected task details and match unpaged results across moves and statuses', t => {
  checkTaskPages(t, { agendaDate: '2026-11-16' });
});

test('month pages read only the selected task details and match unpaged results across moves and statuses', t => {
  checkTaskPages(t, { month: '2026-11' });
});

test('month flags only effective series, independently of the status filter', t => {
  const { tasks } = fixture(t);
  const series = tasks.create({ date: '2026-12-01', title: 'Единственный повтор', recurrence: { frequency: 'custom' } });
  tasks.moveOccurrence(series.id, series.date, '2026-11-16');
  const empty = { items: [], total: 0, page: 1, pageCount: 1 };
  assert.deepEqual(tasks.list({ month: '2026-12', page: 2 }), { ...empty, hasSeries: false });
  assert.deepEqual(tasks.list({ month: '2026-11', status: 'completed', page: 2 }), { ...empty, hasSeries: true });
  for (const month of ['0000-01', '2026-00', '2026-13', '2026-1', null]) {
    assert.throws(() => tasks.list({ month, page: 1 }), { code: 'VALIDATION' });
  }
});

test('month counts effective task dates by status without reading descriptions, while day returns the full tasks', t => {
  const { connection, tasks } = fixture(t);
  const calendar = new CalendarService(new InstructionRepository({ connection }), tasks);
  const date = '2028-02-29';
  const open = tasks.create({ date, title: 'Разовая', description: 'Текст' });
  const done = tasks.create({ date, title: 'Готово', completed: true });
  const monthly = tasks.create({ date: '2028-01-31', title: 'Повтор', recurrence: { frequency: 'monthly' } });
  tasks.moveOccurrence(monthly.id, date, '2028-03-01');
  const future = tasks.create({ date: '2028-03-02', title: 'Перенос', recurrence: { frequency: 'weekly' }, completed: true });
  tasks.moveOccurrence(future.id, future.date, date);
  const moved = tasks.get(future.id, date);
  const prepare = connection.prepare.bind(connection);
  const guard = t.mock.method(connection, 'prepare', sql => {
    assert.doesNotMatch(sql, /\bdescription\b/i);
    return prepare(sql);
  });
  const { days } = calendar.month({ month: '2028-02' });
  guard.mock.restore();
  assert.equal(days.length, 29);
  assert.ok(days.slice(0, -1).every(day => day.tasks === 0 && day.completedTasks === 0));
  assert.deepEqual([days.at(-1).tasks, days.at(-1).completedTasks], [1, 2]);
  assert.deepEqual(calendar.day({ date }).tasks, [open, done, moved]);
});

test('a task month returns all effective occurrences and reflects moves across months', (t) => {
  const { tasks } = fixture(t);
  const series = tasks.create({ date: '2028-01-31', title: 'Проверка', recurrence: { frequency: 'monthly' } });
  const oneTime = tasks.create({ date: '2028-02-29', title: 'Отчёт' });
  tasks.moveOccurrence(series.id, '2028-01-31', '2028-02-02');
  tasks.updateOccurrence(series.id, '2028-02-02', true);
  tasks.moveOccurrence(series.id, '2028-02-29', '2028-03-01');

  assert.deepEqual(tasks.list({ month: '2028-02' }), [tasks.get(series.id, '2028-02-02'), oneTime]);
  assert.deepEqual(tasks.list({ month: '9999-12' }), [tasks.get(series.id, '9999-12-31')]);
});

test('task agenda and month queries require a valid and unambiguous date selection', (t) => {
  const { tasks } = fixture(t);
  for (const request of [
    { agendaDate: null }, { agendaDate: '2028-02-30' }, { month: '2028-2' }, { month: ['2028-02'] }, { month: '0000-01' },
    { agendaDate: '2028-02-29', month: '2028-02' }, { agendaDate: '2028-02-29', month: '2028-02', page: 1 },
    { month: '2028-02', from: '2028-02-01' }, { agendaDate: '2028-02-29', to: '' },
  ]) assert.throws(() => tasks.list(request), { code: 'VALIDATION' });
});

test('recurring task updates save completion only for the selected date', (t) => {
  const { connection, tasks } = fixture(t);
  const series = tasks.create({ date: '2026-01-01', recurrence: { frequency: 'monthly', dayOfMonth: 31 }, title: 'Отчёт' });
  const first = '2026-01-31';
  const second = '2026-02-28';
  tasks.update(series.id, { title: 'Месячный отчёт' }, { date: first, completed: true });
  assert.equal(tasks.get(series.id, first).completed, true);
  assert.equal(tasks.get(series.id, second).completed, false);
  assert.equal(tasks.get(series.id, second).title, 'Месячный отчёт');

  assert.throws(() => tasks.update(series.id, { title: 'Новый заголовок' }, { date: '2026-03-30', completed: true }));
  assert.equal(tasks.get(series.id).title, 'Месячный отчёт');
  tasks.updateOccurrence(series.id, first, true);
  assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM calendar_task_completions').get().count, 1);
  tasks.updateOccurrence(series.id, first, false);
  assert.equal(tasks.get(series.id, first).completed, false);
});

test('quarterly, yearly and manually selected dates use the same occurrence query', (t) => {
  const { tasks } = fixture(t);
  const date = '2026-11-16';
  const quarterly = tasks.create({ date, title: 'Квартал', recurrence: { frequency: 'quarterly', dayOfMonth: 31 } });
  const yearly = tasks.create({ date, title: 'Год', recurrence: { frequency: 'yearly', monthOfYear: 2, dayOfMonth: 29 } });
  const custom = tasks.create({ date, title: 'Даты', recurrence: { frequency: 'custom', customDates: ['2026-12-02', date, '2026-12-02'] } });
  assert.deepEqual(custom.recurrence.customDates, ['2026-12-02']);
  assert.deepEqual(tasks.occurrences({ from: date, to: '2027-02-28' }).map(({ id, date }) => [id, date]), [
    [custom.id, '2026-11-16'], [quarterly.id, '2026-11-30'], [custom.id, '2026-12-02'],
    [quarterly.id, '2027-02-28'], [yearly.id, '2027-02-28'],
  ]);
  assert.throws(() => tasks.update(custom.id, { recurrence: { frequency: 'custom', customDates: ['2026-11-15'] } }));
});

test('converting a completed one-time task preserves its completed date only', (t) => {
  const { tasks } = fixture(t);
  const date = '2026-11-16';
  const original = tasks.create({ date, title: 'Проверка', completed: true });
  tasks.update(original.id, { recurrence: { frequency: 'weekly' } });
  assert.equal(tasks.get(original.id, date).completed, true);
  assert.equal(tasks.get(original.id, '2026-11-23').completed, false);
  const cleared = tasks.update(original.id, { recurrence: { frequency: '' }, completed: false });
  assert.equal(cleared.recurrence, undefined);
  assert.equal(cleared.completed, false);
  tasks.update(original.id, { recurrence: { frequency: 'weekly' } });
  assert.equal(tasks.get(original.id, date).completed, false);
});

test('upgrading schema 13 archives only dormant completions and keeps active ones', t => {
  const connection = new DatabaseSync(':memory:');
  t.after(() => connection.close());
  for (const migration of migrations.filter(({ version }) => version <= 13)) connection.exec(migration.sql);
  connection.exec(`PRAGMA user_version = 13;
    INSERT INTO calendar_tasks (id, title, date, recurrence, created_at, updated_at)
    VALUES (1, 'Once', '2026-01-01', '', '2026-01-01', '2026-01-01'),
           (2, 'Weekly', '2026-01-01', '{"frequency":"weekly"}', '2026-01-01', '2026-01-01');
    INSERT INTO calendar_task_completions (task_id, date) VALUES (1, '2026-01-08'), (2, '2026-01-08');`);
  migrate(connection);
  migrate(connection);
  const rows = connection.prepare('SELECT task_id, archived FROM calendar_task_completions ORDER BY task_id').all();
  assert.deepEqual(rows.map(row => [row.task_id, row.archived]), [[1, 1], [2, 0]]);
  const tasks = new TaskRepository({ connection });
  tasks.update(1, { recurrence: { frequency: 'weekly' } });
  assert.equal(tasks.get(1, '2026-01-08').completed, false);
  assert.equal(tasks.get(2, '2026-01-08').completed, true);
});

test('disabling a series archives later completions without marking a new series complete', t => {
  const { connection, tasks } = fixture(t);
  const recurrence = { frequency: 'weekly' };
  const { id } = tasks.create({ date: '2026-01-01', title: 'Отчёт', recurrence });
  const date = '2026-01-08';
  tasks.updateOccurrence(id, date, true);
  tasks.update(id, { recurrence: { frequency: '' }, completed: false });
  tasks.update(id, { recurrence });
  assert.equal(tasks.get(id, date).completed, false);
  assert.equal(tasks.occurrences({ from: date, to: date })[0].completed, false);
  assert.equal(tasks.list({ agendaDate: date })[0].completed, false);
  assert.equal(tasks.overdueBefore('2026-01-09')[0].completed, false);
  assert.equal(connection.prepare('SELECT archived FROM calendar_task_completions WHERE task_id = ? AND date = ?').get(id, date).archived, 1);
  tasks.moveOccurrence(id, date, '2026-01-09');
  assert.equal(tasks.occurrences({ from: '2026-01-09', to: '2026-01-09' })[0].completed, false);
  tasks.updateOccurrence(id, '2026-01-09', true);
  assert.equal(tasks.get(id, '2026-01-09').completed, true);
});

test('moving an occurrence keeps its completion and leaves the rest of the series scheduled', (t) => {
  const { connection, tasks } = fixture(t);
  const anchor = '2026-11-16';
  const originalDate = '2026-11-23';
  const date = '2026-11-18';
  const series = tasks.create({ date: anchor, recurrence: { frequency: 'weekly' }, title: 'Проверка' });
  tasks.updateOccurrence(series.id, originalDate, true);

  assert.deepEqual(tasks.moveOccurrence(series.id, originalDate, date), {
    ...series, date, seriesDate: anchor, originalDate, completed: true,
  });
  assert.equal(tasks.get(series.id, originalDate), null);
  assert.deepEqual(tasks.occurrences({ from: anchor, to: '2026-11-30' })
    .map(({ date, completed }) => [date, completed]), [[anchor, false], [date, true], ['2026-11-30', false]]);
  assert.equal(tasks.occurrences({ from: date, to: date })[0].completed, true);
  assert.throws(() => tasks.updateOccurrence(series.id, originalDate, false), /На эту дату/);
  const edited = tasks.update(series.id, { title: 'Новый заголовок' }, { date, completed: false });
  assert.equal(edited.title, 'Новый заголовок');
  assert.equal(edited.originalDate, originalDate);
  assert.equal(edited.completed, false);
  tasks.updateOccurrence(series.id, date, true);

  const secondDate = '2026-12-02';
  assert.equal(tasks.moveOccurrence(series.id, date, secondDate).originalDate, originalDate);
  assert.equal(tasks.get(series.id, date), null);
  const restored = tasks.moveOccurrence(series.id, secondDate, originalDate);
  assert.equal(restored.originalDate, undefined);
  assert.equal(restored.completed, true);
  assert.equal(tasks.get(series.id, secondDate), null);
  assert.deepEqual(tasks.occurrenceMoves(), []);
  assert.equal(connection.prepare('SELECT date FROM calendar_task_completions').get().date, originalDate);
});

test('moved dates may precede the series or replace another date only after it is vacated', (t) => {
  const { tasks } = fixture(t);
  const anchor = '2026-11-16';
  const originalDate = '2026-11-23';
  const movedDate = '2026-11-01';
  const series = tasks.create({ date: anchor, recurrence: { frequency: 'weekly' }, title: 'Проверка' });
  const oneTime = tasks.create({ date: originalDate, title: 'Задача' });
  assert.throws(() => tasks.moveOccurrence(series.id, originalDate, anchor), /уже запланировано/);
  assert.throws(() => tasks.moveOccurrence(oneTime.id, originalDate, movedDate), /повторяющейся/);
  assert.equal(tasks.moveOccurrence(series.id, originalDate, originalDate).date, originalDate);
  assert.deepEqual(tasks.occurrenceMoves(), []);

  tasks.moveOccurrence(series.id, anchor, movedDate);
  tasks.moveOccurrence(series.id, originalDate, anchor);
  assert.equal(tasks.get(series.id, anchor).originalDate, originalDate);
  assert.equal(tasks.get(series.id, originalDate), null);
  assert.throws(() => tasks.moveOccurrence(series.id, movedDate, anchor), /уже запланировано/);
  assert.deepEqual(tasks.occurrenceMoves(), [
    { taskId: series.id, originalDate: anchor, date: movedDate },
    { taskId: series.id, originalDate, date: anchor },
  ]);
  assert.deepEqual(tasks.occurrences({ from: movedDate, to: movedDate })
    .map(({ id, date }) => [id, date]), [[series.id, movedDate]]);
  assert.deepEqual(tasks.occurrences({ from: anchor, to: originalDate })
    .map(({ id, date }) => [id, date]), [[series.id, anchor], [oneTime.id, originalDate]]);
});

test('checking many moves indexes manual dates once per edit', () => {
  let scans = 0;
  const dates = ['2026-01-02', '2026-01-03', '2026-01-04'];
  const recurrence = { frequency: 'custom', get customDates() { scans++; return dates; } };
  const task = { date: '2026-01-01', recurrence };
  const moves = dates.map(originalDate => ({ originalDate, date: originalDate.replace('-01-', '-02-') }));
  const result = planOccurrenceUpdate(task, { ...task, title: 'Edited' }, moves);
  assert.deepEqual(result.removedMoves, []);
  assert.ok(scans <= 1, `Manual schedule read ${scans} times`);
});

test('editing the schedule preserves valid moves, removes obsolete ones and rejects new collisions', (t) => {
  const { tasks } = fixture(t);
  const date = '2026-11-16';
  const originalDate = '2026-11-23';
  const targetDate = '2026-11-25';
  const series = tasks.create({ date, recurrence: { frequency: 'weekly' }, title: 'Проверка' });
  tasks.moveOccurrence(series.id, originalDate, targetDate);
  tasks.update(series.id, { recurrence: { frequency: 'custom', customDates: [originalDate] } });
  assert.equal(tasks.get(series.id, targetDate).originalDate, originalDate);

  assert.throws(() => tasks.update(series.id, {
    title: 'Новый заголовок', recurrence: { frequency: 'custom', customDates: [originalDate, targetDate] },
  }), /на дату переноса/);
  assert.equal(tasks.get(series.id).title, 'Проверка');
  assert.equal(tasks.get(series.id, targetDate).originalDate, originalDate);

  // The Wednesday becomes a new scheduled occurrence in place of the old moved Monday.
  const newSchedule = { recurrence: { frequency: 'weekly', dayOfWeek: 3 } };
  assert.throws(() => tasks.update(series.id, newSchedule, { date: targetDate, completed: true }), { code: 'VALIDATION' });
  assert.equal(tasks.get(series.id, targetDate).originalDate, originalDate);
  tasks.update(series.id, newSchedule);
  assert.deepEqual(tasks.occurrenceMoves(), []);
  assert.equal(tasks.get(series.id, targetDate).originalDate, undefined);
  assert.equal(tasks.get(series.id, targetDate).completed, false);
});
