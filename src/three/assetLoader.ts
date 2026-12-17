import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export interface NormalizedRockAsset {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}

export interface LoadedMarsAssets {
  skyEnvMap: THREE.Texture | null;
  terrainMaps: {
    sandDiff: THREE.Texture;
    sandNor: THREE.Texture;
    sandRough: THREE.Texture;
    sandAo: THREE.Texture;
    rocksDiff: THREE.Texture;
    rocksNor: THREE.Texture;
    rocksRough: THREE.Texture;
  } | null;
  rocks: {
    gravel: NormalizedRockAsset | null;
    climbable: NormalizedRockAsset | null;
    bedrock: NormalizedRockAsset | null;
    strata: NormalizedRockAsset | null;
    yardang: NormalizedRockAsset | null;
  };
  habitatGroup: THREE.Group | null;
  dsnDishGroup: THREE.Group | null;
  vikingLanderGroup: THREE.Group | null;
  dispose: () => void;
}

function configureTexture(
  tex: THREE.Texture,
  isColor: boolean,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number,
): THREE.Texture {
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function prepareLoadedModel(
  root: THREE.Object3D,
  isSoftwareGl: boolean,
  disposables: Array<{ dispose: () => void }>,
): void {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = !isSoftwareGl;
    mesh.receiveShadow = true;
    if (mesh.geometry) {
      disposables.push(mesh.geometry);
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      disposables.push(m);
      const std = m as THREE.MeshPhysicalMaterial;
      // Disable accidental KHR_materials_transmission (e.g. NASA Maya-exported lambertSG) so hulls render solid & fast
      if (typeof std.transmission === 'number' && std.transmission > 0) {
        std.transmission = 0;
        std.transparent = false;
        std.opacity = 1;
        std.roughness = Math.max(std.roughness ?? 0.4, 0.42);
      }
      for (const texKey of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'] as const) {
        const tex = (std as unknown as Record<string, THREE.Texture | null | undefined>)[texKey];
        if (tex) disposables.push(tex);
      }
    }
  });
}

function normalizeRockGltf(
  scene: THREE.Group,
  preferredMeshSubstr: string,
  disposables: Array<{ dispose: () => void }>,
): NormalizedRockAsset | null {
  let chosenMesh: THREE.Mesh | null = null;
  scene.traverse((child) => {
    const m = child as THREE.Mesh;
    if (!m.isMesh) return;
    if (!chosenMesh) chosenMesh = m;
    if (m.name.includes(preferredMeshSubstr)) {
      chosenMesh = m;
    }
  });

  if (!chosenMesh) return null;
  const srcMesh = chosenMesh as THREE.Mesh;
  const geo = srcMesh.geometry.clone();
  srcMesh.updateWorldMatrix(true, false);
  geo.applyMatrix4(srcMesh.matrixWorld);
  geo.computeBoundingBox();
  const box = geo.boundingBox;
  if (!box) {
    geo.dispose();
    return null;
  }

  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);

  // Center X/Z around 0 and align bottom slightly embedded (-0.48) to match MarsWorld rock placement
  const rx = Math.max(0.001, size.x * 0.5);
  const rz = Math.max(0.001, size.z * 0.5);
  const ry = Math.max(0.001, size.y * 0.5);
  const uniformXZ = 1 / Math.max(rx, rz);

  geo.translate(-center.x, -box.min.y, -center.z);
  geo.scale(uniformXZ, 1 / (ry * 1.15), uniformXZ);
  // Shift slightly down so bottom sits embedded into Martian soil without floating
  geo.translate(0, -0.45, 0);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  disposables.push(geo);

  const srcMat = (Array.isArray(srcMesh.material) ? srcMesh.material[0] : srcMesh.material) as
    | THREE.MeshStandardMaterial
    | undefined;

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xffffff),
    map: srcMat?.map ?? null,
    normalMap: srcMat?.normalMap ?? null,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: srcMat?.roughnessMap ?? null,
    aoMap: srcMat?.aoMap ?? null,
    aoMapIntensity: 0.78,
    roughness: 0.92,
    metalness: 0.04,
  });

  if (mat.map) disposables.push(mat.map);
  if (mat.normalMap) disposables.push(mat.normalMap);
  if (mat.roughnessMap) disposables.push(mat.roughnessMap);
  if (mat.aoMap) disposables.push(mat.aoMap);
  disposables.push(mat);

  // Dispose unused LOD geometries/materials from the rest of the GLTF
  scene.traverse((child) => {
    const m = child as THREE.Mesh;
    if (!m.isMesh) return;
    if (m !== srcMesh) {
      m.geometry?.dispose();
    }
  });

  return { geometry: geo, material: mat };
}

function fitModelToFootprint(
  model: THREE.Object3D,
  targetHeight: number,
  maxWidth: number,
): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.add(model);
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(wrapper);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const scaleByH = targetHeight / Math.max(0.001, size.y);
  const scaleByW = maxWidth / Math.max(0.001, Math.max(size.x, size.z));
  const scale = Math.min(scaleByH, scaleByW);

  model.scale.multiplyScalar(scale);
  wrapper.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(wrapper);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);
  model.position.x -= scaledCenter.x;
  model.position.z -= scaledCenter.z;
  model.position.y -= scaledBox.min.y;
  return wrapper;
}

export async function loadMarsRealAssets(
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
): Promise<LoadedMarsAssets> {
  const disposables: Array<{ dispose: () => void }> = [];
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('/draco/');
  dracoLoader.preload();

  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);

  const texLoader = new THREE.TextureLoader();
  const hdrLoader = new HDRLoader();

  const loadTex = (url: string) => texLoader.loadAsync(url);
  const loadGltf = (url: string) => gltfLoader.loadAsync(url);

  const [
    hdrRes,
    sandDiffRes,
    sandNorRes,
    sandRoughRes,
    sandAoRes,
    rocksDiffRes,
    rocksNorRes,
    rocksRoughRes,
    rock1Res,
    rock2Res,
    rock3Res,
    rock5Res,
    rock7Res,
    hab1Res,
    hab2Res,
    dishRes,
    vikingRes,
  ] = await Promise.allSettled([
    hdrLoader.loadAsync('/textures/sky/goegap_1k.hdr'),
    loadTex('/textures/mars/sand_diff.jpg'),
    loadTex('/textures/mars/sand_nor.jpg'),
    loadTex('/textures/mars/sand_rough.jpg'),
    loadTex('/textures/mars/sand_ao.jpg'),
    loadTex('/textures/mars/rocks_diff.jpg'),
    loadTex('/textures/mars/rocks_nor.jpg'),
    loadTex('/textures/mars/rocks_rough.jpg'),
    loadGltf('/models/rocks/moon_rock_01/moon_rock_01.gltf'),
    loadGltf('/models/rocks/moon_rock_02/moon_rock_02.gltf'),
    loadGltf('/models/rocks/moon_rock_03/moon_rock_03.gltf'),
    loadGltf('/models/rocks/moon_rock_05/moon_rock_05.gltf'),
    loadGltf('/models/rocks/rock_07/rock_07.gltf'),
    loadGltf('/models/station/habitat_part1.glb'),
    loadGltf('/models/station/habitat_part2.glb'),
    loadGltf('/models/station/dsn_dish.glb'),
    loadGltf('/models/station/viking_lander.glb'),
  ]);

  dracoLoader.dispose();

  // 1. Sky HDRI PMREM Environment
  let skyEnvMap: THREE.Texture | null = null;
  if (hdrRes.status === 'fulfilled') {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    skyEnvMap = pmrem.fromEquirectangular(hdrRes.value).texture;
    hdrRes.value.dispose();
    pmrem.dispose();
    disposables.push(skyEnvMap);
  }

  // 2. Terrain PBR Textures
  let terrainMaps: LoadedMarsAssets['terrainMaps'] = null;
  if (
    sandDiffRes.status === 'fulfilled' &&
    sandNorRes.status === 'fulfilled' &&
    sandRoughRes.status === 'fulfilled' &&
    sandAoRes.status === 'fulfilled' &&
    rocksDiffRes.status === 'fulfilled' &&
    rocksNorRes.status === 'fulfilled' &&
    rocksRoughRes.status === 'fulfilled'
  ) {
    const sandDiff = configureTexture(sandDiffRes.value, true, 42, 42, maxAniso);
    const sandNor = configureTexture(sandNorRes.value, false, 42, 42, maxAniso);
    const sandRough = configureTexture(sandRoughRes.value, false, 42, 42, maxAniso);
    const sandAo = configureTexture(sandAoRes.value, false, 42, 42, maxAniso);

    const rocksDiff = configureTexture(rocksDiffRes.value, true, 10, 10, maxAniso);
    const rocksNor = configureTexture(rocksNorRes.value, false, 10, 10, maxAniso);
    const rocksRough = configureTexture(rocksRoughRes.value, false, 10, 10, maxAniso);

    disposables.push(sandDiff, sandNor, sandRough, sandAo, rocksDiff, rocksNor, rocksRough);
    terrainMaps = { sandDiff, sandNor, sandRough, sandAo, rocksDiff, rocksNor, rocksRough };
  }

  // 3. Photoscanned Poly Haven Rocks
  const rocks: LoadedMarsAssets['rocks'] = {
    climbable: rock1Res.status === 'fulfilled' ? normalizeRockGltf(rock1Res.value.scene, 'LOD1', disposables) : null,
    gravel: rock2Res.status === 'fulfilled' ? normalizeRockGltf(rock2Res.value.scene, 'LOD1', disposables) : null,
    bedrock: rock3Res.status === 'fulfilled' ? normalizeRockGltf(rock3Res.value.scene, 'LOD1', disposables) : null,
    yardang: rock5Res.status === 'fulfilled' ? normalizeRockGltf(rock5Res.value.scene, 'LOD1', disposables) : null,
    strata: rock7Res.status === 'fulfilled' ? normalizeRockGltf(rock7Res.value.scene, 'LOD1', disposables) : null,
  };

  // 4. NASA Habitat Demonstration Unit (Part 1 + Part 2 combined cleanly)
  let habitatGroup: THREE.Group | null = null;
  if (hab1Res.status === 'fulfilled') {
    const rawHab = new THREE.Group();
    prepareLoadedModel(hab1Res.value.scene, isSoftwareGl, disposables);
    rawHab.add(hab1Res.value.scene);
    if (hab2Res.status === 'fulfilled') {
      prepareLoadedModel(hab2Res.value.scene, isSoftwareGl, disposables);
      rawHab.add(hab2Res.value.scene);
    }
    habitatGroup = fitModelToFootprint(rawHab, 7.6, 13.5);
  }

  // 5. NASA 70-Meter DSN Comms Dish
  let dsnDishGroup: THREE.Group | null = null;
  if (dishRes.status === 'fulfilled') {
    prepareLoadedModel(dishRes.value.scene, isSoftwareGl, disposables);
    dsnDishGroup = fitModelToFootprint(dishRes.value.scene, 11.5, 9.5);
  }

  // 6. NASA Viking Mars Lander (placed at Pathfinder-IX / Viking historical site)
  let vikingLanderGroup: THREE.Group | null = null;
  if (vikingRes.status === 'fulfilled') {
    prepareLoadedModel(vikingRes.value.scene, isSoftwareGl, disposables);
    vikingLanderGroup = fitModelToFootprint(vikingRes.value.scene, 2.2, 3.4);
  }

  return {
    skyEnvMap,
    terrainMaps,
    rocks,
    habitatGroup,
    dsnDishGroup,
    vikingLanderGroup,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
