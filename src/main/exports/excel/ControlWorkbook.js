import {
  CHECKPOINT_FILTER_LABELS, formatDate, INSTRUCTION_STATUSES, instructionDeadline,
  localDate, REGISTRY_REPORT_LABELS, REGISTRY_REPORT_TYPE,
} from '../../../shared/registry.js';
import { CONTROL_FREQUENCIES } from '../../../shared/controlSchedule.js';
import { isControlOverdue } from '../../../shared/controlRecord.js';
import { requireFromApp } from '../../runtime/appPaths.js';
import { createTableWriter } from './worksheetTable.js';
import { WORKBOOK_CONFIG as config } from './workbookConfig.js';

const PARAMETER_COLUMNS = [{ key: 'name', label: 'Параметр' }, { key: 'value', label: 'Значение' }];

function formatRow(item, reportType) {
  if (reportType === REGISTRY_REPORT_TYPE.OVERDUE) {
    return { ...item, dueDate: formatDate(item.dueDate),
      controlKind: item.controlKind === 'deadline' ? 'Итоговый срок' : 'Промежуточная проверка' };
  }
  const id = item.id == null ? '' : String(item.id);
  if (reportType === REGISTRY_REPORT_TYPE.SHORT) return { ...item, id, deadline: formatDate(instructionDeadline(item)) };
  return {
    ...item, id,
    controlDate: formatDate(item.controlDate),
    deadline: formatDate(item.deadline),
    extendedUntil: formatDate(item.extendedUntil),
    nextCheckpoint: formatDate(item.nextCheckpoint),
    controlFrequency: item.controlFrequency ? CONTROL_FREQUENCIES[item.controlFrequency] ?? '' : '',
    executionMark: [INSTRUCTION_STATUSES[item.status], item.executionMark].filter(Boolean).join(' — '),
  };
}

function dateSelectionParameters(filters) {
  return (filters.deadlineFrom || filters.deadlineTo) && (filters.checkpointFrom || filters.checkpointTo)
    ? [['Отбор по датам', 'Действующий срок или промежуточный контроль']] : [];
}

function reportParameters(report, { reportType, filters, sort }, exportedDate) {
  if (reportType === REGISTRY_REPORT_TYPE.OVERDUE) return [
    ['Период', 'За всё время'], ['Состояние на', formatDate(exportedDate)],
    ['Сортировка', 'Сначала самые ранние сроки'],
  ];
  return [
    ['Подписной номер', filters.instructionNumber || 'Все'],
    ...(filters.documentType ? [['Вид документа', filters.documentType]] : []),
    ...dateSelectionParameters(filters),
    ['Действующий срок с', filters.deadlineFrom ? formatDate(filters.deadlineFrom) : 'Все'],
    ['Действующий срок по', filters.deadlineTo ? formatDate(filters.deadlineTo) : 'Все'],
    ['Исполнитель', filters.executor || 'Все'], ['Статус', INSTRUCTION_STATUSES[filters.status] || 'Все'],
    ['Промежуточный контроль', filters.checkpoint ? `${CHECKPOINT_FILTER_LABELS[filters.checkpoint]} (${formatDate(exportedDate)})` : 'Все'],
    ...(filters.checkpointFrom ? [['Промежуточный контроль с', formatDate(filters.checkpointFrom)]] : []),
    ...(filters.checkpointTo ? [['Промежуточный контроль по', formatDate(filters.checkpointTo)]] : []),
    ['Текст отметки', filters.executionMark || 'Все'],
    ['Сортировка', `${report.columns.find(column => column.key === sort.field)?.label ?? 'Статус'}: ${sort.direction === 'asc' ? 'по возрастанию' : 'по убыванию'}`],
  ];
}

export function prepareControlWorkbook(workbook, { rows, normalized, exportedAt, report }) {
  const columns = report[normalized.reportType];
  workbook.creator = config.CREATOR;
  workbook.created = exportedAt;
  const exportedDate = normalized.today ?? localDate(exportedAt);
  const writeRow = createTableWriter(workbook, report.sheet, columns, rows, {
    autoFilter: true,
    format: item => formatRow(item, normalized.reportType),
    decorate(row, item) {
      if (normalized.reportType === REGISTRY_REPORT_TYPE.FULL && !item.checkpointMarked && isControlOverdue(item.nextCheckpoint, exportedDate, item.status, item.closedAt)) {
        row.getCell('nextCheckpoint').font = { ...row.font, color: { argb: config.OVERDUE_TEXT_COLOR } };
      }
    },
  });

  const settings = [
    ['Дата выгрузки', exportedAt.toLocaleString('ru-RU')], ['Количество строк', rows.length],
    ['Вид отчёта', REGISTRY_REPORT_LABELS[normalized.reportType]],
    ['Раздел', normalized.closed ? report.closedSection : report.section],
    ...reportParameters(report, normalized, exportedDate),
  ].map(([name, value]) => ({ name, value }));
  const writeParameter = createTableWriter(workbook, config.PARAMETERS_SHEET, PARAMETER_COLUMNS, settings);
  settings.forEach(writeParameter);
  return writeRow;
}

export function createControlWorkbook(options) {
  const { Workbook } = requireFromApp('exceljs');
  const workbook = new Workbook();
  const writeRow = prepareControlWorkbook(workbook, options);
  options.rows.forEach(writeRow);
  return workbook;
}
