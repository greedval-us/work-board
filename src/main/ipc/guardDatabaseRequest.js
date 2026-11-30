import { AppError } from '../errors/AppError.js';

export function guardDatabaseRequest(database, operation) {
  return payload => {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new AppError('Некорректный запрос.', 'VALIDATION');
    }
    database.assertGeneration(payload.generation);
    return operation(payload);
  };
}
