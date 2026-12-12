import { onScopeDispose } from 'vue';
import { createRequestChannel } from '../../../infrastructure/requestScope.js';

// Capture the ticket before queueing the read, even when the same key is selected again.
export function createControlRead(staleResult) {
  const channel = createRequestChannel();
  let ticket;

  function invalidate() {
    channel.invalidate();
    ticket = undefined;
  }

  function run(key, read, onStart) {
    if (ticket?.key !== key) {
      channel.invalidate();
      ticket = channel.issue(key);
    }
    const { isCurrent } = ticket;
    const pending = channel.hasPending(key);
    const result = channel.run(key, () => isCurrent() ? read(isCurrent) : staleResult);
    if (!pending) onStart?.();
    return result;
  }

  onScopeDispose(() => channel.dispose());
  return { run, invalidate };
}
