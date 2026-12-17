import * as THREE from 'three';
import { groundHeightAt, STATION_BAY_POS, STATION_CENTER } from '../game/terrainMath';
import { LoadedMarsAssets } from './assetLoader';
import { ProceduralTextureSet } from './proceduralTextures';

export interface StationCollider {
  x: number;
  z: number;
  radius: number;
}

export interface StationBuildResult {
  group: THREE.Group;
  radarDish: THREE.Group;
  bayBeaconLight: THREE.PointLight;
  colliders: StationCollider[];
  applyRealStationModels: (assets: LoadedMarsAssets) => void;
  dispose: () => void;
}

export function buildAbandonedStation(textures: ProceduralTextureSet, isSoftwareGl: boolean): StationBuildResult {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const group = new THREE.Group();
  const baseY = groundHeightAt(STATION_CENTER.x, STATION_CENTER.z);
  group.position.set(STATION_CENTER.x, baseY, STATION_CENTER.z);

  const colliders: StationCollider[] = [];
  const addCollider = (localX: number, localZ: number, radius: number) => {
    colliders.push({
      x: STATION_CENTER.x + localX,
      z: STATION_CENTER.z + localZ,
      radius,
    });
  };

  // Materials
  const shellMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.stationPanelMap,
      roughness: 0.62,
      metalness: 0.35,
    }),
  );
  const darkMetalMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x2d333d,
      roughness: 0.45,
      metalness: 0.72,
    }),
  );
  const rustyTrussMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x705446,
      roughness: 0.78,
      metalness: 0.48,
    }),
  );
  const solarMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd99b7c, // Dusty tinted solar array
      map: textures.solarPanelMap,
      roughness: 0.42,
      metalness: 0.28,
    }),
  );
  const windowGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x162433,
      roughness: 0.35,
      metalness: 0.1,
      transparent: true,
      opacity: 0.68,
      clearcoat: 0.6,
    }),
  );
  const interiorAmberMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1f2937,
      emissive: new THREE.Color(0xd97706),
      emissiveIntensity: 0.75,
      roughness: 0.5,
    }),
  );
  const padMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.hazardPadMap,
      roughness: 0.78,
      metalness: 0.18,
    }),
  );

  // 1. Procedural Habitat Module Group (swapped cleanly when NASA Habitat GLB finishes loading)
  const proceduralHabGroup = new THREE.Group();
  group.add(proceduralHabGroup);

  const habRadius = 5.4;
  const habWall = new THREE.Mesh(
    track(new THREE.CylinderGeometry(habRadius, habRadius + 0.35, 3.6, 8, 1, false)),
    shellMat,
  );
  habWall.position.set(-2.5, 1.8, -1.5);
  habWall.castShadow = !isSoftwareGl;
  habWall.receiveShadow = true;
  proceduralHabGroup.add(habWall);
  addCollider(-2.5, -1.5, habRadius + 0.7);

  // Domed Roof Cap seated flush with structural collar ring
  const collarRing = new THREE.Mesh(
    track(new THREE.CylinderGeometry(habRadius + 0.16, habRadius + 0.16, 0.36, 8)),
    darkMetalMat,
  );
  collarRing.position.set(-2.5, 3.6, -1.5);
  proceduralHabGroup.add(collarRing);

  const domeRoof = new THREE.Mesh(
    track(new THREE.SphereGeometry(habRadius * 0.98, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5)),
    shellMat,
  );
  domeRoof.scale.set(1, 0.62, 1);
  domeRoof.position.set(-2.5, 3.6, -1.5);
  domeRoof.castShadow = !isSoftwareGl;
  proceduralHabGroup.add(domeRoof);

  // Observation Window Bay
  const obsBay = new THREE.Group();
  obsBay.position.set(-2.5, 1.75, 3.8);
  proceduralHabGroup.add(obsBay);

  const bayFrame = new THREE.Mesh(track(new THREE.BoxGeometry(4.6, 2.5, 1.6)), darkMetalMat);
  obsBay.add(bayFrame);

  const interiorBack = new THREE.Mesh(
    track(new THREE.BoxGeometry(4.1, 2.0, 0.2)),
    track(new THREE.MeshStandardMaterial({ color: 0x3b4452, roughness: 0.85 })),
  );
  interiorBack.position.set(0, 0, 0.45);
  obsBay.add(interiorBack);

  const monitor1 = new THREE.Mesh(track(new THREE.BoxGeometry(0.75, 0.48, 0.14)), interiorAmberMat);
  monitor1.position.set(-1.1, 0.2, 0.62);
  obsBay.add(monitor1);

  const monitor2 = new THREE.Mesh(track(new THREE.BoxGeometry(0.65, 0.42, 0.14)), interiorAmberMat);
  monitor2.position.set(0.1, 0.22, 0.62);
  obsBay.add(monitor2);

  const sampleRack = new THREE.Mesh(track(new THREE.BoxGeometry(0.9, 1.35, 0.35)), rustyTrussMat);
  sampleRack.position.set(1.25, -0.25, 0.62);
  obsBay.add(sampleRack);

  const obsGlass = new THREE.Mesh(track(new THREE.PlaneGeometry(4.2, 1.8)), windowGlassMat);
  obsGlass.position.set(0, 0.08, 0.82);
  obsGlass.renderOrder = 2;
  obsBay.add(obsGlass);

  // Subtle warm interior light spilling near station front
  const labInteriorLight = new THREE.PointLight(0xf59e0b, 2.8, 13, 1.6);
  labInteriorLight.position.set(-2.5, 2.0, 5.2);
  group.add(labInteriorLight);

  // 2. Pressurized Airlock Corridor & Secondary Sample Storage Module (part of procedural fallback)
  const airlockTunnel = new THREE.Mesh(track(new THREE.BoxGeometry(4.2, 2.4, 2.2)), darkMetalMat);
  airlockTunnel.position.set(-9.2, 1.2, -1.5);
  airlockTunnel.castShadow = !isSoftwareGl;
  proceduralHabGroup.add(airlockTunnel);
  addCollider(-7.5, -1.5, 2.8);

  const storagePod = new THREE.Mesh(track(new THREE.CylinderGeometry(2.8, 3.0, 3.1, 6)), shellMat);
  storagePod.position.set(-13.2, 1.55, -1.5);
  storagePod.castShadow = !isSoftwareGl;
  storagePod.receiveShadow = true;
  proceduralHabGroup.add(storagePod);

  const airlockDoor = new THREE.Mesh(track(new THREE.BoxGeometry(0.35, 2.3, 1.9)), rustyTrussMat);
  airlockDoor.position.set(2.9, 1.15, -1.5);
  proceduralHabGroup.add(airlockDoor);

  // 3. Exterior Rover Charging & Maintenance Bay at STATION_BAY_POS (11, -22)
  const bayLocalX = STATION_BAY_POS.x - STATION_CENTER.x;
  const bayLocalZ = STATION_BAY_POS.z - STATION_CENTER.z;

  const padMesh = new THREE.Mesh(track(new THREE.BoxGeometry(8.2, 0.14, 8.2)), padMat);
  padMesh.position.set(bayLocalX, 0.05, bayLocalZ);
  padMesh.receiveShadow = true;
  group.add(padMesh);

  const pillarGeo = track(new THREE.BoxGeometry(0.45, 4.4, 0.45));
  for (const px of [-3.6, 3.6]) {
    const p = new THREE.Mesh(pillarGeo, rustyTrussMat);
    p.position.set(bayLocalX + px, 2.2, bayLocalZ - 2.6);
    p.castShadow = !isSoftwareGl;
    group.add(p);
    addCollider(bayLocalX + px, bayLocalZ - 2.6, 0.55);
  }
  const gantryBeam = new THREE.Mesh(track(new THREE.BoxGeometry(7.8, 0.45, 0.7)), darkMetalMat);
  gantryBeam.position.set(bayLocalX, 4.35, bayLocalZ - 2.6);
  gantryBeam.castShadow = !isSoftwareGl;
  group.add(gantryBeam);

  const chargerBox = new THREE.Mesh(track(new THREE.BoxGeometry(0.85, 1.85, 0.7)), darkMetalMat);
  chargerBox.position.set(bayLocalX + 3.4, 0.95, bayLocalZ + 1.8);
  group.add(chargerBox);
  addCollider(bayLocalX + 3.4, bayLocalZ + 1.8, 0.75);

  const beaconCap = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.18, 12, 10)),
    track(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: new THREE.Color(0x0ea5e9),
        emissiveIntensity: 2.2,
      }),
    ),
  );
  beaconCap.position.set(bayLocalX + 3.4, 2.0, bayLocalZ + 1.8);
  group.add(beaconCap);

  const bayBeaconLight = new THREE.PointLight(0x38bdf8, 4.5, 22, 1.5);
  bayBeaconLight.position.set(bayLocalX, 3.9, bayLocalZ);
  group.add(bayBeaconLight);

  // 4. High-Gain Communications Tower (upgraded with NASA 70m DSN Dish GLB when loaded)
  const towerGroup = new THREE.Group();
  towerGroup.position.set(-14.2, 0, -9.5);
  group.add(towerGroup);
  addCollider(-14.2, -9.5, 2.3);

  const towerBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.7, 1.25, 1.1, 6)), darkMetalMat);
  towerBase.position.set(0, 0.55, 0);
  towerGroup.add(towerBase);

  const mastTower = new THREE.Mesh(track(new THREE.CylinderGeometry(0.28, 0.52, 10.5, 8)), rustyTrussMat);
  mastTower.position.set(0, 5.8, 0);
  mastTower.castShadow = !isSoftwareGl;
  towerGroup.add(mastTower);

  const radarDish = new THREE.Group();
  radarDish.position.set(0, 10.8, 0);
  towerGroup.add(radarDish);

  const bigDishPts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.8, 0.14),
    new THREE.Vector2(1.5, 0.48),
    new THREE.Vector2(2.05, 0.92),
  ];
  const bigDishMat = shellMat.clone();
  bigDishMat.side = THREE.DoubleSide;
  track(bigDishMat);
  const bigDish = new THREE.Mesh(track(new THREE.LatheGeometry(bigDishPts, 24)), bigDishMat);
  bigDish.rotation.x = Math.PI * 0.34;
  radarDish.add(bigDish);

  const towerLight = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.22, 10, 10)),
    track(new THREE.MeshBasicMaterial({ color: 0xf97316 })),
  );
  towerLight.position.set(0, 1.1, 0);
  radarDish.add(towerLight);

  // 5. Abandoned Exterior Solar Array Farm (4 tilted dusty wings)
  const panelGeo = track(new THREE.BoxGeometry(3.8, 0.08, 2.1));
  const standGeo = track(new THREE.CylinderGeometry(0.12, 0.15, 1.25, 8));
  for (let i = 0; i < 4; i++) {
    const px = -12 + i * 4.5;
    const pz = -12.5;
    const stand = new THREE.Mesh(standGeo, darkMetalMat);
    stand.position.set(px, 0.62, pz);
    group.add(stand);

    const panel = new THREE.Mesh(panelGeo, solarMat);
    panel.position.set(px, 1.32, pz);
    panel.rotation.x = 0.42;
    if (i === 2) panel.rotation.z = 0.24;
    panel.castShadow = !isSoftwareGl;
    group.add(panel);
    addCollider(px, pz, 1.6);
  }

  // 6. Scattered Equipment Crates
  const crateGeo = track(new THREE.BoxGeometry(1.15, 0.95, 1.05));
  const cratePositions = [
    [3.8, 4.2, 0.3],
    [4.9, 3.6, -0.4],
    [-8.4, 3.5, 0.7],
    [-10.2, 4.6, 0.15],
  ];
  for (const [cx, cz, rot] of cratePositions) {
    const crate = new THREE.Mesh(crateGeo, rustyTrussMat);
    crate.position.set(cx, 0.48, cz);
    crate.rotation.y = rot;
    crate.castShadow = !isSoftwareGl;
    crate.receiveShadow = true;
    group.add(crate);
    addCollider(cx, cz, 0.85);
  }

  const applyRealStationModels = (assets: LoadedMarsAssets): void => {
    if (assets.habitatGroup) {
      proceduralHabGroup.visible = false;
      const habModel = assets.habitatGroup;
      habModel.position.set(-2.6, 0, -1.5);
      group.add(habModel);
    }

    if (assets.dsnDishGroup) {
      towerBase.visible = true;
      towerBase.scale.set(2.35, 1.4, 2.35);
      towerBase.position.set(0, 0.75, 0);
      mastTower.visible = false;
      bigDish.visible = false;
      radarDish.position.set(0, 0, 0);
      towerLight.position.set(0, 12.6, 0);
      assets.dsnDishGroup.position.set(0, 1.25, 0);
      radarDish.add(assets.dsnDishGroup);
    }
  };

  return {
    group,
    radarDish,
    bayBeaconLight,
    colliders,
    applyRealStationModels,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
