// Local additive shim for the vendored upstream editor's PSIcon/PSView imports.
// Icons render as compact text-laden spans so meaning never depends on remote assets.
import * as preact from '../../../app/node_modules/preact/dist/preact.mjs';

export const PSView = {
  hasTapped: false,
  useContentEditable() {
    return false;
  },
  politeFocus() {},
  prefersReducedMotion() {
    return typeof globalThis.matchMedia === 'function'
      ? globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;
  },
};

export function PSIcon(props = {}) {
  const label =
    props.type ||
    props.gender ||
    props.item ||
    (props.pokemon && (props.pokemon.name || props.pokemon.species || props.pokemon)) ||
    '';
  const text = String(label);
  return preact.createElement(
    'span',
    {
      class: `ps-icon${props.tera ? ' ps-icon-tera' : ''}${props.new ? ' ps-icon-new' : ''}`,
      'data-icon-type': props.type || '',
      'data-icon-item': props.item || '',
      'data-icon-gender': props.gender || '',
      'aria-hidden': props.hideAlt ? 'true' : undefined,
      title: text || undefined,
    },
    text ? text.slice(0, 1) : '',
  );
}
