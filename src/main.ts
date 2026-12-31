import "./design/fonts.css";
import "./design/tokens.css";
import "./design/components.css";
import "./style.css";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import "./h2h-device"; // registers <h2h-device>
import type { H2HDevice } from "./h2h-device";
import { h2h, COLORS, type Side, type Source } from "./h2h";
import { Diagram } from "./diagram";
import { mountTrs } from "./trs";
import { orderHref, ISSUE_URL } from "./config";
import { ORDER, assembly, layerWindow } from "./assembly";

gsap.registerPlugin(ScrollTrigger);
ScrollTrigger.config({ ignoreMobileResize: true });

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const desktop = matchMedia("(min-width: 960px)");
if (reduce) document.documentElement.classList.add("reduce");
const $ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector<T>(s)!;
const $$ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => [...root.querySelectorAll<T>(s)];

// ---- ordering: every Order button opens the order form (src/config.ts) ----
$$<HTMLAnchorElement>("[data-order]").forEach((a) => {
  a.href = orderHref();
  a.target = "_blank";
  a.rel = "noopener";
});
$$<HTMLAnchorElement>("[data-issue]").forEach((a) => {
  a.href = ISSUE_URL;
  a.target = "_blank";
  a.rel = "noopener";
});

// ---- the device ----------------------------------------------------------
const device = $<H2HDevice>("h2h-device");
device.addEventListener("nowebgl", () => document.documentElement.classList.add("no-webgl"));
device.leds = (s, now) => h2h.color(s, now);
device.ledsAnimating = () => h2h.animating();
h2h.addEventListener("change", () => device.poke());
if (import.meta.env.DEV) Object.assign(window, { h2h, device });

// ---- smooth scroll -------------------------------------------------------
const lenis = reduce ? null : new Lenis({ lerp: 0.085, wheelMultiplier: 0.9, anchors: true });
if (lenis) {
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}

// ---- the monogram in the bar ---------------------------------------------
// Four presses within two seconds open it in 3D. The code loads only then.
const adl = $(".adl");
let presses: number[] = [];
let adlOpen = false;
const press = () => {
  const now = performance.now();
  presses = presses.filter((t) => now - t < 2000);
  presses.push(now);
  if (presses.length < 4 || adlOpen) return;
  presses = [];
  adlOpen = true;
  const closed = () => (adlOpen = false);
  import("./adl-egg")
    .then((m) => m.openEgg(adl, { lock: () => lenis?.stop(), unlock: () => lenis?.start(), closed }) || closed())
    .catch(closed);
};
adl.addEventListener("click", press);
adl.addEventListener("keydown", (e) => {
  if ((e.key !== "Enter" && e.key !== " ") || e.repeat) return;
  e.preventDefault();
  press();
});

// ---- the stage: apart, together, plugged in ------------------------------
let on = false;
// a demo used before the stage finished plugs H2H in first
const ensureOn = () => plugIn(true);
function plugIn(v: boolean) {
  if (v === on) return;
  on = v;
  if (v) h2h.start();
  else h2h.stop();
}
if (reduce) {
  device.progress = 1;
  plugIn(true);
} else {
  ScrollTrigger.create({
    trigger: "#stage",
    start: "top top",
    end: "bottom bottom",
    onUpdate: (st) => {
      device.progress = st.progress;
      plugIn(st.progress > 0.9);
      buildList(st.progress);
    },
  });
  const tl = gsap.timeline({ scrollTrigger: { trigger: "#stage", start: "top top", end: "bottom bottom", scrub: true } });
  tl.to(".hero-copy", { autoAlpha: 0, y: -24, duration: 0.07, ease: "power1.in" }, 0.03)
    .fromTo(".build", { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, duration: 0.04 }, 0.08)
    .to(".build", { autoAlpha: 0, y: -16, duration: 0.05, ease: "power1.in" }, 0.72)
    .fromTo(".note-on", { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, duration: 0.05 }, 0.8)
    .to(".note-on", { autoAlpha: 0, duration: 0.04 }, 0.96)
    .set({}, {}, 1);
}
// the parts list beside the build: a row is "now" while its layer moves and "done" once it
// has landed, on the same timing as the scene (src/assembly.ts)
function buildList(p: number) {
  const asm = assembly(p);
  for (const r of $$("[data-layer]")) {
    const i = ORDER.indexOf(r.dataset.layer as (typeof ORDER)[number]);
    const [lo, hi] = i < 0 ? [0, 0] : layerWindow(i, ORDER.length);
    const done = i < 0 ? asm > 0 : asm >= hi - 0.01;
    const now = !done && (i < 0 || asm >= lo);
    r.dataset.state = done ? "done" : now ? "now" : "";
  }
}
// without motion the device is built from the start, so every row is in ink
buildList(reduce ? 1 : 0);

// the sections: the device moves aside (desktop) or up (phone), and is there before the
// first heading reaches the middle of the screen. Without motion it starts there, so the
// words of the first screen never sit on it.
if (reduce) device.shift = 1;
else
  ScrollTrigger.create({
    trigger: "#features",
    start: "top bottom",
    end: "top 55%",
    onUpdate: (st) => (device.shift = st.progress),
  });
// on a desktop the device keeps the space left of the words
const measureRoom = () =>
  (device.room = desktop.matches ? $("#features .feature-card").getBoundingClientRect().left / innerWidth : 0.5);
measureRoom();
addEventListener("resize", measureRoom);
// past the sections, it fades for the photos
ScrollTrigger.create({
  trigger: "#photos",
  start: "top 85%",
  end: "top 25%",
  onUpdate: (st) => (device.style.opacity = String(Math.max(0, 1 - st.progress))),
});

// each section turns the device to what it talks about
let current: HTMLElement | null = null;
const io = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const el = e.target as HTMLElement;
      if (el === current) continue;
      current?.removeAttribute("aria-current");
      current = el;
      el.setAttribute("aria-current", "true");
      device.view = el.dataset.view ?? "top";
    }
  },
  { rootMargin: "-40% 0px -50% 0px" },
);
$$(".feature").forEach((el) => io.observe(el));
// above the sections, the hero view
ScrollTrigger.create({ trigger: "#features", start: "top 60%", onLeaveBack: () => ((device.view = "hero"), (current = null)) });

// ---- routing: a keyboard, three sources ----------------------------------
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const noteName = (n: number) => `${NAMES[n % 12]}${Math.floor(n / 12) - 1}`;
let source: Source = "blue";
const route = new Diagram($("[data-diagram=route]"));
new Diagram($("[data-diagram=power]"), {
  mode: "power",
  viewBox: [4.4, 16.4, 56.9, 16.6],
  label: "The lower half of the top plate: host blue and its light on the left, host red and its light on the right, joined across the middle on 1 cable",
});
const keys = $(".keys");
for (let n = 60; n <= 72; n++) {
  const black = NAMES[n % 12].includes("#");
  const b = document.createElement("button");
  b.type = "button";
  b.className = black ? "key black" : "key";
  b.dataset.note = String(n);
  b.setAttribute("aria-label", noteName(n));
  if (!black) b.innerHTML = `<span>${noteName(n)}</span>`;
  keys.appendChild(b);
}
$$<HTMLButtonElement>("[data-source]").forEach((b) =>
  b.addEventListener("click", () => {
    source = b.dataset.source as Source;
    $$("[data-source]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
  }),
);
const log = $(".log");
const where = { blue: "host blue", red: "host red", din: "MIDI IN" } as const;
keys.addEventListener("pointerdown", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>(".key");
  if (!b) return;
  play(Number(b.dataset.note));
});
keys.addEventListener("keydown", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>(".key");
  if (b && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    play(Number(b.dataset.note));
  }
});
function play(note: number) {
  ensureOn();
  const r = h2h.send(source, note);
  void route.play(r);
  if (r.lost) {
    log.textContent = `${noteName(note)} from ${where[source]} lost. ${r.lost[0].toUpperCase()}${r.lost.slice(1)}.`;
    return;
  }
  const to = [...r.hosts.map((s) => `host ${s}`), ...(r.midiOut ? ["MIDI OUT"] : [])];
  log.textContent = to.length ? `${noteName(note)} from ${where[source]} reached ${list(to)}.` : `${noteName(note)} from ${where[source]} reached no one.`;
  if (r.midiOut || r.hosts.length) beep(note);
}
const list = (a: string[]) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);

// a soft pluck, so a note is heard as well as seen
let audio: AudioContext | null = null;
function beep(note: number) {
  audio ??= new AudioContext();
  const t = audio.currentTime;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = "triangle";
  o.frequency.value = 440 * Math.pow(2, (note - 69) / 12);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + 0.65);
}

// ---- cables: the switch and the two plugs ---------------------------------
const cableStatus = $("#cables .status");
function cablesText() {
  const { blue, red } = h2h.plugged;
  if (h2h.cables === 2) {
    if (blue && red) return "Each side runs from its own computer. Grounds separate.";
    if (!blue && !red) return "No cable, no power.";
    const off: Side = blue ? "red" : "blue";
    return off === "red" ? "Red side off. MIDI OUT is silent." : "Blue side off. MIDI IN is not read.";
  }
  if (blue && red) return "One supply for both sides. Use this with a single computer or a charger.";
  if (!blue && !red) return "No cable, no power.";
  const lone: Side = blue ? "red" : "blue";
  return `One cable powers both sides. The ${lone} side breathes: power, no computer.`;
}
const updateCables = () => (cableStatus.textContent = cablesText());
$$<HTMLButtonElement>("[data-cables]").forEach((b) =>
  b.addEventListener("click", () => {
    const n = Number(b.dataset.cables) as 1 | 2;
    ensureOn();
    h2h.setCables(n);
    $$("[data-cables]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    device.setSlider("cables", n === 2 ? -1 : 1);
    updateCables();
  }),
);
$$<HTMLInputElement>("[data-plug]").forEach((i) =>
  i.addEventListener("change", () => {
    ensureOn();
    h2h.setPlugged(i.dataset.plug as Side, i.checked);
    updateCables();
  }),
);
device.setSlider("cables", -1);
updateCables();

// ---- TRS type ---------------------------------------------------------------
const setTrsView = mountTrs($(".trs-host"));
setTrsView("a");
$$<HTMLButtonElement>("[data-trs]").forEach((b) =>
  b.addEventListener("click", () => {
    const t = b.dataset.trs as "a" | "b";
    ensureOn();
    h2h.setTrs(t);
    $$("[data-trs]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    device.setSlider("trs", t === "a" ? -1 : 1);
    setTrsView(t);
  }),
);
device.setSlider("trs", -1);

// ---- panic ------------------------------------------------------------------
const panicStatus = $("#panic .status");
const panicPlate = new Diagram($("[data-diagram=panic]"), { mode: "panic" });
function panic() {
  ensureOn();
  device.press();
  if (!h2h.panic()) {
    panicStatus.textContent = "The red side has no power. Plug in host red, or switch to 1 cable.";
    return;
  }
  // the panic starts on the red side: MIDI OUT always, host red when a computer is there,
  // host blue when the blue side runs
  const to = { out: true, red: h2h.plugged.red, blue: h2h.powered("blue") && h2h.plugged.blue };
  void panicPlate.panic(to);
  panicStatus.textContent = "Sent. The red light holds white.";
}
panicPlate.onCap = panic;
$(".panic-btn").addEventListener("click", panic);

// ---- the lights ----------------------------------------------------------------
type Row = { swatch: string; text: string; show?: () => void };
const rgb = (c: number[]) => `rgb(${c.join(" ")})`;
const rows: Row[] = [
  { swatch: `linear-gradient(90deg, rgb(70 110 255) 50%, rgb(255 60 60) 50%)`, text: "Blue or red, steady. A computer is connected." },
  { swatch: "rgb(255 60 60 / 0.5)", text: "Breathing. Power, no computer. A charger, a sleeping laptop, or 1 cable with only the other side plugged.", show: () => h2h.show("breath", "red") },
  { swatch: rgb(COLORS.usbOut), text: "Yellow flash. A message from this side's computer, going across.", show: () => h2h.show("usbOut", "blue") },
  { swatch: rgb(COLORS.linkIn), text: "Green flash. A message from the other side.", show: () => h2h.show("linkIn", "red") },
  { swatch: rgb(COLORS.dinIn), text: "Magenta flash, blue side. A message from MIDI IN.", show: () => h2h.show("dinIn", "blue") },
  { swatch: rgb(COLORS.panic), text: "White, once or twice, red side. MIDI OUT set to type A or B.", show: () => h2h.show("type", "red") },
  { swatch: rgb(COLORS.panic), text: "White, held, red side. Panic.", show: () => h2h.show("panic", "red") },
  { swatch: "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)", text: "One more. Not listed." },
];
const legend = $("#legend");
for (const r of rows) {
  const li = document.createElement("li");
  const inner = `<span class="sw" style="background:${r.swatch}"></span><span>${r.text}</span>`;
  if (r.show) {
    li.innerHTML = `<button type="button">${inner}</button>`;
    li.querySelector("button")!.addEventListener("click", () => {
      ensureOn();
      r.show!();
    });
  } else li.innerHTML = `<div>${inner}</div>`;
  legend.appendChild(li);
}

desktop.addEventListener("change", () => ScrollTrigger.refresh());
