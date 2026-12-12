import { validateDate } from '../dates.js';
import { ValidationError } from '../errors.js';
import { validateEnum, validateRecord } from '../validation.js';
import { controlPeriodForDate, isControlPeriodOverridden } from './periods.js';
import {
  isValidControlDayOfMonth, isValidControlDayOfWeek, isValidControlMonthOfYear, scheduleOriginLookup, supportsControlDayOfMonth,
} from './recurrence.js';

export const CONTROL_FREQUENCIES = Object.freeze({
  '': 'Без промежуточного контроля',
  daily: 'Ежедневно',
  weekly: 'Еженедельно',
  monthly: 'Ежемесячно',
  quarterly: 'Ежеквартально',
  semiannual: 'Полугодие',
  yearly: 'Ежегодно',
  custom: 'Другое (даты вручную)',
});

export const CONTROL_WEEKDAY_LABELS = Object.freeze({
  1: 'Понедельник',
  2: 'Вторник',
  3: 'Среда',
  4: 'Четверг',
  5: 'Пятница',
  6: 'Суббота',
  7: 'Воскресенье',
});

export const CONTROL_MARK_LIMIT = 10_000;

export function emptyControlSchedule() {
  return { frequency: '', firstDate: '', customDates: [], marks: [] };
}

export function checkScheduleBounds(date, controlDate, deadline) {
  if (controlDate && date < controlDate) {
    throw new ValidationError('Дата промежуточного контроля не может быть раньше даты постановки на контроль.');
  }
  if (deadline && date > deadline) {
    throw new ValidationError('Дата промежуточного контроля не может быть позже срока исполнения.');
  }
}

function validateMarks(values) {
  if (!Array.isArray(values)) throw new ValidationError('Отметки промежуточного контроля: укажите список отметок.');
  const byDate = new Map();
  for (const value of values) {
    const { date, text, actualDate } = validateRecord(value, 'Отметка промежуточного контроля');
    validateDate(date, 'Дата отметки промежуточного контроля');
    if (actualDate !== undefined) validateDate(actualDate, 'Фактическая дата исполнения');
    if (typeof text !== 'string' || text.length > CONTROL_MARK_LIMIT) {
      throw new ValidationError(`Отметка промежуточного контроля: укажите текст длиной до ${CONTROL_MARK_LIMIT} символов.`);
    }
    if (text.trim()) byDate.set(date, { date, text, ...(actualDate ? { actualDate } : {}) });
    else byDate.delete(date);
  }
  return [...byDate.keys()].sort().map(date => byDate.get(date));
}

// Moved checkpoints use their destination. Completed moves remain as history when the period changes.
export function controlDatesRequiringBounds(schedule) {
  const { frequency, customDates = [], moves = [], marks = [], periodDates = {} } = schedule;
  const markedDates = new Set(marks.filter(mark => mark.text.trim()).map(mark => mark.date));
  const movedOrigins = new Set();
  const dates = Object.values(periodDates).filter(Boolean);
  for (const { from, to } of moves) {
    if (from !== to) movedOrigins.add(from);
    if (!markedDates.has(to) && !isControlPeriodOverridden(schedule, to)) dates.push(to);
  }
  if (frequency) {
    for (const date of customDates) {
      if (!movedOrigins.has(date) && !isControlPeriodOverridden(schedule, date)) dates.push(date);
    }
  }
  return dates;
}

function validatePeriodDates(value, frequency) {
  const entries = Object.entries(validateRecord(value, 'Даты контроля по периодам'));
  for (const [start, date] of entries) {
    const period = controlPeriodForDate(frequency, start);
    if (!period || period.start !== start) throw new ValidationError('Укажите корректное начало периода контроля.');
    if (date === '') continue;
    validateDate(date, 'Дата промежуточного контроля');
    if (date < period.start || date > period.end) throw new ValidationError('Дата контроля должна попадать в выбранный период.');
  }
  return Object.fromEntries(entries.sort(([left], [right]) => left.localeCompare(right)));
}

function validateMoves(values, schedule) {
  if (!Array.isArray(values)) throw new ValidationError('Переносы промежуточного контроля: укажите список переносов.');
  const byOrigin = new Map();
  const destinations = new Set();
  const scheduled = scheduleOriginLookup(schedule);
  for (const value of values) {
    const { from, to } = validateRecord(value, 'Перенос промежуточного контроля');
    validateDate(from, 'Исходная дата промежуточного контроля');
    validateDate(to, 'Новая дата промежуточного контроля');
    if (!scheduled(from)) throw new ValidationError('Исходная дата отсутствует в графике промежуточного контроля.');
    if (byOrigin.has(from) || destinations.has(to)) throw new ValidationError('Переносы промежуточного контроля не могут повторять даты.');
    byOrigin.set(from, to);
    destinations.add(to);
  }
  for (const [from, to] of byOrigin) {
    if (from !== to && scheduled(to) && !byOrigin.has(to)) {
      throw new ValidationError('На выбранную дату уже назначен промежуточный контроль.');
    }
  }
  return [...byOrigin].filter(([from, to]) => from !== to)
    .sort(([left], [right]) => left.localeCompare(right)).map(([from, to]) => ({ from, to }));
}

function validateSelectors({ frequency, dayOfMonth, dayOfWeek, monthOfYear }) {
  if (dayOfMonth !== undefined) {
    if (!supportsControlDayOfMonth(frequency)) {
      throw new ValidationError('Число месяца нельзя указать для выбранной периодичности.');
    }
    if (!isValidControlDayOfMonth(dayOfMonth)) {
      throw new ValidationError('Число месяца: укажите целое число от 1 до 31.');
    }
  }
  if (dayOfWeek !== undefined) {
    if (frequency !== 'weekly') throw new ValidationError('День недели можно указать только для еженедельного контроля.');
    if (!isValidControlDayOfWeek(dayOfWeek)) throw new ValidationError('День недели: выберите день от понедельника до воскресенья.');
  }
  if (monthOfYear !== undefined) {
    if (frequency !== 'yearly') throw new ValidationError('Месяц можно указать только для ежегодного контроля.');
    if (!isValidControlMonthOfYear(monthOfYear)) throw new ValidationError('Месяц: выберите месяц от января до декабря.');
  }
}

function validateCustomDates(frequency, customDates) {
  if (!Array.isArray(customDates)) throw new ValidationError('Даты промежуточного контроля: укажите список дат.');
  for (const date of customDates) {
    validateDate(date, 'Дата промежуточного контроля');
  }
  if (frequency === 'custom' && !customDates.length) {
    throw new ValidationError('Укажите хотя бы одну дату промежуточного контроля.');
  }
  return frequency ? [...new Set(customDates)].sort() : [];
}

function validateDates({ frequency, firstDate, customDates, periodDates }, controlDate, deadline) {
  const recurring = frequency && frequency !== 'custom';
  if (periodDates !== undefined && !recurring) throw new ValidationError('Выберите периодичность для дат контроля по периодам.');
  if (firstDate !== '' || (recurring && periodDates === undefined)) validateDate(firstDate, 'Первая дата промежуточного контроля');
  if (recurring && firstDate) checkScheduleBounds(firstDate, controlDate, deadline);
  return { firstDate: recurring ? firstDate : '', customDates: validateCustomDates(frequency, customDates) };
}

export function validateControlSchedule(value = {}, { controlDate, deadline } = {}) {
  const {
    frequency = '', firstDate = '', customDates = [], marks = [], moves = [], dayOfMonth, dayOfWeek, monthOfYear, periodDates,
  } = validateRecord(value, 'График промежуточного контроля');
  validateEnum(frequency, CONTROL_FREQUENCIES, 'Периодичность промежуточного контроля');
  validateSelectors({ frequency, dayOfMonth, dayOfWeek, monthOfYear });
  const dates = validateDates({ frequency, firstDate, customDates, periodDates }, controlDate, deadline);
  const schedule = {
    frequency,
    ...dates,
    marks: validateMarks(marks),
    ...(dayOfMonth === undefined ? {} : { dayOfMonth }),
    ...(dayOfWeek === undefined ? {} : { dayOfWeek }),
    ...(monthOfYear === undefined ? {} : { monthOfYear }),
    ...(periodDates === undefined ? {} : { periodDates: validatePeriodDates(periodDates, frequency) }),
  };
  const normalizedMoves = validateMoves(moves, schedule);
  for (const date of controlDatesRequiringBounds({ ...schedule, moves })) checkScheduleBounds(date, controlDate, deadline);
  if (normalizedMoves.length) schedule.moves = normalizedMoves;
  return schedule;
}
