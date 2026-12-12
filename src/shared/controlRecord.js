import { CONTROL_FIELD_LIMITS } from './constants/control.js';
import { INSTRUCTION_STATUSES, INSTRUCTION_STATUS } from './constants/registry.js';
import { INSTRUCTION_OPTION_LABELS } from './constants/settings.js';
import { validateControlSchedule } from './controlSchedule.js';
import { validateDate } from './dates.js';
import { ValidationError } from './errors.js';
import { validateEnum, validateLimitedText } from './validation.js';

export function effectiveDeadline(record) {
  return record.extendedUntil || record.deadline;
}

// Older databases can contain completed instructions that have not been archived.
export function isControlOverdue(date, today, status, closed) {
  return Boolean(date && date < today && !closed && status !== INSTRUCTION_STATUS.COMPLETED);
}

export function validateControlFields(data, titleLabel, saved = {}) {
  const text = (field, label, required = false) => validateLimitedText(data[field], label, CONTROL_FIELD_LIMITS[field], {
    required, saved: saved[field],
  });
  const { extendedUntil = '', status = INSTRUCTION_STATUS.PENDING } = data;
  const fields = {
    controlDate: validateDate(data.controlDate, 'Дата постановки на контроль'),
    incomingNumber: text('incomingNumber', 'Входящий номер'),
    instructionNumber: text('instructionNumber', 'Подписной номер', true),
    documentType: text('documentType', INSTRUCTION_OPTION_LABELS.documentType),
    source: text('source', INSTRUCTION_OPTION_LABELS.source),
    title: text('title', titleLabel, true),
    summary: text('summary', 'Резолюция'),
    deadline: validateDate(data.deadline, 'Срок исполнения'),
    extendedUntil: extendedUntil === '' ? '' : validateDate(extendedUntil, 'Продлён до'),
    executor: text('executor', INSTRUCTION_OPTION_LABELS.executor, true),
    status: validateEnum(status, INSTRUCTION_STATUSES, 'Статус'),
    executionMark: text('executionMark', 'Отметка об исполнении'),
  };
  if (fields.documentType !== saved.documentType) fields.documentType = fields.documentType.trim();
  if (fields.extendedUntil && fields.extendedUntil < fields.deadline) {
    throw new ValidationError('Дата продления не может быть раньше срока исполнения.');
  }
  fields.controlSchedule = validateControlSchedule(data.controlSchedule, {
    controlDate: fields.controlDate,
    deadline: effectiveDeadline(fields),
  });
  return fields;
}
