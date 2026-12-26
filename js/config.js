/* ─────────────────────────────────────────────────────────────
   config.js — 공통 상수 · 코스 좌표계 · 노면 높이 함수 · 저장소
   월드 좌표(2D): x = 동쪽(+), y = 북쪽(+), 단위 m
   Three.js 좌표: X = x, Y = 위, Z = -y
   차량 theta: 0 = +x(동쪽), 반시계(+) = 북쪽으로 회전 → group.rotation.y = theta
   ───────────────────────────────────────────────────────────── */
export const $ = (id) => document.getElementById(id);
export const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const approach = (v, target, step) => (v < target ? Math.min(v + step, target) : Math.max(v - step, target));
export const D2R = Math.PI / 180, R2D = 180 / Math.PI, KMH = 3.6;
export const fmtTime = (s) => {
  s = Math.max(0, s);
  const m = Math.floor(s / 60), ss = Math.floor(s % 60);
  return String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
};
export const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};

export const ROAD_HALF = 3.3;                 // 편도 도로 반폭 (전폭 6.6m)
export const CAR = {
  L: 4.52, W: 1.83, WB: 2.66, TRACK: 1.55,
  MAX_ROAD: 33, MAX_WHEEL: 450, WHEEL_R: 0.315,
  EYE: { x: -0.60, y: 1.20, z: -0.37 }          // 1인칭 운전석 눈 위치 (로컬: +X 앞, +Y 위, +Z 오른쪽)
};

/* ── 실제 3D 경사로 프로파일 (x축 방향 오르막 → 평탄 → 내리막) ── */
export const RAMP = { x0: 29, x1: 38.5, x2: 40.0, x3: 45.5, h: 0.68 };
const RAMP_G_UP = RAMP.h / (RAMP.x1 - RAMP.x0);      // 6.0%
const RAMP_G_DOWN = RAMP.h / (RAMP.x3 - RAMP.x2);    // 10.4%

/* 도로 노면 높이(m). 하단 직선(|y-18|≤4.2) 경사로 구간에만 존재 */
export function roadHeight(x, y) {
  if (Math.abs(y - 18) > 4.2) return 0;
  if (x <= RAMP.x0 || x >= RAMP.x3) return 0;
  if (x < RAMP.x1) return (x - RAMP.x0) * RAMP_G_UP;
  if (x < RAMP.x2) return RAMP.h;
  return RAMP.h * (RAMP.x3 - x) / (RAMP.x3 - RAMP.x2);
}

/* 진행 방향(theta) 기준 도로 기울기 dh/ds (오르막 +, 내리막 -) */
export function roadGradeAlong(x, y, theta) {
  const e = 0.35, c = Math.cos(theta), s = Math.sin(theta);
  const hF = roadHeight(x + c * e, y + s * e), hB = roadHeight(x - c * e, y - s * e);
  return (hF - hB) / (2 * e);
}
/* 진행 방향 오른쪽 기준 횡방향 기울기 */
export function roadGradeAcross(x, y, theta) {
  const e = 0.35, rx = Math.sin(theta), ry = -Math.cos(theta);
  return (roadHeight(x + rx * e, y + ry * e) - roadHeight(x - rx * e, y - ry * e)) / (2 * e);
}

/* ── 시험 구간 좌표 (공식 코스 순서: 기본조작→출발→경사로→교차로1→직각주차→교차로2→가속→돌발→종료) ── */
export const Z = {
  start: { x: 18 },
  ramp: { x0: 29, x1: 38.5, x2: 40.0, x3: 45.5, s1: 32.6, s2: 38.2, h: 0.68 },
  cross1: { roadX1: 48.7, roadX2: 55.3, line: 48.9, exit: 56.4, y: 18 },
  cross2: { roadX1: 48.7, roadX2: 55.3, line: 55.6, exit: 48.0, y: 46 },
  bay: { x1: 70.3, x2: 74.1, y1: 49.3, y2: 56.1, confirm: 55.62 },
  accel: { from: 47.0, check: 29.5, to: 26.5 },
  sudden: { from: 24.0, to: 12.0 },
  finish: { y: 30.0, x1: 0.9, x2: 7.1 },
  world: { minX: -18, maxX: 122, minY: -14, maxY: 76 }
};
export const CROSS = { x1: 48.7, x2: 55.3, yMin: -8, yMax: 72 };

/* ── 순환 코스 중심선 샘플 생성 (폐곡선) ── */
function buildLoop() {
  const raw = [];
  const push = (x, y) => {
    const l = raw[raw.length - 1];
    if (!l || Math.hypot(l.x - x, l.y - y) > 1e-4) raw.push({ x, y });
  };
  const line = (x1, y1, x2, y2, st, breaks) => {
    const L = Math.hypot(x2 - x1, y2 - y1), n = Math.max(1, Math.ceil(L / st));
    const ts = new Set();
    for (let i = 0; i <= n; i++) ts.add(i / n);
    if (breaks) for (const b of breaks) {
      const t = b[0] != null && x1 === x2 ? (b[1] - y1) / (y2 - y1) : (b[0] - x1) / (x2 - x1);
      if (t > 1e-4 && t < 1 - 1e-4) ts.add(t);
    }
    Array.from(ts).sort((a, b) => a - b).forEach((t) => push(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t));
  };
  const arc = (cx, cy, r, a0, a1, da) => {
    const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / da));
    for (let i = 0; i <= n; i++) {
      const a = (a0 + (a1 - a0) * i / n) * D2R;
      push(cx + r * Math.cos(a), cy + r * Math.sin(a));
    }
  };
  // 하단 직선 (동쪽) — 경사로 break point, 교차로1 정지선/진입/횡단보도
  line(12, 18, 96, 18, 0.5, [[18, 18], [29, 18], [38.5, 18], [40, 18], [45.5, 18], [46.2, 18], [48.0, 18], [55.3, 18], [56.3, 18]]);
  arc(96, 26, 8, -90, 0, 2);
  line(104, 26, 104, 38, 0.5);
  arc(96, 38, 8, 0, 90, 2);
  // 상단 직선 (서쪽) — 주차면, 교차로2
  line(96, 46, 12, 46, 0.5, [[92, 46], [79.7, 46], [74.1, 46], [70.3, 46], [64.5, 46], [57.6, 46], [55.3, 46], [48.7, 46], [46.6, 46]]);
  arc(12, 38, 8, 90, 180, 2);
  line(4, 38, 4, 26, 0.5, [[4, 30]]);
  arc(12, 26, 8, 180, 270, 2);
  // 마지막 점 == 첫 점 → 마지막 제거하고 폐곡선으로 취급
  if (raw.length > 1) {
    const a = raw[0], b = raw[raw.length - 1];
    if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-3) raw.pop();
  }
  const n = raw.length;
  const pts = raw.map((p, i) => {
    const prev = raw[(i - 1 + n) % n], next = raw[(i + 1) % n];
    let tx = next.x - prev.x, ty = next.y - prev.y;
    const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    return { x: p.x, y: p.y, tx, ty, nx: -ty, ny: tx, s: 0 };   // n = 왼쪽 법선
  });
  let s = 0;
  for (let i = 0; i < n; i++) {
    pts[i].s = s;
    const q = pts[(i + 1) % n];
    s += Math.hypot(q.x - pts[i].x, q.y - pts[i].y);
  }
  return { pts, total: s };
}
export const LOOP = buildLoop();

/* 코스 중심선까지 최단 거리 (코스 이탈·차선 접촉 판정용) */
function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}
export function courseDist(x, y) {
  let d = Infinity; const P = LOOP.pts, n = P.length;
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % n];
    const dd = segDist(x, y, a.x, a.y, b.x, b.y);
    if (dd < d) d = dd;
  }
  return d;
}
export function inBay(x, y, pad = 0) {
  const b = Z.bay;
  return x > b.x1 - pad && x < b.x2 + pad && y > b.y1 - pad - 0.35 && y < b.y2 + pad;
}
export function inCrossRoad(x, y) {
  return x > CROSS.x1 - 0.2 && x < CROSS.x2 + 0.2 && y > CROSS.yMin && y < CROSS.yMax;
}
export function inPavement(x, y) {
  if (inBay(x, y, 0.2)) return true;
  if (inCrossRoad(x, y)) return true;
  return courseDist(x, y) <= ROAD_HALF + 0.25;
}
/* 바퀴 하나가 차도(페인트 가장자리 안쪽) 위인지 */
export function onRoadSurface(x, y) {
  if (inBay(x, y, 0.05)) return true;
  if (inCrossRoad(x, y)) return true;
  return courseDist(x, y) <= ROAD_HALF - 0.12;
}

export const EXAM_STEPS = [
  { id: 'device', label: '기본조작' },
  { id: 'depart', label: '출발' },
  { id: 'slope', label: '경사로' },
  { id: 'cross1', label: '교차로' },
  { id: 'parking', label: '직각주차' },
  { id: 'cross2', label: '교차로2' },
  { id: 'accel', label: '가속코스' },
  { id: 'sudden', label: '돌발상황' },
  { id: 'finish', label: '종료' }
];
