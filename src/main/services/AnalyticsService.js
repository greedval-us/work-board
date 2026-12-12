import { daysInMonth, localDate } from '../../shared/dates.js';
import { normalizeAnalyticsFilters } from '../../shared/analytics.js';
import { isControlOverdue } from '../../shared/controlRecord.js';
import { REGISTRY_PAGINATION } from '../../shared/constants/registry.js';
import { ValidationError } from '../../shared/errors.js';
import { analyticsControls } from '../domain/analyticsControls.js';
import { AnalyticsSummary } from '../domain/AnalyticsSummary.js';

const INSTRUCTION_PAGE_SIZE = REGISTRY_PAGINATION.DEFAULT_SIZE;

function countDay(days, month, date) {
  if (!days.has(month)) {
    const [year, number] = month.split('-').map(Number);
    days.set(month, new Uint32Array(daysInMonth(year, number)));
  }
  days.get(month)[Number(date.slice(-2)) - 1]++;
}

function positionInDay({ summary: { timeline }, days }, offset) {
  for (const { month, total } of timeline) {
    if (offset >= total) { offset -= total; continue; }
    for (const [index, count] of days.get(month).entries()) {
      if (offset < count) return { date: `${month}-${String(index + 1).padStart(2, '0')}`, offset };
      offset -= count;
    }
  }
}

export class AnalyticsService {
  #cachedSummary = null;

  constructor({ repository, today = localDate, detailKey = 'instructions' }) {
    this.repository = repository;
    this.today = today;
    this.detailKey = detailKey;
  }

  summary(request = {}) {
    const filters = normalizeAnalyticsFilters(request.filters);
    const requestedPage = request.page === undefined ? 1 : request.page;
    if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) throw new ValidationError('Некорректный номер страницы.');
    const asOf = this.today();
    const aggregate = this.#aggregate(filters, asOf);
    const { summary, executorOptions } = aggregate;
    let details = null;
    if (filters.executor) {
      const pageCount = Math.max(1, Math.ceil(summary.totals.total / INSTRUCTION_PAGE_SIZE));
      const page = Math.min(requestedPage, pageCount);
      const items = summary.totals.total ? this.#page(filters, aggregate, page) : [];
      details = { items, page, pageCount };
    }
    return { filters, asOf, ...summary, executorOptions, [this.detailKey]: details };
  }

  #aggregate(filters, asOf) {
    // A page only changes the details. Keep one aggregate per section, never the expanded records.
    const version = this.repository.dataVersion;
    const key = version && JSON.stringify([version, asOf, filters]);
    if (key && this.#cachedSummary?.key === key) return this.#cachedSummary.result;

    const summary = new AnalyticsSummary();
    const days = filters.executor ? new Map() : null;
    for (const { date, status, closed, executorKey, executorLabel } of analyticsControls(this.repository.records(filters), filters)) {
      const month = date.slice(0, 7);
      if (days) countDay(days, month, date);
      summary.add({ month, executorKey, executorLabel, total: 1,
        closed: Number(closed), overdue: Number(isControlOverdue(date, asOf, status, closed)) });
    }
    const executorOptions = this.repository.executorOptions().sort((left, right) => left.label.localeCompare(right.label, 'ru-RU'));
    const result = { summary: summary.toResult(), executorOptions, days };
    this.#cachedSummary = key ? { key, result } : null;
    return result;
  }

  #page(filters, aggregate, page) {
    // Only expand the dates on this page. Within each day the repository yields ID order,
    // with the deadline before the same record's checkpoint.
    const start = (page - 1) * INSTRUCTION_PAGE_SIZE;
    const size = Math.min(INSTRUCTION_PAGE_SIZE, aggregate.summary.totals.total - start);
    const first = positionInDay(aggregate, start);
    const last = positionInDay(aggregate, start + size - 1);
    const range = { ...filters, from: first.date, to: last.date };
    const rows = [];
    let skipFirst = first.offset;
    let takeLast = last.offset + 1;
    for (const row of analyticsControls(this.repository.records(range), range)) {
      if (row.date === last.date) {
        if (!takeLast) continue;
        takeLast--;
      }
      if (row.date === first.date && skipFirst > 0) { skipFirst--; continue; }
      rows.push(row);
      if (rows.length === size) break;
    }
    return rows.sort((left, right) => left.date.localeCompare(right.date)).map(({ item }) => item);
  }
}
