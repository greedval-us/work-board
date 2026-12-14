import { INSTRUCTION_STATUS, localDate, normalizeSearch } from '../../../shared/registry.js';
import { CONTROL_FREQUENCIES, getNextControlCheckpoint, hasUnmarkedControlCheckpoint, iterateControlCheckpoints } from '../../../shared/controlSchedule.js';
import { DATE_LIMITS } from '../../../shared/constants/dates.js';
import { EFFECTIVE_INSTRUCTION_DEADLINE_SQL, instructionDeadlineRange } from '../../database/instructionDeadline.js';

const NEXT_CHECKPOINT_SQL = `next_instruction_checkpoint(control_schedule, ${EFFECTIVE_INSTRUCTION_DEADLINE_SQL})`;
const CONTROL_FREQUENCY_SQL = `NULLIF(json_extract(NULLIF(control_schedule, ''), '$.frequency'), '')`;
const frequencyCases = Object.keys(CONTROL_FREQUENCIES).filter(Boolean)
  .map((frequency, index) => `WHEN '${frequency}' THEN ${index}`).join(' ');

const SORT_COLUMNS = Object.freeze({
  id: 'id', controlDate: 'control_date', incomingNumber: 'incoming_number', instructionNumber: 'instruction_number_search',
  documentType: 'document_type_search', source: 'source', title: 'title', summary: 'summary', deadline: 'deadline', extendedUntil: 'extended_until',
  executor: 'executor_search', controlFrequency: `CASE ${CONTROL_FREQUENCY_SQL} ${frequencyCases} END`,
  status: 'status', executionMark: 'execution_mark_search',
});

const registeredConnections = new WeakSet();

function registerCheckpointFunctions(connection) {
  if (registeredConnections.has(connection)) return;
  connection.function('next_instruction_checkpoint', { deterministic: true, directOnly: true }, (schedule, deadline) => {
    return schedule ? getNextControlCheckpoint(JSON.parse(schedule), deadline) || null : null;
  });
  connection.function('has_unmarked_instruction_checkpoint', { deterministic: true, directOnly: true }, (schedule, deadline, date) => {
    return schedule && hasUnmarkedControlCheckpoint(JSON.parse(schedule), date, deadline) ? 1 : 0;
  });
  connection.function('checkpoint_in_range', { deterministic: true, directOnly: true }, (schedule, deadline, from, to, unmarkedOnly) => {
    if (!schedule || deadline < from) return null;
    for (const row of iterateControlCheckpoints(JSON.parse(schedule), { from, to, deadline })) {
      if (row.scheduled && !(unmarkedOnly && row.mark)) {
        return JSON.stringify({ date: row.date, marked: Boolean(row.mark) });
      }
    }
    return null;
  });
  registeredConnections.add(connection);
}

function orderBy(sort, extraSortColumns, checkpointOrder) {
  const direction = sort.direction.toUpperCase();
  const nulls = sort.field === 'nextCheckpoint' || sort.field === 'controlFrequency' ? ' NULLS LAST' : '';
  const sortColumn = sort.field === 'nextCheckpoint' ? checkpointOrder : SORT_COLUMNS[sort.field] ?? extraSortColumns[sort.field];
  const order = `ORDER BY ${sortColumn} ${direction}${nulls}`;
  return sort.field === 'id' ? order : `${order}, id ${direction}`;
}

function searchConditions(filters, scope) {
  const clauses = [scope];
  const values = [];
  for (const [key, column] of [
    ['instructionNumber', 'instruction_number_search'], ['executor', 'executor_search'], ['executionMark', 'execution_mark_search'],
  ]) {
    if (!filters[key]) continue;
    clauses.push(`instr(${column}, ?) > 0`);
    values.push(normalizeSearch(filters[key]));
  }
  for (const [value, clause] of [
    [normalizeSearch(filters.documentType), 'document_type_search = ?'],
    [filters.status, 'status = ?'],
  ]) {
    if (!value) continue;
    clauses.push(clause);
    values.push(value);
  }
  return { clauses, values };
}

function checkpointBounds(filters) {
  return { from: filters.checkpointFrom || DATE_LIMITS.MIN, to: filters.checkpointTo || DATE_LIMITS.MAX };
}

function deadlineConditions(filters, { clauses, values }, { range, checkpointDate, from, to }) {
  const deadlines = instructionDeadlineRange(filters.deadlineFrom, filters.deadlineTo).filter(([value]) => value);
  if (range && deadlines.length) {
    values.unshift(...deadlines.map(([value]) => value));
    return deadlines.map(([, clause]) => clause).join(' AND ');
  }
  if (checkpointDate && (filters.checkpointFrom || filters.checkpointTo)) {
    // A required check today already satisfies the date alternative if today is in range.
    if (checkpointDate >= from && checkpointDate <= to) return '';
    if (!deadlines.length) clauses.push('0');
  }
  for (const [value, clause] of deadlines) {
    clauses.push(clause);
    values.push(value);
  }
  return '';
}

function checkpointConditions({ filters, today = localDate(), closed }, conditions) {
  const { clauses, values } = conditions;
  const hasRange = Boolean(filters.checkpointFrom || filters.checkpointTo);
  const { from, to } = checkpointBounds(filters);
  const checkpointDate = filters.checkpoint === 'today' ? today : '';
  const range = !closed && !checkpointDate && hasRange;
  const deadlineMatch = deadlineConditions(filters, conditions, { range, checkpointDate, from, to });
  if (closed) {
    if (filters.checkpoint || (hasRange && !filters.deadlineFrom && !filters.deadlineTo)) clauses.push('0');
    return { checkpointDate: '', overdue: false, range: false };
  }
  const overdue = filters.checkpoint === 'overdue';
  if (checkpointDate) {
    clauses.push("control_schedule <> ''", 'control_date <= ?', `${EFFECTIVE_INSTRUCTION_DEADLINE_SQL} >= ?`,
      `has_unmarked_instruction_checkpoint(control_schedule, ${EFFECTIVE_INSTRUCTION_DEADLINE_SQL}, ?) = 1`);
    values.push(checkpointDate, checkpointDate, checkpointDate);
  } else {
    addScheduleConditions(conditions, { range, overdue, deadlineMatch, from, to, today });
  }
  return { checkpointDate, overdue, range, deadlineMatch };
}

function addScheduleConditions({ clauses, values }, { range, overdue, deadlineMatch, from, to, today }) {
  if (overdue || (range && !deadlineMatch)) clauses.push("control_schedule <> ''");
  if (range) {
    if (!deadlineMatch) {
      clauses.push('control_date <= ?', `${EFFECTIVE_INSTRUCTION_DEADLINE_SQL} >= ?`);
      values.push(to, from);
    }
    // The SELECT parameters for checkpoint_in_range precede the WHERE parameters.
    values.unshift(from, to, Number(overdue));
  }
  if (overdue) {
    clauses.push('status <> ?');
    values.push(INSTRUCTION_STATUS.COMPLETED, today);
  }
}

function queryParts(request, extraSortColumns) {
  const { filters, sort, closed } = request;
  const scope = closed ? 'closed_at IS NOT NULL' : 'closed_at IS NULL';
  const conditions = searchConditions(filters, scope);
  const { checkpointDate, overdue, range, deadlineMatch } = checkpointConditions(request, conditions);
  const { clauses, values } = conditions;
  const checkpointOrder = range || overdue ? 'next_date' : closed || checkpointDate ? 'NULL' : NEXT_CHECKPOINT_SQL;
  const markColumn = range ? ', checkpointMarked' : '';
  return {
    scope, where: `WHERE ${clauses.join(' AND ')}`, values, overdue, range, checkpointDate, deadlineMatch,
    computedColumns: `${checkpointOrder} AS nextCheckpoint, ${CONTROL_FREQUENCY_SQL} AS controlFrequency${markColumn}`,
    order: orderBy(sort, extraSortColumns, checkpointOrder),
  };
}

// Share the expensive schedule check between the count and page without ranking individual instructions.
function todayPage(table, query, columns) {
  return `WITH matched AS MATERIALIZED (
      SELECT id FROM ${table} ${query.where}
    ), page AS (
      SELECT id FROM matched JOIN ${table} USING (id) ${query.order} LIMIT ? OFFSET ?
    )
    SELECT ${columns}, group_count
    FROM (SELECT COUNT(*) AS group_count FROM matched)
    LEFT JOIN page ON TRUE
    LEFT JOIN ${table} USING (id)
    ${query.order}`;
}

// Materialize each schedule once for filtering, sorting and counting.
function checkpointCandidates(query, from) {
  if (query.range) return `matches AS MATERIALIZED (
    SELECT id, checkpoint_in_range(control_schedule, ${EFFECTIVE_INSTRUCTION_DEADLINE_SQL}, ?, ?, ?) AS result
      ${query.deadlineMatch ? `, (${query.deadlineMatch}) AS deadline_match` : ''} ${from}
  ), checkpoints AS (
    SELECT id, json_extract(result, '$.date') AS next_date, json_extract(result, '$.marked') AS checkpointMarked
    FROM matches WHERE result IS NOT NULL ${query.deadlineMatch ? 'OR deadline_match' : ''}
  ),`;
  if (query.overdue) return `checkpoints AS MATERIALIZED (
    SELECT id, ${NEXT_CHECKPOINT_SQL} AS next_date ${from}
  ),`;
  return '';
}

// Rank narrow keys before loading the page's full records. An instruction forms its own group.
function rankedSelect({ table, groupColumn = 'id' }, query, columns, pagination) {
  const from = `FROM ${table} ${query.where}`;
  const candidates = checkpointCandidates(query, from);
  const overdueDate = query.deadlineMatch ? `COALESCE(next_date, ${NEXT_CHECKPOINT_SQL})` : 'next_date';
  const source = candidates ? `FROM checkpoints JOIN ${table} USING (id)${query.overdue ? ` WHERE ${overdueDate} < ?` : ''}` : from;
  const date = query.range ? 'next_date, checkpointMarked,' : query.overdue ? 'next_date,' : '';
  return `WITH ${candidates}
    ordered AS (
      SELECT id, ${date} ${groupColumn} AS group_key, ROW_NUMBER() OVER (${query.order}) AS row_position ${source}
    ), matched_groups AS (
      SELECT group_key, MIN(row_position) AS first_position FROM ordered GROUP BY group_key
    ), page_groups AS (
      SELECT * FROM matched_groups ORDER BY first_position ${pagination}
    )
    SELECT ${columns}, group_count
    FROM (SELECT COUNT(*) AS group_count FROM matched_groups)
    LEFT JOIN page_groups ON TRUE
    LEFT JOIN ordered USING (group_key)
    LEFT JOIN ${table} USING (id)
    ORDER BY first_position, row_position`;
}

export function controlListQuery(database, request, config, { short = false } = {}) {
  const { table, groupColumn, extraSortColumns = {} } = config;
  const query = queryParts(request, extraSortColumns);
  const columns = short ? config.shortColumns : `${config.columns}, ${query.computedColumns}`;
  const connection = database.connection;
  registerCheckpointFunctions(connection);
  const from = `FROM ${table} ${query.where}`;

  function formatRow(row) {
    const item = { ...row };
    delete item.group_count;
    if (!short) {
      item.nextCheckpoint ??= query.checkpointDate;
      item.controlFrequency ??= '';
    }
    return item;
  }

  function read(paged) {
    const pagination = paged ? 'LIMIT ? OFFSET ?' : '';
    const pageValues = paged ? [request.limit, request.offset] : [];
    const todayInstructions = paged && query.checkpointDate && !groupColumn;
    if (groupColumn || query.overdue || query.range || todayInstructions) {
      const select = todayInstructions ? todayPage(table, query, columns) : rankedSelect(config, query, columns, pagination);
      const rows = connection.prepare(select).all(...query.values, ...pageValues);
      // The left join preserves the count even when the requested page is empty.
      const items = rows[0].id === null ? [] : rows.map(formatRow);
      return { items, total: rows[0].group_count };
    }
    const total = paged ? connection.prepare(`SELECT COUNT(*) AS total ${from}`).get(...query.values).total : undefined;
    const select = `SELECT ${columns} ${from} ${query.order} ${pagination}`;
    const items = connection.prepare(select).all(...query.values, ...pageValues).map(formatRow);
    return { items, total };
  }

  return {
    all() { return read(false).items; },
    page() {
      const page = read(true);
      const documentTypes = connection.prepare(`SELECT MIN(document_type) AS label FROM ${table}
        WHERE ${query.scope} AND document_type_search <> ''
        GROUP BY document_type_search ORDER BY document_type_search`).all().map(({ label }) => label);
      return { ...page, documentTypes };
    },
  };
}
