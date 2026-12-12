import { controlColumns } from './constants/control.js';
import { validateControlFields } from './controlRecord.js';
import { normalizeControlListRequest, normalizeControlExportRequest } from './controlRequests.js';
import { validateLimitedText, validateRecord } from './validation.js';

export const PLAN_ITEM_LIMIT = 500;
export const PLAN_ACTIVITY_LIMIT = 20_000;
export const PLAN_ITEM_COLUMN = Object.freeze({ key: 'planItem', label: 'Пункт плана' });
export const PLAN_ACTIVITY_COLUMN = Object.freeze({ key: 'activity', label: 'Мероприятие' });
export const PLAN_COLUMNS = controlColumns('Название плана', [PLAN_ITEM_COLUMN, PLAN_ACTIVITY_COLUMN]);

export function validatePlan(value, saved = {}) {
  const data = validateRecord(value, 'План');
  const fields = validateControlFields(data, 'Название плана', saved);
  if (fields.instructionNumber !== saved.instructionNumber) fields.instructionNumber = fields.instructionNumber.trim();
  return {
    ...fields,
    planItem: validateLimitedText(data.planItem, PLAN_ITEM_COLUMN.label, PLAN_ITEM_LIMIT, { saved: saved.planItem }),
    activity: validateLimitedText(data.activity, PLAN_ACTIVITY_COLUMN.label, PLAN_ACTIVITY_LIMIT, { saved: saved.activity }),
  };
}

export function normalizePlanListRequest(value = {}) {
  return normalizeControlListRequest(value, PLAN_COLUMNS);
}

export function normalizePlanExportRequest(value = {}) {
  return normalizeControlExportRequest(value, PLAN_COLUMNS);
}
