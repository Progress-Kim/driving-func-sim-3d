/* ─────────────────────────────────────────────────────────────
   main.js — 렌더러 · 카메라(1인칭/3인칭/탑다운) · 루프 · HUD · 설정 UI
   ───────────────────────────────────────────────────────────── */
import * as THREE from 'three';
import {
  $, $$, clamp, lerp, D2R, R2D, KMH, fmtTime, store, CAR, Z, ROAD_HALF, EXAM_STEPS, CROSS, RAMP, LOOP, inPavement
} from './config.js';
import { buildCourse } from './course.js';
import { buildVehicle } from './vehicle.js';
import * as TX from './textures.js';
import {
  GP, MAP_STATE, readPad, consumePadButtons, padList, pickPad, axisAt,
  saveGpAxis, saveGpRange, saveGpPrefs, saveGpMap, resetGamepadConfig
} from './gamepad.js';
import { Snd } from './audio.js';
import { IN, car, updateInput, physics } from './physics.js';
import {
  S, hooks, startExam, startPractice, updateExam, updateFree, commonCheck, jumpTo, JUMPS,
  lightState1, lightState2, lightLeft1, lightLeft2, startFail
} from './exam.js';

/* ── 렌더러 · 씬 ─────────────────────────────────────────────── */
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.autoClear = false;

const scene = new THREE.Scene();
const course = buildCourse(scene, renderer);
const veh = buildVehicle(scene);

/* 하늘·잔디로 환경맵을 만들어 차 도장·유리에 반사를 준다 */
try {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const skyM = new THREE.Mesh(course.sky.geometry, course.sky.material);
  skyM.position.set(0, 0, 0);
  envScene.add(skyM);
  const gnd = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshBasicMaterial({ color: 0x878b86 }));
  gnd.rotation.x = -Math.PI / 2; gnd.position.y = -2; envScene.add(gnd);
  const envTex = pmrem.fromScene(envScene, 0.02, 0.1, 500).texture;
  scene.environment = envTex;
  pmrem.dispose();
} catch (e) { console.warn('env map skipped', e); }

const camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.04, 600);
scene.add(camera);

/* ── 후방카메라 PIP 씬 ─────────────────────────────────────── */
const pipScene = new THREE.Scene();
const pipCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
{
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: veh.cams.rear.rt.texture, depthTest: false, depthWrite: false, toneMapped: false }));
  pipScene.add(q);
  const gc = TX.makeCanvas(480, 270), g = gc.getContext('2d');
  const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  g.fillStyle = 'rgba(8,10,13,.78)'; rr(12, 12, 158, 30, 8); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2; rr(3, 3, 474, 264, 10); g.stroke();
  g.fillStyle = '#F2F6F9'; g.font = '700 16px "Malgun Gothic","Apple SD Gothic Neo",sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText('후방카메라 · R', 24, 28);
  // 주차 가이드선 (초록 → 노랑 → 빨강)
  const cx = 240, topY = 104, botY = 266;
  const LX = (t) => cx - lerp(128, 44, t), RX = (t) => cx + lerp(128, 44, t), Y = (t) => lerp(botY, topY, t);
  const seg = (t0, t1, col, w) => {
    g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round';
    g.beginPath(); g.moveTo(LX(t0), Y(t0)); g.lineTo(LX(t1), Y(t1)); g.stroke();
    g.beginPath(); g.moveTo(RX(t0), Y(t0)); g.lineTo(RX(t1), Y(t1)); g.stroke();
    if (t1 >= 0.99 || t0 > 0.01) {
      g.beginPath(); g.moveTo(LX(t1), Y(t1)); g.lineTo(RX(t1), Y(t1)); g.stroke();
    }
  };
  seg(0, 0.34, 'rgba(60,220,120,.92)', 7);
  seg(0.34, 0.67, 'rgba(255,204,40,.92)', 6);
  seg(0.67, 1.0, 'rgba(255,76,66,.92)', 5);
  const gt = new THREE.CanvasTexture(gc);
  gt.colorSpace = THREE.SRGBColorSpace;
  const gq = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: gt, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  gq.position.z = 0.5;
  pipScene.add(gq);
}

/* ── UI 상태 ─────────────────────────────────────────────────── */
const UI = Object.assign({ sound: true, voice: false }, store.get('dfs3_ui', {}));
Snd.enabled = UI.sound !== false; Snd.voiceOn = !!UI.voice;
function saveUI() { store.set('dfs3_ui', UI); }

const CAM_LABELS = { cockpit: '1인칭 운전석', chase: '3인칭 추격', top: '탑다운 조감도' };
const camState = { mode: 'cockpit', chasePos: new THREE.Vector3(), chaseReady: false, topH: 70, fov: 0, near: 0 };
const CAM_ORDER = ['cockpit', 'chase', 'top'];
const qCockpit = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.12, -Math.PI / 2 - 0.10, 0, 'YXZ'));
let W = 1280, H = 720;

function setCamMode(m, silent) {
  if (!CAM_LABELS[m]) m = 'cockpit';
  camState.mode = m; camState.chaseReady = false;
  store.set('dfs3_cam', m);
  $$('#camSeg button').forEach((b) => b.classList.toggle('on', b.dataset.cam === m));
  const tip = $('camTip');
  if (tip) tip.innerHTML = CAM_LABELS[m] + ' · <kbd>V</kbd> 시점 전환' + (m === 'top' ? ' · 휠 확대/축소' : '');
}
function cycleCam() {
  const i = CAM_ORDER.indexOf(camState.mode);
  setCamMode(CAM_ORDER[(i + 1) % CAM_ORDER.length]);
  Snd.beep(620, 0.04, 'square', 0.05);
  toast('시점: ' + CAM_LABELS[camState.mode], 'info');
}

function resize() {
  const r = $('stage').getBoundingClientRect();
  W = Math.max(320, Math.round(r.width)); H = Math.max(220, Math.round(r.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
  renderer.setPixelRatio(dpr);
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
}

/* ── 훅 (exam.js → UI·효과음·3D) ────────────────────────────── */
hooks.feed = (text, kind, points) => feed(text, kind, points);
hooks.toast = (text, kind) => feed(text, kind || 'info');
hooks.setMission = (text, chip) => {
  $('mText').textContent = text;
  if (chip) $('mStep').textContent = chip;
  $('mTimer').textContent = '';
  $('mTimer').classList.remove('bad');
  $('mBar').style.width = '0%';
};
hooks.sayOnce = (text) => { Snd.speak(text); showCaption(text); };
hooks.caption = (text, strong) => showCaption(text, strong);
hooks.say = (text) => Snd.speak(text);
hooks.chips = () => updateChips();
hooks.chime = () => Snd.chime();
hooks.buzz = () => Snd.buzz();
hooks.alarm = () => Snd.alarm();
hooks.tick = () => Snd.tick();
hooks.setBayConfirm = (c) => course.setBayConfirm(c);
hooks.suddenFlash = () => { document.body.classList.add('sudden'); setTimeout(() => document.body.classList.remove('sudden'), 1700); };
hooks.result = (res) => showResult(res);

/* ── 조작 (깜빡이·기어·브레이크·시동) ────────────────────────── */
function setSignal(s) {
  if (s !== 'none' && car.hazard) car.hazard = false;
  car.signal = (car.signal === s && s !== 'none') ? 'none' : s;
  Snd.beep(1500, 0.035, 'square', 0.05);
}
function toggleHazard() {
  car.hazard = !car.hazard;
  if (car.hazard) car.signal = 'none';
  Snd.beep(900, 0.06, 'square', 0.07);
}
function togglePark() {
  if (car.gear === 'P') { toast('P 기어에서는 사이드브레이크를 풀 수 없습니다', 'info'); return; }
  car.park = !car.park;
  Snd.beep(car.park ? 420 : 560, 0.07, 'square', 0.06);
  if (car.park) showCaption('사이드브레이크를 걸었습니다');
}
function shift(g) {
  if (car.gear === g) return;
  if (Math.abs(car.v) > 1.4) { toast('정지한 뒤 기어를 바꾸세요', 'info'); Snd.buzz(); return; }
  if (g === 'R' && car.v > 0.5) { toast('정지한 뒤 후진 기어를 넣으세요', 'info'); return; }
  car.gear = g;
  if (g === 'P') { car.park = true; car.v = 0; }
  Snd.beep(520, 0.05, 'square', 0.05);
  if (car.park && (g === 'D' || g === 'R')) toast('사이드브레이크가 걸려 있습니다 — Space로 해제', 'info');
}
function cycleLights() {
  car.lights = car.lights === 'off' ? 'low' : car.lights === 'low' ? 'high' : 'off';
  car.high = car.lights === 'high';
  Snd.beep(700, 0.05, 'square', 0.05);
}
function toggleHigh() {
  if (car.lights === 'high') { car.lights = 'low'; car.high = false; }
  else { car.lights = 'high'; car.high = true; }
  Snd.beep(760, 0.05, 'square', 0.05);
}
function toggleWiper() { car.wiper = !car.wiper; Snd.beep(300, 0.09, 'triangle', 0.05); }
function toggleEngine() {
  if (!car.engine) {
    if (car.gear !== 'P' && car.gear !== 'N') {
      toast('P 또는 N에서 시동을 거세요', 'info'); Snd.buzz();
      if (S.mode === 'exam' && !S.ended && S.phase === 'prep') startFail();
      return;
    }
    car.engine = true;
    Snd.beep(520, 0.1, 'sine', 0.1); setTimeout(() => Snd.beep(780, 0.18, 'sine', 0.08), 90);
  } else {
    car.engine = false;
    Snd.beep(400, 0.16, 'sine', 0.08);
  }
  syncButtons();
}
function toggleBelt() {
  if (S.mode === 'exam' && S.phase !== 'prep' && !S.ended) { toast('주행 중에는 안전벨트를 풀지 않습니다', 'info'); return; }
  car.belt = !car.belt;
  Snd.beep(car.belt ? 1000 : 640, 0.07, 'sine', 0.07);
  syncButtons();
}
function act(name) {
  if (S.paused) return;
  switch (name) {
    case 'signal-left': setSignal('left'); break;
    case 'signal-right': setSignal('right'); break;
    case 'hazard': toggleHazard(); break;
    case 'gear-P': shift('P'); break;
    case 'gear-R': shift('R'); break;
    case 'gear-N': shift('N'); break;
    case 'gear-D': shift('D'); break;
    case 'park': togglePark(); break;
    case 'lights': cycleLights(); break;
    case 'high': toggleHigh(); break;
    case 'wiper': toggleWiper(); break;
    case 'engine': toggleEngine(); break;
    case 'belt': toggleBelt(); break;
  }
  syncButtons();
}

/* ── 피드 · 자막 ─────────────────────────────────────────────── */
function feed(text, kind, points) {
  const box = $('feed');
  const el = document.createElement('div');
  el.className = 'feed-item' + (kind === 'good' ? ' good' : kind === 'info' || kind === 'warn' ? ' info' : '');
  const s = document.createElement('span'); s.textContent = text; el.appendChild(s);
  if (points) { const b = document.createElement('b'); b.textContent = points; el.appendChild(b); }
  box.appendChild(el);
  while (box.children.length > 4) box.removeChild(box.firstChild);
  setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 4200);
}
function toast(text, kind) { feed(text, kind || 'info'); }
let capTimer = 0;
function showCaption(text, strong) {
  const el = $('caption');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(capTimer);
  capTimer = setTimeout(() => el.classList.remove('on'), strong ? 5200 : 4000);
}

/* ── 단계 칩 · 버튼 상태 ─────────────────────────────────────── */
function renderChips() {
  const box = $('stepChips');
  if (S.mode === 'practice') {
    box.innerHTML = Object.keys(JUMPS).map((k) => '<button class="step" data-jump="' + k + '"><i></i>' + JUMPS[k].label + '</button>').join('');
  } else {
    box.innerHTML = EXAM_STEPS.map((s, i) => '<span class="step" data-step="' + i + '"><i></i>' + s.label + '</span>').join('');
  }
}
function updateChips() {
  renderChips();
  if (S.mode === 'practice') return;
  $$('#stepChips .step').forEach((el) => {
    const i = Number(el.dataset.step);
    const done = S.done.has(EXAM_STEPS[i].id);
    el.classList.toggle('done', done);
    el.classList.toggle('on', i === S.stepIdx && !done);
  });
  const chip = $('stepChips');
  const cur = chip.querySelector('.step.on');
  if (cur && chip.scrollWidth > chip.clientWidth) chip.scrollLeft = Math.max(0, cur.offsetLeft - chip.clientWidth / 2);
}
function syncButtons() {
  $$('.quickbar [data-act]').forEach((b) => {
    const a = b.dataset.act;
    let on = false;
    if (a === 'signal-left') on = car.signal === 'left';
    else if (a === 'signal-right') on = car.signal === 'right';
    else if (a === 'hazard') on = car.hazard;
    else if (a === 'park') on = car.park;
    else if (a === 'lights') on = car.lights !== 'off';
    else if (a === 'high') on = car.lights === 'high';
    else if (a === 'wiper') on = car.wiper;
    else if (a === 'engine') on = car.engine;
    else if (a.startsWith('gear-')) on = car.gear === a.slice(5);
    b.classList.toggle('on', on);
    if (a === 'hazard') b.classList.toggle('hazbtn', car.hazard);
  });
  const bb = $('btnBelt'); if (bb) bb.innerHTML = (car.belt ? '벨트 해제' : '벨트') + ' <kbd>B</kbd>';
  const be = $('btnEngine'); if (be) be.innerHTML = (car.engine ? '시동 끄기' : '시동') + ' <kbd>Enter</kbd>';
}

/* ── 결과 ────────────────────────────────────────────────────── */
function showResult(res) {
  $('resScore').textContent = String(res.score);
  $('resVerdict').textContent = res.failed ? '실격' : res.pass ? '합격' : '불합격';
  $('resVerdict').className = 'verdict ' + (res.pass ? 'pass' : 'fail');
  $('resEyebrow').textContent = res.failed ? '실격 사유 — ' + res.reason : res.pass ? '시험 결과 · 합격 (80점 이상)' : '시험 결과 · 불합격 (80점 미만)';
  $('resTime').textContent = fmtTime(res.time);
  $('resTop').textContent = Math.round(res.topV) + ' km/h';
  const list = $('resDeds'); list.innerHTML = '';
  if (!res.deds.length) {
    const li = document.createElement('li'); li.className = 'none'; li.textContent = '감점 없이 통과했습니다.'; list.appendChild(li);
  } else {
    res.deds.forEach((d) => {
      const li = document.createElement('li');
      const tm = document.createElement('time'); tm.textContent = fmtTime(d.t);
      const sp = document.createElement('span'); sp.textContent = d.label;
      const b = document.createElement('b'); b.textContent = d.fail ? '실격' : '-' + d.pts;
      if (d.fail) b.style.color = '#FF5C5C';
      li.append(tm, sp, b); list.appendChild(li);
    });
  }
  $('result').hidden = false;
}

/* ── 핸들 설정 패널 ──────────────────────────────────────────── */
let detect = null;
let padSignature = '', axisRowCount = -1, btnRowCount = -1;
const MAP_DEFS = [
  ['left', '좌측 깜빡이'], ['right', '우측 깜빡이'], ['hazard', '비상등'],
  ['gearD', '기어 D'], ['gearR', '기어 R'], ['park', '사이드브레이크'],
  ['light', '전조등'], ['wiper', '와이퍼'], ['start', '시동']
];
const Wiz = { active: false, i: 0, t0: 0, samples: [], steps: [] };

function fillAxisSelect(sel, cur) {
  const n = Math.max(4, Math.min(12, GP.axes.length || 4));
  if (sel.options.length !== n) {
    sel.innerHTML = '';
    for (let i = 0; i < n; i++) { const o = document.createElement('option'); o.value = String(i); o.textContent = '축 ' + i; sel.appendChild(o); }
  }
  sel.value = String(cur);
}
function buildMapRows() {
  const box = $('mapRows');
  box.innerHTML = '';
  MAP_DEFS.forEach(([k, name]) => {
    const row = document.createElement('div'); row.className = 'map-row';
    row.innerHTML = '<span>' + name + '</span><em data-v="' + k + '">-</em>';
    const b = document.createElement('button'); b.className = 'btn xs'; b.textContent = '지정';
    b.addEventListener('click', () => { MAP_STATE.mapping = k; refreshMapRows(); toast('핸들에서 버튼을 누르세요', 'info'); });
    row.appendChild(b); box.appendChild(row);
  });
  refreshMapRows();
}
function refreshMapRows() {
  $$('#mapRows .map-row').forEach((row) => {
    const em = row.querySelector('em'); const k = em.dataset.v;
    em.textContent = MAP_STATE.mapping === k ? '누르세요…' : 'B' + (GP.map[k] != null ? GP.map[k] : '-');
    em.style.color = MAP_STATE.mapping === k ? 'var(--amber)' : '';
    row.querySelector('button').classList.toggle('on', MAP_STATE.mapping === k);
  });
}
function setMap(k, b) {
  GP.map[k] = b; saveGpMap(); MAP_STATE.mapping = null; refreshMapRows();
  toast('B' + b + ' 로 지정했습니다', 'info');
}
function captureRange(key) {
  let axis = GP.cfg.steer;
  if (key === 'tRest' || key === 'tFull') axis = GP.cfg.thr;
  if (key === 'bRest' || key === 'bFull') axis = GP.cfg.brk;
  GP.range[key] = Math.round(axisAt(axis) * 1000) / 1000;
  saveGpRange(); refreshPadUI(true);
  Snd.beep(900, 0.05, 'sine', 0.06);
}

function refreshPadUI(force) {
  const pads = padList();
  const status = !pads.length
    ? '핸들이 감지되지 않았습니다. USB를 꽂고 핸들의 버튼을 한 번 눌러 주세요. 일부 휠은 PC/PS 모드 스위치를 확인하세요.'
    : '연결됨 · ' + pads.map((p) => p.id.split('(')[0].trim()).join(' / ') + ' — 축 ' + (pads[0].axes.length) + '개, 버튼 ' + pads[0].buttons.length + '개';
  if ($('gpStatus').textContent !== status) $('gpStatus').textContent = status;
  const bps = $('briefPadStatus');
  if (bps) bps.textContent = pads.length ? '● ' + pads[0].id.split('(')[0].trim() + ' 연결됨' : '핸들 감지되지 않음 — 키보드로도 운전할 수 있습니다';

  const sig = pads.map((p) => p.index + ':' + p.id).join('|');
  if (sig !== padSignature) {
    padSignature = sig;
    const list = $('gpList'); list.innerHTML = '';
    pads.forEach((p) => {
      const b = document.createElement('button');
      b.className = 'btn sm' + (GP.index === p.index ? ' on' : '');
      b.textContent = '사용: ' + p.id.split('(')[0].trim();
      b.addEventListener('click', () => { GP.index = p.index; GP.id = p.id; pickPad(); refreshPadUI(true); });
      list.appendChild(b);
    });
    if (!pads.length) { const s = document.createElement('span'); s.className = 'small'; s.textContent = '없음'; list.appendChild(s); }
  }

  const nAx = Math.max(4, Math.min(12, GP.axes.length || 4));
  if (nAx !== axisRowCount) {
    axisRowCount = nAx;
    const box = $('gpAxes'); box.innerHTML = '';
    for (let i = 0; i < nAx; i++) {
      const row = document.createElement('div'); row.className = 'axis-row';
      row.innerHTML = '<span>축 ' + i + '</span><i><b></b></i><em>0.00</em>';
      box.appendChild(row);
    }
  }
  $$('#gpAxes .axis-row').forEach((row, i) => {
    const v = GP.axes[i] || 0;
    const bar = row.querySelector('b');
    bar.style.left = v >= 0 ? '50%' : (50 + v * 50) + '%';
    bar.style.width = Math.abs(v) * 50 + '%';
    bar.style.background = Math.abs(v) > 0.1 ? 'var(--amber)' : 'var(--blue)';
    const em = row.querySelector('em');
    em.textContent = v.toFixed(2);
    em.style.color = Math.abs(v) > 0.1 ? 'var(--amber)' : '';
  });
  const nBt = Math.max(12, Math.min(20, GP.buttons.length || 12));
  if (nBt !== btnRowCount) {
    btnRowCount = nBt;
    const box = $('gpButtons'); box.innerHTML = '';
    for (let i = 0; i < nBt; i++) { const b = document.createElement('div'); b.className = 'gpbtn'; b.textContent = 'B' + i; box.appendChild(b); }
  }
  $$('#gpButtons .gpbtn').forEach((el, i) => el.classList.toggle('on', (GP.buttons[i] || 0) > 0.5));

  fillAxisSelect($('axSteer'), GP.cfg.steer);
  fillAxisSelect($('axThr'), GP.cfg.thr);
  fillAxisSelect($('axBrk'), GP.cfg.brk);
  $('axSteerVal').textContent = axisAt(GP.cfg.steer).toFixed(2);
  $('axThrVal').textContent = axisAt(GP.cfg.thr).toFixed(2);
  $('axBrkVal').textContent = axisAt(GP.cfg.brk).toFixed(2);
  const r = GP.range;
  $('vSteerMin').textContent = r.sMin.toFixed(2);
  $('vSteerMax').textContent = r.sMax.toFixed(2);
  $('vSteerCenter').textContent = r.sCen.toFixed(2);
  $('vThrRest').textContent = r.tRest.toFixed(2);
  $('vThrFull').textContent = r.tFull.toFixed(2);
  $('vBrkRest').textContent = r.bRest.toFixed(2);
  $('vBrkFull').textContent = r.bFull.toFixed(2);
  $('tSteer').textContent = Math.round(GP.state.steer * 100) + '%';
  $('tThr').textContent = Math.round(GP.state.thr * 100) + '%';
  $('tBrk').textContent = Math.round(GP.state.brk * 100) + '%';

  if (detect) {
    const el = performance.now() - detect.t0;
    let best = -1, bestD = 0.25;
    GP.axes.forEach((v, i) => { const d = Math.abs(v - (detect.base[i] || 0)); if (d > bestD) { bestD = d; best = i; } });
    if (best >= 0) detect.best = best;
    if (el > 2200) {
      if (detect.best != null) {
        GP.cfg[detect.which] = detect.best; saveGpAxis();
        toast('축 ' + detect.best + ' 로 지정했습니다', 'info');
        if (GP.cfg.thr === GP.cfg.brk) toast('액셀과 브레이크가 같은 축 — 한 축 페달 모드로 동작합니다', 'warn');
      } else toast('움직임이 감지되지 않았습니다. 다시 시도해 주세요', 'warn');
      detect = null;
    }
  }
  if (Wiz.active) updateWizard(performance.now());
  refreshMapRows();
}

function startWizard() {
  Wiz.steps = [
    { key: 'sMin', axis: 'steer', dur: 1.6, text: '① 핸들을 왼쪽 끝까지 돌리세요…', take: 'min' },
    { key: 'sMax', axis: 'steer', dur: 1.6, text: '② 이제 오른쪽 끝까지 돌리세요…', take: 'max' },
    { key: 'sCen', axis: 'steer', dur: 1.3, text: '③ 핸들에서 손을 떼고 가운데에 두세요…', take: 'last' },
    { key: 'tRest', axis: 'thr', dur: 1.2, text: '④ 액셀 페달에서 발을 떼세요…', take: 'last' },
    { key: 'tFull', axis: 'thr', dur: 1.5, text: '⑤ 액셀 페달을 끝까지 밟으세요…', take: 'far', ref: 'tRest' },
    { key: 'bRest', axis: 'brk', dur: 1.2, text: '⑥ 브레이크 페달에서 발을 떼세요…', take: 'last' },
    { key: 'bFull', axis: 'brk', dur: 1.5, text: '⑦ 브레이크 페달을 끝까지 밟으세요…', take: 'far', ref: 'bRest' }
  ];
  Wiz.active = true; Wiz.i = 0; Wiz.t0 = performance.now(); Wiz.samples = [];
  Snd.beep(880, 0.08, 'sine', 0.08);
}
function updateWizard(now) {
  if (!Wiz.active) return;
  if (!GP.connected) { $('calPrompt').textContent = '핸들이 감지되지 않았습니다 — USB를 꽂고 핸들 버튼을 한 번 누르세요'; return; }
  const st = Wiz.steps[Wiz.i];
  const el = (now - Wiz.t0) / 1000;
  Wiz.samples.push(axisAt(GP.cfg[st.axis]));
  $('calPrompt').textContent = st.text;
  $('calBar').style.width = Math.min(100, (el / st.dur) * 100) + '%';
  if (el >= st.dur) {
    const s = Wiz.samples;
    let val;
    if (st.take === 'min') val = Math.min(...s);
    else if (st.take === 'max') val = Math.max(...s);
    else if (st.take === 'last') { const k = Math.max(1, Math.floor(s.length * 0.25)); val = s.slice(-k).reduce((a, b) => a + b, 0) / k; }
    else { const ref = GP.range[st.ref]; const mn = Math.min(...s), mx = Math.max(...s); val = Math.abs(mx - ref) >= Math.abs(mn - ref) ? mx : mn; }
    GP.range[st.key] = Math.round(val * 1000) / 1000;
    saveGpRange();
    Wiz.i++; Wiz.t0 = now; Wiz.samples = [];
    Snd.beep(1000 + Wiz.i * 60, 0.05, 'sine', 0.06);
    if (Wiz.i >= Wiz.steps.length) {
      Wiz.active = false;
      $('calPrompt').textContent = '✓ 캘리브레이션 완료 — 저장했습니다';
      $('calBar').style.width = '100%';
      Snd.chime();
      if (GP.range.sMax - GP.range.sMin < 0.3) toast('조향 범위가 좁게 기록됐습니다 — 핸들을 끝까지 돌렸는지 확인하세요', 'warn');
      refreshPadUI(true);
    }
  }
}

function switchTab(name) {
  $$('#panelTabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  $$('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== name; });
  if (name === 'map') buildMapRows();
}
function openPanel(tab) {
  $('panelOverlay').hidden = false;
  pickPad();
  refreshPadUI(true);
  switchTab(tab || 'device');
}
function closeOverlay(id) { const el = $(id); if (el) el.hidden = true; }
function closeTop() {
  ['panelOverlay', 'helpOverlay', 'result', 'brief'].forEach((id) => {
    const el = $(id); if (el && !el.hidden && id !== 'brief') el.hidden = true;
  });
}
function togglePause() {
  if (!S.running || S.ended) return;
  S.paused = !S.paused;
  document.body.classList.toggle('paused', S.paused);
  $('pauseBadge').hidden = !S.paused;
  $('btnPause').classList.toggle('on', S.paused);
  if (S.paused) { IN.keyThr = IN.keyBrk = false; IN.keySteer = 0; IN.thr = IN.brk = 0; Snd.engine(false, 0); }
}
function restart() {
  $('result').hidden = true;
  if (S.mode === 'exam') startExam(); else startPractice();
}

/* ── 입력 이벤트 ─────────────────────────────────────────────── */
const KEY_GEAR = { '1': 'P', '2': 'R', '3': 'N', '4': 'D' };
window.addEventListener('keydown', (e) => {
  const tag = (e.target && e.target.tagName) || '';
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(tag)) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const anyOverlay = document.querySelector('.overlay:not([hidden])');
  if (anyOverlay) {
    if (anyOverlay.id === 'brief' && k === 'Enter') { e.preventDefault(); $('brief').hidden = true; startExam(); return; }
    if (k === 'Escape') { e.preventDefault(); closeTop(); }
    return;
  }
  let used = true;
  if (k === 'w' || k === 'ArrowUp') IN.keyThr = true;
  else if (k === 's' || k === 'ArrowDown') IN.keyBrk = true;
  else if (k === 'a' || k === 'ArrowLeft') IN.keySteer = 1;
  else if (k === 'd' || k === 'ArrowRight') IN.keySteer = -1;
  else if (e.repeat) { /* 반복 무시 */ }
  else if (k === 'q') act('signal-left');
  else if (k === 'e') act('signal-right');
  else if (k === 'f' || k === 'x') act('hazard');
  else if (KEY_GEAR[k]) act('gear-' + KEY_GEAR[k]);
  else if (k === ' ') act('park');
  else if (k === 'l') act('lights');
  else if (k === 'k') act('high');
  else if (k === 'j') act('wiper');
  else if (k === 'Enter') act('engine');
  else if (k === 'b') act('belt');
  else if (k === 'v') cycleCam();
  else if (k === 'p') togglePause();
  else if (k === 'r') restart();
  else used = false;
  if (used) { e.preventDefault(); Snd.init(); Snd.resume(); }
});
window.addEventListener('keyup', (e) => {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === 'w' || k === 'ArrowUp') IN.keyThr = false;
  if (k === 's' || k === 'ArrowDown') IN.keyBrk = false;
  if (k === 'a' || k === 'ArrowLeft') { if (IN.keySteer === 1) IN.keySteer = 0; }
  if (k === 'd' || k === 'ArrowRight') { if (IN.keySteer === -1) IN.keySteer = 0; }
});
window.addEventListener('blur', () => { IN.keyThr = false; IN.keyBrk = false; IN.keySteer = 0; });
document.addEventListener('visibilitychange', () => { if (document.hidden) { IN.keyThr = false; IN.keyBrk = false; IN.keySteer = 0; } });

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act],[data-jump],[data-close],[data-start],[data-tab],[data-range],[data-detect],[data-cam],[data-mode]');
  if (!t) return;
  Snd.init(); Snd.resume();
  if (t.dataset.act) act(t.dataset.act);
  else if (t.dataset.jump) jumpTo(t.dataset.jump);
  else if (t.dataset.close) closeOverlay(t.dataset.close);
  else if (t.dataset.tab) switchTab(t.dataset.tab);
  else if (t.dataset.range) captureRange(t.dataset.range);
  else if (t.dataset.detect) {
    detect = { which: t.dataset.detect, base: GP.axes.slice(), t0: performance.now(), best: null };
    toast('2초 동안 해당 조작을 움직이세요', 'info');
  } else if (t.dataset.cam) cycleTo(t.dataset.cam);
  else if (t.dataset.mode) {
    const m = t.dataset.mode;
    if (S.mode === m && S.running && !S.ended && S.phase !== 'brief') { toast('이미 ' + (m === 'exam' ? '시험' : '연습') + ' 모드입니다', 'info'); return; }
    $('brief').hidden = true; $('result').hidden = true;
    if (m === 'exam') startExam(); else startPractice();
  } else if (t.dataset.start) {
    $('brief').hidden = true;
    if (t.dataset.start === 'exam') startExam(); else startPractice();
  }
});
function cycleTo(m) { setCamMode(m); Snd.beep(620, 0.04, 'square', 0.05); }

$('stage').addEventListener('wheel', (e) => {
  if (camState.mode !== 'top') return;
  camState.topH = clamp(camState.topH + e.deltaY * 0.035, 22, 115);
  e.preventDefault();
}, { passive: false });

/* ── HUD ─────────────────────────────────────────────────────── */
const Hc = { kmh: -1, gear: '', score: -1, time: '', steer: '', mode: '', rpm: -1, timer: null };
let lampState = {};
function setLamp(id, on, warn) {
  const key = id + on + (warn ? 'w' : '');
  if (lampState[id] === key) return;
  lampState[id] = key;
  const el = $(id); if (!el) return;
  el.classList.toggle('on', !!on && !warn);
  el.classList.toggle('warn', !!warn && !!on);
}

function drawWheel() {
  const c = $('wheelGauge'); if (!c) return;
  const rect = c.getBoundingClientRect();
  const w = Math.max(60, Math.round(rect.width)), h = Math.max(50, Math.round(rect.height));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (c.width !== w * dpr || c.height !== h * dpr) { c.width = w * dpr; c.height = h * dpr; }
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2 + 1, R = Math.min(w, h) * 0.4;
  g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 3;
  g.beginPath(); g.arc(cx, cy, R + 5, -Math.PI * 0.95, -Math.PI * 0.05); g.stroke();
  g.strokeStyle = 'rgba(255,176,32,.55)';
  g.beginPath(); g.arc(cx, cy, R + 5, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); g.stroke();
  g.save(); g.translate(cx, cy); g.rotate(-car.steer * D2R);
  g.strokeStyle = '#9AA5B1'; g.lineWidth = 4.2;
  g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = '#7C8794'; g.lineWidth = 3;
  [Math.PI / 2, Math.PI / 2 + 2.1, Math.PI / 2 - 2.1].forEach((a) => { g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * R * 0.92, Math.sin(a) * R * 0.92); g.stroke(); });
  g.fillStyle = '#606B78'; g.beginPath(); g.arc(0, 0, R * 0.22, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#FFB020'; g.fillRect(-2, -R - 4, 4, 7);
  g.restore();
}

function drawMap() {
  const c = $('mapCanvas'); if (!c) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = 236, ch = 142;
  if (c.width !== cw * dpr || c.height !== ch * dpr) { c.width = cw * dpr; c.height = ch * dpr; }
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, cw, ch);
  g.fillStyle = '#122015'; g.fillRect(0, 0, cw, ch);
  g.save(); g.beginPath(); g.rect(0, 0, cw, ch); g.clip();
  const x0 = -4, x1 = 112, y0 = 4, y1 = 64;
  const sc = Math.min((cw - 10) / (x1 - x0), (ch - 8) / (y1 - y0));
  const ox = (cw - (x1 - x0) * sc) / 2, oy = (ch - (y1 - y0) * sc) / 2;
  const P = (x, y) => [ox + (x - x0) * sc, oy + (y1 - y) * sc];

  // 수직 교차로
  {
    const [ax, ay] = P(CROSS.x1, CROSS.yMax), [bx, by] = P(CROSS.x2, CROSS.yMin);
    g.fillStyle = '#454B53'; g.fillRect(ax, ay, bx - ax, by - ay);
  }
  // 순환 도로
  g.strokeStyle = '#454B53'; g.lineWidth = Math.max(4, 6.6 * sc); g.lineJoin = 'round';
  g.beginPath();
  LOOP.pts.forEach((p, i) => { const [px, py] = P(p.x, p.y); if (i % 2 === 0) { i ? g.lineTo(px, py) : g.moveTo(px, py); } });
  g.closePath(); g.stroke();
  // 경사로
  {
    const [ax, ay] = P(RAMP.x0, 18 + ROAD_HALF), [bx, by] = P(RAMP.x3, 18 - ROAD_HALF);
    g.fillStyle = 'rgba(255,176,32,.75)'; g.fillRect(ax, ay, bx - ax, by - ay);
  }
  // 직각주차
  {
    const [ax, ay] = P(Z.bay.x1, Z.bay.y2), [bx, by] = P(Z.bay.x2, Z.bay.y1);
    g.fillStyle = 'rgba(90,169,255,.85)'; g.fillRect(ax, ay, bx - ax, by - ay);
  }
  // 종료선
  { const [fx, fy] = P(4, Z.finish.y); g.fillStyle = '#EDF1F5'; g.fillRect(fx - 5, fy - 1.5, 10, 3); }
  // 신호등 점
  [['1', 55.95, 18, lightState1()], ['2', 48.05, 46, lightState2()]].forEach(([, x, y, st]) => {
    const [sx, sy] = P(x, y);
    g.fillStyle = st === 'red' ? '#FF4B4B' : st === 'amber' ? '#FFC02E' : '#35E08A';
    g.beginPath(); g.arc(sx, sy, 3.2, 0, Math.PI * 2); g.fill();
  });
  // 차
  const [px, py] = P(car.x, car.y);
  g.save(); g.translate(px, py); g.rotate(-car.theta);
  g.fillStyle = '#FFB020';
  g.beginPath(); g.moveTo(6, 0); g.lineTo(-4, 3.4); g.lineTo(-4, -3.4); g.closePath(); g.fill();
  g.restore();
  g.restore();
}

function updateHud() {
  const kmh = Math.round(Math.abs(car.v) * KMH);
  if (kmh !== Hc.kmh) { $('hudSpeed').textContent = String(kmh); Hc.kmh = kmh; }
  if (car.gear !== Hc.gear) {
    $$('#gears span').forEach((el) => el.classList.toggle('on', el.dataset.g === car.gear));
    Hc.gear = car.gear;
  }
  $('barThr').style.width = (IN.thr * 100).toFixed(0) + '%';
  $('barBrk').style.width = (IN.brk * 100).toFixed(0) + '%';
  const thrPct = Math.round(IN.thr * 100) + '%', brkPct = Math.round(IN.brk * 100) + '%';
  if ($('valThr').textContent !== thrPct) $('valThr').textContent = thrPct;
  if ($('valBrk').textContent !== brkPct) $('valBrk').textContent = brkPct;
  $('barRpm').style.width = clamp(car.rpm / 6000, 0, 1) * 100 + '%';
  const rpmTxt = String(Math.round(car.rpm / 100) * 100);
  if ($('valRpm').textContent !== rpmTxt) { $('valRpm').textContent = rpmTxt; $('valRpm').style.color = car.rpm > 4000 ? '#FF5C5C' : ''; }
  const sTxt = IN.steer < -0.02 ? '우 ' + Math.round(Math.abs(car.steer)) + '°' : IN.steer > 0.02 ? '좌 ' + Math.round(car.steer) + '°' : '중앙';
  if (sTxt !== Hc.steer) { $('steerTxt').textContent = sTxt; Hc.steer = sTxt; }
  drawWheel();

  const blinkOn = S.blink === 1;
  setLamp('lampEngine', car.engine, false);
  setLamp('lampBelt', car.belt, false);
  setLamp('lampPark', car.park, true);
  setLamp('lampLight', car.lights !== 'off', false);
  setLamp('lampWiper', car.wiper, false);
  setLamp('lampLeft', (car.signal === 'left' || car.hazard) && blinkOn, false);
  setLamp('lampRight', (car.signal === 'right' || car.hazard) && blinkOn, false);
  setLamp('lampHaz', car.hazard && blinkOn, false);

  if (S.score !== Hc.score || S.mode !== Hc.mode) {
    const txt = S.mode === 'practice' ? '—' : String(Math.max(0, Math.round(S.score)));
    $('hudScore').textContent = txt;
    $('hudScore').classList.toggle('warn', S.mode === 'exam' && S.score < 90 && S.score >= 80);
    $('hudScore').classList.toggle('bad', S.mode === 'exam' && S.score < 80);
    Hc.score = S.score; Hc.mode = S.mode;
  }
  const t = fmtTime(S.clock);
  if (t !== Hc.time) { $('hudTime').textContent = t; Hc.time = t; }

  // 미션 타이머
  const mt = $('mTimer');
  if (S.phase === 'parking' && S.park && !S.park.done) {
    const left = Math.max(0, 120 - (S.clock - S.park.t0));
    const txt = Math.ceil(left) + 's';
    if (mt.textContent !== txt) mt.textContent = txt;
    mt.classList.toggle('bad', left < 15);
    $('mBar').style.width = clamp(left / 120, 0, 1) * 100 + '%';
  } else if (S.missionMax && S.deadline && S.clock <= S.deadline + 0.01) {
    const left = S.deadline - S.clock;
    mt.textContent = Math.max(0, left).toFixed(1) + 's';
    mt.classList.toggle('bad', left < 2);
    $('mBar').style.width = Math.min(100, Math.max(0, (left / S.missionMax) * 100)) + '%';
  } else if (mt.textContent) { mt.textContent = ''; mt.classList.remove('bad'); $('mBar').style.width = '0%'; }

  // 교차로 신호 표시
  const near1 = car.y < 26 && car.y > 10 && car.x > 34 && car.x < 66 && !(S.phase === 'cross2');
  const near2 = car.y > 38 && car.y < 54 && car.x > 40 && car.x < 66 && S.phase !== 'cross1' && (Math.cos(car.theta) < -0.3 || S.phase === 'cross2');
  const box = $('signalBig');
  if (near1 || near2) {
    box.hidden = false;
    const st = near1 ? lightState1() : lightState2();
    const lf = near1 ? lightLeft1() : lightLeft2();
    $('lensR').classList.toggle('on', st === 'red');
    $('lensY').classList.toggle('on', st === 'amber');
    $('lensG').classList.toggle('on', st === 'green');
    const txt = (st === 'red' ? '정지' : st === 'amber' ? '곧 정지' : '진행') + ' · ' + Math.ceil(lf) + 's';
    if ($('signalTxt').textContent !== txt) $('signalTxt').textContent = txt;
  } else if (!box.hidden) box.hidden = true;

  drawMap();
  if (!$('panelOverlay').hidden) refreshPadUI(false);
  syncButtons();
}

/* ── 차량 · 카메라 · 렌더 ───────────────────────────────────── */
const _v = new THREE.Vector3();
const _look = new THREE.Vector3();

function updateVehicleTransform() {
  veh.root.position.set(car.x, car.yUp, -car.y);
  veh.root.rotation.set(car.roll, car.theta, car.pitch);
  veh.root.updateMatrixWorld(true);
}

function updateCamera(dt) {
  let fov = 74, near = 0.04;
  const m = camState.mode;
  if (m === 'cockpit') {
    camera.up.set(0, 1, 0);
    const bob = Math.sin(performance.now() * 0.004) * Math.min(0.005, Math.abs(car.v) * 0.0012);
    _v.set(CAR.EYE.x, CAR.EYE.y + bob, CAR.EYE.z);
    veh.root.localToWorld(_v);
    camera.position.copy(_v);
    camera.quaternion.copy(veh.root.quaternion).multiply(qCockpit);
    fov = 74; near = 0.04;
  } else if (m === 'chase') {
    camera.up.set(0, 1, 0);
    const th = car.theta, fx = Math.cos(th), fy = Math.sin(th);
    _v.set(car.x - fx * 6.4, car.yUp + 2.65, -(car.y - fy * 6.4));
    if (!camState.chaseReady) { camState.chasePos.copy(_v); camState.chaseReady = true; }
    const k = 1 - Math.pow(0.0009, Math.min(0.1, Math.max(0.001, dt)));
    camState.chasePos.lerp(_v, k);
    camera.position.copy(camState.chasePos);
    _look.set(car.x + fx * 2.0, car.yUp + 1.0, -(car.y + fy * 2.0));
    camera.lookAt(_look);
    fov = 56; near = 0.1;
  } else {
    const h = camState.topH;
    camera.up.set(0, 0, -1);
    camera.position.set(car.x, h, -(car.y - h * 0.16));
    _look.set(car.x, 0, -car.y);
    camera.lookAt(_look);
    fov = 46; near = 0.5;
  }
  if (fov !== camState.fov || near !== camState.near) {
    camera.fov = fov; camera.near = near; camera.updateProjectionMatrix();
    camState.fov = fov; camState.near = near;
  }
}

function render(showPip) {
  renderer.setRenderTarget(null);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, W, H);
  renderer.clear();
  renderer.render(scene, camera);
  if (showPip) {
    const pw = Math.round(Math.min(380, W * 0.27)), ph = Math.round(pw * 9 / 16);
    const px = W - pw - 16, py = 16;
    renderer.setViewport(px, py, pw, ph);
    renderer.setScissor(px, py, pw, ph);
    renderer.setScissorTest(true);
    renderer.clearDepth();
    renderer.render(pipScene, pipCam);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, H);
  }
}

/* ── 프레임 루프 ─────────────────────────────────────────────── */
let lastT = 0;
function frame(ts) {
  const raw = lastT ? (ts - lastT) / 1000 : 0.016;
  lastT = ts;
  const total = Math.min(0.12, Math.max(0.001, raw));
  if (!S.paused && !S.ended && S.running) {
    readPad();
    consumePadButtons(act, setMap);
    let acc = total, guard = 0;
    while (acc > 0.0001 && guard < 12 && !S.ended) {
      const step = Math.min(1 / 90, acc);
      updateInput(step);
      S.prevX = car.x; S.prevY = car.y;
      S.prevFrontX = car.x + Math.cos(car.theta) * CAR.L / 2;
      physics(step);
      S.clock += step;
      S.topV = Math.max(S.topV, Math.abs(car.v) * KMH);
      if (S.mode === 'exam') updateExam(step); else updateFree(step);
      commonCheck(step);
      acc -= step; guard++;
    }
    Snd.engine(car.engine, Math.abs(car.v) * KMH, car.rpm);
  } else {
    readPad();
    consumePadButtons(act, setMap);
  }
  updateVehicleTransform();
  veh.update(car, S, total);
  updateCamera(total);
  course.updateSignals(lightState1(), lightState2());

  const showPip = car.gear === 'R' && S.running && !S.ended && !S.paused;
  veh.setCockpitMode(camState.mode === 'cockpit');
  veh.renderMirrors(renderer, scene, performance.now(), { cockpit: camState.mode === 'cockpit', rear: showPip });
  render(showPip);
  updateHud();
  window.__ready = true;
  requestAnimationFrame(frame);
}

/* ── 초기화 ──────────────────────────────────────────────────── */
function bind() {
  $('btnPanel').addEventListener('click', () => openPanel('device'));
  $('briefPanel').addEventListener('click', () => openPanel('device'));
  $('btnHelp').addEventListener('click', () => { $('helpOverlay').hidden = false; });
  $('btnPause').addEventListener('click', togglePause);
  $('pauseBadge').addEventListener('click', togglePause);
  $('resRetry').addEventListener('click', () => { $('result').hidden = true; if (S.mode === 'exam') startExam(); else startPractice(); });
  $('resPractice').addEventListener('click', () => { $('result').hidden = true; startPractice(); });
  $('resClose').addEventListener('click', () => { $('result').hidden = true; });

  $('gpEnable').addEventListener('change', (e) => { GP.prefs.enabled = e.target.checked; saveGpPrefs(); });
  $('uiSound').addEventListener('change', (e) => { UI.sound = e.target.checked; saveUI(); Snd.enabled = UI.sound; if (!UI.sound) Snd.engine(false, 0); else Snd.init(); });
  $('uiVoice').addEventListener('change', (e) => { UI.voice = e.target.checked; Snd.voiceOn = UI.voice; saveUI(); if (UI.voice) Snd.speak('음성 안내를 켰습니다'); });
  $('gpRefresh').addEventListener('click', () => { GP.index = null; pickPad(); refreshPadUI(true); toast('장치를 다시 찾았습니다', 'info'); });
  $('gpReset').addEventListener('click', () => {
    resetGamepadConfig();
    $('dead').value = '0.06'; $('sens').value = '1';
    $('deadVal').textContent = '6%'; $('sensVal').textContent = '1.00';
    $('steerInv').checked = $('thrInv').checked = $('brkInv').checked = false;
    refreshPadUI(true); toast('보정을 초기화했습니다', 'info');
  });
  $('mapReset').addEventListener('click', () => {
    GP.map = { left: 4, right: 5, hazard: 3, gearD: 0, gearR: 1, park: 2, light: 9, wiper: 8, start: 12 };
    saveGpMap(); refreshMapRows(); toast('기본 매핑으로 되돌렸습니다', 'info');
  });
  $('calStart').addEventListener('click', startWizard);

  ['steer', 'thr', 'brk'].forEach((which) => {
    const sel = $({ steer: 'axSteer', thr: 'axThr', brk: 'axBrk' }[which]);
    sel.addEventListener('change', () => { GP.cfg[which] = Number(sel.value); saveGpAxis(); });
  });
  $('steerInv').addEventListener('change', (e) => { GP.range.sInv = e.target.checked; saveGpRange(); });
  $('thrInv').addEventListener('change', (e) => { GP.range.tInv = e.target.checked; saveGpRange(); });
  $('brkInv').addEventListener('change', (e) => { GP.range.bInv = e.target.checked; saveGpRange(); });
  $('dead').addEventListener('input', (e) => { GP.prefs.dead = Number(e.target.value); $('deadVal').textContent = Math.round(GP.prefs.dead * 100) + '%'; saveGpPrefs(); });
  $('sens').addEventListener('input', (e) => { GP.prefs.sens = Number(e.target.value); $('sensVal').textContent = GP.prefs.sens.toFixed(2); saveGpPrefs(); });

  window.addEventListener('resize', resize);
  if (window.ResizeObserver) new ResizeObserver(resize).observe($('stage'));
  window.addEventListener('gamepadconnected', (e) => { GP.index = e.gamepad.index; GP.id = e.gamepad.id; refreshPadUI(true); toast('핸들 연결: ' + e.gamepad.id.split('(')[0].trim(), 'good'); });
  window.addEventListener('gamepaddisconnected', () => { GP.index = null; GP.pad = null; GP.connected = false; refreshPadUI(true); });
}

function init() {
  resize();
  bind();
  buildMapRows();
  $('gpEnable').checked = GP.prefs.enabled !== false;
  $('uiSound').checked = UI.sound !== false;
  $('uiVoice').checked = !!UI.voice;
  $('dead').value = String(GP.prefs.dead); $('deadVal').textContent = Math.round(GP.prefs.dead * 100) + '%';
  $('sens').value = String(GP.prefs.sens); $('sensVal').textContent = GP.prefs.sens.toFixed(2);
  $('steerInv').checked = !!GP.range.sInv; $('thrInv').checked = !!GP.range.tInv; $('brkInv').checked = !!GP.range.bInv;

  setCamMode(store.get('dfs3_cam', 'cockpit'), true);
  pickPad(); refreshPadUI(true);

  S.mode = 'exam'; S.phase = 'brief'; S.running = false; S.clock = 0;
  $('mText').textContent = '시작할 모드를 고르세요 — 시험 모드로 채점받거나 연습 모드로 익혀 보세요';
  $('mStep').textContent = '시작';
  renderChips();
  updateVehicleTransform();
  requestAnimationFrame(frame);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();

/* 테스트·디버그용 전역 노출 */
function simulate(seconds) {
  let t = 0, guard = 0;
  while (t < seconds && !S.ended && guard < 20000) {
    const step = 1 / 60;
    updateInput(step);
    S.prevX = car.x; S.prevY = car.y;
    S.prevFrontX = car.x + Math.cos(car.theta) * CAR.L / 2;
    physics(step);
    S.clock += step;
    S.topV = Math.max(S.topV, Math.abs(car.v) * KMH);
    if (S.mode === 'exam') updateExam(step); else updateFree(step);
    commonCheck(step);
    t += step; guard++;
  }
  return { phase: S.phase, score: S.score, x: +car.x.toFixed(2), y: +car.y.toFixed(2), v: +car.v.toFixed(2), ended: S.ended, failed: S.failed, reason: S.failReason };
}
window.__sim = { car, S, IN, GP, camera, renderer, scene, veh, course, camState, startExam, startPractice, jumpTo, setCamMode, act, simulate, courseHelpers: { Z, CAR } };
window.car = car; window.S = S; window.GP = GP; window.IN = IN;
