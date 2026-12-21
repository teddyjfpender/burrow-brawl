/** Inline SVG of the title-screen mascot: a helmeted mole with a bazooka. */
export function mascotSvg(): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const tpl = document.createElement('template');
  tpl.innerHTML = `<svg xmlns="${NS}" viewBox="0 0 120 120" class="mascot" aria-hidden="true">
  <ellipse cx="60" cy="112" rx="34" ry="6" fill="rgba(0,0,0,0.35)"/>
  <g class="mascot-body">
    <path d="M30 108 Q24 60 58 44 Q92 40 92 80 Q92 108 70 110 Z" fill="#6e4b37" stroke="#2b1a10" stroke-width="3"/>
    <path d="M44 100 Q44 76 60 72 Q76 74 76 100 Z" fill="#c79a78"/>
    <ellipse cx="92" cy="56" rx="14" ry="9" fill="#f49ab4" stroke="#2b1a10" stroke-width="3"/>
    <circle cx="103" cy="54" r="3" fill="#2b1a10"/>
    <circle cx="74" cy="48" r="7" fill="#fff" stroke="#2b1a10" stroke-width="2.5"/>
    <circle class="mascot-eye" cx="76" cy="48" r="3.2" fill="#111"/>
    <path d="M78 66 Q86 72 94 66" stroke="#2b1a10" stroke-width="3" fill="none" stroke-linecap="round"/>
    <path d="M36 50 Q56 22 86 38 L84 44 Q60 32 40 56 Z" fill="#3d7a2c" stroke="#1d3a14" stroke-width="3"/>
    <rect x="52" y="27" width="8" height="5" rx="1" fill="#ffd24d" transform="rotate(-18 56 30)"/>
    <path d="M38 52 Q30 56 34 64" stroke="#ff4d4d" stroke-width="5" fill="none" stroke-linecap="round"/>
    <g transform="rotate(-24 60 82)">
      <rect x="22" y="74" width="62" height="13" rx="4" fill="#4c5a3a" stroke="#1d2414" stroke-width="3"/>
      <rect x="80" y="72" width="10" height="17" rx="2" fill="#2e3624" stroke="#1d2414" stroke-width="3"/>
      <rect x="40" y="86" width="7" height="10" fill="#2e3624"/>
    </g>
    <path d="M84 94 Q96 92 98 100" stroke="#2b1a10" stroke-width="5" fill="none" stroke-linecap="round"/>
  </g>
</svg>`;
  const el = tpl.content.firstElementChild;
  if (!(el instanceof SVGSVGElement)) throw new Error('mascot');
  return el;
}

/** Joke tips for the title-screen ticker. */
export const TIPS = [
  'TIP: Moles cannot swim. This is not a bug. This is biology.',
  'TIP: Press Q and E to flick through weapons. Or F1–F10 if you have long fingers.',
  'TIP: The Shovel Whack is best enjoyed at point-blank range.',
  'TIP: Wind affects rockets, grenades and your hair. Mostly rockets.',
  'TIP: Dynamite has a five-second fuse. Run. Run like the wind. Not into the wind.',
  'TIP: Hitting your own team is technically still hitting someone.',
  'TIP: If the CPU says "beep boop", it is lying. It does not beep. It only boops.',
  'TIP: Teleporting into the sea is a valid tactical retreat.',
  'TIP: Grenades bounce. So does your dignity, after a miss.',
  'TIP: Air Strikes ignore cover. And manners.',
  'FACT: No real moles were harmed. Several digital ones were. Repeatedly.',
  'TIP: Hold Space longer for more power. Hold it too long and it fires anyway. Commitment!',
  'TIP: Right-click (or Tab) opens the full weapon locker.',
  "FACT: The CPU runs entirely on Starknet. It still can't aim on Easy.",
];
