import { useMemo } from 'react';
import type { RoadTrack } from '../game/road';

interface MinimapProps {
  track: RoadTrack;
  busX: number;
  busZ: number;
  busHeading: number;
  currentStopIndex: number;
}

/**
 * Projects the real closed road spline, stop nodes, and player bus chevron onto
 * a crisp Swiss-style architectural transit minimap SVG.
 */
export function Minimap({ track, busX, busZ, busHeading, currentStopIndex }: MinimapProps) {
  const { pathD, mapPoint, size } = useMemo(() => {
    const size = 112;
    const pad = 14;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const s of track.samples) {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.z < minZ) minZ = s.z;
      if (s.z > maxZ) maxZ = s.z;
    }
    const span = Math.max(maxX - minX, maxZ - minZ, 1);
    const scale = (size - pad * 2) / span;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;

    const mapPoint = (x: number, z: number) => ({
      px: size * 0.5 + (x - cx) * scale,
      py: size * 0.5 + (z - cz) * scale,
    });

    const pts = track.samples.filter((_, i) => i % 4 === 0);
    const pathD =
      pts
        .map((p, i) => {
          const { px, py } = mapPoint(p.x, p.z);
          return `${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`;
        })
        .join(' ') + ' Z';

    return { pathD, mapPoint, size };
  }, [track]);

  const busPos = mapPoint(busX, busZ);
  // In top-down SVG (+X right, +Y down matching +Z south), heading=0 faces +Z (down = 180 deg)
  const deg = (busHeading * 180) / Math.PI;

  return (
    <div
      className="hud-surface pointer-events-none hidden rounded-xl p-1.5 sm:block"
      aria-label="Route minimap"
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
        <path
          d={pathD}
          fill="none"
          stroke="rgba(20, 23, 26, 0.2)"
          strokeWidth={6}
          strokeLinejoin="round"
        />
        <path
          d={pathD}
          fill="none"
          stroke="#14171a"
          strokeWidth={2}
          strokeLinejoin="round"
        />
        {track.stops.map((st, idx) => {
          const pt = mapPoint(st.bayX, st.bayZ);
          const isCurrent = idx === currentStopIndex;
          const isDone = idx < currentStopIndex;
          return (
            <circle
              key={st.id}
              cx={pt.px}
              cy={pt.py}
              r={isCurrent ? 5 : 3.2}
              fill={isCurrent ? '#e8452c' : isDone ? '#1b7f62' : '#f4f3ef'}
              stroke="#14171a"
              strokeWidth={1.6}
            />
          );
        })}
        <g transform={`translate(${busPos.px}, ${busPos.py}) rotate(${180 - deg})`}>
          <path d="M0,-6 L4.5,5 L0,2.5 L-4.5,5 Z" fill="#e8452c" stroke="#ffffff" strokeWidth={1.2} />
        </g>
      </svg>
    </div>
  );
}
