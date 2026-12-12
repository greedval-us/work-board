import { daysInMonth, validateDate, validateId, validateTask, ValidationError } from '../../shared/registry.js';
import { ISO_MONTH_PATTERN } from '../../shared/constants/dates.js';
import { firstTaskOccurrence } from '../../shared/taskRecurrence.js';
import { validateDateRange } from '../../shared/validation.js';
import { applyOccurrenceChanges, moveOccurrence, prepareOccurrenceChanges, updateOccurrence, writeCompletion } from './tasks/occurrenceWrites.js';
import { AppError } from '../errors/AppError.js';
import { agendaTasks, findTask, listOccurrenceMoves, listStoredTasks, occurrencesInRange, overdueTasks } from './tasks/queries.js';

const TASK_NOT_FOUND = 'Задача не найдена.';

function taskValues({ title, date, description, priority, completed, recurrence }) {
  return [title, date, description, priority, Number(!recurrence && completed), recurrence ? JSON.stringify(recurrence) : ''];
}

export class TaskRepository {
  constructor(database) { this.database = database; }

  list(request = {}) {
    if (!request || typeof request !== 'object' || Array.isArray(request)) throw new ValidationError('Некорректный запрос задач.');
    const { from, to, agendaDate, month } = request;
    if (agendaDate === undefined && month === undefined) return listStoredTasks(this.database, { from, to });
    if ((agendaDate !== undefined && month !== undefined) || from !== undefined || to !== undefined) {
      throw new ValidationError('Выберите один режим просмотра задач.');
    }
    if (agendaDate !== undefined) return agendaTasks(this.database, validateDate(agendaDate, 'Дата списка задач'));
    if (typeof month !== 'string' || !ISO_MONTH_PATTERN.test(month)) throw new ValidationError('Выберите корректный месяц.');
    const [year, number] = month.split('-').map(Number);
    return this.occurrences({ from: `${month}-01`, to: `${month}-${daysInMonth(year, number)}` });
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
