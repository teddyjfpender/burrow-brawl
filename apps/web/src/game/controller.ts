import {
  H,
  MatchMode,
  MatchStatus,
  MoveKind,
  MovePlanner,
  TICKS_PER_SECOND,
  TurnRunner,
  W,
  WEAPONS,
  WeaponId,
  chooseCpuAction,
  cloneState,
  computeScore,
  encodeTurnAction,
  prepareReplay,
  stateDigest,
  validateAction,
  type GameBackend,
  type GameState,
  type MatchSummary,
  type PlayedTurn,
  type SimEvent,
  type TurnAction,
} from '@burrow-brawl/engine';
import {
  CELL_PX,
  hitTestWeaponPanel,
  subToPx,
  teamColor,
  type Point,
  type GraveStyle,
  type MoleMood,
  type Renderer,
  type Scene,
  type TeamStyle,
} from '@burrow-brawl/renderer';
import type { Input } from './input.js';
import { moleNames } from './names.js';
import { COMMENTARY, QUIPS, WEAPON_CALLS, fill, pick } from './quips.js';
import type { Voices } from './voice.js';

export const TURN_SECONDS = 45;
const WALK_INTERVAL = 1 / 16;
const CHARGE_SECONDS = 1.6;
const AIM_SPEED = 70;
const POLL_MS = 3000;

type Mode = 'loading' | 'planning' | 'animating' | 'committing' | 'waiting' | 'over';

export interface MatchResult {
  readonly state: GameState;
  readonly summary: MatchSummary;
  readonly winner: number;
  readonly localTeams: readonly number[];
  readonly scores: readonly number[];
}

export interface ControllerOptions {
  readonly renderer: Renderer;
  readonly input: Input | null;
  /** `null` runs attract mode: CPU against CPU, no backend. */
  readonly backend: GameBackend | null;
  readonly matchId: string;
  /** Attract mode only: starting state. */
  readonly demoState?: GameState;
  readonly onFinished?: (result: MatchResult) => void;
  readonly onToast?: (message: string, kind?: 'info' | 'error' | 'success') => void;
  readonly onPause?: () => void;
  /** Cosmetic profile for the first local team. */
  readonly profile?: TeamProfile;
  readonly voices?: Voices;
}

/** Cosmetic team customisation (team editor). */
export interface TeamProfile {
  readonly moleNames: readonly string[];
  readonly voice: string;
  readonly grave: GraveStyle;
}

/** What happened during one resolved turn, for the commentator. */
interface TurnTally {
  team: number;
  mole: number;
  weapon: WeaponId;
  enemyDamage: number;
  friendlyDamage: number;
  deaths: number[];
  drowned: number[];
  hurt: Map<number, number>;
}

const sameAction = (a: TurnAction, b: TurnAction): boolean =>
  JSON.stringify(encodeTurnAction(a)) === JSON.stringify(encodeTurnAction(b));

/**
 * Drives one match: interactive planning (live movement via
 * {@link MovePlanner}), optimistic animation of the submitted turn via
 * {@link TurnRunner}, backend commit with rollback, replay of CPU/opponent
 * turns and, on Starknet, verification of the local state against the chain.
 */
export class GameController {
  private readonly r: Renderer;
  private readonly input: Input | null;
  private readonly backend: GameBackend | null;
  private readonly matchId: string;
  private readonly opts: ControllerOptions;

  private state!: GameState;
  private summary!: MatchSummary;
  private teams: TeamStyle[] = [];
  private names: string[] = [];
  private localTeams: readonly number[] = [];

  private mode: Mode = 'loading';
  private planner: MovePlanner | null = null;
  private runner: TurnRunner | null = null;
  private readonly queue: PlayedTurn[] = [];
  private acc = 0;
  private walkWait = 0;
  private phaseWait = 0;
  private fastForward = false;
  private suppress = false;

  private weapon: WeaponId = WeaponId.Bazooka;
  private angle = 30;
  private fuse = 3;
  private charge: number | null = null;
  private target: Point | null = null;
  private timer: number | null = null;
  private lastTick = 0;
  private showArrow = false;
  private panelOpen = false;
  private hover: WeaponId | null = null;
  private status: string | null = null;
  private perTeamWeapon: WeaponId[] = [WeaponId.Bazooka, WeaponId.Bazooka];
  private perTeamAngle: number[] = [30, 30];
  private voicesByTeam: string[] = ['squeaky', 'robot'];
  private tally: TurnTally | null = null;
  private barPulse = 0;
  private barHover: WeaponId | null = null;
  private hurrySaid = false;
  private napping = -1;
  private celebrate: number | null = null;

  private raf = 0;
  private last = 0;
  private disposed = false;
  private pollHandle: ReturnType<typeof setTimeout> | null = null;
  private epoch = 0;
  private timeoutClaimable = false;

  constructor(opts: ControllerOptions) {
    this.opts = opts;
    this.r = opts.renderer;
    this.input = opts.input;
    this.backend = opts.backend;
    this.matchId = opts.matchId;
  }

  /** Loads the match and starts the frame loop. */
  async start(): Promise<void> {
    if (this.backend) {
      const view = await this.backend.getMatch(this.matchId);
      if (!view.state) throw new Error('This duel has not started yet.');
      this.state = view.state;
      this.summary = view.summary;
      this.localTeams = this.backend.controlledTeams(view.summary);
    } else {
      const demo = this.opts.demoState;
      if (!demo) throw new Error('attract mode needs a demo state');
      this.state = demo;
      this.summary = {
        id: this.matchId,
        mode: MatchMode.Duel,
        phase: 'active',
        rulesetId: 0,
        seats: [
          { player: 'cpu', tokenId: '0', name: 'Red Diggers', isCpu: true },
          { player: 'cpu', tokenId: '0', name: 'Blue Burrowers', isCpu: true },
        ],
        winner: 255,
        turn: 0,
        currentTeam: 0,
        lastActionAt: 0,
      };
      this.localTeams = [];
    }
    const profile = this.opts.profile;
    const mine = this.localTeams[0];
    this.teams = this.summary.seats.map((s, i) => ({
      name: s?.name ?? (i === 0 ? 'Host' : 'Awaiting rival'),
      color: teamColor(i),
      grave: i === mine && profile ? profile.grave : i === 0 ? 'cross' : 'rip',
    }));
    const per = this.state.config.molesPerTeam;
    this.names = moleNames(this.matchId, 2, per);
    if (profile && mine !== undefined) {
      for (let k = 0; k < per; k += 1) {
        const custom = profile.moleNames[k]?.trim();
        if (custom) this.names[mine * per + k] = custom;
      }
      this.voicesByTeam[mine] = profile.voice;
      if (this.summary.mode !== MatchMode.Solo && this.localTeams.length === 1) {
        this.voicesByTeam[1 - mine] = 'grumpy';
      }
    } else if (!this.backend) {
      this.voicesByTeam = ['squeaky', 'posh'];
    }
    this.r.setMatch(BigInt(hashKey(this.matchId)));
    const m = this.state.moles[this.state.activeMole];
    if (m) this.r.camera.snapTo({ x: subToPx(m.x), y: subToPx(m.y) - 40 });
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    if (this.state.status !== MatchStatus.Active) this.finish();
    else this.beginTurn();
  }

  dispose(): void {
    this.disposed = true;
    this.epoch += 1;
    cancelAnimationFrame(this.raf);
    if (this.pollHandle) clearTimeout(this.pollHandle);
  }

  get isLocalTurn(): boolean {
    return this.mode === 'planning';
  }

  get currentSummary(): MatchSummary {
    return this.summary;
  }

  /** Resigns the match through the backend. */
  async resign(): Promise<void> {
    if (!this.backend || this.state.status !== MatchStatus.Active) return;
    this.epoch += 1;
    this.planner = null;
    this.runner = null;
    this.status = 'Resigning…';
    try {
      await this.backend.resign(this.matchId);
      const view = await this.backend.getMatch(this.matchId);
      if (view.state) this.state = view.state;
      else this.state.status = MatchStatus.Finished;
      this.summary = view.summary;
      this.state.winner = view.summary.winner;
      this.finish();
    } catch (e) {
      this.toast(errorText(e), 'error');
      this.status = null;
      this.beginTurn();
    }
  }

  // ------------------------------------------------------------------ loop

  private readonly loop = (now: number): void => {
    if (this.disposed) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    try {
      this.update(dt);
      this.r.render(this.scene(), dt);
    } catch (e) {
      console.error(e);
    }
    this.input?.endFrame();
    this.raf = requestAnimationFrame(this.loop);
  };

  private readonly sink = (e: SimEvent): void => {
    if (this.suppress) return;
    const state = this.liveState();
    this.r.handleEvent(e, state);
    this.react(e, state);
  };

  // ------------------------------------------------------------------ comedy

  private say(mole: number, text: string, priority = false, seconds = 2.6): void {
    const m = this.liveState().moles[mole];
    if (!m) return;
    this.r.say(mole, text, teamColor(m.team), seconds);
    this.opts.voices?.speak(text, this.voicesByTeam[m.team] ?? 'squeaky', priority);
  }

  private isCpuTeam(team: number): boolean {
    return !this.backend || (this.summary.mode === MatchMode.Solo && team === 1);
  }

  /** Per-event reactions: hurt yelps, last words, firing call-outs. */
  private react(e: SimEvent, state: GameState): void {
    const t = this.tally;
    switch (e.type) {
      case 'fire': {
        this.napping = -1;
        if (e.weapon !== WeaponId.Skip) this.say(e.mole, pick(WEAPON_CALLS[e.weapon]));
        return;
      }
      case 'damage': {
        const m = state.moles[e.mole];
        if (!m || e.amount <= 0) return;
        if (t) {
          t.hurt.set(e.mole, (t.hurt.get(e.mole) ?? 0) + e.amount);
          if (m.team === t.team) t.friendlyDamage += e.amount;
          else t.enemyDamage += e.amount;
        }
        if (m.alive) this.say(e.mole, pick(e.amount >= 30 ? QUIPS.bigHurt : QUIPS.hurt));
        return;
      }
      case 'death':
        t?.deaths.push(e.mole);
        this.say(e.mole, pick(QUIPS.death), true);
        return;
      case 'drown':
        t?.drowned.push(e.mole);
        this.say(e.mole, pick(QUIPS.drown), true);
        return;
      default:
        return;
    }
  }

  /** End-of-turn commentary (and a gloat or an apology from the shooter). */
  private commentate(): void {
    const t = this.tally;
    this.tally = null;
    if (!t) return;
    const name = (i: number): string => this.names[i] ?? 'Somebody';
    const vars = { name: name(t.mole), team: this.teamLabel(t.team) };
    const kills = t.deaths.filter((i) => !t.drowned.includes(i));
    const shooterAlive = this.state.moles[t.mole]?.alive ?? false;
    if (t.weapon === WeaponId.Skip) {
      this.r.comment(fill(pick(COMMENTARY.pass), vars));
      return;
    }
    if (t.deaths.length + t.drowned.length >= 2) {
      this.r.comment(pick(COMMENTARY.multiKill), '#ff7a2a');
    } else if (t.drowned[0] !== undefined) {
      this.r.comment(
        fill(pick(COMMENTARY.drown), { ...vars, name: name(t.drowned[0]) }),
        '#8fd3ff',
      );
    } else if (kills[0] !== undefined) {
      this.r.comment(fill(pick(COMMENTARY.kill), { ...vars, name: name(kills[0]) }), '#ff9a9a');
    } else if (t.friendlyDamage > t.enemyDamage) {
      this.r.comment(fill(pick(COMMENTARY.oops), vars), '#ff9a9a');
      if (shooterAlive) this.say(t.mole, pick(QUIPS.oops));
      return;
    } else if (t.enemyDamage >= 50) {
      this.r.comment(pick(COMMENTARY.big), '#ffd24d');
    } else if (t.enemyDamage > 0) {
      this.r.comment(pick(COMMENTARY.good));
    } else if (t.weapon !== WeaponId.Teleport && t.weapon !== WeaponId.Burrow) {
      this.r.comment(pick(COMMENTARY.miss), '#c8cbe0');
      if (shooterAlive) this.say(t.mole, pick(QUIPS.miss));
      return;
    }
    if (shooterAlive && t.enemyDamage > 0) {
      setTimeout(() => {
        if (!this.disposed && this.state.moles[t.mole]?.alive) this.say(t.mole, pick(QUIPS.gloat));
      }, 700);
    }
  }

  /** Shows which weapon the CPU (or a rival) picked, so the choice is never hidden. */
  private announceWeapon(team: number, mole: number, weapon: WeaponId): void {
    if (weapon === WeaponId.Skip) return;
    const spec = WEAPONS[weapon];
    if (!spec) return;
    this.r.comment(
      fill(pick(COMMENTARY.cpuWeapon), { name: this.names[mole] ?? 'Mole', weapon: spec.name }),
      teamColor(team),
    );
  }

  private liveState(): GameState {
    return this.runner?.state ?? this.planner?.state ?? this.state;
  }

  private update(dt: number): void {
    this.cameraInput();
    if (this.input?.wasPressed('Escape')) this.opts.onPause?.();
    switch (this.mode) {
      case 'planning':
        this.updatePlanning(dt);
        break;
      case 'animating':
        this.updateAnimating(dt);
        break;
      case 'waiting':
        if (this.timeoutClaimable && this.input?.wasPressed('KeyC')) void this.claimTimeout();
        break;
      default:
        break;
    }
    this.updateCamera();
  }

  private cameraInput(): void {
    const input = this.input;
    if (!input) return;
    const drag = input.takeDrag();
    if (drag.x !== 0 || drag.y !== 0) this.r.camera.pan(drag.x, drag.y);
    const wheel = input.takeWheel();
    if (wheel !== 0) this.r.camera.zoomAt(Math.exp(-wheel * 0.0015), input.pointer);
  }

  private updateCamera(): void {
    const s = this.liveState();
    const proj = this.runner?.world.projectiles.find((p) => p.alive);
    if (proj) {
      this.r.camera.follow({ x: subToPx(proj.x), y: subToPx(proj.y) });
      return;
    }
    const flying = s.moles.find((m) => m.alive && !m.grounded);
    const m = flying ?? s.moles[s.activeMole];
    if (m) this.r.camera.follow({ x: subToPx(m.x), y: subToPx(m.y) - 30 });
  }

  // ------------------------------------------------------------------ turns

  private teamLabel(team: number): string {
    return this.teams[team]?.name ?? `Team ${team + 1}`;
  }

  private beginTurn(): void {
    if (this.disposed) return;
    const s = this.state;
    if (s.status !== MatchStatus.Active) {
      this.finish();
      return;
    }
    const team = s.currentTeam;
    const mole = this.names[s.activeMole] ?? 'Mole';
    if (!this.backend) {
      // Attract mode: CPU plays both sides after a short beat.
      this.mode = 'waiting';
      const epoch = this.epoch;
      setTimeout(() => {
        if (epoch !== this.epoch || this.disposed) return;
        const action = chooseCpuAction(cloneState(this.state));
        this.announceWeapon(team, s.activeMole, action.weapon);
        this.startRunner(action, false);
      }, 900);
      return;
    }
    if (this.localTeams.includes(team)) {
      this.planner = new MovePlanner(cloneState(s), this.sink);
      const ammo = s.teams[team]?.ammo ?? [];
      const preferred = this.perTeamWeapon[team] ?? WeaponId.Bazooka;
      this.weapon = (ammo[preferred] ?? 0) > 0 ? preferred : WeaponId.Bazooka;
      this.angle = this.perTeamAngle[team] ?? 30;
      this.charge = null;
      this.target = null;
      this.timer = TURN_SECONDS;
      this.lastTick = TURN_SECONDS;
      this.showArrow = true;
      this.panelOpen = false;
      this.status = null;
      this.mode = 'planning';
      this.barPulse = 1.5;
      this.hurrySaid = false;
      this.r.camera.releaseManual();
      this.r.announce(`${this.teamLabel(team)}: ${mole}`, teamColor(team));
      this.r.sfx.play('turn');
      this.say(s.activeMole, pick(QUIPS.turnStart), false, 4.5);
      return;
    }
    this.mode = 'waiting';
    this.timer = null;
    this.status = `${this.teamLabel(team)} is thinking…`;
    this.r.announce(`${this.teamLabel(team)}: ${mole}`, teamColor(team));
    if (this.isCpuTeam(team)) this.say(s.activeMole, pick(QUIPS.cpuStart));
    this.schedulePoll(POLL_MS);
  }

  private schedulePoll(ms: number): void {
    if (this.pollHandle) clearTimeout(this.pollHandle);
    const epoch = this.epoch;
    this.pollHandle = setTimeout(() => {
      if (epoch === this.epoch) void this.poll();
    }, ms);
  }

  /** Remote duel: fetch the opponent's turns as they land on chain. */
  private async poll(): Promise<void> {
    const backend = this.backend;
    if (!backend || this.mode !== 'waiting' || this.disposed) return;
    const epoch = this.epoch;
    try {
      const turns = await backend.getTurns(this.matchId, this.state.turn);
      if (epoch !== this.epoch) return;
      if (turns.length > 0) {
        this.queue.push(...turns);
        this.status = null;
        this.timeoutClaimable = false;
        this.nextQueued();
        return;
      }
      const view = await backend.getMatch(this.matchId);
      if (epoch !== this.epoch) return;
      this.summary = view.summary;
      if (view.summary.phase === 'finished' || view.summary.phase === 'cancelled') {
        if (view.state) this.state = view.state;
        this.state.status = MatchStatus.Finished;
        this.state.winner = view.summary.winner;
        this.finish();
        return;
      }
      const timeout = backend.turnTimeout;
      if (timeout !== undefined && backend.claimTimeout) {
        const idle = Date.now() / 1000 - view.summary.lastActionAt;
        this.timeoutClaimable = idle > timeout;
        this.status = this.timeoutClaimable
          ? `${this.teamLabel(this.state.currentTeam)} timed out. Press C to claim the win.`
          : `${this.teamLabel(this.state.currentTeam)} is thinking… (${Math.max(0, Math.ceil(timeout - idle))}s to timeout)`;
      }
    } catch (e) {
      this.status = `Connection problem: ${errorText(e)}`;
    }
    this.schedulePoll(POLL_MS);
  }

  private async claimTimeout(): Promise<void> {
    const backend = this.backend;
    if (!backend?.claimTimeout) return;
    this.timeoutClaimable = false;
    this.status = 'Claiming the win…';
    try {
      await backend.claimTimeout(this.matchId);
      this.schedulePoll(0);
    } catch (e) {
      this.toast(errorText(e), 'error');
      this.schedulePoll(POLL_MS);
    }
  }

  // ------------------------------------------------------------------ planning

  private updatePlanning(dt: number): void {
    const planner = this.planner;
    const input = this.input;
    if (!planner) return;
    const s = planner.state;
    const team = s.currentTeam;
    const ammo = s.teams[team]?.ammo ?? [];
    const spec = WEAPONS[this.weapon];

    // Timer
    if (this.timer !== null) {
      this.timer -= dt;
      const whole = Math.ceil(this.timer);
      if (whole < this.lastTick && whole <= 5 && whole > 0) this.r.sfx.play('tick');
      if (whole <= 10 && !this.hurrySaid) {
        this.hurrySaid = true;
        const foe = s.moles.findIndex((m) => m.alive && m.team !== team);
        if (foe >= 0) this.say(foe, pick(QUIPS.hurry));
      }
      this.lastTick = whole;
      if (this.timer <= 0) {
        this.timer = 0;
        if (this.charge !== null) this.fire();
        else this.commitPass('Time is up!');
        return;
      }
    }

    // Movement simulation (same cadence rules as replay).
    this.stepMovement(planner, dt);
    if (planner.turnLost) {
      this.commitPass('Ouch! That fall ended your turn.');
      return;
    }

    if (!input) return;
    const busy = planner.busy;
    if (!busy && this.charge === null) {
      const left = input.isHeld('ArrowLeft');
      const right = input.isHeld('ArrowRight');
      if (left !== right) {
        this.showArrow = false;
        if (this.walkWait <= 0 && planner.push(left ? MoveKind.WalkLeft : MoveKind.WalkRight)) {
          this.walkWait = 0;
        }
      }
      if (input.wasPressed('Enter') && planner.push(MoveKind.Jump)) this.showArrow = false;
      if (input.wasPressed('Backspace') && planner.push(MoveKind.Backflip)) this.showArrow = false;
    }
    if (input.isHeld('ArrowUp')) this.angle = Math.min(90, this.angle + AIM_SPEED * dt);
    if (input.isHeld('ArrowDown')) this.angle = Math.max(-90, this.angle - AIM_SPEED * dt);
    for (let k = 1; k <= 5; k += 1) {
      if (input.wasPressed(`Digit${k}`)) {
        this.fuse = k;
        this.r.sfx.play('select');
      }
    }
    if (input.wasPressed('Tab') || input.wasPressed('KeyW')) this.togglePanel();
    this.barPulse = Math.max(0, this.barPulse - dt);
    if (this.charge === null) {
      if (input.wasPressed('KeyQ')) this.cycleWeapon(-1, ammo);
      if (input.wasPressed('KeyE')) this.cycleWeapon(1, ammo);
      for (let k = 0; k < WEAPONS.length; k += 1) {
        if (!input.wasPressed(`F${String(k + 1)}`)) continue;
        const spec = WEAPONS[k];
        if (!spec) continue;
        if ((ammo[k] ?? 0) > 0) this.selectWeapon(spec.id);
        else this.toast(`Out of ${spec.name}!`, 'error');
      }
    }

    // Mouse: weapon bar, weapon panel, targets.
    const layout = this.r.weaponPanelLayout;
    const hit = this.panelOpen
      ? hitTestWeaponPanel(layout, input.pointer.x, input.pointer.y)
      : null;
    this.hover = typeof hit === 'number' ? hit : null;
    this.barHover = this.panelOpen ? null : this.r.weaponBarHit(input.pointer.x, input.pointer.y);
    for (const c of input.takeClicks()) {
      if (c.button === 2) {
        this.togglePanel();
        continue;
      }
      const bar = this.panelOpen ? null : this.r.weaponBarHit(c.x, c.y);
      if (bar !== null) {
        if ((ammo[bar] ?? 0) > 0) this.selectWeapon(bar);
        else this.toast(`Out of ${WEAPONS[bar]?.name ?? 'that'}!`, 'error');
        continue;
      }
      if (this.panelOpen) {
        const h = hitTestWeaponPanel(layout, c.x, c.y);
        if (typeof h === 'number') {
          if ((ammo[h] ?? 0) > 0) this.selectWeapon(h);
          continue;
        }
        if (h === 'panel') continue;
        this.panelOpen = false;
        continue;
      }
      if (spec?.aim === 'target' && c.button === 0) {
        const cell = this.r.screenToCell(c);
        this.target = {
          x: Math.max(0, Math.min(W - 1, cell.x)),
          y: Math.max(0, Math.min(H - 1, cell.y)),
        };
        this.fire();
        return;
      }
    }

    // Fire control.
    if (!spec || busy) return;
    if (spec.aim === 'angle-power' || spec.aim === 'angle-power-fuse') {
      if (input.wasPressed('Space') && this.charge === null) {
        this.charge = 0;
        this.showArrow = false;
      }
      if (this.charge !== null) {
        this.charge = Math.min(1, this.charge + dt / CHARGE_SECONDS);
        if (this.charge >= 1 || !input.isHeld('Space')) this.fire();
      }
    } else if (input.wasPressed('Space')) {
      if (spec.aim === 'target') this.toast('Click on the battlefield to choose a target.');
      else this.fire();
    }
  }

  private stepMovement(planner: MovePlanner, dt: number): void {
    this.walkWait -= dt;
    const m = planner.state.moles[planner.state.activeMole];
    if (!m) return;
    if (m.alive && !m.grounded) {
      this.acc += dt * TICKS_PER_SECOND;
      let n = 0;
      while (this.acc >= 1 && n < 10 && planner.busy) {
        planner.step();
        this.acc -= 1;
        n += 1;
      }
      return;
    }
    this.acc = 0;
    if (planner.busy && this.walkWait <= 0) {
      planner.step();
      this.walkWait = WALK_INTERVAL;
      this.r.sfx.play('walk');
    }
  }

  private togglePanel(): void {
    this.panelOpen = !this.panelOpen;
    this.r.sfx.play('select');
  }

  private cycleWeapon(dir: 1 | -1, ammo: readonly number[]): void {
    const n = WEAPONS.length;
    for (let k = 1; k <= n; k += 1) {
      const id = (((this.weapon + dir * k) % n) + n) % n;
      const spec = WEAPONS[id];
      if (spec && (ammo[id] ?? 0) > 0) {
        this.selectWeapon(spec.id);
        return;
      }
    }
  }

  private selectWeapon(id: WeaponId): void {
    if (id !== this.weapon) {
      const spec = WEAPONS[id];
      if (spec)
        this.r.caption(spec.name.toUpperCase(), this.moleHeadX(), this.moleHeadY(), '#9fe0ff');
    }
    this.weapon = id;
    this.panelOpen = false;
    this.charge = null;
    this.target = null;
    this.r.sfx.play('select');
    const spec = WEAPONS[id];
    if (spec?.aim === 'target')
      this.toast(`${spec.name}: click on the battlefield to choose a target.`);
  }

  private moleHeadX(): number {
    const s = this.liveState();
    return subToPx(s.moles[s.activeMole]?.x ?? 0);
  }

  private moleHeadY(): number {
    const s = this.liveState();
    return subToPx(s.moles[s.activeMole]?.y ?? 0) - 40;
  }

  private fire(): void {
    const planner = this.planner;
    if (!planner) return;
    const s = planner.state;
    const mole = s.moles[s.activeMole];
    const spec = WEAPONS[this.weapon];
    if (!mole || !spec) return;
    const power =
      spec.aim === 'angle-power' || spec.aim === 'angle-power-fuse'
        ? Math.round((this.charge ?? 0) * 100)
        : 100;
    const action: TurnAction = {
      moves: planner.moves,
      weapon: this.weapon,
      facing: mole.facing,
      aim: Math.round(this.angle),
      power: Math.max(0, Math.min(100, power)),
      fuse: this.fuse,
      targetX: this.target?.x ?? 0,
      targetY: this.target?.y ?? 0,
    };
    this.perTeamWeapon[s.currentTeam] = this.weapon;
    this.perTeamAngle[s.currentTeam] = this.angle;
    this.commit(action);
  }

  private commitPass(message: string): void {
    const planner = this.planner;
    if (!planner) return;
    this.toast(message);
    this.napping = planner.state.activeMole;
    this.say(planner.state.activeMole, pick(QUIPS.pass));
    const mole = planner.state.moles[planner.state.activeMole];
    this.commit({
      moves: planner.moves,
      weapon: WeaponId.Skip,
      facing: mole?.facing ?? 1,
      aim: 0,
      power: 0,
      fuse: 3,
      targetX: 0,
      targetY: 0,
    });
  }

  // ------------------------------------------------------------------ commit

  private commit(action: TurnAction): void {
    const backend = this.backend;
    if (!backend) return;
    const reason = validateAction(this.state, action);
    if (reason) {
      this.toast(`Can't do that: ${reason}`, 'error');
      this.charge = null;
      return;
    }
    const before = cloneState(this.state);
    const epoch = ++this.epoch;
    this.planner = null;
    this.timer = null;
    this.charge = null;
    this.panelOpen = false;
    this.target = null;
    const remote = backend.kind === 'starknet';
    if (remote) this.status = 'Sending your turn to Starknet…';
    const pending = backend.playTurn(this.matchId, action);
    this.startRunner(action, true, async () => {
      // Own turn finished animating: reconcile with the backend.
      let played: readonly PlayedTurn[];
      try {
        if (remote) this.status = 'Waiting for confirmation…';
        this.mode = 'committing';
        played = await pending;
      } catch (e) {
        if (epoch !== this.epoch) return;
        this.state = before;
        this.status = null;
        this.toast(`Turn rejected: ${errorText(e)}`, 'error');
        this.beginTurn();
        return;
      }
      if (epoch !== this.epoch) return;
      this.status = null;
      const [mine, ...rest] = played;
      if (!mine || !sameAction(mine.action, action)) {
        this.toast('Recorded turn differs from the local one; resyncing.', 'error');
        await this.resync();
        return;
      }
      this.queue.push(...rest);
      this.nextQueued();
    });
    void pending.catch(() => undefined);
  }

  private nextQueued(): void {
    const next = this.queue.shift();
    if (!next) {
      void this.afterTurns();
      return;
    }
    if (next.turn !== this.state.turn) {
      // Already applied (e.g. after a resync).
      this.nextQueued();
      return;
    }
    const team = next.team;
    const expected = prepareReplay(this.state, next);
    if (
      expected &&
      JSON.stringify(encodeTurnAction(expected)) !== JSON.stringify(encodeTurnAction(next.action))
    ) {
      console.warn('CPU action differs from local AI; replaying the recorded one', next);
    }
    this.r.announce(`${this.teamLabel(team)}: ${this.names[next.mole] ?? 'Mole'}`, teamColor(team));
    this.announceWeapon(team, next.mole, next.action.weapon);
    this.startRunner(next.action, false, () => {
      this.nextQueued();
    });
  }

  private async afterTurns(): Promise<void> {
    const backend = this.backend;
    if (backend?.kind === 'starknet') {
      const epoch = this.epoch;
      try {
        const view = await backend.getMatch(this.matchId);
        if (epoch !== this.epoch) return;
        this.summary = view.summary;
        if (
          view.state &&
          JSON.stringify(digestOf(view.state)) === JSON.stringify(digestOf(this.state))
        ) {
          this.toast('Turn verified against on-chain state ✓', 'success');
        } else if (view.state) {
          this.toast('Local replay diverged from chain; resynced.', 'error');
          this.state = view.state;
        }
      } catch (e) {
        this.toast(`Could not verify: ${errorText(e)}`, 'error');
      }
    }
    this.beginTurn();
  }

  private async resync(): Promise<void> {
    if (!this.backend) return;
    const view = await this.backend.getMatch(this.matchId);
    if (view.state) this.state = view.state;
    this.summary = view.summary;
    this.beginTurn();
  }

  // ------------------------------------------------------------------ animation

  private onRunnerDone: (() => void | Promise<void>) | null = null;

  private startRunner(action: TurnAction, fast: boolean, done?: () => void | Promise<void>): void {
    this.tally = {
      team: this.state.currentTeam,
      mole: this.state.activeMole,
      weapon: action.weapon,
      enemyDamage: 0,
      friendlyDamage: 0,
      deaths: [],
      drowned: [],
      hurt: new Map(),
    };
    const runner = new TurnRunner(this.state, action, { onEvent: this.sink });
    this.runner = runner;
    this.fastForward = fast;
    if (fast) {
      this.suppress = true;
      while (runner.phase === 'move') runner.step();
      this.suppress = false;
    }
    this.acc = 0;
    this.walkWait = 0;
    this.phaseWait = fast ? 0.05 : 0.25;
    this.mode = 'animating';
    this.onRunnerDone = done ?? (() => this.afterTurns());
  }

  private updateAnimating(dt: number): void {
    const runner = this.runner;
    if (!runner) return;
    this.input?.takeClicks(); // clicks are ignored while animating
    // `step()` mutates the phase, which control-flow narrowing cannot see.
    const phase = (): TurnRunner['phase'] => runner.phase;
    switch (runner.phase) {
      case 'move': {
        const m = runner.state.moles[runner.state.activeMole];
        if (m && m.alive && !m.grounded) {
          this.acc += dt * TICKS_PER_SECOND;
          let n = 0;
          while (this.acc >= 1 && n < 10 && phase() === 'move') {
            runner.step();
            this.acc -= 1;
            n += 1;
          }
        } else {
          this.walkWait -= dt;
          if (this.walkWait <= 0) {
            runner.step();
            this.walkWait = WALK_INTERVAL;
          }
        }
        return;
      }
      case 'fire':
        this.phaseWait -= dt;
        if (this.phaseWait <= 0) {
          runner.step();
          this.acc = 0;
        }
        return;
      case 'settle': {
        this.acc += dt * TICKS_PER_SECOND;
        let n = 0;
        // When nothing is in flight, settle faster.
        const fast = runner.world.projectiles.length === 0 ? 4 : 1;
        while (this.acc >= 1 / fast && n < 40 && phase() === 'settle') {
          runner.step();
          this.acc -= 1 / fast;
          n += 1;
        }
        if (phase() !== 'settle') this.phaseWait = 0.7;
        return;
      }
      case 'end':
        this.phaseWait -= dt;
        if (this.phaseWait <= 0 && !this.r.particles.items.some((p) => p.kind === 'fire'))
          runner.step();
        return;
      case 'done': {
        this.runner = null;
        this.commentate();
        const cb = this.onRunnerDone;
        this.onRunnerDone = null;
        if (this.state.status !== MatchStatus.Active && this.queue.length === 0 && !this.backend) {
          this.finish();
          return;
        }
        void cb?.();
        return;
      }
    }
  }

  // ------------------------------------------------------------------ end

  private finish(): void {
    if (this.mode === 'over') return;
    this.mode = 'over';
    this.planner = null;
    this.timer = null;
    this.status = null;
    const w = this.state.winner;
    const text =
      w === 2
        ? 'Stalemate!'
        : w === 0 || w === 1
          ? `${this.teamLabel(w)} win the brawl!`
          : 'Match over';
    this.r.announce(text, w === 0 || w === 1 ? teamColor(w) : '#ffffff');
    if (this.localTeams.includes(w) || !this.backend) this.r.sfx.play('victory');
    if (w === 0 || w === 1) {
      this.celebrate = w;
      this.r.celebrate([teamColor(w), '#ffd24d', '#ffffff', '#7dff7d']);
      const winner = this.state.moles.findIndex((m) => m.alive && m.team === w);
      if (winner >= 0) this.say(winner, pick(QUIPS.victory), true);
    }
    const result: MatchResult = {
      state: this.state,
      summary: this.summary,
      winner: w,
      localTeams: this.localTeams,
      scores: [computeScore(this.state, 0), computeScore(this.state, 1)],
    };
    const epoch = this.epoch;
    setTimeout(() => {
      if (epoch === this.epoch && !this.disposed) this.opts.onFinished?.(result);
    }, 3200);
  }

  private toast(message: string, kind: 'info' | 'error' | 'success' = 'info'): void {
    this.opts.onToast?.(message, kind);
  }

  // ------------------------------------------------------------------ scene

  private scene(): Scene {
    const s = this.liveState();
    const runner = this.runner;
    let aim: Scene['aim'] = null;
    let active: number | null = null;
    if (this.mode === 'planning') {
      active = s.activeMole;
      const m = s.moles[s.activeMole];
      aim = {
        weapon: this.weapon,
        angle: this.angle,
        facing: m?.facing ?? 1,
        charge: this.charge,
        fuse: this.fuse,
      };
    } else if (
      runner &&
      (runner.phase === 'move' || runner.phase === 'fire') &&
      !this.fastForward
    ) {
      active = s.activeMole;
      aim = {
        weapon: runner.action.weapon,
        angle: runner.action.aim,
        facing: runner.action.facing,
        charge: null,
        fuse: runner.action.fuse,
      };
    } else if (this.mode === 'waiting') {
      active = s.activeMole;
    }
    const targetPx = this.target
      ? { x: this.target.x * CELL_PX + CELL_PX / 2, y: this.target.y * CELL_PX }
      : null;
    return {
      state: s,
      projectiles: runner?.world.projectiles ?? [],
      teams: this.teams,
      moleNames: this.names,
      activeMole: active,
      showArrow: this.showArrow || this.mode === 'waiting',
      moving: (this.planner?.busy ?? false) || runner?.phase === 'move',
      aim,
      target: targetPx,
      timer: this.mode === 'planning' ? this.timer : null,
      status: this.status,
      weaponPanel: this.panelOpen
        ? { ammo: s.teams[s.currentTeam]?.ammo ?? [], selected: this.weapon, hover: this.hover }
        : null,
      weaponBar:
        this.mode === 'planning'
          ? {
              ammo: s.teams[s.currentTeam]?.ammo ?? [],
              selected: this.weapon,
              hover: this.barHover,
              pulse: Math.min(1, this.barPulse),
            }
          : null,
      moods: this.moods(s),
      celebrate: this.celebrate,
    };
  }

  private moods(s: GameState): (MoleMood | undefined)[] {
    const out: (MoleMood | undefined)[] = [];
    s.moles.forEach((_m, i) => {
      if (i === this.napping) out[i] = 'sleep';
      else if (
        this.mode === 'planning' &&
        i === s.activeMole &&
        this.timer !== null &&
        this.timer < 10
      )
        out[i] = 'scared';
      else if (this.charge !== null && i === s.activeMole) out[i] = 'angry';
      else out[i] = undefined;
    });
    return out;
  }
}

function digestOf(s: GameState): unknown {
  const d = stateDigest(s);
  return JSON.parse(
    JSON.stringify(d, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)),
  ) as unknown;
}

function hashKey(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function errorText(e: unknown): string {
  if (e instanceof Error) {
    const m = /Failure reason: ([^\n]+)|'([^']{3,40})'/.exec(e.message);
    const short = m?.[1] ?? m?.[2];
    return short ?? e.message.split('\n')[0] ?? 'unknown error';
  }
  return String(e);
}
