import * as THREE from 'three';
import {
  caveCeilingAt,
  caveProgress,
  fbm2D,
  groundHeightAt,
  ridgedFbm2D,
  riverbedFactor,
  STATION_CENTER,
  terrainNormalAt,
  valueNoise2D,
} from '../game/terrainMath';
import { CollectibleCategory, DiscoverySite, WorldCollectible } from '../game/types';
import { DISCOVERY_SITES, WORLD_COLLECTIBLES } from '../game/worldData';
import { LoadedMarsAssets, NormalizedRockAsset } from './assetLoader';
import { ProceduralTextureSet } from './proceduralTextures';

export interface RockCollider {
  x: number;
  z: number;
  radius: number;
}

export interface ClimbableRockEntry {
  x: number;
  z: number;
  radius: number;
}

export interface SiteVisualHandle {
  site: DiscoverySite;
  group: THREE.Group;
  beaconRing: THREE.Mesh;
  hitProxy: THREE.Mesh;
}

export interface CollectibleVisualHandle {
  item: WorldCollectible;
  group: THREE.Group;
  propMesh: THREE.Mesh;
  ringMesh: THREE.Mesh;
  baseY: number;
}

export interface MarsWorldHandle {
  terrainMesh: THREE.Mesh;
  skyUniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uStormFactor: { value: THREE.Uniform<number>['value'] };
  };
  starsPoints: THREE.Points;
  starsMat: THREE.PointsMaterial;
  phobosMesh: THREE.Mesh;
  deimosMesh: THREE.Mesh;
  dustPoints: THREE.Points;
  dustMat: THREE.PointsMaterial;
  dustPositions: Float32Array;
  dustVelocities: Float32Array;
  rockColliders: RockCollider[];
  climbableRockBounds: ClimbableRockEntry[];
  climbableRaycastTargets: THREE.Object3D[];
  siteHandles: SiteVisualHandle[];
  collectibleHandles: CollectibleVisualHandle[];
  clickableTargets: THREE.Object3D[];
  caveLights: THREE.PointLight[];
  syncCollectiblesVisibility: (collectedIds: ReadonlySet<string>) => void;
  updateWorldMarkers: (timeSec: number, discoveredIds: ReadonlySet<string>, nextClueSiteId: string | null) => void;
  applyRealWorldAssets: (assets: LoadedMarsAssets) => void;
  dispose: () => void;
}

function sculptRockGeometry(
  geo: THREE.BufferGeometry,
  seed: number,
  ySquash: number,
  strataSteps = 0,
): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n1 = Math.sin(vx * 5.7 + vy * 8.3 + vz * 6.1 + seed) * 0.5 + 0.5;
    const n2 = Math.cos(vx * 11.2 - vy * 7.4 + vz * 13.5 + seed * 1.7) * 0.5 + 0.5;
    let factor = 0.74 + n1 * 0.34 + n2 * 0.14;
    if (strataSteps > 0) {
      const band = Math.sin(vy * strataSteps * Math.PI) * 0.08;
      factor += band;
    }
    // Flatten underside slightly so rocks embed naturally into soil
    const sy = vy < 0 ? vy * ySquash * 0.72 : vy * ySquash;
    pos.setXYZ(i, vx * factor, sy * factor, vz * factor);
  }
  geo.computeVertexNormals();
  return geo;
}

export function buildMarsWorld(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): MarsWorldHandle {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // 1. Martian Sky Dome Shader (Atmospheric scattering + sunset Mie halo + dust wash)
  const skyUniforms = {
    uTopColor: { value: new THREE.Color(0x9a5c46) },
    uHorizonColor: { value: new THREE.Color(0xd58a5e) },
    uSunColor: { value: new THREE.Color(0xfff0d4) },
    uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() },
    uStormFactor: { value: 0.05 },
  };

  const skyGeo = track(new THREE.SphereGeometry(520, 32, 20));
  const skyMat = track(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vWorldDir;
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform float uStormFactor;

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.52));
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float sunDisk = smoothstep(0.9985, 0.9996, sunDot);
          float sunHalo = pow(sunDot, 11.0) * 0.42 * (1.0 - uStormFactor * 0.72);
          col += uSunColor * (sunHalo + sunDisk * 1.45);
          vec3 stormTint = vec3(0.74, 0.41, 0.24);
          col = mix(col, stormTint, uStormFactor * (0.48 + 0.42 * (1.0 - h)));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  );
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  // 2. Night Starfield + Phobos & Deimos
  const starCount = 1200;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(Math.random() * 0.95 + 0.05);
    const r = 460;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = track(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starsMat = track(
    new THREE.PointsMaterial({
      color: 0xe2e8f0,
      size: 1.85,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    }),
  );
  const starsPoints = new THREE.Points(starGeo, starsMat);
  scene.add(starsPoints);

  const phobosGeo = track(sculptRockGeometry(new THREE.DodecahedronGeometry(8.5, 1), 3.2, 0.85));
  phobosGeo.scale(1.35, 0.92, 1.05);
  const phobosMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x9e8f85,
      roughness: 0.96,
      metalness: 0.03,
      fog: false,
    }),
  );
  const phobosMesh = new THREE.Mesh(phobosGeo, phobosMat);
  scene.add(phobosMesh);

  const deimosMesh = new THREE.Mesh(
    track(sculptRockGeometry(new THREE.DodecahedronGeometry(3.4, 1), 6.1, 0.9)),
    phobosMat,
  );
  scene.add(deimosMesh);

  // 3. Detailed Multi-Tone Martian Terrain (440m x 440m) with Albedo + Normal + Roughness + AO
  const terrainSize = 440;
  const segs = isSoftwareGl ? 172 : 240;
  const terrainGeo = track(new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs));
  terrainGeo.rotateX(-Math.PI / 2);

  // Copy UV -> UV2 for ambient occlusion map support
  const uvAttr = terrainGeo.attributes.uv;
  terrainGeo.setAttribute('uv2', new THREE.BufferAttribute(new Float32Array(uvAttr.array), 2));

  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cRustPlains = new THREE.Color(0xb65531);
  const cBurntOrange = new THREE.Color(0xc86b3a);
  const cMutedBrown = new THREE.Color(0x744432);
  const cBasaltDust = new THREE.Color(0x4f3026);
  const cPaleSalmon = new THREE.Color(0xd7a882);
  const cDarkCliff = new THREE.Color(0x6d2b1b);
  const cCaveFloor = new THREE.Color(0x231b19);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = groundHeightAt(x, z);
    posAttr.setY(i, y);

    const normal = terrainNormalAt(x, z);
    const river = riverbedFactor(x, z);
    const cave = caveProgress(x, z);
    const lakeDist = Math.hypot(x - -58, z - -86);

    const dustBlend = fbm2D(x * 0.032 + 2.4, z * 0.032 - 1.1, 3) * 0.5 + 0.5;
    const ridgeBand = ridgedFbm2D(x * 0.045, z * 0.045, 2);
    const strataBand = Math.sin(y * 2.6 + valueNoise2D(x * 0.08, z * 0.08) * 1.4) * 0.5 + 0.5;

    tmpColor.copy(cRustPlains).lerp(cBurntOrange, dustBlend * 0.58);
    tmpColor.lerp(cMutedBrown, (1 - dustBlend) * 0.35 + ridgeBand * 0.22);
    if (ridgeBand > 0.55) {
      tmpColor.lerp(cBasaltDust, (ridgeBand - 0.55) * 0.9);
    }
    if (normal.slopeDeg > 13) {
      const cliffT = Math.min(1, (normal.slopeDeg - 13) / 16);
      tmpColor.lerp(cDarkCliff, cliffT * (0.65 + strataBand * 0.35));
    }
    if (river > 0.04) {
      tmpColor.lerp(cPaleSalmon, river * 0.72);
    }
    if (lakeDist < 26) {
      tmpColor.lerp(cPaleSalmon, (1 - lakeDist / 26) * 0.78);
    }
    if (cave.inCorridor) {
      tmpColor.lerp(cCaveFloor, Math.min(1, cave.t * 1.45));
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = track(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: textures.regolithAlbedo,
      normalMap: textures.regolithNormal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: textures.regolithRoughness,
      roughness: 0.95,
      metalness: 0.02,
      aoMap: textures.regolithAo,
      aoMapIntensity: 0.72,
    }),
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // Distant LOD Outer Ring Skirt (extends 218m -> 520m seamlessly from terrain perimeter)
  const outerGeo = track(new THREE.RingGeometry(218, 520, 72, 6));
  outerGeo.rotateX(-Math.PI / 2);
  const outerPos = outerGeo.attributes.position;
  for (let i = 0; i < outerPos.count; i++) {
    const x = outerPos.getX(i);
    const z = outerPos.getZ(i);
    const r = Math.hypot(x, z);
    const edgeY = groundHeightAt((x / r) * 218, (z / r) * 218);
    const blend = Math.min(1, Math.max(0, (r - 218) / 140));
    const mountainY =
      34 +
      Math.sin(x * 0.025) * 10 +
      Math.cos(z * 0.02) * 8 +
      ridgedFbm2D(x * 0.015, z * 0.015, 2) * 14 +
      blend * 22;
    outerPos.setY(i, edgeY * (1 - blend) + mountainY * blend);
  }
  outerGeo.computeVertexNormals();
  const outerMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xa24c2b,
      roughness: 0.96,
      metalness: 0.02,
    }),
  );
  scene.add(new THREE.Mesh(outerGeo, outerMat));

  // 4. Rugged Noctis Subsurface Lavatube Cavern (Deformed Rocky Vaults, Strata & Debris)
  const caveGroup = new THREE.Group();
  const caveRockMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x452b22,
      map: textures.rockAlbedo,
      normalMap: textures.rockNormal,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: textures.rockRoughness,
      roughness: 0.96,
      metalness: 0.03,
      side: THREE.DoubleSide,
    }),
  );
  const caveStrataMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x2d1d19,
      map: textures.rockAlbedo,
      normalMap: textures.rockNormal,
      roughness: 0.95,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
  );
  const caveIceMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xa5f3fc,
      emissive: new THREE.Color(0x0e7490),
      emissiveIntensity: 0.4,
      roughness: 0.18,
      metalness: 0.08,
      clearcoat: 0.9,
      transparent: true,
      opacity: 0.85,
    }),
  );
  const mineralVeinMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd6b588,
      roughness: 0.88,
      metalness: 0.06,
    }),
  );

  const caveLights: THREE.PointLight[] = [];
  const tunnelDirAngle = Math.atan2(-38, -48) + Math.PI / 2;

  // Build overlapping rocky vault segments with 3D organic displacement so walls look rugged, not ribbed cylinders
  for (let step = 0; step <= 13; step++) {
    const t = 0.24 + (step / 13) * 0.76;
    const cx = -86 + (-134 - -86) * t;
    const cz = -85 + (-123 - -85) * t;
    const ceilY = caveCeilingAt(cx, cz) ?? groundHeightAt(cx, cz) + 5.5;
    const floorY = groundHeightAt(cx, cz);
    const radius = t > 0.65 ? 16.0 : 9.8;

    const archGeo = track(
      new THREE.CylinderGeometry(radius, radius * 1.04, 7.6, 18, 4, true, -0.15, Math.PI + 0.3),
    );
    const ap = archGeo.attributes.position;
    for (let v = 0; v < ap.count; v++) {
      const vx = ap.getX(v);
      const vy = ap.getY(v);
      const vz = ap.getZ(v);
      const disp = 0.88 + 0.22 * (Math.sin(vx * 0.55 + vy * 0.8 + step * 1.7) * 0.5 + 0.5);
      ap.setXYZ(v, vx * disp, vy, vz * disp);
    }
    archGeo.computeVertexNormals();

    const arch = new THREE.Mesh(archGeo, step % 2 === 0 ? caveRockMat : caveStrataMat);
    arch.position.set(cx, floorY - 0.3, cz);
    arch.rotation.z = Math.PI / 2;
    arch.rotation.y = tunnelDirAngle;
    arch.scale.set(1, 1, (ceilY - floorY) / radius);
    arch.receiveShadow = true;
    caveGroup.add(arch);

    // Exposed mineral deposits & stalactite/ice formations along interior ledges
    if (step >= 2 && step % 2 === 0) {
      for (const side of [-1, 1]) {
        const perpX = (-38 / 61) * side * (radius * 0.7);
        const perpZ = (48 / 61) * side * (radius * 0.7);
        if (step % 4 === 2) {
          const crystal = new THREE.Mesh(track(new THREE.ConeGeometry(0.48, 2.1, 6)), caveIceMat);
          crystal.position.set(cx + perpX, floorY + 0.85, cz + perpZ);
          crystal.rotation.z = side * 0.32;
          caveGroup.add(crystal);
        } else {
          const depositGeo = track(sculptRockGeometry(new THREE.DodecahedronGeometry(0.85, 1), step + side, 0.6));
          const deposit = new THREE.Mesh(depositGeo, mineralVeinMat);
          deposit.position.set(cx + perpX * 0.92, floorY + 0.4, cz + perpZ * 0.92);
          caveGroup.add(deposit);
        }
      }
    }
  }

  // Jagged overhanging cave entrance rocks, upper brow arch & talus debris around (-92, -90)
  const portalRockMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x5c3324,
      map: textures.rockAlbedo,
      normalMap: textures.rockNormal,
      roughnessMap: textures.rockRoughness,
      roughness: 0.94,
      metalness: 0.04,
    }),
  );
  const portalBoulders: Array<[number, number, number, number, number, number, number?]> = [
    [-85.5, -96.5, 4.8, 4.1, 4.4, 1.1],
    [-99.5, -81.5, 5.0, 4.2, 4.6, 2.4],
    [-94.5, -101.5, 5.6, 3.9, 5.0, 3.7],
    [-105.5, -88.5, 5.8, 4.3, 5.2, 4.9],
    [-89.0, -93.0, 2.1, 1.4, 1.9, 5.5], // Mouth shoulder rock (keeps entry path clear)
    [-96.0, -85.0, 2.2, 1.5, 2.0, 6.2],
    [-94.5, -91.5, 5.2, 2.3, 4.8, 7.1, 4.6], // Natural overhanging cavern brow ledge above mouth
    [-99.0, -95.0, 6.0, 2.6, 5.4, 8.3, 4.4],
  ];
  for (const [bx, bz, sx, sy, sz, sd, elevOverride] of portalBoulders) {
    const bGeo = track(sculptRockGeometry(new THREE.IcosahedronGeometry(1, 2), sd, 0.78, 3));
    const b = new THREE.Mesh(bGeo, portalRockMat);
    const baseH = groundHeightAt(bx, bz);
    b.position.set(bx, baseH + (elevOverride ?? sy * 0.36), bz);
    b.scale.set(sx, sy, sz);
    b.rotation.set(0.18, bx * 0.35, 0.14);
    b.castShadow = !isSoftwareGl;
    b.receiveShadow = true;
    caveGroup.add(b);
  }

  // Natural twilight/cold cave lighting falloff
  const mouthLight = new THREE.PointLight(0x67b8e8, 2.2, 24, 1.6);
  mouthLight.position.set(-106, groundHeightAt(-106, -101) + 4.2, -101);
  caveGroup.add(mouthLight);
  caveLights.push(mouthLight);

  const bioPoolLight = new THREE.PointLight(0x2dd4bf, 4.6, 26, 1.45);
  bioPoolLight.position.set(-132, groundHeightAt(-132, -121) + 2.6, -121);
  caveGroup.add(bioPoolLight);
  caveLights.push(bioPoolLight);

  const bioPoolMesh = new THREE.Mesh(
    track(new THREE.CircleGeometry(4.2, 24)),
    track(
      new THREE.MeshStandardMaterial({
        color: 0x134e4a,
        emissive: new THREE.Color(0x14b8a6),
        emissiveIntensity: 0.72,
        roughness: 0.14,
        metalness: 0.15,
      }),
    ),
  );
  bioPoolMesh.rotation.x = -Math.PI / 2;
  bioPoolMesh.position.set(-132, groundHeightAt(-132, -121) + 0.08, -121);
  caveGroup.add(bioPoolMesh);

  scene.add(caveGroup);

  // 5. Six Geological Rock Categories (Detailed PBR Materials + Climbable Boulders + Contact Shadows)
  const rockMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.rockAlbedo,
      normalMap: textures.rockNormal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: textures.rockRoughness,
      roughness: 0.94,
      metalness: 0.03,
    }),
  );

  // Distinct sculpted geometries per geological class (never one repeated simple polygon)
  const gravelGeo = track(sculptRockGeometry(new THREE.IcosahedronGeometry(1, 0), 1.3, 0.55));
  const climbableGeo = track(sculptRockGeometry(new THREE.IcosahedronGeometry(1, 2), 4.7, 0.52, 2));
  const bedrockGeo = track(sculptRockGeometry(new THREE.IcosahedronGeometry(1, 2), 9.1, 0.88, 3));
  const strataGeo = track(sculptRockGeometry(new THREE.CylinderGeometry(0.95, 1.12, 0.8, 9, 2), 14.3, 0.75, 4));
  const yardangGeo = track(sculptRockGeometry(new THREE.ConeGeometry(1.0, 1.7, 8, 2), 19.8, 0.85, 2));

  const gravelCount = 720;
  const climbableCount = 155;
  const bedrockCount = 115;
  const strataCount = 90;
  const yardangCount = 65;

  const gravelInstanced = new THREE.InstancedMesh(gravelGeo, rockMat, gravelCount);
  gravelInstanced.receiveShadow = true;

  const climbableInstanced = new THREE.InstancedMesh(climbableGeo, rockMat, climbableCount);
  climbableInstanced.castShadow = !isSoftwareGl;
  climbableInstanced.receiveShadow = true;

  const bedrockInstanced = new THREE.InstancedMesh(bedrockGeo, rockMat, bedrockCount);
  bedrockInstanced.castShadow = !isSoftwareGl;
  bedrockInstanced.receiveShadow = true;

  const strataInstanced = new THREE.InstancedMesh(strataGeo, rockMat, strataCount);
  strataInstanced.castShadow = !isSoftwareGl;
  strataInstanced.receiveShadow = true;

  const yardangInstanced = new THREE.InstancedMesh(yardangGeo, rockMat, yardangCount);
  yardangInstanced.castShadow = !isSoftwareGl;
  yardangInstanced.receiveShadow = true;

  const rockShadowGeo = track(new THREE.PlaneGeometry(2.4, 2.4));
  rockShadowGeo.rotateX(-Math.PI / 2);
  const rockShadowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }),
  );
  const rockShadowInstanced = new THREE.InstancedMesh(
    rockShadowGeo,
    rockShadowMat,
    climbableCount + bedrockCount + strataCount,
  );

  const dummy = new THREE.Object3D();
  const shadowDummy = new THREE.Object3D();
  const rockColor = new THREE.Color();
  const rockColliders: RockCollider[] = [];
  const climbableRockBounds: ClimbableRockEntry[] = [];
  const climbableRaycastTargets: THREE.Object3D[] = [climbableInstanced, strataInstanced];

  let seed = 17;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const isClearZone = (rx: number, rz: number, minSpawnDist = 8.5): boolean => {
    if (Math.hypot(rx - 0, rz - 18) < minSpawnDist) return false;
    if (Math.hypot(rx - STATION_CENTER.x, rz - STATION_CENTER.z) < 24.5) return false;
    if (caveProgress(rx, rz).dist < 9.5) return false;
    for (const site of DISCOVERY_SITES) {
      if (Math.hypot(rx - site.x, rz - site.z) < 6.0) return false;
    }
    return true;
  };

  const applyRockTint = (inst: THREE.InstancedMesh, idx: number, paletteBias: number) => {
    // Use properly calibrated linear-space values so rocks render as deep rusty iron-basalt & sandstone
    const shade = 0.78 + rand() * 0.44;
    if (paletteBias < 0.33) {
      // Rusty oxidized basalt
      rockColor.setRGB(0.24 * shade, 0.08 * shade, 0.042 * shade);
    } else if (paletteBias < 0.66) {
      // Muted brown-umber mudstone / ochre strata
      rockColor.setRGB(0.28 * shade, 0.125 * shade, 0.07 * shade);
    } else {
      // Darker vesicular volcanic rock
      rockColor.setRGB(0.14 * shade, 0.068 * shade, 0.048 * shade);
    }
    inst.setColorAt(idx, rockColor);
  };

  // Place Category 1: Small Gravel & Angular Loose Stones
  let idx = 0;
  while (idx < gravelCount) {
    const rx = (rand() - 0.5) * 310;
    const rz = (rand() - 0.5) * 310;
    if (Math.hypot(rx - STATION_CENTER.x, rz - STATION_CENTER.z) < 21) continue;
    const ry = groundHeightAt(rx, rz);
    const s = 0.12 + rand() * 0.24;
    dummy.position.set(rx, ry + s * 0.18, rz);
    dummy.rotation.set((rand() - 0.5) * 0.4, rand() * Math.PI * 2, (rand() - 0.5) * 0.4);
    dummy.scale.set(s * (0.9 + rand() * 0.6), s * (0.5 + rand() * 0.4), s * (0.9 + rand() * 0.6));
    dummy.updateMatrix();
    gravelInstanced.setMatrixAt(idx, dummy.matrix);
    applyRockTint(gravelInstanced, idx, rand());
    idx++;
  }

  // Place Category 2: Climbable Medium Angular Boulders (first 4 near spawn; hero[0] sits directly on FL path north of spawn!)
  const heroClimbables: Array<[number, number, number, number, number]> = [
    [-1.12, 12.6, 0.92, 0.42, 0.92], // Directly ahead of FL wheel when driving straight North from (0, 18)
    [4.4, 9.2, 1.05, 0.38, 0.9],
    [-6.2, 15.8, 1.15, 0.42, 1.0],
    [7.5, 22.0, 1.1, 0.34, 0.95],
  ];
  let shadowIdx = 0;
  for (let c = 0; c < climbableCount; c++) {
    let rx = 0;
    let rz = 0;
    let sx = 0;
    let sy = 0;
    let sz = 0;

    if (c < heroClimbables.length) {
      [rx, rz, sx, sy, sz] = heroClimbables[c];
    } else {
      do {
        rx = (rand() - 0.5) * 320;
        rz = (rand() - 0.5) * 320;
      } while (!isClearZone(rx, rz, 7.5));
      const base = 0.62 + rand() * 0.72;
      sx = base * (0.9 + rand() * 0.45);
      sy = 0.26 + rand() * 0.28;
      sz = base * (0.9 + rand() * 0.45);
    }

    const ry = groundHeightAt(rx, rz);
    dummy.position.set(rx, ry + sy * 0.26, rz);
    dummy.rotation.set((rand() - 0.5) * 0.16, rand() * Math.PI * 2, (rand() - 0.5) * 0.16);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    climbableInstanced.setMatrixAt(c, dummy.matrix);
    applyRockTint(climbableInstanced, c, rand());

    const boundR = Math.max(sx, sz) * 1.18;
    climbableRockBounds.push({ x: rx, z: rz, radius: boundR });

    shadowDummy.position.set(rx, ry + 0.03, rz);
    shadowDummy.rotation.set(0, 0, 0);
    shadowDummy.scale.set(sx * 1.05, 1, sz * 1.05);
    shadowDummy.updateMatrix();
    rockShadowInstanced.setMatrixAt(shadowIdx++, shadowDummy.matrix);
  }

  // Place Category 3: Large Exposed Bedrock Crags (blocking colliders)
  for (let b = 0; b < bedrockCount; b++) {
    let rx = 0;
    let rz = 0;
    do {
      rx = (rand() - 0.5) * 325;
      rz = (rand() - 0.5) * 325;
    } while (!isClearZone(rx, rz, 12.5));

    const ry = groundHeightAt(rx, rz);
    const base = 1.2 + rand() * 1.45;
    const sx = base * (0.85 + rand() * 0.4);
    const sy = base * (0.72 + rand() * 0.55);
    const sz = base * (0.85 + rand() * 0.4);

    dummy.position.set(rx, ry + sy * 0.34, rz);
    dummy.rotation.set((rand() - 0.5) * 0.25, rand() * Math.PI * 2, (rand() - 0.5) * 0.25);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    bedrockInstanced.setMatrixAt(b, dummy.matrix);
    applyRockTint(bedrockInstanced, b, rand());

    rockColliders.push({ x: rx, z: rz, radius: Math.max(sx, sz) * 0.78 });

    shadowDummy.position.set(rx, ry + 0.035, rz);
    shadowDummy.scale.set(sx * 1.15, 1, sz * 1.15);
    shadowDummy.updateMatrix();
    rockShadowInstanced.setMatrixAt(shadowIdx++, shadowDummy.matrix);
  }

  // Place Category 4: Layered Sedimentary Strata Slabs (climbable low benches along riverbeds, gorges & craters)
  for (let s = 0; s < strataCount; s++) {
    let rx = 0;
    let rz = 0;
    do {
      rx = (rand() - 0.5) * 310;
      rz = (rand() - 0.5) * 310;
    } while (!isClearZone(rx, rz, 10));

    const ry = groundHeightAt(rx, rz);
    const sx = 1.1 + rand() * 1.3;
    const sy = 0.28 + rand() * 0.34;
    const sz = 1.0 + rand() * 1.2;

    dummy.position.set(rx, ry + sy * 0.24, rz);
    dummy.rotation.set((rand() - 0.5) * 0.12, rand() * Math.PI * 2, (rand() - 0.5) * 0.12);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    strataInstanced.setMatrixAt(s, dummy.matrix);
    applyRockTint(strataInstanced, s, 0.45); // Sedimentary ochre/brown bias

    climbableRockBounds.push({ x: rx, z: rz, radius: Math.max(sx, sz) * 1.2 });

    shadowDummy.position.set(rx, ry + 0.03, rz);
    shadowDummy.scale.set(sx * 1.08, 1, sz * 1.08);
    shadowDummy.updateMatrix();
    rockShadowInstanced.setMatrixAt(shadowIdx++, shadowDummy.matrix);
  }

  // Place Category 5: Wind-Eroded Yardang / Hoodoo Formations (aligned along prevailing wind)
  for (let y = 0; y < yardangCount; y++) {
    let rx = 0;
    let rz = 0;
    do {
      rx = (rand() - 0.5) * 320;
      rz = (rand() - 0.5) * 320;
    } while (!isClearZone(rx, rz, 15));

    const ry = groundHeightAt(rx, rz);
    const sx = 0.8 + rand() * 0.9;
    const sy = 1.1 + rand() * 1.35;
    const sz = 1.4 + rand() * 1.5;

    dummy.position.set(rx, ry + sy * 0.36, rz);
    dummy.rotation.set((rand() - 0.5) * 0.14, 0.42 + (rand() - 0.5) * 0.25, (rand() - 0.5) * 0.14);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    yardangInstanced.setMatrixAt(y, dummy.matrix);
    applyRockTint(yardangInstanced, y, 0.2);

    rockColliders.push({ x: rx, z: rz, radius: Math.max(sx, sz) * 0.65 });
  }

  for (const inst of [
    gravelInstanced,
    climbableInstanced,
    bedrockInstanced,
    strataInstanced,
    yardangInstanced,
    rockShadowInstanced,
  ]) {
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    scene.add(inst);
  }
  climbableInstanced.computeBoundingBox();
  strataInstanced.computeBoundingBox();

  // 6. Hero Discovery Site Formations & Interactive Survey Beacons
  const siteHandles: SiteVisualHandle[] = [];
  const clickableTargets: THREE.Object3D[] = [];

  const ringGeo = track(new THREE.RingGeometry(1.8, 2.15, 28));
  ringGeo.rotateX(-Math.PI / 2);

  let oldLanderSiteGroup: THREE.Group | null = null;
  let proceduralLanderGroup: THREE.Group | null = null;

  for (const site of DISCOVERY_SITES) {
    const sg = new THREE.Group();
    const sy = groundHeightAt(site.x, site.z);
    sg.position.set(site.x, sy, site.z);

    if (site.id === 'site_old_lander') {
      oldLanderSiteGroup = sg;
      proceduralLanderGroup = new THREE.Group();
      const deck = new THREE.Mesh(
        track(new THREE.CylinderGeometry(1.2, 1.35, 0.55, 6)),
        track(new THREE.MeshStandardMaterial({ color: 0xffffff, map: textures.kaptonMap, roughness: 0.35, metalness: 0.85 })),
      );
      deck.position.y = 0.55;
      deck.rotation.set(0.22, 0.4, -0.18);
      proceduralLanderGroup.add(deck);
      for (let p = 0; p < 3; p++) {
        const wing = new THREE.Mesh(
          track(new THREE.BoxGeometry(1.4, 0.05, 0.8)),
          track(new THREE.MeshStandardMaterial({ color: 0x9c6244, map: textures.solarPanelMap, roughness: 0.5 })),
        );
        const a = (p * Math.PI * 2) / 3;
        wing.position.set(Math.cos(a) * 1.6, 0.35, Math.sin(a) * 1.6);
        wing.rotation.set(0.3, a, 0.25);
        proceduralLanderGroup.add(wing);
      }
      sg.add(proceduralLanderGroup);
    } else if (site.id === 'site_abandoned_drone') {
      const body = new THREE.Mesh(
        track(new THREE.BoxGeometry(1.1, 0.42, 0.75)),
        track(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.6 })),
      );
      body.position.y = 0.4;
      body.rotation.set(-0.28, 0.7, 0.42);
      sg.add(body);
      const blade = new THREE.Mesh(
        track(new THREE.BoxGeometry(2.6, 0.03, 0.14)),
        track(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.3, metalness: 0.7 })),
      );
      blade.position.y = 0.75;
      blade.rotation.y = 0.5;
      sg.add(blade);
    } else if (site.id === 'site_crater_meteorite') {
      const metGeo = track(sculptRockGeometry(new THREE.IcosahedronGeometry(1.45, 2), 2.5, 0.82));
      const met = new THREE.Mesh(
        metGeo,
        track(new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.36, metalness: 0.86 })),
      );
      met.position.y = 0.82;
      sg.add(met);
    } else if (site.id === 'site_crystal_geode') {
      const baseRockGeo = track(sculptRockGeometry(new THREE.IcosahedronGeometry(1.6, 2), 8.2, 0.65));
      const baseRock = new THREE.Mesh(baseRockGeo, rockMat);
      baseRock.position.y = 0.65;
      sg.add(baseRock);
      const crystMat = track(
        new THREE.MeshPhysicalMaterial({
          color: 0xe0f2fe,
          emissive: new THREE.Color(0x0284c7),
          emissiveIntensity: 0.25,
          roughness: 0.1,
          clearcoat: 1,
        }),
      );
      for (let c = 0; c < 5; c++) {
        const shard = new THREE.Mesh(track(new THREE.ConeGeometry(0.24, 1.25, 5)), crystMat);
        shard.position.set(Math.cos(c * 1.2) * 0.55, 1.35, Math.sin(c * 1.2) * 0.55);
        shard.rotation.set(0.35 * Math.cos(c), 0, 0.35 * Math.sin(c));
        sg.add(shard);
      }
    } else {
      const tint =
        site.category === 'living_organism'
          ? 0x2dd4bf
          : site.category === 'biological_clue'
            ? 0xa16248
            : site.category === 'subsurface'
              ? 0x5c4d49
              : 0xb97a56;
      const outcropMat = track(
        new THREE.MeshStandardMaterial({
          color: tint,
          map: textures.rockAlbedo,
          normalMap: textures.rockNormal,
          roughnessMap: textures.rockRoughness,
          roughness: 0.92,
          metalness: 0.04,
        }),
      );
      for (let k = 0; k < 4; k++) {
        const slabGeo = track(
          sculptRockGeometry(
            new THREE.CylinderGeometry(1.5 - k * 0.25, 1.8 - k * 0.2, 0.52, 9, 2),
            k * 3.1,
            0.9,
            2,
          ),
        );
        const slab = new THREE.Mesh(slabGeo, outcropMat);
        slab.position.set((k % 2 === 0 ? 0.3 : -0.3) * k * 0.35, 0.24 + k * 0.36, (k - 1.5) * 0.2);
        slab.rotation.y = k * 0.65;
        slab.castShadow = !isSoftwareGl;
        slab.receiveShadow = true;
        sg.add(slab);
      }
    }

    const ringColor =
      site.category === 'living_organism'
        ? 0x2dd4bf
        : site.category === 'biological_clue'
          ? 0xf59e0b
          : site.category === 'subsurface'
            ? 0x38bdf8
            : 0xfb923c;
    const ringMat = track(
      new THREE.MeshBasicMaterial({
        color: ringColor,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const beaconRing = new THREE.Mesh(ringGeo, ringMat);
    beaconRing.position.y = 0.12;
    sg.add(beaconRing);

    const hitProxy = new THREE.Mesh(
      track(new THREE.CylinderGeometry(2.6, 2.6, 3.2, 8)),
      track(new THREE.MeshBasicMaterial({ visible: false })),
    );
    hitProxy.position.y = 1.4;
    hitProxy.userData.siteId = site.id;
    sg.add(hitProxy);
    clickableTargets.push(hitProxy);

    scene.add(sg);
    siteHandles.push({ site, group: sg, beaconRing, hitProxy });
  }

  // 7. Wind-Blown Dust & Storm Particle System
  const dustCount = 1200;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustVelocities = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = (Math.random() - 0.5) * 140;
    dustPositions[i * 3 + 1] = Math.random() * 18;
    dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 140;
    dustVelocities[i * 3] = 0.7 + Math.random() * 0.6;
    dustVelocities[i * 3 + 1] = (Math.random() - 0.5) * 0.25;
    dustVelocities[i * 3 + 2] = 0.2 + Math.random() * 0.4;
  }
  const dustGeo = track(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustMat = track(
    new THREE.PointsMaterial({
      map: textures.dustSpriteMap,
      color: 0xe39b74,
      size: 1.45,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    }),
  );
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.frustumCulled = false;
  scene.add(dustPoints);

  // 8. Glowing 3D World Collectibles (Rocks, Crystals, Minerals, Meteorites, Bio Drops)
  const collectibleHandles: CollectibleVisualHandle[] = [];
  const collectRingGeo = track(new THREE.RingGeometry(0.62, 0.86, 20));
  collectRingGeo.rotateX(-Math.PI / 2);

  const collectGeos: Record<CollectibleCategory, THREE.BufferGeometry> = {
    rock: track(sculptRockGeometry(new THREE.DodecahedronGeometry(0.36, 0), 1.4, 0.78)),
    soil: track(new THREE.CylinderGeometry(0.3, 0.38, 0.32, 10)),
    mineral: track(new THREE.OctahedronGeometry(0.36, 0)),
    crystal: track(new THREE.ConeGeometry(0.24, 0.72, 6)),
    meteorite: track(sculptRockGeometry(new THREE.IcosahedronGeometry(0.36, 1), 3.9, 0.85)),
    unusual: track(new THREE.TorusKnotGeometry(0.22, 0.08, 36, 8)),
    bio: track(new THREE.SphereGeometry(0.3, 14, 12)),
  };

  const collectColors: Record<CollectibleCategory, { base: number; glow: number }> = {
    rock: { base: 0xd97757, glow: 0xf97316 },
    soil: { base: 0xfbbf24, glow: 0xf59e0b },
    mineral: { base: 0x60a5fa, glow: 0x3b82f6 },
    crystal: { base: 0x38bdf8, glow: 0x0ea5e9 },
    meteorite: { base: 0x94a3b8, glow: 0xe2e8f0 },
    unusual: { base: 0xc084fc, glow: 0xa855f7 },
    bio: { base: 0x2dd4bf, glow: 0x14b8a6 },
  };

  const collectMats: Record<CollectibleCategory, THREE.MeshStandardMaterial> = {
    rock: track(new THREE.MeshStandardMaterial({ color: collectColors.rock.base, emissive: collectColors.rock.glow, emissiveIntensity: 0.45, roughness: 0.45, metalness: 0.2 })),
    soil: track(new THREE.MeshStandardMaterial({ color: collectColors.soil.base, emissive: collectColors.soil.glow, emissiveIntensity: 0.42, roughness: 0.7, metalness: 0.08 })),
    mineral: track(new THREE.MeshStandardMaterial({ color: collectColors.mineral.base, emissive: collectColors.mineral.glow, emissiveIntensity: 0.65, roughness: 0.25, metalness: 0.7 })),
    crystal: track(new THREE.MeshStandardMaterial({ color: collectColors.crystal.base, emissive: collectColors.crystal.glow, emissiveIntensity: 0.85, roughness: 0.12, metalness: 0.25 })),
    meteorite: track(new THREE.MeshStandardMaterial({ color: collectColors.meteorite.base, emissive: collectColors.meteorite.glow, emissiveIntensity: 0.4, roughness: 0.28, metalness: 0.85 })),
    unusual: track(new THREE.MeshStandardMaterial({ color: collectColors.unusual.base, emissive: collectColors.unusual.glow, emissiveIntensity: 0.82, roughness: 0.2, metalness: 0.65 })),
    bio: track(new THREE.MeshStandardMaterial({ color: collectColors.bio.base, emissive: collectColors.bio.glow, emissiveIntensity: 1.05, roughness: 0.15, metalness: 0.1 })),
  };

  for (const item of WORLD_COLLECTIBLES) {
    const cg = new THREE.Group();
    const gy = groundHeightAt(item.x, item.z);
    cg.position.set(item.x, gy, item.z);

    const propMesh = new THREE.Mesh(collectGeos[item.category], collectMats[item.category]);
    propMesh.position.y = 0.62;
    propMesh.castShadow = !isSoftwareGl;
    cg.add(propMesh);

    const ringMat = track(
      new THREE.MeshBasicMaterial({
        color: collectColors[item.category].glow,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const ringMesh = new THREE.Mesh(collectRingGeo, ringMat);
    ringMesh.position.y = 0.1;
    cg.add(ringMesh);

    scene.add(cg);
    collectibleHandles.push({ item, group: cg, propMesh, ringMesh, baseY: gy });
  }

  const syncCollectiblesVisibility = (collectedIds: ReadonlySet<string>): void => {
    for (const h of collectibleHandles) {
      h.group.visible = !collectedIds.has(h.item.id);
    }
  };

  const updateWorldMarkers = (
    timeSec: number,
    discoveredIds: ReadonlySet<string>,
    nextClueSiteId: string | null,
  ): void => {
    // Gentle hover & spin on world collectibles so kids can easily spot pickups
    for (let i = 0; i < collectibleHandles.length; i++) {
      const ch = collectibleHandles[i];
      if (!ch.group.visible) continue;
      const phase = timeSec * 2.2 + i * 0.7;
      ch.propMesh.position.y = 0.62 + Math.sin(phase) * 0.14;
      ch.propMesh.rotation.y = timeSec * 1.15 + i;
      const ringScale = 0.94 + Math.sin(phase * 1.2) * 0.12;
      ch.ringMesh.scale.set(ringScale, ringScale, 1);
    }

    // Pulse beacon rings on discovery sites (highlight next clue strongly!)
    for (let i = 0; i < siteHandles.length; i++) {
      const sh = siteHandles[i];
      const mat = sh.beaconRing.material as THREE.MeshBasicMaterial;
      if (sh.site.id === nextClueSiteId) {
        const pulse = 1.0 + Math.sin(timeSec * 4.0) * 0.18;
        sh.beaconRing.scale.set(pulse, pulse, 1);
        mat.opacity = 0.72 + Math.sin(timeSec * 4.0) * 0.2;
      } else {
        sh.beaconRing.scale.set(1, 1, 1);
        mat.opacity = discoveredIds.has(sh.site.id) ? 0.16 : 0.46;
      }
    }
  };

  const applyRealWorldAssets = (assets: LoadedMarsAssets): void => {
    if (assets.terrainMaps) {
      const maps = assets.terrainMaps;
      terrainMat.map = maps.sandDiff;
      terrainMat.normalMap = maps.sandNor;
      terrainMat.normalScale.set(1.25, 1.25);
      terrainMat.roughnessMap = maps.sandRough;
      terrainMat.aoMap = maps.sandAo;
      terrainMat.aoMapIntensity = 0.68;
      // Brighten slightly because vertexColors multiply against sand_diff albedo
      terrainMat.color.setRGB(1.38, 1.26, 1.18);
      terrainMat.needsUpdate = true;

      outerMat.map = maps.rocksDiff;
      outerMat.normalMap = maps.rocksNor;
      outerMat.roughnessMap = maps.rocksRough;
      outerMat.color.setHex(0xc97450);
      outerMat.needsUpdate = true;

      for (const cm of [caveRockMat, caveStrataMat, portalRockMat]) {
        cm.map = maps.rocksDiff;
        cm.normalMap = maps.rocksNor;
        cm.roughnessMap = maps.rocksRough;
        cm.needsUpdate = true;
      }
    }

    // Re-tint InstancedMesh rocks to warm Martian rust/ochre/basalt so photoscanned textures stay vibrant
    let tintSeed = 91;
    const nextTintRand = () => {
      tintSeed = (tintSeed * 16807) % 2147483647;
      return (tintSeed - 1) / 2147483646;
    };
    const swapRockCategory = (
      inst: THREE.InstancedMesh,
      asset: NormalizedRockAsset | null,
      biasOverride?: number,
    ) => {
      if (!asset) return;
      inst.geometry = asset.geometry;
      inst.material = asset.material;
      const c = new THREE.Color();
      for (let i = 0; i < inst.count; i++) {
        const shade = 0.78 + nextTintRand() * 0.34;
        const b = biasOverride ?? nextTintRand();
        if (b < 0.35) {
          c.setRGB(0.76 * shade, 0.31 * shade, 0.19 * shade); // Deep Martian rust
        } else if (b < 0.7) {
          c.setRGB(0.68 * shade, 0.37 * shade, 0.24 * shade); // Iron sandstone
        } else {
          c.setRGB(0.54 * shade, 0.27 * shade, 0.21 * shade); // Dark basalt
        }
        inst.setColorAt(i, c);
      }
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.computeBoundingBox();
    };

    swapRockCategory(gravelInstanced, assets.rocks.gravel);
    swapRockCategory(climbableInstanced, assets.rocks.climbable);
    swapRockCategory(bedrockInstanced, assets.rocks.bedrock);
    swapRockCategory(strataInstanced, assets.rocks.strata, 0.45);
    swapRockCategory(yardangInstanced, assets.rocks.yardang, 0.2);

    if (assets.vikingLanderGroup && oldLanderSiteGroup) {
      if (proceduralLanderGroup) {
        proceduralLanderGroup.visible = false;
      }
      const lander = assets.vikingLanderGroup;
      lander.position.set(0, 0, 0);
      lander.rotation.y = 0.45;
      oldLanderSiteGroup.add(lander);
    }
  };

  return {
    terrainMesh,
    skyUniforms,
    starsPoints,
    starsMat,
    phobosMesh,
    deimosMesh,
    dustPoints,
    dustMat,
    dustPositions,
    dustVelocities,
    rockColliders,
    climbableRockBounds,
    climbableRaycastTargets,
    siteHandles,
    collectibleHandles,
    clickableTargets,
    caveLights,
    syncCollectiblesVisibility,
    updateWorldMarkers,
    applyRealWorldAssets,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
