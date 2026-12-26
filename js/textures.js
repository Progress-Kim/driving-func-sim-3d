/* ─────────────────────────────────────────────────────────────
   textures.js — 외부 이미지 없이 캔버스로 그리는 프로시저럴 텍스처
   ───────────────────────────────────────────────────────────── */
import * as THREE from 'three';

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function canvasTexture(canvas, opts = {}) {
  const t = new THREE.CanvasTexture(canvas);
  const rep = opts.repeat || null;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
  else { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = opts.aniso != null ? opts.aniso : 8;
  if (opts.nearest) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; }
  t.needsUpdate = true;
  return t;
}

const rnd = (() => { let s = 20261226; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; })();

/* 아스팔트: 골재 노이즈 + 타이어 자국(진행 방향 = 캔버스 x축, 폭 방향 = 캔버스 y축) */
export function asphaltCanvas(size = 512) {
  const c = makeCanvas(size, size), g = c.getContext('2d');
  const img = g.createImageData(size, size), d = img.data;
  for (let y = 0; y < size; y++) {
    // 차량 바퀴 자국 두 줄 (폭 방향 위치 0.28 / 0.72) — 아주 옅게
    const fy = y / size;
    const tr = Math.exp(-Math.pow((fy - 0.30) / 0.075, 2)) + Math.exp(-Math.pow((fy - 0.70) / 0.075, 2));
    const trunk = Math.exp(-Math.pow((fy - 0.50) / 0.03, 2)) * 0.5;
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const n = (rnd() - 0.5) * 26 + (rnd() - 0.5) * 10;
      let v = 62 + n - tr * 5 - trunk * 3;
      // 성긴 밝은 골재 알갱이
      if (rnd() < 0.02) v += 22 * rnd();
      if (rnd() < 0.008) v -= 16;
      d[i] = v * 0.98; d[i + 1] = v * 1.0; d[i + 2] = v * 1.05; d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // 미세 균열 몇 줄
  g.strokeStyle = 'rgba(20,22,24,.35)'; g.lineWidth = 1;
  for (let k = 0; k < 5; k++) {
    let x = rnd() * size, y = rnd() * size;
    g.beginPath(); g.moveTo(x, y);
    for (let j = 0; j < 14; j++) { x += (rnd() - 0.3) * 22; y += (rnd() - 0.5) * 12; g.lineTo(x, y); }
    g.stroke();
  }
  return c;
}

/* 잔디 */
export function grassCanvas(size = 512) {
  const c = makeCanvas(size, size), g = c.getContext('2d');
  const img = g.createImageData(size, size), d = img.data;
  // 저주파 얼룩
  const blot = new Float32Array(64 * 64);
  for (let i = 0; i < blot.length; i++) blot[i] = rnd();
  const sampler = (u, v) => {
    const x = ((u * 64) % 64 + 64) % 64, y = ((v * 64) % 64 + 64) % 64;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const a = blot[(y0 % 64) * 64 + (x0 % 64)], b = blot[(y0 % 64) * 64 + ((x0 + 1) % 64)];
    const c2 = blot[((y0 + 1) % 64) * 64 + (x0 % 64)], e = blot[((y0 + 1) % 64) * 64 + ((x0 + 1) % 64)];
    return a + (b - a) * fx + (c2 - a) * fy + (a - b - c2 + e) * fx * fy;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const bl = sampler(x / size * 3, y / size * 3);
      const n = (rnd() - 0.5) * 0.35;
      const r = 46 + bl * 26 + n * 22, gg = 86 + bl * 40 + n * 36, b = 38 + bl * 14 + n * 16;
      d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // 풀잎 결
  g.globalAlpha = 0.25;
  for (let k = 0; k < 2200; k++) {
    const x = rnd() * size, y = rnd() * size;
    g.strokeStyle = rnd() < 0.5 ? '#7ba24e' : '#2f5a24';
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 3, y - 2 - rnd() * 4); g.stroke();
  }
  g.globalAlpha = 1;
  return c;
}

/* 콘크리트 (옹벽·담장·건물 바닥) */
export function concreteCanvas(size = 256) {
  const c = makeCanvas(size, size), g = c.getContext('2d');
  const img = g.createImageData(size, size), d = img.data;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    let v = 168 + (rnd() - 0.5) * 16;
    if (y % 64 < 2) v -= 18;              // 타설 이음선
    if (x % 128 < 2) v -= 12;
    if (rnd() < 0.006) v -= 22;
    d[i] = v; d[i + 1] = v * 0.985; d[i + 2] = v * 0.95; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/* 연석 줄무늬 (노랑/검정 사선) — u(가로)가 길이 방향 */
export function curbCanvas() {
  const c = makeCanvas(128, 32), g = c.getContext('2d');
  g.fillStyle = '#E9B81C'; g.fillRect(0, 0, 128, 32);
  g.fillStyle = '#1D1F22';
  for (let x = -32; x < 160; x += 64) {
    g.beginPath();
    g.moveTo(x + 10, 0); g.lineTo(x + 42, 0); g.lineTo(x + 30, 32); g.lineTo(x - 2, 32);
    g.closePath(); g.fill();
  }
  // 입체감용 밝은 윗면
  g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(0, 0, 128, 6);
  return c;
}

/* 건물 외벽 + 창문 */
export function facadeCanvas(wall = '#D8D2C4', cols = 6, rows = 3) {
  const W = 512, H = 256, c = makeCanvas(W, H), g = c.getContext('2d');
  g.fillStyle = wall; g.fillRect(0, 0, W, H);
  // 벽 노이즈
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? 0 : 255},${rnd() < 0.5 ? 0 : 255},0,0.025)`; g.fillRect(rnd() * W, rnd() * H, 3, 2); }
  // 하단 띠
  g.fillStyle = 'rgba(60,66,74,.85)'; g.fillRect(0, H - 26, W, 26);
  const mx = W * 0.08, my = H * 0.10, cw = (W - mx * 2) / cols, ch = (H - my * 2 - 26) / rows;
  for (let r = 0; r < rows; r++) for (let cI = 0; cI < cols; cI++) {
    const x = mx + cI * cw + cw * 0.12, y = my + r * ch + ch * 0.14, w = cw * 0.76, h = ch * 0.68;
    g.fillStyle = '#4B5663'; g.fillRect(x - 3, y - 3, w + 6, h + 6);
    const gr = g.createLinearGradient(x, y, x + w, y + h);
    gr.addColorStop(0, '#8FA7BE'); gr.addColorStop(0.45, '#5C7691'); gr.addColorStop(1, '#3C4E63');
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(20,28,36,.55)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x + w / 2, y); g.lineTo(x + w / 2, y + h); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.22)';
    g.beginPath(); g.moveTo(x, y + h * 0.72); g.lineTo(x + w * 0.55, y); g.lineTo(x + w * 0.8, y); g.lineTo(x, y + h); g.fill();
  }
  return c;
}

/* 20km/h 속도 제한 원형 표지판 */
export function sign20Canvas() {
  const S = 256, c = makeCanvas(S, S), g = c.getContext('2d');
  g.clearRect(0, 0, S, S);
  g.fillStyle = '#F4F4F2'; g.beginPath(); g.arc(S / 2, S / 2, S * 0.47, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#D8261C'; g.lineWidth = S * 0.105; g.beginPath(); g.arc(S / 2, S / 2, S * 0.405, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#14171A'; g.font = `900 ${S * 0.46}px "Arial Black", Arial, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('20', S / 2, S / 2 + S * 0.02);
  return c;
}

/* 둥근 파란 지시 표지판 */
export function signRoundCanvas(bg, label, fg = '#fff') {
  const S = 256, c = makeCanvas(S, S), g = c.getContext('2d');
  g.fillStyle = bg; g.beginPath(); g.arc(S / 2, S / 2, S * 0.47, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 6; g.beginPath(); g.arc(S / 2, S / 2, S * 0.44, 0, Math.PI * 2); g.stroke();
  g.fillStyle = fg; g.font = `800 ${S * 0.26}px "Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(label, S / 2, S / 2 + 2);
  return c;
}

/* 노면 글씨 데칼 (투명 배경) */
export function textDecalCanvas(text, opts = {}) {
  const size = opts.size || 128;
  const pad = opts.pad != null ? opts.pad : size * 0.18;
  const font = `${opts.weight || 800} ${size}px "Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR","Nanum Gothic",sans-serif`;
  const probe = makeCanvas(8, 8).getContext('2d');
  probe.font = font;
  const tw = Math.ceil(probe.measureText(text).width);
  const W = Math.max(32, Math.ceil((tw + pad * 2 + 16) / 4) * 4), H = Math.ceil(size * 1.32);
  const c = makeCanvas(W, H), g = c.getContext('2d');
  g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (opts.stroke) {
    g.lineWidth = size * 0.08; g.strokeStyle = opts.stroke; g.lineJoin = 'round';
    g.strokeText(text, W / 2, H / 2 + size * 0.04);
  }
  g.fillStyle = opts.color || '#F2F4F6';
  g.fillText(text, W / 2, H / 2 + size * 0.04);
  return { canvas: c, aspect: W / H };
}

/* 노면 진행 방향 화살표 (위쪽 = 전진) */
export function arrowDecalCanvas(color = 'rgba(240,244,248,.85)') {
  const W = 128, H = 256, c = makeCanvas(W, H), g = c.getContext('2d');
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(W / 2, 8); g.lineTo(W - 8, 104); g.lineTo(W * 0.66, 104); g.lineTo(W * 0.66, H - 8);
  g.lineTo(W * 0.34, H - 8); g.lineTo(W * 0.34, 104); g.lineTo(8, 104); g.closePath(); g.fill();
  return c;
}

/* 하늘 그라데이션 (스카이돔 셰이더 대체용 equirect 텍스처가 아닌 세로 그라데이션) */
export function skyCanvas() {
  const c = makeCanvas(16, 512), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0.0, '#2F6DB8');
  gr.addColorStop(0.35, '#6EA6DE');
  gr.addColorStop(0.55, '#B7D6EF');
  gr.addColorStop(0.72, '#DCEBF6');
  gr.addColorStop(1.0, '#E9F0F2');
  g.fillStyle = gr; g.fillRect(0, 0, 16, 512);
  return c;
}

/* 체커 무늬 (종료선) */
export function checkerCanvas(cells = 16) {
  const S = 256, c = makeCanvas(S, S), g = c.getContext('2d');
  const n = cells, s = S / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    g.fillStyle = (x + y) % 2 ? '#F2F4F6' : '#15181B';
    g.fillRect(x * s, y * s, s, s);
  }
  return c;
}

/* 직각주차 확인선/검지선 유도 텍스처는 단순 색 메시로 대신한다 */
