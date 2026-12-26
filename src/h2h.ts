// The demos of the page: a toy H2H that says which side has power, where a note goes and what
// each light shows. The times below are the page's own, chosen to read well on a screen.
//
// Two sides: blue (host blue, reads MIDI IN) and red (host red, drives MIDI OUT, has the panic
// button and the TRS type switch).

export type Side = "blue" | "red";
export type Source = "blue" | "red" | "din";
export type Rgb = [number, number, number];
export type Route = { from: Source; note: number; hosts: Side[]; midiOut: boolean; link: boolean; lost?: string };

/** The colours of the lights, as the page draws them. */
export const COLORS = {
  boot: [255, 160, 0] as Rgb,
  usbOut: [255, 255, 0] as Rgb, // a note from this side's computer
  linkIn: [0, 255, 0] as Rgb, // a note from the other side
  dinIn: [255, 0, 255] as Rgb, // a note from MIDI IN
  panic: [255, 255, 255] as Rgb,
  hello: [0, 255, 255] as Rgb, // both sides found each other
};
const IDLE = 100; // the steady light
const BOOT_MS = 340;
const FLASH_MS = 110;
const PANIC_MS = 420;
const BREATH_MS = 2000;
const BLINK_MS = 150;
const HELLO_MS = 600;
const PARTY_MS = 4000;
// the hidden one: a tune, or the panic button pressed quickly many times
const TUNE = [60, 64, 67, 72, 67, 64, 60];
const PRESSES = 7;
const PRESS_WINDOW_MS = 2500;

const SIDES: Side[] = ["blue", "red"];

type Anim = { kind: "hello" | "party" | "type" | "breath"; start: number } | null;

// a colour round the wheel, full brightness; step in 0..1535, six steps of 256
function hue(step: number): Rgb {
  const x = step % 256;
  switch (Math.floor(step / 256)) {
    case 0: return [255, x, 0];
    case 1: return [255 - x, 255, 0];
    case 2: return [0, 255, x];
    case 3: return [0, 255 - x, 255];
    case 4: return [x, 0, 255];
    default: return [255, 0, 255 - x];
  }
}

export class H2H extends EventTarget {
  cables: 1 | 2 = 2;
  plugged: Record<Side, boolean> = { blue: true, red: true };
  trs: "a" | "b" = "a";
  private bootAt: Record<Side, number> = { blue: -1, red: -1 };
  private flashes: Record<Side, { c: Rgb; until: number }> = { blue: { c: [0, 0, 0], until: 0 }, red: { c: [0, 0, 0], until: 0 } };
  private anims: Record<Side, Anim> = { blue: null, red: null };
  private presses: number[] = [];
  private tunePos = 0;
  private timers: number[] = [];

  /** The sides start when the page says the cables are in. */
  start(now = performance.now()) {
    this.bootAt = { blue: -1, red: -1 };
    this.power(now);
  }
  stop() {
    this.bootAt = { blue: -1, red: -1 };
    this.anims = { blue: null, red: null };
    this.changed();
  }

  /** On "1 cable" either USB port powers both sides. */
  powered(s: Side) {
    return this.cables === 1 ? this.plugged.blue || this.plugged.red : this.plugged[s];
  }
  private running(s: Side, now: number) {
    return this.bootAt[s] >= 0 && now - this.bootAt[s] >= BOOT_MS;
  }

  setCables(n: 1 | 2) {
    if (n === this.cables) return;
    this.cables = n;
    this.power(performance.now());
  }
  setPlugged(s: Side, on: boolean) {
    if (this.plugged[s] === on) return;
    this.plugged[s] = on;
    this.power(performance.now());
  }
  setTrs(t: "a" | "b") {
    if (t === this.trs) return;
    this.trs = t;
    // the new type shows at once: white once for A, twice for B
    if (this.powered("red") && this.bootAt.red >= 0) this.anims.red = { kind: "type", start: performance.now() };
    this.changed();
  }

  private power(now: number) {
    const booted: Side[] = [];
    for (const s of SIDES) {
      if (this.powered(s) && this.bootAt[s] < 0) {
        this.bootAt[s] = now;
        this.anims[s] = null;
        booted.push(s);
      } else if (!this.powered(s)) {
        this.bootAt[s] = -1;
        this.anims[s] = null;
      }
    }
    for (const s of booted) {
      // red shows its TRS type as it starts; then, if the other side runs, both blink cyan twice
      if (s === "red") this.later(BOOT_MS, () => this.bootAt.red >= 0 && (this.anims.red = { kind: "type", start: performance.now() }));
      const helloAt = BOOT_MS + (s === "red" ? 2 * BLINK_MS * (this.trs === "a" ? 1 : 2) + 50 : 0);
      this.later(helloAt, () => {
        const other: Side = s === "blue" ? "red" : "blue";
        if (this.bootAt[s] < 0 || !this.running(other, performance.now())) return;
        const t = performance.now();
        this.anims[s] = { kind: "hello", start: t };
        this.anims[other] = { kind: "hello", start: t };
      });
    }
    this.changed();
  }

  private later(ms: number, f: () => void) {
    this.timers.push(window.setTimeout(() => { f(); this.changed(); }, ms));
  }
  private changed() {
    this.dispatchEvent(new Event("change"));
  }
  private flash(s: Side, c: Rgb, ms = FLASH_MS) {
    this.flashes[s] = { c, until: performance.now() + Math.max(ms, FLASH_MS) };
  }

  /** A note from a computer or from MIDI IN. Returns where it went. */
  send(from: Source, note: number): Route {
    const now = performance.now();
    const route: Route = { from, note, hosts: [], midiOut: false, link: false };
    const blue = this.running("blue", now), red = this.running("red", now);
    if (from === "blue") {
      if (!this.plugged.blue || !blue) return { ...route, lost: "host blue has no H2H to talk to" };
      this.flash("blue", COLORS.usbOut);
      if (red) {
        route.link = true;
        this.flash("red", COLORS.linkIn);
        if (this.plugged.red) route.hosts.push("red");
        route.midiOut = true;
      }
    } else if (from === "red") {
      if (!this.plugged.red || !red) return { ...route, lost: "host red has no H2H to talk to" };
      this.flash("red", COLORS.usbOut);
      route.midiOut = true;
      if (blue) {
        route.link = true;
        this.flash("blue", COLORS.linkIn);
        if (this.plugged.blue) route.hosts.push("blue");
      }
    } else {
      // MIDI IN arrives on the blue side and goes on to everyone
      if (!blue) return { ...route, lost: "the blue side has no power, so nothing reads MIDI IN" };
      this.flash("blue", COLORS.dinIn);
      if (this.plugged.blue) route.hosts.push("blue");
      if (red) {
        route.link = true;
        this.flash("red", COLORS.linkIn);
        if (this.plugged.red) route.hosts.push("red");
        route.midiOut = true;
      }
    }
    this.listen(note);
    this.changed();
    return route;
  }

  private listen(note: number) {
    this.tunePos = note === TUNE[this.tunePos] ? this.tunePos + 1 : note === TUNE[0] ? 1 : 0;
    if (this.tunePos === TUNE.length) {
      this.tunePos = 0;
      this.party();
    }
  }
  private party() {
    const t = performance.now();
    for (const s of SIDES) if (this.running(s, t)) this.anims[s] = { kind: "party", start: t };
  }

  /** The panic button, on the red side. Returns false when the red side has no power. */
  panic(): boolean {
    const now = performance.now();
    if (!this.running("red", now)) return false;
    this.flash("red", COLORS.panic, PANIC_MS);
    this.presses.push(now);
    this.presses = this.presses.slice(-PRESSES);
    if (this.presses.length === PRESSES && now - this.presses[0] < PRESS_WINDOW_MS) {
      this.presses = [];
      this.party();
    }
    this.changed();
    return true;
  }

  /** Play one state of the light by name, for the legend. */
  show(kind: "type" | "breath" | "usbOut" | "linkIn" | "dinIn" | "panic", side: Side) {
    const now = performance.now();
    if (!this.running(side, now)) return;
    if (kind === "usbOut" || kind === "linkIn" || kind === "dinIn") this.flash(side, COLORS[kind], 400);
    else if (kind === "panic") this.flash(side, COLORS.panic, PANIC_MS);
    else this.anims[side] = { kind, start: now };
    this.changed();
  }

  /** The light's colour now, 0..255. */
  color(s: Side, now = performance.now()): Rgb {
    if (this.bootAt[s] < 0) return [0, 0, 0];
    if (now - this.bootAt[s] < BOOT_MS) return COLORS.boot;
    const a = this.anims[s];
    if (a) {
      const t = now - a.start;
      const blink = (c: Rgb) => (Math.floor(t / BLINK_MS) % 2 === 0 ? c : ([0, 0, 0] as Rgb));
      if (a.kind === "hello" && t <= HELLO_MS) return blink(COLORS.hello);
      if (a.kind === "party" && t <= PARTY_MS) return hue(Math.floor(t * 3) % 1536);
      if (a.kind === "type" && t <= 2 * BLINK_MS * (this.trs === "a" ? 1 : 2)) return blink(COLORS.panic);
      if (a.kind === "breath" && t <= BREATH_MS * 2) return this.idle(s, now, true);
      this.anims[s] = null;
    }
    const f = this.flashes[s];
    if (now < f.until) return f.c;
    return this.idle(s, now);
  }

  // red for host red, blue for host blue: steady with a computer, breathing without one
  private idle(s: Side, now: number, breathe = !this.plugged[s]): Rgb {
    const c: Rgb = s === "red" ? [IDLE, 0, 0] : [0, 0, IDLE];
    if (!breathe) return c;
    const half = BREATH_MS / 2, t = now % BREATH_MS;
    const k = t < half ? t : BREATH_MS - t;
    const b = 8 + (247 * k * k) / (half * half);
    return [(c[0] * b) / 255, (c[1] * b) / 255, (c[2] * b) / 255];
  }

  /** True while any light changes on its own (breathing, a blink, a flash). */
  animating(now = performance.now()) {
    return SIDES.some(
      (s) =>
        this.bootAt[s] >= 0 &&
        (now - this.bootAt[s] < BOOT_MS + 50 || this.anims[s] !== null || now < this.flashes[s].until + 50 || !this.plugged[s]),
    );
  }
}

export const h2h = new H2H();
