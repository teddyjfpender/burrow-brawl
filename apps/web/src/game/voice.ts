/** A voice bank: how a team's moles sound when they speak. */
export interface VoiceBank {
  readonly id: string;
  readonly label: string;
  readonly pitch: number;
  readonly rate: number;
}

const SQUEAKY: VoiceBank = { id: 'squeaky', label: 'Squeaky', pitch: 2, rate: 1.25 };

export const VOICE_BANKS: readonly VoiceBank[] = [
  SQUEAKY,
  { id: 'grumpy', label: 'Grumpy Old Mole', pitch: 0.3, rate: 0.9 },
  { id: 'posh', label: 'Terribly Posh', pitch: 1.1, rate: 0.85 },
  { id: 'robot', label: 'Robo-Mole', pitch: 0.1, rate: 1.35 },
  { id: 'hyper', label: 'Over-Caffeinated', pitch: 1.6, rate: 1.7 },
  { id: 'silent', label: 'Silent Type', pitch: 1, rate: 1 },
];

export function voiceBank(id: string): VoiceBank {
  return VOICE_BANKS.find((v) => v.id === id) ?? SQUEAKY;
}

/**
 * Says lines out loud with the browser's speech synthesiser, using pitch and
 * rate for character. Rate-limited so the moles don't talk over each other.
 */
export class Voices {
  enabled = true;
  volume = 0.8;
  private last = 0;

  speak(text: string, bankId: string, priority = false): void {
    const synth = (globalThis as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
    if (!this.enabled || !synth) return;
    const bank = voiceBank(bankId);
    if (bank.id === 'silent') return;
    const now = performance.now();
    if (!priority && now - this.last < 1200) return;
    this.last = now;
    if (priority) synth.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/[*_]/g, ''));
    u.pitch = bank.pitch;
    u.rate = bank.rate;
    u.volume = this.volume;
    synth.speak(u);
  }
}
