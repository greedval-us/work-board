// Seeded deadlines produce real reminders. Acknowledge them before unrelated
// pointer/geometry checks, rather than inheriting notification state from another smoke.
export async function settleFixtureNotifications(driver, generation) {
  const { items } = await driver.api('notifications', 'list', { generation });
  await driver.api('notifications', 'acknowledge', {
    generation, items: items.map(({ id, occurrence }) => ({ id, occurrence })), read: true, popup: true,
  });
  const toggle = '[data-notification-action=toggle]';
  const panel = '[data-notification-action=panel]';
  await driver.js(`(() => {
    const bell = document.querySelector('${toggle}');
    if (bell.getAttribute('aria-expanded') !== 'true') bell.click();
    window.dispatchEvent(new Event('focus'));
  })()`);
  await driver.wait(`document.querySelector('${panel}')?.getAttribute('aria-busy') === 'false' &&
    document.querySelector('${toggle}')?.getAttribute('aria-label') === 'Уведомления'`);
  await driver.js(`document.querySelector('${toggle}').click()`);
  await driver.wait(`!document.querySelector('${panel}')`);
  await driver.js("document.querySelector('.notification-popup [aria-label=\"Закрыть напоминание\"]')?.click()");
  await driver.wait("!document.querySelector('.notification-popup')");
}
