/* ─────────────────────────────────────────────────────────────
   exam.js — 1·2종보통 장내기능 시험 진행 · 채점 (100점 만점, 80점 이상 합격)
   ───────────────────────────────────────────────────────────── */
import {
  CAR, Z, RAMP, ROAD_HALF, EXAM_STEPS, D2R, KMH, clamp,
  courseDist, inBay, inPavement, onRoadSurface
} from './config.js';
import {
  car, IN, resetCar, carCorners, wheelPositions, frontBumper, rearCenter, inRampZone
} from './physics.js';

export const hooks = {
  feed() {}, toast() {}, setMission() {}, caption() {}, sayOnce() {}, say() {},
  chips() {}, chime() {}, buzz() {}, alarm() {}, tick() {},
  setBayConfirm() {}, suddenFlash() {}, result() {}
};

export const S = {
  mode: 'exam', phase: 'brief', clock: 0, running: false, paused: false, ended: false,
  score: 100, deds: [], done: new Set(), stepIdx: -1, topV: 0, failed: false, failReason: '',
  lightOff1: 0, lightOff2: 0,
  mission: '', missionMax: 0, deadline: 0, chip: '',
  dev: null, dep: null, slope: null, cross: null, park: null, accel: null, sud: null, fin: null, parkFree: null,
  blink: 1, blinkT: 0, offroad: 0, lastOff: 0, lineT: 0, lineCd: 0, engCd: 0, rpmCd: 0, speedStep: 0,
  prevX: 11.5, prevY: 18, prevFrontX: 13.76, startFails: 0, result: null
};

/* ── 신호 주기: 녹 13s / 황 2.5s / 적 10.5s (합 26s) ── */
export const LIGHT_CYCLE = 26;
export function lightStateFor(offset, clock) {
  const c = clock != null ? clock : S.clock;
  const t = ((c + offset) % LIGHT_CYCLE + LIGHT_CYCLE) % LIGHT_CYCLE;
  return t < 13 ? 'green' : t < 15.5 ? 'amber' : 'red';
}
export function lightLeftFor(offset, clock) {
  const c = clock != null ? clock : S.clock;
  const t = ((c + offset) % LIGHT_CYCLE + LIGHT_CYCLE) % LIGHT_CYCLE;
  if (t < 13) return 13 - t;
  if (t < 15.5) return 15.5 - t;
  return LIGHT_CYCLE - t;
}
export const lightState1 = () => lightStateFor(S.lightOff1);
export const lightState2 = () => lightStateFor(S.lightOff2);
export const lightLeft1 = () => lightLeftFor(S.lightOff1);
export const lightLeft2 = () => lightLeftFor(S.lightOff2);

/* ── 감점·실격 ── */
export function deduct(points, label) {
  if (S.ended) return;
  S.score = Math.max(0, S.score - points);
  S.deds.push({ t: S.clock, label, pts: points });
  hooks.feed(label, 'bad', '-' + points);
  hooks.buzz();
}
export function fail(reason) {
  if (S.ended) return;
  S.failed = true; S.failReason = reason;
  S.deds.push({ t: S.clock, label: '실격 — ' + reason, pts: 0, fail: true });
  hooks.feed('실격 — ' + reason, 'bad');
  hooks.buzz();
  endExam();
}

export function startFail() {
  if (S.mode !== 'exam' || S.ended || car.engine) return;
  S.startFails++;
  if (S.startFails >= 3) fail('시동 3회 이상 실패');
  else hooks.feed('시동 실패 (' + S.startFails + '/3) — P 또는 N에서 시동을 거세요', 'warn');
}

/* ── 세션 초기화 ── */
function resetCommon(mode) {
  resetCar();
  S.mode = mode; S.clock = 0; S.running = true; S.ended = false; S.paused = false;
  S.score = 100; S.deds = []; S.done = new Set(); S.stepIdx = -1; S.topV = 0;
  S.failed = false; S.failReason = ''; S.result = null;
  S.lightOff1 = Math.random() * LIGHT_CYCLE; S.lightOff2 = Math.random() * LIGHT_CYCLE;
  S.dev = S.dep = S.slope = S.cross = S.park = S.accel = S.sud = S.fin = null;
  S.parkFree = { entered: false, confirmed: false };
  S.blink = 1; S.blinkT = 0; S.offroad = 0; S.lastOff = 0;
  S.lineT = 0; S.lineCd = 0; S.engCd = 0; S.rpmCd = 0; S.speedStep = 0;
  S.prevX = car.x; S.prevY = car.y; S.prevFrontX = car.x + CAR.L / 2; S.startFails = 0;
  hooks.setBayConfirm(false);
  hooks.chips();
}

export function startExam() {
  resetCommon('exam');
  S.phase = 'prep';
  setMission('시동을 걸고(Enter) 안전벨트를 착용(B)하세요', '준비', 0);
  hooks.sayOnce('시동을 걸고 안전벨트를 착용하세요. 준비되면 기기 조작 평가가 시작됩니다.');
  hooks.chips();
}

export function startPractice() {
  resetCommon('practice');
  car.gear = 'D'; car.engine = true; car.belt = true; car.park = false;
  S.phase = 'free';
  setMission('연습 모드 · 아래 구간 버튼으로 바로 이동할 수 있습니다', '연습', 0);
  hooks.chips();
  hooks.sayOnce('연습 모드입니다. 자유롭게 주행하거나 구간 버튼으로 이동하세요.');
}

export function setMission(text, chip, seconds) {
  S.mission = text;
  S.missionMax = seconds || 0;
  S.deadline = seconds ? S.clock + seconds : 0;
  if (chip) S.chip = chip;
  hooks.setMission(text, chip, seconds);
  if (text) hooks.sayOnce(text);
}

/* ── 기본조작 ── */
function startDevice() {
  S.stepIdx = 0; S.done.add('__prep'); S.phase = 'device';
  const pool = ['headlight', 'high', 'wiper', 'hazard'];
  const picks = [];
  while (picks.length < 2) picks.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  const tasks = picks.map((k) => ({ k }));
  tasks.push({ k: 'gear', target: 'D' }, { k: 'gear', target: 'N' }, { k: 'gear', target: 'D' });
  S.dev = { tasks, i: 0 };
  hooks.chips();
  nextDeviceTask();
}
function deviceLabel(t) {
  switch (t.k) {
    case 'headlight': return '전조등 켜기';
    case 'high': return '상향등 켜기';
    case 'wiper': return '와이퍼 켜기';
    case 'hazard': return '비상등 켜기';
    case 'gear': return '기어 ' + t.target + ' 넣기';
  }
  return '';
}
function deviceDone(t) {
  switch (t.k) {
    case 'headlight': return car.lights !== 'off';
    case 'high': return car.lights === 'high';
    case 'wiper': return car.wiper;
    case 'hazard': return car.hazard;
    case 'gear': return car.gear === t.target;
  }
  return false;
}
function nextDeviceTask() {
  const d = S.dev;
  if (!d || d.i >= d.tasks.length) { phaseDepart(); return; }
  const t = d.tasks[d.i];
  setMission('[' + (d.i + 1) + '/' + d.tasks.length + '] ' + deviceLabel(t) + ' — 5초 안에', '기본조작', 5);
}
function updateDevice() {
  const d = S.dev; if (!d) return;
  const t = d.tasks[d.i]; if (!t) { phaseDepart(); return; }
  if (deviceDone(t)) {
    S.done.add('device_' + d.i); hooks.chime(); d.i++; nextDeviceTask(); return;
  }
  if (S.clock > S.deadline) {
    deduct(5, '기본조작 미이행 — ' + deviceLabel(t));
    d.i++; nextDeviceTask();
  }
}

/* ── 출발 ── */
function phaseDepart() {
  S.phase = 'depart'; S.stepIdx = 1; S.done.add('device'); hooks.chips();
  S.dep = { crossed: false, sigDeadline: 0, t0: S.clock, parkThr: 0, warned: false };
  setMission('좌측 깜빡이(Q) 켜고, 사이드브레이크(Space) 풀고 출발선을 통과하세요', '출발', 0);
}
function updateDepart(dt) {
  const d = S.dep; if (!d) return;
  // 주차브레이크를 채운 채 출발 → 실격
  if (!d.crossed && car.park && (car.gear === 'D' || car.gear === 'R') && IN.thr > 0.35) {
    d.parkThr += dt;
    if (d.parkThr > 0.45 && !d.warned) { d.warned = true; hooks.caption('사이드브레이크가 걸려 있습니다 — Space로 풀어야 합니다'); }
    if (d.parkThr > 1.6) { fail('주차브레이크를 채운 채 출발'); return; }
  } else if (IN.thr < 0.1) d.parkThr = Math.max(0, d.parkThr - dt);
  const fx = car.x + Math.cos(car.theta) * CAR.L / 2;
  if (!d.crossed && S.prevFrontX < Z.start.x && fx >= Z.start.x && car.y > 13.5 && car.y < 22.5) {
    d.crossed = true;
    if (!car.belt) { fail('안전벨트 미착용'); return; }
    if (car.signal !== 'left') deduct(5, '출발 좌측 방향지시등 미점등');
    else d.sigDeadline = S.clock + 5;
    S.done.add('depart'); hooks.chips();
    setMission('경사로 구간으로 이동하세요 — 경사면 정지 구역에서 3초간 정지', '경사로', 0);
  }
  if (d.sigDeadline) {
    if (S.clock > d.sigDeadline) {
      if (car.signal === 'left') deduct(5, '출발 후 방향지시등 끄지 않음');
      d.sigDeadline = 0;
    }
  }
  if (!d.crossed && S.clock - d.t0 > 30) { fail('출발신호 후 30초 내 출발선 미통과'); return; }
  if (car.x > 24.5 && Math.abs(car.y - 18) < 5) phaseSlope();
}

/* ── 경사로 ── */
function phaseSlope() {
  S.phase = 'slope'; S.stepIdx = 2; hooks.chips();
  S.slope = { hold: 0, ok: false, stopped: false, stopX: 0, maxRoll: 0, rollPen: false, tStop: 0, passed: false, warned: false, leftPen: false };
  setMission('경사로 정지 구역 안에서 브레이크를 잡고 3초 버티세요', '경사로', 0);
}
function updateSlope(dt) {
  const s = S.slope; if (!s) return;
  const r = Z.ramp;
  const inBox = car.x > r.s1 && car.x < r.s2 && Math.abs(car.y - 18) < ROAD_HALF;
  if (inBox && Math.abs(car.v) < 0.25) {
    s.hold += dt;
    if (!s.stopped && s.hold > 0.25) { s.stopped = true; s.stopX = car.x; s.tStop = S.clock; }
    if (s.hold >= 3 && !s.ok) {
      s.ok = true; S.done.add('slope'); hooks.chips(); hooks.chime();
      hooks.feed('경사로 3초 정지 완료 — 출발하세요', 'good');
      setMission('출발하세요 — 뒤로 밀리지 않게 천천히 가속', '경사로', 0);
    }
  } else if (Math.abs(car.v) >= 0.25 && !s.ok) {
    if (s.hold > 0 && s.hold < 3 && inBox) { /* 아직 박스 안 — 리셋 */ }
    if (car.v > 0.3) s.hold = 0;
  }
  if (!inBox && !s.ok) s.hold = 0;
  if (s.stopped) {
    if (car.x < s.stopX) s.maxRoll = Math.max(s.maxRoll, s.stopX - car.x);
    if (s.maxRoll > 0.25 && !s.warned) { s.warned = true; hooks.caption('뒤로 밀립니다 — 브레이크를 꽉 잡거나 가속하세요'); }
    if (s.maxRoll > 0.55 && !s.rollPen) { s.rollPen = true; deduct(10, '경사로 뒤로 55cm 초과 밀림'); }
    if (s.maxRoll > 1.0) { fail('경사로 1m 이상 밀림'); return; }
  }
  if (!s.passed && car.x > r.s2) {
    s.passed = true;
    if (!s.ok) {
      if (!s.stopped) { fail('경사로 정지 없이 통과'); return; }
      deduct(10, '경사로 3초 미만 정지·출발');
    }
  }
  if (s.stopped && !s.passed && S.clock - s.tStop > 30) { fail('경사로 정지 후 30초 내 정지선 미통과'); return; }
  if (car.x > RAMP.x3 - 1.6 && Math.abs(car.y - 18) < 6) phaseCross1();
}

/* ── 교차로 (공통 로직: 1차는 동쪽 진행, 2차는 서쪽 진행) ── */
function phaseCross1() {
  S.phase = 'cross1'; S.stepIdx = 3; hooks.chips();
  S.cross = { which: 1, t0: S.clock, stopTime: 0, overStop: 0, passed: false, wait20: false, overPen: false };
  setMission('교차로입니다. 신호를 확인하고 정지선을 통과하세요', '교차로', 0);
}
function phaseCross2() {
  S.phase = 'cross2'; S.stepIdx = 5; hooks.chips();
  S.cross = { which: 2, t0: S.clock, stopTime: 0, overStop: 0, passed: false, wait20: false, overPen: false };
  setMission('두 번째 교차로입니다. 신호를 확인하고 정지선을 통과하세요', '교차로2', 0);
}
function updateCross(dt) {
  const c = S.cross; if (!c) return;
  const west = c.which === 2;
  const zc = west ? Z.cross2 : Z.cross1;
  const st = west ? lightState2() : lightState1();
  const half = CAR.L / 2;
  const fx = car.x + Math.cos(car.theta) * half;
  const pfx = S.prevX + Math.cos(car.theta) * half;
  const inBand = west ? (car.y > 42 && car.y < 50.2) : (car.y > 13.6 && car.y < 22.4);

  if (!c.passed && inBand) {
    const crossed = west ? (pfx > zc.line && fx <= zc.line) : (pfx < zc.line && fx >= zc.line);
    if (crossed) {
      if (st === 'red') { fail('신호위반 — 정지신호에 정지선 통과'); return; }
      if (st === 'amber') deduct(10, '황색 신호에 정지선 진입');
      c.passed = true;
      S.done.add(west ? 'cross2' : 'cross1'); hooks.chips(); hooks.chime();
      hooks.feed((west ? '교차로2' : '교차로') + ' 통과', 'good');
      if (west) setMission('가속 코스입니다. 20km/h 이상으로 주행하세요', '가속코스', 0);
      else setMission('오른쪽 위로 크게 돌아 직각주차 구간으로 이동하세요', '직각주차', 0);
    }
    // 정지선을 넘어선 채 정상신호에서 3초 이상 정지
    const beyond = west ? (fx < zc.line - 0.02) : (fx > zc.line + 0.02);
    if (!c.passed && beyond && Math.abs(car.v) < 0.3) {
      c.overStop += dt;
      if (c.overStop > 3 && st === 'green' && !c.overPen) {
        c.overPen = true; deduct(5, '정상신호 시 정지선 넘어 3초 이상 정지');
      }
    } else if (!beyond) c.overStop = 0;
    // 20초 이상 정차
    if (!c.passed && Math.abs(car.v) < 0.3) {
      c.stopTime += dt;
      if (c.stopTime > 20 && !c.wait20) { c.wait20 = true; deduct(5, '교차로 20초 이상 정차'); }
    }
  }
  if (!c.passed && S.clock - c.t0 > 30) { fail('신호교차로 30초 내 미통과'); return; }
  if (c.passed) {
    if (west) { if (car.x < Z.cross2.exit && car.y < 50) phaseAccel(); }
    else if (car.x > Z.cross1.exit || car.y > 28) phaseRoute();
  }
}

/* ── 직각주차로 이동 ── */
function phaseRoute() {
  S.phase = 'route'; S.stepIdx = 4; hooks.chips();
  setMission('오른쪽 위로 크게 돌아 직각주차 구간으로 이동하세요', '직각주차', 0);
}

function bayInside(pad) {
  const b = Z.bay;
  return carCorners().every(([x, y]) => x > b.x1 - pad && x < b.x2 + pad && y > b.y1 - pad - 0.5 && y < b.y2 + pad);
}
function rearY() { return car.y - (CAR.L / 2) * Math.sin(car.theta); }

function startParking() {
  S.phase = 'parking'; S.stepIdx = 4; hooks.chips();
  S.park = { t0: S.clock, entered: false, confirmed: false, lined: false, hold: 0, ready: false, done: false, timeout: false, miss: false };
  setMission('직각주차 — 주차면을 지나친 뒤 후진으로 진입하세요 (2분)', '직각주차', 120);
  hooks.feed('직각주차 구간 · 제한시간 2분', 'info');
  hooks.caption('주차면을 지나쳐 정차한 뒤, 후진(R)으로 우측 주차면에 진입하세요. 확인선에 닿으면 확인됩니다.');
}
function updateParking(dt) {
  const p = S.park; if (!p || p.done) return;
  const b = Z.bay;
  const left = 120 - (S.clock - p.t0);
  if (left <= 0 && !p.timeout) { p.timeout = true; deduct(10, '직각주차 지정시간(120초) 초과'); }
  if (!p.entered && bayInside(0.12)) {
    p.entered = true; hooks.chime();
    hooks.feed('주차면 진입', 'good');
    setMission('후진으로 확인선까지 — 후방 확인선에 닿으면 확인됩니다', '직각주차', 0);
  }
  if (p.entered && !p.lined) {
    const inDepth = car.y - CAR.L / 2 > b.y1 + 0.6;
    const wide = carCorners().some(([x]) => x < b.x1 - 0.18 || x > b.x2 + 0.18);
    if (inDepth && wide) {
      p.lined = true; deduct(10, '직각주차 검지선 접촉');
      hooks.feed('검지선 접촉!', 'bad', '-10');
    }
  }
  if (p.entered && !p.confirmed && rearY() >= b.confirm - 0.25) {
    p.confirmed = true; hooks.chime(); hooks.setBayConfirm(true);
    hooks.feed('확인선 접촉 — 확인되었습니다', 'good');
    setMission('확인되었습니다. 정지한 뒤 P 기어와 사이드브레이크를 체결하세요', '직각주차', 0);
  }
  if (p.confirmed && !p.ready && Math.abs(car.v) < 0.2 && car.gear === 'P' && car.park) {
    p.hold += dt;
    if (p.hold > 1.1) {
      p.ready = true; S.done.add('parking'); hooks.chips(); hooks.chime();
      setMission('출차하세요 — P에서 D로 바꾸고 전진으로 나옵니다', '직각주차', 0);
    }
  }
  if (p.entered && car.y < b.y1 - 1.0) {
    if (!p.ready) {
      if (!p.confirmed) { fail('직각주차 확인선 미접촉'); return; }
      deduct(10, '직각주차 주차브레이크 미체결');
    }
    p.done = true; hooks.setBayConfirm(false); S.parkFree = { entered: false, confirmed: false };
    phaseCross2(); return;
  }
  if (!p.entered && car.x < 60 && !p.miss && !p.timeout) {
    p.miss = true; p.done = true;
    fail('코스과제 미이행 — 직각주차'); return;
  }
  if (p.timeout && !p.ready && left < -25) { p.done = true; deduct(10, '직각주차 미완료'); phaseCross2(); }
}

/* ── 가속 코스 ── */
function phaseAccel() {
  S.phase = 'accel'; S.stepIdx = 6; hooks.chips();
  S.accel = { active: false, max: 0, checked: false };
  S.speedStep = 0;
  setMission('가속 구간입니다. 시속 20km/h 이상으로 주행하세요', '가속코스', 0);
}
function updateAccel() {
  const a = S.accel; if (!a) return;
  if (car.x < Z.accel.from) a.active = true;
  if (a.active) a.max = Math.max(a.max, Math.abs(car.v) * KMH);
  if (!a.checked && car.x < Z.accel.check) {
    a.checked = true;
    if (a.max < 20) deduct(10, '가속 구간 20km/h 미달');
    else { hooks.feed('가속 구간 통과 · 최고 ' + Math.round(a.max) + 'km/h', 'good'); S.done.add('accel'); hooks.chips(); }
    setMission('감속하면서 돌발 상황에 대비하세요', '돌발상황', 0);
  }
  if (car.x < Z.accel.to - 1.5) phaseSudden();
}

/* ── 돌발상황 ── */
function phaseSudden() {
  S.phase = 'sudden'; S.stepIdx = 7; hooks.chips();
  S.speedStep = 0;
  S.sud = {
    trigger: Z.sudden.to + Math.random() * (Z.sudden.from - Z.sudden.to),
    t0: 0, state: 'wait', penalStop: false, penalHaz: false, hazOk: false, relT: 0, done: false,
    stoppedAt: 0, relDist: 0, penalHazOff: false
  };
  setMission('돌발 상황에 대비하세요 — 언제든 정지할 수 있게', '돌발상황', 0);
}
function triggerSudden() {
  const s = S.sud; if (!s || s.state !== 'wait') return;
  s.state = 'alert'; s.t0 = S.clock;
  hooks.alarm(); hooks.suddenFlash();
  setMission('돌발! 즉시 정지하고 3초 안에 비상등(F)을 켜세요', '돌발상황', 0);
  hooks.caption('돌발! 즉시 정지 · 비상등 점등', true);
  if (car.hazard) { s.hazOk = true; deduct(10, '돌발 상황 발생 전 비상등 작동'); }
}
function updateSudden(dt) {
  const s = S.sud; if (!s || s.done) return;
  if (s.state === 'wait') {
    if (car.x <= s.trigger) triggerSudden();
    return;
  }
  if (s.state === 'alert') {
    const el = S.clock - s.t0;
    if (car.hazard) s.hazOk = true;
    if (Math.abs(car.v) < 0.3) {
      if (!s.stoppedAt) s.stoppedAt = S.clock;
      if (!s.penalStop && s.stoppedAt - s.t0 > 2) { s.penalStop = true; deduct(10, '돌발 2초 내 미정지'); }
      if (!s.penalHaz && el > 3 && !s.hazOk) { s.penalHaz = true; deduct(10, '돌발 정지 후 3초 내 비상등 미작동'); }
      if (s.hazOk && el > 2.2) {
        s.state = 'release'; s.relT = S.clock;
        setMission('비상등을 끄고 출발하세요', '돌발상황', 0);
        hooks.feed('돌발 해제 — 비상등 끄고 출발', 'info');
      }
    } else if (el > 2 && !s.penalStop) {
      s.penalStop = true; deduct(10, '돌발 2초 내 미정지');
    }
    if (el > 3 && !s.hazOk && !s.penalHaz) { s.penalHaz = true; deduct(10, '돌발 정지 후 3초 내 비상등 미작동'); }
    if (el > 10) { s.done = true; phaseFinish(); }
    return;
  }
  if (s.state === 'release') {
    s.relDist += Math.abs(car.v) * dt;
    if (car.hazard && s.relDist > 1.0 && !s.penalHazOff) {
      s.penalHazOff = true; deduct(10, '비상등을 끄지 않고 1m 이상 주행');
    }
    if (!car.hazard && Math.abs(car.v) > 0.4) {
      s.done = true; S.done.add('sudden'); hooks.chips();
      hooks.feed('돌발 상황 정상 처리', 'good');
      phaseFinish();
    } else if (!car.hazard && S.clock - s.relT > 8) {
      s.done = true; deduct(5, '돌발 해제 후 출발 지연'); phaseFinish();
    }
  }
}

/* ── 종료 ── */
function phaseFinish() {
  S.phase = 'finish'; S.stepIdx = 8; hooks.chips();
  S.fin = { crossed: false };
  setMission('우측 방향지시등(E)을 켜고 종료선을 통과하세요', '종료', 0);
}
function updateFinish() {
  const f = S.fin; if (!f || f.crossed) return;
  if (S.prevY > Z.finish.y && car.y <= Z.finish.y && car.x > Z.finish.x1 && car.x < Z.finish.x2 && Math.sin(car.theta) < -0.3) {
    f.crossed = true;
    if (car.signal !== 'right') deduct(5, '종료 우측 방향지시등 미점등');
    endExam();
  }
}

export function updateExam(dt) {
  switch (S.phase) {
    case 'prep': if (car.engine && car.belt) startDevice(); break;
    case 'device': updateDevice(); break;
    case 'depart': updateDepart(dt); break;
    case 'slope': updateSlope(dt); break;
    case 'cross1': case 'cross2': updateCross(dt); break;
    case 'route':
      if ((car.y > 42.5 && car.x < 92 && Math.cos(car.theta) < -0.4) || (car.y > 48.6 && car.x < 86 && car.x > 60)) startParking();
      break;
    case 'parking': updateParking(dt); break;
    case 'accel': updateAccel(); break;
    case 'sudden': updateSudden(dt); break;
    case 'finish': updateFinish(); break;
  }
}

/* ── 연습 모드 ── */
export function updateFree(dt) {
  const b = Z.bay;
  if (!S.parkFree) S.parkFree = { entered: false, confirmed: false };
  const p = S.parkFree;
  if (!p.entered && bayInside(0.12)) { p.entered = true; hooks.feed('주차면 진입 — 확인선까지 후진', 'good'); }
  if (p.entered && !p.confirmed && rearY() >= b.confirm - 0.25) {
    p.confirmed = true; hooks.feed('확인되었습니다 — P 기어 + 사이드브레이크', 'good'); hooks.chime(); hooks.setBayConfirm(true);
  }
  if (p.entered && car.y < b.y1 - 1.2) { S.parkFree = { entered: false, confirmed: false }; hooks.setBayConfirm(false); }
}

/* ── 공통 감시 (차선 접촉 · 이탈 · 시동 · RPM · 과속 · 깜빡이) ── */
export function commonCheck(dt) {
  // 깜빡이 · 비상등 점멸
  S.blinkT += dt;
  if (S.blinkT > 0.42) {
    S.blinkT = 0; S.blink = 1 - S.blink;
    if (car.hazard || car.signal !== 'none') hooks.tick();
  }
  if (S.mode !== 'exam' || S.ended) {
    // 연습 모드: 코스 밖 경고만
    if (!inPavement(car.x, car.y)) {
      S.offroad += dt;
      if (S.offroad > 1.2 && S.clock - S.lastOff > 4) { S.lastOff = S.clock; hooks.toast('코스 밖입니다 — 도로로 복귀하세요', 'warn'); }
    } else S.offroad = Math.max(0, S.offroad - dt * 2);
    if (car.x < -10 || car.x > 116 || car.y < -10 || car.y > 68) jumpTo('start');
    return;
  }
  // 바퀴가 차도 밖(연석·차선) 접촉
  if (S.phase !== 'prep' && S.phase !== 'device') {
    const wheels = wheelPositions();
    const off = wheels.some(([wx, wy]) => !onRoadSurface(wx, wy));
    if (off) S.lineT += dt; else S.lineT = Math.max(0, S.lineT - dt * 3);
    if (S.lineCd > 0) S.lineCd -= dt;
    if (S.lineT > 0.2 && S.lineCd <= 0) {
      S.lineCd = 4.0; S.lineT = 0;
      deduct(15, '차선 접촉·탈선 (바퀴가 도로 경계를 벗어남)');
    }
  }
  if (!inPavement(car.x, car.y)) {
    S.offroad += dt;
    if (S.offroad > 1.2) { fail('코스 이탈'); return; }
  } else S.offroad = Math.max(0, S.offroad - dt * 2);
  if (car.x < -8 || car.x > 114 || car.y < -8 || car.y > 66) { fail('코스 이탈'); return; }

  // 주행 중 시동 꺼짐
  if (!car.engine && Math.abs(car.v) > 0.6) {
    if (S.engCd <= 0) { S.engCd = 3; deduct(5, '주행 중 시동 꺼짐'); }
  }
  if (S.engCd > 0) S.engCd -= dt;

  // 4,000 RPM 초과
  if (car.engine && car.rpm > 4000) {
    if (S.rpmCd <= 0) { S.rpmCd = 3; deduct(5, '엔진 4,000RPM 초과'); }
  }
  if (S.rpmCd > 0) S.rpmCd -= dt;

  // 제한속도(20km/h) 초과 — 가속코스 제외, 20km/h 초과할 때마다 -3
  const kmh = Math.abs(car.v) * KMH;
  if (S.phase === 'accel' || S.phase === 'parking' || S.phase === 'prep' || S.phase === 'device') {
    S.speedStep = kmh < 38 ? 0 : Math.floor((kmh - 20) / 20);
  } else {
    const step = kmh < 40 ? 0 : Math.floor((kmh - 20) / 20);
    if (step > S.speedStep) {
      const n = step - S.speedStep;
      S.speedStep = step;
      deduct(3 * n, '제한속도 20km/h 초과 주행 (' + Math.round(kmh) + 'km/h)');
    } else if (kmh < 38) S.speedStep = 0;
  }
}

/* ── 결과 ── */
export function endExam() {
  if (S.ended) return;
  S.ended = true; S.running = false;
  IN.keyThr = IN.keyBrk = false; IN.thr = IN.brk = 0;
  const score = Math.max(0, Math.round(S.score));
  const pass = !S.failed && score >= 80;
  S.result = { score, pass, failed: S.failed, reason: S.failReason, time: S.clock, topV: S.topV, deds: S.deds.slice() };
  hooks.result(S.result);
  hooks.chime();
  hooks.say(pass ? '합격입니다. ' + score + '점.' : S.failed ? '실격입니다. ' + S.failReason : '불합격입니다. ' + score + '점.');
}

/* ── 연습 모드 순간 이동 ── */
export const JUMPS = {
  start: { x: 11.5, y: 18, theta: 0, label: '출발' },
  slope: { x: 26, y: 18, theta: 0, label: '경사로' },
  cross1: { x: 43.5, y: 18, theta: 0, label: '교차로' },
  parking: { x: 79.5, y: 46, theta: Math.PI, label: '직각주차' },
  cross2: { x: 62.5, y: 46, theta: Math.PI, label: '교차로2' },
  accel: { x: 45.5, y: 46, theta: Math.PI, label: '가속코스' },
  finish: { x: 4, y: 40, theta: -Math.PI / 2, label: '종료' }
};
export function jumpTo(key) {
  const j = JUMPS[key]; if (!j) return;
  car.x = j.x; car.y = j.y; car.theta = j.theta; car.v = 0; car.steer = 0;
  car.gear = 'D'; car.park = false; car.engine = true; car.belt = true;
  car.signal = 'none'; car.hazard = false;
  S.prevX = car.x; S.prevY = car.y; S.prevFrontX = car.x + Math.cos(car.theta) * CAR.L / 2;
  S.parkFree = { entered: false, confirmed: false };
  hooks.setBayConfirm(false);
  hooks.chime();
  hooks.feed(j.label + ' 구간으로 이동', 'info');
  hooks.caption(j.label + ' 구간입니다. 연습해 보세요.');
}
