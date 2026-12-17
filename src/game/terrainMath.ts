// Deterministic procedural Martian terrain heightfield, riverbeds, craters,
// station grading, and subterranean lavatube cave geometry.

export const STATION_CENTER = { x: 0, z: -28 };
export const STATION_BAY_POS = { x: 11, z: -22 };
export const CAVE_MOUTH_POS = { x: -92, z: -90 };
export const CAVE_CHAMBER_POS = { x: -130, z: -120 };

function hash2D(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fz = smoothstep(z - iz);

  const v00 = hash2D(ix, iz);
  const v10 = hash2D(ix + 1, iz);
  const v01 = hash2D(ix, iz + 1);
  const v11 = hash2D(ix + 1, iz + 1);

  return lerp(lerp(v00, v10, fx), lerp(v01, v11, fx), fz) * 2 - 1;
}

export function fbm2D(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

export function ridgedFbm2D(x: number, z: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(valueNoise2D(x * freq, z * freq));
    sum += n * n * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.08;
  }
  return sum / norm;
}

function craterProfile(
  x: number,
  z: number,
  cx: number,
  cz: number,
  radius: number,
  depth: number,
  rimHeight: number,
): number {
  const dx = x - cx;
  const dz = z - cz;
  const d = Math.hypot(dx, dz) / radius;
  if (d >= 1.65) return 0;

  if (d < 0.85) {
    // Bowl floor
    const t = d / 0.85;
    return -depth * (1 - t * t * 0.85);
  }
  if (d < 1.12) {
    // Rim peak around d = 1.0
    const u = (d - 0.85) / 0.27;
    const bell = Math.sin(u * Math.PI);
    const base = lerp(-depth * 0.15, rimHeight, smoothstep(u));
    return base + bell * rimHeight * 0.45;
  }
  // Outer ejecta slope back to 0
  const u = (d - 1.12) / 0.53;
  return rimHeight * (1 - smoothstep(u));
}

// Distance to segment AB, returns { dist, t }
function distToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { dist: number; t: number } {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq === 0) return { dist: Math.hypot(px - ax, pz - az), t: 0 };
  const t = clamp(((px - ax) * abx + (pz - az) * abz) / lenSq, 0, 1);
  const cx = ax + abx * t;
  const cz = az + abz * t;
  return { dist: Math.hypot(px - cx, pz - cz), t };
}

export function riverbedFactor(x: number, z: number): number {
  // Curved channel from (-115, 48) -> (-46, 22) -> (-32, -30) -> (-56, -84)
  const s1 = distToSegment(x, z, -115, 48, -46, 22);
  const s2 = distToSegment(x, z, -46, 22, -32, -30);
  const s3 = distToSegment(x, z, -32, -30, -56, -84);
  const minDist = Math.min(s1.dist, s2.dist, s3.dist);
  const width = 11.5;
  if (minDist >= width) return 0;
  return 1 - smoothstep(minDist / width);
}

export function caveProgress(x: number, z: number): { inCorridor: boolean; t: number; dist: number } {
  // Corridor from mouth (-86, -85) -> (-108, -102) -> (-132, -122)
  const seg = distToSegment(x, z, -86, -85, -134, -123);
  const width = seg.t > 0.65 ? 16 : 9.5; // Opens into wider chamber at the end
  return {
    inCorridor: seg.dist < width && seg.t > 0.08,
    t: seg.t,
    dist: seg.dist,
  };
}

export function isInsideCave(x: number, z: number): boolean {
  const { inCorridor, t } = caveProgress(x, z);
  return inCorridor && t > 0.22;
}

export function caveCeilingAt(x: number, z: number): number | null {
  const { inCorridor, t, dist } = caveProgress(x, z);
  if (!inCorridor || t < 0.2) return null;
  const width = t > 0.65 ? 16 : 9.5;
  const arch = Math.sqrt(Math.max(0, 1 - Math.pow(dist / width, 2)));
  const floor = groundHeightAt(x, z);
  return floor + 2.8 + arch * 4.4;
}

export function groundHeightAt(x: number, z: number): number {
  // Base rolling Martian plains + layered geological mesas + aeolian dunes + micro-relief
  const macro = fbm2D(x * 0.0085 + 3.1, z * 0.0085 - 1.7, 4) * 7.5;
  const hills = Math.pow(Math.max(0, fbm2D(x * 0.018 - 4.2, z * 0.018 + 2.5, 3)), 1.55) * 11.4;
  // Wind-eroded yardang ridges & natural fractures
  const ridgeMask = smoothstep(clamp(fbm2D(x * 0.012 + 7.4, z * 0.012 - 5.2, 2) + 0.3, 0, 1));
  const ridges = (ridgedFbm2D(x * 0.028 - 1.2, z * 0.028 + 3.8, 3) - 0.45) * 2.4 * ridgeMask;
  // Asymmetric aeolian sand ripples
  const dunePhase = x * 0.16 + z * 0.09 + valueNoise2D(x * 0.04, z * 0.04) * 2.4;
  const dunes = (Math.sin(dunePhase) + 0.28 * Math.sin(dunePhase * 2.0 + 0.6)) * 0.28;
  // Wheel-scale geological micro-relief (shallow hollows, erosion rills, pebble swells)
  const micro = fbm2D(x * 0.11, z * 0.11, 3) * 0.42;
  const rills = -Math.pow(Math.max(0, 1 - Math.abs(valueNoise2D(x * 0.18 + 4.1, z * 0.18 - 2.9)) * 4.2), 2) * 0.32;

  let h = macro + hills + ridges + dunes + micro + rills;

  // Large Endurance Impact Crater at (78, 45) + secondary craters & minor impact pits
  h += craterProfile(x, z, 78, 45, 34, 8.2, 3.8);
  h += craterProfile(x, z, -75, 72, 16, 3.6, 1.5);
  h += craterProfile(x, z, 42, -98, 19, 4.2, 1.8);
  h += craterProfile(x, z, -12, 92, 13, 2.7, 1.1);
  // Smaller natural depressions for suspension testing & visual realism
  h += craterProfile(x, z, -18, 28, 4.8, 0.72, 0.22);
  h += craterProfile(x, z, 22, 34, 5.4, 0.78, 0.24);
  h += craterProfile(x, z, -36, -12, 6.2, 0.95, 0.32);

  // Kasei Gorge / Canyon ridge in NE quadrant with subtle sedimentary terracing
  const canyon = distToSegment(x, z, 52, -45, 118, -108);
  if (canyon.dist < 22) {
    const k = 1 - smoothstep(canyon.dist / 22);
    const terrace = Math.sin(k * Math.PI * 5) * 0.14 * k;
    h -= k * 4.8 + terrace;
  }
  if (canyon.dist >= 18 && canyon.dist < 38) {
    const ridgeK = Math.sin(((canyon.dist - 18) / 20) * Math.PI);
    h += ridgeK * 6.5;
  }

  // Ancient dried riverbed channel & lakebed delta with eroded bank shelves
  const river = riverbedFactor(x, z);
  h -= river * 2.4 + Math.sin(river * Math.PI * 3) * 0.1 * river;

  // Ancient lakebed depression around (-58, -86)
  const lakeDist = Math.hypot(x - -58, z - -86);
  if (lakeDist < 26) {
    const lk = 1 - smoothstep(lakeDist / 26);
    h -= lk * 2.6;
  }

  // Flatten Research Station pad & gentle spawn staging zone
  const spawnDist = Math.hypot(x - 0, z - 18);
  const stationDist = Math.hypot(x - STATION_CENTER.x, z - STATION_CENTER.z);
  const targetPadHeight = 1.2;

  if (stationDist < 26) {
    const flatten = 1 - smoothstep(clamp((stationDist - 16) / 10, 0, 1));
    h = lerp(h, targetPadHeight, flatten);
  }
  if (spawnDist < 12) {
    const flatten = 1 - smoothstep(clamp((spawnDist - 6) / 6, 0, 1));
    h = lerp(h, targetPadHeight + 0.15, flatten * 0.85);
  }

  // Underground cave ramp & chamber floor + flanking basalt hill ridges
  const cave = caveProgress(x, z);
  if (cave.dist >= 10 && cave.dist < 28 && cave.t > 0.18) {
    const ridgeBell = Math.sin(((cave.dist - 10) / 18) * Math.PI);
    h += ridgeBell * 6.5 * smoothstep(clamp((cave.t - 0.18) * 3, 0, 1));
  }
  if (cave.dist < 18) {
    const lateral = 1 - smoothstep(cave.dist / 18);
    const desiredCaveFloor = lerp(-0.6, -9.8, smoothstep(cave.t));
    if (cave.t > 0.02) {
      h = lerp(h, desiredCaveFloor, lateral * smoothstep(clamp(cave.t * 3.5, 0, 1)));
    }
  }

  // Outer basin caldera rim beyond 165m so the world ends in natural mountain walls
  const radial = Math.hypot(x, z);
  if (radial > 165) {
    const wallT = clamp((radial - 165) / 85, 0, 1);
    const ridgeNoise = 0.75 + 0.35 * (valueNoise2D(x * 0.025, z * 0.025) * 0.5 + 0.5);
    h += smoothstep(wallT) * 42 * ridgeNoise;
  }

  return h;
}

export function terrainNormalAt(x: number, z: number): { nx: number; ny: number; nz: number; slopeDeg: number } {
  const eps = 0.5;
  const hL = groundHeightAt(x - eps, z);
  const hR = groundHeightAt(x + eps, z);
  const hD = groundHeightAt(x, z - eps);
  const hU = groundHeightAt(x, z + eps);

  const dx = (hR - hL) / (2 * eps);
  const dz = (hU - hD) / (2 * eps);
  const len = Math.hypot(-dx, 1, -dz);
  const nx = -dx / len;
  const ny = 1 / len;
  const nz = -dz / len;
  const slopeDeg = (Math.acos(clamp(ny, -1, 1)) * 180) / Math.PI;
  return { nx, ny, nz, slopeDeg };
}

export type MarsSurfaceType =
  | 'fine_dust'
  | 'loose_sand'
  | 'compact_soil'
  | 'rocky'
  | 'bedrock'
  | 'station_pad';

export function getSurfaceTypeAt(x: number, z: number, slopeDeg?: number): MarsSurfaceType {
  if (Math.hypot(x - STATION_BAY_POS.x, z - STATION_BAY_POS.z) < 5.5) {
    return 'station_pad';
  }
  const slope = slopeDeg ?? terrainNormalAt(x, z).slopeDeg;
  if (isInsideCave(x, z)) return slope > 14 ? 'rocky' : 'bedrock';
  if (slope > 18) return 'bedrock';
  if (slope > 11) return 'rocky';
  if (riverbedFactor(x, z) > 0.35 || Math.hypot(x - -58, z - -86) < 22) {
    return 'compact_soil';
  }
  const sandFactor = valueNoise2D(x * 0.055 + 1.8, z * 0.055 - 2.3);
  if (sandFactor > 0.28) return 'loose_sand';
  if (sandFactor < -0.3) return 'compact_soil';
  return 'fine_dust';
}

export function getBiomeAt(x: number, z: number): string {
  if (isInsideCave(x, z)) return 'Noctis Subsurface Lavatube';
  if (Math.hypot(x - STATION_CENTER.x, z - STATION_CENTER.z) < 32) {
    return 'Outpost Meridian-4 Perimeter';
  }
  if (Math.hypot(x - 78, z - 45) < 38) return 'Endurance Impact Crater';
  if (Math.hypot(x - -58, z - -86) < 28) return 'Ares Vallis Paleolake';
  if (riverbedFactor(x, z) > 0.25) return 'Ancient River Channel';
  if (x > 46 && z < -32) return 'Kasei Stratified Gorge';
  if (Math.hypot(x, z) > 155) return 'Caldera Rim Escarpment';
  return 'Syrtis Regolith Plains';
}
