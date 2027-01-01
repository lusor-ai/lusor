/**
 * Presentation-layer filters.
 *
 * `'clickable'` keeps the nodes `isInteractive` accepts, `'focused'` the
 * focused node and `'editable'` the text-input classes.
 *
 * Device-side filters — `min_size_px`, `include_invisible`,
 * `include_offscreen`, `include_keyboard`, `max_depth` — are **not**
 * implemented here. They are applied on the device before
 * the node list reaches this package.
 */

import type { StructuredNode, OnlyFilter } from './types.js';

/**
 * The canonical "this element should get a `[N]` index" predicate.
 *
 * Exported because `formatElements` also needs it (to decide whether to
 * assign an index) — keep one definition.
 */
export function isInteractive(node: StructuredNode): boolean {
  return node.flags.enabled && isActionable(node);
}

/** The node can be acted on (tapped, focused, checked, scrolled), enabled or not. Also decides ' Disabled'. */
export function isActionable(node: StructuredNode): boolean {
  const f = node.flags;
  return f.clickable || f.long_clickable || f.scrollable || f.focusable || f.checkable;
}

/** Editable-class policy shared by formatting, filtering and action targeting. */
export const EDITABLE_CLASS = /EditText|TextField|SearchField|SecureTextField|AutoCompleteTextView|XCUIElementTypeTextView|TextInput|\beditable\b/i;

export function isEditable(node: StructuredNode): boolean {
  return EDITABLE_CLASS.test(node.class_name);
}

/**
 * Filter a node list by the `only` mode.
 *
 * Stable, non-mutating — returns a new array with the same node objects
 * (no defensive cloning). Order is preserved.
 */
export function filterByType(
  nodes: ReadonlyArray<StructuredNode>,
  only: OnlyFilter,
): StructuredNode[] {
  switch (only) {
    case 'all':
      return nodes.slice();
    case 'clickable':
      return nodes.filter(isInteractive);
    case 'focused':
      return nodes.filter((n) => n.flags.focused === true);
    case 'editable':
      return nodes.filter(isEditable);
    default: {
      // Exhaustiveness check — never hit at runtime under strict TS.
      const _exhaustive: never = only;
      void _exhaustive;
      return nodes.slice();
    }
  }
}
