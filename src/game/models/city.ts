import * as THREE from 'three';
import { projectPointToTrack, type RoadTrack, sampleTrackAtS } from '../road';
import {
  createContactShadowTexture,
  createFacadeTexture,
  createGrassTexture,
  createRoadTextures,
  createSidewalkTexture,
  createStopSignTexture,
  type FacadeStyle,
} from '../textures';
import type { ResolvedStop } from '../types';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface StopVisual {
  stop: ResolvedStop;
  bayFrame: THREE.Group;
  beacon: THREE.Mesh;
  passengers: THREE.Group[];
  passengerHome: THREE.Vector3[];
}

export interface CityBuildResult {
  root: THREE.Group;
  stopVisuals: StopVisual[];
  guideChevrons: THREE.InstancedMesh;
  guideChevronCount: number;
  trafficMeshes: {
    group: THREE.Group;
    brakeMat: THREE.MeshStandardMaterial;
  }[];
  dispose: () => void;
}

/**
 * Generates a continuous closed ribbon BufferGeometry along the RoadTrack spline
 * at fixed Y elevation with clean arc-length UVs.
 */
function buildRibbonGeometry(
  track: RoadTrack,
  innerOffset: number,
  outerOffset: number,
  y: number,
  uvRepeatMeters: number,
): THREE.BufferGeometry {
  const n = track.samples.length;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const normals = new Float32Array((n + 1) * 2 * 3);
  const uvs = new Float32Array((n + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const sp = track.samples[i % n];
    const sDist = i === n ? track.totalLength : sp.s;
    const vCoord = sDist / uvRepeatMeters;

    const lx = sp.x + sp.nx * innerOffset;
    const lz = sp.z + sp.nz * innerOffset;
    const rx = sp.x + sp.nx * outerOffset;
    const rz = sp.z + sp.nz * outerOffset;

    const vi = i * 2;
    positions[vi * 3] = lx;
    positions[vi * 3 + 1] = y;
    positions[vi * 3 + 2] = lz;
    positions[(vi + 1) * 3] = rx;
    positions[(vi + 1) * 3 + 1] = y;
    positions[(vi + 1) * 3 + 2] = rz;

    normals[vi * 3] = 0;
    normals[vi * 3 + 1] = 1;
    normals[vi * 3 + 2] = 0;
    normals[(vi + 1) * 3] = 0;
    normals[(vi + 1) * 3 + 1] = 1;
    normals[(vi + 1) * 3 + 2] = 0;

    uvs[vi * 2] = 0;
    uvs[vi * 2 + 1] = vCoord;
    uvs[(vi + 1) * 2] = 1;
    uvs[(vi + 1) * 2 + 1] = vCoord;

    if (i < n) {
      const a = vi;
      const b = vi + 1;
      const c = vi + 2;
      const d = vi + 3;
      // Upward-facing winding (+Y): cross(b - a, c - a) = cross(N, T) = +Y
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Generates a vertical raised curb lip along a spline offset so sidewalks feel
 * cleanly grounded and architectural.
 */
function buildCurbWallGeometry(
  track: RoadTrack,
  offset: number,
  yBottom: number,
  yTop: number,
  faceOutward: boolean,
): THREE.BufferGeometry {
  const n = track.samples.length;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const sp = track.samples[i % n];
    const x = sp.x + sp.nx * offset;
    const z = sp.z + sp.nz * offset;
    const vi = i * 2;
    positions[vi * 3] = x;
    positions[vi * 3 + 1] = yBottom;
    positions[vi * 3 + 2] = z;
    positions[(vi + 1) * 3] = x;
    positions[(vi + 1) * 3 + 1] = yTop;
    positions[(vi + 1) * 3 + 2] = z;

    if (i < n) {
      const a = vi;
      const b = vi + 1;
      const c = vi + 2;
      const d = vi + 3;
      if (faceOutward) indices.push(a, b, c, b, d, c);
      else indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildPassengerFigure(coatColor: number, bagColor: number): THREE.Group {
  const fig = new THREE.Group();
  const legMat = new THREE.MeshStandardMaterial({ color: 0x2a313a, roughness: 0.85 });
  const coatMat = new THREE.MeshStandardMaterial({ color: coatColor, roughness: 0.72 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xe8c4a6, roughness: 0.65 });
  const bagMat = new THREE.MeshStandardMaterial({ color: bagColor, roughness: 0.55 });

  // Grounded legs
  const legGeo = new THREE.CylinderGeometry(0.08, 0.075, 0.76, 8);
  const legL = new THREE.Mesh(legGeo, legMat);
  legL.position.set(-0.1, 0.38, 0);
  legL.castShadow = true;
  fig.add(legL);
  const legR = new THREE.Mesh(legGeo, legMat);
  legR.position.set(0.1, 0.38, 0);
  legR.castShadow = true;
  fig.add(legR);

  // Tapered modern coat torso
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.24, 0.68, 10), coatMat);
  torso.position.set(0, 1.08, 0);
  torso.castShadow = true;
  fig.add(torso);

  // Head
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), headMat);
  head.position.set(0, 1.6, 0);
  head.castShadow = true;
  fig.add(head);

  // Minimal backpack/tote accent
  const bag = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.14), bagMat);
  bag.position.set(0, 1.08, -0.2);
  fig.add(bag);

  return fig;
}

function buildTrafficCar(
  colorHex: number,
  shadowTex: THREE.CanvasTexture,
): { group: THREE.Group; brakeMat: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();

  // Soft contact shadow disc
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 5.4),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.04;
  group.add(shadow);

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    roughness: 0.32,
    metalness: 0.22,
    clearcoat: 0.72,
    clearcoatRoughness: 0.2,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x203544,
    roughness: 0.14,
    metalness: 0.35,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x1c2126,
    roughness: 0.85,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff8e6,
    emissive: 0xffe4ad,
    emissiveIntensity: 1.0,
    roughness: 0.25,
  });
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0xa6201a,
    emissive: 0xff2218,
    emissiveIntensity: 0.35,
    roughness: 0.3,
  });

  // 1. Lower sculpted EV body
  const lower = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.58, 4.35), bodyMat);
  lower.position.y = 0.56;
  lower.castShadow = true;
  lower.receiveShadow = true;
  group.add(lower);

  // 2. Tapered cabin greenhouse
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.52, 2.25), glassMat);
  cabin.position.set(0, 1.08, -0.18);
  cabin.castShadow = true;
  group.add(cabin);

  // Roof cap
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 2.02), bodyMat);
  roof.position.set(0, 1.36, -0.18);
  group.add(roof);

  // 3. Headlight / taillight bars
  const hl = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.1, 0.08), headMat);
  hl.position.set(0, 0.64, 2.18);
  group.add(hl);
  const tl = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.11, 0.08), brakeMat);
  tl.position.set(0, 0.68, -2.18);
  group.add(tl);

  // 4. Four grounded wheels with machined alloy hub rims
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.255, 12);
  rimGeo.rotateZ(Math.PI / 2);
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xd8dce0,
    roughness: 0.28,
    metalness: 0.82,
  });
  const wheelCoords: [number, number][] = [
    [-0.92, 1.36],
    [0.92, 1.36],
    [-0.92, -1.32],
    [0.92, -1.32],
  ];
  for (const [wx, wz] of wheelCoords) {
    const w = new THREE.Mesh(wheelGeo, trimMat);
    w.position.set(wx, 0.32, wz);
    group.add(w);
    const r = new THREE.Mesh(rimGeo, rimMat);
    r.position.set(wx, 0.32, wz);
    group.add(r);
  }

  return { group, brakeMat };
}

function buildBusShelter(stop: ResolvedStop): StopVisual {
  // Active stop glowing bay outline painted flush on the asphalt (y = 0.06)
  const bayFrame = new THREE.Group();
  bayFrame.position.set(stop.bayX, 0.065, stop.bayZ);
  bayFrame.rotation.y = stop.heading;
  const bayMat = new THREE.MeshBasicMaterial({
    color: 0xe8452c,
    transparent: true,
    opacity: 0.9,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const bayFillMat = new THREE.MeshBasicMaterial({
    color: 0xe8452c,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const fill = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 11.2), bayFillMat);
  fill.rotation.x = -Math.PI / 2;
  bayFrame.add(fill);

  // 4 crisp corner brackets framing the bay
  const barW = 0.24;
  const bLong = new THREE.BoxGeometry(barW, 0.03, 2.4);
  const bShort = new THREE.BoxGeometry(1.15, 0.03, barW);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const m1 = new THREE.Mesh(bLong, bayMat);
      m1.position.set(sx * 1.65, 0.02, sz * 4.4);
      bayFrame.add(m1);
      const m2 = new THREE.Mesh(bShort, bayMat);
      m2.position.set(sx * 1.18, 0.02, sz * 5.55);
      bayFrame.add(m2);
    }
  }

  // Tall floating route diamond beacon above the stop for clear long-range sightline
  const beacon = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.95, 0),
    new THREE.MeshStandardMaterial({
      color: 0xe8452c,
      emissive: 0xe8452c,
      emissiveIntensity: 0.55,
      roughness: 0.2,
      metalness: 0.15,
    }),
  );
  beacon.scale.set(0.85, 1.35, 0.85);
  beacon.position.set(0, 7.6, 0);
  bayFrame.add(beacon);

  // Waiting passengers standing neatly on the road-facing apron (-nx direction from shelter)
  const coatPalette = [0x1e56d9, 0xe8452c, 0x1b7f62, 0xd98a14, 0x3b4856, 0x9c4a3b];
  const passengers: THREE.Group[] = [];
  const passengerHome: THREE.Vector3[] = [];
  for (let p = 0; p < stop.waitingCount; p++) {
    const fig = buildPassengerFigure(
      coatPalette[(stop.index * 3 + p) % coatPalette.length],
      0x22262b,
    );
    const along = (p - (stop.waitingCount - 1) * 0.5) * 0.92;
    const towardRoad = 0.85 + (p % 2) * 0.25;
    const wx = stop.shelterX - stop.nx * towardRoad + stop.tx * along;
    const wz = stop.shelterZ - stop.nz * towardRoad + stop.tz * along;
    fig.position.set(wx, 0.16, wz);
    // Face directly toward the road bay (-nx, -nz)
    fig.rotation.y = Math.atan2(-stop.nx, -stop.nz);
    passengers.push(fig);
    passengerHome.push(new THREE.Vector3(wx, 0.16, wz));
  }

  return {
    stop,
    bayFrame,
    beacon,
    passengers,
    passengerHome,
  };
}

export function buildCityEnvironment(
  track: RoadTrack,
  maxAnisotropy: number,
  trafficColors: number[],
): CityBuildResult {
  const root = new THREE.Group();
  const rng = mulberry32(track.route.id === 'civic' ? 777 : 991);
  const disposables: { dispose: () => void }[] = [];

  const roadTex = createRoadTextures(maxAnisotropy);
  const sidewalkTex = createSidewalkTexture(maxAnisotropy);
  const grassTex = createGrassTexture(maxAnisotropy);
  const shadowTex = createContactShadowTexture();
  disposables.push(roadTex.map, roadTex.roughnessMap, sidewalkTex, grassTex, shadowTex);

  const facadeStyles: FacadeStyle[] = ['limestone', 'slate', 'terracotta', 'alabaster'];
  const facades = facadeStyles.map((st) => {
    const f = createFacadeTexture(st, maxAnisotropy);
    disposables.push(f.map, f.roughnessMap);
    return new THREE.MeshStandardMaterial({
      map: f.map,
      roughnessMap: f.roughnessMap,
      roughness: 0.92,
      metalness: 0.08,
    });
  });

  // 1. Continuous sunlit architectural park ground extending past fog horizon
  const groundMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    roughness: 0.95,
    metalness: 0.0,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(760, 760), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  ground.receiveShadow = true;
  root.add(ground);

  // Subtle decorative architectural plaza apron inside loop center
  const plazaMat = new THREE.MeshStandardMaterial({
    map: sidewalkTex,
    roughness: 0.86,
    metalness: 0.02,
  });
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(36, 36, 0.14, 40), plazaMat);
  plaza.position.set(0, 0.07, 0);
  plaza.receiveShadow = true;
  root.add(plaza);

  // Hero Central Landmark: Modern Sculptural Civic Pavilion Arch + Reflecting Pool (tall silhouette vista)
  const landmark = new THREE.Group();
  landmark.position.set(0, 0.14, 0);
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xefede7, roughness: 0.55, metalness: 0.06 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xe8452c, roughness: 0.35, metalness: 0.12 });
  const poolMat = new THREE.MeshPhysicalMaterial({
    color: 0x4e8eb0,
    roughness: 0.08,
    metalness: 0.18,
    clearcoat: 1.0,
  });

  // Reflecting pool rim + water plane
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(11.5, 11.8, 0.55, 36), concreteMat);
  rim.position.y = 0.275;
  rim.receiveShadow = true;
  landmark.add(rim);
  const water = new THREE.Mesh(new THREE.CylinderGeometry(10.6, 10.6, 0.08, 36), poolMat);
  water.position.y = 0.56;
  landmark.add(water);

  // Sculpted monumental arch + slender spire soaring above the skyline
  const archGeo = new THREE.TorusGeometry(9.5, 1.1, 14, 40, Math.PI);
  const arch = new THREE.Mesh(archGeo, concreteMat);
  arch.position.set(0, 0.5, 0);
  arch.castShadow = true;
  landmark.add(arch);

  const archAccent = new THREE.Mesh(new THREE.TorusGeometry(9.5, 0.35, 10, 40, Math.PI), accentMat);
  archAccent.position.set(0, 0.5, 1.12);
  landmark.add(archAccent);

  const towerCol = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.8, 34, 8), concreteMat);
  towerCol.position.set(-4, 17, -6);
  towerCol.castShadow = true;
  landmark.add(towerCol);
  const towerCap = new THREE.Mesh(new THREE.OctahedronGeometry(2.4, 0), accentMat);
  towerCap.position.set(-4, 35.8, -6);
  landmark.add(towerCap);
  root.add(landmark);

  // 2. Road ribbon (y = 0.03), Sidewalks (y = 0.16), Curb walls
  const hw = track.route.roadHalfWidth;
  const sw = track.route.sidewalkWidth;

  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex.map,
    roughnessMap: roadTex.roughnessMap,
    roughness: 0.92,
    metalness: 0.04,
  });
  const roadMesh = new THREE.Mesh(buildRibbonGeometry(track, -hw, hw, 0.035, 18), roadMat);
  roadMesh.receiveShadow = true;
  root.add(roadMesh);

  const swOuterMat = new THREE.MeshStandardMaterial({
    map: sidewalkTex,
    roughness: 0.85,
    metalness: 0.02,
  });
  const swRight = new THREE.Mesh(buildRibbonGeometry(track, hw, hw + sw, 0.16, 12), swOuterMat);
  swRight.receiveShadow = true;
  root.add(swRight);
  const swLeft = new THREE.Mesh(buildRibbonGeometry(track, -(hw + sw), -hw, 0.16, 12), swOuterMat);
  swLeft.receiveShadow = true;
  root.add(swLeft);

  const curbMat = new THREE.MeshStandardMaterial({
    color: 0xaead9f,
    roughness: 0.84,
    side: THREE.DoubleSide,
  });
  root.add(new THREE.Mesh(buildCurbWallGeometry(track, hw, 0.02, 0.16, false), curbMat));
  root.add(new THREE.Mesh(buildCurbWallGeometry(track, -hw, 0.02, 0.16, true), curbMat));
  root.add(new THREE.Mesh(buildCurbWallGeometry(track, hw + sw, 0, 0.16, true), curbMat));
  root.add(new THREE.Mesh(buildCurbWallGeometry(track, -(hw + sw), 0, 0.16, false), curbMat));

  // 3. Instanced directional route guide chevrons painted softly on the right lane
  const chevronShape = new THREE.Shape();
  chevronShape.moveTo(0, 1.35);
  chevronShape.lineTo(1.25, -0.55);
  chevronShape.lineTo(0.62, -0.55);
  chevronShape.lineTo(0, 0.42);
  chevronShape.lineTo(-0.62, -0.55);
  chevronShape.lineTo(-1.25, -0.55);
  chevronShape.closePath();
  const chevronGeo = new THREE.ShapeGeometry(chevronShape);
  chevronGeo.rotateX(-Math.PI / 2);
  const chevronMat = new THREE.MeshBasicMaterial({
    color: 0xe8452c,
    transparent: true,
    opacity: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    depthWrite: false,
  });
  const guideChevronCount = 12;
  const guideChevrons = new THREE.InstancedMesh(chevronGeo, chevronMat, guideChevronCount);
  guideChevrons.frustumCulled = false;
  root.add(guideChevrons);

  // 4. Bus stop shelters, bay decals, beacons & waiting passengers
  const stopVisuals: StopVisual[] = [];
  for (const stop of track.stops) {
    const signTex = createStopSignTexture(stop.code, stop.name);
    disposables.push(signTex);
    const vis = buildBusShelter(stop);
    root.add(vis.bayFrame);
    for (const p of vis.passengers) root.add(p);
    stopVisuals.push(vis);

    const sGroup = buildShelterVisualGroup(stop, signTex, shadowTex);
    root.add(sGroup);
  }

  // 5. Modern Composite Architectural Buildings (cleared outside road + sidewalk)
  const podiumMat = new THREE.MeshStandardMaterial({ color: 0xd9d6ce, roughness: 0.78 });
  const roofTrimMat = new THREE.MeshStandardMaterial({ color: 0x3b4248, roughness: 0.45, metalness: 0.45 });
  const clearDist = hw + sw + 10.5;
  const buildingSpots: { x: number; z: number; w: number; d: number; h: number }[] = [];

  for (let gx = -165; gx <= 165; gx += 26) {
    for (let gz = -150; gz <= 150; gz += 26) {
      const bx = gx + (rng() - 0.5) * 6;
      const bz = gz + (rng() - 0.5) * 6;
      // Keep central civic plaza monument clear
      if (Math.hypot(bx, bz) < 28) continue;
      const proj = projectPointToTrack(track, bx, bz);
      if (Math.abs(proj.lateralOffset) < clearDist) continue;
      // Avoid crowding existing buildings
      if (buildingSpots.some((s) => Math.hypot(s.x - bx, s.z - bz) < 19)) continue;

      const w = 12 + rng() * 8;
      const d = 12 + rng() * 8;
      const distCenter = Math.hypot(bx, bz);
      const h = distCenter < 68 ? 16 + rng() * 26 : 10 + rng() * 22;
      buildingSpots.push({ x: bx, z: bz, w, d, h });

      const bldg = new THREE.Group();
      bldg.position.set(bx, 0, bz);
      bldg.rotation.y = Math.round(rng() * 3) * (Math.PI / 2);

      // Ground-floor podium base
      const podH = 3.2;
      const podium = new THREE.Mesh(new THREE.BoxGeometry(w + 1.2, podH, d + 1.2), podiumMat);
      podium.position.y = podH * 0.5;
      podium.castShadow = true;
      podium.receiveShadow = true;
      bldg.add(podium);

      // Textured main architectural tower shaft
      const facadeMat = facades[Math.floor(rng() * facades.length)];
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), facadeMat);
      shaft.position.y = podH + h * 0.5;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      bldg.add(shaft);

      // Stepped crown / parapet roof accent
      const crown = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.72, 2.2 + rng() * 2.4, d * 0.72),
        roofTrimMat,
      );
      crown.position.y = podH + h + 1.1;
      crown.castShadow = true;
      bldg.add(crown);

      root.add(bldg);
    }
  }

  // 6. Instanced Stylized Avenue Trees (trunks + double-tier architectural foliage)
  const treePositions: { x: number; z: number; scale: number }[] = [];
  const treeCount = 68;
  for (let i = 0; i < treeCount; i++) {
    const s = (i / treeCount) * track.totalLength;
    const sp = sampleTrackAtS(track, s);
    const side = i % 2 === 0 ? 1 : -1;
    const off = hw + sw + 3.2 + (i % 3) * 1.4;
    const tx = sp.x + sp.nx * side * off;
    const tz = sp.z + sp.nz * side * off;
    // Don't block bus stop shelters
    if (track.stops.some((st) => Math.hypot(st.shelterX - tx, st.shelterZ - tz) < 7.5)) continue;
    treePositions.push({ x: tx, z: tz, scale: 0.85 + rng() * 0.34 });
  }
  // Extra grove trees in the central civic park
  for (let i = 0; i < 22; i++) {
    const ang = (i / 22) * Math.PI * 2;
    const r = 16 + rng() * 14;
    treePositions.push({ x: Math.cos(ang) * r, z: Math.sin(ang) * r, scale: 0.9 + rng() * 0.4 });
  }

  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.3, 2.6, 8);
  trunkGeo.translate(0, 1.3, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b5340, roughness: 0.92 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
  trunks.castShadow = true;

  const canopyGeo = new THREE.IcosahedronGeometry(1.85, 1);
  canopyGeo.scale(1.06, 1.0, 1.06);
  canopyGeo.translate(0, 3.65, 0);
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, metalness: 0.0 });
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, treePositions.length);
  canopies.castShadow = true;

  const crownGeo = new THREE.IcosahedronGeometry(1.28, 1);
  crownGeo.scale(0.95, 1.1, 0.95);
  crownGeo.translate(0.15, 5.15, -0.1);
  const canopyCrowns = new THREE.InstancedMesh(crownGeo, canopyMat, treePositions.length);
  canopyCrowns.castShadow = true;

  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  const greens = [0x3c764b, 0x4c8a56, 0x336641, 0x5c965c, 0x417049];
  treePositions.forEach((tp, i) => {
    dummy.position.set(tp.x, 0.14, tp.z);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.setScalar(tp.scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    canopies.setMatrixAt(i, dummy.matrix);
    canopyCrowns.setMatrixAt(i, dummy.matrix);
    c.setHex(greens[i % greens.length]);
    canopies.setColorAt(i, c);
    c.offsetHSL(0.01, 0.04, 0.07);
    canopyCrowns.setColorAt(i, c);
  });
  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  canopyCrowns.instanceMatrix.needsUpdate = true;
  if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
  if (canopyCrowns.instanceColor) canopyCrowns.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  canopies.computeBoundingSphere();
  canopyCrowns.computeBoundingSphere();
  root.add(trunks, canopies, canopyCrowns);

  // 7. Instanced Modern Streetlamps along outer sidewalk
  const lampCount = 34;
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.11, 6.2, 6);
  poleGeo.translate(0, 3.1, 0);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2c333a, roughness: 0.4, metalness: 0.78 });
  const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampCount);
  const bulbGeo = new THREE.BoxGeometry(0.95, 0.14, 0.36);
  bulbGeo.translate(0.4, 6.2, 0);
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xf7f2e4,
    emissive: 0xffe9b5,
    emissiveIntensity: 0.5,
    roughness: 0.3,
  });
  const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lampCount);

  for (let i = 0; i < lampCount; i++) {
    const sp = sampleTrackAtS(track, (i / lampCount) * track.totalLength);
    const lx = sp.x + sp.nx * (hw + 1.0);
    const lz = sp.z + sp.nz * (hw + 1.0);
    dummy.position.set(lx, 0.16, lz);
    dummy.rotation.set(0, Math.atan2(sp.tx, sp.tz), 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);
    bulbs.setMatrixAt(i, dummy.matrix);
  }
  poles.instanceMatrix.needsUpdate = true;
  bulbs.instanceMatrix.needsUpdate = true;
  poles.computeBoundingSphere();
  bulbs.computeBoundingSphere();
  root.add(poles, bulbs);

  // 8. Traffic Car Meshes
  const trafficMeshes: { group: THREE.Group; brakeMat: THREE.MeshStandardMaterial }[] = [];
  for (let i = 0; i < track.route.trafficCount; i++) {
    const carObj = buildTrafficCar(trafficColors[i % trafficColors.length], shadowTex);
    root.add(carObj.group);
    trafficMeshes.push(carObj);
  }

  return {
    root,
    stopVisuals,
    guideChevrons,
    guideChevronCount,
    trafficMeshes,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

function buildShelterVisualGroup(
  stop: ResolvedStop,
  signTex: THREE.CanvasTexture,
  shadowTex: THREE.CanvasTexture,
): THREE.Group {
  const shelter = new THREE.Group();
  shelter.position.set(stop.shelterX, 0.16, stop.shelterZ);
  shelter.rotation.y = stop.heading;

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x262c32,
    roughness: 0.34,
    metalness: 0.82,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0xf4f3ef,
    roughness: 0.42,
    metalness: 0.12,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0xb78452,
    roughness: 0.78,
    metalness: 0.04,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x8bb6c9,
    roughness: 0.12,
    metalness: 0.1,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });

  // With rotation.y = stop.heading, local +X points toward the road bay (-nx, -nz)
  // and local -X points away from the road (+nx, +nz).
  const backPanel = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.5, 5.4), glassMat);
  backPanel.position.set(-1.1, 1.32, 0);
  shelter.add(backPanel);

  const postGeo = new THREE.BoxGeometry(0.14, 2.72, 0.14);
  for (const pz of [-2.4, 0, 2.4]) {
    const post = new THREE.Mesh(postGeo, metalMat);
    post.position.set(-1.02, 1.36, pz);
    post.castShadow = true;
    shelter.add(post);
  }

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.18, 6.2), roofMat);
  canopy.position.set(0.05, 2.8, 0);
  canopy.castShadow = true;
  canopy.receiveShadow = true;
  shelter.add(canopy);

  const fascia = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.16, 6.22),
    new THREE.MeshStandardMaterial({ color: 0xe8452c, roughness: 0.4 }),
  );
  fascia.position.set(1.44, 2.8, 0);
  shelter.add(fascia);

  const bench = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 3.2), woodMat);
  bench.position.set(-0.5, 0.5, -0.2);
  bench.castShadow = true;
  shelter.add(bench);

  const pylonPole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 3.9, 10), metalMat);
  pylonPole.position.set(0.85, 1.95, 3.5);
  pylonPole.castShadow = true;
  shelter.add(pylonPole);

  const signBoard = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 1.38, 0.92),
    new THREE.MeshStandardMaterial({ color: 0xf4f3ef, roughness: 0.45 }),
  );
  signBoard.position.set(0.85, 3.35, 3.5);
  shelter.add(signBoard);

  const signFaceMat = new THREE.MeshStandardMaterial({
    map: signTex,
    roughness: 0.35,
  });
  const faceL = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 1.28), signFaceMat);
  faceL.position.set(0.93, 3.35, 3.5);
  faceL.rotation.y = Math.PI / 2;
  shelter.add(faceL);
  const faceR = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 1.28), signFaceMat);
  faceR.position.set(0.77, 3.35, 3.5);
  faceR.rotation.y = -Math.PI / 2;
  shelter.add(faceR);

  const sh = new THREE.Mesh(
    new THREE.PlaneGeometry(3.8, 7.2),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
  );
  sh.rotation.x = -Math.PI / 2;
  sh.position.set(-0.1, 0.02, 0);
  shelter.add(sh);

  return shelter;
}
