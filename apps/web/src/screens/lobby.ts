import { DEFAULT_RULESETS, type Ruleset } from '@burrow-brawl/engine';
import { ChainMatchStatus, toBig, type MatchInfo } from '@burrow-brawl/starknet';
import type { App } from '../app.js';
import { formatToken, parseToken, shortAddress, type ChainService } from '../chain.js';
import { errorText } from '../game/controller.js';
import { rememberList } from '../settings.js';
import { busy, button, h, panel } from '../ui/dom.js';

const WAGER_SETTLED = 3;

/** P2P: open duels, creating/joining (optionally wagered) and resuming. */
export function lobbyScreen(app: App, chain: ChainService): HTMLElement {
  const c = chain.client;
  const me = chain.address ?? '0x0';
  const sym = chain.deployment.entryTokenSymbol;
  const mine = rememberList(`duels:${chain.deployment.game}:${me}`);
  const content = h('div', { class: 'lobby' }, h('p', { class: 'muted' }, 'Loading duels…'));
  const back = (): void => {
    app.show(lobbyScreen(app, chain));
  };
  const isWager = (info: MatchInfo): boolean =>
    toBig(info.escrow) === toBig(chain.deployment.wager);
  const same = (a: string, b: string): boolean => toBig(a) === toBig(b);

  let rulesets: readonly Ruleset[] = DEFAULT_RULESETS;
  const rsName = (id: number): string => rulesets.find((r) => r.id === id)?.name ?? `Scheme ${id}`;

  const play = (id: bigint, wager: boolean): void => {
    void app.playMatch(chain.backend, id.toString(), { wager, returnTo: back });
  };

  /** Waits for a challenger on an open duel, then drops into the match. */
  const waitForGuest = (id: bigint, wager: boolean): void => {
    let stopped = false;
    const cancel = button(
      'Cancel duel',
      () => {
        stopped = true;
        void busy(cancel, 'Cancelling…', async () => {
          try {
            if (wager) await c.cancelWager(id);
            else await c.cancelDuel(id);
            app.toast(wager ? 'Duel cancelled and stake refunded' : 'Duel cancelled', 'success');
          } catch (e) {
            app.toast(errorText(e), 'error');
          }
          back();
        });
      },
      { variant: 'danger' },
    );
    app.show(
      h(
        'div',
        { class: 'screen' },
        panel(
          `Duel #${id.toString()}`,
          h(
            'div',
            { class: 'waiting' },
            h('div', { class: 'spinner' }),
            h('p', null, 'Waiting for a challenger to accept…'),
          ),
          h(
            'p',
            { class: 'muted' },
            'Share the duel number with a friend. It also appears in every lobby.',
          ),
          h(
            'div',
            { class: 'actions' },
            button('Back to lobby', () => {
              stopped = true;
              back();
            }),
            cancel,
          ),
        ),
      ),
    );
    const tick = async (): Promise<void> => {
      if (stopped) return;
      try {
        const info = await c.getMatch(id);
        if (info.status === ChainMatchStatus.Active) {
          app.toast('A challenger appeared!', 'success');
          play(id, wager);
          return;
        }
        if (info.status !== ChainMatchStatus.Open) {
          back();
          return;
        }
      } catch {
        /* retry */
      }
      setTimeout(() => void tick(), 3000);
    };
    setTimeout(() => void tick(), 3000);
  };

  const load = async (): Promise<void> => {
    rulesets = await chain.backend.rulesets();
    const ids = await c.openDuels();
    const infos = await Promise.all(ids.map(async (id) => ({ id, info: await c.getMatch(id) })));
    const rows = await Promise.all(
      infos.map(async ({ id, info }) => {
        const host = await c.playerName(info.token0).catch(() => '');
        const wager = isWager(info) ? await c.wager(id) : null;
        const own = same(info.player0, me);
        const join = button(
          own ? 'Yours' : wager ? `Accept · ${formatToken(wager.stake)} ${sym}` : 'Join',
          () => {
            void busy(join, 'Joining…', async () => {
              try {
                if (wager) await c.acceptWager(id, app.settings.playerName);
                else
                  await chain.backend.joinDuel(id.toString(), {
                    rulesetId: info.settingsId,
                    playerName: app.settings.playerName,
                  });
                mine.add(id.toString());
                play(id, wager !== null);
              } catch (e) {
                app.toast(errorText(e), 'error');
              }
            });
          },
          { variant: 'small', disabled: own },
        );
        return h(
          'tr',
          null,
          h('td', null, `#${id.toString()}`),
          h('td', null, host || shortAddress(info.player0)),
          h('td', null, `${rsName(info.settingsId)} (${info.molesPerTeam}v${info.molesPerTeam})`),
          h('td', null, wager ? `${formatToken(wager.stake)} ${sym}` : 'Friendly'),
          h('td', null, join),
        );
      }),
    );

    const myRows = await Promise.all(
      mine.get().map(async (raw) => {
        try {
          const id = BigInt(raw);
          const info = await c.getMatch(id);
          const wager = isWager(info) ? await c.wager(id) : null;
          const actions: HTMLElement[] = [];
          if (info.status === ChainMatchStatus.Active)
            actions.push(
              button(
                'Resume',
                () => {
                  play(id, wager !== null);
                },
                { variant: 'small' },
              ),
            );
          if (info.status === ChainMatchStatus.Open && same(info.player0, me))
            actions.push(
              button(
                'Open',
                () => {
                  waitForGuest(id, wager !== null);
                },
                { variant: 'small' },
              ),
            );
          if (
            info.status === ChainMatchStatus.Finished &&
            wager &&
            wager.status !== WAGER_SETTLED
          ) {
            const b = button(
              'Settle wager',
              () => {
                void busy(b, 'Settling…', async () => {
                  try {
                    await c.settleWager(id);
                    app.toast('Wager settled', 'success');
                    back();
                  } catch (e) {
                    app.toast(errorText(e), 'error');
                  }
                });
              },
              { variant: 'small' },
            );
            actions.push(b);
          }
          const status = ['Open', 'In progress', 'Finished', 'Cancelled'][info.status] ?? '?';
          const myTeam = same(info.player0, me) ? 0 : 1;
          const outcome =
            info.status === ChainMatchStatus.Finished
              ? info.winner === myTeam
                ? ' · Won'
                : info.winner === 2
                  ? ' · Draw'
                  : ' · Lost'
              : '';
          return h(
            'tr',
            null,
            h('td', null, `#${raw}`),
            h('td', null, rsName(info.settingsId)),
            h('td', null, `${status}${outcome}`),
            h('td', null, wager ? `${formatToken(wager.stake)} ${sym}` : 'Friendly'),
            h('td', null, ...actions),
          );
        } catch {
          return null;
        }
      }),
    );

    // Create form
    const select = h(
      'select',
      null,
      ...rulesets.map((r) =>
        h(
          'option',
          { value: String(r.id), selected: r.id === 5 },
          `${r.name} — ${r.molesPerTeam}v${r.molesPerTeam}`,
        ),
      ),
    );
    const stake = h('input', { type: 'text', value: '0', inputMode: 'decimal', size: 8 });
    const create = button(
      'Create duel',
      () => {
        void busy(create, 'Creating…', async () => {
          try {
            const amount = parseToken(stake.value || '0');
            const rulesetId = Number(select.value);
            const id =
              amount > 0n
                ? await c.createWager(app.settings.playerName, rulesetId, amount)
                : BigInt(
                    await chain.backend.createDuel({
                      rulesetId,
                      playerName: app.settings.playerName,
                    }),
                  );
            mine.add(id.toString());
            waitForGuest(id, amount > 0n);
          } catch (e) {
            app.toast(errorText(e), 'error');
          }
        });
      },
      { variant: 'primary' },
    );
    const balance = await c.balanceOf(chain.deployment.entryToken, me).catch(() => 0n);

    content.replaceChildren(
      h(
        'div',
        { class: 'create-duel' },
        h('h3', null, 'Challenge the world'),
        h(
          'div',
          { class: 'form row' },
          h('label', null, 'Scheme', select),
          h('label', null, `Stake (${sym}, 0 = friendly)`, stake),
          create,
        ),
        h(
          'p',
          { class: 'muted' },
          `Stakes are escrowed by the Wager contract and paid to the winner minus a ${((await c.rakeBps()) / 100).toFixed(1)}% fee. A draw refunds both players. Balance: ${formatToken(balance)} ${sym}.`,
        ),
      ),
      h('h3', null, 'Open duels'),
      rows.length === 0
        ? h('p', { class: 'muted' }, 'No open duels right now. Create one!')
        : h(
            'table',
            { class: 'board' },
            h(
              'tr',
              null,
              h('th', null, 'Duel'),
              h('th', null, 'Host'),
              h('th', null, 'Scheme'),
              h('th', null, 'Stake'),
              h('th', null, ''),
            ),
            ...rows,
          ),
      h('h3', null, 'Your duels'),
      myRows.filter(Boolean).length === 0
        ? h('p', { class: 'muted' }, 'Duels you create or join appear here.')
        : h(
            'table',
            { class: 'board' },
            ...myRows.filter((r): r is HTMLTableRowElement => r !== null),
          ),
    );
  };
  load().catch((e: unknown) => {
    content.replaceChildren(h('p', { class: 'error' }, `Could not load duels: ${errorText(e)}`));
  });
  return h(
    'div',
    { class: 'screen' },
    panel(
      'Duels · Peer-to-Peer',
      content,
      h(
        'div',
        { class: 'actions' },
        button('Back', () => {
          app.goMenu();
        }),
        button('Refresh', back),
      ),
    ),
  );
}
