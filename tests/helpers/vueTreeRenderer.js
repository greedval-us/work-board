import { createRenderer } from 'vue';

// An in-memory Vue host, not a DOM implementation. Each fixture supplies only
// the element capabilities and event delivery needed for its component tests.
export function createTreeRenderer({ createElement = type => ({ type, children: [], props: {} }) } = {}) {
  return createRenderer({
    createElement,
    createText: text => ({ text }),
    createComment: text => ({ text }),
    setText: (node, text) => { node.text = text; },
    setElementText: (node, text) => { node.text = text; },
    parentNode: node => node?.parent,
    nextSibling: node => node?.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
    patchProp: (node, key, _previous, value) => { node.props[key] = value; },
    insert(node, parent, anchor) {
      if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1);
      node.parent = parent;
      const index = anchor ? parent.children.indexOf(anchor) : -1;
      if (index < 0) parent.children.push(node);
      else parent.children.splice(index, 0, node);
    },
    remove(node) {
      const parent = node?.parent;
      if (parent) {
        parent.children.splice(parent.children.indexOf(node), 1);
        node.parent = null;
      }
    },
  });
}

export function findNode(node, predicate) {
  if (!node) return undefined;
  if (predicate(node)) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, predicate);
    if (found) return found;
  }
}
