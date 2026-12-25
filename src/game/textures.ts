import * as THREE from 'three';

export interface ProceduralTextureSet {
  limestoneMap: THREE.CanvasTexture;
  limestoneBump: THREE.CanvasTexture;
  basaltMap: THREE.CanvasTexture;
  basaltBump: THREE.CanvasTexture;
  timberMap: THREE.CanvasTexture;
  timberBump: THREE.CanvasTexture;
  bronzeMap: THREE.CanvasTexture;
  bronzeBump: THREE.CanvasTexture;
  marbleMap: THREE.CanvasTexture;
  shadowDiscMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(size = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function configureTex(tex: THREE.CanvasTexture, isColor: boolean, maxAniso: number, repeat = 2): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = Math.max(1, maxAniso);
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const rng = seededRand(4207);

  // 1. Warm Limestone Masonry (albedo + bump)
  const [limeC, limeCtx] = makeCanvas(256);
  const [limeBC, limeBCtx] = makeCanvas(256);
  limeCtx.fillStyle = '#b9a78e';
  limeCtx.fillRect(0, 0, 256, 256);
  limeBCtx.fillStyle = '#808080';
  limeBCtx.fillRect(0, 0, 256, 256);
  const rows = 4;
  const cols = 2;
  const rh = 256 / rows;
  const cw = 256 / cols;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const bx = c * cw + offset;
      const by = r * rh;
      const shade = 168 + Math.floor((rng() - 0.5) * 26);
      const warm = Math.floor(rng() * 16);
      limeCtx.fillStyle = `rgb(${shade + warm}, ${shade - 10 + Math.floor(warm * 0.4)}, ${shade - 30})`;
      limeCtx.fillRect(bx + 3, by + 3, cw - 6, rh - 6);
      // subtle mineral speckle
      for (let i = 0; i < 22; i++) {
        const sx = bx + 5 + rng() * (cw - 10);
        const sy = by + 5 + rng() * (rh - 10);
        limeCtx.fillStyle = rng() > 0.5 ? 'rgba(245,232,208,0.18)' : 'rgba(66,54,40,0.22)';
        limeCtx.fillRect(sx, sy, 3 + rng() * 6, 2 + rng() * 4);
      }
      // bump height
      const bh = 165 + Math.floor((rng() - 0.5) * 44);
      limeBCtx.fillStyle = `rgb(${bh},${bh},${bh})`;
      limeBCtx.fillRect(bx + 3, by + 3, cw - 6, rh - 6);
    }
  }
  // mortar grooves
  limeCtx.strokeStyle = '#6f6252';
  limeCtx.lineWidth = 4;
  limeBCtx.strokeStyle = '#242424';
  limeBCtx.lineWidth = 5;
  for (let r = 0; r <= rows; r++) {
    limeCtx.beginPath();
    limeCtx.moveTo(0, r * rh);
    limeCtx.lineTo(256, r * rh);
    limeCtx.stroke();
    limeBCtx.beginPath();
    limeBCtx.moveTo(0, r * rh);
    limeBCtx.lineTo(256, r * rh);
    limeBCtx.stroke();
  }

  // 2. Volcanic Basalt Stone
  const [basC, basCtx] = makeCanvas(256);
  const [basBC, basBCtx] = makeCanvas(256);
  basCtx.fillStyle = '#404752';
  basCtx.fillRect(0, 0, 256, 256);
  basBCtx.fillStyle = '#707070';
  basBCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 420; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const w = 6 + rng() * 24;
    const h = 4 + rng() * 16;
    const s = 54 + Math.floor(rng() * 34);
    basCtx.fillStyle = `rgba(${s}, ${s + 4}, ${s + 11}, 0.55)`;
    basCtx.fillRect(x, y, w, h);
    const bs = 90 + Math.floor(rng() * 90);
    basBCtx.fillStyle = `rgba(${bs},${bs},${bs},0.45)`;
    basBCtx.fillRect(x, y, w, h);
  }
  // carved slate trim seams
  basCtx.strokeStyle = 'rgba(22,26,34,0.5)';
  basCtx.lineWidth = 3;
  basCtx.strokeRect(4, 4, 248, 248);
  basCtx.beginPath();
  basCtx.moveTo(0, 128);
  basCtx.lineTo(256, 128);
  basCtx.moveTo(128, 0);
  basCtx.lineTo(128, 256);
  basCtx.stroke();

  // 3. Warm Cedar Timber Planks
  const [timC, timCtx] = makeCanvas(256);
  const [timBC, timBCtx] = makeCanvas(256);
  const planks = 6;
  const pw = 256 / planks;
  for (let p = 0; p < planks; p++) {
    const px = p * pw;
    const rBase = 152 + Math.floor((rng() - 0.5) * 28);
    const gBase = 98 + Math.floor((rng() - 0.5) * 20);
    const bBase = 58 + Math.floor((rng() - 0.5) * 14);
    timCtx.fillStyle = `rgb(${rBase},${gBase},${bBase})`;
    timCtx.fillRect(px, 0, pw, 256);
    timBCtx.fillStyle = '#909090';
    timBCtx.fillRect(px + 2, 0, pw - 4, 256);
    // wood grain lines
    for (let g = 0; g < 18; g++) {
      const gx = px + 3 + rng() * (pw - 6);
      timCtx.strokeStyle = rng() > 0.5 ? 'rgba(65,36,18,0.22)' : 'rgba(218,162,108,0.16)';
      timCtx.lineWidth = 1 + rng() * 1.5;
      timCtx.beginPath();
      timCtx.moveTo(gx, 0);
      timCtx.bezierCurveTo(gx + (rng() - 0.5) * 6, 85, gx + (rng() - 0.5) * 6, 170, gx, 256);
      timCtx.stroke();
    }
    // iron nail heads
    timCtx.fillStyle = '#332924';
    timCtx.fillRect(px + 6, 18, 4, 4);
    timCtx.fillRect(px + pw - 10, 18, 4, 4);
    timCtx.fillRect(px + 6, 232, 4, 4);
    timCtx.fillRect(px + pw - 10, 232, 4, 4);
    // seam gap
    timCtx.fillStyle = '#3d2415';
    timCtx.fillRect(px, 0, 2, 256);
    timBCtx.fillStyle = '#222222';
    timBCtx.fillRect(px, 0, 3, 256);
  }

  // 4. Brushed Gilded Bronze Plate
  const [brC, brCtx] = makeCanvas(256);
  const [brBC, brBCtx] = makeCanvas(256);
  brCtx.fillStyle = '#b4884d';
  brCtx.fillRect(0, 0, 256, 256);
  brBCtx.fillStyle = '#888888';
  brBCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 360; i++) {
    const y = rng() * 256;
    brCtx.fillStyle = rng() > 0.5 ? 'rgba(248,214,152,0.16)' : 'rgba(84,56,22,0.16)';
    brCtx.fillRect(0, y, 256, 1.5);
    const bv = 110 + Math.floor(rng() * 50);
    brBCtx.fillStyle = `rgba(${bv},${bv},${bv},0.35)`;
    brBCtx.fillRect(0, y, 256, 1.5);
  }
  brCtx.strokeStyle = '#6c4d24';
  brCtx.lineWidth = 6;
  brCtx.strokeRect(8, 8, 240, 240);
  // corner rivets
  const rivets = [[24, 24], [232, 24], [24, 232], [232, 232], [128, 24], [128, 232]];
  for (const [rx, ry] of rivets) {
    brCtx.fillStyle = '#e5bd7c';
    brCtx.beginPath();
    brCtx.arc(rx, ry, 7, 0, Math.PI * 2);
    brCtx.fill();
    brCtx.strokeStyle = '#5c411d';
    brCtx.lineWidth = 2;
    brCtx.stroke();
    brBCtx.fillStyle = '#e0e0e0';
    brBCtx.beginPath();
    brBCtx.arc(rx, ry, 7, 0, Math.PI * 2);
    brBCtx.fill();
  }

  // 5. Sky-Marble Checkpoint Inlay
  const [marC, marCtx] = makeCanvas(256);
  marCtx.fillStyle = '#ebe6dc';
  marCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 20; i++) {
    marCtx.strokeStyle = i % 2 === 0 ? 'rgba(130,148,168,0.18)' : 'rgba(196,174,126,0.22)';
    marCtx.lineWidth = 1.5 + rng() * 3;
    marCtx.beginPath();
    marCtx.moveTo(rng() * 256, 0);
    marCtx.bezierCurveTo(rng() * 256, 85, rng() * 256, 170, rng() * 256, 256);
    marCtx.stroke();
  }
  marCtx.strokeStyle = '#c89e4b';
  marCtx.lineWidth = 10;
  marCtx.strokeRect(10, 10, 236, 236);
  marCtx.strokeStyle = '#2d8da8';
  marCtx.lineWidth = 4;
  marCtx.beginPath();
  marCtx.arc(128, 128, 72, 0, Math.PI * 2);
  marCtx.stroke();

  // 6. Soft Radial Contact Shadow Disc
  const [shC, shCtx] = makeCanvas(128);
  const grad = shCtx.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0, 'rgba(12,18,28,0.52)');
  grad.addColorStop(0.55, 'rgba(12,18,28,0.22)');
  grad.addColorStop(1, 'rgba(12,18,28,0)');
  shCtx.fillStyle = grad;
  shCtx.fillRect(0, 0, 128, 128);

  const limestoneMap = configureTex(new THREE.CanvasTexture(limeC), true, maxAnisotropy, 2);
  const limestoneBump = configureTex(new THREE.CanvasTexture(limeBC), false, maxAnisotropy, 2);
  const basaltMap = configureTex(new THREE.CanvasTexture(basC), true, maxAnisotropy, 2);
  const basaltBump = configureTex(new THREE.CanvasTexture(basBC), false, maxAnisotropy, 2);
  const timberMap = configureTex(new THREE.CanvasTexture(timC), true, maxAnisotropy, 2);
  const timberBump = configureTex(new THREE.CanvasTexture(timBC), false, maxAnisotropy, 2);
  const bronzeMap = configureTex(new THREE.CanvasTexture(brC), true, maxAnisotropy, 1);
  const bronzeBump = configureTex(new THREE.CanvasTexture(brBC), false, maxAnisotropy, 1);
  const marbleMap = configureTex(new THREE.CanvasTexture(marC), true, maxAnisotropy, 1);
  const shadowDiscMap = new THREE.CanvasTexture(shC);
  shadowDiscMap.colorSpace = THREE.SRGBColorSpace;

  return {
    limestoneMap,
    limestoneBump,
    basaltMap,
    basaltBump,
    timberMap,
    timberBump,
    bronzeMap,
    bronzeBump,
    marbleMap,
    shadowDiscMap,
    dispose: () => {
      limestoneMap.dispose();
      limestoneBump.dispose();
      basaltMap.dispose();
      basaltBump.dispose();
      timberMap.dispose();
      timberBump.dispose();
      bronzeMap.dispose();
      bronzeBump.dispose();
      marbleMap.dispose();
      shadowDiscMap.dispose();
    },
  };
}
