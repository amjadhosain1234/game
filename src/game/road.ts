import type { ResolvedStop, RouteDef, SamplePoint, Vec2 } from './types';

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

export interface RoadTrack {
  route: RouteDef;
  samples: SamplePoint[];
  totalLength: number;
  stops: ResolvedStop[];
}

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function wrapS(s: number, totalLength: number): number {
  const m = s % totalLength;
  return m < 0 ? m + totalLength : m;
}

/**
 * Builds an arc-length-sampled closed Catmull-Rom road spline with outward
 * right-hand normals and resolved curb-side stop bays.
 */
export function buildRoadTrack(route: RouteDef, sampleCount = 360): RoadTrack {
  const pts = route.controlPoints;
  const n = pts.length;
  const raw: Vec2[] = [];

  for (let i = 0; i < sampleCount; i++) {
    const u = (i / sampleCount) * n;
    const seg = Math.floor(u) % n;
    const localT = u - Math.floor(u);
    const p0 = pts[(seg - 1 + n) % n];
    const p1 = pts[seg];
    const p2 = pts[(seg + 1) % n];
    const p3 = pts[(seg + 2) % n];
    raw.push({
      x: catmullRom(p0.x, p1.x, p2.x, p3.x, localT),
      z: catmullRom(p0.z, p1.z, p2.z, p3.z, localT),
    });
  }

  // Compute cumulative arc length
  const cumS: number[] = [0];
  let total = 0;
  for (let i = 1; i <= sampleCount; i++) {
    const a = raw[i - 1];
    const b = raw[i % sampleCount];
    total += Math.hypot(b.x - a.x, b.z - a.z);
    cumS.push(total);
  }

  // Re-sample uniformly by arc length for smooth rendering & traffic speeds
  const samples: SamplePoint[] = [];
  let rawIdx = 0;
  for (let i = 0; i < sampleCount; i++) {
    const targetS = (i / sampleCount) * total;
    while (rawIdx < sampleCount - 1 && cumS[rawIdx + 1] < targetS) {
      rawIdx++;
    }
    const s0 = cumS[rawIdx];
    const s1 = cumS[rawIdx + 1];
    const alpha = s1 > s0 ? (targetS - s0) / (s1 - s0) : 0;
    const a = raw[rawIdx];
    const b = raw[(rawIdx + 1) % sampleCount];
    samples.push({
      x: a.x + (b.x - a.x) * alpha,
      z: a.z + (b.z - a.z) * alpha,
      tx: 1,
      tz: 0,
      nx: 0,
      nz: 1,
      s: targetS,
      t: i / sampleCount,
    });
  }

  // Compute smooth centered tangents and right-hand outward normals
  // Wait: verify winding! With control points going clockwise in (x, z)
  // where +x is East and +z is South (top-down looking from +Y):
  // Tangent (+x, 0) -> right-hand side of driver is (+z) = (-tz, tx)!
  for (let i = 0; i < sampleCount; i++) {
    const prev = samples[(i - 1 + sampleCount) % sampleCount];
    const next = samples[(i + 1) % sampleCount];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    samples[i].tx = tx;
    samples[i].tz = tz;
    // Right-hand side of travel vector (tx, 0, tz) with up (0, 1, 0):
    // cross(forward, up) = (tx, 0, tz) x (0, 1, 0) = (-tz, 0, tx)
    samples[i].nx = -tz;
    samples[i].nz = tx;
  }

  // Right-hand bay sits near outer edge of the right lane
  const bayOffset = route.roadHalfWidth - 2.35;
  const shelterOffset = route.roadHalfWidth + 1.95;

  const tempTrack: RoadTrack = {
    route,
    samples,
    totalLength: total,
    stops: [],
  };

  const stops: ResolvedStop[] = route.stops.map((stop, index) => {
    const sp = sampleTrackAtS(tempTrack, stop.t * total);
    return {
      ...stop,
      index,
      roadX: sp.x,
      roadZ: sp.z,
      bayX: sp.x + sp.nx * bayOffset,
      bayZ: sp.z + sp.nz * bayOffset,
      shelterX: sp.x + sp.nx * shelterOffset,
      shelterZ: sp.z + sp.nz * shelterOffset,
      tx: sp.tx,
      tz: sp.tz,
      nx: sp.nx,
      nz: sp.nz,
      heading: Math.atan2(sp.tx, sp.tz),
    };
  });

  tempTrack.stops = stops;
  return tempTrack;
}

export function sampleTrackAtS(track: RoadTrack, s: number): SamplePoint {
  const n = track.samples.length;
  const wrapped = wrapS(s, track.totalLength);
  const f = (wrapped / track.totalLength) * n;
  const i0 = Math.floor(f) % n;
  const i1 = (i0 + 1) % n;
  const a = f - Math.floor(f);
  const p0 = track.samples[i0];
  const p1 = track.samples[i1];
  const tx = p0.tx + (p1.tx - p0.tx) * a;
  const tz = p0.tz + (p1.tz - p0.tz) * a;
  const len = Math.hypot(tx, tz) || 1;
  const ntx = tx / len;
  const ntz = tz / len;
  return {
    x: p0.x + (p1.x - p0.x) * a,
    z: p0.z + (p1.z - p0.z) * a,
    tx: ntx,
    tz: ntz,
    nx: -ntz,
    nz: ntx,
    s: wrapped,
    t: wrapped / track.totalLength,
  };
}

export interface RoadProjection {
  sample: SamplePoint;
  s: number;
  t: number;
  lateralOffset: number;
  distSq: number;
}

export function projectPointToTrack(track: RoadTrack, x: number, z: number): RoadProjection {
  const samples = track.samples;
  const n = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  for (let i = 0; i < n; i++) {
    const sp = samples[i];
    const dx = x - sp.x;
    const dz = z - sp.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }

  // Local linear refinement against neighboring segment
  const sp = samples[bestIdx];
  const dx = x - sp.x;
  const dz = z - sp.z;
  const along = dx * sp.tx + dz * sp.tz;
  const refinedS = wrapS(sp.s + along, track.totalLength);
  const refined = sampleTrackAtS(track, refinedS);
  const rdx = x - refined.x;
  const rdz = z - refined.z;
  const lateralOffset = rdx * refined.nx + rdz * refined.nz;

  return {
    sample: refined,
    s: refinedS,
    t: refinedS / track.totalLength,
    lateralOffset,
    distSq: rdx * rdx + rdz * rdz,
  };
}

export function forwardArcDistance(fromS: number, toS: number, totalLength: number): number {
  return wrapS(toS - fromS, totalLength);
}
