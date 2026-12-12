import path from 'node:path';
import { DatabaseService } from './database/DatabaseService.js';
import { DatabaseLocation } from './database/DatabaseLocation.js';
import { SettingsRepository } from './repositories/SettingsRepository.js';
import { InstructionRepository } from './repositories/InstructionRepository.js';
import { PlanRepository } from './repositories/PlanRepository.js';
import { TaskRepository } from './repositories/TaskRepository.js';
import { SettingsService } from './services/SettingsService.js';
import { AppService } from './services/AppService.js';
import { DatabaseSelectionService } from './services/DatabaseSelectionService.js';
import { CalendarService } from './services/CalendarService.js';
import { ExcelExportService } from './services/ExcelExportService.js';
import { PLANNING_REPORT } from './exports/excel/workbookConfig.js';
import { PlanningService } from './services/PlanningService.js';
import { ControlCardExportService } from './services/ControlCardExportService.js';
import { IPCManager } from './ipc/IPCManager.js';
import { AnalyticsService } from './services/AnalyticsService.js';
import { RecordService, TaskService } from './services/RecordService.js';
import { rethrowAfterCleanup, runCleanup } from './errors/cleanup.js';
import { ENTITY_TYPES } from '../shared/constants/entities.js';
import { AnalyticsRepository } from './repositories/AnalyticsRepository.js';
import { NotificationStateRepository } from './repositories/NotificationStateRepository.js';
import { NotificationService } from './services/NotificationService.js';
import { NativeNotificationScheduler } from './desktop/notifications/NativeNotificationScheduler.js';
import { AppLockService } from './services/AppLockService.js';
import { AppLockLifecycle } from './desktop/AppLockLifecycle.js';
import { StartupAppearanceState } from './desktop/startupAppearance.js';

// Composition root: platform dependencies enter here; repositories and services
// do not create windows or discover each other through global state.
export function createApplicationServices({ app, ipcMain, dialog, getWindow, openPath, logger = console, nativeNotifications,
  onNotificationOpen, onAppLockStatusChange, now, appLockTimers, hideLegacyNotificationPreviews = false }) {
  const database = new DatabaseService();
  let ipc;
  let reminderScheduler;
  let appLock;
  let appLockLifecycle;
  let appearance;
  const cleanup = [
    () => appLockLifecycle?.shutdown(),
    () => reminderScheduler?.stop(),
    () => ipc?.shutdown(),
    () => database.close(),
  ];
  try {
    const userData = app.getPath('userData');
    appLock = new AppLockService({
      filePath: path.join(userData, 'app-lock.json'), now,
      onStatusChanged: status => appLockLifecycle.handleStatusChanged(status),
    });
    appLockLifecycle = new AppLockLifecycle({
      initialStatus: appLock.getStatus(), getStatus: () => appLock.getStatus(),
      onAppLock: () => reminderScheduler?.onAppLock(), publishStatus: onAppLockStatusChange,
      hideLegacyNotificationPreviews, logger, timers: appLockTimers,
    });
    const location = new DatabaseLocation({ userData, database });
    location.restore();
    appearance = new StartupAppearanceState({ database, userData, logger });
    appearance.refresh();
    const instructions = new InstructionRepository(database);
    const plans = new PlanRepository(database);
    const tasks = new TaskRepository(database);
    const settings = new SettingsRepository(database);
    const isPlanningEnabled = () => settings.isPlanningEnabled();
    const assertUnlocked = () => appLock.assertUnlocked();
    const notifications = new NotificationService({ instructions, tasks, plans, isPlanningEnabled,
      repository: new NotificationStateRepository(database),
      getDeliveryStatus: () => reminderScheduler?.getStatus() ?? { mode: 'in-app', error: '' },
    });
    if (nativeNotifications) reminderScheduler = new NativeNotificationScheduler({
      ...nativeNotifications, database, notifications, logger, onOpen: onNotificationOpen,
      isAppLocked: () => appLock.getStatus().locked,
      hidePreviews: () => appLockLifecycle.shouldHideNotificationPreviews(),
    });
    const recordServices = {
      [ENTITY_TYPES.INSTRUCTIONS]: new RecordService({ database, repository: instructions }),
      [ENTITY_TYPES.PLANS]: new PlanningService({ database, repository: plans }),
      [ENTITY_TYPES.TASKS]: new TaskService({ database, repository: tasks }),
    };
    const exportOptions = { database, dialog, getWindow, openPath, assertUnlocked };
    ipc = new IPCManager({
      ipcMain, database, appService: new AppService(app),
      settingsService: new SettingsService({ database, repository: settings, instructions, plans }),
      recordServices, calendar: new CalendarService(instructions, tasks, { plans, isPlanningEnabled }),
      analytics: new AnalyticsService({ repository: new AnalyticsRepository(database) }),
      planAnalytics: new AnalyticsService({ repository: new AnalyticsRepository(database, { planning: true }), detailKey: 'plans' }),
      notifications,
      appLock,
      hasPendingNotifications: () => appLockLifecycle.hasPendingNotifications({ database, notifications }),
      selection: new DatabaseSelectionService({ database, location, dialog, getWindow, assertUnlocked }),
      exportService: new ExcelExportService({ ...exportOptions, repository: instructions }),
      planExport: new ExcelExportService({ ...exportOptions, repository: plans, report: PLANNING_REPORT }),
      controlCardExport: new ControlCardExportService({ database, instructions, settings, dialog, getWindow, openPath, assertUnlocked }),
      getWindow, logger, onDataChanged: () => reminderScheduler?.requestCheck(), onAppearanceChanged: () => appearance.refresh(),
    });
    ipc.init();
  } catch (cause) {
    rethrowAfterCleanup(cause, cleanup);
  }
  return {
    getStartupAppearance() { return appearance.get(); },
    getAppLockStatus() { return appLock.getStatus(); },
    startNotifications() { return reminderScheduler?.start() ?? false; },
    checkNotifications() { reminderScheduler?.check(); },
    getNotificationStatus() { return reminderScheduler?.getStatus() ?? { mode: 'in-app', error: '' }; },
    shutdown() { runCleanup(cleanup); },
  };
}
