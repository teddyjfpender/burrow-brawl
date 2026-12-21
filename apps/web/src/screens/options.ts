import type { App } from '../app.js';
import { button, h, panel } from '../ui/dom.js';

export function optionsFields(app: App): HTMLElement {
  const s = app.settings;
  const name = h('input', { type: 'text', maxLength: 24, value: s.playerName });
  name.addEventListener('change', () => {
    s.playerName = name.value.trim().slice(0, 24) || 'The Dirt Bags';
    app.saveSettings();
  });
  const vol = h('input', {
    type: 'range',
    min: '0',
    max: '1',
    step: '0.05',
    value: String(s.volume),
  });
  vol.addEventListener('input', () => {
    s.volume = Number(vol.value);
    app.saveSettings();
    app.sfx.play('select');
  });
  const mute = h('input', { type: 'checkbox', checked: s.muted });
  mute.addEventListener('change', () => {
    s.muted = mute.checked;
    app.saveSettings();
  });
  const speech = h('input', { type: 'checkbox', checked: s.speech });
  speech.addEventListener('change', () => {
    s.speech = speech.checked;
    app.saveSettings();
  });
  return h(
    'div',
    { class: 'form' },
    h('label', null, 'Team name', name),
    h('label', null, 'Volume', vol),
    h('label', { class: 'inline' }, mute, 'Mute sound'),
    h('label', { class: 'inline' }, speech, 'Moles talk out loud (speech synthesis)'),
  );
}

export function optionsScreen(app: App): HTMLElement {
  return h(
    'div',
    { class: 'screen' },
    panel(
      'Options',
      optionsFields(app),
      h(
        'div',
        { class: 'actions' },
        button(
          'Back',
          () => {
            app.goMenu();
          },
          { variant: 'primary' },
        ),
      ),
    ),
  );
}
