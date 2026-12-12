import { CONTROL_CARD_OPTION_LABELS, REGISTRY_OPTION_LABELS } from '../../shared/constants/settings.js';
import { ValidationError } from '../../shared/errors.js';
import { normalizeSearch } from '../../shared/search.js';
import { validateRecord, validateText } from '../../shared/validation.js';

export function optionIndex(field, options, value) {
  const index = options.indexOf(value);
  if (index === -1) throw new ValidationError(`В списке «${REGISTRY_OPTION_LABELS[field]}» этот вариант больше не найден.`);
  return index;
}

export function assertUniqueOption(field, options, value, currentIndex = -1) {
  const normalized = normalizeSearch(value);
  if (options.some((option, index) => index !== currentIndex && normalizeSearch(option) === normalized)) {
    throw new ValidationError(`В списке «${REGISTRY_OPTION_LABELS[field]}» уже есть такой вариант.`);
  }
}

export function executorContactsAfterEdit(settings, executor, value, previousExecutor = executor) {
  const fields = validateRecord(value, 'Контакты исполнителя');
  const contact = { executor };
  for (const [field, label] of Object.entries(CONTROL_CARD_OPTION_LABELS)) {
    const option = validateText(fields[field], label).trim();
    if (option) optionIndex(field, settings.registryOptions[field], option);
    contact[field] = option;
  }
  const contacts = settings.executorContacts.filter(item => item.executor !== previousExecutor && item.executor !== executor);
  if (contact.department || contact.executorPhone) contacts.push(contact);
  return contacts;
}

export function relatedSettings(settings, field, previousValue, nextValue, contact) {
  const changes = {};
  if (contact !== undefined) {
    if (field !== 'executor') throw new ValidationError('Контакты можно указать только для исполнителя.');
    changes.executorContacts = executorContactsAfterEdit(settings, nextValue, contact, previousValue);
  } else if (previousValue !== undefined && previousValue !== nextValue
    && settings.executorContacts.some(item => item[field] === previousValue)) {
    changes.executorContacts = settings.executorContacts
      .map(item => item[field] === previousValue ? { ...item, [field]: nextValue } : item)
      .filter(item => item.executor && (item.department || item.executorPhone));
  }
  if (field === 'office' && settings.office === previousValue && previousValue !== nextValue) changes.office = nextValue;
  return changes;
}
