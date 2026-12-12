import { AppError } from '../errors/AppError.js';

/**
 * @template {{generation: number}} Request
 * @template Result
 * @param {{assertGeneration: (generation: number) => void}} database
 * @param {(request: Request) => Result} operation
 * @returns {((payload: Request) => Result) & {assertRequest: (payload: Request) => void}}
 */
export function guardDatabaseRequest(database, operation) {
  function assertRequest(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new AppError('Некорректный запрос.', 'VALIDATION');
    }
    database.assertGeneration(payload.generation);
  }
  const guarded = payload => {
    assertRequest(payload);
    return operation(payload);
  };
  // A write waiting behind another request must pass the same checks before it can queue.
  guarded.assertRequest = assertRequest;
  return guarded;
}
