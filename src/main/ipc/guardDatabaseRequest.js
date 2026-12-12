import { AppError } from '../errors/AppError.js';

/**
 * @template {{generation: number}} Request
 * @template Result
 * @param {{assertGeneration: (generation: number) => void}} database
 * @param {(request: Request) => Result} operation
 * @returns {(payload: Request) => Result}
 */
export function guardDatabaseRequest(database, operation) {
  return payload => {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new AppError('Некорректный запрос.', 'VALIDATION');
    }
    database.assertGeneration(payload.generation);
    return operation(payload);
  };
}
