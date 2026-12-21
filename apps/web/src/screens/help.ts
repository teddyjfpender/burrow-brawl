import type { App } from '../app.js';
import { button, h, panel } from '../ui/dom.js';
import { WEAPONS } from '@burrow-brawl/engine';

export function helpScreen(app: App): HTMLElement {
  const rows: [string, string][] = [
    ['← →', 'Walk (each step counts toward the turn limit)'],
    ['Enter', 'Jump forward'],
    ['Backspace', 'Backflip'],
    ['↑ ↓', 'Aim'],
    ['Space', 'Hold to charge, release to fire'],
    ['1 – 5', 'Fuse timer for grenades and dynamite'],
    ['Q / E', 'Previous / next weapon'],
    ['F1 – F10 / click the weapon bar', 'Pick a weapon directly'],
    ['Right-click / Tab', 'Full weapon locker'],
    ['Click', 'Pick a target (Air Strike, Teleport)'],
    ['Drag / wheel', 'Look around / zoom'],
    ['Esc', 'Pause menu'],
  ];
  return h(
    'div',
    { class: 'screen' },
    panel(
      'How to Play',
      h(
        'p',
        null,
        'Take turns with your team of moles. Blast the rival team into oblivion or into the water. Last team digging wins. Watch the wind!',
      ),
      h(
        'table',
        { class: 'keys' },
        ...rows.map(([k, d]) => h('tr', null, h('td', null, h('kbd', null, k)), h('td', null, d))),
      ),
      h('h3', null, 'Arsenal'),
      h(
        'ul',
        { class: 'arsenal' },
        ...WEAPONS.map((w) => h('li', null, h('b', null, w.name), ` — ${w.description}`)),
      ),
      h('h3', null, 'On-chain modes'),
      h(
        'p',
        null,
        'The Arena is Play-to-Earn: enter a season, beat the CPU for the highest score, climb the leaderboard, claim GRUB and a share of the prize pool. Duels are Peer-to-Peer: challenge another wallet, optionally with a stake held in escrow and paid out to the winner.',
      ),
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
