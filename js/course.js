/* ─────────────────────────────────────────────────────────────
   course.js — 3D 시험장: 하늘·조명·도로·경사로·교차로 신호등·직각주차·표지·건물·가로수
   ───────────────────────────────────────────────────────────── */
import * as THREE from 'three';
import { ROAD_HALF, Z, RAMP, CROSS, LOOP, roadHeight, roadGradeAlong, courseDist, inCrossRoad, D2R } from './config.js';
import * as TX from './textures.js';

const HW = ROAD_HALF;
const T = (x, y, h = 0) => new THREE.Vector3(x, h, -y);

/* ── 텍스처·재질 팩토리 ─────────────────────────────────────── */
function makeMaterials(renderer) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const asphalt = TX.canvasTexture(TX.asphaltCanvas(512), { aniso });
  const grass = TX.canvasTexture(TX.grassCanvas(512), { aniso });
  const concrete = TX.canvasTexture(TX.concreteCanvas(256), { aniso });
  const curb = TX.canvasTexture(TX.curbCanvas(), { aniso });
  const facadeA = TX.canvasTexture(TX.facadeCanvas('#DAD3C4', 6, 3), { aniso });
  const facadeB = TX.canvasTexture(TX.facadeCanvas('#C9D2D8', 4, 1), { aniso });
  const facadeC = TX.canvasTexture(TX.facadeCanvas('#E2DED2', 4, 2), { aniso });
  const paint = (color, opacity = 1) => new THREE.MeshStandardMaterial({
    color, roughness: 0.78, metalness: 0, transparent: opacity < 1, opacity,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
  });
  return {
    asphalt, grass, concrete, curb, facadeA, facadeB, facadeC, paint,
    road: new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.95, metalness: 0 }),
    grassMat: new THREE.MeshStandardMaterial({ map: grass, roughness: 1, metalness: 0 }),
    concreteMat: new THREE.MeshStandardMaterial({ map: concrete, roughness: 0.95 }),
    curbMat: new THREE.MeshStandardMaterial({ map: curb, roughness: 0.8 }),
    white: paint(0xF1F4F6), yellow: paint(0xF0C135), red: paint(0xE23333), blue: paint(0x2E7BE6),
    whiteSoft: paint(0xDDE3E8, 0.75), yellowSoft: paint(0xE6BC46, 0.85),
    trunk: new THREE.MeshStandardMaterial({ color: 0x6B4A30, roughness: 0.95 }),
    leafA: new THREE.MeshStandardMaterial({ color: 0x3F7A36, roughness: 0.9, flatShading: true }),
    leafB: new THREE.MeshStandardMaterial({ color: 0x4E8F3E, roughness: 0.9, flatShading: true }),
    leafC: new THREE.MeshStandardMaterial({ color: 0x35682F, roughness: 0.9, flatShading: true }),
    pole: new THREE.MeshStandardMaterial({ color: 0x7B838A, roughness: 0.55, metalness: 0.6 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x23272B, roughness: 0.6, metalness: 0.4 }),
    signalBoard: new THREE.MeshStandardMaterial({ color: 0xC9D63C, roughness: 0.7 }),
    glassDark: new THREE.MeshStandardMaterial({ color: 0x22303C, roughness: 0.15, metalness: 0.6 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x5C636B, roughness: 0.9 }),
    coneOrange: new THREE.MeshStandardMaterial({ color: 0xF06A1E, roughness: 0.7 })
  };
}

/* ── 리본(띠) 지오메트리: 폐곡선 중심선 위에 임의 폭 띠를 만든다 ── */
function stripMesh(P, pairs, opts) {
  const pos = [], uv = [], idx = [];
  const k = pairs.length, n = P.length;
  const yFn = opts.yFn, uvFn = opts.uvFn, includeSeg = opts.includeSeg;
  for (let i = 0; i < n; i++) {
    const p = P[i];
    for (let j = 0; j < k; j++) {
      const [off, v] = pairs[j];
      const x = p.x + p.nx * off, y = p.y + p.ny * off;
      pos.push(x, yFn(x, y, p), -y);
      const [u, vv] = uvFn ? uvFn(p, off, v) : [p.s, v];
      uv.push(u, vv);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    if (includeSeg && !includeSeg(i)) continue;
    for (let j = 0; j < k - 1; j++) {
      const a = i * k + j, b = a + 1, c = a + k, d = c + 1;
      idx.push(a, b, c, b, d, c);      // 위쪽(+Y)을 향하는 반시계 순서
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, opts.mat);
}

export function buildCourse(scene, renderer) {
  const M = makeMaterials(renderer);
  const world = new THREE.Group();
  world.name = 'course';
  scene.add(world);

  /* ── 하늘 돔 + 안개 + 조명 ── */
  const sunDir = new THREE.Vector3(0.42, 0.62, 0.66).normalize();   // 동쪽·남쪽 위에서 비추는 오후 해
  const skyGeo = new THREE.SphereGeometry(420, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x2E6CB6) },
      mid: { value: new THREE.Color(0x8CBDE8) },
      hor: { value: new THREE.Color(0xE3EDF4) },
      sunDir: { value: sunDir.clone() }
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 top; uniform vec3 mid; uniform vec3 hor; uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -0.05, 1.0);
        vec3 col = mix(hor, mid, smoothstep(0.0, 0.22, h));
        col = mix(col, top, smoothstep(0.18, 0.75, h));
        float s = max(dot(d, normalize(sunDir)), 0.0);
        col += vec3(1.0, 0.95, 0.82) * (pow(s, 900.0) * 1.6 + pow(s, 24.0) * 0.16);
        gl_FragColor = vec4(col, 1.0);
      }`
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.position.set(52, 0, -32);
  sky.renderOrder = -10;
  scene.add(sky);
  scene.fog = new THREE.Fog(0xD7E4EE, 120, 340);

  const hemi = new THREE.HemisphereLight(0xE9EFF7, 0x9A9A96, 0.9);
  scene.add(hemi);
  scene.add(new THREE.AmbientLight(0xFFFFFF, 0.30));
  const sun = new THREE.DirectionalLight(0xFFF2DC, 2.45);
  sun.position.set(52 + sunDir.x * 120, sunDir.y * 120, -32 + sunDir.z * 120);
  sun.target.position.set(52, 0, -32);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -72; sc.right = 72; sc.top = 62; sc.bottom = -62; sc.near = 20; sc.far = 300;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);
  scene.add(sun.target);

  /* ── 잔디 바닥 ── */
  const groundGeo = new THREE.PlaneGeometry(300, 240);
  const groundMat = M.grassMat.clone();
  groundMat.map = M.grass.clone(); groundMat.map.wrapS = groundMat.map.wrapT = THREE.RepeatWrapping;
  groundMat.map.repeat.set(48, 38);
  groundMat.map.needsUpdate = true;
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(52, -0.06, -30);
  ground.receiveShadow = true;
  world.add(ground);

  /* ── 순환 도로 리본 (경사로 높이 포함) ── */
  const P = LOOP.pts.map((p) => ({ ...p }));
  P.push({ ...LOOP.pts[0], s: LOOP.total });
  const roadY = (x, y) => roadHeight(x, y) + 0.02;
  const road = stripMesh(P, [[HW, 0], [-HW, 1]], {
    mat: M.road, yFn: roadY, uvFn: (p) => [p.s / 6.6, 0]
  });
  // v 좌표를 폭 방향 0..1 로 다시 채운다
  {
    const uv = road.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, i % 2 === 0 ? 0 : 1);
    uv.needsUpdate = true;
  }
  road.receiveShadow = true;
  world.add(road);

  /* 경사로 옆면(스커트) — 노면이 들린 만큼 지면까지 콘크리트 벽으로 채운다 */
  for (const sign of [1, -1]) {
    const off = sign * (HW + 0.02);
    const skirtMat = M.concreteMat.clone(); skirtMat.side = THREE.DoubleSide;
    const skirt = stripMesh(P, [[off, 0], [off, 1]], {
      mat: skirtMat, yFn: (x, y, p) => 0, // 아래쪽 정점 높이는 아래에서 덮어쓴다
      includeSeg: (i) => { const mx = (P[i].x + P[i + 1].x) / 2, my = (P[i].y + P[i + 1].y) / 2; return Math.abs(my - 18) < 0.5 && mx > RAMP.x0 - 0.5 && mx < RAMP.x3 + 0.5; }
    });
    const pa = skirt.geometry.attributes.position;
    const uv2 = skirt.geometry.attributes.uv;
    for (let i = 0; i < pa.count; i++) {
      const isLow = i % 2 === 1;
      const px = pa.getX(i), pz = pa.getZ(i);
      const h = roadHeight(px, -pz);
      pa.setY(i, isLow ? -0.05 : h + 0.0);
      uv2.setXY(i, px * 0.5, isLow ? 0 : 1);
    }
    pa.needsUpdate = true;
    skirt.geometry.computeVertexNormals();
    skirt.receiveShadow = true;
    world.add(skirt);
  }

  /* ── 연석(노랑/검정) ── */
  const curbInSeg = (i) => {
    const a = P[i], b = P[i + 1];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    // 교차로(수직 도로)와 만나는 곳은 연석을 끊는다
    if (mx > CROSS.x1 - 0.25 && mx < CROSS.x2 + 0.25 && (Math.abs(my - 18) < 1.2 || Math.abs(my - 46) < 1.2)) return false;
    return true;
  };
  for (const sign of [1, -1]) {
    // LOOP 방향에서 +법선(왼쪽) = 루프 안쪽. top 직선(y=46)에서 +법선은 남쪽(안쪽), -법선은 북쪽(주차면 쪽)
    const skipBay = (i) => {
      if (sign !== -1) return true;
      const a = P[i], b = P[i + 1];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (Math.abs(my - 46) < 1.2 && mx > 70.2 && mx < 74.2) return false;   // 주차면 입구
      if (Math.abs(my - 46) < 1.2 && mx > 64.4 && mx < 79.8) return true;    // 이웃 주차면은 막는다
      return true;
    };
    const curb = stripMesh(P, [[sign * (HW + 0.03), 0], [sign * (HW + 0.34), 1]], {
      mat: M.curbMat, yFn: (x, y) => roadHeight(x, y) + 0.145,
      uvFn: (p) => [p.s / 0.9, 0], includeSeg: (i) => curbInSeg(i) && skipBay(i)
    });
    {
      const uv = curb.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, i % 2 === 0 ? 0 : 1);
      uv.needsUpdate = true;
    }
    curb.receiveShadow = true;
    world.add(curb);
  }

  /* ── 평면 도우미 ── */
  function flatRect(x1, y1, x2, y2, mat, lift = 0.045) {
    const w = Math.abs(x2 - x1), d = Math.abs(y2 - y1);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set((x1 + x2) / 2, lift, -(y1 + y2) / 2);
    return m;
  }
  function groundDecalObj(tex, w, h, x, y, theta, lift = 0.05, opts = {}) {
    const mat = new THREE.MeshStandardMaterial({
      map: tex, transparent: true, opacity: opts.opacity != null ? opts.opacity : 1,
      roughness: 0.8, metalness: 0, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = -Math.PI / 2;
    mesh.rotation.x = -Math.PI / 2;
    const g = new THREE.Group();
    g.rotation.order = 'YXZ';
    g.position.set(x, roadHeight(x, y) + lift, -y);
    g.rotation.y = theta;
    g.rotation.z = Math.atan(roadGradeAlong(x, y, theta));
    g.add(mesh);
    return g;
  }
  function textDecal(text, x, y, theta, w, opts = {}) {
    const td = TX.textDecalCanvas(text, { size: 128, color: opts.color || '#EDF1F4', stroke: opts.stroke, weight: opts.weight || 800 });
    const tex = TX.canvasTexture(td.canvas, { aniso: 8 });
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    const h = w / td.aspect;
    return groundDecalObj(tex, w, h, x, y, theta, opts.lift || 0.05, { opacity: opts.opacity != null ? opts.opacity : 0.92 });
  }

  /* ── 도로 가장자리 흰 선 · 중앙 점선 ── */
  const edgeSeg = (sign) => (i) => {
    const a = P[i], b = P[i + 1];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    if (mx > CROSS.x1 - 0.1 && mx < CROSS.x2 + 0.1 && (Math.abs(my - 18) < 1.2 || Math.abs(my - 46) < 1.2)) return false;
    if (sign === -1 && Math.abs(my - 46) < 1.2 && mx > 70.2 && mx < 74.2) return false;
    return true;
  };
  for (const sign of [1, -1]) {
    const line = stripMesh(P, [[sign * (HW - 0.13), 0], [sign * (HW - 0.28), 1]], {
      mat: M.white, yFn: (x, y) => roadHeight(x, y) + 0.036, includeSeg: edgeSeg(sign)
    });
    world.add(line);
  }
  // 노란 중앙 점선 (1.6m 점선 + 2.4m 간격) — 교차로·경사로·주차면 앞은 제외
  const centerLine = stripMesh(P, [[0.065, 0], [-0.065, 1]], {
    mat: M.yellow, yFn: (x, y) => roadHeight(x, y) + 0.036,
    includeSeg: (i) => {
      const a = P[i], b = P[i + 1];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (mx > CROSS.x1 - 0.4 && mx < CROSS.x2 + 0.4 && (Math.abs(my - 18) < 1.2 || Math.abs(my - 46) < 1.2)) return false;
      if (Math.abs(my - 18) < 1.2 && mx > RAMP.x0 - 1 && mx < RAMP.x3 + 1) return false;
      if (Math.abs(my - 46) < 1.2 && mx > 63 && mx < 81) return false;
      const s = a.s % 4.0;
      return s < 1.6;
    }
  });
  world.add(centerLine);

  /* ── 수직 교차로 도로 (x 48.7~55.3, 남–북 관통) ── */
  {
    const len = CROSS.yMax - CROSS.yMin, cy = (CROSS.yMax + CROSS.yMin) / 2;
    const tex = M.asphalt.clone(); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(len / 6.6, 1); tex.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, 6.6), mat);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = Math.PI / 2; mesh.rotation.x = -Math.PI / 2;
    mesh.position.set((CROSS.x1 + CROSS.x2) / 2, 0.012, -cy);
    mesh.receiveShadow = true;
    world.add(mesh);
    // 수직 도로 가장자리 선 · 중앙 점선
    const edgeMat = M.white;
    for (const ex of [CROSS.x1 + 0.2, CROSS.x2 - 0.2]) {
      const runs = [[CROSS.yMin + 0.2, 13.6], [22.4, 41.6], [50.4, CROSS.yMax - 0.2]];
      runs.forEach(([y1, y2]) => world.add(flatRect(ex - 0.07, y1, ex + 0.07, y2, edgeMat, 0.03)));
    }
    [[CROSS.yMin + 0.5, 12.2], [23.6, 40.8], [51.6, CROSS.yMax - 0.5]].forEach(([y1, y2]) => {
      for (let y = y1; y < y2; y += 4) {
        const e = Math.min(y2, y + 1.6);
        world.add(flatRect((CROSS.x1 + CROSS.x2) / 2 - 0.065, y, (CROSS.x1 + CROSS.x2) / 2 + 0.065, e, M.yellow, 0.03));
      }
    });
    // 수직 도로 연석 (교차로 구간은 끊는다)
    const cMat = M.curbMat;
    for (const side of [CROSS.x1 - 0.19, CROSS.x2 + 0.19]) {
      const runs = [[CROSS.yMin, 14.4], [21.6, 42.4], [49.6, CROSS.yMax]];
      runs.forEach(([y1, y2]) => {
        const lenB = y2 - y1;
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.15, lenB), cMat);
        m.position.set(side, 0.075, -(y1 + y2) / 2);
        m.castShadow = true; m.receiveShadow = true;
        world.add(m);
      });
    }
  }

  /* ── 교차로1 (하단, 동쪽 진행) ── */
  // 횡단보도: x 45.2~47.0, 정지선: x 47.95
  for (let k = 0; k < 7; k++) {
    const y0 = 14.95 + k * 0.9;
    world.add(flatRect(46.05, y0, 47.65, y0 + 0.48, M.white, 0.04));
  }
  world.add(flatRect(47.82, 14.75, 48.02, 21.25, M.white, 0.04));       // 정지선
  // 정지선 앞 노란 빗금 안전지대 (중앙선 부근)
  {
    const ym = 18;
    world.add(flatRect(41.2, ym - 0.05, 45.0, ym + 0.05, M.yellow, 0.04));
    for (let k = 0; k < 5; k++) {
      const x = 41.4 + k * 0.75;
      const hatch = flatRect(-0.06, -0.85, 0.06, 0.85, M.yellowSoft, 0.04);
      hatch.rotation.z = 0; hatch.position.set(x, 0.04, -(ym + 0.95));
      hatch.rotation.set(-Math.PI / 2, 0, 0.9);
      world.add(hatch);
    }
  }

  /* ── 교차로2 (상단, 서쪽 진행) ── */
  // 횡단보도: x 57.8~59.6, 정지선: x 55.6
  for (let k = 0; k < 7; k++) {
    const y0 = 42.95 + k * 0.9;
    world.add(flatRect(57.85, y0, 59.55, y0 + 0.48, M.white, 0.04));
  }
  world.add(flatRect(55.58, 42.75, 55.78, 49.25, M.white, 0.04));        // 정지선

  /* ── 출발선 · 종료선 ── */
  {
    // 출발선 (x=18) — 흰 점선
    for (let k = 0; k < 4; k++) {
      const y0 = 15.0 + k * 1.62;
      world.add(flatRect(17.82, y0, 18.02, y0 + 0.95, M.white, 0.04));
    }
    // 종료선 체커 (y=30, 좌측 직선)
    const cc = TX.checkerCanvas(16);
    const ctex = TX.canvasTexture(cc, { aniso: 8 });
    ctex.wrapS = ctex.wrapT = THREE.ClampToEdgeWrapping;
    const checker = groundDecalObj(ctex, 6.2, 1.1, 4, Z.finish.y, -Math.PI / 2, 0.05, { opacity: 1 });
    world.add(checker);
  }

  /* ── 노면 글씨·화살표 ── */
  const decals = [];
  const addT = (text, x, y, theta, w, color, opacity) => { const d = textDecal(text, x, y, theta, w, { color, opacity }); world.add(d); decals.push(d); };
  addT('출발', 21.6, 18, 0, 2.3, '#F2F5F7', 0.9);
  addT('경사로', 31.0, 18, 0, 3.0, '#F5D76E', 0.95);
  addT('3초 정지', 35.4, 18, 0, 2.6, '#F7E3A1', 0.92);
  addT('교차로', 26.0, 18, 0, 2.6, '#E9EEF2', 0.8);
  addT('직각주차', 77.6, 46, Math.PI, 3.6, '#E9EEF2', 0.88);
  addT('가속코스', 41.4, 46, Math.PI, 4.2, '#E9EEF2', 0.86);
  addT('종료', 4, 26.8, -Math.PI / 2, 2.5, '#E9EEF2', 0.9);
  // 기어 위치 안내 (경사로 출발 지점)
  addT('20', 60.6, 46, Math.PI, 1.6, '#F2F5F7', 0.75);

  // 진행 방향 화살표
  {
    const at = TX.canvasTexture(TX.arrowDecalCanvas('rgba(240,244,248,.8)'), { aniso: 8 });
    const arrows = [
      [15.4, 18, 0], [24.2, 18, 0], [62.5, 18, 0], [71, 18, 0], [84, 18, 0],
      [104, 29.5, Math.PI / 2], [104, 35.5, Math.PI / 2],
      [89, 46, Math.PI], [82, 46, Math.PI], [66.5, 46, Math.PI], [45.3, 46, Math.PI],
      [33.5, 46, Math.PI], [22, 46, Math.PI], [16.8, 46, Math.PI],
      [4, 35.5, -Math.PI / 2]
    ];
    arrows.forEach(([x, y, th]) => world.add(groundDecalObj(at, 0.78, 1.65, x, y, th, 0.045, { opacity: 0.85 })));
  }

  /* ── 직각주차 구역 ── */
  const bayConfirmMat = M.yellow.clone();
  {
    const b = Z.bay;
    const bayMat = new THREE.MeshStandardMaterial({ map: M.asphalt.clone(), roughness: 0.95 });
    bayMat.map.wrapS = bayMat.map.wrapT = THREE.RepeatWrapping; bayMat.map.repeat.set((b.x2 - b.x1) / 6.6, (b.y2 - b.y1 + 0.4) / 6.6); bayMat.map.needsUpdate = true;
    const bayMesh = flatRect(b.x1, b.y1 - 0.05, b.x2, b.y2, bayMat, 0.018);
    bayMesh.receiveShadow = true; world.add(bayMesh);
    // 이웃 주차면 (연습용 외관)
    [[64.5, 68.1], [76.1, 79.7]].forEach(([x1, x2]) => {
      const m = flatRect(x1, b.y1 - 0.05, x2, b.y2, bayMat, 0.017); m.receiveShadow = true; world.add(m);
      world.add(flatRect(x1, b.y1 + 0.1, x1 + 0.1, b.y2 - 0.1, M.whiteSoft, 0.04));
      world.add(flatRect(x2 - 0.1, b.y1 + 0.1, x2, b.y2 - 0.1, M.whiteSoft, 0.04));
      world.add(flatRect(x1, b.confirm - 0.06, x2, b.confirm + 0.06, M.whiteSoft, 0.04));
      for (let k = 0; k < 3; k++) world.add(flatRect(x1 + 0.5 + k * 1.0, b.y2 - 0.25, x1 + 0.95 + k * 1.0, b.y2 - 0.15, M.whiteSoft, 0.04));
    });
    // 검지선 (빨강) — 좌우 옆선
    world.add(flatRect(b.x1 - 0.07, b.y1 + 0.05, b.x1 + 0.07, b.y2 - 0.1, M.red, 0.045));
    world.add(flatRect(b.x2 - 0.07, b.y1 + 0.05, b.x2 + 0.07, b.y2 - 0.1, M.red, 0.045));
    // 안쪽 노란 점선 (검지선 안쪽)
    world.add(flatRect(b.x1 + 0.12, b.y1 + 0.1, b.x1 + 0.2, b.y1 + 3.2, M.yellow, 0.045));
    world.add(flatRect(b.x2 - 0.2, b.y1 + 0.1, b.x2 - 0.12, b.y1 + 3.2, M.yellow, 0.045));
    // 확인선 (노랑 → 확인 시 초록)
    const conf = flatRect(b.x1 + 0.07, b.confirm - 0.09, b.x2 - 0.07, b.confirm + 0.09, bayConfirmMat, 0.048);
    world.add(conf);
    // 유도선 (파랑 점선 + 화살표)
    for (let y = b.y1 - 2.2; y < b.y1 + 3.0; y += 0.85) world.add(flatRect((b.x1 + b.x2) / 2 - 0.07, y, (b.x1 + b.x2) / 2 + 0.07, y + 0.45, M.blue, 0.045));
    const ba = TX.canvasTexture(TX.arrowDecalCanvas('rgba(46,123,230,.9)'), { aniso: 8 });
    world.add(groundDecalObj(ba, 0.6, 1.25, (b.x1 + b.x2) / 2, b.y1 + 1.7, -Math.PI / 2 + Math.PI, 0.046, { opacity: 0.9 }));
    // 주차 방지 연석 (휠스톱)
    [b, { x1: 64.5, x2: 68.1 }, { x1: 76.1, x2: 79.7 }].forEach((q) => {
      const stop = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.16, 0.2), M.curbMat);
      stop.position.set((q.x1 + q.x2) / 2, 0.08, -(b.y2 - 0.18));
      stop.castShadow = true; stop.receiveShadow = true;
      world.add(stop);
    });
    // "확인선" 글씨
    addT('확인선', (b.x1 + b.x2) / 2, b.confirm - 0.95, Math.PI / 2, 1.9, '#F7D774', 0.9);
  }
  function setBayConfirm(confirmed) {
    bayConfirmMat.color.set(confirmed ? 0x35D07B : 0xF0C135);
    bayConfirmMat.emissive = bayConfirmMat.emissive || new THREE.Color(0);
    bayConfirmMat.emissive.set(confirmed ? 0x0d7a3e : 0x000000);
    bayConfirmMat.emissiveIntensity = confirmed ? 0.6 : 0;
    bayConfirmMat.needsUpdate = true;
  }

  /* ── 신호등 기둥·횡형 신호기 ── */
  function makeSignalHead(headPos, facing, order) {
    // facing: 'west' = 등쪽(-X)을 향해 빛나 동쪽 진행 차량이 봄 / 'east' = +X
    const g = new THREE.Group();
    g.position.copy(headPos);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.78, 2.06), M.signalBoard);
    back.position.x = facing === 'west' ? 0.2 : -0.2;
    g.add(back);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.52, 1.72), M.darkMetal);
    g.add(housing);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 1.78), M.darkMetal);
    hood.position.y = 0.28; g.add(hood);
    const defs = [['red', 0xff2d1a, -0.52], ['amber', 0xffab1f, 0], ['green', 0x23e56e, 0.52]];
    const mats = {};
    defs.forEach(([name, col, zoff]) => {
      const m = new THREE.MeshStandardMaterial({ color: 0x1a1c1e, emissive: col, emissiveIntensity: 0.02, roughness: 0.35 });
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.185, 24), m);
      lens.position.set(facing === 'west' ? -0.155 : 0.155, 0, order === 'ltr' ? zoff : -zoff);
      lens.rotation.y = facing === 'west' ? -Math.PI / 2 : Math.PI / 2;
      g.add(lens);
      // 꺼졌을 때도 렌즈가 살짝 보이도록 둥근 테두리
      mats[name] = m;
    });
    world.add(g);
    return mats;
  }
  function makeSignalPole(poleXY, armEndY, headPos, facing, order) {
    const [px, py] = poleXY;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 6.4, 12), M.pole);
    pole.position.set(px, 3.2, -py); pole.castShadow = true; world.add(pole);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.35, 12), M.concreteMat);
    foot.position.set(px, 0.17, -py); world.add(foot);
    const armLen = Math.abs(py - armEndY), armMid = (py + armEndY) / 2;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, armLen, 10), M.pole);
    arm.rotation.x = Math.PI / 2;
    arm.position.set(px, headPos.y + 0.52, -armMid); arm.castShadow = true; world.add(arm);
    const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.7, 8), M.pole);
    brace.position.set(px, headPos.y + 1.05, -(py - 0.65)); brace.rotation.x = 0.95; world.add(brace);
    return makeSignalHead(headPos, facing, order);
  }
  const sig1 = makeSignalPole([55.95, 23.0], 17.6, new THREE.Vector3(55.95, 5.55, -18), 'west', 'ltr');
  const sig2 = makeSignalPole([48.05, 50.8], 46.2, new THREE.Vector3(48.05, 5.55, -46), 'east', 'rtl');
  function updateSignals(st1, st2) {
    [['sig1', sig1, st1], ['sig2', sig2, st2]].forEach(([, mats, st]) => {
      mats.red.emissiveIntensity = st === 'red' ? 4.2 : 0.02;
      mats.amber.emissiveIntensity = st === 'amber' ? 4.2 : 0.02;
      mats.green.emissiveIntensity = st === 'green' ? 4.2 : 0.02;
    });
  }

  /* ── 표지판 ── */
  const signTex20 = TX.canvasTexture(TX.sign20Canvas(), { aniso: 8 });
  signTex20.wrapS = signTex20.wrapT = THREE.ClampToEdgeWrapping;
  function roadSign(canvasOrTex, x, y, heading, opts = {}) {
    const tex = canvasOrTex.isTexture ? canvasOrTex : TX.canvasTexture(canvasOrTex, { aniso: 8 });
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    const r = opts.r || 0.42, hgt = opts.h != null ? opts.h : 2.7;
    const g = new THREE.Group();
    g.position.set(x, 0, -y);
    g.rotation.y = heading - Math.PI / 2;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, hgt, 8), M.pole);
    pole.position.y = hgt / 2; pole.castShadow = true; g.add(pole);
    const faceMat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.5, metalness: 0.1, alphaTest: 0.3, side: THREE.DoubleSide });
    let face;
    if (opts.rect) {
      face = new THREE.Mesh(new THREE.PlaneGeometry(opts.w || 1.5, opts.rectH || 0.95), faceMat);
      face.position.set(0, hgt, 0.055);
    } else {
      face = new THREE.Mesh(new THREE.CircleGeometry(r, 32), faceMat);
      face.position.set(0, hgt + 0.1, 0.055);
    }
    face.castShadow = true; g.add(face);
    // 판 뒷면
    const backMat = new THREE.MeshStandardMaterial({ color: 0x8B9298, roughness: 0.6, metalness: 0.4 });
    const back = opts.rect ? new THREE.Mesh(new THREE.PlaneGeometry(opts.w || 1.5, opts.rectH || 0.95), backMat) : new THREE.Mesh(new THREE.CircleGeometry(r, 24), backMat);
    back.rotation.y = Math.PI; back.position.copy(face.position); back.position.z -= 0.02; g.add(back);
    world.add(g);
    return g;
  }
  // 가속코스 20 표지판 2개 (북쪽 길가, 서쪽 진행 차량 정면)
  roadSign(signTex20, 45.6, 50.2, Math.PI, { r: 0.44, h: 2.75 });
  roadSign(signTex20, 30.2, 50.2, Math.PI, { r: 0.44, h: 2.75 });
  // 경사로 · 직각주차 · 교차로 안내 표지
  roadSign(TX.signRoundCanvas('#1E5FB4', '경사로'), 27.4, 22.8, 0, { r: 0.46, h: 2.75 });
  roadSign(TX.signRoundCanvas('#1E5FB4', '직각주차'), 83.5, 50.2, Math.PI, { r: 0.46, h: 2.75 });
  const slowCanvas = (() => {
    const c = TX.makeCanvas(384, 224), g = c.getContext('2d');
    g.fillStyle = '#1E5FB4'; g.fillRect(0, 0, 384, 224);
    g.strokeStyle = '#fff'; g.lineWidth = 8; g.strokeRect(10, 10, 364, 204);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '800 62px "Malgun Gothic","Apple SD Gothic Neo",sans-serif'; g.fillText('교차로', 192, 78);
    g.font = '700 46px "Malgun Gothic","Apple SD Gothic Neo",sans-serif'; g.fillText('신호 준수', 192, 152);
    return c;
  })();
  roadSign(slowCanvas, 43.2, 22.8, 0, { rect: true, w: 1.7, rectH: 1.0, h: 2.5 });

  /* ── 건물 ── */
  function building(x1, y1, x2, y2, h, facadeTex, cols) {
    const w = x2 - x1, d = y2 - y1;
    const tex = facadeTex.clone(); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(cols, Math.max(1, Math.round(h / 3.1))); tex.needsUpdate = true;
    const wallMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
    const plainMat = new THREE.MeshStandardMaterial({ color: 0xCFC9BC, roughness: 0.92 });
    const mats = [wallMat, wallMat, M.roof, plainMat, wallMat, wallMat];
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats);
    m.position.set((x1 + x2) / 2, h / 2, -(y1 + y2) / 2);
    m.castShadow = true; m.receiveShadow = true;
    world.add(m);
    // 옥상 파라펫
    const par = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.45, d + 0.3), M.roof);
    par.position.set((x1 + x2) / 2, h + 0.2, -(y1 + y2) / 2);
    par.castShadow = true; world.add(par);
    return m;
  }
  building(58, -13.5, 94, -4.5, 8.8, M.facadeA, 9);        // 본관
  building(4, 1.5, 23, 9.5, 4.0, M.facadeB, 6);           // 대기실
  building(20, 60, 37, 68.5, 4.6, M.facadeC, 5);         // 관리동
  building(96, 58, 110, 67, 6.4, M.facadeB, 4);          // 검사동

  // 본관 간판 "아산운전면허시험장"
  {
    const c = TX.makeCanvas(1024, 128), g = c.getContext('2d');
    g.fillStyle = '#F4F6F8'; g.fillRect(0, 0, 1024, 128);
    g.fillStyle = '#123B72'; g.fillRect(0, 0, 18, 128); g.fillRect(1006, 0, 18, 128);
    g.fillStyle = '#14335F'; g.font = '800 74px "Malgun Gothic","Apple SD Gothic Neo",sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('아산운전면허시험장', 512, 68);
    const tex = TX.canvasTexture(c, { aniso: 8 });
    const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(15, 1.85), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
    signMesh.position.set(76, 7.6, -4.44);   // 본관 북쪽 면 (z=4.5 → -4.5+... ) 남쪽 건물이므로 north face z = 4.5 → three z = +4.5? 
    // y1=-13.5, y2=-4.5 → three z from 4.5..13.5. 도로 쪽(북쪽) 면은 z = 4.5. 맞다.
    signMesh.position.set(76, 7.55, 4.44);
    signMesh.rotation.y = Math.PI;
    world.add(signMesh);
  }

  /* ── 담장 ── */
  {
    const wallMat = new THREE.MeshStandardMaterial({ map: M.concrete.clone(), roughness: 0.95 });
    wallMat.map.wrapS = wallMat.map.wrapT = THREE.RepeatWrapping; wallMat.map.repeat.set(30, 1); wallMat.map.needsUpdate = true;
    const mk = (x1, y1, x2, y2, h = 2.3) => {
      const w = Math.abs(x2 - x1) || 0.4, d = Math.abs(y2 - y1) || 0.4;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
      m.position.set((x1 + x2) / 2, h / 2, -(y1 + y2) / 2);
      m.castShadow = true; m.receiveShadow = true; world.add(m);
    };
    mk(-14, -14, 118, -13.6); mk(-14, 70.4, 118, 70.8);
    mk(-14, -14, -13.6, 70.8); mk(117.6, -14, 118, 70.8);
  }

  /* ── 가로수·관목 ── */
  {
    const leafSets = [M.leafA, M.leafB, M.leafC];
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 2.4, 7);
    const leafGeo = new THREE.IcosahedronGeometry(1, 1);
    const occupied = [[58, -13.5, 94, -4.5], [4, 1.5, 23, 9.5], [20, 60, 37, 68.5], [96, 58, 110, 67]];
    const cand = [
      [20, 31], [28, 37], [36, 29], [44, 35], [60, 29], [68, 37], [76, 27], [84, 36], [90, 30], [30, 27], [70, 33], [86, 27],
      [44, 8], [58, 8], [98, 10], [108, 8], [36, 10],
      [12, 55], [42, 61], [62, 61], [70, 64], [84, 60], [96, 62],
      [110, 24], [111, 40], [108, 50],
      [-5, 22], [-5, 42], [6, 52], [0, 10]
    ];
    let ti = 0;
    cand.forEach(([x, y]) => {
      if (courseDist(x, y) < 6.4 || inCrossRoad(x, y)) return;
      if (x > CROSS.x1 - 3 && x < CROSS.x2 + 3 && y > CROSS.yMin && y < CROSS.yMax) return;
      if (occupied.some(([x1, y1, x2, y2]) => x > x1 - 2 && x < x2 + 2 && y > y1 - 2 && y < y2 + 2)) return;
      const g = new THREE.Group();
      const h = 2.3 + ((ti * 37) % 10) * 0.09;
      const trunk = new THREE.Mesh(trunkGeo, M.trunk);
      trunk.position.y = h / 2; trunk.castShadow = true; g.add(trunk);
      for (let k = 0; k < 3; k++) {
        const s = 1.35 - k * 0.26;
        const leaf = new THREE.Mesh(leafGeo, leafSets[(ti + k) % 3]);
        leaf.scale.set(s * 1.15, s * 1.0, s * 1.15);
        leaf.position.set(Math.sin(ti * 2.1 + k * 2.3) * 0.32, h + 0.35 + k * 0.72, Math.cos(ti * 1.7 + k * 1.9) * 0.32);
        leaf.castShadow = true; leaf.receiveShadow = true;
        g.add(leaf);
      }
      g.position.set(x, 0, -y);
      world.add(g);
      ti++;
    });
    // 관목 몇 그루
    [[26, 23.2], [64, 41.5], [92, 41.5], [13, 40.5], [66, 24], [30, 42]].forEach(([x, y], i) => {
      if (courseDist(x, y) < 5.4 || inCrossRoad(x, y)) return;
      const b = new THREE.Mesh(leafGeo, leafSets[i % 3]);
      b.scale.set(0.9, 0.62, 0.9); b.position.set(x, 0.5, -y); b.castShadow = true; world.add(b);
    });
  }

  /* ── 라바콘 몇 개 (주차면 옆·경사로 앞) ── */
  {
    const coneGeo = new THREE.ConeGeometry(0.17, 0.52, 12);
    const baseGeo = new THREE.BoxGeometry(0.38, 0.05, 0.38);
    [[63.6, 49.9], [80.4, 49.9], [28.4, 14.2], [28.4, 21.8], [64.9, 57.6], [79.3, 57.6]].forEach(([x, y]) => {
      const g = new THREE.Group();
      const c = new THREE.Mesh(coneGeo, M.coneOrange); c.position.y = 0.3; c.castShadow = true; g.add(c);
      const b = new THREE.Mesh(baseGeo, M.coneOrange); b.position.y = 0.03; g.add(b);
      g.position.set(x, 0, -y); world.add(g);
    });
  }

  return { world, materials: M, sun, hemi, sky, updateSignals, setBayConfirm };
}
