/* ─────────────────────────────────────────────────────────────
   vehicle.js — 3D 세단(외형 + 실내) · 룸/사이드 미러 · 후방카메라 · 계기판
   로컬 좌표: +X 앞, +Y 위, +Z 오른쪽   (치수 단위 m, 지면 y=0)
   ───────────────────────────────────────────────────────────── */
import * as THREE from 'three';
import { CAR } from './config.js';
import * as TX from './textures.js';

const WHEEL_R = CAR.WHEEL_R;

/* ── 로프트(단면을 X축으로 이어 붙인 매끈한 차체) ───────────── */
function loftGeometry(stations, segs = 20, exp = 3.2) {
  const pos = [], idx = [], groups = [];
  const n = segs;
  stations.forEach((st) => {
    const yc = (st.yb + st.yt) / 2, hh = (st.yt - st.yb) / 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      const z = st.w * Math.sign(c) * Math.pow(Math.abs(c), 2 / exp);
      const y = yc + hh * Math.sign(s) * Math.pow(Math.abs(s), 2 / exp);
      pos.push(st.x, y, z);
    }
  });
  for (let i = 0; i < stations.length - 1; i++) {
    const start = idx.length;
    for (let j = 0; j < n; j++) {
      const a = i * n + j, b = i * n + (j + 1) % n, c = (i + 1) * n + j, d = (i + 1) * n + (j + 1) % n;
      idx.push(a, c, b, b, c, d);
    }
    groups.push({ start, count: idx.length - start, mat: stations[i].mat || 0 });
  }
  // 뒤쪽 캡 (첫 단면, 법선 -X)
  {
    const st = stations[0], ci = pos.length / 3;
    pos.push(st.x, (st.yb + st.yt) / 2, 0);
    const start = idx.length;
    for (let j = 0; j < n; j++) idx.push(ci, j, (j + 1) % n);
    groups.push({ start, count: idx.length - start, mat: st.mat || 0 });
  }
  // 앞쪽 캡 (마지막 단면, 법선 +X)
  {
    const k = stations.length - 1, st = stations[k], ci = pos.length / 3, base = k * n;
    pos.push(st.x, (st.yb + st.yt) / 2, 0);
    const start = idx.length;
    for (let j = 0; j < n; j++) idx.push(ci, base + (j + 1) % n, base + j);
    groups.push({ start, count: idx.length - start, mat: st.mat || 0 });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  groups.forEach((g) => geo.addGroup(g.start, g.count, g.mat));
  geo.computeVertexNormals();
  return geo;
}

/* ── 5스포크 휠면 캔버스 ─────────────────────────────────── */
function wheelFaceCanvas() {
  const S = 256, c = TX.makeCanvas(S, S), g = c.getContext('2d');
  g.fillStyle = '#0e1012'; g.beginPath(); g.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#1b1e21'; g.lineWidth = S * 0.09; g.beginPath(); g.arc(S / 2, S / 2, S * 0.44, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = '#C9CED4'; g.lineWidth = S * 0.045; g.beginPath(); g.arc(S / 2, S / 2, S * 0.345, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#D3D8DD';
  for (let k = 0; k < 5; k++) {
    g.save(); g.translate(S / 2, S / 2); g.rotate((k / 5) * Math.PI * 2);
    g.beginPath();
    g.moveTo(-S * 0.05, -S * 0.05); g.lineTo(-S * 0.085, -S * 0.33); g.lineTo(S * 0.085, -S * 0.33); g.lineTo(S * 0.05, -S * 0.05);
    g.closePath(); g.fill(); g.restore();
  }
  g.fillStyle = '#AEB5BC'; g.beginPath(); g.arc(S / 2, S / 2, S * 0.115, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#6E757C'; g.beginPath(); g.arc(S / 2, S / 2, S * 0.05, 0, Math.PI * 2); g.fill();
  return c;
}

function plateCanvas(text) {
  const c = TX.makeCanvas(256, 64), g = c.getContext('2d');
  g.fillStyle = '#F2F3F0'; g.fillRect(0, 0, 256, 64);
  g.strokeStyle = '#202327'; g.lineWidth = 4; g.strokeRect(3, 3, 250, 58);
  g.fillStyle = '#17191C'; g.font = '800 44px "Malgun Gothic","Apple SD Gothic Neo",sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 35);
  return c;
}

/* 센터 디스플레이(내비/라디오) 캔버스 */
function centerDisplayCanvas() {
  const W = 256, H = 160, c = TX.makeCanvas(W, H), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#0d1a2a'); gr.addColorStop(1, '#060b12');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(90,169,255,.5)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(20, 120); g.lineTo(80, 92); g.lineTo(120, 104); g.lineTo(170, 62); g.lineTo(228, 74); g.stroke();
  g.fillStyle = '#5AA9FF'; g.beginPath(); g.arc(170, 62, 5, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#E6EEF6'; g.font = '700 16px "Malgun Gothic",sans-serif'; g.fillText('FM 95.7 MHz', 16, 28);
  g.fillStyle = 'rgba(230,238,246,.65)'; g.font = '600 13px "Malgun Gothic",sans-serif'; g.fillText('아산 · 18:45', 16, 150);
  return c;
}

export function buildVehicle(scene) {
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  root.name = 'vehicle';
  scene.add(root);

  const paintMat = new THREE.MeshStandardMaterial({ color: 0xE9ECEF, metalness: 0.5, roughness: 0.26 });
  const glassTint = new THREE.MeshStandardMaterial({ color: 0x25394A, metalness: 0.75, roughness: 0.06, transparent: true, opacity: 0.86, envMapIntensity: 1.8 });
  const glassClear = new THREE.MeshStandardMaterial({ color: 0x1B2833, metalness: 0.9, roughness: 0.05, transparent: true, opacity: 0.14, depthWrite: false });
  const blackTrim = new THREE.MeshStandardMaterial({ color: 0x14171A, roughness: 0.78, metalness: 0.08 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x15171A, roughness: 0.92 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xC8CDD2, roughness: 0.25, metalness: 0.9 });
  const interiorDark = new THREE.MeshStandardMaterial({ color: 0x23282E, roughness: 0.96, emissive: 0x16191d, emissiveIntensity: 0.7 });   // 소프트터치 대시보드
  const interiorMid = new THREE.MeshStandardMaterial({ color: 0x2F353C, roughness: 0.92, emissive: 0x1a1e23, emissiveIntensity: 0.7 });    // 몰딩
  const fabric = new THREE.MeshStandardMaterial({ color: 0x2C3037, roughness: 1, emissive: 0x16181c, emissiveIntensity: 0.6 });
  const pianoBlack = new THREE.MeshStandardMaterial({ color: 0x090B0D, roughness: 0.16, metalness: 0.45 });
  const silverTrim = new THREE.MeshStandardMaterial({ color: 0x9AA1A8, roughness: 0.32, metalness: 0.85 });

  /* ═══════════ 외형 ═══════════ */
  const ext = new THREE.Group();
  root.add(ext);

  // 하부 차체 (뒤 범퍼 → 앞 범퍼). 끝 단면은 캡면 -> 램프·번호판을 정면에 붙인다
  const REAR_X = -2.26, FRONT_X = 2.26;
  const hullStations = [
    { x: REAR_X, yb: 0.45, yt: 0.88, w: 0.70 },
    { x: -2.16, yb: 0.33, yt: 0.96, w: 0.86 },
    { x: -1.70, yb: 0.25, yt: 1.01, w: 0.915 },
    { x: -1.20, yb: 0.23, yt: 1.00, w: 0.915 },
    { x: -0.30, yb: 0.23, yt: 0.985, w: 0.915 },
    { x: 0.45, yb: 0.23, yt: 0.985, w: 0.91 },
    { x: 1.04, yb: 0.25, yt: 0.975, w: 0.90 },
    { x: 1.30, yb: 0.26, yt: 0.965, w: 0.895 },
    { x: 1.75, yb: 0.30, yt: 0.94, w: 0.86 },
    { x: 2.10, yb: 0.36, yt: 0.865, w: 0.79 },
    { x: FRONT_X, yb: 0.44, yt: 0.80, w: 0.66 }
  ];
  const hull = new THREE.Mesh(loftGeometry(hullStations, 22, 3.4), paintMat);
  hull.castShadow = true; hull.receiveShadow = true;
  ext.add(hull);

  // 1인칭 운전석 전용: 보닛 윗면 (운전석에서 hull 본체를 숨기고 보닛만 보여 준다)
  const hoodCockpit = (() => {
    const hs = [
      [0.99, 0.972, 0.90], [1.04, 0.975, 0.90], [1.17, 0.971, 0.897], [1.30, 0.965, 0.895],
      [1.52, 0.953, 0.878], [1.75, 0.94, 0.86], [1.95, 0.91, 0.827], [2.10, 0.865, 0.79], [2.20, 0.835, 0.73], [2.26, 0.80, 0.66]
    ];
    const cols = 18, rows = hs.length, pos = [], idx = [];
    for (let i = 0; i < rows; i++) {
      const [x, yt, w] = hs[i];
      const yb = yt - 0.34, yc = (yb + yt) / 2, hh = (yt - yb) / 2;
      for (let j = 0; j < cols; j++) {
        const a = 0.12 + (Math.PI - 0.24) * (j / (cols - 1));
        const c = Math.cos(a), s = Math.sin(a);
        const z = w * Math.sign(c) * Math.pow(Math.abs(c), 2 / 3.4);
        const y = yc + hh * Math.pow(s, 2 / 3.4);
        pos.push(x, y, z);
      }
    }
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j, b = a + 1, c = a + cols, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, paintMat);
    m.visible = false; m.castShadow = false; m.receiveShadow = true;
    return m;
  })();
  ext.add(hoodCockpit);

  // 캐빈(유리) — 앞유리 구간은 거의 투명
  const cabinStations = [
    { x: -1.62, yb: 0.98, yt: 1.02, w: 0.80, mat: 0 },
    { x: -1.08, yb: 0.97, yt: 1.36, w: 0.78, mat: 0 },
    { x: -0.72, yb: 0.96, yt: 1.432, w: 0.775, mat: 0 },
    { x: 0.10, yb: 0.95, yt: 1.44, w: 0.775, mat: 0 },
    { x: 0.42, yb: 0.94, yt: 1.41, w: 0.785, mat: 1 },
    { x: 1.04, yb: 0.91, yt: 0.995, w: 0.835, mat: 1 }
  ];
  const cabin = new THREE.Mesh(loftGeometry(cabinStations, 20, 4.2), [glassTint, glassClear]);
  cabin.castShadow = true;
  ext.add(cabin);

  // 루프 판넬 (캐빈 윗면에 끼워 넣어 틈이 없다)
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.20, 0.05, 1.50), paintMat);
  roof.position.set(-0.19, 1.442, 0); roof.castShadow = true;
  ext.add(roof);
  // 앞유리 상단 헤더(프레임)
  const header = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, 1.56), paintMat);
  header.position.set(0.415, 1.405, 0); header.castShadow = true; ext.add(header);
  // A필러 · C필러 (헤더 ↔ 대시보드 양 끝, 루프 ↔ 트렁크 연결)
  function strut(x1, y1, z1, x2, y2, z2, thick) {
    const len = Math.hypot(x2 - x1, y2 - y1, z2 - z1);
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, thick, thick), paintMat);
    m.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    const dir = new THREE.Vector3(x2 - x1, y2 - y1, z2 - z1).normalize();
    m.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
    m.castShadow = true;
    ext.add(m);
    return m;
  }
  [-1, 1].forEach((s) => {
    strut(1.03, 0.955, s * 0.835, 0.43, 1.4, s * 0.76, 0.07);     // A필러
    strut(-1.60, 1.0, s * 0.815, -1.05, 1.375, s * 0.75, 0.105);    // C필러
    // 윈도우 벨트라인 트림
    const trim = new THREE.Mesh(new THREE.BoxGeometry(2.56, 0.028, 0.03), blackTrim);
    trim.position.set(-0.30, 0.985, s * 0.87); ext.add(trim);
    // 도어 벨트라인 몰딩
    const sideTrim = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.025, 0.03), chrome);
    sideTrim.position.set(-0.1, 0.955, s * 0.915); ext.add(sideTrim);
    // 사이드 스커트
    const sk = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.06, 0.035), blackTrim);
    sk.position.set(0, 0.25, s * 0.905); ext.add(sk);
  });
  // 도어 손잡이
  [[0.20, 1], [0.20, -1], [-0.80, 1], [-0.80, -1]].forEach(([x, s]) => {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.032, 0.028), chrome);
    h.position.set(x, 0.855, s * 0.918); ext.add(h);
  });
  // 샤크핀 안테나
  {
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.15, 4), paintMat);
    fin.position.set(-0.98, 1.50, 0); fin.scale.set(1.8, 1, 0.5); ext.add(fin);
  }
  // 앞·뒤 범퍼 하단 립
  {
    const lipF = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.07, 1.12), blackTrim);
    lipF.position.set(2.21, 0.42, 0); ext.add(lipF);
    const lipR = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.07, 1.12), blackTrim);
    lipR.position.set(-2.21, 0.43, 0); ext.add(lipR);
    const diffR = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.085, 1.30), blackTrim);
    diffR.position.set(-2.24, 0.475, 0); ext.add(diffR);
    const diffF = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.075, 1.18), blackTrim);
    diffF.position.set(2.235, 0.46, 0); ext.add(diffF);
  }

  /* ── 램프 (발광 재질) — 차체 끝 단면(캡)에 밀착 ── */
  const lampMat = (col, em, inten = 0.1, rough = 0.25) => new THREE.MeshStandardMaterial({ color: col, emissive: em, emissiveIntensity: inten, roughness: rough, metalness: 0.2 });
  const headMat = lampMat(0xE8ECEF, 0xFFF4D6, 0.25, 0.15);
  const tailMat = lampMat(0xB01818, 0xFF1E1E, 0.35, 0.25);
  const sigMatF = [lampMat(0xB36A10, 0xFFA61E, 0.08), lampMat(0xB36A10, 0xFFA61E, 0.08)];
  const sigMatR = [lampMat(0xB01818, 0xFF7A1E, 0.08), lampMat(0xB01818, 0xFF7A1E, 0.08)];
  const revMat = lampMat(0xD8DCDE, 0xFFFFFF, 0.05, 0.2);

  [-1, 1].forEach((s) => {
    const idx = s < 0 ? 0 : 1;
    // 헤드램프 (앞 캡 y 0.64~0.74, z 0.28~0.60)
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.105, 0.32), headMat);
    hl.position.set(FRONT_X + 0.005, 0.70, s * 0.44); ext.add(hl);
    const drl = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.022, 0.30), headMat);
    drl.position.set(FRONT_X + 0.01, 0.775, s * 0.44); ext.add(drl);
    // 앞 방향지시등 (범프 아래 모서리)
    const sf = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.055, 0.14), sigMatF[idx]);
    sf.position.set(FRONT_X + 0.008, 0.57, s * 0.50); ext.add(sf);
    // 테일램프 (뒤 캡 y 0.76~0.86, z 0.26~0.64)
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.10, 0.36), tailMat);
    tl.position.set(REAR_X - 0.004, 0.815, s * 0.45); ext.add(tl);
    // 뒤 방향지시등 (테일램프 바깥쪽)
    const sr = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.085, 0.115), sigMatR[idx]);
    sr.position.set(REAR_X - 0.016, 0.815, s * 0.545); ext.add(sr);
    // 후진등
    const rv = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.048, 0.13), revMat);
    rv.position.set(REAR_X - 0.006, 0.705, s * 0.32); ext.add(rv);
    // 후면 반사판 (범퍼 하단)
    const refl = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.16), tailMat);
    refl.position.set(REAR_X - 0.006, 0.53, s * 0.52); ext.add(refl);
  });
  // 그릴 · 프론트 엠블럼 · 번호판
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.10, 0.46), blackTrim);
  grille.position.set(FRONT_X + 0.005, 0.675, 0); ext.add(grille);
  const grilleBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 0.46), chrome);
  grilleBar.position.set(FRONT_X + 0.008, 0.735, 0); ext.add(grilleBar);
  const grilleLow = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.52), blackTrim);
  grilleLow.position.set(FRONT_X + 0.004, 0.55, 0); ext.add(grilleLow);
  const plateTex = TX.canvasTexture(plateCanvas('12가 3456'), { aniso: 8 });
  const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.6 });
  const plateF = new THREE.Mesh(new THREE.PlaneGeometry(0.50, 0.115), plateMat);
  plateF.rotation.y = Math.PI / 2; plateF.position.set(FRONT_X + 0.03, 0.60, 0); ext.add(plateF);
  const plateR = new THREE.Mesh(new THREE.PlaneGeometry(0.50, 0.115), plateMat);
  plateR.rotation.y = -Math.PI / 2; plateR.position.set(REAR_X - 0.028, 0.56, 0); ext.add(plateR);
  // 하이마운트 스톱램프 (뒷유리 상단)
  const chmslMat = lampMat(0xB01818, 0xFF1E1E, 0.08, 0.3);
  const chmsl = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.36), chmslMat);
  chmsl.position.set(-0.97, 1.385, 0); ext.add(chmsl);

  /* ── 바퀴 4개 ── */
  const wheelFaceTex = TX.canvasTexture(wheelFaceCanvas(), { aniso: 8 });
  wheelFaceTex.wrapS = wheelFaceTex.wrapT = THREE.ClampToEdgeWrapping;
  const tireGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.225, 26); tireGeo.rotateX(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.205, 0.205, 0.232, 22); rimGeo.rotateX(Math.PI / 2);
  const rimSideMat = new THREE.MeshStandardMaterial({ color: 0xB8BEC4, roughness: 0.35, metalness: 0.8 });
  const rimCapMat = new THREE.MeshStandardMaterial({ map: wheelFaceTex, roughness: 0.4, metalness: 0.55 });
  const wheels = {};
  const wheelDefs = { fl: [1.33, -0.775, true], fr: [1.33, 0.775, true], rl: [-1.33, -0.775, false], rr: [-1.33, 0.775, false] };
  Object.entries(wheelDefs).forEach(([k, [wx, wz, front]]) => {
    const pivot = new THREE.Group();
    pivot.position.set(wx, WHEEL_R, wz);
    const steerG = new THREE.Group();
    const spinG = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, rubber); tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, [rimSideMat, rimCapMat, rimCapMat]); rim.castShadow = true;
    spinG.add(tire, rim);
    steerG.add(spinG); pivot.add(steerG); root.add(pivot);
    wheels[k] = { pivot, steerG, spinG, front };
  });

  /* ── 사이드미러 (무광 블랙 하우징 + 도어 암 연결) ── */
  [-1, 1].forEach((s) => {
    // 도어에 붙는 트라이앵글 가니쉬 + 암
    const garnish = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.03), blackTrim);
    garnish.position.set(0.63, 1.0, s * 0.905); ext.add(garnish);
    const armM = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.045, 0.13), blackTrim);
    armM.position.set(0.60, 1.005, s * 0.93); ext.add(armM);
    const hg = new THREE.Group();
    hg.position.set(0.575, 1.035, s * 0.975);
    hg.rotation.y = s * -0.30;
    const shell = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.105, 0.08), blackTrim);
    shell.castShadow = true; hg.add(shell);
    // 위쪽 하이라이트 캡
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.014, 0.085), paintMat);
    cap.position.y = 0.056; hg.add(cap);
    root.add(hg);
  });

  /* ═══════════ 실내 ═══════════ */
  const interior = new THREE.Group();
  root.add(interior);

  // 실내 커버(하부 차체 윗면을 가려 실내 바닥으로) — 클러스터 시선을 가리지 않게 x≤0.0까지만
  const cabinCover = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.06, 1.66), interiorDark);
  cabinCover.position.set(-0.79, 0.90, 0); interior.add(cabinCover);
  // 도어 트림 (좌/우)
  [-1, 1].forEach((s) => {
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.30, 0.045), interiorMid);
    door.position.set(-0.22, 0.86, s * 0.855); interior.add(door);
    const armrest = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.055, 0.07), interiorDark);
    armrest.position.set(-0.28, 0.93, s * 0.82); interior.add(armrest);
    const doorTrim = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.018, 0.02), silverTrim);
    doorTrim.position.set(-0.22, 0.965, s * 0.832); interior.add(doorTrim);
  });

  // 대시보드 본체 (앞면 x=0.42, 윗면 y=0.93 — 보닛이 훤히 보이도록 낮게)
  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.38, 1.68), interiorDark);
  dash.position.set(0.72, 0.74, 0); dash.castShadow = true; interior.add(dash);
  const dashTop = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.035, 1.68), interiorMid);
  dashTop.position.set(0.72, 0.9275, 0); interior.add(dashTop);
  // 운전석 앞 발판 상판 (아래쪽 시야 막김 방지)
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.30, 1.66), interiorDark);
  shelf.position.set(0.21, 0.35, 0); interior.add(shelf);
  // 대시보드 앞쪽 경사 패드 (조수석 쪽)
  const dashPad = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.022, 0.9), interiorDark);
  dashPad.position.set(0.78, 0.955, 0.36); dashPad.rotation.z = 0.05; interior.add(dashPad);
  // 실버 트림 스트립 · 송풍구
  const trimStrip = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.022, 1.56), silverTrim);
  trimStrip.position.set(0.412, 0.86, 0); interior.add(trimStrip);
  const trimStrip2 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.016, 0.9), silverTrim);
  trimStrip2.position.set(0.412, 0.78, 0.36); interior.add(trimStrip2);
  [-0.69, 0.44, 0.66].forEach((z) => {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.07, 0.17), pianoBlack);
    vent.position.set(0.41, 0.885, z); interior.add(vent);
    for (let k = 0; k < 2; k++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.008, 0.15), silverTrim);
      slat.position.set(0.394, 0.872 + k * 0.026, z); interior.add(slat);
    }
  });
  // 센터 스택 + 디스플레이
  const centerStack = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.34, 0.34), pianoBlack);
  centerStack.position.set(0.405, 0.70, 0.05); centerStack.rotation.z = -0.16; interior.add(centerStack);
  const dispCanvas = centerDisplayCanvas();
  const dispTex = new THREE.CanvasTexture(dispCanvas); dispTex.colorSpace = THREE.SRGBColorSpace;
  const disp = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.16), new THREE.MeshBasicMaterial({ map: dispTex, toneMapped: false }));
  disp.rotation.order = 'YXZ';
  disp.rotation.y = -Math.PI / 2; disp.rotation.x = 0.18;
  disp.position.set(0.355, 0.815, 0.05); interior.add(disp);
  // 센터 콘솔 터널 + 기어레버
  const tunnel = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.20, 0.24), interiorMid);
  tunnel.position.set(-0.12, 0.80, 0.0); interior.add(tunnel);
  const shifter = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 0.05), pianoBlack);
  shifter.position.set(0.04, 0.94, 0.0); interior.add(shifter);

  // 계기반 (디지털 클러스터) — 대시 앞쪽으로 돌적인 빈니클, 핸들 윗테·허브 사이로 100% 보인다
  const binnacle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.46), interiorDark);
  binnacle.position.set(0.38, 0.905, -0.37); interior.add(binnacle);
  const clusterCanvas = TX.makeCanvas(512, 208);
  const clusterTex = new THREE.CanvasTexture(clusterCanvas);
  clusterTex.colorSpace = THREE.SRGBColorSpace;
  clusterTex.anisotropy = 4;
  const clusterScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.30, 0.122), new THREE.MeshBasicMaterial({ map: clusterTex, toneMapped: false }));
  clusterScreen.rotation.order = 'YXZ';
  clusterScreen.rotation.y = -Math.PI / 2;
  clusterScreen.position.set(0.288, 0.905, -0.37);
  interior.add(clusterScreen);
  const hoodB = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.018, 0.54), interiorDark);
  hoodB.position.set(0.40, 1.02, -0.37); hoodB.rotation.z = 0.04; interior.add(hoodB);

  // 스티어링 휠 (±450° 회전)
  const steerMount = new THREE.Group();
  steerMount.position.set(0.10, 0.86, -0.37);
  const axisN = new THREE.Vector3(-Math.cos(0.42), Math.sin(0.42), 0).normalize();
  steerMount.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axisN);
  interior.add(steerMount);
  const steerSpin = new THREE.Group();
  steerMount.add(steerSpin);
  const wheelLeather = new THREE.MeshStandardMaterial({ color: 0x17191C, roughness: 0.85 });
  const RIM_R = 0.18;
  const rimW = new THREE.Mesh(new THREE.TorusGeometry(RIM_R, 0.019, 12, 44), wheelLeather);
  rimW.castShadow = true; steerSpin.add(rimW);
  const hubW = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.056, 0.04, 20), interiorMid);
  hubW.rotation.x = Math.PI / 2; steerSpin.add(hubW);
  const ringW = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.007, 8, 24), silverTrim);
  ringW.position.z = 0.022; steerSpin.add(ringW);
  const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.014, 16), blackTrim);
  horn.rotation.x = Math.PI / 2; horn.position.z = 0.028; steerSpin.add(horn);
  [[-1, 0], [1, 0], [0, -1]].forEach(([sx, sy]) => {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(sx ? 0.115 : 0.038, sx ? 0.038 : 0.115, 0.02), interiorMid);
    sp.position.set(sx * 0.095, sy * 0.095, -0.004);
    steerSpin.add(sp);
  });
  const markTop = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.024, 0.026), new THREE.MeshStandardMaterial({ color: 0xFF9A1E, emissive: 0xFF8A00, emissiveIntensity: 0.8 }));
  markTop.position.set(0, RIM_R, 0.012); steerSpin.add(markTop);
  const markHub = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.045, 0.018), new THREE.MeshStandardMaterial({ color: 0xFFB020, emissive: 0xFF9A00, emissiveIntensity: 0.6 }));
  markHub.position.set(0, 0.03, 0.034); steerSpin.add(markHub);
  // 컬럼 셰라우드
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.05, 0.30, 10), blackTrim);
  column.position.set(0.02, 0.80, -0.37); column.rotation.z = -1.15; interior.add(column);
  // 방향지시등 스토크
  const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 8), blackTrim);
  stalk.position.set(0.12, 0.86, -0.56); stalk.rotation.x = Math.PI / 2; interior.add(stalk);

  // 시트 (운전석 · 조수석) — 쿠션은 클러스터 시선을 가리지 않는 높이
  [-0.37, 0.37].forEach((z) => {
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.10, 0.48), fabric);
    cushion.position.set(-0.42, 0.95, z); interior.add(cushion);
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.38, 0.48), fabric);
    backrest.position.set(-0.76, 1.10, z); backrest.rotation.z = 0.18; interior.add(backrest);
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.15, 0.25), fabric);
    headrest.position.set(-0.86, 1.30, z); headrest.rotation.z = 0.18; interior.add(headrest);
  });
  // 헤드라이너 + 선바이저
  const headliner = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.02, 1.44), new THREE.MeshStandardMaterial({ color: 0x959BA1, roughness: 1, emissive: 0x56595d, emissiveIntensity: 0.62 }));
  headliner.position.set(-0.20, 1.405, 0); interior.add(headliner);
  // 트렁크 앞 실내 가림판 (릿유리 너머로 트렁크 속이 보이지 않도록)
  const parcel = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.03, 1.5), interiorDark);
  parcel.position.set(-1.42, 1.0, 0); interior.add(parcel);
  [-0.37, 0.37].forEach((z) => {
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.018, 0.34), new THREE.MeshStandardMaterial({ color: 0x888E94, roughness: 1, emissive: 0x4c4f53, emissiveIntensity: 0.62 }));
    visor.position.set(0.26, 1.395, z); visor.rotation.z = 0.12; interior.add(visor);
  });

  // 룸미러 (상단 중앙)
  const roomMirrorMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: true });
  const roomMirror = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.074), roomMirrorMat);
  roomMirror.rotation.y = -Math.PI / 2;
  roomMirror.position.set(0.232, 1.375, -0.13);
  interior.add(roomMirror);
  const rmHousing = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.092, 0.285), blackTrim);
  rmHousing.position.set(0.251, 1.375, -0.13); interior.add(rmHousing);
  const rmStem = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.075, 0.035), blackTrim);
  rmStem.position.set(0.27, 1.43, -0.13); rmStem.rotation.z = 0.35; interior.add(rmStem);

  // 사이드미러 유리 (렌더타깃이 비춘다)
  const sideMirrorMat = { left: new THREE.MeshBasicMaterial({ color: 0xffffff }), right: new THREE.MeshBasicMaterial({ color: 0xffffff }) };
  const sideMirrors = {};
  [-1, 1].forEach((s) => {
    const key = s < 0 ? 'left' : 'right';
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.175, 0.095), sideMirrorMat[key]);
    m.position.set(0.492, 1.035, s * 0.962);
    m.rotation.y = -Math.PI / 2 - s * 0.36;
    interior.add(m);
    sideMirrors[key] = m;
  });

  // 와이퍼 (앞유리 밖)
  const wiperGroup = new THREE.Group();
  root.add(wiperGroup);
  const wiperPivots = [];
  {
    const bx = new THREE.Vector3(0, 0, -1);
    const by = new THREE.Vector3(-0.832, 0.555, 0).normalize();
    const bz = new THREE.Vector3().crossVectors(bx, by).normalize();
    const basis = new THREE.Matrix4().makeBasis(bx, by, bz);
    const q = new THREE.Quaternion().setFromRotationMatrix(basis);
    [[-0.64, -0.95], [0.08, -0.95]].forEach(([z, rest]) => {
      const piv = new THREE.Group();
      piv.position.set(1.04, 1.0, z);
      piv.position.addScaledVector(bz, 0.02);
      piv.quaternion.copy(q);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.58, 0.02), blackTrim);
      arm.position.y = 0.29; piv.add(arm);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.48, 0.022), rubber);
      blade.position.set(0, 0.42, 0.012); piv.add(blade);
      piv.userData.rest = rest;
      wiperGroup.add(piv); wiperPivots.push(piv);
    });
  }

  /* ═══════════ 미러 · 후방 카메라 렌더타깃 ═══════════ */
  function makeRT(w, h) {
    const rt = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
    rt.texture.wrapS = THREE.RepeatWrapping;
    rt.texture.repeat.x = -1; rt.texture.offset.x = 1;
    rt.texture.generateMipmaps = false;
    return rt;
  }
  const roomRT = makeRT(320, 88);
  const leftRT = makeRT(224, 112);
  const rightRT = makeRT(224, 112);
  const rearRT = makeRT(480, 270);
  roomMirrorMat.map = roomRT.texture;
  sideMirrorMat.left.map = leftRT.texture;
  sideMirrorMat.right.map = rightRT.texture;
  [roomMirrorMat, sideMirrorMat.left, sideMirrorMat.right].forEach((m) => { m.needsUpdate = true; });

  const cams = {};
  function attachCam(key, rt, fov, pos, rotEuler) {
    const c = new THREE.PerspectiveCamera(fov, rt.width / rt.height, 0.08, 140);
    c.position.set(...pos);
    c.rotation.order = 'YXZ';
    c.rotation.set(rotEuler[0], rotEuler[1], rotEuler[2] || 0);
    root.add(c);
    cams[key] = { cam: c, rt };
  }
  attachCam('room', roomRT, 24, [0.02, 1.385, -0.13], [-0.075, Math.PI / 2, 0]);
  attachCam('left', leftRT, 36, [0.44, 1.04, -0.985], [-0.085, Math.PI / 2 - 0.2, 0]);
  attachCam('right', rightRT, 36, [0.44, 1.04, 0.985], [-0.085, Math.PI / 2 + 0.2, 0]);
  attachCam('rear', rearRT, 66, [-2.36, 0.80, 0.0], [-0.36, Math.PI / 2, 0]);

  /* ═══════════ 계기판 그리기 ═══════════ */
  const cg = clusterCanvas.getContext('2d');
  let clusterLast = '';
  function drawCluster(car, S) {
    const kmh = Math.round(Math.abs(car.v) * 3.6);
    const rpm = Math.round(car.rpm || 0);
    const blinkOn = S ? S.blink === 1 : false;
    const sigL = (car.signal === 'left' || car.hazard) && blinkOn;
    const sigR = (car.signal === 'right' || car.hazard) && blinkOn;
    const key = [kmh, car.gear, rpm, sigL, sigR, car.hazard, car.lights, car.high, car.belt, car.park, car.wiper, car.engine, car.reversing].join('|');
    if (key === clusterLast) return;
    clusterLast = key;
    const W = 512, H = 208;
    cg.clearRect(0, 0, W, H);
    const g0 = cg.createLinearGradient(0, 0, 0, H);
    g0.addColorStop(0, '#0a1016'); g0.addColorStop(1, '#04070a');
    cg.fillStyle = g0; cg.fillRect(0, 0, W, H);
    // RPM 바
    const segs = 24, rpmMax = 6000;
    for (let i = 0; i < segs; i++) {
      const frac = i / segs;
      const on = frac * rpmMax < rpm;
      const red = frac > 0.66;
      cg.fillStyle = on ? (red ? '#ff453a' : '#3ddc84') : 'rgba(255,255,255,.08)';
      const x = 16 + i * 20, h = 16 + frac * 22;
      cg.fillRect(x, 14 + (38 - h), 15, h);
    }
    cg.fillStyle = '#7f8b96'; cg.font = '600 15px Arial, sans-serif'; cg.textAlign = 'left'; cg.textBaseline = 'alphabetic';
    cg.fillText('RPM', 16, 70); cg.fillText('x1000', 58, 70);
    cg.fillStyle = rpm > 4000 ? '#ff453a' : '#cfd8e0';
    cg.font = '700 17px Arial, sans-serif'; cg.textAlign = 'right'; cg.fillText((rpm / 1000).toFixed(1), 496, 70);
    // 속도
    cg.fillStyle = '#f4f8fb'; cg.font = '800 96px "Barlow Condensed", Arial, sans-serif'; cg.textAlign = 'center'; cg.textBaseline = 'middle';
    cg.fillText(String(kmh).padStart(2, '0'), 196, 138);
    cg.fillStyle = '#8fa0af'; cg.font = '600 20px Arial, sans-serif'; cg.fillText('km/h', 196, 190);
    // 기어
    cg.fillStyle = car.gear === 'R' ? '#ffb020' : car.gear === 'D' ? '#3ddc84' : '#cfd8e0';
    cg.font = '800 74px Arial, sans-serif'; cg.textAlign = 'center';
    cg.fillText(car.gear, 330, 142);
    cg.font = '600 15px Arial, sans-serif'; cg.fillStyle = '#7f8b96'; cg.fillText('GEAR', 330, 190);
    // 램프 아이콘
    const lamp = (txt, x, y, on, col) => {
      cg.fillStyle = on ? col : 'rgba(255,255,255,.14)';
      cg.font = '800 26px Arial, sans-serif'; cg.textAlign = 'center'; cg.textBaseline = 'middle';
      cg.fillText(txt, x, y);
    };
    lamp('◀', 396, 112, sigL, '#3ddc84');
    lamp('▶', 468, 112, sigR, '#3ddc84');
    lamp('▲', 432, 152, car.hazard && blinkOn, '#ff453a');
    lamp('☀', 398, 152, car.lights !== 'off', car.high ? '#5aa9ff' : '#3ddc84');
    lamp('W', 464, 152, car.wiper, '#3ddc84');
    lamp('P', 396, 188, car.park, '#ff453a');
    lamp('B', 432, 188, !car.belt, '#ff453a');
    lamp('R', 468, 188, car.reversing, '#ffffff');
    clusterTex.needsUpdate = true;
  }

  /* ═══════════ 상태 반영 ═══════════ */
  let spinDist = 0;
  function update(car, S, dt) {
    spinDist += car.v * dt;
    const steerRad = -spinDist / WHEEL_R;
    const delta = (car.steer / CAR.MAX_WHEEL) * CAR.MAX_ROAD * Math.PI / 180;
    Object.values(wheels).forEach((w) => {
      w.spinG.rotation.z = steerRad;
      if (w.front) w.steerG.rotation.y = delta;
    });
    steerSpin.rotation.z = car.steer * Math.PI / 180;

    const blinkOn = S ? S.blink === 1 : true;
    const lightsOn = car.lights !== 'off' && (S ? (S.mode !== 'exam' || car.engine) : true);
    headMat.emissiveIntensity = lightsOn ? (car.high ? 3.6 : 2.2) : 0.22;
    tailMat.emissiveIntensity = car.brakeOn ? 4.0 : (lightsOn ? 0.9 : 0.35);
    chmslMat.emissiveIntensity = car.brakeOn ? 3.6 : 0.08;
    const sigLOn = (car.signal === 'left' || car.hazard) && blinkOn;
    const sigROn = (car.signal === 'right' || car.hazard) && blinkOn;
    sigMatF[0].emissiveIntensity = sigMatR[0].emissiveIntensity = sigLOn ? 3.8 : 0.06;
    sigMatF[1].emissiveIntensity = sigMatR[1].emissiveIntensity = sigROn ? 3.8 : 0.06;
    revMat.emissiveIntensity = car.reversing ? 3.2 : 0.04;

    wiperPivots.forEach((p, i) => {
      if (car.wiper) p.rotation.z = p.userData.rest + (Math.sin(car.wiperPhase + (i ? 0.25 : 0)) * 0.5 + 0.5) * 1.15;
      else p.rotation.z = p.userData.rest;
    });
    drawCluster(car, S);
  }

  /* ═══════════ 미러 카메라 렌더 ═══════════ */
  let lastMirror = -1;
  function setCockpitMode(on) {
    hull.visible = !on;
    hoodCockpit.visible = on;
  }
  function renderMirrors(renderer, scene, now, opts) {
    if (now - lastMirror < 45) return;
    lastMirror = now;
    const prev = renderer.getRenderTarget();
    const list = [];
    if (opts.cockpit) list.push('room', 'left', 'right');
    if (opts.rear) list.push('rear');
    if (!list.length) { renderer.setRenderTarget(prev); return; }
    // 거울에는 차 외형이 그대로 비치도록 렌더 중에만 hull을 되돌린다
    const prevHull = hull.visible, prevHood = hoodCockpit.visible;
    hull.visible = true; hoodCockpit.visible = false;
    for (const k of list) {
      const { cam, rt } = cams[k];
      renderer.setRenderTarget(rt);
      renderer.clear();
      renderer.render(scene, cam);
    }
    hull.visible = prevHull; hoodCockpit.visible = prevHood;
    renderer.setRenderTarget(prev);
  }

  return {
    root, ext, interior, wheels, steerMount, steerSpin, cams, roomMirror, sideMirrors, hoodCockpit,
    materials: { paintMat, glassTint, glassClear, headMat, tailMat, sigMatF, sigMatR, revMat, lampMat },
    update, drawCluster, renderMirrors, setCockpitMode, wheelsDef: wheelDefs
  };
}
