import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

// The light H2H is shown in: a filmic tone, a soft room for the reflections, a warm key from the
// front left, a cool rim from behind and a dim fill from the sky. The device (src/device-scene.ts)
// and the 3D monogram (src/adl-egg.ts) both use it. The lights only have a direction, so the size
// of the scene does not matter.
export function studio(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04).texture;
  pmrem.dispose();
  room.dispose();
  scene.environment = env;
  scene.environmentIntensity = 0.7;
  const key = new THREE.DirectionalLight(0xfff1e2, 2.6);
  key.position.set(-160, 260, 220);
  const rim = new THREE.DirectionalLight(0xe4e6f2, 1.5);
  rim.position.set(240, 60, -260);
  const fill = new THREE.HemisphereLight(0xa8a29a, 0x080808, 0.4);
  scene.add(key, rim, fill);
  return { env, key };
}
