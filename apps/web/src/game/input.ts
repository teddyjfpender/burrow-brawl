export interface PointerState {
  x: number;
  y: number;
  inside: boolean;
}

/**
 * Keyboard + mouse state for the game canvas: held keys, per-frame edges,
 * clicks, drags and wheel. Call {@link Input.endFrame} once per frame.
 */
export class Input {
  readonly pointer: PointerState = { x: 0, y: 0, inside: false };
  private readonly held = new Set<string>();
  private readonly pressed = new Set<string>();
  private readonly released = new Set<string>();
  private clicks: { x: number; y: number; button: number }[] = [];
  private wheel = 0;
  private drag: { x: number; y: number; moved: boolean } | null = null;
  dragDelta = { x: 0, y: 0 };
  enabled = true;
  private readonly cleanup: (() => void)[] = [];

  constructor(private readonly target: HTMLElement) {
    const on = <K extends keyof WindowEventMap>(
      el: Window,
      type: K,
      fn: (e: WindowEventMap[K]) => void,
    ): void => {
      el.addEventListener(type, fn);
      this.cleanup.push(() => {
        el.removeEventListener(type, fn);
      });
    };
    const onEl = <K extends keyof HTMLElementEventMap>(
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
    ): void => {
      target.addEventListener(type, fn);
      this.cleanup.push(() => {
        target.removeEventListener(type, fn);
      });
    };
    on(window, 'keydown', (e) => {
      if (!this.enabled || isTyping(e)) return;
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.held.add(e.code);
    });
    on(window, 'keyup', (e) => {
      this.held.delete(e.code);
      this.released.add(e.code);
    });
    on(window, 'blur', () => {
      for (const k of this.held) this.released.add(k);
      this.held.clear();
    });
    onEl('contextmenu', (e) => {
      e.preventDefault();
    });
    onEl('pointerdown', (e) => {
      if (!this.enabled) return;
      this.setPointer(e);
      if (e.button === 0) this.drag = { x: e.clientX, y: e.clientY, moved: false };
      else this.clicks.push({ x: this.pointer.x, y: this.pointer.y, button: e.button });
    });
    on(window, 'pointermove', (e) => {
      this.setPointer(e);
      if (this.drag) {
        const dx = e.clientX - this.drag.x;
        const dy = e.clientY - this.drag.y;
        if (this.drag.moved || Math.hypot(dx, dy) > 6) {
          this.drag.moved = true;
          this.dragDelta.x += dx;
          this.dragDelta.y += dy;
          this.drag.x = e.clientX;
          this.drag.y = e.clientY;
        }
      }
    });
    on(window, 'pointerup', (e) => {
      if (this.drag && !this.drag.moved && e.button === 0 && this.enabled) {
        this.setPointer(e);
        this.clicks.push({ x: this.pointer.x, y: this.pointer.y, button: 0 });
      }
      this.drag = null;
    });
    onEl('wheel', (e) => {
      e.preventDefault();
      this.wheel += e.deltaY;
    });
  }

  private setPointer(e: PointerEvent): void {
    const r = this.target.getBoundingClientRect();
    this.pointer.x = e.clientX - r.left;
    this.pointer.y = e.clientY - r.top;
    this.pointer.inside =
      this.pointer.x >= 0 &&
      this.pointer.y >= 0 &&
      this.pointer.x < r.width &&
      this.pointer.y < r.height;
  }

  isHeld(code: string): boolean {
    return this.enabled && this.held.has(code);
  }

  wasPressed(code: string): boolean {
    return this.enabled && this.pressed.has(code);
  }

  wasReleased(code: string): boolean {
    return this.released.has(code);
  }

  takeClicks(): { x: number; y: number; button: number }[] {
    const c = this.clicks;
    this.clicks = [];
    return c;
  }

  takeWheel(): number {
    const w = this.wheel;
    this.wheel = 0;
    return w;
  }

  takeDrag(): { x: number; y: number } {
    const d = this.dragDelta;
    this.dragDelta = { x: 0, y: 0 };
    return d;
  }

  endFrame(): void {
    this.pressed.clear();
    this.released.clear();
  }

  dispose(): void {
    for (const c of this.cleanup) c();
  }
}

const GAME_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Space',
  'Enter',
  'Backspace',
  'Tab',
  ...Array.from({ length: 10 }, (_, i) => `F${String(i + 1)}`),
]);

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target;
  return (
    t instanceof HTMLInputElement ||
    t instanceof HTMLTextAreaElement ||
    t instanceof HTMLSelectElement
  );
}
