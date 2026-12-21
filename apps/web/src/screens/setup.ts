import { type Ruleset } from '@burrow-brawl/engine';
import type { App } from '../app.js';
import { busy, button, h, panel } from '../ui/dom.js';

export type SetupKind = 'practice' | 'hotseat';

const DIFFICULTY = ['Easy', 'Normal', 'Hard'];

/** Ruleset picker for offline play. */
export function setupScreen(app: App, kind: SetupKind): HTMLElement {
  const list = h('div', { class: 'rulesets' });
  let selected = kind === 'practice' ? 2 : 5;
  const start = button(
    kind === 'practice' ? 'Start Brawl' : 'Start Hot Seat',
    () => {
      void busy(start, 'Loading…', async () => {
        const name = app.settings.playerName;
        const id =
          kind === 'practice'
            ? await app.local.startSolo({ rulesetId: selected, playerName: name })
            : await app.local.createDuel({ rulesetId: selected, playerName: name });
        await app.playMatch(app.local, id);
      });
    },
    { variant: 'primary' },
  );
  const draw = (rs: readonly Ruleset[]): void => {
    list.replaceChildren(
      ...rs.map((r) =>
        h(
          'button',
          {
            class: `ruleset ${r.id === selected ? 'selected' : ''}`,
            onClick: () => {
              selected = r.id;
              app.sfx.play('select');
              draw(rs);
            },
          },
          h('b', null, r.name),
          h(
            'span',
            null,
            `${r.molesPerTeam} mole${r.molesPerTeam > 1 ? 's' : ''} a side${kind === 'practice' ? ` · ${DIFFICULTY[r.difficulty] ?? ''} CPU` : ''}`,
          ),
          h('small', null, r.description),
        ),
      ),
    );
  };
  void app.local.rulesets().then(draw);
  return h(
    'div',
    { class: 'screen' },
    panel(
      kind === 'practice' ? 'Single Player' : 'Hot Seat',
      h(
        'p',
        null,
        kind === 'practice'
          ? 'Pick a scheme. Matches run entirely in your browser on the same engine the chain uses.'
          : 'Two teams share this keyboard. Pass the controls when the turn changes.',
      ),
      list,
      h(
        'div',
        { class: 'actions' },
        button('Back', () => {
          app.goMenu();
        }),
        start,
      ),
    ),
  );
}
