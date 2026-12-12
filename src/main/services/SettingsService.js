import { APP_APPEARANCE_STYLES, REGISTRY_OPTION_LABELS } from '../../shared/constants/settings.js';
import { validateOffice, validateRegistryOption, validateTheme, validateTypography } from '../../shared/settings.js';
import { ValidationError } from '../../shared/errors.js';
import { validateEnum } from '../../shared/validation.js';
import { assertUniqueOption, executorContactsAfterEdit, optionIndex, relatedSettings } from '../domain/registryOptions.js';

export class SettingsService {
  constructor({ database, repository, instructions, plans }) {
    Object.assign(this, { database, repository, instructions, plans });
  }

  get() { return this.repository.get(); }

  setTheme(value) { return this.repository.saveAppearance({ theme: validateTheme(value) }); }

  setAppearanceStyle(value) {
    const appearanceStyle = validateEnum(value, APP_APPEARANCE_STYLES, 'Стиль оформления');
    return this.repository.saveAppearance({ appearanceStyle });
  }

  setTypography(value) { return this.repository.saveAppearance({ typography: validateTypography(value) }); }

  setPlanningEnabled(value) {
    if (typeof value !== 'boolean') throw new ValidationError('Укажите, включены ли дополнительные возможности планирования.');
    return this.repository.savePlanningEnabled(value);
  }

  setOffice(value) {
    const office = validateOffice(value);
    return this.#updateRegistry(settings => {
      const options = settings.registryOptions.office;
      if (office) optionIndex('office', options, office);
      // Older databases may store their only office in the selected value.
      return { registryOptions: { office: options }, office };
    });
  }

  addRegistryOption(field, value, contact) {
    const option = validateRegistryOption(field, value);
    return this.#updateRegistry(settings => {
      const options = settings.registryOptions[field];
      assertUniqueOption(field, options, option);
      return { registryOptions: { [field]: [...options, option] }, ...relatedSettings(settings, field, undefined, option, contact) };
    });
  }

  updateRegistryOption(field, previousValue, value, contact) {
    const option = validateRegistryOption(field, value);
    return this.#updateRegistry(settings => {
      const options = [...settings.registryOptions[field]];
      const index = optionIndex(field, options, previousValue);
      if (previousValue !== option) assertUniqueOption(field, options, option, index);
      options[index] = option;
      return { registryOptions: { [field]: options }, ...relatedSettings(settings, field, previousValue, option, contact) };
    }, { field, previousValue, value: option });
  }

  removeRegistryOption(field, value) {
    validateEnum(field, REGISTRY_OPTION_LABELS, 'Справочник');
    return this.#updateRegistry(settings => {
      const options = [...settings.registryOptions[field]];
      options.splice(optionIndex(field, options, value), 1);
      return { registryOptions: { [field]: options }, ...relatedSettings(settings, field, value, '') };
    });
  }

  setExecutorContact(executor, value) {
    return this.#updateRegistry(settings => {
      optionIndex('executor', settings.registryOptions.executor, executor);
      return { executorContacts: executorContactsAfterEdit(settings, executor, value) };
    });
  }

  #updateRegistry(change, renamedOption) {
    return this.database.transaction(() => {
      const settings = this.repository.get();
      const changes = change(settings);
      this.repository.saveRegistry(changes);
      if (renamedOption) {
        const rename = { ...renamedOption, updatedAt: new Date().toISOString() };
        this.instructions.renameRegistryOption(rename);
        this.plans.renameRegistryOption(rename);
      }
      return { ...settings, ...changes, registryOptions: { ...settings.registryOptions, ...changes.registryOptions } };
    });
  }
}
