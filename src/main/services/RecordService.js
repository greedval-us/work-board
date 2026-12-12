import { ValidationError } from '../../shared/errors.js';
import { validateId } from '../../shared/validation.js';

function checkRecordData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ValidationError('Некорректные данные записи.');
}

class SingleRecordService {
  constructor({ database, repository }) {
    this.database = database;
    this.repository = repository;
  }

  list(request) { return this.repository.list(request); }
  create({ data }) {
    checkRecordData(data);
    return this.database.transaction(() => this.repository.create(data));
  }
  updateRecord(id, data, context) {
    validateId(id);
    checkRecordData(data);
    return this.database.transaction(() => this.repository.update(id, data, context));
  }
  remove({ id }) { return this.database.transaction(() => this.repository.remove(id)); }
}

export class RecordService extends SingleRecordService {
  get({ id }) { return this.repository.get(id); }
  update({ id, data, expected }) { return this.updateRecord(id, data, expected); }
  closeControl({ id }) { return this.database.transaction(() => this.repository.closeControl(id)); }
}

export class TaskService extends SingleRecordService {
  get({ id, date }) { return this.repository.get(id, date); }
  update({ id, data, occurrence }) { return this.updateRecord(id, data, occurrence); }
  setOccurrenceCompleted({ id, date, completed }) {
    return this.database.transaction(() => this.repository.updateOccurrence(id, date, completed));
  }
  moveOccurrence({ id, from, to }) {
    return this.database.transaction(() => this.repository.moveOccurrence(id, from, to));
  }
}
