import { IPC_CHANNELS as channels } from '../../shared/ipc/channels.js';
import { guardDatabaseRequest } from './guardDatabaseRequest.js';

export class SettingsHandler {
  constructor(settingsService, database) { this.settingsService = settingsService; this.database = database; }
  requests() {
    const guarded = operation => guardDatabaseRequest(this.database, operation);
    return {
      [channels.settings.get]: guarded(() => this.settingsService.get()),
      [channels.settings.setTheme]: guarded(({ theme }) => this.settingsService.setTheme(theme)),
      [channels.settings.setAppearanceStyle]: guarded(({ appearanceStyle }) => this.settingsService.setAppearanceStyle(appearanceStyle)),
      [channels.settings.setTypography]: guarded(({ typography }) => this.settingsService.setTypography(typography)),
      [channels.settings.setPlanningEnabled]: guarded(({ planningEnabled }) => this.settingsService.setPlanningEnabled(planningEnabled)),
      [channels.settings.setOffice]: guarded(({ office }) => this.settingsService.setOffice(office)),
      [channels.settings.addRegistryOption]: guarded(({ field, value, contact }) => this.settingsService.addRegistryOption(field, value, contact)),
      [channels.settings.updateRegistryOption]: guarded(({ field, previousValue, value, contact }) =>
        this.settingsService.updateRegistryOption(field, previousValue, value, contact)),
      [channels.settings.removeRegistryOption]: guarded(({ field, value }) => this.settingsService.removeRegistryOption(field, value)),
      [channels.settings.setExecutorContact]: guarded(({ executor, contact }) => this.settingsService.setExecutorContact(executor, contact)),
    };
  }
}
