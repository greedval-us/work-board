import { daysInMonth, instructionDeadline, validateDate, ValidationError } from '../../shared/registry.js';
import { ISO_MONTH_PATTERN } from '../../shared/constants/dates.js';
import { MAX_YEAR, MIN_YEAR } from '../../shared/dates.js';
import { INSTRUCTION_STATUS } from '../../shared/constants/registry.js';
import { ENTITY_TYPES } from '../../shared/constants/entities.js';
import { iterateControlCheckpoints } from '../../shared/controlSchedule.js';
import { expandYearCalendar } from '../../shared/yearCalendar.js';

const registryCounts = { open: 'controls', completed: 'completedControls', checks: 'checkpoints',
  marked: 'completedCheckpoints', inactive: 'inactiveCheckpoints' };
const planCounts = { open: 'plans', completed: 'completedPlans', checks: 'planCheckpoints',
  marked: 'completedPlanCheckpoints', inactive: 'inactivePlanCheckpoints' };

function deadlines(repository, from, to) {
  return repository.all({ filters: { deadlineFrom: from, deadlineTo: to } });
}

function* checkpoints(repository, from, to) {
  for (const record of repository.scheduledForCalendar({ from, to })) {
    const { id, title, instructionNumber, executor, controlSchedule } = record;
    const identity = Object.hasOwn(record, 'planItem')
      ? { planId: id, planItem: record.planItem, activity: record.activity }
      : { instructionId: id };
    for (const checkpoint of iterateControlCheckpoints(controlSchedule, { from, to, deadline: instructionDeadline(record) })) {
      yield { ...checkpoint, ...identity, title, instructionNumber, executor,
        ...(record.status === INSTRUCTION_STATUS.COMPLETED && { recordCompleted: true }) };
    }
  }
}

function countControls(byDate, repository, from, to, counts) {
  for (const { date, status, total } of repository.deadlineCounts({ from, to })) {
    const key = status === INSTRUCTION_STATUS.COMPLETED ? counts.completed : counts.open;
    byDate.get(date)[key] += total;
  }
  for (const { controlSchedule, deadline, status } of repository.schedulesForCounts({ from, to })) {
    for (const { date, mark } of iterateControlCheckpoints(JSON.parse(controlSchedule), { from, to, deadline })) {
      const day = byDate.get(date);
      day[mark ? counts.marked : counts.checks] += 1;
      if (!mark && status === INSTRUCTION_STATUS.COMPLETED) day[counts.inactive] = (day[counts.inactive] ?? 0) + 1;
    }
  }
}

function yearRange({ section, year, closed }) {
  if (section !== ENTITY_TYPES.INSTRUCTIONS && section !== ENTITY_TYPES.PLANS) throw new ValidationError('Выберите раздел контроля.');
  if (typeof closed !== 'boolean') throw new ValidationError('Выберите активный или закрытый контроль.');
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
    throw new ValidationError(`Выберите год от ${MIN_YEAR} до ${MAX_YEAR}.`);
  }
  const prefix = String(year).padStart(4, '0');
  return { from: `${prefix}-01-01`, to: `${prefix}-12-31`, closed };
}

function yearRecords(rows, { from, to, closed }) {
  const records = [];
  for (const { deadline, status, controlSchedule, ...record } of rows) {
    const due = deadline >= from && deadline <= to ? deadline : '';
    const pendingDates = [];
    const markedDates = [];
    if (controlSchedule) {
      const schedule = JSON.parse(controlSchedule);
      const visible = closed ? { marks: schedule.marks } : schedule;
      for (const { date, mark } of iterateControlCheckpoints(visible, { from, to, deadline })) {
        (mark ? markedDates : pendingDates).push(date);
      }
    }
    if (!due && !pendingDates.length && !markedDates.length) continue;
    records.push({ record, deadline: due, recordCompleted: status === INSTRUCTION_STATUS.COMPLETED, pendingDates, markedDates });
  }
  return records;
}

export class CalendarService {
  constructor(instructions, tasks, { plans, isPlanningEnabled = () => false } = {}) {
    this.instructions = instructions;
    this.tasks = tasks;
    this.plans = plans;
    this.isPlanningEnabled = isPlanningEnabled;
  }

  year(request) {
    const range = yearRange(request ?? {});
    const planning = request.section === ENTITY_TYPES.PLANS;
    const repository = planning ? this.plans : this.instructions;
    const rows = planning && !this.isPlanningEnabled() ? [] : repository.calendarRecords(range);
    const result = { closed: range.closed, records: yearRecords(rows, range) };
    return request.compact === true ? result : expandYearCalendar(result);
  }

  month(request = {}) {
    const month = request?.month;
    if (typeof month !== 'string' || !ISO_MONTH_PATTERN.test(month)) throw new ValidationError('Выберите корректный месяц.');
    const from = validateDate(`${month}-01`, 'Месяц');
    const [year, number] = month.split('-').map(Number);
    const count = daysInMonth(year, number);
    const to = `${month}-${String(count).padStart(2, '0')}`;
    const planning = this.isPlanningEnabled();
    const days = Array.from({ length: count }, (_, index) => ({
      date: `${month}-${String(index + 1).padStart(2, '0')}`,
      controls: 0, completedControls: 0, tasks: 0, completedTasks: 0, checkpoints: 0, completedCheckpoints: 0,
      ...(planning ? { plans: 0, completedPlans: 0, planCheckpoints: 0, completedPlanCheckpoints: 0 } : {}),
    }));
    const byDate = new Map(days.map(day => [day.date, day]));
    countControls(byDate, this.instructions, from, to, registryCounts);
    if (planning) {
      countControls(byDate, this.plans, from, to, planCounts);
    }
    for (const { date, completed, total } of this.tasks.occurrenceCounts({ from, to })) {
      const key = completed ? 'completedTasks' : 'tasks';
      byDate.get(date)[key] += total;
    }
    return { days };
  }

  day(request = {}) {
    const date = request?.date;
    validateDate(date);
    return {
      instructions: deadlines(this.instructions, date, date),
      tasks: this.tasks.occurrences({ from: date, to: date }),
      checkpoints: [...checkpoints(this.instructions, date, date)],
      ...(this.isPlanningEnabled() ? {
        plans: deadlines(this.plans, date, date),
        planCheckpoints: [...checkpoints(this.plans, date, date)],
      } : {}),
    };
  }
}
