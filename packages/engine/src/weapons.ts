/** Weapon identifiers. Numeric values are part of the on-chain ABI. */
export enum WeaponId {
  Bazooka = 0,
  Grenade = 1,
  Cluster = 2,
  Shotgun = 3,
  Dynamite = 4,
  AirStrike = 5,
  Whack = 6,
  Burrow = 7,
  Teleport = 8,
  Skip = 9,
}

export const WEAPON_COUNT = 10;
/** Ammo value meaning "unlimited". */
export const INFINITE_AMMO = 255;

export type WeaponKind = 'impact' | 'bouncer' | 'hitscan' | 'strike' | 'melee' | 'dig' | 'utility';

/** Which aiming inputs a weapon needs; drives the client UI. */
export type AimMode = 'angle-power' | 'angle-power-fuse' | 'angle' | 'drop' | 'target' | 'none';

export interface Blast {
  readonly radius: number;
  readonly damage: number;
  readonly force: number;
}

export interface WeaponSpec {
  readonly id: WeaponId;
  readonly name: string;
  readonly kind: WeaponKind;
  readonly aim: AimMode;
  readonly blast: Blast | null;
  readonly windAffected: boolean;
  readonly defaultAmmo: number;
  readonly description: string;
}

export const BOMBLET_BLAST: Blast = { radius: 3, damage: 20, force: 5000 };

export const WEAPONS: readonly WeaponSpec[] = Object.freeze([
  {
    id: WeaponId.Bazooka,
    name: 'Bazooka',
    kind: 'impact',
    aim: 'angle-power',
    blast: { radius: 5, damage: 45, force: 9000 },
    windAffected: true,
    defaultAmmo: INFINITE_AMMO,
    description: 'Explodes on contact. Mind the wind.',
  },
  {
    id: WeaponId.Grenade,
    name: 'Grenade',
    kind: 'bouncer',
    aim: 'angle-power-fuse',
    blast: { radius: 5, damage: 45, force: 9000 },
    windAffected: false,
    defaultAmmo: INFINITE_AMMO,
    description: 'Bounces about until its fuse runs out.',
  },
  {
    id: WeaponId.Cluster,
    name: 'Cluster Bomb',
    kind: 'bouncer',
    aim: 'angle-power-fuse',
    blast: { radius: 3, damage: 20, force: 6000 },
    windAffected: false,
    defaultAmmo: 3,
    description: 'Bursts into five bomblets.',
  },
  {
    id: WeaponId.Shotgun,
    name: 'Shotgun',
    kind: 'hitscan',
    aim: 'angle',
    blast: { radius: 2, damage: 25, force: 7000 },
    windAffected: false,
    defaultAmmo: INFINITE_AMMO,
    description: 'Instant, straight shot.',
  },
  {
    id: WeaponId.Dynamite,
    name: 'Dynamite',
    kind: 'bouncer',
    aim: 'drop',
    blast: { radius: 9, damage: 70, force: 14000 },
    windAffected: false,
    defaultAmmo: 2,
    description: 'Light it, drop it, run.',
  },
  {
    id: WeaponId.AirStrike,
    name: 'Air Strike',
    kind: 'strike',
    aim: 'target',
    blast: { radius: 4, damage: 30, force: 7000 },
    windAffected: false,
    defaultAmmo: 1,
    description: 'Five missiles rain on the target column.',
  },
  {
    id: WeaponId.Whack,
    name: 'Shovel Whack',
    kind: 'melee',
    aim: 'angle',
    blast: null,
    windAffected: false,
    defaultAmmo: INFINITE_AMMO,
    description: 'Swing the shovel. Sends the victim flying along your aim.',
  },
  {
    id: WeaponId.Burrow,
    name: 'Burrow',
    kind: 'dig',
    aim: 'none',
    blast: null,
    windAffected: false,
    defaultAmmo: 3,
    description: 'Dig a tunnel straight ahead.',
  },
  {
    id: WeaponId.Teleport,
    name: 'Teleport',
    kind: 'utility',
    aim: 'target',
    blast: null,
    windAffected: false,
    defaultAmmo: 2,
    description: 'Blink to any open spot.',
  },
  {
    id: WeaponId.Skip,
    name: 'Pass Turn',
    kind: 'utility',
    aim: 'none',
    blast: null,
    windAffected: false,
    defaultAmmo: INFINITE_AMMO,
    description: 'Pass the turn.',
  },
] satisfies WeaponSpec[]);

export function weaponSpec(id: WeaponId): WeaponSpec {
  const spec = WEAPONS[id];
  if (!spec) throw new RangeError(`unknown weapon ${String(id)}`);
  return spec;
}

export function defaultAmmo(): number[] {
  return WEAPONS.map((w) => w.defaultAmmo);
}

/** Whack constants (ENGINE_SPEC §7). */
export const WHACK_DAMAGE = 30;
export const WHACK_FORCE = 12000;
/** Burrow constants (ENGINE_SPEC §7). */
export const BURROW_LENGTH = 14;
export const BURROW_DAMAGE = 20;
export const BURROW_PUSH_VX = 6000;
export const BURROW_PUSH_VY = 4000;
export const DYNAMITE_FUSE_SECONDS = 5;
export const DYNAMITE_VX = 800;
export const AIRSTRIKE_MISSILES = 5;
export const AIRSTRIKE_VX = 400;
export const AIRSTRIKE_VY = 3000;
export const SHOTGUN_RANGE = 200;
export const BOMBLET_VX: readonly number[] = [-4000, -2000, 0, 2000, 4000];
