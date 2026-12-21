type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown> & {
  class?: string;
  style?: string;
  onClick?: (e: MouseEvent) => void;
};

/** Minimal hyperscript helper: `h('div', { class: 'x' }, child, ...)`. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props | null = null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, raw] of Object.entries(props)) {
      const value = raw as string | number | boolean | EventListener | null | undefined;
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') el.className = String(value);
      else if (key === 'style') el.setAttribute('style', String(value));
      else if (key.startsWith('on') && typeof value === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (key in el && typeof value !== 'string') {
        (el as unknown as Record<string, unknown>)[key] = value;
      } else el.setAttribute(key, value === true ? '' : String(value));
    }
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(
      typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c,
    );
  }
  return el;
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** A bevelled retro button. */
export function button(
  label: string,
  onClick: () => void,
  opts: { variant?: 'primary' | 'small' | 'danger'; disabled?: boolean; title?: string } = {},
): HTMLButtonElement {
  const b = h(
    'button',
    {
      class: `btn ${opts.variant ?? ''}`.trim(),
      title: opts.title,
      onClick: () => {
        onClick();
      },
    },
    label,
  );
  b.disabled = opts.disabled ?? false;
  return b;
}

/** A bevelled window panel with a title bar. */
export function panel(title: string, ...children: Child[]): HTMLDivElement {
  return h(
    'div',
    { class: 'panel' },
    h('div', { class: 'panel-title' }, title),
    h('div', { class: 'panel-body' }, ...children),
  );
}

/** Runs an async action with a busy state on the button. */
export async function busy<T>(
  btn: HTMLButtonElement,
  label: string,
  fn: () => Promise<T>,
): Promise<T | undefined> {
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = label;
  try {
    return await fn();
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}
