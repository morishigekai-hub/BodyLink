// ==== viewer.js :: BodyLink's own page (the app serves it at http://127.0.0.1:47800/ on the phone).
// Setup: what the webcam sees (with your hands' points and your headset's arrow drawn over it), your body in 3D as the
// app sees it, how each part is doing, settings, calibrating, your games. Headset view: the phone in the holder, your
// arms and hands in front of you, and a ring of balls to touch, to feel how well it tracks.

import * as THREE from "three";
import { BodyLink, VERSION, headingOf } from "./bodylink.js";
import { BodyArms } from "./bodylink-three.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
// (the viewer always links back to the app that served it; ?ws= points it elsewhere, for trying things out)
const body = new BodyLink({ url: params.get("ws") || (location.protocol === "http:" || location.protocol === "https:" ? `ws://${location.host}/ws` : undefined) });
const viewerPrefs = (() => { try { return JSON.parse(localStorage.getItem("bodylink-viewer") || "{}"); } catch (e) { return {}; } })();
const savePrefs = () => { try { localStorage.setItem("bodylink-viewer", JSON.stringify(viewerPrefs)); } catch (e) {} };
if (viewerPrefs.walk === undefined) viewerPrefs.walk = true;
let mode = "setup";
let lastLook = null, lastLookT = 0;
body.on("look", (m, t) => { lastLook = m; lastLookT = t; });
body.want({ pic: true });

// ---------------------------------------------------------------------------------------------- the webcam's picture
const pic = $("pic"), pctx = pic.getContext("2d");
const img = new Image();
let picNew = false, picCount = 0;
body.on("pic", (p) => { img.src = "data:image/jpeg;base64," + p.jpg; picCount++; });
img.onload = () => { picNew = true; };
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
function drawPicture() {
  const W = pic.width, H = pic.height;
  if (img.complete && img.naturalWidth) {
    const aspect = img.naturalWidth / img.naturalHeight;
    if (Math.abs(W / H - aspect) > 0.01) { pic.height = Math.round(W / aspect); $("picWrap").style.aspectRatio = img.naturalWidth + " / " + img.naturalHeight; }
    pctx.drawImage(img, 0, 0, pic.width, pic.height);
  } else {
    pctx.fillStyle = "#0a0d10"; pctx.fillRect(0, 0, W, H);
    pctx.fillStyle = "#56677a"; pctx.font = "20px system-ui"; pctx.textAlign = "center";
    pctx.fillText(body.link.state === "open" ? "waiting for the webcam's picture…" : "no link to the app yet", W / 2, H / 2);
  }
  const now = performance.now() / 1000;
  if (!lastLook || now - lastLookT > 1) return;
  const w = pic.width, h = pic.height;
  for (const hand of lastLook.hands || []) {
    const lm = hand.lm;
    if (!lm || lm.length < 42) continue;
    pctx.strokeStyle = hand.hd === "Left" ? "#5fd08a" : "#5aa9ff"; pctx.lineWidth = 2;
    pctx.beginPath();
    for (const [a, b] of BONES) { pctx.moveTo(lm[a * 2] * w, lm[a * 2 + 1] * h); pctx.lineTo(lm[b * 2] * w, lm[b * 2 + 1] * h); }
    pctx.stroke();
    pctx.fillStyle = "#fff";
    for (let i = 0; i < 21; i++) { pctx.beginPath(); pctx.arc(lm[i * 2] * w, lm[i * 2 + 1] * h, 2.5, 0, 7); pctx.fill(); }
  }
  const hd = lastLook.head;
  if (hd) {
    const x = hd.x * w, y = hd.y * h, r = Math.max(10, (hd.sz || 0.1) * w * 0.5);
    pctx.strokeStyle = "#ffd34d"; pctx.lineWidth = 3;
    pctx.beginPath(); pctx.arc(x, y, r, 0, 7); pctx.stroke();
    pctx.beginPath(); pctx.moveTo(x, y); pctx.lineTo(x + hd.dx * r * 2.2, y + hd.dy * r * 2.2); pctx.stroke();
  }
}

// ---------------------------------------------------------------------------------------------- the 3D view
const c3 = $("pic3d");
const r3 = new THREE.WebGLRenderer({ canvas: c3, antialias: true });
r3.setPixelRatio(Math.min(2, devicePixelRatio || 1));
const s3 = new THREE.Scene();
s3.background = new THREE.Color(0x0d1216);
s3.add(new THREE.HemisphereLight(0xcfe3ff, 0x202830, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(1, 3, 2); s3.add(sun);
const grid = new THREE.GridHelper(4, 16, 0x3a4a5c, 0x222c36); s3.add(grid);
const cam3 = new THREE.PerspectiveCamera(50, 4 / 3, 0.05, 30);
// the webcam on the ceiling, and which way the top of its picture points
const webcamMark = new THREE.Group();
webcamMark.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.08), new THREE.MeshStandardMaterial({ color: 0x8899aa })));
const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, -0.05, 0), 0.35, 0xffd34d, 0.1, 0.06);
webcamMark.add(arrow);
s3.add(webcamMark);
// you: arms and hands (ready-made), plus a head and a body to hang them on
const arms3 = new BodyArms(body, { parent: s3 });
const headMesh = new THREE.Group();
headMesh.add(new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 14), new THREE.MeshStandardMaterial({ color: 0x2b2420 })));
const visor = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.09, 0.08), new THREE.MeshStandardMaterial({ color: 0xc8302c }));
visor.position.set(0, 0, -0.1); headMesh.add(visor);
s3.add(headMesh);
const torso = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.5, 0.18), new THREE.MeshStandardMaterial({ color: 0x3a5a8c, roughness: 0.9 }));
s3.add(torso);
let orbit = 0, orbitDrag = null;
c3.addEventListener("pointerdown", (e) => { orbitDrag = { x: e.clientX, o: orbit }; c3.setPointerCapture(e.pointerId); });
c3.addEventListener("pointermove", (e) => { if (orbitDrag) orbit = orbitDrag.o - (e.clientX - orbitDrag.x) * 0.01; });
c3.addEventListener("pointerup", () => { orbitDrag = null; });
const look3 = new THREE.Vector3(0, 1.3, 0), smoothLook = new THREE.Vector3(0, 1.3, 0);
function draw3d(t) {
  const W = c3.clientWidth, H = c3.clientHeight;
  if (W && (c3.width !== Math.round(W * r3.getPixelRatio()) || c3.height !== Math.round(H * r3.getPixelRatio()))) { r3.setSize(W, H, false); cam3.aspect = W / H; cam3.updateProjectionMatrix(); }
  const p = arms3.update(t);                                  // (the body in the app's room: no game head)
  const S = body.solver;
  webcamMark.position.set(0, S.cam.height, 0);
  arrow.setDirection(new THREE.Vector3(-Math.sin(S.cam.yaw), 0, -Math.cos(S.cam.yaw)));
  headMesh.visible = torso.visible = p.ready;
  if (p.ready) {
    headMesh.position.copy(p.head.position); headMesh.quaternion.copy(p.head.quaternion);
    torso.position.set(p.neck.x, p.neck.y - 0.42, p.neck.z);
    torso.quaternion.copy(p.torso.quaternion);
    look3.set(p.neck.x, p.neck.y - 0.25, p.neck.z);
  }
  smoothLook.lerp(look3, 0.08);
  const yaw = (p.ready ? p.torso.yaw : 0) + orbit;
  cam3.position.set(smoothLook.x + Math.sin(yaw) * 2.1, smoothLook.y + 1.3, smoothLook.z + Math.cos(yaw) * 2.1);
  cam3.lookAt(smoothLook);
  r3.render(s3, cam3);
}

// ---------------------------------------------------------------------------------------------- how it's doing
const fmtCm = (m) => Math.round(m * 100) + " cm";
function checks() {
  const st = body.status(), S = body.solver, s = st.stats, a = body.app || {};
  const L = body.out.hands.left.confidence > 0.5, R = body.out.hands.right.confidence > 0.5;
  const items = [
    ["The app", st.link === "open" ? "linked" : st.link === "tap" ? "tap to link" : "not linked yet", st.link === "open" ? "good" : "bad"],
    ["Webcam", a.camera || "—", /USB webcam \d/.test(a.camera || "") ? "good" : "warn"],
    ["Trackers", a.tracker || "—", /graphics|processor/.test(a.tracker || "") ? "good" : "warn"],
    ["Looks a second", s.rate ? Math.round(s.rate) + "" : "—", s.rate >= 20 ? "good" : s.rate >= 10 ? "warn" : "bad"],
    ["Hands", (L && R) ? "both" : L ? "left only" : R ? "right only" : "none", (L && R) ? "good" : (L || R) ? "warn" : "bad"],
    ["Headset (red)", S.camAlign.ready ? (body.out.head.seen ? "seen" : "lined up (not in view)") : "not found yet", S.camAlign.ready ? "good" : "bad"],
    ["Picture", S.mirror ? "mirrored (handled)" : "the right way round", "good"],
    ["Delay (picture → here)", s.ageMs ? Math.round(s.ageMs) + " ms" : "—", s.ageMs && s.ageMs < 90 ? "good" : "warn"],
    ["Calibrated", body.settings.handScale !== 1 || body.settings.armScale !== 1 ? "hands ×" + (+body.settings.handScale).toFixed(2) + ", arms ×" + (+body.settings.armScale).toFixed(2) : "not yet", body.settings.handScale !== 1 ? "good" : "warn"],
  ];
  $("checks").innerHTML = items.map(([k, v, c]) => `<div class="check ${c}"><b>${k}</b>${v}</div>`).join("");
  const pill = $("pill");
  pill.textContent = st.text;
  pill.className = st.link === "open" && body.out.ready ? "ok" : st.link === "open" ? "warn" : "";
  $("picInfo").textContent = picCount ? (img.naturalWidth || "?") + " × " + (img.naturalHeight || "?") : "";
  $("bodyInfo").textContent = body.out.ready ? "eyes " + fmtCm(body.out.room.eyes.y) + " up" : "";
  $("calInfo").textContent = "Calibrated: hand size ×" + (+body.settings.handScale).toFixed(3) + ", arm length ×" + (+body.settings.armScale).toFixed(3) + " (1 = average for your height)";
  $("foot").innerHTML = `BodyLink viewer ${VERSION} · <code>${location.host}</code> · ${a.app ? "app " + a.app + " · " : ""}${a.linked != null ? a.linked + " page(s) linked" : ""}`;
  $("picHint").style.display = lastLook && (lastLook.hands || []).length ? "none" : "";
}

// ---------------------------------------------------------------------------------------------- settings
const fields = {
  sHeight: { key: "height", get: (v) => +v / 100, show: (s) => Math.round(s * 100) },
  sCamHeight: { key: "camHeight", get: (v) => +v / 100, show: (s) => Math.round(s * 100) },
  sFov: { key: "fov", get: (v) => +v, show: (s) => Math.round(s) },
  sMirrored: { key: "mirrored", get: (v) => (v === "auto" ? "auto" : v === "true"), show: (s) => String(s) },
  sSmooth: { key: "smooth", get: (v) => +v, show: (s) => s, label: "vSmooth", text: (s) => (+s).toFixed(2) },
  sPredict: { key: "predict", get: (v) => +v, show: (s) => s, label: "vPredict", text: (s) => Math.round(s) + " ms" },
  sLatency: { key: "camLatency", get: (v) => +v, show: (s) => s, label: "vLatency", text: (s) => Math.round(s) + " ms" },
  sCrouch: { key: "crouch", check: true },
  sRes: { key: "camRes", get: (v) => v, show: (s) => s },
  sBody: { key: "body", check: true },
};
function showSettings() {
  for (const [id, f] of Object.entries(fields)) {
    const el = $(id), v = body.settings[f.key];
    if (v === undefined || document.activeElement === el) continue;
    if (f.check) el.checked = !!v; else el.value = f.show(v);
    if (f.label) $(f.label).textContent = f.text(v);
  }
  $("sWalk").checked = !!viewerPrefs.walk;
}
for (const [id, f] of Object.entries(fields)) {
  const el = $(id);
  el.addEventListener(f.check ? "change" : "change", () => body.set({ [f.key]: f.check ? el.checked : f.get(el.value) }));
  if (f.label) el.addEventListener("input", () => { $(f.label).textContent = f.text(f.get(el.value)); });
}
$("sWalk").addEventListener("change", () => { viewerPrefs.walk = $("sWalk").checked; savePrefs(); });
body.on("config", () => { showSettings(); showGames(); });

// ---------------------------------------------------------------------------------------------- games
function showGames() {
  const games = Array.isArray(body.settings.games) ? body.settings.games : [];
  const list = $("gameList");
  list.innerHTML = "";
  if (!games.length) list.innerHTML = `<div style="color:var(--dim);font-size:13px">No games yet: add one below.</div>`;
  games.forEach((g, i) => {
    const row = document.createElement("div"); row.className = "game";
    const go = document.createElement("button"); go.className = "go"; go.textContent = "▶ " + g.name;
    go.title = g.url; go.onclick = () => { location.href = g.url; };
    const del = document.createElement("button"); del.className = "small"; del.textContent = "✕"; del.title = "Remove";
    del.onclick = () => { const next = games.slice(); next.splice(i, 1); body.set({ games: next }); };
    row.append(go, del); list.append(row);
  });
}
$("gAdd").onclick = () => {
  const name = $("gName").value.trim(), url = $("gUrl").value.trim();
  if (!name || !/^https?:\/\//.test(url)) { $("gUrl").focus(); return; }
  body.set({ games: [...(body.settings.games || []), { name, url }] });
  $("gName").value = ""; $("gUrl").value = "";
};

// ---------------------------------------------------------------------------------------------- panels
const panels = { bSettings: "pSettings", bGames: "pGames" };
for (const [b, p] of Object.entries(panels)) {
  $(b).onclick = () => {
    const open = !$(p).classList.contains("open");
    for (const q of Object.values(panels)) $(q).classList.remove("open");
    if (open) { $(p).classList.add("open"); showSettings(); showGames(); $(p).scrollIntoView({ behavior: "smooth", block: "nearest" }); }
  };
}

// ---------------------------------------------------------------------------------------------- calibrating
// Spoken, with beeps, so you can do it with the phone already in the headset.
let audio = null;
function beep(freq = 880, ms = 120, vol = 0.15) {
  try {
    audio = audio || new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq; g.gain.value = vol;
    o.connect(g).connect(audio.destination);
    o.start(); g.gain.setTargetAtTime(0, audio.currentTime + ms / 1000, 0.02); o.stop(audio.currentTime + ms / 1000 + 0.1);
  } catch (e) {}
}
// (Chrome only lets a page make sounds after a tap: the sound player is started on the button's tap)
function unlockAudio() {
  try { audio = audio || new AudioContext(); if (audio.state === "suspended") audio.resume(); } catch (e) {}
}
function say(text) {
  try { speechSynthesis.cancel(); speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { rate: 1.05 })); } catch (e) {}
}
let calTimer = null;
function stopCal() { clearInterval(calTimer); calTimer = null; $("cal").classList.remove("open"); }
$("calStop").onclick = stopCal;
$("bCal").onclick = () => {
  unlockAudio();
  $("cal").classList.add("open");
  const lead = 10;
  let left = lead;
  const line = "Put the phone in the headset and stand under the webcam. When you hear the beeps, hold both arms straight out in front of you, at shoulder height, and keep still.";
  $("calText").textContent = line; $("calBig").textContent = left; say(line);
  calTimer = setInterval(async () => {
    left--;
    $("calBig").textContent = left > 0 ? left : "hold still";
    if (left <= 3 && left > 0) beep(660);
    if (left > 0) return;
    clearInterval(calTimer);
    beep(990, 300);
    const r = await body.calibrate(2.5);
    beep(r.ok ? 1320 : 330, 250);
    const done = r.ok
      ? `Done. Hand size times ${r.handScale.toFixed(2)}, arm length times ${r.armScale.toFixed(2)}. Saved for every game.`
      : `That didn't work: ${r.why}. Make sure the webcam sees both hands and your headset, then try again.`;
    $("calText").textContent = done; $("calBig").textContent = r.ok ? "✓" : "✕"; say(done);
    setTimeout(stopCal, 6000);
  }, 1000);
};

// ---------------------------------------------------------------------------------------------- the headset view
// The phone in the Cardboard-style holder: two pictures side by side where the lenses are, with the gentle warp the
// lenses undo (the same layout Monkey MR / the Zombie Shooter tuned for the Galaxy S23 Ultra), head tracking from
// the phone's motion sensor, your arms, and balls round you to touch.
const VIEW = { fov: 90, screenMm: 157, lensSpacing: 63, k1: 0.07, k2: 0.02, eyePx: 1200 };
const UPV = new THREE.Vector3(0, 1, 0), ZEE = new THREE.Vector3(0, 0, 1);
const TILT = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
class MotionHead {                         // (Monkey MR's: whichever way you face when it starts is "ahead")
  constructor() { this.q = new THREE.Quaternion(); this.yawZero = null; this.seen = false; this.on = (e) => this.handle(e); }
  set(x, y, z, w) { this.q.set(x, y, z, w); this.seen = true; }       // (the tests' pretend motion sensor)
  start() { this.yawZero = null; this.seen = false; addEventListener("deviceorientation", this.on); }
  stop() { removeEventListener("deviceorientation", this.on); }
  handle(e) {
    if (e.alpha == null) return;
    const d = Math.PI / 180, sa = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * d;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(e.beta * d, e.alpha * d, -e.gamma * d, "YXZ"));
    q.multiply(TILT).multiply(new THREE.Quaternion().setFromAxisAngle(ZEE, -sa));
    if (this.yawZero === null) { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q); this.yawZero = Math.atan2(-f.x, -f.z); }
    q.premultiply(new THREE.Quaternion().setFromAxisAngle(UPV, -this.yawZero));
    this.q.copy(q); this.seen = true;
  }
}
const motion = new MotionHead();
let hs = null;
function makeHeadset() {
  const canvas = $("hsCanvas");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x182430);
  scene.fog = new THREE.Fog(0x182430, 6, 18);
  scene.add(new THREE.HemisphereLight(0xdde9ff, 0x2a2420, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(2, 4, 1); scene.add(key);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(8, 48), new THREE.MeshStandardMaterial({ color: 0x2c3a44, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  scene.add(new THREE.GridHelper(16, 32, 0x4a6070, 0x34444f));
  const rig = new THREE.Group(); scene.add(rig);          // the room you stand in (you start at its middle)
  const head = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  // (the head is only handed over once the motion sensor has said where it is: before that it's a guess)
  const arms = new BodyArms(body, { parent: rig, head: () => (motion.seen ? head : null) });
  // balls to touch, round you at arm's reach
  const balls = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, r = 0.5 + (i % 2) * 0.12, y = 1.0 + (i % 3) * 0.25;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.07, 20, 14), new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(i / 10, 0.6, 0.5), emissive: 0x000000, roughness: 0.4 }));
    m.position.set(Math.sin(a) * r, y, -Math.cos(a) * r);
    m.userData = { lit: 0, freq: 440 * Math.pow(2, i / 5) };
    rig.add(m); balls.push(m);
  }
  // a little sign ahead: how it's going
  const signCanvas = document.createElement("canvas"); signCanvas.width = 512; signCanvas.height = 128;
  const signTex = new THREE.CanvasTexture(signCanvas);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.25), new THREE.MeshBasicMaterial({ map: signTex, transparent: true }));
  sign.position.set(0, 1.95, -1.6); rig.add(sign);
  // two eyes, each drawn into its own picture, then both pictures put where the lenses are
  const rts = [], cams = [], comp = new THREE.Scene(), ortho = new THREE.OrthographicCamera(0, 1, 1, 0, 0.1, 10), panels = [];
  for (let i = 0; i < 2; i++) {
    const rt = new THREE.WebGLRenderTarget(VIEW.eyePx, VIEW.eyePx, { samples: 4 });
    rt.texture.colorSpace = THREE.LinearSRGBColorSpace;          // (drawn in linear light, turned to screen colours at the end)
    rts.push(rt);
    cams.push(new THREE.PerspectiveCamera(VIEW.fov, 1, 0.02, 60));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: rts[i].texture }, k1: { value: VIEW.k1 }, k2: { value: VIEW.k2 } },
      vertexShader: "varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "uniform sampler2D map; uniform float k1; uniform float k2; varying vec2 vUv;\n" +
        "void main() { vec2 d = vUv * 2.0 - 1.0; float r2 = dot(d, d); float f = (1.0 + k1 * r2 + k2 * r2 * r2) / (1.0 + k1 + k2);\n" +
        "  vec2 s = d * f * 0.5 + 0.5; if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }\n" +
        "  vec3 c = texture2D(map, s).rgb; float edge = max(abs(s.x - 0.5), abs(s.y - 0.5)) * 2.0; c *= smoothstep(1.0, 0.93, edge);\n" +
        "  gl_FragColor = vec4(c, 1.0);\n  #include <colorspace_fragment>\n}",
      depthTest: false, depthWrite: false,
    });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat); comp.add(p); panels.push(p);
  }
  return { renderer, scene, rig, head, arms, balls, sign, signCanvas, signTex, rts, cams, comp, ortho, panels, signT: 0 };
}
function drawHeadset(t) {
  const H = hs, R = H.renderer, c = R.domElement;
  const W = c.clientWidth, Ht = c.clientHeight;
  if (c.width !== Math.round(W * R.getPixelRatio()) || c.height !== Math.round(Ht * R.getPixelRatio())) R.setSize(W, Ht, false);
  const eyeH = 0.936 * (body.settings.height || 1.75);
  H.head.quaternion.copy(motion.q);
  H.head.position.set(0, eyeH, 0);
  const p0 = body.out;
  if (viewerPrefs.walk && p0.ready) H.head.position.add(p0.headMove);
  const p = H.arms.update(t);
  // touching the balls
  for (const b of H.balls) {
    let touch = false;
    for (const side of ["left", "right"]) {
      const hand = p.hands[side];
      if (hand.confidence < 0.5) continue;
      const dx = hand.position.x - b.position.x, dy = hand.position.y - b.position.y, dz = hand.position.z - b.position.z;
      if (dx * dx + dy * dy + dz * dz < 0.11 * 0.11) touch = true;
    }
    if (touch && b.userData.lit < 0.5) beep(b.userData.freq, 90, 0.12);
    b.userData.lit = touch ? 1 : Math.max(0, b.userData.lit - 0.04);
    b.material.emissive.setRGB(b.userData.lit * 0.8, b.userData.lit * 0.8, b.userData.lit * 0.6);
  }
  if (t - H.signT > 0.5) {
    H.signT = t;
    const g = H.signCanvas.getContext("2d"), s = body.solver.stats;
    g.clearRect(0, 0, 512, 128); g.fillStyle = "rgba(10,16,22,0.75)"; g.fillRect(0, 0, 512, 128);
    g.fillStyle = "#e8edf2"; g.font = "bold 40px system-ui"; g.textAlign = "center";
    g.fillText(p.ready ? "BodyLink: touch the balls" : "looking for you…", 256, 56);
    g.font = "28px system-ui"; g.fillStyle = "#9fb3c8";
    g.fillText(`${Math.round(s.rate || 0)} looks/s · hands ${(p.hands.left.confidence > 0.5) + (p.hands.right.confidence > 0.5)} · ${Math.round(s.ageMs || 0)} ms`, 256, 102);
    H.signTex.needsUpdate = true;
  }
  // the two eyes
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(H.head.quaternion);
  const autoClear = R.autoClear;
  for (let i = 0; i < 2; i++) {
    const cam = H.cams[i];
    cam.position.copy(H.head.position).addScaledVector(right, (i === 0 ? -0.5 : 0.5) * 0.064);
    cam.quaternion.copy(H.head.quaternion); cam.updateMatrixWorld();
    R.setRenderTarget(H.rts[i]); R.clear(); R.render(H.scene, cam);
  }
  R.setRenderTarget(null); R.setClearColor(0x000000, 1); R.clear();
  const Wd = W, Hd = Ht;
  H.ortho.left = 0; H.ortho.right = Wd; H.ortho.top = Hd; H.ortho.bottom = 0; H.ortho.updateProjectionMatrix();
  const ppm = Wd / VIEW.screenMm, circle = Math.min(63 * ppm, Hd, Wd / 2), spacing = VIEW.lensSpacing * ppm;
  for (let i = 0; i < 2; i++) { H.panels[i].position.set(Wd / 2 + (i === 0 ? -1 : 1) * spacing / 2, Hd / 2, -1); H.panels[i].scale.set(circle, circle, 1); }
  R.render(H.comp, H.ortho);
  R.autoClear = autoClear;
}
let wakeLock = null;
$("bHeadset").onclick = async () => {
  unlockAudio();
  mode = "headset";
  $("headset").classList.add("open");
  if (!hs) hs = makeHeadset();
  motion.start();
  body.want({ pic: false });                         // (no pictures needed in the headset: less to send)
  body.setHome();
  try { await document.documentElement.requestFullscreen(); } catch (e) {}
  try { await screen.orientation.lock("landscape"); } catch (e) {}
  try { wakeLock = await navigator.wakeLock.request("screen"); } catch (e) {}
  $("hsNote").style.opacity = 1; setTimeout(() => { $("hsNote").style.opacity = 0; }, 4000);
  say("Put the phone in the headset.");
};
$("headset").addEventListener("click", () => {
  if (mode !== "headset") return;
  mode = "setup";
  $("headset").classList.remove("open");
  motion.stop();
  body.want({ pic: true });
  try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {}
  try { if (wakeLock) wakeLock.release(); } catch (e) {}
});

// ---------------------------------------------------------------------------------------------- the frame loop
let lastChecks = 0, last3d = 0;
function frame() {
  const t = performance.now() / 1000;
  if (mode === "headset" && hs) drawHeadset(t);
  else {
    if (picNew || lastLook) { drawPicture(); picNew = false; }
    if (t - last3d > 1 / 30) { last3d = t; draw3d(t); }
    if (t - lastChecks > 0.25) { lastChecks = t; checks(); }
  }
  requestAnimationFrame(frame);
}
showSettings(); showGames();
requestAnimationFrame(frame);
window.__bl = { body, THREE, arms3, get hs() { return hs; }, motion, headingOf, drawPicture };
