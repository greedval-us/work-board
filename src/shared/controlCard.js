import { CONTROL_FIELD_LIMITS } from './constants/control.js';
import { CONTROL_CARD_OFFICE_LIMIT, REGISTRY_OPTION_LIMITS } from './constants/settings.js';
import { validateDate } from './dates.js';
import { ValidationError } from './errors.js';
import { matchingOption } from './search.js';
import { validateRecord, validateText } from './validation.js';

export const CONTROL_CARD_FIELD_LIMITS = Object.freeze({
  instructionNumber: CONTROL_FIELD_LIMITS.instructionNumber, incomingNumber: CONTROL_FIELD_LIMITS.incomingNumber,
  title: CONTROL_FIELD_LIMITS.title, summary: CONTROL_FIELD_LIMITS.summary, executionMark: CONTROL_FIELD_LIMITS.executionMark,
  office: CONTROL_CARD_OFFICE_LIMIT, source: 500, executor: 500, removalMark: 500,
  department: REGISTRY_OPTION_LIMITS.department, executorPhone: REGISTRY_OPTION_LIMITS.executorPhone,
});

const DATE_LABELS = Object.freeze({
  documentDate: 'Дата документа', incomingDate: 'Дата входящей регистрации',
  deadline: 'Срок исполнения', extendedUntil: 'Продлён до', removalDate: 'Дата снятия с контроля',
});

export function executorContactFor(executor, contacts = [], executors) {
  const name = typeof executor === 'string' ? executor.trim() : '';
  const match = matchingOption(name, executors?.length ? executors : contacts.map(item => item.executor));
  const contact = contacts.find(item => item.executor === match);
  return { department: contact?.department ?? '', executorPhone: contact?.executorPhone ?? '' };
}

export function controlCardFields(record, contacts = [], executors) {
  return {
    instructionNumber: record.instructionNumber ?? '', documentDate: '',
    incomingNumber: record.incomingNumber ?? '', incomingDate: '',
    office: '', source: record.source ?? '',
    title: record.title ?? '', summary: record.summary ?? '',
    deadline: record.deadline ?? '', extendedUntil: record.extendedUntil ?? '',
    executor: record.executor ?? '', ...executorContactFor(record.executor, contacts, executors),
    executionMark: record.executionMark ?? '', removalMark: '', removalDate: '',
  };
}

export function normalizeControlCardFields(fields = {}, defaults = controlCardFields({})) {
  const data = validateRecord(fields, 'Контрольная карточка Ф‑21');
  return Object.fromEntries(Object.entries(defaults).map(([field, saved]) => {
    const value = validateText(Object.hasOwn(data, field) ? data[field] : saved, 'Поле формы Ф‑21').trim();
    if (Object.hasOwn(DATE_LABELS, field)) return [field, value ? validateDate(value, DATE_LABELS[field]) : ''];
    if (value.length > CONTROL_CARD_FIELD_LIMITS[field] && value !== saved.trim()) {
      throw new ValidationError(`Поле формы Ф‑21 должно содержать не более ${CONTROL_CARD_FIELD_LIMITS[field]} символов.`);
    }
    return [field, value];
  }));
}
