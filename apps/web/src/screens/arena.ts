import type { SeasonInfo } from '@burrow-brawl/starknet';
import type { App } from '../app.js';
import { formatToken, type ChainService } from '../chain.js';
import { errorText } from '../game/controller.js';
import { rememberList } from '../settings.js';
import { busy, button, h, panel } from '../ui/dom.js';

function phaseOf(s: SeasonInfo, now: number): { label: string; open: boolean; claimable: boolean } {
  if (now < s.start)
    return { label: `Starts in ${duration(s.start - now)}`, open: false, claimable: false };
  if (now < s.end)
    return { label: `Open · ends in ${duration(s.end - now)}`, open: true, claimable: false };
  if (now < s.end + s.submissionPeriod)
    return {
      label: `Closed · scores accepted for ${duration(s.end + s.submissionPeriod - now)}`,
      open: false,
      claimable: false,
    };
  return { label: 'Finished · prizes claimable', open: false, claimable: true };
}

function duration(sec: number): string {
  const d = Math.floor(sec / 86400);
  const hrs = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d > 0 ? `${d}d ${hrs}h` : hrs > 0 ? `${hrs}h ${m}m` : `${m}m ${Math.floor(sec % 60)}s`;
}

/** P2E: Arena seasons, entry, leaderboard and reward claims. */
export function arenaScreen(app: App, chain: ChainService): HTMLElement {
  const c = chain.client;
  const sym = chain.deployment.entryTokenSymbol;
  const content = h('div', { class: 'arena' }, h('p', { class: 'muted' }, 'Loading season…'));
  const runs = rememberList(`arena:${chain.deployment.arena}:${chain.address ?? ''}`);
  const back = (): void => {
    app.show(arenaScreen(app, chain));
  };

  const load = async (): Promise<void> => {
    const count = await c.seasonCount();
    if (count === 0) {
      content.replaceChildren(h('p', null, 'No Arena season has been created yet.'));
      return;
    }
    const season = await c.season(count);
    const block = await chain.provider.getBlock('latest');
    const now = block.timestamp;
    const phase = phaseOf(season, now);
    const shares = await Promise.all(
      Array.from({ length: season.paidPlaces }, (_, i) => c.prizeShare(season.id, i + 1)),
    );
    const board = await c.leaderboard(season.id, 10);
    const names = await Promise.all(board.map((r) => c.playerName(r.tokenId).catch(() => '')));
    const balance = chain.address ? await c.balanceOf(season.entryToken, chain.address) : 0n;
    const grub = chain.address
      ? await c.balanceOf(chain.deployment.rewardToken, chain.address)
      : 0n;
    const perPoint = await c.rewardPerPoint();

    const enter = button(
      `Enter season · ${formatToken(season.entryFee)} ${sym}`,
      () => {
        void busy(enter, 'Entering…', async () => {
          try {
            const token = await c.enterArena(season.id, app.settings.playerName);
            runs.add(token);
            app.toast('Entered! Your run token was minted.', 'success');
            const matchId = await c.startSolo(token);
            await app.playMatch(chain.backend, matchId.toString(), {
              arenaToken: token,
              returnTo: back,
            });
          } catch (e) {
            app.toast(errorText(e), 'error');
          }
        });
      },
      { variant: 'primary', disabled: !phase.open || balance < season.entryFee },
    );

    const faucet = button(
      `Get 100 ${sym} (test faucet)`,
      () => {
        void busy(faucet, 'Minting…', async () => {
          try {
            await c.faucet(100n * 10n ** 18n);
            app.toast(`Received 100 ${sym}`, 'success');
            back();
          } catch (e) {
            app.toast(errorText(e), 'error');
          }
        });
      },
      { variant: 'small' },
    );

    const runRows = await Promise.all(
      runs.get().map(async (token) => {
        try {
          if ((await c.seasonOfToken(token)) !== season.id) return null;
          const [matchId, over, score, claimed] = await Promise.all([
            c.matchOfToken(token),
            c.gameOver(token),
            c.score(token),
            c.rewardClaimed(token),
          ]);
          const onBoard = board.find((r) => BigInt(r.tokenId) === BigInt(token));
          const actions: HTMLElement[] = [];
          if (matchId === 0n && phase.open) {
            const b = button(
              'Start',
              () => {
                void busy(b, 'Starting…', async () => {
                  const id = await c.startSolo(token);
                  await app.playMatch(chain.backend, id.toString(), {
                    arenaToken: token,
                    returnTo: back,
                  });
                });
              },
              { variant: 'small' },
            );
            actions.push(b);
          } else if (!over && matchId !== 0n) {
            actions.push(
              button(
                'Resume',
                () => {
                  void app.playMatch(chain.backend, matchId.toString(), {
                    arenaToken: token,
                    returnTo: back,
                  });
                },
                { variant: 'small' },
              ),
            );
          }
          if (over && !onBoard && score > 0 && now < season.end + season.submissionPeriod) {
            const b = button(
              'Submit score',
              () => {
                void busy(b, 'Submitting…', async () => {
                  try {
                    await c.submitScore(token);
                    app.toast('Score submitted to the leaderboard', 'success');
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
          if (over && !claimed && score > 0) {
            const b = button(
              `Claim ${formatToken(BigInt(score) * perPoint)} GRUB`,
              () => {
                void busy(b, 'Claiming…', async () => {
                  try {
                    await c.claimReward(token);
                    app.toast('GRUB claimed!', 'success');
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
          if (onBoard && onBoard.position <= season.paidPlaces && phase.claimable) {
            const b = button(
              `Claim prize (#${onBoard.position})`,
              () => {
                void busy(b, 'Claiming…', async () => {
                  try {
                    await c.claimPrize(season.id, onBoard.position);
                    app.toast('Prize claimed!', 'success');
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
          return h(
            'tr',
            null,
            h('td', null, `#${BigInt(token).toString()}`),
            h('td', null, matchId === 0n ? 'Not started' : over ? 'Finished' : 'In progress'),
            h('td', { class: 'num' }, score),
            h('td', null, ...actions),
          );
        } catch {
          return null;
        }
      }),
    );
    const myRuns = runRows.filter((r): r is HTMLTableRowElement => r !== null);

    content.replaceChildren(
      h(
        'div',
        { class: 'season-card' },
        h('div', { class: 'season-title' }, `Season ${season.id}`),
        h('div', { class: 'season-phase' }, phase.label),
        h(
          'div',
          { class: 'stats' },
          stat('Prize pool', `${formatToken(season.prizePool)} ${sym}`),
          stat('Entries', String(season.entries)),
          stat('Entry fee', `${formatToken(season.entryFee)} ${sym}`),
          stat(
            'Payouts',
            shares.map((s, i) => `#${i + 1} ${(s / 100).toFixed(0)}%`).join(' · ') || '—',
          ),
        ),
        h(
          'p',
          { class: 'muted' },
          `Beat the CPU with as much health left and as few turns as possible. Every point also mints ${formatToken(perPoint, 18, 3)} GRUB.`,
        ),
        h(
          'div',
          { class: 'actions' },
          enter,
          chain.isDevnet || chain.deployment.network.includes('sepolia') ? faucet : null,
        ),
        h(
          'div',
          { class: 'balances' },
          `Wallet: ${formatToken(balance)} ${sym} · ${formatToken(grub)} GRUB`,
        ),
      ),
      h('h3', null, 'Leaderboard'),
      board.length === 0
        ? h('p', { class: 'muted' }, 'No scores yet. Be the first!')
        : h(
            'table',
            { class: 'board' },
            h(
              'tr',
              null,
              h('th', null, '#'),
              h('th', null, 'Player'),
              h('th', null, 'Run'),
              h('th', { class: 'num' }, 'Score'),
            ),
            ...board.map((r, i) =>
              h(
                'tr',
                { class: i < season.paidPlaces ? 'paid' : '' },
                h('td', null, r.position),
                h('td', null, (names[i] ?? '') === '' ? '—' : (names[i] ?? '')),
                h('td', null, `#${BigInt(r.tokenId).toString()}`),
                h('td', { class: 'num' }, r.score),
              ),
            ),
          ),
      h('h3', null, 'Your runs'),
      myRuns.length === 0
        ? h('p', { class: 'muted' }, 'No runs this season yet.')
        : h(
            'table',
            { class: 'board' },
            h(
              'tr',
              null,
              h('th', null, 'Run'),
              h('th', null, 'Status'),
              h('th', { class: 'num' }, 'Score'),
              h('th', null, ''),
            ),
            ...myRuns,
          ),
    );
  };
  load().catch((e: unknown) => {
    content.replaceChildren(
      h('p', { class: 'error' }, `Could not load the Arena: ${errorText(e)}`),
    );
  });
  return h(
    'div',
    { class: 'screen' },
    panel(
      'The Arena · Play-to-Earn',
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

function stat(label: string, value: string): HTMLElement {
  return h('div', { class: 'stat' }, h('small', null, label), h('b', null, value));
}
