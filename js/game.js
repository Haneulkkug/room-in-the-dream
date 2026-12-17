/*
 * game.js — 게임 본체 (방 만들기, 움직임, 조사, 장면 전환, 결말)
 *
 * 글(문장)은 이 파일이 아니라 js/story.js 에 있어요.
 * 이 파일은 개발자용이에요. 고칠 일이 있으면 Claude에게 부탁하는 게 안전해요.
 */
(function () {
  "use strict";

  var S = window.STORY;
  var $ = function (id) { return document.getElementById(id); };

  /* ------------------------------------------------------------------
   *  기본 설정
   * ------------------------------------------------------------------ */
  var EYE = 1.6;          // 눈높이 (m)
  var RADIUS = 0.28;      // 플레이어 몸 반지름
  var SPEED = 2.1;        // 걷는 속도
  var REACH = 2.4;        // 손이 닿는 거리
  var LOOK_SENS = 0.0022; // 마우스 감도
  var TYPE_MS = 26;       // 글자가 하나씩 나오는 속도 (작을수록 빠름)
  var RELICS_PER_ROOM = 5;
  var ROOM2_OFFSET = 40;  // 방 2를 방 1과 겹치지 않게 떨어뜨려 둠

  /* ------------------------------------------------------------------
   *  상태
   * ------------------------------------------------------------------ */
  var G = {
    mode: "title",        // title | play | dialog | phone | transition | cutscene | ending | end | paused
    pausedFrom: null,
    room: null,
    yaw: 0, pitch: 0,
    pos: new THREE.Vector3(),
    keys: {},
    locked: false,
    everLocked: false,
    dragLook: false,
    target: null,
    room1Unlocked: false,
    room2Done: false,
    phantom: null,
    anims: []
  };

  /* ------------------------------------------------------------------
   *  렌더러 · 장면 · 카메라
   * ------------------------------------------------------------------ */
  var renderer = null;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    $("view").appendChild(renderer.domElement);
  } catch (e) {
    renderer = null;
  }

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 60);
  camera.rotation.order = "YXZ";
  scene.add(camera);

  // 플레이어 주변을 아주 조금 밝혀 주는 빛 (어두운 방에서도 보이게)
  var playerLight = new THREE.PointLight(0x9aa8c8, 1.0, 6, 1.6);
  playerLight.position.set(0, 0.1, 0);
  camera.add(playerLight);

  var raycaster = new THREE.Raycaster();
  raycaster.far = REACH;

  window.addEventListener("resize", function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    if (renderer) renderer.setSize(window.innerWidth, window.innerHeight);
  });

  /* ------------------------------------------------------------------
   *  모양 만드는 도구들
   * ------------------------------------------------------------------ */
  function mat(color, o) {
    o = o || {};
    var m = new THREE.MeshStandardMaterial({
      color: color,
      roughness: o.r !== undefined ? o.r : 0.85,
      metalness: o.m !== undefined ? o.m : 0
    });
    if (o.map) m.map = o.map;
    if (o.emissive !== undefined) { m.emissive = new THREE.Color(o.emissive); m.emissiveIntensity = o.ei || 1; }
    if (o.opacity !== undefined) { m.transparent = true; m.opacity = o.opacity; }
    if (o.side) m.side = o.side;
    if (o.flat) m.flatShading = true;
    return m;
  }

  function basic(color, o) {
    o = o || {};
    var m = new THREE.MeshBasicMaterial({ color: color });
    if (o.map) m.map = o.map;
    if (o.opacity !== undefined) { m.transparent = true; m.opacity = o.opacity; }
    if (o.side) m.side = o.side;
    return m;
  }

  // 캔버스에 그림/글씨를 그려 물체 겉면으로 쓰기 (시험지, 그림 등)
  function canvasTex(w, h, draw) {
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var ctx = c.getContext && c.getContext("2d");
    if (!ctx) return null;
    draw(ctx, w, h);
    var t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 4;
    return t;
  }

  function paperLines(ctx, w, h, bg, lineColor, n) {
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = lineColor;
    for (var i = 0; i < n; i++) {
      var y = h * 0.18 + i * (h * 0.7 / n);
      ctx.fillRect(w * 0.12, y, w * (0.5 + Math.random() * 0.3), Math.max(2, h * 0.012));
    }
  }

  // 방 하나에 상자 모양 물체 넣기. y는 '바닥에 닿는 높이'
  function box(room, parent, w, h, d, x, y, z, material, opt) {
    opt = opt || {};
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y + h / 2, z);
    parent.add(mesh);
    if (opt.solid !== false) room.solids.push(mesh);
    if (opt.collide) addCollider(room, x - w / 2, x + w / 2, z - d / 2, z + d / 2);
    return mesh;
  }

  function cyl(parent, rt, rb, h, x, y, z, material, seg) {
    var mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 14), material);
    mesh.position.set(x, y + h / 2, z);
    parent.add(mesh);
    return mesh;
  }

  // 모서리가 둥근 상자 모양 (침대 매트리스, 베개, 의자 방석 등)
  function roundBoxGeo(w, h, d, r, n) {
    n = n || 3;
    r = Math.max(0.001, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));
    var s = 2 * n + 1;
    var geo = new THREE.BoxGeometry(1, 1, 1, s, s, s);
    var pos = geo.attributes.position, nor = geo.attributes.normal;
    var half = [w / 2, h / 2, d / 2], inner = [w / 2 - r, h / 2 - r, d / 2 - r];
    var v = [0, 0, 0], c = [0, 0, 0], t = [0, 0, 0];
    for (var i = 0; i < pos.count; i++) {
      t[0] = pos.getX(i); t[1] = pos.getY(i); t[2] = pos.getZ(i);
      for (var a = 0; a < 3; a++) {
        var k = Math.round((t[a] + 0.5) * s);
        v[a] = k <= n ? -half[a] + r * (k / n) : half[a] - r * ((s - k) / n);
        c[a] = Math.max(-inner[a], Math.min(inner[a], v[a]));
      }
      var nx = v[0] - c[0], ny = v[1] - c[1], nz = v[2] - c[2];
      var len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (len > 1e-6) {
        nx /= len; ny /= len; nz /= len;
        pos.setXYZ(i, c[0] + nx * r, c[1] + ny * r, c[2] + nz * r);
        nor.setXYZ(i, nx, ny, nz);
      } else {
        pos.setXYZ(i, v[0], v[1], v[2]);
      }
    }
    return geo;
  }

  // 둥근 상자를 방에 넣기. box()와 같은 방식 (y는 바닥에 닿는 높이)
  function rbox(room, parent, w, h, d, x, y, z, material, r, opt) {
    opt = opt || {};
    var mesh = new THREE.Mesh(roundBoxGeo(w, h, d, r === undefined ? 0.02 : r, opt.n), material);
    mesh.position.set(x, y + h / 2, z);
    parent.add(mesh);
    if (opt.solid !== false && room) room.solids.push(mesh);
    if (opt.collide) addCollider(room, x - w / 2, x + w / 2, z - d / 2, z + d / 2);
    return mesh;
  }

  // 구겨진 느낌을 주려고 꼭짓점을 조금씩 흔들기 (같은 위치의 꼭짓점은 같이 움직임)
  function crumple(geo, amt) {
    var pos = geo.attributes.position, moved = {};
    for (var i = 0; i < pos.count; i++) {
      var key = Math.round(pos.getX(i) * 1000) + "," + Math.round(pos.getY(i) * 1000) + "," + Math.round(pos.getZ(i) * 1000);
      var o = moved[key] || (moved[key] = [(Math.random() - 0.5) * amt, (Math.random() - 0.5) * amt, (Math.random() - 0.5) * amt]);
      pos.setXYZ(i, pos.getX(i) + o[0], pos.getY(i) + o[1], pos.getZ(i) + o[2]);
    }
    geo.computeVertexNormals();
    return geo;
  }

  /* ------------------------------------------------------------------
   *  가구 3D 모델 (Kenney "Furniture Kit", CC0 — 출처는 README)
   *  모델이 없거나 못 읽으면 예전처럼 코드로 만든 모양을 씀
   * ------------------------------------------------------------------ */
  var MODELS = {};
  function loadModels(done) {
    var data = window.MODEL_DATA, names = data ? Object.keys(data) : [];
    var finished = false;
    function finish() { if (!finished) { finished = true; done(); } }
    if (!THREE.GLTFLoader || !names.length || typeof atob !== "function") { finish(); return; }
    var loader = new THREE.GLTFLoader(), left = names.length;
    function one() { left--; if (left <= 0) finish(); }
    setTimeout(finish, 5000);   // 너무 오래 걸리면 모델 없이 시작
    names.forEach(function (n) {
      try {
        var str = atob(data[n]), u = new Uint8Array(str.length);
        for (var i = 0; i < str.length; i++) u[i] = str.charCodeAt(i);
        loader.parse(u.buffer, "", function (gltf) { MODELS[n] = gltf.scene; one(); }, function () { one(); });
      } catch (e) { one(); }
    });
  }

  // 모델 하나를 놓기. x, y, z 는 바닥 가운데 위치.
  // opt: fit {axis, size} 크기 맞추기, rotY 회전, colors {재질 이름: 색}, collide 부딪힘, solid 조준 가림
  function placeModel(room, parent, name, x, y, z, opt) {
    var src = MODELS[name];
    if (!src) return null;
    opt = opt || {};
    var colors = opt.colors || {};
    var inner = src.clone(true);
    inner.traverse(function (o) {
      if (!o.isMesh) return;
      var nm = o.material.name || "";
      var c = colors[nm] !== undefined ? colors[nm] : o.material.color.getHex();
      var metal = nm.indexOf("metal") === 0;
      var glow = opt.glow && opt.glow[nm];
      o.material = mat(c, { r: metal ? 0.5 : (opt.rough !== undefined ? opt.rough : 0.85), m: metal ? 0.35 : 0,
        emissive: glow ? glow[0] : undefined, ei: glow ? glow[1] : undefined });
      o.material.name = nm;
    });
    var bb = new THREE.Box3().setFromObject(inner);
    var size = bb.getSize(new THREE.Vector3());
    var sc = opt.fit ? opt.fit.size / size[opt.fit.axis] : (opt.scale || 1);
    // box {w, h, d} 를 주면 가로·높이·깊이를 따로 맞춤 (회전 전 기준)
    var s3 = opt.box ? new THREE.Vector3(opt.box.w / size.x, opt.box.h / size.y, opt.box.d / size.z) : new THREE.Vector3(sc, sc, sc);
    inner.scale.copy(s3);
    inner.position.set(-(bb.min.x + bb.max.x) / 2 * s3.x, -bb.min.y * s3.y, -(bb.min.z + bb.max.z) / 2 * s3.z);
    var holder = new THREE.Group();
    holder.add(inner);
    holder.position.set(x, y || 0, z);
    holder.rotation.y = opt.rotY || 0;
    parent.add(holder);
    var turned = Math.abs(Math.round((opt.rotY || 0) / (Math.PI / 2))) % 2 === 1;
    var fw = turned ? size.z * s3.z : size.x * s3.x, fd = turned ? size.x * s3.x : size.z * s3.z;
    if (opt.solid !== false) room.solids.push(holder);
    if (opt.collide) addCollider(room, x - fw / 2, x + fw / 2, z - fd / 2, z + fd / 2);
    holder.userData.size = { w: fw, h: size.y * s3.y, d: fd };
    return holder;
  }

  // 러그 모델 놓기 (조준을 가리지 않고, 두께를 4mm 정도로 눌러 쓰레기를 덮지 않게)
  function placeRug(room, parent, name, x, z, opt) {
    opt.solid = false;
    var rug = placeModel(room, parent, name, x, 0, z, opt);
    if (rug) rug.scale.y = 0.004 / Math.max(rug.userData.size.h, 0.001);
    return rug;
  }

  function addCollider(room, minX, maxX, minZ, maxZ) {
    room.colliders.push({
      minX: minX + room.offsetX, maxX: maxX + room.offsetX, minZ: minZ, maxZ: maxZ
    });
  }

  // 조사할 수 있는 물체로 등록
  function interactable(room, obj, kind, id, name) {
    obj.userData.kind = kind;
    obj.userData.id = id;
    obj.userData.name = name || "";
    // 하이라이트를 위해 재질을 물체마다 따로 갖게 함
    obj.traverse(function (o) {
      if (o.isMesh && o.material && o.material.isMeshStandardMaterial) {
        o.material = o.material.clone();
        o.userData.baseEmissive = o.material.emissive.getHex();
      }
    });
    room.interactables.push(obj);
    return obj;
  }

  function makeRoomShell(room, o) {
    var g = room.group;
    var W = o.halfW, D = o.halfD, H = o.height;
    room.bounds = { minX: -W + room.offsetX, maxX: W + room.offsetX, minZ: -D, maxZ: D };

    var floor = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, D * 2), o.floorMat);
    floor.rotation.x = -Math.PI / 2;
    g.add(floor); room.solids.push(floor);

    var ceil = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, D * 2), o.ceilMat);
    ceil.rotation.x = Math.PI / 2; ceil.position.y = H;
    g.add(ceil); room.solids.push(ceil);

    var t = 0.1;
    box(room, g, W * 2 + t * 2, H, t, 0, 0, -D - t / 2, o.wallMat);   // 북
    box(room, g, W * 2 + t * 2, H, t, 0, 0, D + t / 2, o.wallMat);    // 남
    box(room, g, t, H, D * 2, -W - t / 2, 0, 0, o.wallMat);           // 서
    box(room, g, t, H, D * 2, W + t / 2, 0, 0, o.wallMat);            // 동

    // 걸레받이
    var bb = o.baseMat;
    box(room, g, W * 2, 0.08, 0.02, 0, 0, -D + 0.01, bb, { solid: false });
    box(room, g, W * 2, 0.08, 0.02, 0, 0, D - 0.01, bb, { solid: false });
    box(room, g, 0.02, 0.08, D * 2, -W + 0.01, 0, 0, bb, { solid: false });
    box(room, g, 0.02, 0.08, D * 2, W - 0.01, 0, 0, bb, { solid: false });
  }

  // 문 만들기. wallZ: 문이 붙은 벽의 z, facing: 방 안쪽 방향(+1 또는 -1)
  function makeDoor(room, hingeX, wallZ, facing, color, glowColor) {
    var g = room.group;
    var doorW = 0.9, doorH = 2.05;
    // 문틀
    var frameMat = mat(0x2a2522);
    var fz = wallZ + facing * 0.03;
    box(room, g, 0.07, doorH + 0.07, 0.06, hingeX - 0.035 * Math.sign(1), 0, fz, frameMat, { solid: false });
    box(room, g, 0.07, doorH + 0.07, 0.06, hingeX + doorW + 0.035, 0, fz, frameMat, { solid: false });
    box(room, g, doorW + 0.14, 0.07, 0.06, hingeX + doorW / 2, doorH, fz, frameMat, { solid: false });

    // 문 너머 (열리면 보이는 빛)
    var beyondMat = basic(0x000000);
    var beyond = new THREE.Mesh(new THREE.PlaneGeometry(doorW, doorH), beyondMat);
    beyond.position.set(hingeX + doorW / 2, doorH / 2, wallZ + facing * 0.012);
    if (facing < 0) beyond.rotation.y = Math.PI;
    g.add(beyond);

    // 문짝 (경첩을 기준으로 돌아감)
    var pivot = new THREE.Group();
    pivot.position.set(hingeX, 0, wallZ + facing * 0.04);
    g.add(pivot);
    var panelMat = mat(color, { r: 0.7 });
    var panel = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, 0.045), panelMat);
    panel.position.set(doorW / 2, doorH / 2, 0);
    pivot.add(panel);
    var knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), mat(0xb8a37a, { m: 0.8, r: 0.35 }));
    knob.position.set(doorW - 0.1, 1.0, facing * 0.05);
    pivot.add(knob);
    room.solids.push(panel);
    interactable(room, pivot, "door", "door", "");

    room.door = { pivot: pivot, beyond: beyond, glow: glowColor, facing: facing, open: 0, target: 0 };
    room.doorCenter = new THREE.Vector3(hingeX + doorW / 2 + room.offsetX, 1.0, wallZ);
  }

  // 종이 한 장 (바닥이나 책상 위)
  function paper(parent, w, d, x, y, z, tex, rotY, color) {
    var top = mat(color || 0xf4f1e8, tex ? { map: tex } : undefined);
    var side = mat(color || 0xf4f1e8);
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.006, d), [side, side, top, side, side, side]);
    mesh.position.set(x, y + 0.003, z);
    mesh.rotation.y = rotY || 0;
    parent.add(mesh);
    return mesh;
  }

  // 토끼 인형 (앉아 있는 자세)
  function makeBunny(worn) {
    var g = new THREE.Group();
    var fur = mat(worn ? 0x8d8579 : 0xfbf3ea, { r: 1 });
    var light = mat(worn ? 0x9b9387 : 0xfffaf4, { r: 1 });
    var inner = mat(worn ? 0x7a6a62 : 0xf6b8c4, { r: 1 });
    function ball(rad, m, x, y, z, sx, sy, sz) {
      var o = new THREE.Mesh(new THREE.SphereGeometry(rad, 16, 12), m);
      o.position.set(x, y, z); o.scale.set(sx || 1, sy || 1, sz || 1);
      g.add(o); return o;
    }
    // 몸통과 배
    ball(0.11, fur, 0, 0.105, 0, 1, 1.05, 0.9);
    ball(0.075, light, 0, 0.1, 0.045, 1, 1.1, 0.6);
    // 발 (앞으로 뻗음)과 발바닥
    [-1, 1].forEach(function (sd) {
      ball(0.04, fur, sd * 0.06, 0.028, 0.07, 1, 0.65, 1.5);
      ball(0.022, inner, sd * 0.06, 0.028, 0.128, 1, 1, 0.3);
      // 팔
      var arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.06, 4, 10), fur);
      arm.position.set(sd * 0.095, 0.135, 0.035); arm.rotation.set(-0.5, 0, sd * 0.45);
      g.add(arm);
    });
    // 꼬리
    ball(0.035, light, 0, 0.06, -0.1);
    // 머리와 주둥이
    ball(0.09, fur, 0, 0.28, 0, 1.05, 0.95, 0.95);
    ball(0.035, light, 0, 0.262, 0.068, 1.35, 0.8, 0.8);
    ball(0.009, inner, 0, 0.276, 0.098);
    // 눈 (낡은 인형은 한쪽이 다른 단추로 바뀜)
    var eyeMat = mat(0x111111, { r: 0.25 });
    ball(0.011, eyeMat, 0.035, 0.298, 0.074);
    if (worn) {
      var btn = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.006, 12), mat(0x6b4a2e, { r: 0.5 }));
      btn.position.set(-0.035, 0.298, 0.078); btn.rotation.x = Math.PI / 2 - 0.2; g.add(btn);
    } else {
      ball(0.011, eyeMat, -0.035, 0.298, 0.074);
      // 볼터치
      ball(0.012, inner, -0.055, 0.27, 0.065, 1, 0.7, 0.4);
      ball(0.012, inner, 0.055, 0.27, 0.065, 1, 0.7, 0.4);
    }
    // 귀 (안쪽 분홍), 낡은 인형은 한쪽 귀가 축 처짐
    var earGeo = new THREE.CapsuleGeometry(0.028, 0.12, 4, 12);
    var earInGeo = new THREE.CapsuleGeometry(0.016, 0.095, 4, 10);
    [-1, 1].forEach(function (sd) {
      var pivot = new THREE.Group();
      pivot.position.set(sd * 0.04, 0.345, -0.005);
      var ear = new THREE.Mesh(earGeo, fur);
      ear.position.y = 0.085; ear.scale.set(1, 1, 0.45);
      var earIn = new THREE.Mesh(earInGeo, inner);
      earIn.position.set(0, 0.085, 0.009); earIn.scale.set(1, 1, 0.35);
      pivot.add(ear, earIn);
      if (worn && sd > 0) { pivot.rotation.set(0.3, 0, -1.9); pivot.scale.set(0.9, 0.85, 0.9); }
      else pivot.rotation.z = -sd * 0.18;
      g.add(pivot);
    });
    // 목에 맨 리본
    var ribbon = mat(worn ? 0x7c7c7c : 0xff7fa0, { r: 0.6 });
    var collar = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.009, 6, 20), ribbon);
    collar.rotation.x = Math.PI / 2; collar.position.y = 0.205; g.add(collar);
    ball(0.026, ribbon, -0.026, 0.205, 0.07, 1.2, 0.8, 0.45);
    ball(0.026, ribbon, 0.026, 0.205, 0.07, 1.2, 0.8, 0.45);
    ball(0.011, ribbon, 0, 0.205, 0.078);
    if (worn) {
      // 덧댄 천 조각과 바느질 자국
      var patch = ball(0.032, mat(0x5f6a73, { r: 1 }), 0.062, 0.12, 0.077, 1, 1, 0.25);
      patch.lookAt(0.124, 0.135, 0.154);
      var stitch = mat(0x2b2620);
      for (var k = 0; k < 4; k++) {
        var st = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.016, 0.003), stitch);
        var a = k / 4 * Math.PI * 2 + 0.4;
        st.position.set(0.062 + Math.cos(a) * 0.03, 0.12 + Math.sin(a) * 0.03, 0.084);
        st.rotation.z = a; g.add(st);
      }
    }
    return g;
  }

  // 깃털 모양 (위쪽 끝이 0, 아래로 늘어짐)
  function featherGeo(len, wid) {
    var sh = new THREE.Shape();
    sh.moveTo(0, 0);
    sh.bezierCurveTo(wid, -len * 0.2, wid * 0.95, -len * 0.75, 0, -len);
    sh.bezierCurveTo(-wid * 0.95, -len * 0.75, -wid, -len * 0.2, 0, 0);
    return new THREE.ShapeGeometry(sh, 10);
  }

  // 드림캐처
  function makeDreamcatcher(worn) {
    var g = new THREE.Group();
    var R = 0.16;
    // 고리에 감은 실 무늬
    var wrapTex = canvasTex(128, 16, function (c, w, h) {
      c.fillStyle = worn ? "#5e5244" : "#c8955a"; c.fillRect(0, 0, w, h);
      c.strokeStyle = worn ? "#4a4036" : "#a8743f"; c.lineWidth = 2;
      for (var x = -16; x < w + 16; x += 4) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x + 8, h); c.stroke(); }
    });
    if (wrapTex) { wrapTex.wrapS = wrapTex.wrapT = THREE.RepeatWrapping; wrapTex.repeat.set(8, 1); }
    var ringMat = mat(0xffffff, { r: 0.85, map: wrapTex || undefined });
    if (!wrapTex) ringMat.color.setHex(worn ? 0x5e5244 : 0xc8955a);
    var ring = new THREE.Mesh(new THREE.TorusGeometry(R, 0.014, 8, 48), ringMat);
    g.add(ring);
    // 걸이 고리
    var loop = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.004, 6, 16), ringMat);
    loop.position.y = R + 0.02; g.add(loop);
    // 거미줄처럼 안쪽으로 감겨 들어가는 그물
    var webMat = new THREE.LineBasicMaterial({ color: worn ? 0x6d655a : 0xf3ecd8 });
    var N = 8, LV = 4, pts = [];
    function wp(l, i) {
      var a = (i + l * 0.5) / N * Math.PI * 2 + Math.PI / 2;
      var rr = R * (0.94 - l * 0.19) + (worn && l > 1 ? -0.012 : 0);
      return new THREE.Vector3(Math.cos(a) * rr, Math.sin(a) * rr - (worn ? l * 0.01 : 0), 0);
    }
    for (var l = 0; l < LV; l++) {
      for (var i = 0; i < N; i++) {
        if (worn && (i + l) % 3 === 0) continue;   // 끊어진 곳
        pts.push(wp(l, i), wp(l + 1, i));
        pts.push(wp(l + 1, i), wp(l, i + 1));
      }
    }
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), webMat));
    // 가운데 구슬
    var bead = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), mat(worn ? 0x55605d : 0x5fd0c8, { r: 0.3 }));
    bead.position.y = worn ? -0.03 : 0; g.add(bead);
    // 투명한 판 (조준이 잘 되도록)
    var hit = new THREE.Mesh(new THREE.CircleGeometry(R, 16), basic(0x000000, { opacity: 0 }));
    hit.material.depthWrite = false;
    g.add(hit);
    // 늘어뜨린 실, 구슬, 깃털
    var colors = worn ? [0x6a6258] : [0xff8fa3, 0x8fd3ff, 0xffd36e, 0xb59cff, 0x9be39b];
    var beadColors = [0xffffff, 0xff7fa0, 0x7fc7ff];
    var stringMat = mat(worn ? 0x5e5244 : 0xc8955a, { r: 0.9 });
    var n = worn ? 1 : 5;
    for (var k = 0; k < n; k++) {
      var x = (k - (n - 1) / 2) * 0.065;
      var top = -Math.sqrt(R * R - x * x);
      var len = worn ? 0.1 : 0.12 + (k % 2) * 0.05;
      var str = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, len, 4), stringMat);
      str.position.set(x, top - len / 2, 0); g.add(str);
      var bd = new THREE.Mesh(new THREE.SphereGeometry(0.01, 8, 6), mat(worn ? 0x6d655a : beadColors[k % 3], { r: 0.3 }));
      bd.position.set(x, top - len * 0.45, 0.002); g.add(bd);
      var fLen = worn ? 0.09 : 0.11 + (k % 2) * 0.02;
      var feather = new THREE.Mesh(featherGeo(fLen, worn ? 0.016 : 0.026),
        mat(colors[k % colors.length], { side: THREE.DoubleSide, r: 0.9 }));
      feather.position.set(x, top - len, 0.003);
      feather.rotation.z = worn ? 0.35 : (k - 2) * 0.06;
      if (worn) feather.scale.set(0.7, 1, 1);
      g.add(feather);
      var quill = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, fLen * 0.95, 4), mat(0xf6f1e4));
      quill.position.set(0, -fLen * 0.47, 0.001);
      feather.add(quill);
    }
    if (worn) {
      // 끊어져 늘어진 실
      var loose = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.3, 4), stringMat);
      loose.position.set(0.09, -0.3, 0); loose.rotation.z = 0.2; g.add(loose);
    }
    return g;
  }

  /* ------------------------------------------------------------------
   *  방 1 : 현재의 자취방 (어둡고 삭막함)
   * ------------------------------------------------------------------ */
  function newRoom(id, offsetX) {
    var room = {
      id: id, offsetX: offsetX, group: new THREE.Group(),
      solids: [], interactables: [], colliders: [], lights: {},
      relicsFound: 0, trashTotal: 0, trashDone: 0, trashMsgShown: false,
      reserved: []
    };
    room.group.position.x = offsetX;
    room.group.visible = false;
    scene.add(room.group);
    return room;
  }

  function buildRoom1() {
    var room = newRoom(1, 0);
    var g = room.group;
    var W = 2.6, D = 3.2, H = 2.5;
    makeRoomShell(room, {
      halfW: W, halfD: D, height: H,
      floorMat: mat(0x3b3229, { r: 0.9 }),
      ceilMat: mat(0x55595c),
      wallMat: mat(0x5a605f, { r: 1 }),
      baseMat: mat(0x2b2a28)
    });
    room.spawn = { x: 1.45, z: -2.35, yaw: Math.PI };
    room.endSpawn = { x: 1.45, z: -2.35, yaw: Math.PI };
    room.reserved.push({ x: 1.45, z: -2.4, r: 0.9 });

    makeDoor(room, 1.0, -D, 1, 0x6b5f55, 0xffe3a8);

    // 옷장
    var wardrobeColors = { wood: 0x3c3631, metal: 0x2a2724 };
    var wardA = placeModel(room, g, "bookcaseClosedDoors", -2.3, 0, -1.1, {
      box: { w: 1.0, h: 2.0, d: 0.6 }, rotY: Math.PI / 2, rough: 0.9, colors: wardrobeColors });
    var wardB = placeModel(room, g, "bookcaseClosedDoors", -2.3, 0, -0.1, {
      box: { w: 1.0, h: 2.0, d: 0.6 }, rotY: Math.PI / 2, rough: 0.9, colors: wardrobeColors });
    if (wardA && wardB) {
      addCollider(room, -2.6, -2.0, -1.6, 0.4);
    } else {
      box(room, g, 0.6, 2.0, 2.0, -2.3, 0, -0.6, mat(0x3c3631), { collide: true });
      box(room, g, 0.01, 1.8, 0.01, -1.995, 0.1, -0.6, mat(0x1f1c19), { solid: false });
    }

    // 책상과 의자 (Kenney 모델, 없으면 코드로 만든 모양)
    var desk1 = placeModel(room, g, "desk", -1.8, 0, -2.817, {
      fit: { axis: "y", size: 0.75 }, collide: true,
      colors: { wood: 0x4a4038, metal: 0x3a3d40 }
    });
    var chair1 = desk1 && placeModel(room, g, "chairDesk", -1.8, 0, -2.15, {
      fit: { axis: "y", size: 0.95 }, rotY: Math.PI + 0.2,
      colors: { carpet: 0x2d3033, metalMedium: 0x3a3d40 }
    });
    if (!desk1 || !chair1) {
      var deskMat = mat(0x4a4038);
      var steel = mat(0x3a3d40, { m: 0.6, r: 0.45 });
      rbox(room, g, 1.4, 0.035, 0.6, -1.8, 0.715, -2.85, deskMat, 0.008, { collide: true, n: 2 });
      // 철제 다리와 가로대
      [[-1.15, -3.1], [-1.15, -2.6]].forEach(function (p) {
        cyl(g, 0.016, 0.016, 0.715, p[0], 0, p[1], steel, 8);
      });
      box(room, g, 0.03, 0.03, 0.5, -1.15, 0.12, -2.85, steel, { solid: false });
      // 서랍장 (책상 왼쪽 아래)
      var drawerMat = mat(0x40372f);
      box(room, g, 0.42, 0.69, 0.56, -2.26, 0.02, -2.86, drawerMat, { solid: false });
      [0.05, 0.26, 0.47].forEach(function (dy) {
        rbox(room, g, 0.38, 0.19, 0.02, -2.26, dy, -2.57, mat(0x4f453b), 0.008, { solid: false, n: 2 });
        box(room, g, 0.12, 0.015, 0.02, -2.26, dy + 0.15, -2.55, steel, { solid: false });
      });
      // 바퀴 달린 사무용 의자
      var chairMat = mat(0x2d3033, { r: 0.9 });
      var chair = new THREE.Group();
      rbox(room, chair, 0.46, 0.07, 0.46, 0, 0.42, 0, chairMat, 0.03);
      rbox(room, chair, 0.44, 0.48, 0.06, 0, 0.56, 0.24, chairMat, 0.03);
      box(room, chair, 0.05, 0.16, 0.03, 0, 0.42, 0.24, steel, { solid: false });
      cyl(chair, 0.025, 0.025, 0.34, 0, 0.08, 0, steel, 10);
      for (var leg = 0; leg < 5; leg++) {
        var ang = leg / 5 * Math.PI * 2;
        var spoke = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.025, 0.26), steel);
        spoke.position.set(Math.sin(ang) * 0.13, 0.07, Math.cos(ang) * 0.13);
        spoke.rotation.y = ang; chair.add(spoke);
        var wheel = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), mat(0x151617));
        wheel.position.set(Math.sin(ang) * 0.25, 0.025, Math.cos(ang) * 0.25); chair.add(wheel);
      }
      chair.position.set(-1.8, 0, -2.15); chair.rotation.y = 0.2;
      g.add(chair);
    }
    addCollider(room, -2.03, -1.57, -2.38, -1.92);

    // 노트북 (살펴보기)
    var laptop = new THREE.Group();
    var laptopModel = placeModel(room, laptop, "laptop", 0, 0, 0, {
      fit: { axis: "x", size: 0.36 }, solid: false,
      colors: { metal: 0x3a3d40, metalDark: 0x1c1e21, metalMedium: 0x2b2d30 } });
    if (!laptopModel) box(room, laptop, 0.34, 0.025, 0.24, 0, 0, 0, mat(0x2b2d30, { m: 0.4, r: 0.5 }));
    var badge = canvasTex(64, 96, function (c, w, h) {
      c.fillStyle = "#e9e6df"; c.fillRect(0, 0, w, h);
      c.fillStyle = "#3e5d8a"; c.fillRect(0, 0, w, 18);
      c.fillStyle = "#b8b0a3"; c.fillRect(16, 26, 32, 38);
      c.fillStyle = "#555"; c.fillRect(12, 72, 40, 5); c.fillRect(18, 82, 28, 4);
    });
    if (laptopModel) paper(laptop, 0.06, 0.09, 0.07, 0.03, 0.06, badge, 0.3, 0xe9e6df);   // 키보드 위
    else paper(laptop, 0.06, 0.09, 0.05, 0.025, 0.02, badge, 0.3, 0xe9e6df);
    laptop.position.set(-1.6, 0.75, -2.88);
    g.add(laptop);
    interactable(room, laptop, "examine", "laptop", S.room1.examine.laptop.name);

    // 유물 1 : 약봉지 뭉치 (책상 위)
    var pills = new THREE.Group();
    var bagMat = mat(0xf2f2ee, { r: 0.6 });
    for (var i = 0; i < 9; i++) {
      var b = box(room, pills, 0.11, 0.012, 0.15,
        (Math.random() - 0.5) * 0.05, i * 0.013, (Math.random() - 0.5) * 0.05, bagMat);
      b.rotation.y = (Math.random() - 0.5) * 0.5;
    }
    var band = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.004, 4, 16), mat(0xc2553f));
    band.rotation.x = Math.PI / 2; band.position.y = 0.06; band.scale.set(1, 1.3, 1); pills.add(band);
    pills.position.set(-2.2, 0.75, -2.85);
    g.add(pills);
    interactable(room, pills, "relic", "pills", S.room1.relics.pills.name);

    // 유물 3 : 회사 수첩 (책상 위)
    var planner = new THREE.Group();
    var plannerTex = canvasTex(96, 128, function (c, w, h) {
      c.fillStyle = "#1f2a3a"; c.fillRect(0, 0, w, h);
      c.fillStyle = "#c9c9c9"; c.fillRect(10, 12, 30, 8);
      c.font = "bold 14px sans-serif"; c.fillText("2026", 10, 112);
    });
    var pm = mat(0x1f2a3a);
    var pmTop = mat(0xffffff, { map: plannerTex || undefined });
    var pmesh = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.022, 0.21), [pm, pm, plannerTex ? pmTop : pm, pm, mat(0xeeeeee), pm]);
    pmesh.position.y = 0.011; planner.add(pmesh);
    planner.position.set(-1.27, 0.75, -2.8); planner.rotation.y = -0.25;
    g.add(planner);
    interactable(room, planner, "relic", "planner", S.room1.relics.planner.name);

    // 택배 상자 (살펴보기)
    var pkg = new THREE.Group();
    var pkgModel = placeModel(room, pkg, "cardboardBoxClosed", 0, 0, 0, {
      box: { w: 0.5, h: 0.35, d: 0.4 }, rotY: Math.PI, solid: false, colors: { wood: 0x8c6a45, woodDark: 0x6e5236 } });
    if (!pkgModel) box(room, pkg, 0.5, 0.35, 0.4, 0, 0, 0, mat(0x8c6a45));
    var note = canvasTex(64, 48, function (c, w, h) {
      c.fillStyle = "#fff59a"; c.fillRect(0, 0, w, h);
      c.fillStyle = "#555"; for (var k = 0; k < 3; k++) c.fillRect(8, 12 + k * 10, 40 + (k % 2) * 8, 3);
    });
    paper(pkg, 0.12, 0.09, 0.05, 0.35, 0, note, 0.2, 0xfff59a);
    pkg.position.set(0.15, 0, -2.85);
    g.add(pkg);
    addCollider(room, -0.1, 0.4, -3.05, -2.65);
    interactable(room, pkg, "examine", "package", S.room1.examine.package.name);

    // 쓰레기통 (책상과 택배 상자 사이)
    placeModel(room, g, "trashcan", -0.7, 0, -2.98, {
      fit: { axis: "y", size: 0.45 }, collide: true, colors: { metal: 0x55595c, metalDark: 0x3a3d40 } });

    // 서랍장 (남쪽 벽, Quaternius 모델)
    placeModel(room, g, "qDrawer_1", 0.45, 0, 2.93, {
      fit: { axis: "x", size: 1.2 }, rotY: Math.PI, collide: true, rough: 0.9,
      colors: { Wood: 0x3c3631, Wood_Dark: 0x262220, Wood_Light: 0x4d443c } });

    // 바닥 러그 (칙칙한 사각)
    placeRug(room, g, "rugRectangle", -0.4, 0.4, {
      fit: { axis: "x", size: 1.8 }, rotY: Math.PI / 2, rough: 1,
      colors: { carpet: 0x3b3d3f, carpetDarker: 0x2b2d2f } });

    // 침대 (Kenney 모델, 없으면 코드로 만든 모양)
    var bed1 = placeModel(room, g, "bedSingle", -2.05, 0, 2.07, {
      fit: { axis: "z", size: 2.1 }, rotY: Math.PI, collide: true,
      colors: { wood: 0x332c26, metal: 0x3a3d40, carpetWhite: 0x5e5c58, carpet: 0x3f4652 }
    });
    if (!bed1) {
      var frameMat = mat(0x332c26);
      rbox(room, g, 1.0, 0.22, 2.15, -2.05, 0.08, 2.07, frameMat, 0.015, { collide: true, n: 2 });
      [[-2.5, 1.04], [-1.6, 1.04], [-2.5, 3.1], [-1.6, 3.1]].forEach(function (p) {
        box(room, g, 0.06, 0.08, 0.06, p[0], 0, p[1], frameMat, { solid: false });
      });
      rbox(room, g, 0.96, 0.16, 2.08, -2.05, 0.3, 2.07, mat(0x4d4a46), 0.05);
      // 대충 덮어 둔 이불 (침대 옆으로 흘러내림)
      var duvetMat = mat(0x3f4652, { r: 1 });
      var duvet = new THREE.Group();
      rbox(room, duvet, 1.02, 0.07, 1.35, 0, 0, 0, duvetMat, 0.03);
      rbox(room, duvet, 0.05, 0.26, 1.2, 0.5, -0.22, -0.02, duvetMat, 0.024);
      rbox(room, duvet, 1.0, 0.05, 0.2, 0.0, 0.045, 0.62, mat(0x4a5260, { r: 1 }), 0.024);
      duvet.position.set(-2.02, 0.45, 1.66); duvet.rotation.set(0, 0.06, -0.02);
      g.add(duvet);
      var pillow = rbox(room, g, 0.6, 0.12, 0.36, -2.1, 0.44, 2.85, mat(0x6c6c69, { r: 1 }), 0.055);
      pillow.rotation.set(0.05, -0.08, 0);
    }

    // 유물 4 : 해진 토끼 인형 (베개 옆)
    var oldDoll = makeBunny(true);
    oldDoll.position.set(-1.8, 0.47, 2.78);
    oldDoll.rotation.set(-0.1, 2.3, -0.25);
    g.add(oldDoll);
    interactable(room, oldDoll, "relic", "oldDoll", S.room1.relics.oldDoll.name);

    // 유물 2 : 병원 서류 봉투 (침대 옆 바닥)
    var bills = new THREE.Group();
    var envTex = canvasTex(96, 64, function (c, w, h) {
      c.fillStyle = "#e8e0cf"; c.fillRect(0, 0, w, h);
      c.fillStyle = "#3a6ea5"; c.fillRect(6, 6, 30, 6);
      c.fillStyle = "#777"; c.fillRect(40, 30, 44, 4); c.fillRect(40, 40, 36, 4);
    });
    var diagTex = canvasTex(96, 128, function (c, w, h) {
      paperLines(c, w, h, "#f7f5ee", "#888", 9);
      c.fillStyle = "#222"; c.font = "bold 13px sans-serif"; c.fillText("진 단 서", 26, 16);
      c.strokeStyle = "#c33"; c.lineWidth = 2; c.beginPath(); c.arc(76, 110, 10, 0, 7); c.stroke();
    });
    for (var e = 0; e < 5; e++) {
      paper(bills, 0.22, 0.12, (Math.random() - 0.5) * 0.2, e * 0.007, (Math.random() - 0.5) * 0.15,
        envTex, (Math.random() - 0.5) * 1.2, 0xe8e0cf);
    }
    paper(bills, 0.2, 0.28, 0.05, 0.04, 0.02, diagTex, 0.4);
    bills.position.set(-1.25, 0, 2.75);
    g.add(bills);
    interactable(room, bills, "relic", "bills", S.room1.relics.bills.name);
    room.reserved.push({ x: -1.25, z: 2.75, r: 0.35 });

    // 유물 5 : 휴대폰 (침대 옆 바닥, 꺼져 있음)
    var phone = new THREE.Group();
    var screenTex = canvasTex(40, 80, function (c, w, h) {
      c.fillStyle = "#050506"; c.fillRect(0, 0, w, h);
      c.fillStyle = "#1a1a1d"; c.fillRect(2, 2, w - 4, 6);
    });
    var pBody = mat(0x1d1e22, { m: 0.5, r: 0.4 });
    var pScreen = mat(0x050506, { map: screenTex || undefined, r: 0.15 });
    var phoneMesh = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.009, 0.155), [pBody, pBody, pScreen, pBody, pBody, pBody]);
    phoneMesh.position.y = 0.005;
    phone.add(phoneMesh);
    phone.position.set(-1.35, 0, 1.25); phone.rotation.y = 0.7;
    g.add(phone);
    interactable(room, phone, "relic", "phone", S.room1.relics.phone.name);
    room.reserved.push({ x: -1.35, z: 1.25, r: 0.3 });

    // 작은 냉장고 (살펴보기)
    var fridge = new THREE.Group();
    var fridgeModel = placeModel(room, fridge, "kitchenFridgeSmall", 0, 0, 0, {
      fit: { axis: "x", size: 0.6 }, rotY: Math.PI, solid: false,
      colors: { metalLight: 0xb9bcbd, metalDark: 0x55595c, glass: 0x1c2328, metal: 0x8c9093 }
    });
    if (fridgeModel) {
      fridge.position.set(2.25, 0, 2.97);
      g.add(fridge);
      addCollider(room, 1.95, 2.55, 2.76, 3.18);
    } else {
      box(room, fridge, 0.6, 0.85, 0.6, 0, 0, 0, mat(0xb9bcbd, { r: 0.4, m: 0.2 }));
      box(room, fridge, 0.03, 0.25, 0.03, -0.22, 0.45, -0.31, mat(0x777777), { solid: false });
      fridge.position.set(2.25, 0, 2.78);
      g.add(fridge);
      addCollider(room, 1.95, 2.55, 2.48, 3.08);
    }
    interactable(room, fridge, "examine", "fridge", S.room1.examine.fridge.name);

    // 창문 (동쪽 벽, 살펴보기)
    var win = new THREE.Group();
    var winTex = canvasTex(128, 96, function (c, w, h) {
      var grd = c.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, "#0b1220"); grd.addColorStop(1, "#1c2a40");
      c.fillStyle = grd; c.fillRect(0, 0, w, h);
      for (var k = 0; k < 14; k++) {
        c.fillStyle = Math.random() < 0.5 ? "#d9c27a" : "#6b7ea0";
        c.fillRect(Math.random() * w, h * 0.55 + Math.random() * h * 0.4, 3, 3);
      }
      c.fillStyle = "#e8edf5"; c.beginPath(); c.arc(w * 0.75, h * 0.2, 7, 0, 7); c.fill();
    });
    var glass = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.0), basic(0x9fb0d0, { map: winTex || undefined }));
    glass.rotation.y = -Math.PI / 2;
    win.add(glass);
    var wf = mat(0xcfd3d6);
    box(room, win, 0.05, 0.05, 1.4, 0, -0.52, 0, wf, { solid: false });
    box(room, win, 0.05, 0.05, 1.4, 0, 0.5, 0, wf, { solid: false });
    box(room, win, 0.05, 1.05, 0.05, 0, -0.52, -0.67, wf, { solid: false });
    box(room, win, 0.05, 1.05, 0.05, 0, -0.52, 0.67, wf, { solid: false });
    box(room, win, 0.05, 1.05, 0.04, 0, -0.52, 0, wf, { solid: false });
    win.position.set(W - 0.02, 1.5, -0.6);
    g.add(win);
    interactable(room, win, "examine", "window", S.room1.examine.window.name);

    // 낡은 드림캐처 (창가, 살펴보기)
    var dc = makeDreamcatcher(true);
    dc.position.set(W - 0.06, 1.85, 0.8);
    dc.rotation.y = -Math.PI / 2;
    g.add(dc);
    interactable(room, dc, "examine", "dreamcatcher", S.room1.examine.dreamcatcher.name);

    // 빨래 건조대
    var rackMat = mat(0x9a9ea2, { m: 0.6, r: 0.4 });
    var rack = new THREE.Group();
    [-0.42, 0.42].forEach(function (x) {
      var leg = cyl(rack, 0.012, 0.012, 1.1, x, 0, 0, rackMat, 6);
      leg.rotation.z = x > 0 ? -0.05 : 0.05;
    });
    var bar = cyl(rack, 0.01, 0.01, 0.9, 0, 1.05, 0, rackMat, 6);
    bar.rotation.z = Math.PI / 2; bar.position.y = 1.05;
    [0x3d4a5c, 0x55504a, 0x2b2b2b].forEach(function (cc, k) {
      box(room, rack, 0.25, 0.55, 0.02, -0.28 + k * 0.28, 0.5, 0, mat(cc, { side: THREE.DoubleSide }));
    });
    rack.position.set(1.0, 0, 1.3);
    g.add(rack);
    addCollider(room, 0.55, 1.45, 1.15, 1.45);

    // 형광등 (꺼져 있음)
    if (!placeModel(room, g, "lampSquareCeiling", 0, H - 0.35, 0, {
      fit: { axis: "y", size: 0.35 }, solid: false, colors: { lamp: 0x8c8f92, metal: 0x55595c } })) {
      box(room, g, 1.0, 0.04, 0.15, 0, H - 0.05, 0, mat(0x8c8f92), { solid: false });
    }

    // 조명
    var L = room.lights;
    L.hemi = new THREE.HemisphereLight(0x6d7a99, 0x1b1712, 0.55);
    L.moon = new THREE.DirectionalLight(0x8fa6d6, 0.55);
    L.moon.position.set(W + 3, 3, -0.6); L.moon.target.position.set(0, 0, 0.3);
    L.windowGlow = new THREE.PointLight(0x5d74a8, 0.6, 4, 2);
    L.windowGlow.position.set(W - 0.4, 1.5, -0.6);
    g.add(L.hemi, L.moon, L.moon.target, L.windowGlow);
    room.setLighting = function (mode) {
      if (mode === "ending") {
        L.hemi.intensity = 0.32; L.moon.intensity = 0.35; L.windowGlow.intensity = 0.35;
        playerLight.color.setHex(0x7f8db0); playerLight.intensity = 0.7;
        scene.fog = new THREE.FogExp2(0x030407, 0.16);
        scene.background = new THREE.Color(0x030407);
      } else {
        L.hemi.intensity = 0.55; L.moon.intensity = 0.55; L.windowGlow.intensity = 0.6;
        playerLight.color.setHex(0x9aa8c8); playerLight.intensity = 1.0;
        scene.fog = new THREE.FogExp2(0x06080c, 0.1);
        scene.background = new THREE.Color(0x06080c);
      }
    };

    room.story = S.room1;
    room.trashKinds = ["can", "paper", "noodle", "bottle", "medbag", "bag", "delivery", "tissue", "medbag", "can", "paper"];
    room.trashCount = 26;
    return room;
  }

  /* ------------------------------------------------------------------
   *  방 2 : 과거, 본가의 어린 시절 방 (밝고 따뜻함)
   * ------------------------------------------------------------------ */
  function buildRoom2() {
    var room = newRoom(2, ROOM2_OFFSET);
    var g = room.group;
    var W = 2.5, D = 2.5, H = 2.5;
    var wallTex = canvasTex(128, 128, function (c, w, h) {
      c.fillStyle = "#f7e7bf"; c.fillRect(0, 0, w, h);
      c.fillStyle = "#f2d9a0";
      for (var y = 0; y < h; y += 32) for (var x = (y / 32 % 2) * 16; x < w; x += 32) {
        c.beginPath(); c.arc(x + 8, y + 8, 4, 0, 7); c.fill();
      }
    });
    if (wallTex) { wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping; wallTex.repeat.set(6, 3); }
    var floorTex = canvasTex(128, 128, function (c, w, h) {
      for (var y = 0; y < h; y += 16) {
        c.fillStyle = (y / 16) % 2 ? "#d8b07c" : "#cfa671"; c.fillRect(0, y, w, 16);
        c.fillStyle = "#b98f5d"; c.fillRect(0, y + 15, w, 1);
      }
    });
    if (floorTex) { floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(3, 3); }
    makeRoomShell(room, {
      halfW: W, halfD: D, height: H,
      floorMat: mat(0xffffff, { map: floorTex || undefined, r: 0.7 }),
      ceilMat: mat(0xfff8ec),
      wallMat: mat(0xffffff, { map: wallTex || undefined, r: 1 }),
      baseMat: mat(0xffffff)
    });
    room.spawn = { x: -1.45 + ROOM2_OFFSET, z: 1.85, yaw: 0 };
    room.reserved.push({ x: -1.45 + ROOM2_OFFSET, z: 1.9, r: 0.9 });

    makeDoor(room, -1.9, D, -1, 0xf3efe6, 0x0a0e18);

    // 러그
    if (!placeRug(room, g, "rugRound", 0.1, 0.2, {
      fit: { axis: "x", size: 2.2 }, rough: 1, colors: { carpet: 0xf4a7b9, carpetDarker: 0xffc7d6 } })) {
      var rug = new THREE.Mesh(new THREE.CircleGeometry(1.1, 32), mat(0xf4a7b9));
      rug.rotation.x = -Math.PI / 2; rug.position.set(0.1, 0.004, 0.2); g.add(rug);
    }

    // 침대 (Kenney 모델, 없으면 코드로 만든 모양)
    var bed2 = placeModel(room, g, "bedSingle", -2.0, 0, -1.65, {
      fit: { axis: "z", size: 1.6 }, collide: true, rough: 0.9,
      colors: { wood: 0xe8d2b0, metal: 0xd9c3a0, carpetWhite: 0xfff6fa, carpet: 0xffb3c6 }
    });
    if (!bed2) {
      var woodMat = mat(0xe8d2b0, { r: 0.7 });
      rbox(room, g, 0.9, 0.17, 1.6, -2.0, 0.08, -1.65, woodMat, 0.03, { collide: true });
      [[-2.4, -2.4], [-1.6, -2.4], [-2.4, -0.9], [-1.6, -0.9]].forEach(function (p) {
        cyl(g, 0.03, 0.025, 0.1, p[0], 0, p[1], woodMat, 10);
      });
      // 머리판과 발판 (윗부분이 둥근 나무 판)
      rbox(room, g, 0.96, 0.62, 0.06, -2.0, 0, -2.47, woodMat, 0.028, { solid: false });
      var rail = cyl(g, 0.035, 0.035, 0.98, -2.0, 0, -2.47, woodMat, 14);
      rail.rotation.z = Math.PI / 2; rail.position.y = 0.62;
      rbox(room, g, 0.96, 0.4, 0.05, -2.0, 0, -0.83, woodMat, 0.024, { solid: false });
      [-2.47, -1.53].forEach(function (x) {
        var knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 10), woodMat);
        knob.position.set(x, 0.66, -2.47); g.add(knob);
      });
      rbox(room, g, 0.88, 0.12, 1.54, -2.0, 0.25, -1.65, mat(0xffffff, { r: 0.95 }), 0.045);
      // 물방울무늬 이불, 위쪽을 접어 둠
      var dotTex = canvasTex(64, 64, function (c, w, h) {
        c.fillStyle = "#ffb3c6"; c.fillRect(0, 0, w, h);
        c.fillStyle = "#fff4f7";
        for (var y = 0; y < h; y += 16) for (var x = (y / 16 % 2) * 8; x < w; x += 16) {
          c.beginPath(); c.arc(x + 4, y + 4, 2.2, 0, 7); c.fill();
        }
      });
      if (dotTex) { dotTex.wrapS = dotTex.wrapT = THREE.RepeatWrapping; dotTex.repeat.set(9, 9); }
      var quiltMat = mat(dotTex ? 0xffffff : 0xffb3c6, { map: dotTex || undefined, r: 1 });
      rbox(room, g, 0.94, 0.06, 1.12, -1.98, 0.36, -1.39, quiltMat, 0.028);
      rbox(room, g, 0.04, 0.2, 1.06, -1.52, 0.2, -1.39, quiltMat, 0.018, { solid: false });
      rbox(room, g, 0.94, 0.045, 0.16, -1.98, 0.405, -1.9, mat(0xfff4f7, { r: 1 }), 0.02);
      var pillow2 = rbox(room, g, 0.5, 0.1, 0.3, -2.0, 0.37, -2.25, mat(0xfff6fa, { r: 1 }), 0.045);
      pillow2.rotation.y = 0.05;
    }

    // 침대 머리 쪽 쿠션
    if (bed2) {
      var cushion = placeModel(room, g, "pillow", -2.2, 0.3, -2.3, {
        fit: { axis: "x", size: 0.34 }, rotY: 0.15, solid: false, colors: { carpet: 0xffc7d6 } });
    }

    // 유물 : 새 토끼 인형 (침대 위)
    var newDoll = makeBunny(false);
    newDoll.position.set(-1.85, bed2 ? 0.37 : 0.42, -1.95);
    newDoll.rotation.y = 0.5;
    g.add(newDoll);
    interactable(room, newDoll, "relic", "newDoll", S.room2.relics.newDoll.name);

    // 유물 : 드림캐처 (침대 위 벽)
    var dc = makeDreamcatcher(false);
    dc.position.set(-W + 0.06, 1.6, -1.6);
    dc.rotation.y = Math.PI / 2;
    g.add(dc);
    room.dreamcatcher = dc;
    interactable(room, dc, "relic", "dreamcatcher", S.room2.relics.dreamcatcher.name);

    // 책상과 작은 의자
    var desk2 = placeModel(room, g, "desk", 1.1, 0, -2.183, {
      fit: { axis: "y", size: 0.62 }, collide: true, rough: 0.7,
      colors: { wood: 0xf0e2c8, metal: 0xd9c3a0 }
    });
    if (!desk2) {
      var deskMat = mat(0xf0e2c8, { r: 0.7 });
      rbox(room, g, 1.2, 0.04, 0.5, 1.1, 0.58, -2.2, deskMat, 0.015, { collide: true, n: 2 });
      [[0.56, -2.4], [1.64, -2.4], [0.56, -2.0], [1.64, -2.0]].forEach(function (p) {
        cyl(g, 0.022, 0.016, 0.58, p[0], 0, p[1], deskMat, 10);
      });
      box(room, g, 1.04, 0.1, 0.02, 1.1, 0.48, -2.42, deskMat, { solid: false });
    }
    // 연필꽂이와 크레파스
    var cup = cyl(g, 0.035, 0.03, 0.08, 0.62, 0.62, -2.35, mat(0x8fd3ff, { r: 0.6 }), 14);
    [0xff3b3b, 0x3b7bff, 0xffd400, 0x33bb44].forEach(function (cc, k) {
      var cr = cyl(g, 0.006, 0.006, 0.11, 0.62 + (k % 2 - 0.5) * 0.025, 0.63, -2.35 + (k < 2 ? -0.012 : 0.012), mat(cc), 6);
      cr.rotation.set((k - 1.5) * 0.12, 0, (k % 2 - 0.5) * 0.25);
    });
    // 동그란 아이용 의자
    var chair2 = placeModel(room, g, "chairRounded", 1.1, 0, -1.65, {
      fit: { axis: "y", size: 0.72 }, rotY: Math.PI, rough: 0.6,
      colors: { wood: 0x9fd0e6 }
    });
    if (!chair2) {
      var stoolMat = mat(0x9fd0e6, { r: 0.6 });
      cyl(g, 0.17, 0.16, 0.045, 1.1, 0.3, -1.65, stoolMat, 20);
      for (var sl = 0; sl < 4; sl++) {
        var sa = sl / 4 * Math.PI * 2 + Math.PI / 4;
        var sleg = cyl(g, 0.016, 0.018, 0.32, 1.1 + Math.cos(sa) * 0.11, 0, -1.65 + Math.sin(sa) * 0.11, stoolMat, 8);
        sleg.rotation.set(-Math.sin(sa) * 0.12, 0, Math.cos(sa) * 0.12);
      }
    }
    addCollider(room, 0.93, 1.27, -1.82, -1.48);

    // 공부 스탠드 (살펴보기)
    var lamp = new THREE.Group();
    var lampModel = placeModel(room, lamp, "lampRoundTable", 0, 0, 0, {
      fit: { axis: "y", size: 0.42 }, solid: false, rough: 0.6,
      colors: { metal: 0xffd36e, lamp: 0xfff1c4 }, glow: { lamp: [0xffe9a0, 0.6] } });
    if (!lampModel) {
      cyl(lamp, 0.07, 0.08, 0.02, 0, 0, 0, mat(0xffd36e));
      var arm = cyl(lamp, 0.01, 0.01, 0.35, 0, 0.02, 0, mat(0xffd36e));
      var shade = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.12, 16, 1, true), mat(0xffd36e, { emissive: 0xffe9a0, ei: 0.6, side: THREE.DoubleSide }));
      shade.position.set(0, 0.38, 0.03); shade.rotation.x = 0.4;
      lamp.add(shade);
    }
    lamp.position.set(1.55, 0.62, -2.3);
    g.add(lamp);
    interactable(room, lamp, "examine", "lamp", S.room2.examine.lamp.name);

    // 유물 : 크레파스 그림 (책상 위)
    var drawTex = canvasTex(160, 120, function (c, w, h) {
      c.fillStyle = "#fffdf6"; c.fillRect(0, 0, w, h);
      c.fillStyle = "#ffcf3f"; c.beginPath(); c.arc(130, 22, 14, 0, 7); c.fill();
      c.fillStyle = "#7ccf6a"; c.fillRect(0, 92, w, 28);
      var people = [[38, "#3a6ee8", 1.15], [80, "#ff6f8f", 1.05], [118, "#ff9f1a", 0.7]];
      c.lineWidth = 3; c.lineCap = "round";
      people.forEach(function (p) {
        var x = p[0], s = p[2], top = 92 - 60 * s;
        c.strokeStyle = p[1]; c.fillStyle = p[1];
        c.beginPath(); c.arc(x, top + 8 * s, 8 * s, 0, 7); c.stroke();
        c.beginPath(); c.moveTo(x, top + 16 * s); c.lineTo(x, top + 40 * s); c.stroke();
        c.beginPath(); c.moveTo(x - 16, top + 24 * s); c.lineTo(x + 16, top + 24 * s); c.stroke();
        c.beginPath(); c.moveTo(x, top + 40 * s); c.lineTo(x - 7, 92); c.moveTo(x, top + 40 * s); c.lineTo(x + 7, 92); c.stroke();
        c.beginPath(); c.arc(x, top + 9 * s, 4 * s, 0.2, Math.PI - 0.2); c.stroke();
      });
      c.fillStyle = "#333"; c.font = "bold 14px sans-serif"; c.fillText("우리 가족", 46, 112);
    });
    var drawing = new THREE.Group();
    paper(drawing, 0.3, 0.22, 0, 0, 0, drawTex, 0, 0xfffdf6);
    drawing.position.set(0.85, 0.62, -2.15); drawing.rotation.y = 0.15;
    g.add(drawing);
    interactable(room, drawing, "relic", "drawing", S.room2.relics.drawing.name);

    // 유물 : 시험지 85점 (바닥)
    var testTex = canvasTex(120, 168, function (c, w, h) {
      paperLines(c, w, h, "#fbfbf6", "#9aa", 10);
      c.fillStyle = "#333"; c.font = "bold 12px sans-serif"; c.fillText("수학 시험", 10, 16);
      c.strokeStyle = "#e0281e"; c.lineWidth = 3;
      c.beginPath(); c.arc(86, 40, 22, 0, 7); c.stroke();
      c.fillStyle = "#e0281e"; c.font = "bold 24px sans-serif"; c.fillText("85", 72, 49);
    });
    var test = new THREE.Group();
    paper(test, 0.21, 0.29, 0, 0, 0, testTex, 0, 0xfbfbf6);
    test.position.set(0.5, 0, 0.9); test.rotation.y = -0.4;
    g.add(test);
    interactable(room, test, "relic", "test", S.room2.relics.test.name);
    room.reserved.push({ x: 0.5 + ROOM2_OFFSET, z: 0.9, r: 0.35 });

    // 유물 : 일기장 (바닥)
    var diary = new THREE.Group();
    var dTex = canvasTex(96, 128, function (c, w, h) {
      c.fillStyle = "#b07ad8"; c.fillRect(0, 0, w, h);
      c.fillStyle = "#ffe27a"; c.beginPath();
      for (var k = 0; k < 5; k++) {
        var a = -Math.PI / 2 + k * Math.PI * 2 / 5;
        c.lineTo(48 + Math.cos(a) * 18, 50 + Math.sin(a) * 18);
        a += Math.PI / 5;
        c.lineTo(48 + Math.cos(a) * 8, 50 + Math.sin(a) * 8);
      }
      c.fill();
      c.fillStyle = "#fff"; c.font = "bold 14px sans-serif"; c.fillText("일기장", 26, 104);
    });
    var dm = mat(0xb07ad8);
    var dmesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.21), [dm, dm, dTex ? mat(0xffffff, { map: dTex }) : dm, dm, mat(0xfffaf0), dm]);
    dmesh.position.y = 0.015; diary.add(dmesh);
    box(room, diary, 0.02, 0.035, 0.04, 0.085, 0, 0, mat(0xd4af37, { m: 0.8, r: 0.3 }), { solid: false });
    diary.position.set(-1.15, 0, -0.45); diary.rotation.y = 0.6;
    g.add(diary);
    interactable(room, diary, "relic", "diary", S.room2.relics.diary.name);
    room.reserved.push({ x: -1.15 + ROOM2_OFFSET, z: -0.45, r: 0.35 });

    // 창문 (북쪽 벽, 살펴보기)
    var win = new THREE.Group();
    var skyTex = canvasTex(128, 96, function (c, w, h) {
      var grd = c.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, "#9fd4ff"); grd.addColorStop(1, "#e9f6ff");
      c.fillStyle = grd; c.fillRect(0, 0, w, h);
      c.fillStyle = "#ffffff";
      [[30, 30], [90, 22]].forEach(function (p) {
        c.beginPath(); c.arc(p[0], p[1], 10, 0, 7); c.arc(p[0] + 12, p[1] + 2, 12, 0, 7); c.arc(p[0] + 26, p[1], 9, 0, 7); c.fill();
      });
      c.fillStyle = "#7fcf6f"; c.fillRect(0, h * 0.8, w, h * 0.2);
    });
    var glass = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.0), basic(0xffffff, { map: skyTex || undefined }));
    win.add(glass);
    var wf = mat(0xffffff);
    box(room, win, 1.2, 0.05, 0.05, 0, -0.53, 0, wf, { solid: false });
    box(room, win, 1.2, 0.05, 0.05, 0, 0.5, 0, wf, { solid: false });
    box(room, win, 0.05, 1.05, 0.05, -0.58, -0.53, 0, wf, { solid: false });
    box(room, win, 0.05, 1.05, 0.05, 0.58, -0.53, 0, wf, { solid: false });
    box(room, win, 0.04, 1.05, 0.05, 0, -0.53, 0, wf, { solid: false });
    // 커튼
    var curtainOpt = { box: { w: 0.42, h: 1.55, d: 0.1 }, solid: false, rough: 0.95,
      colors: { Couch_Blue: 0xffc7d6, LightMetal: 0xe8d2b0 } };
    var curtainL = placeModel(room, win, "qCurtains_Single", -0.8, -0.8, 0.09, curtainOpt);
    var curtainR = placeModel(room, win, "qCurtains_Single", 0.8, -0.8, 0.09, curtainOpt);
    if (!curtainL || !curtainR) {
      box(room, win, 0.25, 1.3, 0.04, -0.75, -0.7, 0.06, mat(0xffc7d6), { solid: false });
      box(room, win, 0.25, 1.3, 0.04, 0.75, -0.7, 0.06, mat(0xffc7d6), { solid: false });
    }
    win.position.set(-0.5, 1.5, -D + 0.02);
    g.add(win);
    interactable(room, win, "examine", "window", S.room2.examine.window.name);

    // 책장 (살펴보기)
    var shelf = new THREE.Group();
    var sMat = mat(0xf2e3c6);
    // 칸 높이(선반 윗면)는 Kenney 책장 모델에 맞춤
    var caseModel = placeModel(room, shelf, "bookcaseClosedWide", 0, 0, 0, {
      fit: { axis: "y", size: 1.3 }, rotY: -Math.PI / 2, solid: false, rough: 0.75,
      colors: { wood: 0xf2e3c6 }
    });
    if (!caseModel) box(room, shelf, 0.3, 1.3, 1.3, 0, 0, 0, sMat);
    var shelfLevels = caseModel ? [0.117, 0.512, 0.906] : [0.08, 0.5, 0.92];
    var bookX = caseModel ? -0.06 : -0.17;
    var bookColors = [0xff7f7f, 0x7fb2ff, 0xffd36e, 0x8fe08f, 0xc79bff, 0xff9fd0];
    for (var row = 0; row < 3; row++) {
      for (var k = 0; k < 8; k++) {
        var bh = 0.22 + Math.random() * 0.08;
        box(room, shelf, 0.2, bh, 0.1, bookX, shelfLevels[row], -0.5 + k * 0.13, mat(bookColors[(k + row) % 6]), { solid: false });
      }
    }
    if (caseModel) {
      shelf.position.set(W - 0.206, 0, -0.2);
      g.add(shelf);
      addCollider(room, W - 0.41, W, -0.86, 0.46);
    } else {
      shelf.position.set(W - 0.15, 0, -0.2);
      g.add(shelf);
      addCollider(room, W - 0.3, W, -0.85, 0.45);
    }
    interactable(room, shelf, "examine", "bookshelf", S.room2.examine.bookshelf.name);

    // 화분 (책상 옆 구석, Quaternius 모델)
    placeModel(room, g, "qHouseplant_4", 2.2, 0, -2.2, {
      fit: { axis: "y", size: 0.7 }, collide: true, rough: 0.8,
      colors: { Black: 0xf6d2b8, Brown: 0xe0a77c, Plant_Green: 0x6fbf73 } });

    // 장난감 상자 (살펴보기)
    var tb = new THREE.Group();
    box(room, tb, 0.6, 0.42, 0.5, 0, 0, 0, mat(0x7fc7ff));
    box(room, tb, 0.62, 0.05, 0.52, 0, 0.42, 0, mat(0xffd36e));
    [0xff7f9f, 0x8fe08f, 0xffffff].forEach(function (cc, k) {
      var st = new THREE.Mesh(new THREE.CircleGeometry(0.05, 12), mat(cc));
      st.position.set(-0.15 + k * 0.15, 0.25, 0.252); tb.add(st);
    });
    tb.position.set(1.9, 0, 1.8);
    g.add(tb);
    addCollider(room, 1.6, 2.2, 1.55, 2.05);
    interactable(room, tb, "examine", "toybox", S.room2.examine.toybox.name);

    // 천장 모빌 별 장식
    for (var m = 0; m < 5; m++) {
      var star = new THREE.Mesh(new THREE.OctahedronGeometry(0.05), mat([0xffd36e, 0xff9fd0, 0x9fd4ff][m % 3], { emissive: 0x222211 }));
      star.position.set(-0.6 + m * 0.3, H - 0.35 - (m % 2) * 0.15, 0.3);
      g.add(star);
    }

    // 조명
    var L = room.lights;
    L.hemi = new THREE.HemisphereLight(0xfff4dc, 0xc9a878, 0.6);
    L.amb = new THREE.AmbientLight(0xffe9c4, 0.08);
    L.sun = new THREE.DirectionalLight(0xffd896, 0.55);
    L.sun.position.set(-0.5, 3.5, -D - 3); L.sun.target.position.set(0.3, 0, 0.8);
    L.lampLight = new THREE.PointLight(0xffc070, 0.7, 3, 2);
    L.lampLight.position.set(1.55, 1.0, -2.2);
    g.add(L.hemi, L.amb, L.sun, L.sun.target, L.lampLight);
    room.setLighting = function () {
      playerLight.color.setHex(0xfff0d8); playerLight.intensity = 0.1;
      scene.fog = new THREE.Fog(0xf6e6c4, 7, 16);
      scene.background = new THREE.Color(0xf6e6c4);
    };

    room.story = S.room2;
    room.trashKinds = ["block", "crayon", "crumple", "plane", "ball", "scribble", "block", "crayon"];
    room.trashCount = 18;
    return room;
  }

  /* ------------------------------------------------------------------
   *  쓰레기 (무작위로 흩뿌림)
   * ------------------------------------------------------------------ */
  var TRASH_NAMES = {
    can: "빈 캔", paper: "구겨진 종이", noodle: "컵라면 용기", bottle: "빈 페트병",
    medbag: "빈 약봉지", bag: "쓰레기봉투", delivery: "배달 용기", tissue: "휴지 뭉치",
    block: "블록", crayon: "크레파스", crumple: "구겨진 종이", plane: "종이비행기",
    ball: "장난감 공", scribble: "낙서한 종이"
  };

  var medTex = null, LETTERS = ["가", "나", "다", "A", "B", "C", "1", "2", "3"];
  function makeTrash(kind) {
    var g = new THREE.Group();
    var r = Math.random;
    var pick = function (arr) { return arr[Math.floor(r() * arr.length)]; };
    var lie = new THREE.Group();   // 눕히기 위해 한 번 더 감싸는 그룹
    g.add(lie);
    switch (kind) {
      case "can": {
        var canMat = mat(pick([0xb3262e, 0x2f6fb3, 0xc0c4c8, 0x2e8b57]), { m: 0.7, r: 0.35 });
        var metal = mat(0xc7cacd, { m: 0.8, r: 0.3 });
        var body = cyl(lie, 0.033, 0.033, 0.11, 0, 0, 0, canMat, 16);
        cyl(lie, 0.026, 0.033, 0.01, 0, 0.11, 0, metal, 16);
        var rim = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.003, 4, 16), metal);
        rim.rotation.x = Math.PI / 2; rim.position.y = 0.12; lie.add(rim);
        if (r() < 0.5) body.scale.set(1, 1, 0.8);   // 찌그러짐
        if (r() < 0.7) { lie.rotation.z = Math.PI / 2; lie.position.set(0.06, 0.033, 0); }
        break;
      }
      case "paper": case "crumple": case "tissue": {
        var rad = kind === "tissue" ? 0.04 : 0.06;
        var col = kind === "paper" ? 0xd9d6cc : kind === "tissue" ? 0xffffff : 0xfdfdf6;
        var p = new THREE.Mesh(crumple(new THREE.IcosahedronGeometry(rad, 1), rad * 0.45), mat(col, { flat: true, r: 0.95 }));
        p.position.y = rad * 0.8; p.scale.set(1, 0.75 + r() * 0.3, 1); lie.add(p);
        break;
      }
      case "noodle": {
        var cupMat = mat(0xf2efe8, { r: 0.8 });
        cyl(lie, 0.065, 0.045, 0.085, 0, 0, 0, cupMat, 18);
        cyl(lie, 0.06, 0.05, 0.03, 0, 0.03, 0, mat(0xd8382c), 18);  // 띠 무늬
        var lip = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.004, 4, 20), cupMat);
        lip.rotation.x = Math.PI / 2; lip.position.y = 0.085; lie.add(lip);
        var lidPivot = new THREE.Group();
        lidPivot.position.set(0, 0.088, -0.065);
        var lid = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.002, 18), mat(0xe9e2d0, { m: 0.5, r: 0.4 }));
        lid.position.z = 0.065; lidPivot.add(lid);
        lidPivot.rotation.x = -0.9 - r() * 0.6; lie.add(lidPivot);
        if (r() < 0.5) { lie.rotation.x = Math.PI / 2; lie.position.set(0, 0.065, -0.04); }
        break;
      }
      case "bottle": {
        var prof = [[0, 0], [0.03, 0], [0.034, 0.008], [0.034, 0.15], [0.03, 0.175], [0.014, 0.2], [0.012, 0.215], [0, 0.215]];
        var bottle = new THREE.Mesh(new THREE.LatheGeometry(prof.map(function (q) { return new THREE.Vector2(q[0], q[1]); }), 16),
          mat(0xbfe3d6, { opacity: 0.55, r: 0.15 }));
        lie.add(bottle);
        cyl(lie, 0.0345, 0.0345, 0.05, 0, 0.06, 0, mat(pick([0x2f7fd8, 0x3fae5a, 0xff7f2a])), 16);  // 라벨
        cyl(lie, 0.014, 0.014, 0.02, 0, 0.215, 0, mat(pick([0xffffff, 0x2f7fd8])), 10);       // 뚜껑
        lie.rotation.z = Math.PI / 2; lie.position.set(0.11, 0.034, 0);
        break;
      }
      case "medbag": {
        if (!medTex) medTex = canvasTex(64, 80, function (c, w, h) {
          c.fillStyle = "#f7f7f2"; c.fillRect(0, 0, w, h);
          c.fillStyle = "#2f6fb3"; c.fillRect(0, 0, w, 14);
          c.fillStyle = "#fff"; c.font = "bold 11px sans-serif"; c.fillText("약 국", 18, 11);
          c.fillStyle = "#777"; for (var k = 0; k < 4; k++) c.fillRect(8, 24 + k * 12, 30 + (k % 2) * 16, 3);
        });
        var mb = paper(lie, 0.1, 0.13, 0, 0, 0, medTex, 0, 0xf7f7f2);
        mb.rotation.z = (r() - 0.5) * 0.1;
        break;
      }
      case "bag": {
        var bagMat = mat(0x151515, { r: 0.3 });
        var bag = new THREE.Mesh(crumple(new THREE.SphereGeometry(0.2, 14, 10), 0.035), bagMat);
        bag.scale.set(1, 0.85, 0.9); bag.position.y = 0.16; lie.add(bag);
        var neck = cyl(lie, 0.02, 0.045, 0.06, 0, 0.3, 0, bagMat, 8);
        [-1, 1].forEach(function (sd) {
          var ear = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.09, 6), bagMat);
          ear.position.set(sd * 0.035, 0.38, 0); ear.rotation.z = -sd * 0.7; lie.add(ear);
        });
        break;
      }
      case "delivery": {
        var tub = mat(0x2b2b2b, { r: 0.5 });
        rbox(null, lie, 0.2, 0.055, 0.15, 0, 0, 0, tub, 0.015, { solid: false, n: 2 });
        rbox(null, lie, 0.17, 0.004, 0.12, 0, 0.051, 0, mat(0x9a3b22, { r: 0.6 }), 0.002, { solid: false, n: 1 }); // 남은 양념 자국
        var dlid = rbox(null, lie, 0.21, 0.012, 0.16, 0.07, 0.03, 0.03, mat(0xe8eef0, { opacity: 0.5, r: 0.2 }), 0.006, { solid: false, n: 2 });
        dlid.rotation.set(0.15, 0.4, 0.35);
        break;
      }
      case "block": {
        var bc = pick(["#ff5c5c", "#4f8fff", "#ffcf3f", "#5ccf6a"]), letter = pick(LETTERS);
        var bTex = canvasTex(64, 64, function (c, w, h) {
          c.fillStyle = bc; c.fillRect(0, 0, w, h);
          c.strokeStyle = "rgba(255,255,255,0.7)"; c.lineWidth = 4; c.strokeRect(6, 6, w - 12, h - 12);
          c.fillStyle = "#fff"; c.font = "bold 36px sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
          c.fillText(letter, w / 2, h / 2 + 2);
        });
        var s = 0.07;
        var bl = rbox(null, lie, s, s, s, 0, 0, 0, mat(bTex ? 0xffffff : parseInt(bc.slice(1), 16), { map: bTex || undefined, r: 0.5 }), 0.008, { solid: false, n: 2 });
        bl.rotation.y = r();
        if (r() < 0.4) { lie.rotation.z = 0.0; bl.rotation.x = Math.PI / 2; }
        break;
      }
      case "crayon": {
        var cc = pick([0xff3b3b, 0x3b7bff, 0xffd400, 0x33bb44, 0xff8ad8]);
        var wax = mat(cc, { r: 0.6 });
        cyl(lie, 0.008, 0.008, 0.075, 0, 0, 0, wax, 10);
        cyl(lie, 0.0088, 0.0088, 0.055, 0, 0.01, 0, mat(new THREE.Color(cc).multiplyScalar(0.7).getHex(), { r: 0.9 }), 10); // 종이 싸개
        [0.015, 0.06].forEach(function (yy) { cyl(lie, 0.009, 0.009, 0.003, 0, yy, 0, mat(0x222222), 10); });
        var tip = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.016, 10), wax);
        tip.position.y = 0.083; lie.add(tip);
        lie.rotation.z = Math.PI / 2; lie.position.set(0.045, 0.008, 0);
        break;
      }
      case "plane": {
        // 접은 종이비행기 (날개 두 장과 아래 용골)
        var v = [
          0, 0.03, 0.1,   0, 0.03, -0.1,  -0.075, 0.04, -0.1,
          0, 0.03, 0.1,   0.075, 0.04, -0.1,  0, 0.03, -0.1,
          0, 0.03, 0.1,   0, 0, -0.1,   0, 0.03, -0.1
        ];
        var pg = new THREE.BufferGeometry();
        pg.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
        pg.computeVertexNormals();
        var pl = new THREE.Mesh(pg, mat(pick([0xffffff, 0xfff3b0, 0xcfe8ff]), { side: THREE.DoubleSide, r: 0.9 }));
        pl.position.y = 0.002; pl.rotation.x = 0.08; lie.add(pl);
        break;
      }
      case "ball": {
        var cols = pick([["#ff6f8f", "#ffd36e", "#6fc3ff"], ["#ff8f3f", "#ffffff", "#5ccf6a"], ["#b59cff", "#ffffff", "#ff7fa0"]]);
        var ballTex = canvasTex(96, 48, function (c, w, h) {
          for (var k = 0; k < 6; k++) { c.fillStyle = cols[k % 3]; c.fillRect(k * 16, 0, 16, h); }
          c.fillStyle = "#ffffff"; c.fillRect(0, 0, w, 5); c.fillRect(0, h - 5, w, 5);
        });
        var ba = new THREE.Mesh(new THREE.SphereGeometry(0.07, 18, 12), mat(ballTex ? 0xffffff : 0xff6f8f, { map: ballTex || undefined, r: 0.4 }));
        ba.position.y = 0.07; ba.rotation.set(r() * 3, r() * 3, r() * 3); lie.add(ba);
        break;
      }
      case "scribble": {
        var sTex = canvasTex(64, 64, function (c, w, h) {
          c.fillStyle = "#fffdf6"; c.fillRect(0, 0, w, h);
          c.lineWidth = 3;
          for (var k = 0; k < 4; k++) {
            c.strokeStyle = ["#ff3b3b", "#3b7bff", "#33bb44", "#ffaa00"][k];
            c.beginPath(); c.moveTo(Math.random() * w, Math.random() * h);
            for (var q = 0; q < 4; q++) c.lineTo(Math.random() * w, Math.random() * h);
            c.stroke();
          }
        });
        var sp = paper(lie, 0.21, 0.29, 0, 0, 0, sTex, 0, 0xfffdf6);
        sp.rotation.x = 0.03;
        break;
      }
    }
    g.rotation.y = r() * Math.PI * 2;
    return g;
  }

  function scatterTrash(room) {
    var placed = [];
    var b = room.bounds;
    var tries = 0;
    while (placed.length < room.trashCount && tries < 3000) {
      tries++;
      var x = b.minX + 0.3 + Math.random() * (b.maxX - b.minX - 0.6);
      var z = b.minZ + 0.3 + Math.random() * (b.maxZ - b.minZ - 0.6);
      if (insideCollider(room, x, z, 0.18)) continue;
      var ok = true, i;
      for (i = 0; i < room.reserved.length && ok; i++) {
        var rv = room.reserved[i];
        if (Math.hypot(x - rv.x, z - rv.z) < rv.r) ok = false;
      }
      for (i = 0; i < placed.length && ok; i++) {
        if (Math.hypot(x - placed[i].x, z - placed[i].z) < 0.3) ok = false;
      }
      if (!ok) continue;
      var kind = room.trashKinds[placed.length % room.trashKinds.length];
      var t = makeTrash(kind);
      t.position.set(x - room.offsetX, 0, z);
      room.group.add(t);
      interactable(room, t, "trash", kind, TRASH_NAMES[kind]);
      placed.push({ x: x, z: z });
    }
    room.trashTotal = placed.length;
  }

  function insideCollider(room, x, z, pad) {
    for (var i = 0; i < room.colliders.length; i++) {
      var c = room.colliders[i];
      if (x > c.minX - pad && x < c.maxX + pad && z > c.minZ - pad && z < c.maxZ + pad) return true;
    }
    return false;
  }

  /* ------------------------------------------------------------------
   *  어린 딸의 환영
   * ------------------------------------------------------------------ */
  function makePhantom(room) {
    var g = new THREE.Group();
    var m = new THREE.MeshBasicMaterial({ color: 0xbcd6ff, transparent: true, opacity: 0, depthWrite: false });
    var body = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.24, 0.7, 16), m);
    body.position.y = 0.35; g.add(body);
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), m);
    head.position.y = 0.86; g.add(head);
    var hair = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), m);
    hair.position.y = 0.88; hair.rotation.x = -0.25; g.add(hair);
    var doll = makeBunny(false);
    doll.scale.setScalar(0.55);
    doll.position.set(0.1, 0.38, 0.12);
    doll.traverse(function (o) { if (o.isMesh) o.material = m; });
    g.add(doll);
    var light = new THREE.PointLight(0xffe6b8, 0, 3, 2);
    light.position.y = 0.7; g.add(light);
    g.userData.mat = m; g.userData.light = light;
    var dc = room.doorCenter;
    g.position.set(dc.x - room.offsetX, 0, dc.z - 0.45);
    room.group.add(g);
    return g;
  }

  /* ------------------------------------------------------------------
   *  화면 글자들
   * ------------------------------------------------------------------ */
  function setupTexts() {
    document.title = S.title;
    $("title-main").textContent = S.title;
    $("title-sub").textContent = S.subtitle || "";
    $("title-guide").textContent = S.guide;
    var ul = $("title-controls");
    S.controls.forEach(function (c) { var li = document.createElement("li"); li.textContent = c; ul.appendChild(li); });
    $("start-btn").textContent = S.startButton;
    $("theend-title").textContent = S.theEnd;
    var cr = $("credits");
    (S.credits || []).forEach(function (c) { var li = document.createElement("li"); li.textContent = c; cr.appendChild(li); });
    $("restart-btn").textContent = S.restartButton;
    $("phone-hint").textContent = S.phone.closeHint;
  }

  function updateHud() {
    var r = G.room;
    if (!r) return;
    $("hud-trash").textContent = S.hudTrash + " " + r.trashDone + "/" + r.trashTotal;
    $("hud-relic").textContent = S.hudRelic + " " + r.relicsFound + "/" + RELICS_PER_ROOM;
  }

  var goalTimer = null;
  function showGoal(text) {
    var el = $("goal");
    el.textContent = text;
    el.classList.remove("hidden");
    el.style.opacity = 1;
    clearTimeout(goalTimer);
    goalTimer = setTimeout(function () { el.style.opacity = 0; }, 8000);
  }

  /* ------------------------------------------------------------------
   *  글 상자 (대화)
   * ------------------------------------------------------------------ */
  var dlg = null;

  function showDialog(pages, name, onDone) {
    if (!pages || !pages.length) { if (onDone) onDone(); return; }
    dlg = { pages: pages, idx: 0, name: name || "", onDone: onDone, timer: null, full: "", shown: 0, opened: now() };
    G.mode = "dialog";
    $("dialog").classList.remove("hidden");
    $("prompt").classList.add("hidden");
    setTarget(null);
    showPage();
  }

  function showPage() {
    var p = dlg.pages[dlg.idx];
    var thought = typeof p === "object" && p !== null && p.thought !== undefined;
    dlg.full = thought ? p.thought : String(p);
    dlg.shown = 0;
    $("dialog-name").textContent = thought ? "" : dlg.name;
    var t = $("dialog-text");
    t.className = thought ? "thought" : "";
    t.textContent = "";
    $("dialog-next").style.visibility = "hidden";
    clearInterval(dlg.timer);
    var d = dlg;
    d.timer = setInterval(function () {
      if (dlg !== d) { clearInterval(d.timer); return; }
      d.shown++;
      t.textContent = d.full.slice(0, d.shown);
      if (d.shown % 2 === 0 && d.full[d.shown - 1] !== " ") AudioFX.tick();
      if (d.shown >= d.full.length) finishTyping();
    }, TYPE_MS);
  }

  function finishTyping() {
    clearInterval(dlg.timer);
    dlg.shown = dlg.full.length;
    $("dialog-text").textContent = dlg.full;
    $("dialog-next").style.visibility = "visible";
  }

  function advanceDialog() {
    if (!dlg || now() - dlg.opened < 180) return;
    if (dlg.shown < dlg.full.length) { finishTyping(); return; }
    dlg.idx++;
    if (dlg.idx < dlg.pages.length) { showPage(); return; }
    var done = dlg.onDone;
    clearInterval(dlg.timer);
    dlg = null;
    $("dialog").classList.add("hidden");
    G.mode = "play";
    if (done) done();
  }

  /* ------------------------------------------------------------------
   *  애니메이션 도우미
   * ------------------------------------------------------------------ */
  function animate(duration, step, end) {
    G.anims.push({ t: 0, d: duration, step: step, end: end });
  }

  function updateAnims(dt) {
    for (var i = G.anims.length - 1; i >= 0; i--) {
      var a = G.anims[i];
      a.t += dt;
      var k = Math.min(1, a.t / a.d);
      a.step(k);
      if (k >= 1) { G.anims.splice(i, 1); if (a.end) a.end(); }
    }
  }

  function now() { return (window.performance && performance.now()) || Date.now(); }

  // 물체를 천천히 사라지게
  function vanish(obj, duration, rise) {
    var mats = [];
    obj.traverse(function (o) {
      if (o.material) {
        var list = Array.isArray(o.material) ? o.material : [o.material];
        list.forEach(function (m) { m.transparent = true; mats.push({ m: m, o: m.opacity }); });
      }
    });
    var y0 = obj.position.y, s0 = obj.scale.x;
    animate(duration, function (k) {
      mats.forEach(function (e) { e.m.opacity = e.o * (1 - k); });
      obj.position.y = y0 + (rise || 0) * k;
      obj.scale.setScalar(s0 * (1 - 0.3 * k));
    }, function () {
      if (obj.parent) obj.parent.remove(obj);
    });
  }

  function removeInteractable(room, obj) {
    var i = room.interactables.indexOf(obj);
    if (i >= 0) room.interactables.splice(i, 1);
    // 조준 판정용 목록에서도 빼기
    obj.traverse(function (o) {
      var j = room.solids.indexOf(o);
      if (j >= 0) room.solids.splice(j, 1);
    });
  }

  /* ------------------------------------------------------------------
   *  조준 · 조사
   * ------------------------------------------------------------------ */
  var center = new THREE.Vector2(0, 0);

  function findTarget() {
    var room = G.room;
    if (!room) return null;
    scene.updateMatrixWorld();
    raycaster.setFromCamera(center, camera);
    var hits = raycaster.intersectObjects(room.solids.concat(room.interactables), true);
    for (var i = 0; i < hits.length; i++) {
      var o = hits[i].object;
      if (o.isLine || o.isPoints) continue;   // 드림캐처 그물 같은 선은 조준 판정에서 뺌
      if (o.material && o.material.opacity === 0 && !o.parent.userData.kind) continue;
      while (o && !o.userData.kind && o !== room.group) o = o.parent;
      if (o && o.userData.kind && room.interactables.indexOf(o) >= 0) return o;
      // 손 닿는 곳에 벽이나 가구가 먼저 있으면 조사할 게 없는 것
      return null;
    }
    return null;
  }

  function setTarget(obj) {
    if (G.target === obj) return;
    if (G.target) highlight(G.target, false);
    G.target = obj;
    if (obj) highlight(obj, true);
    var pr = $("prompt");
    var ch = $("crosshair");
    if (!obj || G.mode !== "play") { pr.classList.add("hidden"); ch.classList.remove("active"); return; }
    var u = obj.userData;
    var verb = S.promptExamine;
    if (u.kind === "trash") verb = S.promptClean;
    if (u.kind === "door") verb = (G.room.id === 1 && G.room1Unlocked) ? S.promptEnter : S.promptExamine;
    if (u.kind === "phantom") verb = S.promptTouch;
    pr.innerHTML = "";
    var b = document.createElement("b"); b.textContent = "[E] ";
    pr.appendChild(b);
    pr.appendChild(document.createTextNode(verb + (u.name ? "  —  " + u.name : "")));
    pr.classList.remove("hidden");
    ch.classList.add("active");
  }

  function highlight(obj, on) {
    obj.traverse(function (o) {
      if (o.isMesh && o.material && o.material.isMeshStandardMaterial && o.userData.baseEmissive !== undefined) {
        o.material.emissive.setHex(on ? 0x3a3226 : o.userData.baseEmissive);
      }
    });
  }

  function interact() {
    if (G.mode !== "play") return;
    var obj = G.target || findTarget();
    if (!obj) return;
    var u = obj.userData;
    var room = G.room;
    setTarget(null);
    if (u.kind === "trash") {
      removeInteractable(room, obj);
      AudioFX.pickup();
      vanish(obj, 0.25, 0.1);
      room.trashDone++;
      updateHud();
      if (room.trashDone >= room.trashTotal && !room.trashMsgShown) {
        room.trashMsgShown = true;
        showDialog([room.story.allTrashCleared]);
      }
    } else if (u.kind === "relic") {
      removeInteractable(room, obj);
      AudioFX.chime();
      vanish(obj, 2.2, 0.15);
      room.relicsFound++;
      updateHud();
      showDialog(room.story.relics[u.id].pages, u.name, function () { checkProgress(); });
    } else if (u.kind === "examine") {
      showDialog(room.story.examine[u.id].pages, u.name);
    } else if (u.kind === "door") {
      doorInteract();
    } else if (u.kind === "phantom") {
      phantomInteract();
    }
  }

  function checkProgress() {
    var room = G.room;
    if (room.id === 1 && !G.room1Unlocked && room.relicsFound >= RELICS_PER_ROOM) {
      G.room1Unlocked = true;
      AudioFX.click();
      setTimeout(function () { AudioFX.creak(); }, 350);
      openDoor(room, 1.15);
      showDialog(S.room1.doorUnlocked);
    } else if (room.id === 2 && !G.room2Done && room.relicsFound >= RELICS_PER_ROOM) {
      G.room2Done = true;
      showDialog(S.room2.allRelicsFound, "", function () { summonPhantom(); });
    }
  }

  function openDoor(room, angle) {
    var d = room.door;
    d.beyond.material.color.setHex(d.glow);
    var start = d.pivot.rotation.y;
    var target = -angle * d.facing;
    animate(1.4, function (k) {
      var e = 1 - Math.pow(1 - k, 3);
      d.pivot.rotation.y = start + (target - start) * e;
    });
  }

  function closeDoor(room) {
    room.door.pivot.rotation.y = 0;
    room.door.beyond.material.color.setHex(0x000000);
  }

  function doorInteract() {
    var room = G.room;
    if (room.id === 1) {
      if (G.room1Unlocked) { goToRoom2(); return; }
      AudioFX.rattle();
      showDialog(S.room1.doorLocked);
    } else if (room.id === 2) {
      if (G.phantom && G.room2Done) { phantomInteract(); return; }
      AudioFX.rattle();
      showDialog(S.room2.doorLocked);
    }
  }

  function summonPhantom() {
    var room = rooms[2];
    var ph = makePhantom(room);
    G.phantom = ph;
    interactable(room, ph, "phantom", "phantom", "");
    room.solids.push(ph.children[0], ph.children[1]);
    openDoor(room, 0.35);
    animate(2.5, function (k) {
      ph.userData.mat.opacity = 0.7 * k;
      ph.userData.light.intensity = 0.8 * k;
    });
  }

  function phantomInteract() {
    showDialog(S.room2.phantom, "", function () { goToEnding(); });
  }

  /* ------------------------------------------------------------------
   *  방 이동 · 전환 연출
   * ------------------------------------------------------------------ */
  var rooms = {};

  function enterRoom(room, spawn, lightingMode) {
    if (G.room) G.room.group.visible = false;
    G.room = room;
    room.group.visible = true;
    room.setLighting(lightingMode);
    G.pos.set(spawn.x, EYE, spawn.z);
    G.yaw = spawn.yaw; G.pitch = 0;
    applyCamera();
    setTarget(null);
    updateHud();
  }

  function transition(opts) {
    G.mode = "transition";
    setTarget(null);
    $("hud").classList.add("hidden");
    $("goal").classList.add("hidden");
    var fade = $("fade"), ft = $("fade-text");
    fade.classList.toggle("white", opts.color === "white");
    fade.style.backgroundColor = opts.color === "white" ? "#fff6e2" : "#000";
    ft.textContent = opts.text || "";
    fade.style.opacity = 1;
    later(1700, function () { ft.style.opacity = 1; });
    later(1700 + 2600, function () {
      ft.style.opacity = 0;
      if (opts.mid) opts.mid();
    });
    later(1700 + 2600 + 900, function () { fade.style.opacity = 0; });
    later(1700 + 2600 + 900 + 1500, function () { if (opts.end) opts.end(); });
  }

  function later(ms, fn) { setTimeout(fn, ms * (window.__fastTimers ? 0.01 : 1)); }

  function goToRoom2() {
    AudioFX.setRoomMusic("room2");
    transition({
      color: "white",
      text: S.room1.transition,
      mid: function () { enterRoom(rooms[2], rooms[2].spawn); },
      end: function () {
        G.mode = "play";
        $("hud").classList.remove("hidden");
        showDialog(S.room2.intro, "", function () { showGoal(S.room2.goal); });
      }
    });
  }

  function goToEnding() {
    AudioFX.setRoomMusic("ending");
    transition({
      color: "black",
      text: S.room2.transition,
      mid: function () {
        var r1 = rooms[1];
        closeDoor(r1);
        // 남은 쓰레기는 그대로, 조사는 막음
        r1.interactables.length = 0;
        enterRoom(r1, r1.endSpawn, "ending");
      },
      end: function () {
        G.mode = "cutscene";
        later(1800, phoneBuzz);
      }
    });
  }

  /* ------------------------------------------------------------------
   *  휴대폰 · 결말
   * ------------------------------------------------------------------ */
  function phoneBuzz() {
    AudioFX.vibrate();
    showDialog(S.phone.buzz, "", function () { openPhone(); });
  }

  var phoneState = null;

  function openPhone() {
    G.mode = "phone";
    var msgs = S.phone.messages;
    $("phone-clock").textContent = S.phone.clock || "3:14";
    $("phone-unread").textContent = S.phone.lockScreen + " " + msgs.length;
    var list = $("phone-list");
    list.innerHTML = "";
    var els = msgs.map(function (m) {
      var d = document.createElement("div"); d.className = "phone-msg";
      var top = document.createElement("div"); top.className = "top";
      var a = document.createElement("span"); a.textContent = m.from;
      var b = document.createElement("span"); b.textContent = m.time;
      top.appendChild(a); top.appendChild(b);
      var t = document.createElement("div"); t.className = "txt"; t.textContent = m.text;
      d.appendChild(top); d.appendChild(t);
      list.appendChild(d);
      return d;
    });
    var ph = $("phone");
    ph.classList.remove("hidden");
    ph.classList.add("buzz");
    AudioFX.vibrate();
    phoneState = { els: els, shown: 0, opened: now(), timer: null };
    phoneState.timer = setInterval(function () {
      if (!phoneState) return;
      if (phoneState.shown >= els.length) { clearInterval(phoneState.timer); return; }
      els[phoneState.shown].classList.add("show");
      if (els[phoneState.shown].scrollIntoView) els[phoneState.shown].scrollIntoView({ block: "nearest" });
      phoneState.shown++;
    }, window.__fastTimers ? 5 : 650);
    later(1500, function () { ph.classList.remove("buzz"); });
  }

  function phoneAdvance() {
    if (!phoneState || now() - phoneState.opened < 400) return;
    if (phoneState.shown < phoneState.els.length) {
      phoneState.els.forEach(function (e) { e.classList.add("show"); });
      phoneState.shown = phoneState.els.length;
      return;
    }
    clearInterval(phoneState.timer);
    phoneState = null;
    $("phone").classList.add("hidden");
    G.mode = "cutscene";
    showDialog(S.phone.after, "", function () {
      G.mode = "cutscene";
      later(1200, startEnding);
    });
  }

  var endState = null;

  function startEnding() {
    G.mode = "ending";
    releaseLock();
    $("hud").classList.add("hidden");
    $("crosshair").classList.add("hidden");
    $("ending").classList.remove("hidden");
    endState = { idx: -1, opened: 0 };
    endingNext();
  }

  function endingNext() {
    if (!endState || now() - endState.opened < 700) return;
    endState.idx++;
    var pages = S.ending;
    var txt = $("ending-text"), img = $("ending-image");
    if (endState.idx >= pages.length) { finishGame(); return; }
    endState.opened = now();
    var p = pages[endState.idx];
    txt.classList.remove("show");
    img.classList.remove("show");
    later(450, function () {
      txt.textContent = p.text || "";
      if (p.image) {
        img.onload = function () { img.classList.remove("hidden"); later(30, function () { img.classList.add("show"); }); };
        img.onerror = function () { img.classList.add("hidden"); };
        img.classList.add("hidden");
        img.src = p.image;
      } else {
        img.classList.add("hidden");
        img.removeAttribute("src");
      }
      txt.classList.add("show");
    });
  }

  function finishGame() {
    endState = null;
    G.mode = "end";
    $("ending").classList.add("hidden");
    $("theend").classList.remove("hidden");
  }

  /* ------------------------------------------------------------------
   *  움직임 · 충돌
   * ------------------------------------------------------------------ */
  function applyCamera() {
    camera.position.copy(G.pos);
    camera.rotation.set(G.pitch, G.yaw, 0);
  }

  function resolveCollisions(room, p) {
    var b = room.bounds;
    for (var pass = 0; pass < 2; pass++) {
      p.x = Math.max(b.minX + RADIUS, Math.min(b.maxX - RADIUS, p.x));
      p.z = Math.max(b.minZ + RADIUS, Math.min(b.maxZ - RADIUS, p.z));
      for (var i = 0; i < room.colliders.length; i++) {
        var c = room.colliders[i];
        var cx = Math.max(c.minX, Math.min(c.maxX, p.x));
        var cz = Math.max(c.minZ, Math.min(c.maxZ, p.z));
        var dx = p.x - cx, dz = p.z - cz;
        var d2 = dx * dx + dz * dz;
        if (d2 < RADIUS * RADIUS) {
          if (d2 > 1e-8) {
            var d = Math.sqrt(d2), push = (RADIUS - d) / d;
            p.x += dx * push; p.z += dz * push;
          } else {
            // 안쪽에 들어간 경우: 가장 가까운 면으로 밀어냄
            var opts = [
              [c.minX - RADIUS - p.x, 0], [c.maxX + RADIUS - p.x, 0],
              [0, c.minZ - RADIUS - p.z], [0, c.maxZ + RADIUS - p.z]
            ];
            opts.sort(function (a, bb) { return Math.abs(a[0] + a[1]) - Math.abs(bb[0] + bb[1]); });
            p.x += opts[0][0]; p.z += opts[0][1];
          }
        }
      }
    }
  }

  function update(dt) {
    updateAnims(dt);
    if (G.phantom) {
      var t = now() / 1000;
      G.phantom.position.y = Math.sin(t * 1.6) * 0.03;
      if (G.room2Done && G.phantom.userData.mat.opacity > 0.3)
        G.phantom.userData.mat.opacity = 0.62 + Math.sin(t * 3.1) * 0.08;
    }
    var canLook = G.mode === "play" || G.mode === "cutscene";
    if (canLook) {
      var turn = 1.9 * dt;
      if (G.keys.ArrowLeft) G.yaw += turn;
      if (G.keys.ArrowRight) G.yaw -= turn;
      if (G.keys.ArrowUp) G.pitch += turn * 0.7;
      if (G.keys.ArrowDown) G.pitch -= turn * 0.7;
      G.pitch = Math.max(-1.45, Math.min(1.45, G.pitch));
    }
    if (G.mode === "play") {
      var f = 0, s = 0;
      if (G.keys.KeyW) f += 1;
      if (G.keys.KeyS) f -= 1;
      if (G.keys.KeyD) s += 1;
      if (G.keys.KeyA) s -= 1;
      if (f || s) {
        var len = Math.hypot(f, s);
        f /= len; s /= len;
        var sin = Math.sin(G.yaw), cos = Math.cos(G.yaw);
        G.pos.x += (-sin * f + cos * s) * SPEED * dt;
        G.pos.z += (-cos * f - sin * s) * SPEED * dt;
        resolveCollisions(G.room, G.pos);
        G.bob = (G.bob || 0) + dt * 9;
      }
    }
    applyCamera();
    if (G.mode === "play" && (G.bob || 0) > 0) camera.position.y = EYE + Math.sin(G.bob) * 0.015;
    if (G.mode === "play") setTarget(findTarget());
  }

  var last = now();
  function loop() {
    requestAnimationFrame(loop);
    var t = now();
    var dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    if (G.mode !== "paused") update(dt);
    if (renderer && G.room) renderer.render(scene, camera);
  }

  /* ------------------------------------------------------------------
   *  입력 (키보드 · 마우스 · 포인터 잠금)
   * ------------------------------------------------------------------ */
  var lockEl = renderer ? renderer.domElement : document.body;

  function requestLock() {
    if (!lockEl.requestPointerLock) return;
    try {
      var p = lockEl.requestPointerLock();
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }

  function releaseLock() {
    if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
  }

  document.addEventListener("pointerlockchange", function () {
    var was = G.locked;
    G.locked = document.pointerLockElement === lockEl;
    if (G.locked) G.everLocked = true;
    var active = ["play", "dialog", "phone", "cutscene"].indexOf(G.mode) >= 0;
    if (was && !G.locked && active) {
      G.pausedFrom = G.mode;
      G.mode = "paused";
      G.keys = {};
      $("pause").classList.remove("hidden");
    }
  });

  function resume() {
    if (G.mode !== "paused") return;
    $("pause").classList.add("hidden");
    G.mode = G.pausedFrom || "play";
    G.pausedFrom = null;
    last = now();
    requestLock();
  }

  document.addEventListener("mousemove", function (e) {
    var look = G.mode === "play" || G.mode === "cutscene";
    if (!look) return;
    if (G.locked || G.dragLook) {
      G.yaw -= (e.movementX || 0) * LOOK_SENS;
      G.pitch -= (e.movementY || 0) * LOOK_SENS;
      G.pitch = Math.max(-1.45, Math.min(1.45, G.pitch));
    }
  });

  document.addEventListener("mousedown", function (e) {
    if (e.target.tagName === "BUTTON") return;
    if (G.mode === "dialog") { advanceDialog(); return; }
    if (G.mode === "phone") { phoneAdvance(); return; }
    if (G.mode === "ending") { endingNext(); return; }
    if (G.mode === "play" || G.mode === "cutscene") {
      if (!G.locked) {
        requestLock();
        G.dragLook = true;   // 잠금이 안 되는 환경: 누른 채 끌어서 둘러보기
        return;
      }
      if (e.button === 0) interact();
    }
  });
  document.addEventListener("mouseup", function () { G.dragLook = false; });

  document.addEventListener("keydown", function (e) {
    var code = e.code;
    if (code === "Space" || code.indexOf("Arrow") === 0) e.preventDefault();
    if (e.repeat && (code === "KeyE" || code === "Space" || code === "Enter")) return;
    var adv = code === "KeyE" || code === "Space" || code === "Enter";
    if (G.mode === "dialog") { if (adv) advanceDialog(); return; }
    if (G.mode === "phone") { if (adv) phoneAdvance(); return; }
    if (G.mode === "ending") { if (adv) endingNext(); return; }
    if (G.mode === "paused") { if (adv) resume(); return; }
    G.keys[code] = true;
    if (G.mode === "play" && code === "KeyE") interact();
  });
  document.addEventListener("keyup", function (e) { G.keys[e.code] = false; });
  window.addEventListener("blur", function () { G.keys = {}; });

  $("resume-btn").addEventListener("click", resume);
  $("pause").addEventListener("click", function (e) { if (e.target.id !== "resume-btn") resume(); });
  $("restart-btn").addEventListener("click", function () { location.reload(); });

  $("start-btn").addEventListener("click", function () {
    AudioFX.init();
    AudioFX.setRoomMusic("room1");
    $("title").classList.add("hidden");
    requestLock();
    enterRoom(rooms[1], rooms[1].spawn);
    $("hud").classList.remove("hidden");
    $("fade").style.opacity = 0;
    G.mode = "cutscene";
    later(1600, function () {
      showDialog(S.room1.intro, "", function () { showGoal(S.room1.goal); });
    });
  });

  /* ------------------------------------------------------------------
   *  시작
   * ------------------------------------------------------------------ */
  setupTexts();
  $("start-btn").disabled = true;   // 가구 모델을 읽는 동안 (보통 1초도 안 걸림)
  loadModels(function () {
    rooms[1] = buildRoom1();
    rooms[2] = buildRoom2();
    scatterTrash(rooms[1]);
    scatterTrash(rooms[2]);
    $("start-btn").disabled = false;
    window.__gameReady = true;
  });

  if (!renderer) {
    $("error-text").textContent = "이 브라우저에서는 3D 화면을 그릴 수 없어요. 최신 크롬이나 엣지, 웨일에서 열어 주세요.";
    $("error").classList.remove("hidden");
  }
  $("fade").style.opacity = 0;
  requestAnimationFrame(loop);

  /* ------------------------------------------------------------------
   *  자동 점검용 (개발자용, 게임에는 영향 없음)
   * ------------------------------------------------------------------ */
  window.__game = {
    G: G,
    rooms: rooms,
    find: function (id) {
      var r = G.room;
      for (var i = 0; i < r.interactables.length; i++) if (r.interactables[i].userData.id === id) return r.interactables[i];
      return null;
    },
    // 물체 앞으로 가서 바라보기
    aimAt: function (obj) {
      var p = new THREE.Vector3();
      obj.getWorldPosition(p);
      if (obj.userData.kind === "door") p.copy(G.room.doorCenter);
      var room = G.room;
      var cx = (room.bounds.minX + room.bounds.maxX) / 2, cz = (room.bounds.minZ + room.bounds.maxZ) / 2;
      var dir = new THREE.Vector3(cx - p.x, 0, cz - p.z).normalize();
      var best = null;
      [0.95, 1.3, 1.7].forEach(function (dist) {
        for (var a = 0; a < 16 && !best; a++) {
          var ang = (a % 2 ? 1 : -1) * Math.ceil(a / 2) * Math.PI / 8;
          var d = dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), ang);
          var cand = new THREE.Vector3(p.x + d.x * dist, EYE, p.z + d.z * dist);
          var before = cand.clone();
          resolveCollisions(room, cand);
          if (cand.distanceTo(before) < 0.01) best = cand;
        }
      });
      G.pos.copy(best || G.pos);
      var dx = p.x - G.pos.x, dz = p.z - G.pos.z, dy = p.y - EYE;
      G.yaw = Math.atan2(-dx, -dz);
      G.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      applyCamera();
      var t = findTarget();
      setTarget(t);
      return t;
    },
    interact: interact,
    advance: function () {
      if (G.mode === "dialog") { if (dlg) dlg.opened = 0; advanceDialog(); }
      else if (G.mode === "phone") { if (phoneState) phoneState.opened = 0; phoneAdvance(); }
      else if (G.mode === "ending") { if (endState) endState.opened = 0; endingNext(); }
    },
    walk: function (code, seconds) {
      G.keys[code] = true;
      var steps = Math.round(seconds / 0.016);
      for (var i = 0; i < steps; i++) update(0.016);
      G.keys[code] = false;
    },
    tick: function (sec) { var n = Math.round(sec / 0.016); for (var i = 0; i < n; i++) update(0.016); }
  };
})();
