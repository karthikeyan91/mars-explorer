import * as THREE from 'three';
import { ROVER_WHEEL_RADIUS, SuspensionState } from '../game/suspensionPhysics';
import { ProceduralTextureSet } from './proceduralTextures';

export interface RoverWheelRig {
  index: number;
  side: -1 | 1; // -1 left, +1 right
  axle: 'front' | 'mid' | 'rear';
  localX: number;
  localZ: number;
  hubPivot: THREE.Group;
  steerPivot: THREE.Group;
  spinGroup: THREE.Group;
  hydraulicCylinder: THREE.Mesh;
  hydraulicPiston: THREE.Mesh;
  wheelShadow: THREE.Mesh;
}

export interface SideLinkageRig {
  side: -1 | 1;
  diffPivotPos: THREE.Vector3;
  bogieDrum: THREE.Mesh;
  rockerFrontTube: THREE.Mesh;
  rockerRearTube: THREE.Mesh;
  bogieMidTube: THREE.Mesh;
  bogieRearTube: THREE.Mesh;
  hydraulicDamper: THREE.Mesh;
}

export interface RoverRig {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  wheels: RoverWheelRig[];
  sideLinkages: [SideLinkageRig, SideLinkageRig];
  mastHead: THREE.Group;
  navCamAnchor: THREE.Object3D;
  highGainDish: THREE.Group;
  armShoulder: THREE.Group;
  armElbow: THREE.Group;
  armTurret: THREE.Group;
  drillBit: THREE.Mesh;
  solarDustOverlayMat: THREE.MeshStandardMaterial;
  headlightSpots: THREE.SpotLight[];
  headlightEmissiveMat: THREE.MeshStandardMaterial;
  instrumentLaserBeam: THREE.Mesh;
  thrusterPointLight: THREE.PointLight;
  thrusterCorners: Array<{ localX: number; localY: number; localZ: number }>;
  updateSuspensionVisuals: (state: SuspensionState) => void;
  updateThrusterVisuals: (active: boolean, intensity: number, timeSec: number) => void;
  dispose: () => void;
}

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _yUp = new THREE.Vector3(0, 1, 0);

function orientUnitCylinderBetween(
  mesh: THREE.Mesh,
  a: THREE.Vector3,
  b: THREE.Vector3,
): void {
  _dir.subVectors(b, a);
  const len = _dir.length();
  if (len < 0.0001) return;
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  _dir.divideScalar(len);
  mesh.quaternion.setFromUnitVectors(_yUp, _dir);
  mesh.scale.set(1, len, 1);
}

export function buildMarsRover(textures: ProceduralTextureSet, isSoftwareGl: boolean): RoverRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  chassisGroup.position.y = 0.72;
  root.add(chassisGroup);

  // Calibrated PBR Materials matching Perseverance/Curiosity warm-titanium & charcoal-anodized finish
  const warmChassisMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe3ddd3,
      roughness: 0.44,
      metalness: 0.14,
    }),
  );
  const sandstoneMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xcfc2af,
      roughness: 0.48,
      metalness: 0.18,
    }),
  );
  const brushedSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xa6aeb8,
      roughness: 0.24,
      metalness: 0.86,
    }),
  );
  const chromePistonMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd8dee6,
      roughness: 0.14,
      metalness: 0.94,
    }),
  );
  const darkCharcoalMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1e2126,
      roughness: 0.44,
      metalness: 0.68,
    }),
  );
  const bronzeFoilMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xb08b57,
      map: textures.kaptonMap,
      bumpMap: textures.kaptonBump,
      bumpScale: 0.02,
      roughness: 0.34,
      metalness: 0.62,
    }),
  );
  const solarMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.solarPanelMap,
      roughness: 0.2,
      metalness: 0.38,
    }),
  );
  const solarDustOverlayMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xb95c34,
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const openWheelTreadMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.tireTreadMap,
      bumpMap: textures.tireTreadBump,
      bumpScale: 0.03,
      roughness: 0.6,
      metalness: 0.52,
      side: THREE.DoubleSide,
    }),
  );
  const lensGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x0b2239,
      roughness: 0.08,
      metalness: 0.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    }),
  );
  const amberPortMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd97706,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 0.45,
      roughness: 0.3,
      metalness: 0.2,
    }),
  );
  const headlightEmissiveMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xeef8ff,
      emissive: new THREE.Color(0xdbeafe),
      emissiveIntensity: 2.2,
      roughness: 0.15,
      metalness: 0.1,
    }),
  );
  const tailLightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: new THREE.Color(0xef4444),
      emissiveIntensity: 1.4,
      roughness: 0.3,
    }),
  );

  // 1. Primary Warm-Titanium Avionics Hull (WEB) with Tapered Nose
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-0.46, -0.92);
  hullShape.lineTo(0.46, -0.92);
  hullShape.lineTo(0.56, -0.44);
  hullShape.lineTo(0.56, 0.88);
  hullShape.lineTo(-0.56, 0.88);
  hullShape.lineTo(-0.56, -0.44);
  hullShape.closePath();

  const hullGeo = track(
    new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.42,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    }),
  );
  hullGeo.rotateX(Math.PI / 2);
  const hullMesh = new THREE.Mesh(hullGeo, warmChassisMat);
  hullMesh.position.y = 0.41;
  hullMesh.castShadow = !isSoftwareGl;
  hullMesh.receiveShadow = true;
  chassisGroup.add(hullMesh);

  // Lower dark belly structural frame + bronze thermal undertray
  const bellyMesh = new THREE.Mesh(track(new THREE.BoxGeometry(0.98, 0.14, 1.66)), bronzeFoilMat);
  bellyMesh.position.set(0, 0.01, 0.02);
  bellyMesh.castShadow = !isSoftwareGl;
  chassisGroup.add(bellyMesh);

  // Upper deck equipment plate & structural rails
  const upperDeckPlate = new THREE.Mesh(track(new THREE.BoxGeometry(0.96, 0.04, 1.56)), sandstoneMat);
  upperDeckPlate.position.set(0, 0.45, 0.04);
  chassisGroup.add(upperDeckPlate);

  // Differential Gearbox Pivot Bar spanning left-right rocker hubs across chassis belly
  const diffCrossBar = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.032, 0.032, 1.32, 12)),
    brushedSteelMat,
  );
  diffCrossBar.rotation.z = Math.PI / 2;
  diffCrossBar.position.set(0, 0.08, 0.05);
  chassisGroup.add(diffCrossBar);

  const diffCenterBox = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.12, 0.16)), darkCharcoalMat);
  diffCenterBox.position.set(0, 0.08, 0.05);
  chassisGroup.add(diffCenterBox);

  // Side flank details: vertical radiator louvers, umbilical copper cable harnesses & suspension flex cables
  const louverGeo = track(new THREE.BoxGeometry(0.025, 0.28, 0.028));
  for (const sx of [-1, 1] as const) {
    const flankX = sx * 0.58;

    // Rear radiator louver bezel + 6 vertical slats
    const bezel = new THREE.Mesh(track(new THREE.BoxGeometry(0.03, 0.34, 0.34)), sandstoneMat);
    bezel.position.set(flankX, 0.18, 0.56);
    chassisGroup.add(bezel);
    for (let i = 0; i < 6; i++) {
      const slat = new THREE.Mesh(louverGeo, darkCharcoalMat);
      slat.position.set(flankX + sx * 0.01, 0.18, 0.43 + i * 0.052);
      chassisGroup.add(slat);
    }

    // Curved bronze umbilical cable bundle along side flank
    const cableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(flankX + sx * 0.015, 0.31, 0.4),
      new THREE.Vector3(flankX + sx * 0.035, 0.34, 0.16),
      new THREE.Vector3(flankX + sx * 0.03, 0.22, -0.02),
      new THREE.Vector3(flankX + sx * 0.015, 0.18, -0.18),
    ]);
    const cableGeo = track(new THREE.TubeGeometry(cableCurve, 14, 0.022, 8, false));
    chassisGroup.add(new THREE.Mesh(cableGeo, bronzeFoilMat));

    // Dark flexible telemetry harness looping from chassis to rocker differential pivot
    const suspCableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(flankX + sx * 0.01, 0.26, 0.02),
      new THREE.Vector3(sx * 0.66, 0.22, 0.12),
      new THREE.Vector3(sx * 0.68, 0.08, 0.05),
    ]);
    const suspCableGeo = track(new THREE.TubeGeometry(suspCableCurve, 10, 0.016, 6, false));
    chassisGroup.add(new THREE.Mesh(suspCableGeo, darkCharcoalMat));

    // Mid-flank junction housing & two small amber avionics indicator ports
    const junction = new THREE.Mesh(track(new THREE.BoxGeometry(0.05, 0.14, 0.14)), darkCharcoalMat);
    junction.position.set(flankX + sx * 0.01, 0.16, 0.18);
    chassisGroup.add(junction);

    for (let p = 0; p < 2; p++) {
      const port = new THREE.Mesh(track(new THREE.CylinderGeometry(0.022, 0.022, 0.025, 10)), amberPortMat);
      port.rotation.z = Math.PI / 2;
      port.position.set(flankX + sx * 0.015, 0.27, -0.22 - p * 0.09);
      chassisGroup.add(port);
    }
  }

  // Front structural dark nose truss frame (supports HazCams & arm mount)
  const noseTruss = new THREE.Mesh(track(new THREE.BoxGeometry(0.74, 0.18, 0.22)), darkCharcoalMat);
  noseTruss.position.set(0, 0.12, -0.96);
  chassisGroup.add(noseTruss);

  // 2. Angled Rear MMRTG Power Bay with Cooling Fins + Rear Cylindrical Comms Canister
  const rtgGroup = new THREE.Group();
  rtgGroup.position.set(0, 0.34, 1.06);
  rtgGroup.rotation.x = 0.56;
  chassisGroup.add(rtgGroup);

  const rtgCore = new THREE.Mesh(track(new THREE.BoxGeometry(0.54, 0.32, 0.46)), sandstoneMat);
  rtgCore.castShadow = !isSoftwareGl;
  rtgGroup.add(rtgCore);

  const rtgFoilCap = new THREE.Mesh(track(new THREE.BoxGeometry(0.48, 0.28, 0.06)), bronzeFoilMat);
  rtgFoilCap.position.set(0, 0, 0.24);
  rtgGroup.add(rtgFoilCap);

  const finGeo = track(new THREE.BoxGeometry(0.022, 0.38, 0.44));
  for (const sx of [-1, 1] as const) {
    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(finGeo, bronzeFoilMat);
      fin.position.set(sx * (0.29 + i * 0.045), 0.01, -0.02);
      rtgGroup.add(fin);
    }
  }

  const rearCanisterGroup = new THREE.Group();
  rearCanisterGroup.position.set(0, 0.68, 0.94);
  chassisGroup.add(rearCanisterGroup);

  const rearTrussGeo = track(new THREE.CylinderGeometry(0.014, 0.014, 0.26, 6));
  for (const [lx, lz] of [
    [-0.08, -0.08],
    [0.08, -0.08],
    [-0.08, 0.08],
    [0.08, 0.08],
  ]) {
    const leg = new THREE.Mesh(rearTrussGeo, darkCharcoalMat);
    leg.position.set(lx * 0.6, -0.1, lz * 0.6);
    leg.rotation.z = lx * 1.4;
    leg.rotation.x = -lz * 1.4;
    rearCanisterGroup.add(leg);
  }
  const rearCanister = new THREE.Mesh(track(new THREE.CylinderGeometry(0.115, 0.115, 0.24, 18)), darkCharcoalMat);
  rearCanister.position.y = 0.08;
  rearCanister.castShadow = !isSoftwareGl;
  rearCanisterGroup.add(rearCanister);

  const rearCanisterRing = new THREE.Mesh(track(new THREE.CylinderGeometry(0.122, 0.122, 0.03, 18)), brushedSteelMat);
  rearCanisterRing.position.y = -0.02;
  rearCanisterGroup.add(rearCanisterRing);

  // 3. Flush Deck-Integrated Photovoltaic Solar Arrays + Visible Dust Overlay
  const addDeckSolarPanel = (x: number, y: number, z: number, w: number, d: number, tiltZ: number) => {
    const panelGroup = new THREE.Group();
    panelGroup.position.set(x, y, z);
    panelGroup.rotation.z = tiltZ;

    const frame = new THREE.Mesh(track(new THREE.BoxGeometry(w, 0.026, d)), brushedSteelMat);
    panelGroup.add(frame);

    const cells = new THREE.Mesh(track(new THREE.PlaneGeometry(w - 0.03, d - 0.03)), solarMat);
    cells.rotation.x = -Math.PI / 2;
    cells.position.y = 0.015;
    panelGroup.add(cells);

    const dust = new THREE.Mesh(track(new THREE.PlaneGeometry(w - 0.03, d - 0.03)), solarDustOverlayMat);
    dust.rotation.x = -Math.PI / 2;
    dust.position.y = 0.018;
    panelGroup.add(dust);

    chassisGroup.add(panelGroup);
  };

  addDeckSolarPanel(-0.41, 0.48, 0.18, 0.34, 1.08, 0.08);
  addDeckSolarPanel(0.41, 0.48, 0.18, 0.34, 1.08, -0.08);
  addDeckSolarPanel(0, 0.49, 0.24, 0.44, 0.82, 0);

  // 4. Stepped Mast, Crossbar & Sandstone Remote Sensing Head (SuperCam + Mastcam-Z)
  const mastBaseCollar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.085, 0.11, 0.14, 14)), darkCharcoalMat);
  mastBaseCollar.position.set(0.28, 0.51, -0.58);
  chassisGroup.add(mastBaseCollar);

  const mastLowerPole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.055, 0.068, 0.42, 14)), sandstoneMat);
  mastLowerPole.position.set(0.28, 0.76, -0.58);
  mastLowerPole.castShadow = !isSoftwareGl;
  chassisGroup.add(mastLowerPole);

  const mastMidCollar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 14)), darkCharcoalMat);
  mastMidCollar.position.set(0.28, 0.96, -0.58);
  chassisGroup.add(mastMidCollar);

  const mastCrossbar = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.032, 0.045)), darkCharcoalMat);
  mastCrossbar.position.set(0.28, 1.02, -0.58);
  chassisGroup.add(mastCrossbar);
  for (const sx of [-0.16, 0.16]) {
    const tip = new THREE.Mesh(track(new THREE.BoxGeometry(0.036, 0.07, 0.05)), darkCharcoalMat);
    tip.position.set(0.28 + sx, 0.99, -0.58);
    chassisGroup.add(tip);
  }

  const mastUpperPole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.048, 0.055, 0.34, 14)), darkCharcoalMat);
  mastUpperPole.position.set(0.28, 1.15, -0.58);
  mastUpperPole.castShadow = !isSoftwareGl;
  chassisGroup.add(mastUpperPole);

  const mastPlate = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.09, 0.05, 16)), sandstoneMat);
  mastPlate.position.set(0.28, 1.32, -0.58);
  chassisGroup.add(mastPlate);

  const mastHead = new THREE.Group();
  mastHead.position.set(0.28, 1.48, -0.58);
  chassisGroup.add(mastHead);

  const neckPod = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.11, 0.18)), darkCharcoalMat);
  neckPod.position.set(0, -0.11, 0);
  mastHead.add(neckPod);

  const auxDrum = new THREE.Mesh(track(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 14)), darkCharcoalMat);
  auxDrum.rotation.z = Math.PI / 2;
  auxDrum.position.set(0, -0.12, -0.06);
  mastHead.add(auxDrum);

  const headBox = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.21, 0.26)), sandstoneMat);
  headBox.castShadow = !isSoftwareGl;
  mastHead.add(headBox);

  const chemBezel = new THREE.Mesh(track(new THREE.CylinderGeometry(0.075, 0.08, 0.05, 18)), darkCharcoalMat);
  chemBezel.rotation.x = Math.PI / 2;
  chemBezel.position.set(0.04, 0.01, -0.12);
  mastHead.add(chemBezel);

  const chemGlass = new THREE.Mesh(track(new THREE.CircleGeometry(0.056, 18)), lensGlassMat);
  chemGlass.rotation.y = Math.PI;
  chemGlass.position.set(0.04, 0.01, -0.148);
  mastHead.add(chemGlass);

  for (const sx of [-0.11, 0.11]) {
    const navPod = new THREE.Mesh(track(new THREE.BoxGeometry(0.055, 0.048, 0.06)), darkCharcoalMat);
    navPod.position.set(sx, -0.08, -0.11);
    mastHead.add(navPod);
  }

  const navCamAnchor = new THREE.Object3D();
  navCamAnchor.position.set(0, 0.02, -0.19);
  mastHead.add(navCamAnchor);

  const beamGeo = track(new THREE.CylinderGeometry(0.008, 0.028, 3.2, 8));
  beamGeo.rotateX(Math.PI / 2);
  const beamMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const instrumentLaserBeam = new THREE.Mesh(beamGeo, beamMat);
  instrumentLaserBeam.position.set(0, 0, -1.75);
  instrumentLaserBeam.visible = false;
  mastHead.add(instrumentLaserBeam);

  // 5. Compact High-Gain Dish (LatheGeometry) on Rear-Left Deck
  const highGainDish = new THREE.Group();
  highGainDish.position.set(-0.28, 0.5, 0.54);
  chassisGroup.add(highGainDish);

  const dishMount = new THREE.Mesh(track(new THREE.CylinderGeometry(0.032, 0.042, 0.18, 10)), darkCharcoalMat);
  dishMount.position.y = 0.08;
  highGainDish.add(dishMount);

  const dishPts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.11, 0.015),
    new THREE.Vector2(0.21, 0.055),
    new THREE.Vector2(0.27, 0.11),
  ];
  const dishGeo = track(new THREE.LatheGeometry(dishPts, 24));
  const dishMat = track(warmChassisMat.clone());
  dishMat.side = THREE.DoubleSide;
  const dishMesh = new THREE.Mesh(dishGeo, dishMat);
  dishMesh.position.y = 0.18;
  dishMesh.rotation.x = -0.45;
  highGainDish.add(dishMesh);

  const feedHorn = new THREE.Mesh(track(new THREE.CylinderGeometry(0.012, 0.02, 0.14, 8)), darkCharcoalMat);
  feedHorn.position.set(0, 0.25, -0.05);
  feedHorn.rotation.x = -0.45;
  highGainDish.add(feedHorn);

  // 6. Iconic Extended Front 5-DOF Robotic Arm & Multi-Instrument Science Turret
  const armShoulder = new THREE.Group();
  armShoulder.position.set(-0.14, 0.08, -1.0);
  chassisGroup.add(armShoulder);

  const shoulderDrum = new THREE.Mesh(track(new THREE.CylinderGeometry(0.085, 0.085, 0.16, 16)), darkCharcoalMat);
  shoulderDrum.rotation.z = Math.PI / 2;
  armShoulder.add(shoulderDrum);

  const boomTubeGeo = track(new THREE.CylinderGeometry(0.024, 0.024, 0.78, 12));
  boomTubeGeo.rotateX(Math.PI / 2);
  for (const sy of [-0.036, 0.036]) {
    const tube = new THREE.Mesh(boomTubeGeo, brushedSteelMat);
    tube.position.set(0, sy, -0.39);
    tube.castShadow = !isSoftwareGl;
    armShoulder.add(tube);
  }

  const armElbow = new THREE.Group();
  armElbow.position.set(0, 0.0, -0.78);
  armShoulder.add(armElbow);

  const elbowDrum = new THREE.Mesh(track(new THREE.CylinderGeometry(0.08, 0.08, 0.15, 16)), darkCharcoalMat);
  elbowDrum.rotation.z = Math.PI / 2;
  armElbow.add(elbowDrum);

  const forearmCore = new THREE.Mesh(track(new THREE.CylinderGeometry(0.044, 0.048, 0.56, 14)), sandstoneMat);
  forearmCore.position.set(0, 0.3, 0);
  forearmCore.castShadow = !isSoftwareGl;
  armElbow.add(forearmCore);

  const forearmCable = new THREE.Mesh(track(new THREE.CylinderGeometry(0.02, 0.02, 0.52, 8)), bronzeFoilMat);
  forearmCable.position.set(0.048, 0.29, 0.02);
  armElbow.add(forearmCable);

  const wristDrum = new THREE.Mesh(track(new THREE.CylinderGeometry(0.068, 0.068, 0.12, 14)), darkCharcoalMat);
  wristDrum.rotation.z = Math.PI / 2;
  wristDrum.position.set(0, 0.58, 0);
  armElbow.add(wristDrum);

  const armTurret = new THREE.Group();
  armTurret.position.set(0, 0.66, -0.02);
  armElbow.add(armTurret);

  const turretBody = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.14, 0.28)), darkCharcoalMat);
  turretBody.castShadow = !isSoftwareGl;
  armTurret.add(turretBody);

  const turretDrum = new THREE.Mesh(track(new THREE.CylinderGeometry(0.072, 0.072, 0.18, 14)), bronzeFoilMat);
  turretDrum.rotation.x = Math.PI / 2;
  turretDrum.position.set(-0.06, 0.02, -0.04);
  armTurret.add(turretDrum);

  const turretSensorBar = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.055, 0.08)), brushedSteelMat);
  turretSensorBar.position.set(0, 0.06, -0.11);
  armTurret.add(turretSensorBar);

  const drillBit = new THREE.Mesh(track(new THREE.ConeGeometry(0.032, 0.22, 10)), brushedSteelMat);
  drillBit.rotation.x = -Math.PI / 2;
  drillBit.position.set(0.06, -0.01, -0.2);
  armTurret.add(drillBit);

  // 7. Front LED Headlights & Rear Tail Markers
  const headlightSpots: THREE.SpotLight[] = [];
  for (const sx of [-0.38, 0.38]) {
    const pod = new THREE.Mesh(track(new THREE.CylinderGeometry(0.055, 0.062, 0.09, 12)), darkCharcoalMat);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(sx, 0.24, -0.94);
    chassisGroup.add(pod);

    const lens = new THREE.Mesh(track(new THREE.CircleGeometry(0.046, 12)), headlightEmissiveMat);
    lens.rotation.y = Math.PI;
    lens.position.set(sx, 0.24, -0.99);
    chassisGroup.add(lens);

    const spot = new THREE.SpotLight(0xfff5e4, 14, 68, Math.PI / 3.8, 0.58, 1.25);
    spot.position.set(sx, 0.26, -1.0);
    spot.castShadow = false;
    const target = new THREE.Object3D();
    target.position.set(sx * 1.1, -1.1, -16);
    chassisGroup.add(target);
    spot.target = target;
    chassisGroup.add(spot);
    headlightSpots.push(spot);
  }

  for (const sx of [-0.4, 0.4]) {
    const tail = new THREE.Mesh(track(new THREE.BoxGeometry(0.1, 0.045, 0.035)), tailLightMat);
    tail.position.set(sx, 0.26, 0.91);
    chassisGroup.add(tail);
  }

  // 7B. Four Corner Directional Emergency Recovery Thrusters (brackets, housings, nozzles, fuel lines & plumes)
  const thrusterCorners: Array<{ localX: number; localY: number; localZ: number }> = [
    { localX: -0.58, localY: 0.12, localZ: -0.76 },
    { localX: 0.58, localY: 0.12, localZ: -0.76 },
    { localX: -0.58, localY: 0.12, localZ: 0.74 },
    { localX: 0.58, localY: 0.12, localZ: 0.74 },
  ];

  const thrusterRingMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x60a5fa,
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 0,
      roughness: 0.2,
      metalness: 0.4,
    }),
  );

  const thrusterOuterUniforms = {
    uTime: { value: 0 },
    uPower: { value: 0 },
    uOpacity: { value: 0 },
  };
  const thrusterOuterFlameMat = track(
    new THREE.ShaderMaterial({
      uniforms: thrusterOuterUniforms,
      vertexShader: `
        varying float vLocalY;
        varying vec3 vNormalView;
        void main() {
          vLocalY = position.y;
          vNormalView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uPower;
        uniform float uOpacity;
        varying float vLocalY;
        varying vec3 vNormalView;
        void main() {
          float t = clamp(-vLocalY / 0.86, 0.0, 1.0);
          float viewFacing = clamp(abs(vNormalView.z), 0.08, 1.0);
          float shimmer = 0.92 + 0.08 * sin(uTime * 55.0 - t * 18.0);
          vec3 throatCyan = vec3(0.24, 0.82, 1.0);
          vec3 torchBlue = vec3(0.03, 0.36, 1.0);
          vec3 deepSapphire = vec3(0.05, 0.14, 0.92);
          vec3 col = mix(throatCyan, torchBlue, smoothstep(0.0, 0.36, t));
          col = mix(col, deepSapphire, smoothstep(0.36, 1.0, t));
          col *= shimmer * (0.95 + uPower * 0.2);
          float tipFade = smoothstep(1.0, 0.38, t);
          float edgeSoft = pow(viewFacing, 0.42);
          float alpha = uOpacity * tipFade * edgeSoft * 0.92;
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

  const thrusterInnerUniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 0 },
  };
  const thrusterInnerFlameMat = track(
    new THREE.ShaderMaterial({
      uniforms: thrusterInnerUniforms,
      vertexShader: `
        varying float vLocalY;
        varying vec3 vNormalView;
        void main() {
          vLocalY = position.y;
          vNormalView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uOpacity;
        varying float vLocalY;
        varying vec3 vNormalView;
        void main() {
          float t = clamp(-vLocalY / 0.46, 0.0, 1.0);
          float viewFacing = clamp(abs(vNormalView.z), 0.15, 1.0);
          float pulse = 0.94 + 0.06 * cos(uTime * 64.0 - t * 14.0);
          vec3 hotCore = vec3(0.74, 0.96, 1.0);
          vec3 cyanEdge = vec3(0.18, 0.72, 1.0);
          vec3 col = mix(hotCore, cyanEdge, smoothstep(0.0, 0.85, t)) * pulse;
          float alpha = uOpacity * smoothstep(1.0, 0.25, t) * pow(viewFacing, 0.35);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

  const thrusterOuterFlameGeo = track(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.052, 0),
        new THREE.Vector2(0.088, -0.18),
        new THREE.Vector2(0.068, -0.46),
        new THREE.Vector2(0.01, -0.86),
      ],
      16,
    ),
  );
  const thrusterInnerFlameGeo = track(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.036, 0),
        new THREE.Vector2(0.044, -0.12),
        new THREE.Vector2(0.024, -0.28),
        new THREE.Vector2(0.004, -0.46),
      ],
      14,
    ),
  );

  const thrusterPlumeGroups: THREE.Group[] = [];
  for (const corner of thrusterCorners) {
    const sx = corner.localX < 0 ? -1 : 1;
    const sz = corner.localZ < 0 ? -1 : 1;

    const podGroup = new THREE.Group();
    podGroup.position.set(corner.localX, corner.localY, corner.localZ);
    chassisGroup.add(podGroup);

    // Horizontal steel mounting bracket bolted to chassis corner
    const bracket = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.06, 0.14)), brushedSteelMat);
    bracket.position.set(-sx * 0.06, 0.04, 0);
    podGroup.add(bracket);

    // Visible bronze propellant feed line into hull
    const fuelTube = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018, 0.018, 0.18, 8)), bronzeFoilMat);
    fuelTube.rotation.z = Math.PI / 2;
    fuelTube.position.set(-sx * 0.09, 0.09, -sz * 0.03);
    podGroup.add(fuelTube);

    // Cant nozzle slightly outward for stability
    const nozzleTilt = new THREE.Group();
    nozzleTilt.rotation.z = sx * 0.16;
    nozzleTilt.rotation.x = sz * 0.08;
    podGroup.add(nozzleTilt);

    // Metallic thruster housing canister
    const housing = new THREE.Mesh(track(new THREE.CylinderGeometry(0.075, 0.068, 0.18, 14)), sandstoneMat);
    housing.position.y = 0.04;
    housing.castShadow = !isSoftwareGl;
    nozzleTilt.add(housing);

    // Collar clamp
    const clampRing = new THREE.Mesh(track(new THREE.CylinderGeometry(0.084, 0.084, 0.035, 14)), darkCharcoalMat);
    clampRing.position.y = -0.02;
    nozzleTilt.add(clampRing);

    // Flared rocket bell nozzle
    const nozzleBell = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.048, 0.088, 0.13, 14, 1, true)),
      darkCharcoalMat,
    );
    nozzleBell.material = darkCharcoalMat.clone();
    nozzleBell.material.side = THREE.DoubleSide;
    track(nozzleBell.material);
    nozzleBell.position.y = -0.1;
    nozzleTilt.add(nozzleBell);

    // Inner glowing throat ring
    const throatGlow = new THREE.Mesh(track(new THREE.TorusGeometry(0.056, 0.014, 8, 16)), thrusterRingMat);
    throatGlow.rotation.x = Math.PI / 2;
    throatGlow.position.y = -0.15;
    nozzleTilt.add(throatGlow);

    // Additive downward exhaust plumes
    const plumeGroup = new THREE.Group();
    plumeGroup.position.y = -0.15;
    plumeGroup.visible = false;
    nozzleTilt.add(plumeGroup);

    const outerFlame = new THREE.Mesh(thrusterOuterFlameGeo, thrusterOuterFlameMat);
    const innerFlame = new THREE.Mesh(thrusterInnerFlameGeo, thrusterInnerFlameMat);
    plumeGroup.add(outerFlame);
    plumeGroup.add(innerFlame);
    thrusterPlumeGroups.push(plumeGroup);
  }

  // Belly blue-torch thruster illumination light (visible on ground & at night)
  const thrusterPointLight = new THREE.PointLight(0x38bdf8, 0, 14, 1.45);
  thrusterPointLight.position.set(0, -0.05, 0);
  chassisGroup.add(thrusterPointLight);

  // 8. Independent 6-Wheel Articulated Rocker-Bogie Suspension + Hydraulic Telescopic Struts
  const wheelRadius = ROVER_WHEEL_RADIUS;
  const wheelWidth = 0.29;

  const outerTreadGeo = track(new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 24, 1, true));
  outerTreadGeo.rotateZ(Math.PI / 2);

  const rimLipGeo = track(new THREE.RingGeometry(wheelRadius - 0.04, wheelRadius, 24));
  rimLipGeo.rotateY(Math.PI / 2);

  const innerHubGeo = track(new THREE.CylinderGeometry(0.115, 0.115, 0.19, 16));
  innerHubGeo.rotateZ(Math.PI / 2);

  const hubCapGeo = track(new THREE.CylinderGeometry(0.068, 0.068, 0.23, 12));
  hubCapGeo.rotateZ(Math.PI / 2);

  const spokeGeo = track(new THREE.BoxGeometry(0.046, wheelRadius - 0.09, 0.032));
  const grouserGeo = track(new THREE.BoxGeometry(wheelWidth + 0.016, 0.02, 0.024));
  const wheelShadowGeo = track(new THREE.PlaneGeometry(0.95, 1.05));
  wheelShadowGeo.rotateX(-Math.PI / 2);
  const wheelShadowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    }),
  );

  // Unit-length cylinder geometries for dynamically articulating struts
  const unitRockerGeo = track(new THREE.CylinderGeometry(0.04, 0.04, 1, 10));
  const unitBogieGeo = track(new THREE.CylinderGeometry(0.035, 0.035, 1, 10));
  const unitDamperGeo = track(new THREE.CylinderGeometry(0.028, 0.028, 1, 10));

  const wheels: RoverWheelRig[] = [];
  const wheelDefs: Array<{ index: number; side: -1 | 1; axle: 'front' | 'mid' | 'rear'; x: number; z: number }> = [
    { index: 0, side: -1, axle: 'front', x: -1.12, z: -1.15 },
    { index: 1, side: 1, axle: 'front', x: 1.12, z: -1.15 },
    { index: 2, side: -1, axle: 'mid', x: -1.12, z: 0.05 },
    { index: 3, side: 1, axle: 'mid', x: 1.12, z: 0.05 },
    { index: 4, side: -1, axle: 'rear', x: -1.12, z: 1.25 },
    { index: 5, side: 1, axle: 'rear', x: 1.12, z: 1.25 },
  ];

  for (const def of wheelDefs) {
    // hubPivot lives directly on chassisGroup so vertical travel moves each wheel cleanly without lateral drift
    const hubPivot = new THREE.Group();
    hubPivot.position.set(def.x, -wheelRadius, def.z);
    chassisGroup.add(hubPivot);

    const steerPivot = new THREE.Group();
    hubPivot.add(steerPivot);

    // Upper steering servo motor drum & yoke at top of fork
    const steerDrum = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.064, 0.064, 0.14, 12)),
      darkCharcoalMat,
    );
    steerDrum.position.set(0, 0.43, 0);
    steerPivot.add(steerDrum);

    // Vertical fork knuckle clamping wheel hub from inner side + telescopic hydraulic strut
    const forkArm = new THREE.Mesh(track(new THREE.BoxGeometry(0.055, 0.42, 0.078)), darkCharcoalMat);
    forkArm.position.set(-def.side * 0.15, 0.21, 0);
    steerPivot.add(forkArm);

    const forkCross = new THREE.Mesh(track(new THREE.BoxGeometry(0.17, 0.06, 0.084)), darkCharcoalMat);
    forkCross.position.set(-def.side * 0.075, 0.39, 0);
    steerPivot.add(forkCross);

    // Visible outer hydraulic shock cylinder + inner gleaming chrome piston rod
    const hydraulicCylinder = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.036, 0.036, 0.22, 10)),
      darkCharcoalMat,
    );
    hydraulicCylinder.position.set(-def.side * 0.19, 0.34, 0.05);
    steerPivot.add(hydraulicCylinder);

    const hydraulicPiston = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.02, 0.02, 0.24, 10)),
      chromePistonMat,
    );
    hydraulicPiston.position.set(-def.side * 0.19, 0.16, 0.05);
    steerPivot.add(hydraulicPiston);

    const spinGroup = new THREE.Group();
    steerPivot.add(spinGroup);

    // Open-spoke hollow metallic tire cylinder + dual rim flanges
    const outerTread = new THREE.Mesh(outerTreadGeo, openWheelTreadMat);
    outerTread.castShadow = !isSoftwareGl;
    outerTread.receiveShadow = true;
    spinGroup.add(outerTread);

    for (const fx of [-wheelWidth * 0.5, wheelWidth * 0.5]) {
      const lip = new THREE.Mesh(rimLipGeo, brushedSteelMat);
      lip.material = brushedSteelMat.clone();
      lip.material.side = THREE.DoubleSide;
      track(lip.material);
      lip.position.x = fx;
      spinGroup.add(lip);
    }

    for (let g = 0; g < 12; g++) {
      const ang = (g / 12) * Math.PI * 2;
      const cleat = new THREE.Mesh(grouserGeo, brushedSteelMat);
      cleat.position.set(0, Math.cos(ang) * wheelRadius, Math.sin(ang) * wheelRadius);
      cleat.rotation.x = -ang;
      spinGroup.add(cleat);
    }

    const hub = new THREE.Mesh(innerHubGeo, brushedSteelMat);
    spinGroup.add(hub);

    const cap = new THREE.Mesh(hubCapGeo, darkCharcoalMat);
    spinGroup.add(cap);

    for (let s = 0; s < 5; s++) {
      const ang = (s / 5) * Math.PI * 2;
      const spoke = new THREE.Mesh(spokeGeo, brushedSteelMat);
      const rMid = (0.1 + (wheelRadius - 0.03)) * 0.5;
      spoke.position.set(0, Math.cos(ang) * rMid, Math.sin(ang) * rMid);
      spoke.rotation.x = -ang + 0.22;
      spinGroup.add(spoke);
    }

    // Per-wheel contact shadow directly beneath the wheel contact patch
    const wheelShadow = new THREE.Mesh(wheelShadowGeo, wheelShadowMat);
    wheelShadow.position.set(0, -wheelRadius + 0.025, 0);
    hubPivot.add(wheelShadow);

    wheels.push({
      index: def.index,
      side: def.side,
      axle: def.axle,
      localX: def.x,
      localZ: def.z,
      hubPivot,
      steerPivot,
      spinGroup,
      hydraulicCylinder,
      hydraulicPiston,
      wheelShadow,
    });
  }

  // Build Left & Right dynamic Rocker-Bogie linkages + Differential pivot drums
  const sideLinkages: SideLinkageRig[] = [];
  for (const side of [-1, 1] as const) {
    const diffPivotPos = new THREE.Vector3(side * 0.66, 0.08, 0.05);

    const diffDrum = new THREE.Mesh(track(new THREE.CylinderGeometry(0.082, 0.082, 0.14, 16)), darkCharcoalMat);
    diffDrum.rotation.z = Math.PI / 2;
    diffDrum.position.copy(diffPivotPos);
    chassisGroup.add(diffDrum);

    const diffCap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.044, 0.044, 0.16, 12)), brushedSteelMat);
    diffCap.rotation.z = Math.PI / 2;
    diffCap.position.copy(diffPivotPos);
    chassisGroup.add(diffCap);

    const bogieDrum = new THREE.Mesh(track(new THREE.CylinderGeometry(0.068, 0.068, 0.13, 14)), darkCharcoalMat);
    bogieDrum.rotation.z = Math.PI / 2;
    bogieDrum.position.set(side * 0.78, -0.02, 0.65);
    chassisGroup.add(bogieDrum);

    const rockerFrontTube = new THREE.Mesh(unitRockerGeo, darkCharcoalMat);
    rockerFrontTube.castShadow = !isSoftwareGl;
    chassisGroup.add(rockerFrontTube);

    const rockerRearTube = new THREE.Mesh(unitRockerGeo, darkCharcoalMat);
    rockerRearTube.castShadow = !isSoftwareGl;
    chassisGroup.add(rockerRearTube);

    const bogieMidTube = new THREE.Mesh(unitBogieGeo, darkCharcoalMat);
    bogieMidTube.castShadow = !isSoftwareGl;
    chassisGroup.add(bogieMidTube);

    const bogieRearTube = new THREE.Mesh(unitBogieGeo, darkCharcoalMat);
    bogieRearTube.castShadow = !isSoftwareGl;
    chassisGroup.add(bogieRearTube);

    const hydraulicDamper = new THREE.Mesh(unitDamperGeo, chromePistonMat);
    chassisGroup.add(hydraulicDamper);

    sideLinkages.push({
      side,
      diffPivotPos,
      bogieDrum,
      rockerFrontTube,
      rockerRearTube,
      bogieMidTube,
      bogieRearTube,
      hydraulicDamper,
    });
  }

  // Soft chassis center shadow beneath belly
  const chassisShadow = new THREE.Mesh(
    track(new THREE.PlaneGeometry(2.2, 2.8)),
    track(
      new THREE.MeshBasicMaterial({
        map: textures.contactShadowMap,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
      }),
    ),
  );
  chassisShadow.rotation.x = -Math.PI / 2;
  chassisShadow.position.y = 0.03;
  root.add(chassisShadow);

  const updateSuspensionVisuals = (state: SuspensionState): void => {
    for (let i = 0; i < 6; i++) {
      const w = wheels[i];
      const offsetY = state.wheelSuspensionLocalY[i];
      w.hubPivot.position.y = -wheelRadius + offsetY;

      // Animate telescopic hydraulic shock compression visually
      const comp = state.wheelCompression[i];
      w.hydraulicPiston.position.y = 0.16 + comp * 0.07;
    }

    // Re-orient Left & Right rocker-bogie beams & hydraulic stabilizer struts between live joints
    for (const linkage of sideLinkages) {
      const isLeft = linkage.side === -1;
      const frontIdx = isLeft ? 0 : 1;
      const midIdx = isLeft ? 2 : 3;
      const rearIdx = isLeft ? 4 : 5;

      const frontTopY = -wheelRadius + state.wheelSuspensionLocalY[frontIdx] + 0.43;
      const midTopY = -wheelRadius + state.wheelSuspensionLocalY[midIdx] + 0.43;
      const rearTopY = -wheelRadius + state.wheelSuspensionLocalY[rearIdx] + 0.43;

      const bogiePivotY = 0.5 * (midTopY + rearTopY) + 0.02;
      linkage.bogieDrum.position.set(linkage.side * 0.78, bogiePivotY, 0.65);

      // Front rocker arm: diffPivot -> front wheel steering drum
      _pA.copy(linkage.diffPivotPos);
      _pB.set(linkage.side * 1.12, frontTopY, -1.15);
      orientUnitCylinderBetween(linkage.rockerFrontTube, _pA, _pB);

      // Rear rocker arm: diffPivot -> bogie pivot
      _pB.copy(linkage.bogieDrum.position);
      orientUnitCylinderBetween(linkage.rockerRearTube, _pA, _pB);

      // Bogie mid & rear arms: bogie pivot -> mid/rear wheel forks
      _pA.copy(linkage.bogieDrum.position);
      _pB.set(linkage.side * 1.12, midTopY, 0.05);
      orientUnitCylinderBetween(linkage.bogieMidTube, _pA, _pB);

      _pB.set(linkage.side * 1.12, rearTopY, 1.25);
      orientUnitCylinderBetween(linkage.bogieRearTube, _pA, _pB);

      // Chassis-to-bogie diagonal chrome stabilization damper
      _pA.set(linkage.side * 0.56, 0.24, 0.58);
      _pB.copy(linkage.bogieDrum.position);
      orientUnitCylinderBetween(linkage.hydraulicDamper, _pA, _pB);
    }
  };

  const updateThrusterVisuals = (active: boolean, intensity: number, timeSec: number): void => {
    const power = active ? Math.max(0.25, Math.min(1.2, intensity)) : 0;
    thrusterRingMat.emissiveIntensity = power * 3.2;
    thrusterPointLight.intensity = power * 6.4;
    thrusterOuterUniforms.uTime.value = timeSec;
    thrusterOuterUniforms.uPower.value = power;
    thrusterInnerUniforms.uTime.value = timeSec;

    if (!active || power <= 0.01) {
      thrusterOuterUniforms.uOpacity.value = 0;
      thrusterInnerUniforms.uOpacity.value = 0;
      for (const pg of thrusterPlumeGroups) {
        pg.visible = false;
      }
      return;
    }

    thrusterOuterUniforms.uOpacity.value = 0.88 + Math.sin(timeSec * 44) * 0.08;
    thrusterInnerUniforms.uOpacity.value = 0.94 + Math.cos(timeSec * 56) * 0.06;

    for (let i = 0; i < thrusterPlumeGroups.length; i++) {
      const pg = thrusterPlumeGroups[i];
      pg.visible = true;
      const flicker = 0.92 + 0.14 * Math.sin(timeSec * 52 + i * 1.9);
      const widthScale = 0.9 + power * 0.2;
      pg.scale.set(widthScale, (0.8 + power * 0.45) * flicker, widthScale);
    }
  };

  return {
    root,
    chassisGroup,
    wheels,
    sideLinkages: [sideLinkages[0], sideLinkages[1]],
    mastHead,
    navCamAnchor,
    highGainDish,
    armShoulder,
    armElbow,
    armTurret,
    drillBit,
    solarDustOverlayMat,
    headlightSpots,
    headlightEmissiveMat,
    instrumentLaserBeam,
    thrusterPointLight,
    thrusterCorners,
    updateSuspensionVisuals,
    updateThrusterVisuals,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
