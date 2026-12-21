import type { Settings } from '../settings.js';
import { button, h, panel } from '../ui/dom.js';

export interface PauseActions {
  resume(): void;
  resign(): Promise<void>;
  quit(): void;
  readonly backendKind: 'local' | 'starknet';
  readonly settings: Settings;
  onSettings(): void;
}

export function pauseOverlay(a: PauseActions): HTMLElement {
  const mute = h('input', { type: 'checkbox', checked: a.settings.muted });
  mute.addEventListener('change', () => {
    a.settings.muted = mute.checked;
    a.onSettings();
  });
  return h(
    'div',
    { class: 'screen dim' },
    panel(
      'Paused',
      h('label', { class: 'inline' }, mute, 'Mute sound'),
      h(
        'div',
        { class: 'actions column' },
        button(
          'Resume',
          () => {
            a.resume();
          },
          { variant: 'primary' },
        ),
        button(
          'Surrender',
          () => {
            void a.resign();
          },
          {
            variant: 'danger',
            title: a.backendKind === 'starknet' ? 'Sends a resign transaction' : '',
          },
        ),
        button(
          a.backendKind === 'starknet' ? 'Leave (match stays open on chain)' : 'Quit to menu',
          () => {
            a.quit();
          },
        ),
      ),
    ),
  );
}
