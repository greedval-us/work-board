import { computed, reactive, shallowRef, watch } from 'vue';
import { CONTROL_CARD_OPTION_LABELS } from '../../../shared/constants/settings.js';
import { executorContactFor } from '../../../shared/controlCard.js';

const contactFields = Object.keys(CONTROL_CARD_OPTION_LABELS);

export function useRegistryOptionDrafts(props) {
  const newValue = shallowRef('');
  const edits = reactive(new Map());
  const addContact = reactive(executorContactFor(''));
  const isExecutor = computed(() => props.field === 'executor');
  const executorDetails = computed(() => new Map(props.executorContacts.map(({ executor, department, executorPhone }) => [
    executor, [department, executorPhone].filter(Boolean).join(' · '),
  ])));

  function savedContact(executor, contacts = props.executorContacts) {
    return executorContactFor(executor, contacts, props.options.executor);
  }

  function resetNew() {
    newValue.value = '';
    if (isExecutor.value) Object.assign(addContact, executorContactFor(''));
  }

  function startEdit(option) {
    const draft = { value: option };
    if (isExecutor.value) draft.contact = savedContact(option);
    edits.set(option, draft);
  }

  function canSave(option) {
    const draft = edits.get(option);
    const value = draft.value.trim();
    if (!value) return false;
    if (value !== option) return true;
    if (!isExecutor.value) return false;
    const saved = savedContact(option);
    return contactFields.some(field => draft.contact[field] !== saved[field]);
  }

  // Changes to a related directory may rename or remove a previously saved selection.
  watch([() => props.options, () => props.executorContacts], ([options], [, previousContacts]) => {
    if (!isExecutor.value) return;
    for (const field of contactFields) {
      if (addContact[field] && !options[field].includes(addContact[field])) addContact[field] = '';
    }
    for (const [executor, draft] of edits) {
      if (!options.executor.includes(executor)) {
        edits.delete(executor);
        continue;
      }
      const previous = savedContact(executor, previousContacts);
      const saved = savedContact(executor);
      for (const field of contactFields) {
        const selected = draft.contact[field];
        if (selected === previous[field] || (selected && !options[field].includes(selected))) draft.contact[field] = saved[field];
      }
    }
  });

  return { newValue, edits, addContact, isExecutor, executorDetails, resetNew, startEdit, canSave };
}
