import { type GameBackend } from '@burrow-brawl/engine';
import { teamColor } from '@burrow-brawl/renderer';
import type { App, MatchContext } from '../app.js';
import { errorText, type MatchResult } from '../game/controller.js';
import { busy, button, h, panel } from '../ui/dom.js';

export function resultsScreen(
  app: App,
  result: MatchResult,
  backend: GameBackend,
  ctx: MatchContext,
): HTMLElement {
  const { state, summary, winner, localTeams } = result;
  const names = summary.seats.map((s, i) => s?.name ?? `Team ${i + 1}`);
  const won = localTeams.length === 1 && localTeams[0] === winner;
  const lost = localTeams.length === 1 && winner !== 2 && localTeams[0] !== winner;
  const headline =
    winner === 2
      ? 'Stalemate'
      : won
        ? 'Victory!'
        : lost
          ? 'Defeat'
          : `${names[winner] ?? 'Nobody'} win!`;
  const done = (): void => {
    (
      ctx.returnTo ??
      (() => {
        app.goMenu();
      })
    )();
  };
  const extra: HTMLElement[] = [];
  const chain = app.chain;
  if (ctx.arenaToken && chain) {
    const token = ctx.arenaToken;
    const submit = button(
      'Submit score to leaderboard',
      () => {
        void busy(submit, 'Submitting…', async () => {
          try {
            await chain.client.submitScore(token);
            app.toast('Score submitted!', 'success');
            submit.disabled = true;
          } catch (e) {
            app.toast(errorText(e), 'error');
          }
        });
      },
      { variant: 'primary' },
    );
    const claim = button('Claim GRUB', () => {
      void busy(claim, 'Claiming…', async () => {
        try {
          await chain.client.claimReward(token);
          app.toast('GRUB claimed!', 'success');
          claim.disabled = true;
        } catch (e) {
          app.toast(errorText(e), 'error');
        }
      });
    });
    extra.push(
      h(
        'div',
        { class: 'p2e' },
        h('p', null, `Arena score: `, h('b', null, String(result.scores[0] ?? 0))),
        h('div', { class: 'actions' }, submit, claim),
      ),
    );
  }
  if (ctx.wager && chain) {
    const settle = button(
      'Settle wager',
      () => {
        void busy(settle, 'Settling…', async () => {
          try {
            await chain.client.settleWager(BigInt(summary.id));
            app.toast('Wager settled: winnings paid out', 'success');
            settle.disabled = true;
          } catch (e) {
            app.toast(errorText(e), 'error');
          }
        });
      },
      { variant: 'primary' },
    );
    extra.push(
      h(
        'div',
        { class: 'p2p' },
        h('p', null, 'This duel was wagered. Settle to release the escrow.'),
        settle,
      ),
    );
  }
  const rows = [0, 1].map((team) => {
    const alive = state.moles.filter((m) => m.team === team && m.alive);
    return h(
      'tr',
      { style: `color:${teamColor(team)}` },
      h('td', null, team === winner ? '★ ' : '', names[team] ?? ''),
      h('td', { class: 'num' }, alive.length),
      h(
        'td',
        { class: 'num' },
        alive.reduce((s, m) => s + m.hp, 0),
      ),
      h('td', { class: 'num' }, state.teams[team]?.damageDealt ?? 0),
      h('td', { class: 'num' }, result.scores[team] ?? 0),
    );
  });
  return h(
    'div',
    { class: 'screen dim' },
    panel(
      'Match Report',
      h('div', { class: `headline ${won ? 'win' : lost ? 'lose' : ''}` }, headline),
      h(
        'p',
        { class: 'muted' },
        `${state.turn} turns played${backend.kind === 'starknet' ? ` · match #${summary.id} on Starknet` : ''}`,
      ),
      h(
        'table',
        { class: 'board' },
        h(
          'tr',
          null,
          h('th', null, 'Team'),
          h('th', { class: 'num' }, 'Survivors'),
          h('th', { class: 'num' }, 'Health'),
          h('th', { class: 'num' }, 'Damage'),
          h('th', { class: 'num' }, 'Score'),
        ),
        ...rows,
      ),
      ...extra,
      h(
        'div',
        { class: 'actions' },
        button('Continue', done, ctx.arenaToken || ctx.wager ? {} : { variant: 'primary' }),
      ),
    ),
  );
}
