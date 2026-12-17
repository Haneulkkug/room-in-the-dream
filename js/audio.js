/*
 * audio.js — 효과음과 배경음
 *
 * 효과음(달칵, 진동, 줍는 소리 등)은 음원 파일 없이 브라우저가 직접 만들어요.
 * 그래서 저작권 걱정이 없어요.
 *
 * 배경음(BGM)을 넣고 싶으면 무료 배포 음원을 받아서
 *   assets/audio/room1.mp3   (어두운 자취방)
 *   assets/audio/room2.mp3   (밝은 어린 시절 방)
 *   assets/audio/ending.mp3  (결말)
 * 이름으로 넣으면 자동으로 재생돼요. 파일이 없으면 조용한 기본 배경음이 나와요.
 */
var AudioFX = (function () {
  "use strict";

  var ctx = null;
  var master = null;
  var noiseBuf = null;
  var ambient = null;      // { nodes:[], gain }
  var bgmEl = null;
  var BGM_VOLUME = 0.45;   // 배경음 크기 (0 ~ 1)

  function init() {
    if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ctx = new AC(); } catch (e) { ctx = null; return; }
    master = ctx.createGain();
    master.gain.value = 0.8;
    master.connect(ctx.destination);
    var len = ctx.sampleRate * 2;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  function now() { return ctx.currentTime; }

  function env(gainNode, t0, attack, peak, decay) {
    var g = gainNode.gain;
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(peak, t0 + attack);
    g.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  }

  function noiseBurst(t0, type, freq, q, peak, decay) {
    var src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    var f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    var g = ctx.createGain();
    env(g, t0, 0.004, peak, decay);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t0, Math.random()); src.stop(t0 + decay + 0.05);
  }

  function tone(t0, type, freq, peak, attack, decay, dest) {
    var o = ctx.createOscillator();
    o.type = type; o.frequency.value = freq;
    var g = ctx.createGain();
    env(g, t0, attack, peak, decay);
    o.connect(g); g.connect(dest || master);
    o.start(t0); o.stop(t0 + attack + decay + 0.05);
    return o;
  }

  // 쓰레기 치우는 소리 (바스락)
  function pickup() {
    if (!ctx) return;
    var t = now();
    noiseBurst(t, "bandpass", 1800, 0.8, 0.25, 0.12);
    noiseBurst(t + 0.07, "bandpass", 1200, 0.8, 0.18, 0.1);
  }

  // 유물을 찾았을 때 (맑은 종소리)
  function chime() {
    if (!ctx) return;
    var t = now();
    [659.25, 987.77, 1318.5].forEach(function (f, i) {
      tone(t + i * 0.09, "sine", f, 0.12 / (i + 1), 0.01, 2.2);
    });
  }

  // 문 잠금이 풀리는 소리 (달칵)
  function click() {
    if (!ctx) return;
    var t = now();
    noiseBurst(t, "highpass", 2500, 1, 0.6, 0.03);
    tone(t, "square", 180, 0.15, 0.002, 0.05);
    noiseBurst(t + 0.09, "bandpass", 3000, 2, 0.5, 0.04);
    tone(t + 0.09, "triangle", 120, 0.25, 0.002, 0.12);
  }

  // 잠긴 문을 덜컥거리는 소리
  function rattle() {
    if (!ctx) return;
    var t = now();
    for (var i = 0; i < 3; i++) {
      noiseBurst(t + i * 0.07, "bandpass", 700, 3, 0.25, 0.05);
      tone(t + i * 0.07, "triangle", 90, 0.12, 0.002, 0.06);
    }
  }

  // 문이 열리는 소리 (끼익)
  function creak() {
    if (!ctx) return;
    var t = now();
    var o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(140, t);
    o.frequency.linearRampToValueAtTime(95, t + 0.9);
    var f = ctx.createBiquadFilter();
    f.type = "bandpass"; f.frequency.value = 900; f.Q.value = 6;
    var g = ctx.createGain();
    env(g, t, 0.15, 0.06, 0.8);
    o.connect(f); f.connect(g); g.connect(master);
    o.start(t); o.stop(t + 1.1);
  }

  // 휴대폰 진동 (우우웅 우우웅)
  function vibrate() {
    if (!ctx) return;
    var t = now();
    for (var i = 0; i < 3; i++) {
      var t0 = t + i * 0.75;
      var o = ctx.createOscillator();
      o.type = "square"; o.frequency.value = 160;
      var lfo = ctx.createOscillator();
      lfo.frequency.value = 22;
      var lfoGain = ctx.createGain(); lfoGain.gain.value = 30;
      lfo.connect(lfoGain); lfoGain.connect(o.frequency);
      var f = ctx.createBiquadFilter();
      f.type = "lowpass"; f.frequency.value = 380;
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.03);
      g.gain.setValueAtTime(0.35, t0 + 0.42);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.48);
      o.connect(f); f.connect(g); g.connect(master);
      o.start(t0); lfo.start(t0);
      o.stop(t0 + 0.5); lfo.stop(t0 + 0.5);
    }
  }

  // 글자가 하나씩 나올 때 아주 작은 소리
  function tick() {
    if (!ctx) return;
    tone(now(), "sine", 1400 + Math.random() * 200, 0.012, 0.002, 0.03);
  }

  /* ---------- 배경음 ---------- */

  function stopAmbient(fade) {
    if (!ambient || !ctx) return;
    var a = ambient; ambient = null;
    var t = now();
    a.gain.gain.cancelScheduledValues(t);
    a.gain.gain.setValueAtTime(a.gain.gain.value, t);
    a.gain.gain.linearRampToValueAtTime(0, t + (fade || 1.5));
    setTimeout(function () {
      a.nodes.forEach(function (n) { try { n.stop(); } catch (e) {} });
    }, ((fade || 1.5) + 0.2) * 1000);
  }

  // 파일이 없을 때 쓰는 기본 배경음 (브라우저가 직접 만듦)
  function startAmbient(kind) {
    if (!ctx) return;
    stopAmbient(1.5);
    var t = now();
    var out = ctx.createGain();
    out.gain.setValueAtTime(0, t);
    out.connect(master);
    var nodes = [];
    var level;
    if (kind === "room2") {
      // 따뜻한 화음
      level = 0.05;
      [261.63, 329.63, 392.0, 523.25].forEach(function (f, i) {
        var o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = f;
        var g = ctx.createGain(); g.gain.value = 0.25 / (i + 1);
        var lfo = ctx.createOscillator(); lfo.frequency.value = 0.08 + i * 0.03;
        var lg = ctx.createGain(); lg.gain.value = 0.12 / (i + 1);
        lfo.connect(lg); lg.connect(g.gain);
        o.connect(g); g.connect(out);
        o.start(t); lfo.start(t); nodes.push(o, lfo);
      });
    } else {
      // 어둡고 낮은 웅웅거림
      level = kind === "ending" ? 0.06 : 0.09;
      var src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      var f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 260;
      var ng = ctx.createGain(); ng.gain.value = 0.6;
      src.connect(f); f.connect(ng); ng.connect(out);
      src.start(t); nodes.push(src);
      var base = kind === "ending" ? 49 : 55;
      [base, base * 1.5].forEach(function (fr, i) {
        var o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = fr;
        var g = ctx.createGain(); g.gain.value = i ? 0.12 : 0.3;
        o.connect(g); g.connect(out); o.start(t); nodes.push(o);
      });
    }
    out.gain.linearRampToValueAtTime(level, t + 3);
    ambient = { nodes: nodes, gain: out };
  }

  function setRoomMusic(kind) {
    if (bgmEl) {
      var old = bgmEl; bgmEl = null;
      fadeOutEl(old);
    }
    var el = new Audio();
    el.loop = true;
    el.volume = 0;
    var usedFile = false;
    el.addEventListener("canplaythrough", function () {
      if (usedFile || bgmEl !== el) return;
      usedFile = true;
      stopAmbient(1.5);
      el.play().then(function () { fadeInEl(el); }).catch(function () {});
    });
    el.addEventListener("error", function () { /* 파일 없음: 기본 배경음 유지 */ });
    bgmEl = el;
    startAmbient(kind);
    el.src = "assets/audio/" + kind + ".mp3";
  }

  function fadeInEl(el) {
    var v = 0;
    var id = setInterval(function () {
      v += 0.03;
      if (v >= BGM_VOLUME || bgmEl !== el) { clearInterval(id); if (bgmEl === el) el.volume = BGM_VOLUME; return; }
      el.volume = v;
    }, 60);
  }

  function fadeOutEl(el) {
    var id = setInterval(function () {
      var v = el.volume - 0.03;
      if (v <= 0) { clearInterval(id); el.pause(); return; }
      el.volume = v;
    }, 60);
  }

  return {
    init: init,
    pickup: pickup,
    chime: chime,
    click: click,
    rattle: rattle,
    creak: creak,
    vibrate: vibrate,
    tick: tick,
    setRoomMusic: setRoomMusic
  };
})();
