import * as THREE from 'three';

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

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

export interface RoadTextures {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export function createRoadTextures(maxAnisotropy: number): RoadTextures {
  const [canvas, ctx] = createCanvas(512, 512);
  const [rCanvas, rCtx] = createCanvas(256, 256);
  const rng = mulberry32(101);

  // Base deep slate architectural asphalt for crisp lane-line contrast
  ctx.fillStyle = '#282d35';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle tire wear bands for 2 main lanes
  ctx.fillStyle = 'rgba(20, 24, 29, 0.25)';
  ctx.fillRect(92, 0, 74, 512);
  ctx.fillRect(346, 0, 74, 512);

  // Fine aggregate speckle
  for (let i = 0; i < 6000; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const shade = 44 + Math.floor(rng() * 28);
    ctx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 8})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Outer crisp white edge lines
  ctx.fillStyle = '#e8e7e2';
  ctx.fillRect(14, 0, 10, 512);
  ctx.fillRect(488, 0, 10, 512);

  // Subtle inner shoulder strip
  ctx.fillStyle = 'rgba(232, 231, 226, 0.22)';
  ctx.fillRect(28, 0, 3, 512);
  ctx.fillRect(481, 0, 3, 512);

  // Double amber/gold centerline
  ctx.fillStyle = '#e2a83b';
  ctx.fillRect(247, 0, 6, 512);
  ctx.fillRect(259, 0, 6, 512);

  // Crisp dashed lane dividers (two lanes each way feel on wide avenues)
  ctx.fillStyle = 'rgba(240, 239, 235, 0.65)';
  for (let y = 24; y < 512; y += 128) {
    ctx.fillRect(130, y, 5, 58);
    ctx.fillRect(377, y, 5, 58);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  // Roughness map: worn tire lanes slightly smoother, aggregate rougher
  rCtx.fillStyle = '#c8c8c8';
  rCtx.fillRect(0, 0, 256, 256);
  rCtx.fillStyle = '#9c9c9c';
  rCtx.fillRect(46, 0, 37, 256);
  rCtx.fillRect(173, 0, 37, 256);
  for (let i = 0; i < 2400; i++) {
    const v = 165 + Math.floor(rng() * 55);
    rCtx.fillStyle = `rgb(${v},${v},${v})`;
    rCtx.fillRect(rng() * 256, rng() * 256, 2, 2);
  }
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;

  return { map, roughnessMap };
}

export function createSidewalkTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  const rng = mulberry32(202);
  ctx.fillStyle = '#d8d5cc';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle architectural stone tile grid
  const step = 64;
  for (let gx = 0; gx < 256; gx += step) {
    for (let gy = 0; gy < 256; gy += step) {
      const tint = Math.floor((rng() - 0.5) * 14);
      ctx.fillStyle = `rgb(${216 + tint}, ${212 + tint}, ${204 + tint})`;
      ctx.fillRect(gx + 2, gy + 2, step - 4, step - 4);
    }
  }
  ctx.strokeStyle = 'rgba(70, 74, 78, 0.22)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createGrassTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  const rng = mulberry32(303);
  ctx.fillStyle = '#75936a';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4500; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const d = Math.floor((rng() - 0.5) * 20);
    ctx.fillStyle = `rgb(${115 + d}, ${145 + d}, ${104 + d})`;
    ctx.fillRect(x, y, 3, 3);
  }
  // Subtle architectural mowing bands
  ctx.fillStyle = 'rgba(255, 255, 240, 0.045)';
  ctx.fillRect(0, 0, 128, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(32, 32);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export type FacadeStyle = 'limestone' | 'slate' | 'terracotta' | 'alabaster';

export function createFacadeTexture(
  style: FacadeStyle,
  maxAnisotropy: number,
): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const [canvas, ctx] = createCanvas(256, 512);
  const [rCanvas, rCtx] = createCanvas(256, 512);
  const rng = mulberry32(style.length * 913 + style.charCodeAt(0) * 37);

  const palettes: Record<FacadeStyle, { wall: string; band: string; win: string; winHi: string }> = {
    limestone: { wall: '#e4dfd3', band: '#cbc3b2', win: '#3d586e', winHi: '#6d94b0' },
    slate: { wall: '#c9d2d8', band: '#9fb0ba', win: '#2a4152', winHi: '#5a829c' },
    terracotta: { wall: '#d69978', band: '#b97c5c', win: '#334652', winHi: '#6b8799' },
    alabaster: { wall: '#eef0ed', band: '#d1d6d4', win: '#2c546e', winHi: '#6ba0bf' },
  };
  const p = palettes[style];

  ctx.fillStyle = p.wall;
  ctx.fillRect(0, 0, 256, 512);
  rCtx.fillStyle = '#cfcfcf';
  rCtx.fillRect(0, 0, 256, 512);

  const cols = 4;
  const rows = 8;
  const cw = 256 / cols;
  const rh = 512 / rows;

  for (let r = 0; r < rows; r++) {
    // Horizontal architectural spandrel band
    ctx.fillStyle = p.band;
    ctx.fillRect(0, r * rh, 256, 8);
    for (let c = 0; c < cols; c++) {
      const wx = c * cw + 10;
      const wy = r * rh + 14;
      const ww = cw - 20;
      const wh = rh - 22;
      const lit = rng() > 0.62;
      ctx.fillStyle = lit ? p.winHi : p.win;
      ctx.fillRect(wx, wy, ww, wh);
      // Glossy subtle diagonal sky reflection stripe
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.beginPath();
      ctx.moveTo(wx, wy + wh * 0.45);
      ctx.lineTo(wx + ww * 0.65, wy);
      ctx.lineTo(wx + ww, wy);
      ctx.lineTo(wx, wy + wh * 0.78);
      ctx.closePath();
      ctx.fill();
      // Window mullion
      ctx.fillStyle = p.wall;
      ctx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
      // Glass has low roughness
      rCtx.fillStyle = '#2a2a2a';
      rCtx.fillRect(wx, wy, ww, wh);
    }
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;

  return { map, roughnessMap };
}

export function createDestinationTexture(label: string, accent: string): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 96);
  ctx.fillStyle = '#0c1014';
  ctx.fillRect(0, 0, 512, 96);
  // Subtle LED matrix grid
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  for (let x = 0; x < 512; x += 8) ctx.fillRect(x, 0, 1, 96);
  for (let y = 0; y < 96; y += 8) ctx.fillRect(0, y, 512, 1);

  ctx.fillStyle = accent;
  ctx.fillRect(10, 14, 96, 68);
  const parts = label.split(' ');
  const code = parts[0] ?? '01';
  const name = parts.slice(1).join(' ').toUpperCase() || 'CIVIC LOOP';

  ctx.fillStyle = '#0c1014';
  ctx.font = 'bold 46px "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, 58, 50);

  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 42px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(name, 126, 51);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStopSignTexture(code: string, name: string): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 384);
  ctx.fillStyle = '#f4f3ef';
  ctx.fillRect(0, 0, 256, 384);

  // Bold Swiss vermilion top band
  ctx.fillStyle = '#e8452c';
  ctx.fillRect(0, 0, 256, 150);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 92px "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, 128, 78);

  ctx.fillStyle = '#14171a';
  ctx.font = 'bold 34px "Outfit", sans-serif';
  const words = name.split(' ');
  words.slice(0, 2).forEach((word, i) => {
    ctx.fillText(word, 128, 224 + i * 44);
  });

  // Minimalist transit line rule
  ctx.fillStyle = '#14171a';
  ctx.fillRect(42, 326, 172, 10);
  ctx.fillStyle = '#e8452c';
  ctx.beginPath();
  ctx.arc(128, 331, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f4f3ef';
  ctx.beginPath();
  ctx.arc(128, 331, 6, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 12, 64, 64, 62);
  grad.addColorStop(0, 'rgba(10, 14, 20, 0.56)');
  grad.addColorStop(0.55, 'rgba(10, 14, 20, 0.28)');
  grad.addColorStop(1, 'rgba(10, 14, 20, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSkyGradientTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(32, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#5f94c7');
  grad.addColorStop(0.32, '#9bc2e4');
  grad.addColorStop(0.54, '#dce8f2');
  grad.addColorStop(0.66, '#f4ebd9');
  grad.addColorStop(1.0, '#dde6ec');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
