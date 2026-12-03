# BodyLink

Your arms, hands and head in your phone-headset games, from a USB webcam on the ceiling.

BodyLink is an Android app. It reads a USB webcam hanging from the ceiling and looking straight down at you (Chrome
can't use a USB webcam on a Galaxy S23, but an app can). It finds your hands and your red headset in every picture
on the phone itself, adds the phone's motion sensor, and hands the result to any game running in Chrome on the same
phone. Every frame the game draws, it gets:

- **your head**: where your eyes are and where you're looking;
- **your neck and shoulders**;
- **your elbows, wrists and hands**: 21 finger points per hand, plus how hard you're gripping and pinching.

It's built to be smooth. Every part has its own filter, the webcam's delay is mostly predicted away, any jump between
looks fades out, and the camera and your game's view line themselves up.

It comes with its own **viewer**. It shows what the webcam sees, your body in 3D, settings and calibration, and has a
**headset view** with your arms in front of you and balls to touch.

## What you need

- An Android phone (64-bit ARM: the Galaxy S23 Ultra and nearly every recent phone) with Chrome.
- A USB webcam (any "UVC" webcam) and a USB-C OTG adapter or cable.
- The webcam on the ceiling, looking **straight down**, about 1 m above your head when you stand, seeing you and
  your hands round you. A wide-angle webcam helps.
- A **red** Cardboard-style headset. From above, the red box in front of your dark hair is how BodyLink tells which
  way your head faces.

## Install

1. On the phone, download **BodyLink.apk**:
   <https://github.com/morishigekai-hub/BodyLink/releases/download/app-latest/BodyLink.apk> (or this repository's
   **Releases** page, under "BodyLink app (latest)"). Open it and allow installing.
   - While this repository is public, each build is signed with a one-off key. To install a newer version, uninstall
     the old BodyLink first; your settings start afresh. A private repository can keep one key, so updates install
     over each other.
2. Plug the webcam in, then open **BodyLink**. Allow the camera (Android asks before an app may use a USB webcam),
   notifications and the USB webcam.
3. The viewer opens in Chrome at `http://127.0.0.1:47800/`.

The webcam can only be used by one app at a time, so close the Zombie Shooter app (or any USB camera app) first.

## Set it up (about five minutes)

1. **What the webcam sees.** Stand under it with the headset on. Your hands should get white dots and your head a
   yellow circle with an arrow pointing the way you face. If they don't, move the webcam, turn on more light, or keep
   your hands where it can see them.
2. **Settings:** your height, the webcam's height above the floor (measure it), and how wide the webcam sees (most
   are 60–80°, wide ones 90° or more).
3. **Turn your head** left and right once. That lines up how the camera's picture is turned in your room, and finds
   out whether the webcam mirrors its picture.
4. **Calibrate.** Tap Calibrate, put the phone in the headset and stand under the webcam. When you hear the beeps,
   hold both arms straight out in front of you at shoulder height and keep still for three seconds. This measures your
   hand size (it sets how high your hands are) and your arm length, and saves them for every game.
5. **Headset view.** Put the phone in the headset. Your arms are in front of you; touch the balls. Tap the screen to
   come back.

## Add it to a game

For a three.js game: copy `web/bodylink.js` and `web/bodylink-three.js` into the game (next to three.js, say
`vendor/`), then:

```js
import { BodyLink } from "./vendor/bodylink.js";
import { BodyArms } from "./vendor/bodylink-three.js";

const body = new BodyLink();                     // links to the BodyLink app on this phone
const arms = new BodyArms(body, { camera });     // your game's head camera: the arms hang round it

function frame() {
  // ...move and turn the camera as the game does (phone motion, sticks)...
  arms.update();                                 // the arms and hands, where yours are right now
  const p = arms.pose;                           // for the game's own use:
  //   p.hands.right.position, p.hands.right.quaternion, p.hands.right.grip (0..1), p.hands.right.pinch
  //   p.hands.left.points[8] (the index fingertip), p.arms.left.elbow, p.arms.left.shoulder, p.head, p.neck
  //   p.hands.right.confidence (1 = seen now; fades when it's out of view)
  renderer.render(scene, camera);
}
```

- **Chrome asks once per website** to let it "reach apps and services on this device". Allow it. The question comes
  after your first tap on the page (or call `body.connectNow()` from your own Start button).
- **Two-eye headset view** (a holder view drawing each eye itself): give the head instead of a camera, as
  `new BodyArms(body, { head: () => ({ position, quaternion }), parent })`.
- **Lining up is automatic.** BodyLink compares the game's head turn with the app's own motion sensor. If the game
  recentres ("ahead" turns), call `body.recenter()` to line up at once (it also catches up by itself in about a
  third of a second).
- **Walking round your room:** `p.headMove` is how far your eyes have moved since you started, in the game's
  directions. Add it to the camera's position to let the webcam move your view. `body.setHome()` makes where you are
  now the starting point.
- **Without three.js:** `body.pose(t, { position, quaternion })` returns the same answer as plain `{x, y, z}` and
  `{x, y, z, w}` objects (`t` in seconds, `performance.now() / 1000`).
- **How it's going:** `body.status().text`, for a start screen or debug line.

Everything is in the space of the camera's parent, in metres, with three.js's directions: x right, y up, z towards
your back.

## How it works

- **The app** (`android/`) reads the webcam over USB (the UVCAndroid library, as the Zombie Shooter app does) at
  640 × 480 or 1280 × 720, 30 pictures a second. On every picture it runs Google's MediaPipe hand tracker on the
  phone's graphics chip, plus the body tracker on every third picture if it's switched on. It also finds the red
  headset (a copy of the Zombie Shooter's headset finder) and records how your head was turned when the picture was
  taken. Each look goes to every linked page over a local WebSocket (`ws://127.0.0.1:47800/ws`). Nothing leaves the
  phone.
- **The brain** (`web/bodylink.js`) runs in each page:
  - **The camera is lined up** from your headset's direction in the picture against the phone's motion sensor. This
    keeps working as you turn round, and keeps following the sensor's slow drift.
  - **Each hand's 3D place** comes from where its 21 points are in the picture and its shape in metres.
  - **Left and right** are told apart by following each hand, by which side of you it's on, and by which way your
    forearm points back to its shoulder. MediaPipe's own labels are only used once they've proved reliable.
  - **Your head** is the headset's place, turned round your neck with the phone's exact head turn.
  - **Your shoulders** sit on your neck and turn with your chest. The chest follows your head past about 25° and faces
    between your hands when they're out in front.
  - **Each elbow** is placed so both arm bones keep their lengths, pointing where a real elbow would. That uses where
    the hand is and which way it points.
  - **Smoothing:** each hand has a Kalman filter (steady when still, catches up at once on a sudden move). Hands are
    smoothed more up and down than sideways, because their height comes from their size in the picture.
- **The viewer** (`web/index.html`, `web/viewer.js`) is served by the app itself.

## What it can and can't do

- **From straight above, your elbows and shoulders aren't seen; they're worked out** from your head and hands, the
  way a Quest does with no camera on your body. In tests they come out within about 1.5–6 cm.
- **Hand height is the least exact part.** From the ceiling it comes from how big your hand looks, so it wobbles a
  couple of centimetres; it's smoothed more than the rest, and Calibrate takes out the size difference between your
  hands and MediaPipe's standard hand.
- **Delay.** The webcam takes about 50 ms to deliver a picture and the trackers about 15 ms. About 60 ms of that is
  predicted away (Settings › Predict ahead). Very fast punches still trail a little, and more prediction overshoots a
  little.
- **It needs to see the red headset** to line the camera up. Hands keep working while your arms cover the headset
  for a few seconds.
- The phone runs the trackers and your game together. If a game gets slow, set the webcam picture to 640 × 480 and
  switch the body tracker off.

Measured in the test room (simulated: a ceiling webcam 1 m above your head, MediaPipe-like noise, the webcam's delay,
the phone's drift):

| Movement                                   | hands      | elbows   | shoulders |
|--------------------------------------------|------------|----------|-----------|
| holding still (shake ~2.5 mm)              | ~3 cm      | ~1.5 cm  | ~1.3 cm   |
| reaching about, looking round, crossing    | 2.7–4.5 cm | 1.5–5.7 cm | 1.3–3.4 cm |
| turning right round                        | ~3.2 cm    | ~3.7 cm  | ~2.9 cm   |
| fast punches (2.5 m/s)                     | ~12 cm (it trails) | ~5.3 cm | ~2.1 cm |

## Settings (viewer › Settings; the app keeps them for every game)

| Setting | What it does |
|---|---|
| Your height | sizes your body (shoulders, arms, where your eyes are) |
| Webcam height | the webcam's lens above the floor |
| Webcam's view | how wide the webcam sees, side to side, in degrees |
| Mirrored picture | auto (found as soon as you turn your head), no, or yes |
| Smoothness | quicker and shakier, or steadier and softer |
| Predict ahead | how much of the webcam's delay is predicted away |
| Webcam delay | how long the webcam takes to deliver a picture |
| Follow crouching | your head goes down when you crouch (off: it stays at standing height) |
| Webcam picture | 640 × 480 (quick) or 1280 × 720 (sharper hands) |
| Body tracker too | MediaPipe's whole-body tracker; rarely useful from straight above |

## When something's wrong

- **The viewer says "can't reach the BodyLink app".** Open the BodyLink app and check its notification. If you
  swiped the app away, tracking stopped with it.
- **A game never links.** On the game's page in Chrome, open the address bar's site settings and allow "apps on this
  device" (local network). Then tap the page.
- **"Webcam: no USB webcam"** or **"not allowed".** Unplug and replug the webcam, open BodyLink again and allow it.
  Only one app can use the webcam at a time.
- **No dots on your hands.** Get more light, bring the webcam lower, or try 1280 × 720.
- **The arms point the wrong way.** Turn your head left and right under the webcam so it sees your red headset.
- **The app stopped with an error.** Open it again: its screen shows the error. A screenshot of that helps.

## Developing

No build step for the pages. The app is built on GitHub (`.github/workflows/android.yml`): the tests run first, then
the APK is published as a release.

```
npm test                       # the brain, the link, and the app's real Java server with real WebSocket clients
sh tests/java/run.sh           # the app's pure-Java parts (headset finder, server, motion maths, settings)
sh tests/android-stubs/check.sh  # the Android code compiles against stand-ins for the Android libraries
node tests/browser/run.mjs     # the viewer in headless Chrome against a pretend app (needs Playwright + Chrome)
node tests/sim/explore.mjs     # how well the brain does on each simulated movement (for tuning)
```

- `web/` — `bodylink.js` (the brain and the link: no other files needed), `bodylink-three.js` (ready-made arms),
  `index.html` + `viewer.js` (the viewer), `vendor/three.module.min.js` (three.js r160, MIT).
- `android/` — the app. `core/` is plain Java, tested on a computer: `LinkServer` (HTTP + WebSocket on 127.0.0.1),
  `Hub` (what pages send and get), `Settings`, `HeadsetFinder`, `HeadMotion`, `Wire` (the messages), `MiniJson`.
  The Android side is `TrackerService`, `Webcam`, `Trackers`, `MainActivity` and `BodyLinkApp`.
- `tests/sim/world.js` — the test room: a person, a ceiling webcam, the phone. Written separately from the brain, so
  a mix-up about which way is up or round shows.
