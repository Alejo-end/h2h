// <h2h-device>: H2H in 3D, driven by a few numbers.
//
//   device.progress = 0..1   0 apart, then it goes together layer by layer
//   device.view = name       turns and frames the device for one section (VIEWS below)
//   device.shift = 0..1      slides it into the left part (desktop) or the top (phone)
//   device.room = 0..1       on a desktop, the share of the width left of the words
//   device.sliders / press   the two switch sliders and the panic button
//   device.leds = fn         the colour of each light now (the demo in h2h.ts)
//   at progress 0.80..0.90 ghost cables plug into the four ports (cables.ts); shift fades them
//
// The element is light: it keeps these numbers. The 3D scene (three.js and the model, in
// device-scene.ts) loads after the page has painted, so the words come first, and then
// reads them every frame.
import type { Rgb, Side } from "./h2h";

export type View = { tilt: number; yaw: number; zoom: number; focus: [number, number, number] };
// tilt turns the top toward you (pi/2: straight down onto the top plate), yaw turns it on the
// table (0: the cable switch's edge faces you, +pi/2: host blue's end, -pi/2: host red's end,
// pi: the type switch's edge). focus is a point in mm, the
// middle of the board is [29.65, 4.3, 19.25].
const C: [number, number, number] = [29.65, 4.3, 19.25];
export const VIEWS: Record<string, View> = {
  hero: { tilt: 0.62, yaw: -0.5, zoom: 1, focus: C },
  top: { tilt: 1.15, yaw: 0, zoom: 1, focus: C },
  face: { tilt: Math.PI / 2, yaw: 0, zoom: 0.92, focus: C },
  ports: { tilt: 0.32, yaw: 1.2, zoom: 1, focus: [24, 3, 19.25] },
  cables: { tilt: 0.38, yaw: 0.22, zoom: 1.2, focus: [29.65, 2, 30] },
  trs: { tilt: 0.42, yaw: -Math.PI + 0.75, zoom: 0.86, focus: [33, 3, 16] },
  panic: { tilt: 0.95, yaw: -0.3, zoom: 1.08, focus: [29.65, 7, 19.25] },
  lights: { tilt: 1.3, yaw: 0, zoom: 1.15, focus: [29.65, 8.6, 22] },
  spin: { tilt: 0.5, yaw: -0.5, zoom: 0.82, focus: C },
};

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));

/** The canvas pixel ratio: a touch screen draws at most 1.75 pixels per CSS pixel. */
export const pixelRatio = () => Math.min(devicePixelRatio, matchMedia("(pointer: coarse)").matches ? 1.75 : 2);

// A phone draws a plate at most about 700 pixels wide: the model with 1024 px plate art
// (h2h-sm.glb, a third smaller) looks the same there.
const modelUrl = () =>
  `${import.meta.env.BASE_URL}model/${Math.max(screen.width, screen.height) * pixelRatio() <= 1800 ? "h2h-sm" : "h2h"}.glb`;

function afterFirstPaint(f: () => void) {
  let done = false;
  const go = () => !done && ((done = true), f());
  try {
    new PerformanceObserver((list, obs) => {
      if (list.getEntriesByName("first-contentful-paint").length) (obs.disconnect(), go());
    }).observe({ type: "paint", buffered: true });
  } catch {
    /* no paint timing */
  }
  setTimeout(go, 2500); // in case the browser reports no paint
}

export class H2HDevice extends HTMLElement {
  /** What the page asks for. The scene eases toward it and clears `dirty` after a frame. */
  readonly state = {
    progress: 0,
    shift: 0,
    room: 0.5,
    view: VIEWS.hero,
    sliders: { cables: 0, trs: 0 },
    press: 0,
    dirty: true,
  };
  leds: ((s: Side, now: number) => Rgb) | null = null;
  ledsAnimating: (() => boolean) | null = null;
  private started = false;

  set progress(v: number) {
    const p = clamp(v);
    if (p !== this.state.progress) {
      this.state.progress = p;
      this.state.dirty = true;
    }
  }
  get progress() {
    return this.state.progress;
  }
  set shift(v: number) {
    this.state.shift = clamp(v);
    this.state.dirty = true;
  }
  set room(v: number) {
    this.state.room = clamp(v, 0.25, 0.75);
    this.state.dirty = true;
  }
  set view(name: string) {
    this.state.view = VIEWS[name] ?? VIEWS.top;
    this.state.dirty = true;
  }
  /** -1..1 for each slider: -1 at the left end as you read the plate, 1 at the right. */
  setSlider(sw: "cables" | "trs", pos: number) {
    this.state.sliders[sw] = clamp(pos, -1, 1);
    this.state.dirty = true;
  }
  press() {
    this.state.press = 1;
    this.state.dirty = true;
    setTimeout(() => ((this.state.press = 0), (this.state.dirty = true)), 140);
  }
  /** Ask for a frame: the lights changed. */
  poke() {
    this.state.dirty = true;
  }
  /** No WebGL, or the model did not load: the page shows the photo instead. */
  fail(err?: unknown) {
    if (err) console.error(err);
    this.classList.add("no-webgl");
    this.dispatchEvent(new Event("nowebgl"));
  }

  connectedCallback() {
    if (this.started) return;
    this.started = true;
    // the model and three.js download side by side
    const start = () => {
      const model = fetch(modelUrl()).then((r) => {
        if (!r.ok) throw new Error(`${r.url}: ${r.status}`);
        return r.arrayBuffer();
      });
      model.catch(() => {}); // the scene reports it
      import("./device-scene").then((m) => m.DeviceScene.create(this, model)).catch((e) => this.fail(e));
    };
    // once the words are on screen (the first paint) and the page is idle
    const idle = () => ("requestIdleCallback" in window ? requestIdleCallback(start, { timeout: 600 }) : setTimeout(start, 50));
    afterFirstPaint(() => setTimeout(idle, 0));
  }
}

customElements.define("h2h-device", H2HDevice);
