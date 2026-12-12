import { daysInMonth, validateDate, validateId, validateTask, ValidationError } from '../../shared/registry.js';
import { ISO_MONTH_PATTERN } from '../../shared/constants/dates.js';
import { TASK_PAGE_SIZE, TASK_STATUS_FILTERS } from '../../shared/constants/taskList.js';
import { firstTaskOccurrence } from '../../shared/taskRecurrence.js';
import { validateDateRange, validateEnum } from '../../shared/validation.js';
import { applyOccurrenceChanges, moveOccurrence, prepareOccurrenceChanges, updateOccurrence, writeCompletion } from './tasks/occurrenceWrites.js';
import { AppError } from '../errors/AppError.js';
import {
  agendaTasks, findTask, listOccurrenceMoves, listStoredTasks, occurrenceCounts, occurrencesInRange, overdueTasks, taskPageQuery,
} from './tasks/queries.js';

const TASK_NOT_FOUND = 'Задача не найдена.';

function taskValues({ title, date, description, priority, completed, recurrence }) {
  return [title, date, description, priority, Number(!recurrence && completed), recurrence ? JSON.stringify(recurrence) : ''];
}

function taskPage({ total, hasSeries, read }, requested) {
  const pageCount = Math.max(1, Math.ceil(total / TASK_PAGE_SIZE));
  const page = Math.min(requested, pageCount);
  const items = read(TASK_PAGE_SIZE, (page - 1) * TASK_PAGE_SIZE);
  return { items, total, page, pageCount, hasSeries };
}

function validateListView({ agendaDate, month, from, to }, status) {
  if (agendaDate === undefined && month === undefined) {
    // Stored series have no completion of their own, even with a date range.
    if (status !== 'all') throw new ValidationError('Чтобы отфильтровать задачи по выполнению, укажите дату списка или месяц.');
    return;
  }
  if (from !== undefined || to !== undefined || (agendaDate !== undefined && month !== undefined)) {
    throw new ValidationError('Выберите один режим просмотра задач.');
  }
  if (agendaDate !== undefined) validateDate(agendaDate, 'Дата списка задач');
}

function validateListRequest(request) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) throw new ValidationError('Некорректный запрос задач.');
  const { page, status = 'all' } = request;
  validateEnum(status, TASK_STATUS_FILTERS, 'Статус задач');
  if (page !== undefined && (!Number.isSafeInteger(page) || page < 1)) throw new ValidationError('Некорректная страница задач.');
  validateListView(request, status);
}

function monthRange(month) {
  if (typeof month !== 'string' || !ISO_MONTH_PATTERN.test(month)) throw new ValidationError('Выберите корректный месяц.');
  const from = validateDate(`${month}-01`, 'Дата с');
  const [year, number] = month.split('-').map(Number);
  return { from, to: `${month}-${daysInMonth(year, number)}` };
}

export class TaskRepository {
  constructor(database) { this.database = database; }

  list(request = {}) {
    validateListRequest(request);
    const { page, status = 'all', agendaDate, month } = request;
    const range = month === undefined ? undefined : monthRange(month);
    if (page !== undefined && (range || agendaDate !== undefined)) {
      return taskPage(taskPageQuery(this.database.connection, { range, agendaDate }, status), page);
    }
    // Completion belongs to the effective occurrence, not the stored series.
    const rows = this.#listRows(request, range);
    const matches = status === 'all' ? rows : rows.filter(task => task.completed === (status === 'completed'));
    if (page === undefined) return matches;
    return taskPage({
      total: matches.length, hasSeries: rows.some(task => task.recurrence),
      read: (limit, offset) => matches.slice(offset, offset + limit),
    }, page);
  }

  #listRows({ from, to, agendaDate }, range) {
    if (range) return this.occurrences(range);
    return agendaDate === undefined ? listStoredTasks(this.database, { from, to }) : agendaTasks(this.database, agendaDate);
  }

  overdueBefore(day) {
    validateDate(day);
    return overdueTasks(this.database.connection, day);
  }

  occurrences({ from, to }) {
    validateDate(from, 'Дата с');
    validateDate(to, 'Дата по');
    validateDateRange(from, to);
    return occurrencesInRange(this.database.connection, { from, to });
  }

  occurrenceCounts(range) {
    return occurrenceCounts(this.database.connection, range);
  }

  get(id, date) {
    validateId(id);
    if (date !== undefined) validateDate(date, 'Дата задачи');
    return findTask(this.database.connection, id, date);
  }

  occurrenceMoves() {
    return listOccurrenceMoves(this.database.connection);
  }

  #requireTask(id) {
    const task = this.get(id);
    if (!task) throw new AppError(TASK_NOT_FOUND, 'NOT_FOUND');
    return task;
  }

  create(value) {
    const data = validateTask(value);
    const now = new Date().toISOString();
    const result = this.database.connection.prepare(`INSERT INTO calendar_tasks
      (title, date, description, priority, completed, recurrence, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(...taskValues(data), now, now);
    const id = Number(result.lastInsertRowid);
    if (data.recurrence && data.completed) writeCompletion(this.database.connection, id, { date: firstTaskOccurrence(data), completed: true });
    return this.get(id);
  }

  update(id, changes, occurrence) {
    const existing = this.#requireTask(id);
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw new ValidationError('Некорректные изменения задачи.');
    const data = validateTask({ ...existing, ...changes });
    const connection = this.database.connection;
    const occurrenceChanges = prepareOccurrenceChanges(connection, existing, data, occurrence);
    connection.prepare(`UPDATE calendar_tasks SET title = ?, date = ?, description = ?,
      priority = ?, completed = ?, recurrence = ?, updated_at = ? WHERE id = ?`)
      .run(...taskValues(data), new Date().toISOString(), id);
    applyOccurrenceChanges(connection, id, occurrenceChanges);
    return this.get(id, occurrence?.date);
  }

  updateOccurrence(id, date, completed) {
    return updateOccurrence(this.database.connection, this.#requireTask(id), date, completed);
  }

  moveOccurrence(id, from, to) {
    validateDate(from, 'Текущая дата повторения');
    validateDate(to, 'Новая дата повторения');
    moveOccurrence(this.database.connection, this.#requireTask(id), from, to);
    return this.get(id, to);
  }

  remove(id) {
    validateId(id);
    const result = this.database.connection.prepare('DELETE FROM calendar_tasks WHERE id = ?').run(id);
    if (!result.changes) throw new AppError(TASK_NOT_FOUND, 'NOT_FOUND');
    return { removed: true };
  }
}
