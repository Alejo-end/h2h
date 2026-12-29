// How H2H goes together on the stage. The 3D scene (device-scene.ts) moves the layers by
// these numbers and the parts list (main.ts) follows them, so the two never drift apart.
// Kept apart from the scene so the page can read it without loading three.js.

/** The layers above the bottom plate, in the order they land, then the screws underneath. */
export const ORDER = ["frame_bottom", "board", "bits", "frame_top", "plate_top", "screws_top", "screws_bottom"] as const;
export type Layer = (typeof ORDER)[number] | "base";

/** The stage progress over which the layers go together. */
export const P_ASM: [number, number] = [0.04, 0.7];

/** The part of the assembly (0 to 1) over which layer k of n moves. */
export const layerWindow = (k: number, n: number): [number, number] => [k / n, Math.min(1, (k + 1.35) / n)];

/** How far the assembly is (0 to 1) at stage progress p. */
export const assembly = (p: number) => Math.min(1, Math.max(0, (p - P_ASM[0]) / (P_ASM[1] - P_ASM[0])));
