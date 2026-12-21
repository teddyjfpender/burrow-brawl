import type { App } from '../app.js';
import { detectWallets, shortAddress, type ChainService } from '../chain.js';
import { button, h, panel } from '../ui/dom.js';

export function walletModal(app: App, chain: ChainService, close: () => void): HTMLElement {
  const wallets = detectWallets();
  const body: HTMLElement[] = [];
  if (chain.address) {
    body.push(
      h('p', null, 'Connected as ', h('code', null, shortAddress(chain.address))),
      button(
        'Disconnect',
        () => {
          chain.disconnect();
          close();
        },
        { variant: 'danger' },
      ),
    );
  }
  body.push(h('h3', null, 'Browser wallets'));
  if (wallets.length === 0)
    body.push(h('p', { class: 'muted' }, 'No Starknet wallet extension detected.'));
  for (const w of wallets) {
    body.push(
      h(
        'button',
        {
          class: 'btn wallet-option',
          onClick: () => {
            chain
              .connectWallet(w)
              .then(() => {
                app.toast(`Connected ${w.name}`, 'success');
                close();
              })
              .catch((e: unknown) => {
                app.toast(e instanceof Error ? e.message : String(e), 'error');
              });
          },
        },
        w.icon ? h('img', { src: w.icon, alt: '' }) : null,
        w.name,
      ),
    );
  }
  const dev = chain.devAccounts();
  if (dev.length > 0) {
    body.push(h('h3', null, 'Devnet test accounts'));
    dev.forEach((a, i) => {
      body.push(
        button(`Player ${i + 1} · ${shortAddress(a.address)}`, () => {
          chain.connectDevAccount(i);
          app.toast(`Using devnet account ${i + 1}`, 'success');
          close();
        }),
      );
    });
  }
  const modal = h(
    'div',
    { class: 'modal' },
    panel('Wallet', ...body, h('div', { class: 'actions' }, button('Close', close))),
  );
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });
  return modal;
}
