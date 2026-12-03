// ==== bodylink-three.js :: Ready-made arms and hands for a three.js game, moved by BodyLink.
//
//   import { BodyLink } from "./bodylink.js";
//   import { BodyArms } from "./bodylink-three.js";
//   const body = new BodyLink();
//   const arms = new BodyArms(body, { camera });        // the game's head camera
//   ...each frame, after the camera has moved:  arms.update();
//
// The arms hang in the camera's parent (or `parent`), placed round the camera the way your real arms are round your
// eyes, turned the way the game's view is turned (BodyLink lines that up by itself). So whatever moves your player
// (sticks, a vehicle) carries the arms along, and turning your head doesn't swing them.
// Each hand has 21 points (finger joints) shown as little balls and bones; upper arm and forearm are tubes.
// arms.pose is BodyLink's latest answer (in the same space): hands' places, grip and pinch, elbows, for your game's
// own use (grabbing, punching, pushing off the ground...).
//
// Options: { camera, head: () => ({ position, quaternion }) (instead of a camera: for a two-eye holder view),
//            parent, skin: 0xd9a066, sleeve: 0x3a5a8c, fingers: true, showLost: false, scale: 1 }

import * as THREE from "three";

const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
const Y = new THREE.Vector3(0, 1, 0);

export class BodyArms {
  constructor(body, opts = {}) {
    this.body = body;
    this.opts = { skin: 0xd9a066, sleeve: 0x3a5a8c, fingers: true, showLost: false, scale: 1, ...opts };
    this.camera = opts.camera || null;
    this.parent = opts.parent || (this.camera && this.camera.parent) || null;
    this.group = new THREE.Group();
    this.group.name = "BodyLink arms";
    if (this.parent) this.parent.add(this.group);
    const skin = new THREE.MeshStandardMaterial({ color: this.opts.skin, roughness: 0.7, metalness: 0 });
    const sleeve = new THREE.MeshStandardMaterial({ color: this.opts.sleeve, roughness: 0.8, metalness: 0 });
    this.materials = { skin, sleeve };
    const tube = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true);
    const ball = new THREE.SphereGeometry(1, 14, 10);
    this.sides = {};
    for (const side of ["left", "right"]) {
      const s = {};
      s.upper = new THREE.Mesh(tube, sleeve);
      s.fore = new THREE.Mesh(tube, skin);
      s.shoulder = new THREE.Mesh(ball, sleeve);
      s.elbow = new THREE.Mesh(ball, skin);
      s.wrist = new THREE.Mesh(ball, skin);
      // the hand: one ball per joint and one tube per bone, each drawn as an instance (two draws per hand)
      s.joints = new THREE.InstancedMesh(ball, skin, 21);
      s.bones = new THREE.InstancedMesh(tube, skin, BONES.length);
      for (const m of [s.upper, s.fore, s.shoulder, s.elbow, s.wrist, s.joints, s.bones]) { m.frustumCulled = false; this.group.add(m); }
      this.sides[side] = s;
    }
    this.pose = null;
    this._m = new THREE.Matrix4(); this._p = new THREE.Vector3(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3();
    this._a = new THREE.Vector3(); this._b = new THREE.Vector3(); this._d = new THREE.Vector3();
  }

  // Where the game's head is, in the arms' space.
  headNow() {
    if (this.opts.head) {
      const h = this.opts.head();
      return h ? { position: h.position, quaternion: h.quaternion } : null;
    }
    const cam = this.camera;
    if (!cam) return null;
    if (!this.parent || cam.parent === this.parent) return { position: cam.position, quaternion: cam.quaternion };
    // (the camera lives somewhere else: work out where it is in the arms' space)
    cam.updateWorldMatrix(true, false); this.parent.updateWorldMatrix(true, false);
    this._m.copy(this.parent.matrixWorld).invert().multiply(cam.matrixWorld).decompose(this._p, this._q, this._s);
    return { position: this._p, quaternion: this._q };
  }

  // Moves everything to where your arms are now. t: seconds (performance.now() / 1000), the moment being drawn.
  update(t) {
    if (!this.parent && this.camera && this.camera.parent) { this.parent = this.camera.parent; this.parent.add(this.group); }
    const head = this.headNow();
    const p = this.body.pose(t, head);
    this.pose = p;
    const k = this.opts.scale;
    for (const side of ["left", "right"]) {
      const s = this.sides[side], arm = p.arms[side], hand = p.hands[side];
      const show = p.ready && (arm.confidence > 0.05 || this.opts.showLost);
      for (const m of [s.upper, s.fore, s.shoulder, s.elbow, s.wrist, s.joints, s.bones]) m.visible = show;
      if (!show) continue;
      this.tube(s.upper, arm.shoulder, arm.elbow, 0.05 * k, 0.042 * k);
      this.tube(s.fore, arm.elbow, arm.wrist, 0.04 * k, 0.03 * k);
      s.shoulder.position.copy(arm.shoulder); s.shoulder.scale.setScalar(0.055 * k);
      s.elbow.position.copy(arm.elbow); s.elbow.scale.setScalar(0.042 * k);
      s.wrist.position.copy(arm.wrist); s.wrist.scale.setScalar(0.032 * k);
      const fingers = this.opts.fingers && hand.confidence > 0.05;
      s.joints.visible = s.bones.visible = fingers;
      if (!fingers) continue;
      for (let i = 0; i < 21; i++) {
        const r = (i === 0 ? 0.022 : [4, 8, 12, 16, 20].includes(i) ? 0.009 : 0.011) * k;
        this._m.compose(this._p.copy(hand.points[i]), this._q.identity(), this._s.setScalar(r));
        s.joints.setMatrixAt(i, this._m);
      }
      BONES.forEach(([a, b], i) => {
        this._a.copy(hand.points[a]); this._b.copy(hand.points[b]);
        this.boneMatrix(this._a, this._b, (a === 0 ? 0.012 : 0.008) * k);
        s.bones.setMatrixAt(i, this._m);
      });
      s.joints.instanceMatrix.needsUpdate = true; s.bones.instanceMatrix.needsUpdate = true;
    }
    return p;
  }

  // A tube from a to b, radius ra at a and rb at b (a cylinder is close enough at arm sizes: rb is its look).
  tube(mesh, a, b, ra, rb) {
    this._a.copy(a); this._b.copy(b);
    const d = this._d.subVectors(this._b, this._a), l = d.length();
    mesh.position.addVectors(this._a, this._b).multiplyScalar(0.5);
    if (l > 1e-5) mesh.quaternion.setFromUnitVectors(Y, d.multiplyScalar(1 / l));
    mesh.scale.set((ra + rb) / 2, Math.max(l, 1e-4), (ra + rb) / 2);
  }
  boneMatrix(a, b, r) {
    const d = this._d.subVectors(b, a), l = d.length();
    this._p.addVectors(a, b).multiplyScalar(0.5);
    if (l > 1e-5) this._q.setFromUnitVectors(Y, d.multiplyScalar(1 / l)); else this._q.identity();
    this._m.compose(this._p, this._q, this._s.set(r, Math.max(l, 1e-4), r));
  }

  setVisible(v) { this.group.visible = v; }
  dispose() {
    if (this.group.parent) this.group.parent.remove(this.group);
    for (const s of Object.values(this.sides)) { s.joints.dispose(); s.bones.dispose(); }
    this.materials.skin.dispose(); this.materials.sleeve.dispose();
  }
}
