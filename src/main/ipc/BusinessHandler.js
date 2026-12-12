import { IPC_CHANNELS as channels } from '../../shared/ipc/channels.js';
import { guardDatabaseRequest } from './guardDatabaseRequest.js';
import { recordWriteMethods } from './writeChannels.js';

export class BusinessHandler {
  constructor({ database, recordServices = {}, calendar, exportService, planExport, controlCardExport, analytics, planAnalytics, notifications }) {
    Object.assign(this, { database, recordServices, calendar, exportService, planExport, controlCardExport, analytics, planAnalytics, notifications });
  }

  guarded(operation) {
    return guardDatabaseRequest(this.database, operation);
  }

  requests() {
    const requests = {};
    for (const [entityType, service] of Object.entries(this.recordServices)) {
      for (const method of ['list', 'get', ...recordWriteMethods(entityType)]) {
        requests[channels[entityType][method]] = this.guarded(payload => service[method](payload));
      }
    }
    requests[channels.instructions.export] = this.guarded((payload) => this.exportService.export(payload));
    if (this.planExport) requests[channels.plans.export] = this.guarded(payload => this.planExport.export(payload));
    if (this.controlCardExport) requests[channels.instructions.exportControlCard] = this.guarded(payload => this.controlCardExport.export(payload));
    requests[channels.calendar.month] = this.guarded((payload) => this.calendar.month(payload));
    requests[channels.calendar.day] = this.guarded((payload) => this.calendar.day(payload));
    requests[channels.calendar.year] = this.guarded(payload => this.calendar.year(payload));
    if (this.analytics) requests[channels.analytics.summary] = this.guarded(payload => this.analytics.summary(payload));
    if (this.planAnalytics) requests[channels.analytics.planSummary] = this.guarded(payload => this.planAnalytics.summary(payload));
    if (this.notifications) {
      requests[channels.notifications.list] = this.guarded(() => this.notifications.list());
      requests[channels.notifications.acknowledge] = this.guarded(payload => this.notifications.acknowledge(payload));
    }
    return requests;
  }
}
