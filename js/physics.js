/* ─────────────────────────────────────────────────────────────
   physics.js — 입력 · 차량 물리(자전거 모델 + 아커만 조향) · 경사로 자세(pitch/roll) · RPM
   ───────────────────────────────────────────────────────────── */
import { CAR, ROAD_HALF, Z, RAMP, roadHeight, roadGradeAlong, clamp, approach, D2R, KMH } from './config.js';
import { GP } from './gamepad.js';

export const IN = {
  keyThr: false, keyBrk: false, keySteer: 0, steerKey: 0,
  touchThr: false, touchBrk: false, touchSteer: 0, touchActive: false,
  thr: 0, brk: 0, steer: 0, padActive: false
};

export const car = {
  x: 11.5, y: 18, yUp: 0, theta: 0, v: 0, steer: 0,
  pitch: 0, roll: 0,
  gear: 'P', engine: false, park: true, belt: false,
  lights: 'off', high: false, wiper: false, wiperPhase: 0,
  signal: 'none', hazard: false,
  thr: 0, brk: 0, brakeOn: false, reversing: false, wheelSpin: 0,
  rpm: 0, odo: 0, distance: 0
};

export function resetCar() {
  Object.assign(car, {
    x: 11.5, y: 18, yUp: 0, theta: 0, v: 0, steer: 0, pitch: 0, roll: 0,
    gear: 'P', engine: false, park: true, belt: false,
    lights: 'off', high: false, wiper: false, wiperPhase: 0,
    signal: 'none', hazard: false, thr: 0, brk: 0, brakeOn: false, reversing: false, rpm: 0, distance: 0
  });
  IN.thr = 0; IN.brk = 0; IN.steer = 0; IN.steerKey = 0; IN.keyThr = false; IN.keyBrk = false; IN.keySteer = 0;
}

export function inRampZone(x, y) {
  return x > RAMP.x0 && x < RAMP.x3 && Math.abs(y - 18) < ROAD_HALF + 0.4;
}

export function carCorners(c = car) {
  const cth = Math.cos(c.theta), sth = Math.sin(c.theta);
  const hl = CAR.L / 2, hw = CAR.W / 2;
  return [[hl, hw], [hl, -hw], [-hl, -hw], [-hl, hw]].map(([fx, fy]) => [c.x + fx * cth - fy * sth, c.y + fx * sth + fy * cth]);
}
export function wheelPositions(c = car) {
  const cth = Math.cos(c.theta), sth = Math.sin(c.theta);
  const hb = CAR.WB / 2, ht = CAR.TRACK / 2;
  return [[hb, -ht], [hb, ht], [-hb, -ht], [-hb, ht]].map(([fx, fz]) => [c.x + fx * cth - fz * sth, c.y + fx * sth + fz * cth]);
}
export function frontBumper(c = car) { return [c.x + Math.cos(c.theta) * CAR.L / 2, c.y + Math.sin(c.theta) * CAR.L / 2]; }
export function rearCenter(c = car) { return [c.x - Math.cos(c.theta) * CAR.L / 2, c.y - Math.sin(c.theta) * CAR.L / 2]; }

export function updateInput(dt) {
  const padOn = GP.connected && GP.prefs.enabled;
  const thrTarget = Math.max(IN.keyThr ? 1 : 0, IN.touchThr ? 1 : 0, padOn ? GP.state.thr : 0);
  const brkTarget = Math.max(IN.keyBrk ? 1 : 0, IN.touchBrk ? 1 : 0, padOn ? GP.state.brk : 0);
  IN.thr = approach(IN.thr, thrTarget, dt * (thrTarget > IN.thr ? 6 : 10));
  IN.brk = approach(IN.brk, brkTarget, dt * (brkTarget > IN.brk ? 8 : 12));

  const kt = IN.keySteer;
  IN.steerKey = approach(IN.steerKey, kt, dt * (kt !== 0 ? 3.0 : 4.6));
  let s = IN.steerKey;
  IN.padActive = false;
  if (padOn && Math.abs(GP.state.steer) > 0.02) { s = GP.state.steer; IN.padActive = true; }
  else if (IN.touchActive) { s = IN.touchSteer; }
  IN.steer = clamp(s, -1, 1);
}

export function physics(dt) {
  const target = clamp(IN.steer, -1, 1) * CAR.MAX_WHEEL;
  const returning = Math.abs(target) < Math.abs(car.steer) - 1 || Math.sign(target) !== Math.sign(car.steer);
  if (IN.padActive || IN.touchActive) car.steer = approach(car.steer, target, 1600 * dt);
  else car.steer = approach(car.steer, target, (returning ? 480 : 640) * dt);
  const delta = (car.steer / CAR.MAX_WHEEL) * CAR.MAX_ROAD * D2R;

  car.thr = IN.thr; car.brk = IN.brk;
  const kmh = Math.abs(car.v) * KMH;
  let a = 0;
  const engineOn = car.engine && (car.gear === 'D' || car.gear === 'R') && !car.park;

  if (engineOn && car.gear === 'D') a += IN.thr * (1.05 + 1.65 * clamp(kmh / 30, 0, 1));
  if (engineOn && car.gear === 'R') a -= IN.thr * (0.85 + 0.9 * clamp(kmh / 12, 0, 1));

  // 자동변속기 크리프
  const coasting = IN.thr < 0.02;
  if (coasting && engineOn && car.gear === 'D') a += 0.42 * clamp(1 - car.v / 1.7, 0, 1);
  if (coasting && engineOn && car.gear === 'R') a -= 0.4 * clamp(1 + car.v / 1.1, 0, 1);

  // 경사로 중력 (실제 3D 노면 높이 함수의 기울기에서 계산)
  const grade = roadGradeAlong(car.x, car.y, car.theta);
  const sinPitch = grade / Math.sqrt(1 + grade * grade);
  a -= 9.81 * sinPitch;

  const vBefore = car.v;
  const rr = coasting && (car.gear === 'N' || !car.engine) ? 0.16 : 0.1;
  if (vBefore > 0.03) a -= rr; else if (vBefore < -0.03) a += rr;
  a -= 0.0035 * car.v * Math.abs(car.v);

  car.v += a * dt;

  if (IN.brk > 0.01) {
    const d = IN.brk * 6.4 * dt;
    if (car.v > 0) car.v = Math.max(0, car.v - d);
    else if (car.v < 0) car.v = Math.min(0, car.v + d);
  }
  if (car.park || car.gear === 'P') {
    car.v = approach(car.v, 0, 14 * dt);
    if (Math.abs(car.v) < 0.02) car.v = 0;
  }
  car.v = clamp(car.v, -4.6, 16.6);
  car.brakeOn = IN.brk > 0.06 || car.park || (car.gear === 'P');
  car.reversing = car.v < -0.15 || (car.gear === 'R' && Math.abs(car.v) <= 0.15);

  if (Math.abs(car.v) > 0.003) {
    const omega = (car.v / CAR.WB) * Math.tan(delta);
    car.theta += omega * dt;
    car.x += car.v * Math.cos(car.theta) * dt;
    car.y += car.v * Math.sin(car.theta) * dt;
    car.wheelSpin += car.v * dt * 2.2;
    car.distance += Math.abs(car.v) * dt;
  }
  if (car.theta > Math.PI) car.theta -= Math.PI * 2;
  if (car.theta < -Math.PI) car.theta += Math.PI * 2;

  // 경사로 자세: 앞·뒤·좌·우 바퀴 접지 높이로 pitch/roll 계산
  const cth = Math.cos(car.theta), sth = Math.sin(car.theta), hb = CAR.WB / 2, ht = CAR.TRACK / 2;
  const hFL = roadHeight(car.x + cth * hb - sth * ht, car.y + sth * hb + cth * ht);
  const hFR = roadHeight(car.x + cth * hb + sth * ht, car.y + sth * hb - cth * ht);
  const hRL = roadHeight(car.x - cth * hb - sth * ht, car.y - sth * hb + cth * ht);
  const hRR = roadHeight(car.x - cth * hb + sth * ht, car.y - sth * hb - cth * ht);
  const hF = (hFL + hFR) / 2, hR = (hRL + hRR) / 2, hLt = (hFL + hRL) / 2, hRt = (hFR + hRR) / 2;
  const targetPitch = Math.atan2(hF - hR, CAR.WB);
  const targetRoll = -Math.atan2(hRt - hLt, CAR.TRACK);
  const k = 1 - Math.pow(0.0001, dt);
  car.pitch += (targetPitch - car.pitch) * k;
  car.roll += (targetRoll - car.roll) * k;
  car.yUp += ((hFL + hFR + hRL + hRR) / 4 - car.yUp) * k;

  // 엔진 회전수(RPM) 모델
  let rpmT = 0;
  if (car.engine) {
    if (car.gear === 'P' || car.gear === 'N' || car.park) rpmT = 820 + IN.thr * 3100;
    else rpmT = 900 + kmh * 92 + IN.thr * 1250 * clamp(1 - kmh / 32, 0, 1);
    if (car.gear === 'R') rpmT += 150;
  }
  car.rpm += (rpmT - car.rpm) * Math.min(1, dt * 7);

  if (car.wiper) car.wiperPhase += dt * 5.4;
}
