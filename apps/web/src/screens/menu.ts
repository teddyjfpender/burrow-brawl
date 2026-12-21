import type { App } from '../app.js';
import { button, h } from '../ui/dom.js';
import { TIPS, mascotSvg } from '../ui/mascot.js';
import { arenaScreen } from './arena.js';
import { helpScreen } from './help.js';
import { lobbyScreen } from './lobby.js';
import { optionsScreen } from './options.js';
import { setupScreen } from './setup.js';
import { teamScreen } from './team.js';

export function menuScreen(app: App): HTMLElement {
  const chainReady = app.chain !== null;
  const item = (
    label: string,
    sub: string,
    icon: string,
    onClick: () => void,
    opts: { disabled?: boolean; accent?: string } = {},
  ): HTMLElement =>
    h(
      'button',
      {
        class: `menu-item ${opts.accent ?? ''}`,
        disabled: opts.disabled ?? false,
        onMouseenter: () => {
          app.sfx.play('tick');
        },
        onClick: () => {
          app.sfx.play('select');
          onClick();
        },
      },
      h('span', { class: 'menu-icon' }, icon),
      h(
        'span',
        { class: 'menu-text' },
        h('span', { class: 'menu-label' }, label),
        h('span', { class: 'menu-sub' }, sub),
      ),
    );

  const tip = h(
    'div',
    { class: 'ticker-text' },
    TIPS[Math.floor(Math.random() * TIPS.length)] ?? '',
  );
  let k = Math.floor(Math.random() * TIPS.length);
  const rotate = window.setInterval(() => {
    if (!tip.isConnected) {
      window.clearInterval(rotate);
      return;
    }
    k = (k + 1) % TIPS.length;
    tip.classList.remove('slide');
    tip.getBoundingClientRect(); // restart the slide-in animation
    tip.textContent = TIPS[k] ?? '';
    tip.classList.add('slide');
  }, 6500);

  return h(
    'div',
    { class: 'title-screen' },
    h(
      'div',
      { class: 'logo' },
      mascotSvg(),
      h(
        'div',
        null,
        h(
          'div',
          { class: 'logo-main' },
          h('span', { class: 'l1' }, 'BURROW'),
          h('span', { class: 'l2' }, 'BRAWL'),
        ),
        h('div', { class: 'logo-tag' }, 'Mole-on-mole artillery mayhem!'),
      ),
    ),
    h(
      'div',
      { class: 'menu' },
      item('Quick Brawl', 'You vs. the CPU. Right now.', '💥', () => {
        app.show(setupScreen(app, 'practice'));
      }),
      item('Hot Seat', 'Two players, one keyboard, zero friendship', '🪑', () => {
        app.show(setupScreen(app, 'hotseat'));
      }),
      item('Team Editor', 'Names, voices, gravestones', '🎩', () => {
        app.show(teamScreen(app));
      }),
      h(
        'div',
        { class: 'menu-row' },
        button('Options', () => {
          app.show(optionsScreen(app));
        }),
        button('How to Play', () => {
          app.show(helpScreen(app));
        }),
      ),
      h(
        'details',
        { class: 'onchain' },
        h('summary', null, '⛓ On-chain modes (Starknet)'),
        h(
          'div',
          { class: 'menu-row' },
          button(
            'Duels (P2P)',
            () => {
              app.withWallet((chain) => {
                app.show(lobbyScreen(app, chain));
              });
            },
            { disabled: !chainReady },
          ),
          button(
            'Arena (P2E)',
            () => {
              app.withWallet((chain) => {
                app.show(arenaScreen(app, chain));
              });
            },
            { disabled: !chainReady },
          ),
        ),
      ),
    ),
    h('div', { class: 'ticker' }, tip),
  );
}
