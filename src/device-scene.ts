// The 3D scene of <h2h-device> (h2h-device.ts), loaded after the page has painted. It
// reads the element's numbers every frame and draws H2H.
//
// The model (public/model/h2h.glb, or h2h-sm.glb on a phone) is in the board's frame: metres, x along the board
// (host blue's end at 0), y up, z across it (the TRS switch edge at 0). It comes apart the
// way it is built: on the bottom plate with its standoffs, the bottom frame goes down, then
// the board, the sliders, keys and panic cap, the top frame, the top plate and its screws.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { Rgb, Side } from "./h2h";
import { GhostCables } from "./cables";
import { VIEWS, clamp, pixelRatio, type H2HDevice, type View } from "./h2h-device";
import { ORDER, P_ASM, layerWindow, type Layer } from "./assembly";

const BELOW = ["screws_bottom"] as const;
const ABOVE = ORDER.filter((l) => l !== "screws_bottom");

function layerOf(name: string): Layer {
  if (/^Screw_bottom/.test(name)) return "screws_bottom";
  if (/^Screw_top/.test(name)) return "screws_top";
  if (/^Frame_bottom/.test(name)) return "frame_bottom";
  if (/^Frame_top/.test(name)) return "frame_top";
  if (/^Board/.test(name)) return "board";
  if (/^(Slider_|Key_|Panic_cap)/.test(name)) return "bits";
  if (/^(Plate_top|LED_)/.test(name)) return "plate_top";
  return "base"; // the bottom plate and the standoffs
}
const GAP = 9; // mm of air between layers when apart
const GAP_PORTRAIT = 6; // on a tall screen: a shorter stack, so it can be drawn larger
// How far each switch slider moves, in mm from where the model has it, [left, right] as you
// read the top plate (x grows to the right). The cable switch is modelled at its right end
// ("1 cable"), the type switch at its left end ("a").
const SLIDER_ENDS = { cables: [-2, 0], trs: [0, 2] } as const;
const PRESS = 0.45; // mm the panic cap goes down

const span = (p: number, a: number, b: number) => clamp((p - a) / (b - a));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const land = (t: number) => 1 - Math.pow(1 - easeInOut(t), 1.6);
const P_TURN: [number, number] = [0.55, 0.92];

const nextTask = () => new Promise<void>((r) => setTimeout(r, 0));

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);

type Part = {
  obj: THREE.Object3D; // a pivot group at the part's centre
  name: string;
  layer: Layer;
  home: THREE.Vector3;
  homeQ: THREE.Quaternion;
  jitter: THREE.Euler;
  spin: number; // turns about its own axis while apart (screws)
  offset: number;
  offsetPortrait: number;
  lo: number;
  hi: number;
  window: [number, number];
};

export class DeviceScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(26, 1, 1, 5000);
  private pivot = new THREE.Group();
  private model = new THREE.Group();
  private parts: Part[] = [];
  private byName = new Map<string, Part>();
  private ledMats: Partial<Record<Side, THREE.MeshBasicMaterial>> = {};
  private glowMats: Partial<Record<Side, THREE.MeshBasicMaterial>> = {};
  private key!: THREE.DirectionalLight;
  private shiftNow = 0;
  private viewNow: View = { ...VIEWS.hero, focus: [...VIEWS.hero.focus] };
  private slidersNow = { cables: 0, trs: 0 };
  private pressNow = 0;
  private pointer = new THREE.Vector2();
  private pointerNow = new THREE.Vector2();
  private visible = true;
  private t0 = performance.now();
  private rAssembled = 50;
  private portrait = false;
  private cables = new GhostCables();

  /** Builds the scene a step per task, so the page stays responsive while it does. */
  static async create(el: H2HDevice, glb: Promise<ArrayBuffer>) {
    const scene = new DeviceScene(el);
    await nextTask();
    scene.start();
    await scene.load(glb);
  }

  private constructor(private el: H2HDevice) {
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    el.appendChild(canvas);
    // throws without WebGL: h2h-device.ts then shows the photo
    const renderer = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" }));
    renderer.setPixelRatio(pixelRatio());
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    // reading back each shader's log stalls the page while the GPU compiles; only in dev
    renderer.debug.checkShaderErrors = import.meta.env.DEV;
  }

  /** The lights, the room, and the frame loop. */
  private start() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.7;
    const key = (this.key = new THREE.DirectionalLight(0xfff1e2, 2.6));
    key.position.set(-160, 260, 220);
    const rim = new THREE.DirectionalLight(0xe4e6f2, 1.5);
    rim.position.set(240, 60, -260);
    const fill = new THREE.HemisphereLight(0xa8a29a, 0x080808, 0.4);
    this.scene.add(key, rim, fill, this.pivot);
    this.pivot.add(this.model);

    const el = this.el;
    new ResizeObserver(() => this.resize()).observe(el);
    new IntersectionObserver(([e]) => (this.visible = e.isIntersecting)).observe(el);
    addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      this.pointer.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    });
    const loop = () => {
      requestAnimationFrame(loop);
      if (this.visible && el.style.opacity !== "0") this.frame();
    };
    requestAnimationFrame(loop);
  }

  private async load(glb: Promise<ArrayBuffer>) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.parseAsync(await glb, "");
    const scene = gltf.scene;
    scene.scale.setScalar(1000); // metres to mm
    // measure at rest: the frame loop may already have turned the pivot. No await from here
    // to the end of the measuring, or the loop turns it again in between
    this.pivot.quaternion.identity();
    this.pivot.position.set(0, 0, 0);
    this.model.position.set(0, 0, 0);
    this.model.add(scene);
    this.pivot.updateMatrixWorld(true);

    const named = [...scene.children];
    // each part hangs from a pivot at its own centre, in mm in the model frame
    for (const obj of named) {
      const name = obj.name;
      this.material(obj);
      const box = new THREE.Box3().setFromObject(obj);
      const pivot = new THREE.Group();
      pivot.name = name;
      box.getCenter(pivot.position);
      this.model.add(pivot);
      pivot.updateMatrixWorld(true);
      pivot.attach(obj);
      const layer = layerOf(name);
      this.byName.set(name, {
        obj: pivot,
        name,
        layer,
        home: pivot.position.clone(),
        homeQ: pivot.quaternion.clone(),
        jitter: new THREE.Euler(),
        spin: 0,
        offset: 0,
        offsetPortrait: 0,
        lo: box.min.y,
        hi: box.max.y,
        window: [0, 0],
      });
    }
    this.model.remove(scene);

    // layers apart: each clears the one before it by GAP, outward from the bottom plate
    const byLayer = new Map<Layer, Part[]>();
    for (const p of this.byName.values()) byLayer.set(p.layer, [...(byLayer.get(p.layer) ?? []), p]);
    const layerSpan = (l: Layer) => {
      let lo = Infinity, hi = -Infinity;
      for (const p of byLayer.get(l) ?? []) {
        lo = Math.min(lo, p.lo);
        hi = Math.max(hi, p.hi);
      }
      return [lo, hi] as const;
    };
    const offsets = (gap: number) => {
      const offset = new Map<Layer, number>();
      const [baseLo, baseHi] = layerSpan("base");
      let edge = baseLo;
      for (const l of BELOW) {
        if (!byLayer.has(l)) continue;
        const [lo, hi] = layerSpan(l);
        offset.set(l, edge - gap - hi);
        edge = lo + (edge - gap - hi);
      }
      edge = baseHi;
      for (const l of ABOVE) {
        if (!byLayer.has(l)) continue;
        const [lo, hi] = layerSpan(l);
        const o = edge + gap - lo;
        offset.set(l, o);
        edge = hi + o;
      }
      return offset;
    };
    const offset = offsets(GAP), offsetPortrait = offsets(GAP_PORTRAIT);
    // together: one layer at a time, from the bottom plate up, then the screws underneath
    const seq: Layer[] = ORDER.filter((l) => byLayer.has(l));
    const windows = new Map<Layer, [number, number]>();
    seq.forEach((l, k) => windows.set(l, layerWindow(k, seq.length)));
    let i = 0;
    for (const p of this.byName.values()) {
      const seed = Math.sin(++i * 12.9898) * 43758.5453;
      const r = (k: number) => Math.sin(seed * k);
      p.offset = offset.get(p.layer) ?? 0;
      p.offsetPortrait = offsetPortrait.get(p.layer) ?? 0;
      p.window = windows.get(p.layer) ?? [0, 0];
      if (p.layer === "bits") p.jitter.set(r(1.3) * 0.4, r(2.1) * 0.7, r(3.7) * 0.4);
      if (/^Screw/.test(p.name)) p.spin = Math.PI * 4 * (p.layer === "screws_top" ? -1 : 1);
      this.parts.push(p);
    }
    this.addGlow();
    this.model.add(this.cables.group);
    const base = this.byName.get("Frame_bottom");
    this.rAssembled = base ? new THREE.Box3().setFromObject(base.obj).getSize(new THREE.Vector3()).x / 2 + 4 : 40;

    try {
      await this.renderer.compileAsync(this.scene, this.camera);
    } catch {
      /* a frame compiles anything left */
    }
    this.el.state.dirty = true;
    this.frame();
    requestAnimationFrame(() => this.el.classList.add("ready"));
  }

  private material(obj: THREE.Object3D) {
    const name = obj.name;
    const pla = new THREE.MeshPhysicalMaterial({ color: 0x111113, roughness: 0.74, metalness: 0, sheen: 0.35, sheenRoughness: 0.8, sheenColor: new THREE.Color(0x3a3a40) });
    const steel = new THREE.MeshPhysicalMaterial({ color: 0x1b1b1e, roughness: 0.36, metalness: 0.85, clearcoat: 0.2 });
    obj.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      // the normals are in the model (tools/model-normals.mjs)
      if (/^Screw/.test(name)) mesh.material = steel;
      else if (/^(Frame_|Slider_|Key_|Panic_cap|Standoff_)/.test(name)) mesh.material = pla;
      else if (/^LED_/.test(name)) {
        const side: Side = /blue/.test(name) ? "blue" : "red";
        const m = new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false });
        this.ledMats[side] = m;
        mesh.material = m;
      } else {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mm of mats) {
          const s = mm as THREE.MeshStandardMaterial;
          if ("envMapIntensity" in s) s.envMapIntensity = 0.9;
          if (s.map) s.map.anisotropy = 8;
        }
      }
    });
  }

  // a soft halo over each LED window, so a lit window reads from across the room
  private addGlow() {
    const g = document.createElement("canvas");
    g.width = g.height = 128;
    const c = g.getContext("2d")!;
    const grad = c.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, "rgba(255,255,255,0.9)");
    grad.addColorStop(0.25, "rgba(255,255,255,0.35)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = grad;
    c.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(g);
    for (const side of ["blue", "red"] as Side[]) {
      const led = this.byName.get(side === "blue" ? "LED_blue" : "LED_red");
      if (!led) continue;
      const m = new THREE.MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      this.glowMats[side] = m;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), m);
      plane.rotation.x = -Math.PI / 2;
      plane.position.y = 0.05;
      plane.renderOrder = 2;
      led.obj.add(plane);
    }
  }

  private resize() {
    const w = this.el.clientWidth || innerWidth;
    const h = this.el.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.portrait = w / h < 1;
    this.camera.updateProjectionMatrix();
    this.el.state.dirty = true;
    this.frame();
  }

  private frame() {
    const st = this.el.state;
    const now = performance.now();
    const t = (now - this.t0) / 1000;
    const p = st.progress;
    const asm = span(p, ...P_ASM);
    const turn = easeInOut(span(p, ...P_TURN));

    // ease the view, sliders and button toward their targets
    const k = 0.075;
    const v = this.viewNow, tv = st.view;
    let moving = false;
    const ease = (a: number, b: number, kk = k) => {
      const d = b - a;
      if (Math.abs(d) > 1e-4) moving = true;
      return a + d * kk;
    };
    v.tilt = ease(v.tilt, tv.tilt);
    v.yaw = ease(v.yaw, tv.yaw);
    v.zoom = ease(v.zoom, tv.zoom);
    for (let i = 0; i < 3; i++) v.focus[i] = ease(v.focus[i], tv.focus[i]);
    this.slidersNow.cables = ease(this.slidersNow.cables, st.sliders.cables, 0.25);
    this.slidersNow.trs = ease(this.slidersNow.trs, st.sliders.trs, 0.25);
    this.pressNow = ease(this.pressNow, st.press, 0.45);
    this.shiftNow = ease(this.shiftNow, st.shift, 0.08);

    // parts: fly home in their windows
    let lowNow = Infinity, highNow = -Infinity;
    for (const part of this.parts) {
      const [w0, w1] = part.window;
      const off = this.portrait ? part.offsetPortrait : part.offset;
      const kk = off ? land(span(asm, w0, w1)) : 1;
      const apart = 1 - kk;
      part.obj.position.copy(part.home);
      part.obj.position.y += off * apart;
      lowNow = Math.min(lowNow, part.lo + off * apart);
      highNow = Math.max(highNow, part.hi + off * apart);
      if (part.name === "Slider_SW2" || part.name === "Slider_SW3") {
        // both switches read left to right as you look onto the top plate: x grows to the right
        const sw = part.name === "Slider_SW2" ? "cables" : "trs";
        const [a, b] = SLIDER_ENDS[sw];
        part.obj.position.x += a + ((this.slidersNow[sw] + 1) / 2) * (b - a);
      }
      if (part.name === "Panic_cap") part.obj.position.y -= this.pressNow * PRESS;
      const turnK = apart * apart;
      part.obj.quaternion
        .copy(part.homeQ)
        .multiply(_q.setFromEuler(_e.set(part.jitter.x * turnK, part.jitter.y * turnK + part.spin * turnK, part.jitter.z * turnK)));
    }
    if (!this.parts.length) lowNow = highNow = 0;

    // the stack: centred on the focus point once together, on its own middle while apart
    const apartK = 1 - asm;
    const fx = v.focus[0], fz = v.focus[2];
    const fy = v.focus[1] * (1 - apartK) + ((lowNow + highNow) / 2) * apartK;
    const stackR = Math.max(this.rAssembled, (highNow - lowNow) / 2 + 12);

    // orientation: hero while apart, turning to the section's view
    const idle = 1 - span(p, 0, 0.3);
    this.pointerNow.lerp(this.pointer, 0.05);
    if (this.pointerNow.distanceTo(this.pointer) > 0.0005) moving = true;
    const heroTilt = VIEWS.hero.tilt, heroYaw = VIEWS.hero.yaw;
    const tilt = heroTilt + (v.tilt - heroTilt) * turn;
    const yawSpin = st.view === VIEWS.spin ? t * 0.25 : 0;
    const yaw = heroYaw + (v.yaw - heroYaw) * turn + yawSpin;
    if (yawSpin) moving = true;
    const drift = _q2.setFromEuler(
      _e.set(Math.sin(t * 0.35) * 0.05 * idle + this.pointerNow.y * 0.05, Math.sin(t * 0.22) * 0.12 * idle + this.pointerNow.x * 0.08, 0),
    );
    this.pivot.quaternion.setFromAxisAngle(X, tilt).multiply(_q.setFromAxisAngle(Y, yaw)).premultiply(drift);
    this.model.position.set(-fx, -fy, -fz);
    this.pivot.position.y = Math.sin(t * 0.6) * 1.2 * idle;

    // camera: fit the stack, then come in by the view's zoom
    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    // beside the words (desktop) the device fits in the part of the screen left of them
    const free = 1 - (1 - st.room) * this.shiftNow;
    const fitAspect = this.camera.aspect * (this.portrait ? 1 : free);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * fitAspect);
    // beside the words on a desktop, a little more air, so the device never runs under them
    const room = this.portrait ? 1.12 : 1.22 + 0.3 * this.shiftNow;
    // a phone shows the whole device above the words: half the zoom
    const zoom = 1 + (v.zoom - 1) * turn * (this.portrait ? 0.5 : 1);
    // a tall screen: the device as wide as the screen, and a stack apart a little under half as
    // tall, above the words
    const dist = this.portrait
      ? Math.max((this.rAssembled * room) / Math.tan(hFov / 2), (stackR * room) / (Math.tan(vFov / 2) * 0.47)) / zoom
      : ((stackR * room) / Math.sin(Math.min(vFov, hFov) / 2)) / zoom;
    this.camera.position.set(0, 0, dist);
    this.camera.lookAt(0, 0, 0);

    // room for the words: to the right in the hero on a wide screen, the left half in the
    // sections (desktop), the top of the screen in the sections (phone)
    const w = this.renderer.domElement.width;
    const h = this.renderer.domElement.height;
    const heroRoom = 1 - easeInOut(clamp(asm * 1.5));
    const s = this.shiftNow;
    const offX = this.portrait ? 0 : w * ((1 - free) / 2) - w * 0.14 * heroRoom * (1 - s);
    const offY = this.portrait ? h * 0.17 * heroRoom * (1 - s) + h * 0.27 * s : 0;
    if (Math.abs(offX) > 0.5 || Math.abs(offY) > 0.5) this.camera.setViewOffset(w, h, offX, offY, w, h);
    else this.camera.clearViewOffset();

    // looking straight onto the copper, the room and the key light would wash it out
    const onto = span(tilt, 0.6, 1.57);
    this.scene.environmentIntensity = 0.7 - 0.42 * onto;
    this.key.intensity = 2.6 - 1.5 * onto;

    // the two lights, in the demo's colour, scaled the way the window shows it
    let lit = false;
    for (const side of ["blue", "red"] as Side[]) {
      const c = this.el.leds ? this.el.leds(side, now) : ([0, 0, 0] as Rgb);
      const m = this.ledMats[side], g = this.glowMats[side];
      // the eye reads a dim light brighter than linear
      const f = (x: number) => Math.pow(x / 255, 0.55);
      if (m) m.color.setRGB(0.05 + f(c[0]) * 1.4, 0.05 + f(c[1]) * 1.4, 0.05 + f(c[2]) * 1.4);
      if (g) g.color.setRGB(f(c[0]) * 0.9, f(c[1]) * 0.9, f(c[2]) * 0.9);
      if (c[0] + c[1] + c[2] > 0) lit = true;
    }
    if (lit && this.el.ledsAnimating?.()) moving = true;

    // the ghost cables plug in once it is together, and leave with the first section
    if (this.parts.length && this.cables.update(p, this.shiftNow, now)) moving = true;

    if (!(moving || idle > 0 || st.dirty)) return;
    st.dirty = false;
    this.renderer.render(this.scene, this.camera);
  }
}

