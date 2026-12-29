import * as THREE from 'three';
import { createContactShadowTexture, createDestinationTexture } from '../textures';
import { LIVERY_PRESETS, type LiveryId } from '../types';

export interface BusModelHandle {
  root: THREE.Group;
  bodyTilt: THREE.Group;
  frontWheels: THREE.Group[];
  allWheelMeshes: THREE.Group[];
  doorFront: THREE.Mesh;
  doorRear: THREE.Mesh;
  brakeLightMat: THREE.MeshStandardMaterial;
  reverseLightMat: THREE.MeshStandardMaterial;
  headLightMat: THREE.MeshStandardMaterial;
  primaryPaintMat: THREE.MeshPhysicalMaterial;
  accentPaintMat: THREE.MeshStandardMaterial;
  destinationMat: THREE.MeshStandardMaterial;
  setLivery: (liveryId: LiveryId) => void;
  setDestinationLabel: (label: string, accentHex: string) => void;
}

function buildWheel(): THREE.Group {
  const wheel = new THREE.Group();

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x1b1f24,
    roughness: 0.88,
    metalness: 0.05,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xd0d5da,
    roughness: 0.25,
    metalness: 0.88,
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: 0x262b30,
    roughness: 0.45,
    metalness: 0.65,
  });

  // Outer rubber tire rotated so axle points along X
  const tireGeo = new THREE.CylinderGeometry(0.52, 0.52, 0.38, 22);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  wheel.add(tire);

  // Recessed machined alloy rim
  const rimGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.4, 18);
  rimGeo.rotateZ(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  wheel.add(rim);

  // Center axle cap + spoke bar so spin is unmistakably visible
  const hubGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.43, 12);
  hubGeo.rotateZ(Math.PI / 2);
  wheel.add(new THREE.Mesh(hubGeo, hubMat));

  const spokeGeo = new THREE.BoxGeometry(0.415, 0.54, 0.075);
  wheel.add(new THREE.Mesh(spokeGeo, hubMat));
  const spoke2 = new THREE.Mesh(spokeGeo, hubMat);
  spoke2.rotation.x = Math.PI / 2;
  wheel.add(spoke2);

  return wheel;
}

/**
 * Builds a sleek composite modern electric city transit coach oriented along +Z.
 * Right/curb side (where passenger doors open) is -X in local space:
 * forward (+Z) x up (+Y) = (-1, 0, 0).
 */
export function buildBusModel(liveryId: LiveryId, routeLabel: string): BusModelHandle {
  const livery = LIVERY_PRESETS.find((p) => p.id === liveryId) ?? LIVERY_PRESETS[0];

  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  // Soft contact shadow grounded right beneath the bus footprint
  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
  });
  const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.1, 11.4), shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, 0.045, 0);
  root.add(shadowPlane);

  // Materials with deliberate roughness/metalness contrast
  const primaryPaintMat = new THREE.MeshPhysicalMaterial({
    color: livery.hexPrimary,
    roughness: 0.28,
    metalness: 0.16,
    clearcoat: 0.85,
    clearcoatRoughness: 0.16,
  });
  const accentPaintMat = new THREE.MeshStandardMaterial({
    color: livery.hexAccent,
    roughness: 0.42,
    metalness: 0.08,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1c2126,
    roughness: 0.78,
    metalness: 0.18,
  });
  const brushedMetalMat = new THREE.MeshStandardMaterial({
    color: 0xc2c9cf,
    roughness: 0.3,
    metalness: 0.82,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x1d3848,
    roughness: 0.1,
    metalness: 0.1,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const interiorSeatMat = new THREE.MeshStandardMaterial({
    color: 0x455360,
    roughness: 0.9,
    metalness: 0.02,
  });
  const interiorFloorMat = new THREE.MeshStandardMaterial({
    color: 0x2d3238,
    roughness: 0.85,
    metalness: 0.05,
  });
  const headLightMat = new THREE.MeshStandardMaterial({
    color: 0xfff8e7,
    emissive: 0xffecc2,
    emissiveIntensity: 1.6,
    roughness: 0.2,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0xc41e1e,
    emissive: 0xff2219,
    emissiveIntensity: 0.55,
    roughness: 0.25,
  });
  const reverseLightMat = new THREE.MeshStandardMaterial({
    color: 0xf4f4f0,
    emissive: 0xffffff,
    emissiveIntensity: 0.05,
    roughness: 0.25,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.8,
    roughness: 0.3,
  });

  // 1. Dark chassis underbody & bumper skirt (low center of mass read)
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.54, 0.38, 9.2), darkTrimMat);
  chassis.position.set(0, 0.56, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  bodyTilt.add(chassis);

  // Sculpted lower body hull with chamfered profile extruded along Z
  const hullShape = new THREE.Shape();
  const hw = 1.32;
  hullShape.moveTo(-hw + 0.08, 0.66);
  hullShape.lineTo(hw - 0.08, 0.66);
  hullShape.quadraticCurveTo(hw, 0.66, hw, 0.78);
  hullShape.lineTo(hw, 1.56);
  hullShape.lineTo(-hw, 1.56);
  hullShape.lineTo(-hw, 0.78);
  hullShape.quadraticCurveTo(-hw, 0.66, -hw + 0.08, 0.66);

  const lowerGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 9.0,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  lowerGeo.translate(0, 0, -4.5);
  const lowerHull = new THREE.Mesh(lowerGeo, primaryPaintMat);
  lowerHull.castShadow = true;
  lowerHull.receiveShadow = true;
  bodyTilt.add(lowerHull);

  // 2. Crisp modern graphic diagonal/horizontal accent livery band along sides
  const bandGeo = new THREE.BoxGeometry(2.77, 0.28, 8.85);
  const accentBand = new THREE.Mesh(bandGeo, accentPaintMat);
  accentBand.position.set(0, 1.38, 0);
  bodyTilt.add(accentBand);

  // Lower rocker panel trim
  const rockerGeo = new THREE.BoxGeometry(2.76, 0.14, 9.05);
  const rocker = new THREE.Mesh(rockerGeo, darkTrimMat);
  rocker.position.set(0, 0.72, 0);
  bodyTilt.add(rocker);

  // 3. Visible Interior deck & sculpted commuter seating rows
  const intFloor = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.08, 8.6), interiorFloorMat);
  intFloor.position.set(0, 0.96, 0);
  bodyTilt.add(intFloor);

  for (let i = -3; i <= 2; i++) {
    const zPos = i * 1.15;
    const seatL = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.56, 0.52), interiorSeatMat);
    seatL.position.set(0.76, 1.32, zPos);
    bodyTilt.add(seatL);
    if (i < 1) {
      const seatR = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.56, 0.52), interiorSeatMat);
      seatR.position.set(-0.78, 1.32, zPos);
      bodyTilt.add(seatR);
    }
  }
  // Driver cockpit dashboard
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.55, 0.65), darkTrimMat);
  dash.position.set(0.45, 1.32, 3.85);
  bodyTilt.add(dash);

  // 4. Upper window pillars + panoramic dark-tinted greenhouse
  const pillarPositions = [-4.2, -2.1, 0.0, 2.1, 4.1];
  const pillarGeo = new THREE.BoxGeometry(0.14, 1.18, 0.16);
  for (const zp of pillarPositions) {
    const pL = new THREE.Mesh(pillarGeo, darkTrimMat);
    pL.position.set(1.26, 2.14, zp);
    bodyTilt.add(pL);
    const pR = new THREE.Mesh(pillarGeo, darkTrimMat);
    pR.position.set(-1.26, 2.14, zp);
    bodyTilt.add(pR);
  }
  // Rear solid architectural fascia
  const rearWall = new THREE.Mesh(new THREE.BoxGeometry(2.68, 1.24, 0.32), primaryPaintMat);
  rearWall.position.set(0, 2.12, -4.46);
  rearWall.castShadow = true;
  bodyTilt.add(rearWall);

  // Rear window insert
  const rearWin = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.88, 0.08), glassMat);
  rearWin.position.set(0, 2.16, -4.61);
  rearWin.renderOrder = 2;
  bodyTilt.add(rearWin);

  // Side & front wraparound panoramic glass panes
  const glassBandGeo = new THREE.BoxGeometry(2.64, 1.06, 8.75);
  const glassBand = new THREE.Mesh(glassBandGeo, glassMat);
  glassBand.position.set(0, 2.12, 0.06);
  glassBand.renderOrder = 2;
  bodyTilt.add(glassBand);

  // Front crisp glass visor strip
  const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(2.58, 1.18, 0.12), glassMat);
  frontGlass.position.set(0, 2.12, 4.56);
  frontGlass.renderOrder = 2;
  bodyTilt.add(frontGlass);

  // 5. Animated pneumatic sliding double doors on RIGHT/CURB side (-X)
  const doorGeo = new THREE.BoxGeometry(0.08, 1.92, 0.92);
  const doorFront = new THREE.Mesh(doorGeo, glassMat);
  doorFront.position.set(-1.35, 1.66, 2.65);
  doorFront.renderOrder = 3;
  bodyTilt.add(doorFront);

  const doorRear = new THREE.Mesh(doorGeo, glassMat);
  doorRear.position.set(-1.35, 1.66, 1.68);
  doorRear.renderOrder = 3;
  bodyTilt.add(doorRear);

  // Door frame surround accent
  const doorHeader = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 2.12), primaryPaintMat);
  doorHeader.position.set(-1.34, 2.66, 2.16);
  bodyTilt.add(doorHeader);

  // 6. Sculpted Roof Canopy & Electric Battery / HVAC Aerodynamic Pods
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-1.32, 0);
  roofShape.lineTo(1.32, 0);
  roofShape.lineTo(1.18, 0.36);
  roofShape.lineTo(-1.18, 0.36);
  roofShape.closePath();

  const roofGeo = new THREE.ExtrudeGeometry(roofShape, {
    depth: 9.0,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  roofGeo.translate(0, 2.66, -4.5);
  const roof = new THREE.Mesh(roofGeo, accentPaintMat);
  roof.castShadow = true;
  roof.receiveShadow = true;
  bodyTilt.add(roof);

  // Roofline vermilion/primary graphic stripe cap
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.1, 8.85), primaryPaintMat);
  roofCap.position.set(0, 3.04, 0);
  bodyTilt.add(roofCap);

  // Aerodynamic electric battery + HVAC pods on roof with brushed louver trim
  const pod1 = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.24, 3.25), brushedMetalMat);
  pod1.position.set(0, 3.16, -1.65);
  pod1.castShadow = true;
  bodyTilt.add(pod1);

  const pod1Trim = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.1, 2.7), darkTrimMat);
  pod1Trim.position.set(0, 3.12, -1.65);
  bodyTilt.add(pod1Trim);

  const pod2 = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.21, 2.0), brushedMetalMat);
  pod2.position.set(0, 3.14, 1.95);
  pod2.castShadow = true;
  bodyTilt.add(pod2);

  // Vent grilles on roof pod
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.05, 1.4), darkTrimMat);
  grille.position.set(0, 3.29, -1.65);
  bodyTilt.add(grille);

  // 7. LED Destination Sign Matrix (front + curb side)
  const destTex = createDestinationTexture(routeLabel, livery.primary);
  const destinationMat = new THREE.MeshStandardMaterial({
    map: destTex,
    emissive: 0xffffff,
    emissiveMap: destTex,
    emissiveIntensity: 0.9,
    roughness: 0.25,
  });
  const frontDest = new THREE.Mesh(new THREE.PlaneGeometry(1.96, 0.34), destinationMat);
  frontDest.position.set(0, 2.86, 4.69);
  bodyTilt.add(frontDest);

  // 8. Front & Rear Signature Light Bars + Bumpers
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.36, 0.28), darkTrimMat);
  frontBumper.position.set(0, 0.72, 4.62);
  bodyTilt.add(frontBumper);

  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.36, 0.28), darkTrimMat);
  rearBumper.position.set(0, 0.72, -4.62);
  bodyTilt.add(rearBumper);

  // Crisp twin horizontal LED headlight blades
  const hlGeo = new THREE.BoxGeometry(0.66, 0.14, 0.1);
  const hlLeft = new THREE.Mesh(hlGeo, headLightMat);
  hlLeft.position.set(0.84, 1.04, 4.66);
  bodyTilt.add(hlLeft);
  const hlRight = new THREE.Mesh(hlGeo, headLightMat);
  hlRight.position.set(-0.84, 1.04, 4.66);
  bodyTilt.add(hlRight);

  // Full-width signature red rear transit light bar + crisp vertical corner blades
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.14, 0.1), brakeLightMat);
  tailBar.position.set(0, 1.08, -4.67);
  bodyTilt.add(tailBar);

  const cornerBladeGeo = new THREE.BoxGeometry(0.11, 1.06, 0.09);
  const cbL = new THREE.Mesh(cornerBladeGeo, brakeLightMat);
  cbL.position.set(1.21, 1.62, -4.66);
  bodyTilt.add(cbL);
  const cbR = new THREE.Mesh(cornerBladeGeo, brakeLightMat);
  cbR.position.set(-1.21, 1.62, -4.66);
  bodyTilt.add(cbR);

  // Subtle recessed dark anodized license/diffuser plate + graphic rear route badge
  const rearDiffuser = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.24, 0.09), darkTrimMat);
  rearDiffuser.position.set(0, 0.84, -4.67);
  bodyTilt.add(rearDiffuser);

  const rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.16), accentPaintMat);
  rearPlate.position.set(0, 0.84, -4.72);
  rearPlate.rotation.y = Math.PI;
  bodyTilt.add(rearPlate);

  const rearBadge = new THREE.Mesh(new THREE.PlaneGeometry(1.52, 0.26), destinationMat);
  rearBadge.position.set(0, 1.44, -4.67);
  rearBadge.rotation.y = Math.PI;
  bodyTilt.add(rearBadge);

  // Upper rear high-mount brake strip
  const topTail = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.08), brakeLightMat);
  topTail.position.set(0, 2.82, -4.68);
  bodyTilt.add(topTail);

  // White reverse lamp pair
  const revGeo = new THREE.BoxGeometry(0.32, 0.09, 0.09);
  const revL = new THREE.Mesh(revGeo, reverseLightMat);
  revL.position.set(0.75, 0.88, -4.67);
  bodyTilt.add(revL);
  const revR = new THREE.Mesh(revGeo, reverseLightMat);
  revR.position.set(-0.75, 0.88, -4.67);
  bodyTilt.add(revR);

  // Amber side clearance markers
  const markerGeo = new THREE.BoxGeometry(0.06, 0.08, 0.24);
  for (const sz of [-3.4, 0, 3.4]) {
    const mL = new THREE.Mesh(markerGeo, amberMat);
    mL.position.set(1.38, 0.92, sz);
    bodyTilt.add(mL);
    const mR = new THREE.Mesh(markerGeo, amberMat);
    mR.position.set(-1.38, 0.92, sz);
    bodyTilt.add(mR);
  }

  // 9. Sleek Side Wing Mirrors on slender struts
  const strutGeo = new THREE.BoxGeometry(0.36, 0.06, 0.06);
  const mirrorGeo = new THREE.BoxGeometry(0.14, 0.42, 0.22);
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(strutGeo, darkTrimMat);
    strut.position.set(side * 1.48, 2.26, 4.18);
    bodyTilt.add(strut);
    const mirror = new THREE.Mesh(mirrorGeo, darkTrimMat);
    mirror.position.set(side * 1.66, 2.12, 4.24);
    bodyTilt.add(mirror);
  }

  // 10. Wheels grounded at y = 0.52 (radius 0.52 -> bottom tangent exactly at y = 0)
  const frontWheels: THREE.Group[] = [];
  const allWheelMeshes: THREE.Group[] = [];
  const axleZ = [2.75, -2.65];
  for (let a = 0; a < axleZ.length; a++) {
    for (const side of [-1, 1]) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(side * 1.24, 0.52, axleZ[a]);
      const spinMesh = buildWheel();
      steerPivot.add(spinMesh);
      root.add(steerPivot);
      allWheelMeshes.push(spinMesh);
      if (a === 0) frontWheels.push(steerPivot);
    }
  }

  function setLivery(nextId: LiveryId): void {
    const preset = LIVERY_PRESETS.find((p) => p.id === nextId) ?? LIVERY_PRESETS[0];
    primaryPaintMat.color.setHex(preset.hexPrimary);
    accentPaintMat.color.setHex(preset.hexAccent);
    const nextTex = createDestinationTexture(routeLabel, preset.primary);
    destinationMat.map?.dispose();
    destinationMat.map = nextTex;
    destinationMat.emissiveMap = nextTex;
    destinationMat.needsUpdate = true;
  }

  function setDestinationLabel(label: string, accentHex: string): void {
    const nextTex = createDestinationTexture(label, accentHex);
    destinationMat.map?.dispose();
    destinationMat.map = nextTex;
    destinationMat.emissiveMap = nextTex;
    destinationMat.needsUpdate = true;
  }

  return {
    root,
    bodyTilt,
    frontWheels,
    allWheelMeshes,
    doorFront,
    doorRear,
    brakeLightMat,
    reverseLightMat,
    headLightMat,
    primaryPaintMat,
    accentPaintMat,
    destinationMat,
    setLivery,
    setDestinationLabel,
  };
}
