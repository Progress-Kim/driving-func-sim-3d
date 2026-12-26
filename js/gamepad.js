/* ─────────────────────────────────────────────────────────────
   gamepad.js — USB 핸들(Gamepad API) 캘리브레이션 · 버튼 매핑 · 저장
   ───────────────────────────────────────────────────────────── */
import { store, clamp } from './config.js';

export const GP = {
  index: null, id: '', connected: false, axes: [], buttons: [], prev: [], edges: new Set(), pad: null,
  cfg: Object.assign({ steer: 0, thr: 2, brk: 3 }, store.get('gpad_axis', {})),
  range: Object.assign({ sMin: -1, sMax: 1, sCen: 0, tRest: 0, tFull: 1, bRest: 0, bFull: 1, sInv: false, tInv: false, bInv: false }, store.get('gpad_range', {})),
  prefs: Object.assign({ dead: 0.06, sens: 1, enabled: true }, store.get('gpad_prefs', {})),
  map: Object.assign({ left: 4, right: 5, hazard: 3, gearD: 0, gearR: 1, park: 2, light: 9, wiper: 8, start: 12 }, store.get('gpad_map', {})),
  state: { steer: 0, thr: 0, brk: 0 }
};
export const MAP_STATE = { mapping: null };

export function saveGpAxis() { store.set('gpad_axis', GP.cfg); }
export function saveGpRange() { store.set('gpad_range', GP.range); }
export function saveGpPrefs() { store.set('gpad_prefs', GP.prefs); }
export function saveGpMap() { store.set('gpad_map', GP.map); }

export function padList() {
  const raw = navigator.getGamepads ? navigator.getGamepads() : [];
  const out = [];
  for (let i = 0; i < raw.length; i++) if (raw[i]) out.push(raw[i]);
  return out;
}

export function pickPad() {
  const list = padList();
  let pad = null;
  if (GP.index != null) pad = list.find((p) => p.index === GP.index) || null;
  if (!pad && list.length) pad = list[0];
  if (pad) {
    if (GP.index !== pad.index) { GP.index = pad.index; GP.id = pad.id; }
    GP.pad = pad;
    GP.axes = pad.axes.slice();
    GP.buttons = pad.buttons.map((b) => (typeof b === 'object' ? b.value : b));
  } else {
    GP.pad = null; GP.axes = []; GP.buttons = []; GP.index = null;
  }
  GP.connected = !!pad;
}

export function axisAt(i) { return GP.axes[i] != null ? GP.axes[i] : 0; }

export function normSteer(raw) {
  const r = GP.range;
  let t;
  if (raw >= r.sCen) t = (raw - r.sCen) / Math.max(0.08, r.sMax - r.sCen);
  else t = (raw - r.sCen) / Math.max(0.08, r.sCen - r.sMin);
  t = clamp(t, -1, 1);
  if (r.sInv) t = -t;
  let s = -t;                                   // 축은 오른쪽이 +, 조향은 왼쪽이 +
  const dz = GP.prefs.dead;
  if (Math.abs(s) < dz) s = 0;
  else s = Math.sign(s) * (Math.abs(s) - dz) / (1 - dz);
  s = Math.sign(s) * Math.pow(Math.abs(s), 1 / Math.max(0.3, GP.prefs.sens));
  return clamp(s, -1, 1);
}
export function normPedal(raw, rest, full) {
  const d = full - rest;
  if (Math.abs(d) < 0.06) return 0;
  return clamp((raw - rest) / d, 0, 1);
}

export function readPad() {
  pickPad();
  GP.edges.clear();
  if (!GP.pad || !GP.prefs.enabled) {
    GP.state.steer = 0; GP.state.thr = 0; GP.state.brk = 0;
    return;
  }
  const r = GP.range;
  GP.state.steer = normSteer(axisAt(GP.cfg.steer));
  if (GP.cfg.thr === GP.cfg.brk) {
    const a = axisAt(GP.cfg.thr);
    GP.state.thr = clamp(a, 0, 1);
    GP.state.brk = clamp(-a, 0, 1);
  } else {
    let thr = normPedal(axisAt(GP.cfg.thr), r.tRest, r.tFull);
    let brk = normPedal(axisAt(GP.cfg.brk), r.bRest, r.bFull);
    if (r.tInv) thr = 1 - thr;
    if (r.bInv) brk = 1 - brk;
    GP.state.thr = thr > 0.03 ? thr : 0;
    GP.state.brk = brk > 0.03 ? brk : 0;
  }
  const n = Math.max(GP.buttons.length, GP.prev.length);
  for (let i = 0; i < n; i++) {
    const now = (GP.buttons[i] || 0) > 0.5;
    const before = !!GP.prev[i];
    if (now && !before) GP.edges.add(i);
    GP.prev[i] = now;
  }
}

export function consumePadButtons(act, onMapped) {
  if (!GP.edges.size || !GP.connected) return;
  if (MAP_STATE.mapping) {
    for (const b of GP.edges) { if (onMapped) onMapped(MAP_STATE.mapping, b); break; }
    return;
  }
  const m = GP.map;
  if (GP.edges.has(m.left)) act('signal-left');
  if (GP.edges.has(m.right)) act('signal-right');
  if (GP.edges.has(m.hazard)) act('hazard');
  if (GP.edges.has(m.gearD)) act('gear-D');
  if (GP.edges.has(m.gearR)) act('gear-R');
  if (GP.edges.has(m.park)) act('park');
  if (GP.edges.has(m.light)) act('lights');
  if (GP.edges.has(m.wiper)) act('wiper');
  if (GP.edges.has(m.start)) act('engine');
}

export function resetGamepadConfig() {
  GP.cfg = { steer: 0, thr: 2, brk: 3 };
  GP.range = { sMin: -1, sMax: 1, sCen: 0, tRest: 0, tFull: 1, bRest: 0, bFull: 1, sInv: false, tInv: false, bInv: false };
  GP.prefs.dead = 0.06; GP.prefs.sens = 1;
  saveGpAxis(); saveGpRange(); saveGpPrefs();
}
