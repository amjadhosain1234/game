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

/**
 * Multi-part modern electric turbine wheel (diameter 1.04m, bottom tangent at y=0).
 */
function buildWheel(accentHex: number): { group: THREE.Group; accentRingMat: THREE.MeshStandardMaterial } {
  const wheel = new THREE.Group();

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x181c21,
    roughness: 0.9,
    metalness: 0.04,
  });
  const innerRimMat = new THREE.MeshStandardMaterial({
    color: 0x262c34,
    roughness: 0.35,
    metalness: 0.72,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0xdce1e6,
    roughness: 0.18,
    metalness: 0.92,
  });
  const rotorMat = new THREE.MeshStandardMaterial({
    color: 0x76808a,
    roughness: 0.45,
    metalness: 0.85,
  });
  const accentRingMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    roughness: 0.25,
    metalness: 0.3,
  });

  // 1. Wide low-profile rubber tire carcass with shoulder bevels
  const tireProfile = [
    new THREE.Vector2(0.32, -0.19),
    new THREE.Vector2(0.49, -0.195),
    new THREE.Vector2(0.52, -0.155),
    new THREE.Vector2(0.52, 0.155),
    new THREE.Vector2(0.49, 0.195),
    new THREE.Vector2(0.32, 0.19),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfile, 28);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  wheel.add(tire);

  // 2. Dark recessed wheel barrel
  const barrelGeo = new THREE.CylinderGeometry(0.335, 0.335, 0.34, 24);
  barrelGeo.rotateZ(Math.PI / 2);
  wheel.add(new THREE.Mesh(barrelGeo, innerRimMat));

  // 3. Machined brake disc visible behind aero blades
  const rotorGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.36, 18);
  rotorGeo.rotateZ(Math.PI / 2);
  wheel.add(new THREE.Mesh(rotorGeo, rotorMat));

  // 4. Crisp outer machined rim flange ring on both sides
  const lipGeo = new THREE.TorusGeometry(0.335, 0.022, 10, 28);
  lipGeo.rotateY(Math.PI / 2);
  for (const s of [-1, 1]) {
    const lip = new THREE.Mesh(lipGeo, alloyMat);
    lip.position.x = s * 0.185;
    wheel.add(lip);
  }

  // 5. Directional 5-blade modern EV aero turbine spokes (unmistakable spin cue)
  const bladeGeo = new THREE.BoxGeometry(0.032, 0.28, 0.078);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const blade = new THREE.Mesh(bladeGeo, alloyMat);
      blade.position.set(
        s * 0.175,
        Math.cos(ang) * 0.18,
        Math.sin(ang) * 0.18,
      );
      blade.rotation.x = ang + 0.32 * s;
      wheel.add(blade);
    }
    // Center aero hubcap + thin livery color accent ring
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.105, 0.04, 16), innerRimMat);
    hub.rotation.z = Math.PI / 2;
    hub.position.x = s * 0.188;
    wheel.add(hub);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.014, 8, 18), accentRingMat);
    ring.rotation.y = Math.PI / 2;
    ring.position.x = s * 0.205;
    wheel.add(ring);
  }

  return { group: wheel, accentRingMat };
}

/**
 * Helper to extrude a 2D side-elevation profile (z, y) along X width centered at x = 0.
 * Shape coords: (x -> world +Z, y -> world +Y).
 */
function extrudeSideProfile(
  shape: THREE.Shape,
  width: number,
  bevelSize = 0.05,
  bevelThickness = 0.06,
  bevelSegments = 2,
): THREE.BufferGeometry {
  const innerDepth = Math.max(0.05, width - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: bevelSegments > 0,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments: 12,
  });
  // Extrusion runs along +Z; rotate -90 deg around Y maps +X -> +Z and +Z -> -X!
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a next-generation sculpted electric city transit coach oriented along +Z.
 * Right/curb side (where passenger sliding doors open) is -X in local space:
 * forward (+Z) x up (+Y) = (-1, 0, 0).
 */
export function buildBusModel(liveryId: LiveryId, routeLabel: string): BusModelHandle {
  const livery = LIVERY_PRESETS.find((p) => p.id === liveryId) ?? LIVERY_PRESETS[0];

  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  // Grounded soft radial contact shadow
  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.3, 11.9), shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, 0.045, 0);
  root.add(shadowPlane);

  // Calibrated PBR material library with clearcoat, metallic, and matte contrast
  const primaryPaintMat = new THREE.MeshPhysicalMaterial({
    color: livery.hexPrimary,
    roughness: 0.24,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.12,
  });
  const accentPaintMat = new THREE.MeshStandardMaterial({
    color: livery.hexAccent,
    roughness: 0.34,
    metalness: 0.12,
  });
  const pianoBlackMat = new THREE.MeshPhysicalMaterial({
    color: 0x101418,
    roughness: 0.14,
    metalness: 0.35,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  });
  const matteTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1c2126,
    roughness: 0.82,
    metalness: 0.12,
  });
  const brushedAluMat = new THREE.MeshStandardMaterial({
    color: 0xcad1d8,
    roughness: 0.24,
    metalness: 0.88,
  });
  const copperMat = new THREE.MeshStandardMaterial({
    color: 0xb8764c,
    roughness: 0.28,
    metalness: 0.88,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x162b38,
    roughness: 0.08,
    metalness: 0.14,
    transparent: true,
    opacity: 0.74,
    depthWrite: false,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const skylightMat = new THREE.MeshPhysicalMaterial({
    color: 0x1b3446,
    roughness: 0.12,
    metalness: 0.3,
    clearcoat: 0.95,
  });
  const interiorSeatMat = new THREE.MeshStandardMaterial({
    color: 0x3b4854,
    roughness: 0.88,
    metalness: 0.02,
  });
  const interiorAccentMat = new THREE.MeshStandardMaterial({
    color: 0xc8c5bd,
    roughness: 0.65,
    metalness: 0.06,
  });
  const interiorFloorMat = new THREE.MeshStandardMaterial({
    color: 0x32383e,
    roughness: 0.8,
    metalness: 0.06,
  });
  const coveLedMat = new THREE.MeshStandardMaterial({
    color: 0xfff7e6,
    emissive: 0xffe9c2,
    emissiveIntensity: 1.1,
    roughness: 0.2,
  });
  const headLightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xf4f9ff,
    emissiveIntensity: 2.0,
    roughness: 0.15,
  });
  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xeaf6ff,
    emissive: 0xd9f0ff,
    emissiveIntensity: 1.4,
    roughness: 0.15,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0xc81e1e,
    emissive: 0xff2119,
    emissiveIntensity: 0.7,
    roughness: 0.2,
  });
  const reverseLightMat = new THREE.MeshStandardMaterial({
    color: 0xf6f6f2,
    emissive: 0xffffff,
    emissiveIntensity: 0.05,
    roughness: 0.2,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.85,
    roughness: 0.25,
  });
  const evAccentMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.65,
    roughness: 0.25,
  });

  // 1. Sculpted Aerodynamic Lower Body Hull (side-profile extrusion with raked nose & curved tail!)
  // Side profile coordinates: horizontal x => world +Z (rear -4.7 .. front +4.7), vertical y => world +Y
  const chassisUnder = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.28, 8.95), matteTrimMat);
  chassisUnder.position.set(0, 0.48, 0);
  chassisUnder.castShadow = true;
  chassisUnder.receiveShadow = true;
  bodyTilt.add(chassisUnder);

  const lowerProfile = new THREE.Shape();
  lowerProfile.moveTo(-4.62, 0.54);
  lowerProfile.lineTo(4.28, 0.54);
  // Subtle aerodynamic upward sweep at front chin bumper
  lowerProfile.quadraticCurveTo(4.68, 0.58, 4.74, 0.86);
  lowerProfile.lineTo(4.7, 1.48);
  lowerProfile.lineTo(-4.68, 1.48);
  lowerProfile.lineTo(-4.72, 0.82);
  lowerProfile.quadraticCurveTo(-4.7, 0.58, -4.62, 0.54);

  const lowerBody = new THREE.Mesh(
    extrudeSideProfile(lowerProfile, 2.66, 0.04, 0.08, 3),
    primaryPaintMat,
  );
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;
  bodyTilt.add(lowerBody);

  // Subtle sculpted side rocker skirt + thin brushed-aluminum beltline molding
  const skirtGeo = new THREE.BoxGeometry(2.72, 0.14, 9.04);
  const skirt = new THREE.Mesh(skirtGeo, matteTrimMat);
  skirt.position.set(0, 0.54, 0);
  bodyTilt.add(skirt);

  // Ice-blue flush EV side trim accent glow strip along lower skirt
  const evStripGeo = new THREE.BoxGeometry(2.74, 0.032, 3.6);
  const evStrip = new THREE.Mesh(evStripGeo, evAccentMat);
  evStrip.position.set(0, 0.62, 0.05);
  bodyTilt.add(evStrip);

  // Crisp modern accent livery band + dynamic upward graphic slash toward the rear!
  const sideBand = new THREE.Mesh(new THREE.BoxGeometry(2.73, 0.18, 8.92), accentPaintMat);
  sideBand.position.set(0, 1.24, -0.02);
  bodyTilt.add(sideBand);

  const beltTrim = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.045, 9.18), brushedAluMat);
  beltTrim.position.set(0, 1.49, 0.0);
  bodyTilt.add(beltTrim);

  // Diagonal futuristic livery slash panels on both sides behind front wheel
  const slashShape = new THREE.Shape();
  slashShape.moveTo(0, 0);
  slashShape.lineTo(1.25, 0);
  slashShape.lineTo(2.15, 0.92);
  slashShape.lineTo(1.55, 0.92);
  slashShape.closePath();
  const slashGeo = extrudeSideProfile(slashShape, 0.035, 0.005, 0.005, 1);
  for (const side of [-1, 1]) {
    const slash = new THREE.Mesh(slashGeo, accentPaintMat);
    slash.position.set(side * 1.35, 0.6, -1.65);
    bodyTilt.add(slash);
    const slash2 = new THREE.Mesh(slashGeo, pianoBlackMat);
    slash2.scale.set(1, 1, 0.52);
    slash2.position.set(side * 1.355, 0.6, -2.55);
    bodyTilt.add(slash2);
  }

  // Sculpted rounded wheel-arch fender flares (front z=2.75, rear z=-2.65)
  const archFlareGeo = new THREE.TorusGeometry(0.61, 0.075, 10, 20, Math.PI);
  archFlareGeo.rotateY(Math.PI / 2);
  for (const az of [2.75, -2.65]) {
    for (const side of [-1, 1]) {
      const flare = new THREE.Mesh(archFlareGeo, matteTrimMat);
      flare.position.set(side * 1.32, 0.56, az);
      bodyTilt.add(flare);
      // Dark inner wheel well liner shadow blocker
      const well = new THREE.Mesh(
        new THREE.CylinderGeometry(0.58, 0.58, 0.44, 16),
        matteTrimMat,
      );
      well.rotation.z = Math.PI / 2;
      well.position.set(side * 1.15, 0.54, az);
      bodyTilt.add(well);
    }
  }

  // 2. Visible Illuminated Minimalist Interior (Nordic transit cabin)
  const intFloor = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.08, 8.7), interiorFloorMat);
  intFloor.position.set(0, 0.88, 0);
  bodyTilt.add(intFloor);

  // Subtle warm ceiling cove LED light strips
  for (const side of [-0.55, 0.55]) {
    const cove = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 7.6), coveLedMat);
    cove.position.set(side, 2.74, -0.2);
    bodyTilt.add(cove);
  }

  // Contoured commuter seating rows with light headrests & brushed grab poles
  const poleGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.85, 6);
  for (let i = -3; i <= 2; i++) {
    const zPos = i * 1.15;
    const seatL = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.54, 0.46), interiorSeatMat);
    seatL.position.set(0.74, 1.24, zPos);
    bodyTilt.add(seatL);
    const hrL = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.16, 0.12), interiorAccentMat);
    hrL.position.set(0.74, 1.56, zPos - 0.16);
    bodyTilt.add(hrL);
    if (i < 1) {
      const seatR = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.54, 0.46), interiorSeatMat);
      seatR.position.set(-0.76, 1.24, zPos);
      bodyTilt.add(seatR);
      const hrR = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.12), interiorAccentMat);
      hrR.position.set(-0.76, 1.56, zPos - 0.16);
      bodyTilt.add(hrR);
    }
    if (i % 2 === 0) {
      const p = new THREE.Mesh(poleGeo, brushedAluMat);
      p.position.set(0.32, 1.82, zPos + 0.25);
      bodyTilt.add(p);
    }
  }

  // Minimalist driver cockpit & curved dual-screen digital instrument dash
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.52, 0.62), matteTrimMat);
  dash.position.set(0.45, 1.24, 3.88);
  bodyTilt.add(dash);
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 0.04), evAccentMat);
  screen.position.set(0.48, 1.52, 3.74);
  screen.rotation.x = -0.35;
  bodyTilt.add(screen);

  // 3. Frameless Wraparound Panoramic Black-Glass Greenhouse + Structural Pillars
  const pillarPositions = [-4.15, -2.05, 0.0, 2.05, 3.92];
  const pillarGeo = new THREE.BoxGeometry(0.11, 1.28, 0.13);
  for (const zp of pillarPositions) {
    const pL = new THREE.Mesh(pillarGeo, pianoBlackMat);
    pL.position.set(1.24, 2.12, zp);
    bodyTilt.add(pL);
    const pR = new THREE.Mesh(pillarGeo, pianoBlackMat);
    pR.position.set(-1.24, 2.12, zp);
    bodyTilt.add(pR);
  }

  // Glossy black frameless upper surround mask wrapping cleanly around side/front/rear
  const upperGlassProfile = new THREE.Shape();
  upperGlassProfile.moveTo(-4.6, 1.48);
  upperGlassProfile.lineTo(4.68, 1.48);
  // Sleek subtle tram-like forward rake on windshield
  upperGlassProfile.lineTo(4.36, 2.74);
  upperGlassProfile.lineTo(-4.5, 2.74);
  upperGlassProfile.closePath();

  const greenhouse = new THREE.Mesh(
    extrudeSideProfile(upperGlassProfile, 2.6, 0.02, 0.04, 2),
    glassMat,
  );
  greenhouse.renderOrder = 2;
  bodyTilt.add(greenhouse);

  // Black painted rear corner D-pillar fairing + sculpted rear architectural fascia
  const dPillarShape = new THREE.Shape();
  dPillarShape.moveTo(-4.68, 1.44);
  dPillarShape.lineTo(-3.98, 1.44);
  dPillarShape.lineTo(-4.18, 2.8);
  dPillarShape.lineTo(-4.56, 2.8);
  dPillarShape.closePath();
  for (const side of [-1, 1]) {
    const dp = new THREE.Mesh(extrudeSideProfile(dPillarShape, 0.18, 0.02, 0.02, 2), primaryPaintMat);
    dp.position.x = side * 1.24;
    dp.castShadow = true;
    bodyTilt.add(dp);
  }

  // Sculpted gloss-black rear upper frame surround flanking rear window
  const rearFrame = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.28, 0.24), pianoBlackMat);
  rearFrame.position.set(0, 2.12, -4.46);
  rearFrame.castShadow = true;
  bodyTilt.add(rearFrame);
  const rearWin = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.78, 0.08), skylightMat);
  rearWin.position.set(0, 2.26, -4.57);
  bodyTilt.add(rearWin);

  // Dual subtle parked front windshield wipers on lower cowl
  const wiperGeo = new THREE.BoxGeometry(0.95, 0.045, 0.05);
  const wiperL = new THREE.Mesh(wiperGeo, matteTrimMat);
  wiperL.position.set(0.54, 1.62, 4.66);
  wiperL.rotation.z = 0.09;
  bodyTilt.add(wiperL);
  const wiperR = new THREE.Mesh(wiperGeo, matteTrimMat);
  wiperR.position.set(-0.54, 1.62, 4.66);
  wiperR.rotation.z = -0.09;
  bodyTilt.add(wiperR);

  // 4. Animated Frameless Pneumatic Sliding Double Doors on RIGHT/CURB side (-X)
  const doorGeo = new THREE.BoxGeometry(0.075, 1.98, 0.94);
  const doorFront = new THREE.Mesh(doorGeo, glassMat);
  doorFront.position.set(-1.33, 1.6, 2.65);
  doorFront.renderOrder = 3;
  bodyTilt.add(doorFront);

  const doorRear = new THREE.Mesh(doorGeo, glassMat);
  doorRear.position.set(-1.33, 1.6, 1.66);
  doorRear.renderOrder = 3;
  bodyTilt.add(doorRear);

  // Subtle recessed door header bar & glowing soft threshold step strip
  const doorHeader = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 2.16), pianoBlackMat);
  doorHeader.position.set(-1.32, 2.65, 2.15);
  bodyTilt.add(doorHeader);
  const doorStep = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 1.96), evAccentMat);
  doorStep.position.set(-1.32, 0.62, 2.15);
  bodyTilt.add(doorStep);

  // 5. Continuous Sculpted Aerodynamic Roof Canopy, Integrated Visor Brow & Spoiler!
  // Streamlined train-like side elevation profile sweeping smoothly from rear spoiler to front visor
  const roofProfile = new THREE.Shape();
  roofProfile.moveTo(-4.7, 2.7);
  roofProfile.lineTo(4.52, 2.7);
  // Dramatic sleek tram-bus front brow overhang
  roofProfile.quadraticCurveTo(4.78, 2.76, 4.64, 3.04);
  roofProfile.quadraticCurveTo(4.42, 3.24, 3.85, 3.26);
  // Continuous swept aero roof fairing hiding battery packs cleanly
  roofProfile.lineTo(-3.9, 3.26);
  // Integrated sporty rear roof spoiler lip
  roofProfile.quadraticCurveTo(-4.48, 3.24, -4.74, 3.02);
  roofProfile.quadraticCurveTo(-4.78, 2.82, -4.7, 2.7);

  const roofShell = new THREE.Mesh(
    extrudeSideProfile(roofProfile, 2.58, 0.05, 0.1, 3),
    accentPaintMat,
  );
  roofShell.castShadow = true;
  roofShell.receiveShadow = true;
  bodyTilt.add(roofShell);

  // Primary livery sweeping roof crown stripe rail
  const crownGeo = new THREE.BoxGeometry(2.14, 0.08, 7.6);
  const roofCrown = new THREE.Mesh(crownGeo, primaryPaintMat);
  roofCrown.position.set(0, 3.31, -0.02);
  bodyTilt.add(roofCrown);

  // Sleek dark recessed aero fairing center channel with skylights & cooling louvers
  const centerChannel = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.09, 7.1), pianoBlackMat);
  centerChannel.position.set(0, 3.34, -0.08);
  bodyTilt.add(centerChannel);

  // Flush smoked panoramic roof skylight panes
  for (const sz of [1.2, -1.55]) {
    const skylight = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.04, 1.95), skylightMat);
    skylight.position.set(0, 3.38, sz);
    bodyTilt.add(skylight);
  }

  // Opportunity fast-charging copper/aluminum pantograph contact rails on front roof
  for (const rx of [-0.42, 0, 0.42]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 1.15), copperMat);
    rail.position.set(rx, 3.4, 2.85);
    bodyTilt.add(rail);
  }

  // Brushed aluminum heat-pump side intake louvers near rear roof
  for (let l = 0; l < 4; l++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.05, 0.11), brushedAluMat);
    fin.position.set(0, 3.39, -2.85 - l * 0.22);
    fin.rotation.x = 0.25;
    bodyTilt.add(fin);
  }

  // Gloss-black cantilevered rear roof spoiler lip housing high-mount LED blade
  const rearSpoiler = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.13, 0.34), pianoBlackMat);
  rearSpoiler.position.set(0, 3.16, -4.64);
  bodyTilt.add(rearSpoiler);

  // 6. High-Resolution Amber Dot-Matrix LED Destination Displays (Front, Rear & Curb Side)
  const destTex = createDestinationTexture(routeLabel, livery.primary);
  const destinationMat = new THREE.MeshStandardMaterial({
    map: destTex,
    emissive: 0xffffff,
    emissiveMap: destTex,
    emissiveIntensity: 0.95,
    roughness: 0.2,
  });

  // Recessed black visor mask across upper front brow (proud of curved nose bevel)
  const frontVisor = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.4, 0.14), pianoBlackMat);
  frontVisor.position.set(0, 2.91, 4.71);
  bodyTilt.add(frontVisor);
  const frontDest = new THREE.Mesh(new THREE.PlaneGeometry(2.04, 0.32), destinationMat);
  frontDest.position.set(0, 2.91, 4.79);
  bodyTilt.add(frontDest);

  // Side curb-door LED route matrix
  const sideDest = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 0.2), destinationMat);
  sideDest.position.set(-1.355, 2.48, 0.65);
  sideDest.rotation.y = -Math.PI / 2;
  bodyTilt.add(sideDest);

  // 7. Futuristic Front Mask & Signature Continuous LED Lightbar
  const frontMask = new THREE.Mesh(new THREE.BoxGeometry(2.46, 0.42, 0.12), pianoBlackMat);
  frontMask.position.set(0, 1.0, 4.72);
  bodyTilt.add(frontMask);

  // Full-width thin crisp DRL blade across front nose
  const drlBar = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.055, 0.08), drlMat);
  drlBar.position.set(0, 1.15, 4.77);
  bodyTilt.add(drlBar);

  // Twin stacked projector LED headlights tucked into dark sculpted outer pods
  const hlGeo = new THREE.BoxGeometry(0.42, 0.1, 0.08);
  for (const side of [-1, 1]) {
    const hlTop = new THREE.Mesh(hlGeo, headLightMat);
    hlTop.position.set(side * 0.94, 1.01, 4.78);
    bodyTilt.add(hlTop);
    const hlBot = new THREE.Mesh(hlGeo, headLightMat);
    hlBot.position.set(side * 0.94, 0.88, 4.78);
    bodyTilt.add(hlBot);
  }

  // Sculpted lower chin diffuser spoiler
  const frontSplitter = new THREE.Mesh(new THREE.BoxGeometry(2.68, 0.14, 0.24), matteTrimMat);
  frontSplitter.position.set(0, 0.54, 4.68);
  bodyTilt.add(frontSplitter);

  // Front subtle metallic transit emblem
  const emblem = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 16), brushedAluMat);
  emblem.rotation.x = Math.PI / 2;
  emblem.position.set(0, 0.96, 4.79);
  bodyTilt.add(emblem);

  // 8. Signature Wraparound C-Shaped Rear LED Taillight & Aero Diffuser (Chase View Hero!)
  const rearLowerMask = new THREE.Mesh(new THREE.BoxGeometry(2.68, 0.42, 0.18), pianoBlackMat);
  rearLowerMask.position.set(0, 0.72, -4.64);
  bodyTilt.add(rearLowerMask);

  // Continuous horizontal rear red LED bridge bar connecting into C-shaped vertical blades
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.12, 0.14), brakeLightMat);
  tailBar.position.set(0, 1.08, -4.74);
  bodyTilt.add(tailBar);

  // Tall sculptural vertical rear corner LED signature blades sweeping up D-pillars
  const cornerBladeGeo = new THREE.BoxGeometry(0.11, 1.48, 0.14);
  for (const side of [-1, 1]) {
    const blade = new THREE.Mesh(cornerBladeGeo, brakeLightMat);
    blade.position.set(side * 1.24, 1.78, -4.74);
    bodyTilt.add(blade);
    // Crisp inward return hook at top of C-signature
    const hook = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.09, 0.14), brakeLightMat);
    hook.position.set(side * 1.11, 2.52, -4.74);
    bodyTilt.add(hook);
  }

  // High-mount spoiler brake strip
  const topTail = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.075, 0.09), brakeLightMat);
  topTail.position.set(0, 3.16, -4.81);
  bodyTilt.add(topTail);

  // Recessed rear LED destination badge framed in piano black
  const rearBadgeFrame = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.36, 0.08), pianoBlackMat);
  rearBadgeFrame.position.set(0, 1.56, -4.68);
  bodyTilt.add(rearBadgeFrame);
  const rearBadge = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 0.28), destinationMat);
  rearBadge.position.set(0, 1.56, -4.73);
  rearBadge.rotation.y = Math.PI;
  bodyTilt.add(rearBadge);

  // Sculpted lower aero diffuser vertical strakes + license plate recess
  for (const fx of [-0.9, -0.62, 0.62, 0.9]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 0.18), matteTrimMat);
    fin.position.set(fx, 0.62, -4.7);
    bodyTilt.add(fin);
  }
  const rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.17), accentPaintMat);
  rearPlate.position.set(0, 0.72, -4.74);
  rearPlate.rotation.y = Math.PI;
  bodyTilt.add(rearPlate);

  // Twin crisp LED reverse light strips
  const revGeo = new THREE.BoxGeometry(0.36, 0.075, 0.09);
  for (const side of [-1, 1]) {
    const rev = new THREE.Mesh(revGeo, reverseLightMat);
    rev.position.set(side * 0.84, 0.88, -4.73);
    bodyTilt.add(rev);
  }

  // Flush amber side clearance markers
  const markerGeo = new THREE.BoxGeometry(0.05, 0.06, 0.26);
  for (const sz of [-3.45, -0.1, 3.35]) {
    for (const side of [-1, 1]) {
      const m = new THREE.Mesh(markerGeo, amberMat);
      m.position.set(side * 1.37, 0.72, sz);
      bodyTilt.add(m);
    }
  }

  // 9. Modern Digital Camera-Mirror Pods on Swept Curved Wing Arms (no chunky old mirrors!)
  for (const side of [-1, 1]) {
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 1.28, 2.38, 4.18),
      new THREE.Vector3(side * 1.56, 2.32, 4.38),
      new THREE.Vector3(side * 1.68, 2.2, 4.44),
    ]);
    const arm = new THREE.Mesh(
      new THREE.TubeGeometry(armCurve, 8, 0.036, 6, false),
      pianoBlackMat,
    );
    bodyTilt.add(arm);

    const camPod = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.24, 0.16), pianoBlackMat);
    camPod.position.set(side * 1.68, 2.12, 4.42);
    bodyTilt.add(camPod);
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.05), evAccentMat);
    lens.position.set(side * 1.68, 2.04, 4.35);
    bodyTilt.add(lens);
  }

  // 10. Multi-Part EV Aero Turbine Wheels grounded at exact y = 0.52 (radius 0.52 -> y = 0 contact)
  const frontWheels: THREE.Group[] = [];
  const allWheelMeshes: THREE.Group[] = [];
  const wheelAccentMats: THREE.MeshStandardMaterial[] = [];
  const axleZ = [2.75, -2.65];
  for (let a = 0; a < axleZ.length; a++) {
    for (const side of [-1, 1]) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(side * 1.18, 0.52, axleZ[a]);
      const built = buildWheel(livery.hexPrimary);
      steerPivot.add(built.group);
      root.add(steerPivot);
      allWheelMeshes.push(built.group);
      wheelAccentMats.push(built.accentRingMat);
      if (a === 0) frontWheels.push(steerPivot);
    }
  }

  function setLivery(nextId: LiveryId): void {
    const preset = LIVERY_PRESETS.find((p) => p.id === nextId) ?? LIVERY_PRESETS[0];
    primaryPaintMat.color.setHex(preset.hexPrimary);
    accentPaintMat.color.setHex(preset.hexAccent);
    for (const mat of wheelAccentMats) {
      mat.color.setHex(preset.hexPrimary);
    }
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
