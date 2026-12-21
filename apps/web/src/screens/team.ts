import { GRAVE_STYLES, drawGrave, teamColor, type GraveStyle } from '@burrow-brawl/renderer';
import type { App } from '../app.js';
import { FUNNY_MOLES, FUNNY_TEAMS, QUIPS, pick } from '../game/quips.js';
import { VOICE_BANKS } from '../game/voice.js';
import { button, h, panel } from '../ui/dom.js';

function gravePreview(style: GraveStyle): HTMLCanvasElement {
  const c = h('canvas', { width: 48, height: 48, class: 'grave-preview' });
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.scale(3, 3);
    drawGrave(ctx, 8, 14, teamColor(0), style);
  }
  return c;
}

/** Team editor: team name, mole names, voice bank and gravestone. */
export function teamScreen(
  app: App,
  back: () => void = () => {
    app.goMenu();
  },
): HTMLElement {
  const s = app.settings;
  const save = (): void => {
    app.saveSettings();
  };

  const teamName = h('input', { type: 'text', maxLength: 24, value: s.playerName });
  teamName.addEventListener('change', () => {
    s.playerName = teamName.value.trim().slice(0, 24) || 'The Dirt Bags';
    teamName.value = s.playerName;
    save();
  });
  const rollTeam = button(
    '🎲',
    () => {
      teamName.value = pick(FUNNY_TEAMS);
      teamName.dispatchEvent(new Event('change'));
      app.sfx.play('select');
    },
    { variant: 'small', title: 'Random team name' },
  );

  const moleInputs = s.moleNames.map((n, i) => {
    const input = h('input', { type: 'text', maxLength: 16, value: n });
    input.addEventListener('change', () => {
      s.moleNames[i] = input.value.trim().slice(0, 16) || (FUNNY_MOLES[i] ?? 'Mole');
      input.value = s.moleNames[i] ?? '';
      save();
    });
    return input;
  });
  const rollMoles = button(
    '🎲 Silly names',
    () => {
      const pool = [...FUNNY_MOLES];
      for (const input of moleInputs) {
        const [n] = pool.splice(Math.floor(Math.random() * pool.length), 1);
        input.value = n ?? 'Mole';
        input.dispatchEvent(new Event('change'));
      }
      app.sfx.play('select');
    },
    { variant: 'small' },
  );

  const voice = h(
    'select',
    null,
    ...VOICE_BANKS.map((v) => h('option', { value: v.id, selected: v.id === s.voice }, v.label)),
  );
  voice.addEventListener('change', () => {
    s.voice = voice.value;
    save();
  });
  const testVoice = button(
    '▶ Test',
    () => {
      app.voices.speak(pick(QUIPS.turnStart), s.voice, true);
    },
    { variant: 'small' },
  );

  const graves = h(
    'div',
    { class: 'grave-grid' },
    ...GRAVE_STYLES.map((g) => {
      const b = h(
        'button',
        {
          class: `grave-choice ${g.id === s.grave ? 'selected' : ''}`,
          title: g.label,
          onClick: () => {
            s.grave = g.id;
            save();
            app.sfx.play('select');
            for (const el of graves.querySelectorAll('.grave-choice'))
              el.classList.remove('selected');
            b.classList.add('selected');
          },
        },
        gravePreview(g.id),
        h('span', null, g.label),
      );
      return b;
    }),
  );

  return h(
    'div',
    { class: 'screen' },
    panel(
      'Team Editor',
      h('p', { class: 'muted' }, 'Your moles, your rules. They will thank you. Probably.'),
      h(
        'div',
        { class: 'form team-form' },
        h('label', null, 'Team name', h('div', { class: 'row' }, teamName, rollTeam)),
        h(
          'fieldset',
          { class: 'moles' },
          h('legend', null, 'Moles'),
          ...moleInputs.map((input, i) => h('label', null, `Mole ${String(i + 1)}`, input)),
          rollMoles,
        ),
        h('label', null, 'Voice', h('div', { class: 'row' }, voice, testVoice)),
        h('div', { class: 'label' }, 'Gravestone', graves),
      ),
      h('div', { class: 'actions' }, button('Done', back, { variant: 'primary' })),
    ),
  );
}
