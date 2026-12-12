import assert from 'node:assert/strict';
import test from 'node:test';
import { h, markRaw, nextTick } from 'vue';
import { useSidebarNavigation } from '../../src/renderer/app/useSidebarNavigation.js';
import { createTreeRenderer } from '../helpers/vueTreeRenderer.js';

test('compact navigation wraps keyboard focus and restores the toggle when dismissed', async () => {
  const ownerDocument = { activeElement: null };
  const focusable = () => ({
    getClientRects: () => [{}],
    focus() { ownerDocument.activeElement = this; },
  });
  const first = focusable(), last = focusable();
  const renderer = createTreeRenderer({
    createElement: type => markRaw({
      type, children: [], props: {}, ownerDocument, ...focusable(),
      querySelector: () => first,
      querySelectorAll: () => [first, last],
    }),
  });
  let resize, navigation;
  const media = {
    matches: false,
    addEventListener(name, handler) { if (name === 'change') resize = handler; },
    removeEventListener(name, handler) { if (name === 'change' && handler === resize) resize = null; },
  };
  const app = renderer.createApp({
    setup() {
      navigation = useSidebarNavigation(media);
      return () => h('div', { ref: 'sidebarFrame' }, [h('button', { ref: 'navigationToggle' })]);
    },
  });
  app.mount({ children: [] });
  assert.equal(navigation.frameCollapsed.value, false);
  resize({ matches: true });
  assert.equal(navigation.frameCollapsed.value, true);
  navigation.toggleNavigation();
  await nextTick();
  assert.equal(navigation.overlayOpen.value, true);
  assert.equal(ownerDocument.activeElement, first);
  let prevented = 0;
  navigation.containNavigationFocus({ shiftKey: true, preventDefault() { prevented++; } });
  assert.equal(ownerDocument.activeElement, last);
  navigation.containNavigationFocus({ shiftKey: false, preventDefault() { prevented++; } });
  assert.equal(ownerDocument.activeElement, first);
  assert.equal(prevented, 2);
  navigation.closeNavigation(true);
  await nextTick();
  assert.equal(navigation.overlayOpen.value, false);
  assert.equal(ownerDocument.activeElement.type, 'button');
  resize({ matches: false });
  assert.equal(navigation.frameCollapsed.value, false);
  app.unmount();
  assert.equal(resize, null);
});
