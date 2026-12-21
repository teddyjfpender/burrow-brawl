import { WeaponId } from '@burrow-brawl/engine';

/** Everything the moles say. Original lines; cosmetic only. */
export const QUIPS = {
  turnStart: [
    'Right. Who wants some?',
    'Dig deep, lads!',
    'Time to make some holes.',
    'Nobody move. I have a plan.',
    "Stand back, I'm a professional.",
    "Let's get mucky!",
    'Prepare to be excavated!',
    'Fire in the hole. Literally.',
    'I was born for this. Underground.',
    'Smells like victory. Or worms.',
    'Hold my shovel.',
    "This one's for Grandma Mole!",
  ],
  cpuStart: [
    'Calculating... calculating...',
    'Beep boop. You are toast.',
    'Resistance is futile, fleshmole.',
    'My circuits say: duck.',
    'Initiating tunnel protocol.',
    'I have simulated this 14 million times.',
    'Downloading your demise... 99%.',
  ],
  hurt: [
    'Ow!',
    'My snout!',
    'Oof!',
    'That smarts!',
    'Not the face!',
    'Hey!',
    'Rude!',
    'Ouchie!',
    'Me whiskers!',
  ],
  bigHurt: [
    'I felt that in my whiskers!',
    'Somebody call a vet!',
    'Ouch, ouch, OUCH!',
    'I can see my house from here!',
    'Was that really necessary?!',
  ],
  death: [
    'Tell my burrow I loved it...',
    'Avenge meeee!',
    'Worth it.',
    "I see the light... it's a lamp.",
    'Bye-bye!',
    'I regret nothing!',
    'Not like this...',
  ],
  drown: ['Glub glub!', "Can't... swim...", 'Who put a lake here?!', "Moles can't SWIM!"],
  miss: [
    'Missed!',
    'I meant to do that.',
    'Practice shot!',
    'The wind did it!',
    'Warning shot!',
    'Rats.',
  ],
  oops: ['Oops.', 'Sorry, mate!', 'My bad!', "Friendly fire isn't.", 'That was... intentional.'],
  hurry: ['Any day now...', 'Tick tock!', 'Hurry up!', 'Some of us have tunnels to dig!'],
  victory: [
    'Champions of the underground!',
    'Victory smells like soil!',
    'Flawless. Mostly.',
    "Who's the mole now?!",
    'Dig it!',
  ],
  pass: ["I'll sit this one out.", 'Zzz...', 'Tea break!', 'Thinking about it...'],
  gloat: ['Ha! Have that!', 'Bullseye!', 'Get dug!', 'Textbook.', 'Did you see that?!', 'Boom!'],
} as const;

/** Weapon call-outs, shouted on firing. */
export const WEAPON_CALLS: Readonly<Record<WeaponId, readonly string[]>> = {
  [WeaponId.Bazooka]: ['Rocket away!', 'Special delivery!', 'Fire!'],
  [WeaponId.Grenade]: ['Catch!', 'Fetch!', 'Grenade!'],
  [WeaponId.Cluster]: ['Party favours!', 'Share and enjoy!'],
  [WeaponId.Shotgun]: ['Shotgun!', 'Say hello to my boomstick!', 'Pew!'],
  [WeaponId.Dynamite]: ['Fire in the hole!', 'Runnnn!', 'Tick... tick...'],
  [WeaponId.AirStrike]: ['Air support, now!', 'Bombs away!', 'Look up!'],
  [WeaponId.Whack]: ['Fore!', 'Shovel to the face!', 'BONK!'],
  [WeaponId.Burrow]: ['Dig dig dig!', 'Tunnel time!'],
  [WeaponId.Teleport]: ['Beam me down!', 'Now you see me...'],
  [WeaponId.Skip]: ["I'll sit this one out.", 'Tea break!'],
};

/** Turn summary lines for the commentary banner. `{name}` / `{team}` are filled in. */
export const COMMENTARY = {
  kill: [
    '{name} has been composted!',
    '{name} is pushing up daisies.',
    '{name} has left the burrow. Permanently.',
    '{name} bit the dust. Then the dust bit back.',
    'Farewell, {name}. You were... a mole.',
    '{name} has gone to the great tunnel in the sky.',
  ],
  drown: [
    "{name} went for a swim. Moles can't swim.",
    'Splash! {name} sleeps with the fishes.',
    '{name} has discovered water. Briefly.',
  ],
  multiKill: ['DOUBLE WHAMMY!', 'Two for the price of one!', 'MOLE-TI KILL!'],
  big: [
    "Now THAT'S landscaping!",
    'Spectacular! The neighbours will complain.',
    'Somebody call the council!',
    'Devastating!',
  ],
  good: ['Nice shot!', "Ooh, that's gotta sting.", 'Right on the snout!', 'Lovely stuff.'],
  miss: [
    'Not even close.',
    'The dirt is unharmed. Well, mostly.',
    'A warning shot. Presumably.',
    'Bold strategy, hitting nothing.',
    'The scenery took the worst of it.',
  ],
  oops: [
    'Friendly fire! Awkward.',
    '{team} attacked themselves. Bold strategy.',
    'Wrong team, chief!',
  ],
  pass: ['{name} is having a little nap.', '{name} skips. Riveting stuff.'],
  cpuWeapon: [
    '{name} grabs the {weapon}!',
    '{name} reaches for the {weapon}...',
    '{name} picks the {weapon}. Uh oh.',
  ],
} as const;

export function pick<T>(list: readonly T[]): T {
  const v = list[Math.floor(Math.random() * list.length)];
  if (v === undefined) throw new RangeError('empty list');
  return v;
}

export function fill(template: string, vars: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (_m, k: string) => vars[k] ?? '');
}

/** Silly random team and mole names for the team editor. */
export const FUNNY_TEAMS = [
  'The Dirt Bags',
  'Hole Patrol',
  'Clay Mores',
  'Molotov Cocktails',
  'The Underminers',
  'Soil Survivors',
  'Digging Divas',
  'Tunnel Visionaries',
  'Mud Slingers',
  'The Groundlings',
];
export const FUNNY_MOLES = [
  'Sir Digsalot',
  'Molly Holes',
  'Captain Snout',
  'Dirk Dirt',
  'Lord Loam',
  'Mole Gibson',
  'Shovelina',
  'Burrow Obama',
  'Tunnelius',
  'Clodhopper',
  'Whisker Biscuit',
  'Muddy Waters',
  'Count Digula',
  'Dug Lundgren',
  'Holey Moley',
  'Sod Stewart',
  'Earthquake Eddie',
  'Nosey Parker',
];
