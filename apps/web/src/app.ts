import {
  Difficulty,
  LocalBackend,
  MatchMode,
  createMatch,
  type GameBackend,
} from '@burrow-brawl/engine';
import { Renderer, Sfx } from '@burrow-brawl/renderer';
import { ChainService, shortAddress } from './chain.js';
import { GameController, type MatchResult } from './game/controller.js';
import { Input } from './game/input.js';
import { Voices } from './game/voice.js';
import { loadSettings, saveSettings, type Settings } from './settings.js';
import { clear, h } from './ui/dom.js';
import { menuScreen } from './screens/menu.js';
import { pauseOverlay } from './screens/pause.js';
import { resultsScreen } from './screens/results.js';
import { walletModal } from './screens/wallet.js';

/** Extra context for a match launched from a P2E/P2P screen. */
export interface MatchContext {
  /** Arena run: the game token entered into a season. */
  readonly arenaToken?: string;
  /** Wagered duel: settle from the results screen. */
  readonly wager?: boolean;
  /** Where "Continue" goes after the match. */
  readonly returnTo?: () => void;
}

/**
 * Application shell: owns the stage canvas, renderer, input, audio, the
 * offline and on-chain backends and the overlay screens.
 */
export class App {
  readonly overlay: HTMLElement;
  readonly hud: HTMLElement;
  readonly renderer: Renderer;
  readonly input: Input;
  readonly sfx = new Sfx();
  readonly voices = new Voices();
  readonly local = new LocalBackend();
  readonly settings: Settings = loadSettings();
  chain: ChainService | null = null;
  private controller: GameController | null = null;
  private readonly toasts: HTMLElement;
  private readonly walletBadge: HTMLElement;

  constructor(root: HTMLElement) {
    const canvas = h('canvas', { class: 'stage' });
    this.overlay = h('div', { class: 'overlay' });
    this.hud = h('div', { class: 'hud-layer' });
    this.toasts = h('div', { class: 'toasts' });
    this.walletBadge = h('div', { class: 'wallet-badge' });
    root.append(canvas, this.hud, this.overlay, this.walletBadge, this.toasts);
    this.renderer = new Renderer(canvas, this.sfx);
    this.input = new Input(canvas);
    this.applyAudio();
    const unlock = (): void => {
      this.sfx.unlock();
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    window.addEventListener('resize', () => {
      this.renderer.resize();
    });
  }

  async init(): Promise<void> {
    this.chain = await ChainService.load();
    this.chain?.onChange(() => {
      this.renderWalletBadge();
    });
    this.renderWalletBadge();
    this.goMenu();
  }

  saveSettings(): void {
    saveSettings(this.settings);
    this.applyAudio();
  }

  private applyAudio(): void {
    this.sfx.muted = this.settings.muted;
    this.sfx.setVolume(this.settings.volume);
    this.voices.enabled = this.settings.speech && !this.settings.muted;
    this.voices.volume = this.settings.volume;
  }

  // ------------------------------------------------------------------ overlay

  show(screen: HTMLElement): void {
    clear(this.overlay);
    this.overlay.append(screen);
    this.overlay.classList.add('open');
  }

  hideOverlay(): void {
    clear(this.overlay);
    this.overlay.classList.remove('open');
  }

  toast(message: string, kind: 'info' | 'error' | 'success' = 'info'): void {
    const t = h('div', { class: `toast ${kind}` }, message);
    this.toasts.append(t);
    setTimeout(
      () => {
        t.classList.add('out');
      },
      kind === 'error' ? 6000 : 3200,
    );
    setTimeout(
      () => {
        t.remove();
      },
      kind === 'error' ? 6600 : 3800,
    );
  }

  private renderWalletBadge(): void {
    clear(this.walletBadge);
    const chain = this.chain;
    if (!chain) {
      this.walletBadge.append(h('span', { class: 'net offline' }, 'Offline mode'));
      return;
    }
    const addr = chain.address;
    this.walletBadge.append(
      h('span', { class: 'net' }, chain.deployment.network),
      addr
        ? h(
            'button',
            {
              class: 'btn small',
              onClick: () => {
                this.openWallet();
              },
            },
            shortAddress(addr),
          )
        : h(
            'button',
            {
              class: 'btn small primary',
              onClick: () => {
                this.openWallet();
              },
            },
            'Connect wallet',
          ),
    );
  }

  openWallet(after?: () => void): void {
    const chain = this.chain;
    if (!chain) {
      this.toast('No Starknet deployment configured: on-chain modes are unavailable.', 'error');
      return;
    }
    const modal = walletModal(this, chain, () => {
      modal.remove();
      after?.();
    });
    document.body.append(modal);
  }

  /** Runs `then` with a connected chain, prompting for a wallet if needed. */
  withWallet(then: (chain: ChainService) => void): void {
    const chain = this.chain;
    if (!chain) {
      this.toast('On-chain play needs a deployment.json (see README).', 'error');
      return;
    }
    if (chain.address) then(chain);
    else
      this.openWallet(() => {
        if (chain.address) then(chain);
      });
  }

  // ------------------------------------------------------------------ flow

  private stopController(): void {
    this.controller?.dispose();
    this.controller = null;
    this.input.enabled = false;
  }

  /** Title screen with a CPU-vs-CPU match playing behind the menu. */
  goMenu(): void {
    this.stopController();
    this.startAttract();
    this.show(menuScreen(this));
  }

  private startAttract(): void {
    const seed = BigInt(Math.floor(Math.random() * 2 ** 48)) + 1n;
    const state = createMatch(seed, {
      mode: MatchMode.Duel,
      molesPerTeam: 3,
      difficulty: Difficulty.Hard,
    });
    const c = new GameController({
      renderer: this.renderer,
      input: null,
      backend: null,
      matchId: `demo-${seed.toString()}`,
      demoState: state,
      onFinished: () => {
        if (this.controller === c) this.startAttract();
      },
    });
    this.controller = c;
    this.renderer.sfx.muted = true;
    void c.start();
  }

  /** Plays a match from any backend. */
  async playMatch(
    backend: GameBackend,
    matchId: string,
    context: MatchContext = {},
  ): Promise<void> {
    this.stopController();
    this.hideOverlay();
    this.sfx.muted = this.settings.muted;
    this.input.enabled = true;
    const c: GameController = new GameController({
      renderer: this.renderer,
      input: this.input,
      backend,
      matchId,
      voices: this.voices,
      profile: {
        moleNames: this.settings.moleNames,
        voice: this.settings.voice,
        grave: this.settings.grave,
      },
      onToast: (m, k) => {
        this.toast(m, k);
      },
      onPause: () => {
        this.pause(c, backend, context);
      },
      onFinished: (result) => {
        this.showResults(result, backend, context);
      },
    });
    this.controller = c;
    try {
      await c.start();
    } catch (e) {
      this.toast(e instanceof Error ? e.message : String(e), 'error');
      (
        context.returnTo ??
        (() => {
          this.goMenu();
        })
      )();
    }
  }

  private pause(c: GameController, backend: GameBackend, context: MatchContext): void {
    if (this.overlay.classList.contains('open')) return;
    this.input.enabled = false;
    this.show(
      pauseOverlay({
        resume: () => {
          this.hideOverlay();
          this.input.enabled = true;
        },
        resign: async () => {
          this.hideOverlay();
          this.input.enabled = true;
          await c.resign();
        },
        quit: () => {
          (
            context.returnTo ??
            (() => {
              this.goMenu();
            })
          )();
        },
        backendKind: backend.kind,
        settings: this.settings,
        onSettings: () => {
          this.saveSettings();
        },
      }),
    );
  }

  private showResults(result: MatchResult, backend: GameBackend, context: MatchContext): void {
    this.input.enabled = false;
    this.show(resultsScreen(this, result, backend, context));
  }
}
