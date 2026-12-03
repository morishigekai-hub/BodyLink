# BodyLink: briefing for Claude

Read this first in every session. When a decision is made or a lesson is learned, update this file in the same change.

## What it is

BodyLink tracks your upper body for phone-headset VR games. A USB webcam hangs from the bedroom ceiling looking
straight down, about 1 m above the player's head. It's plugged into a Galaxy S23 Ultra, which sits in a red
Cardboard-style holder with Joy-Cons for buttons. Chrome on the S23 can't use a USB webcam, so an Android app reads
it, tracks hands and head, and serves the result to any page on the phone. The owner's games are three.js web pages
(the Zombie Shooter, Monkey MR, AR Lab and others) that run in Chrome on that phone. They attach with
`web/bodylink.js` (+ `web/bodylink-three.js`).

The owner is technical but not a web developer: explain in plain language. Say what you could and couldn't check.
You can't run the phone; the owner's reports, screenshots of the app's screen and the viewer's checks are the truth.

**This repository is public.** Never commit the app's signing key (`android/bodylink.keystore`,
`android/keystore-password.txt`, both git-ignored) or personal details. Builds sign with a one-off key, so an update
needs the old app uninstalled. If the owner makes the repository private, commit the key: remove those two lines from
.gitignore. A key made on 2 December 2026 may still be in the sandbox at the time. The build then uses it by itself.

## Rules

- **Comments say why, in plain language.** Every bug fixed gets a test.
- **One brain:** all the tracking logic lives in `web/bodylink.js` (pages run it), not in the app. The app only
  measures: webcam, MediaPipe, headset finder, motion sensor. Tuning numbers are in `TUNE` and `DEFAULTS` there.
- **A setting** is a key in `DEFAULTS` (bodylink.js), in `Settings.KEYS` (Java: checks and limits), and in the
  viewer's `fields` (index.html + viewer.js). A test checks the defaults agree.
- **The message format** is in `core/Wire.java` (writer) and `BodySolver.feed` (reader): change both, and the tests'
  simulator (`tests/sim/world.js`), together.
- Small changes on a branch, through a pull request with what changed, why, what was tested and what to check on the
  phone. Keep `CHANGELOG.md` up to date. Bump `VERSION` in `web/bodylink.js` when the library changes, and
  `android/app-version.txt` when the app changes. Copy the new `bodylink.js` into each game that uses it.

## The project

- `web/bodylink.js`: everything a page needs, no other files.
  - `BodyLink` is the link: a WebSocket to `ws://127.0.0.1:47800/ws`. It waits for a first tap when Chrome's Local
    Network Access permission is still to be asked, and reconnects by itself.
  - `BodySolver` is the brain:
    - `CamAligner`: the camera's yaw from the headset against the IMU, plus mirror votes.
    - `solveHand`: a least-squares 3D hand from 21 rays and MediaPipe's world shape.
    - `HandTrack`: a Kalman filter per hand in camera space (anisotropic: the depth axis is noisier), a turn filter,
      shape smoothing, outlier gating, and the speed noise floor for prediction.
    - `assign`: left and right by continuity, body side, reach, the forearm's direction and learnt MediaPipe labels,
      with swap recovery.
    - Torso model, `twoBoneIK` + `naturalPole` for elbows, `GameAligner` for the game's yaw against the app's IMU,
      and calibration.
- `web/bodylink-three.js`: `BodyArms`, ready-made arms and hands (instanced finger joints).
- `web/index.html` + `web/viewer.js`: the viewer, served by the app at `http://127.0.0.1:47800/`.
- `android/`, the app (Java):
  - `core/` is pure Java and tested here: `LinkServer`, `Hub`, `Settings`, `MiniJson`, `HeadsetFinder` (a faithful
    port of the Zombie Shooter's overhead.js headFromPicture), `HeadMotion` (rotation vector to the room-frame head
    quaternion; the up edge is chosen by gravity), `Wire`.
  - `TrackerService`: the foreground service, server, sensor, status.
  - `Webcam`: UVCAndroid. Frames come from the frame callback, and from an ImageReader preview copy as a fallback.
  - `Trackers`: MediaPipe hands on every frame, body on every third, the headset finder, messages, pictures.
  - `MainActivity` (permissions, USB, start, open the viewer) and `BodyLinkApp` (crash record).
  - `app/build.gradle` copies `../web` into `assets/web` (`copyWeb`). The workflow downloads the `.task` models.
- `tests/`:
  - `unit/` (Node): the brain against the simulator, the link with a fake socket, and the real Java server
    (`FakeApp`) with real WebSockets.
  - `java/`: `CoreTest` and `FakeApp`. The fixtures are made by `make-fixtures.mjs` from `tests/ref/overhead_ref.js`.
  - `android-stubs/`: stand-in classes, so the Android code type-checks here.
  - `browser/run.mjs`: the viewer in headless Chrome against FakeApp.
  - `sim/`: `world.js` is the simulated room, written independently of the brain. `explore.mjs` prints per-movement
    numbers.

## Test

    sh tests/java/run.sh             # 78 Java checks
    sh tests/android-stubs/check.sh  # the Android code compiles against the stand-ins (-Werror)
    npm test                         # 48 Node checks, about 40 s (simulated movements, the real server)
    node tests/browser/run.mjs       # 22 headless-Chrome checks (Playwright + /usr/bin/google-chrome)
    node tests/sim/explore.mjs "" '{"fov":72,"camHeight":2.62}'   # per-movement numbers, for tuning

GitHub runs the first three before building the APK. The app itself can only be built on GitHub (no Android tools
here) and only tried on the phone. GitHub Actions runs and logs can be read through `gh api .../actions/runs`;
secrets and Actions settings can't be reached from the sandbox.

## Devices and known facts

- **The phone:** Galaxy S23 Ultra, Chrome, a red Cardboard-style holder. The holder view layout is screenMm 157,
  lensSpacing 63, a light warp, fov 90 (tuned in Monkey MR / the Zombie Shooter).
- **The webcam:** on the ceiling about 1 m above the head, straight down, wide. The S23 doesn't offer USB cameras to
  Chrome, but a USB camera app reads it, so the app does too.
- **From straight above, MediaPipe's body tracker barely works** (its detector needs a face). So the shoulders are
  modelled and the elbows come from IK. The red headset gives the head's direction (the Zombie Shooter v3.1 found it
  in 116 of 171 frames of a real ceiling video).
- **Chrome 147+ asks once per website** before a page may open `ws://127.0.0.1` ("Local Network Access"). The viewer
  is served from 127.0.0.1 itself, so it isn't asked.
- **Unverified on the phone** (check first when the owner reports back):
  - whether UVCAndroid's frame callback delivers pictures with no preview surface (the app adds an ImageReader
    surface and falls back to it; the status says "pictures from the webcam" or "pictures from the preview copy");
  - MediaPipe on the GPU inside a foreground service while Chrome draws (it falls back to the CPU after errors);
  - the IMU's event timestamps being on the elapsedRealtimeNanos clock;
  - Samsung's battery saver stopping the service;
  - real MediaPipe noise from above, compared with the simulator's (the depth noise sets `TUNE.qDepth/sigDepth`).
- **Seeing what the app does:**
  - the app's screen shows the status lines (webcam, trackers, looks/s, hands/s, headset/s, motion sensor/s, pages
    linked) and the last crash;
  - the notification shows a short status;
  - the viewer's checks and the pages' `{t:"status"}` show the same.

## Decisions

- v1 architecture: the app measures and the pages compute. The brain is testable here, and tuning needs no new APK.
- The transport is a local WebSocket, not the Zombie Shooter's TWA message port. Any game in plain Chrome can attach
  without assetlinks or being launched by the app.
- The hand filter is a Kalman filter in camera space with a smaller process noise along the camera axis (the depth
  from the hand's size wobbles about 2–3 cm a look). A surprise boosts it, at most ×25. Speed is capped at 5 m/s.
  Prediction defaults to 60 ms, at most 12 cm, with a per-axis speed noise floor so a still hand doesn't shake.
  Jumps between looks fade over 35 ms.
- Elbows: twoBoneIK with a natural pole (down, out, back; out as the hand rises), blended 45% with "the forearm
  continues from the back of the hand".
- The torso follows the head past a dead zone of about 26°, drifts over 3 s, and faces between both hands when they're
  in front.
- Calibration is "both arms straight out in front" (a T-pose doesn't fit a 72° webcam 1 m up). It measures handScale
  (depth) and armScale.
- The game's alignment pairs each game frame with the app IMU heading interpolated between the two looks either side.
  The first version compared only frames within 60 ms of a look, which failed at low frame rates.

## Lessons

- A lambda in a field initializer can't read a blank final field: `this::method` instead. The stand-in compile found
  it before GitHub did.
- A custom three.js ShaderMaterial drawing render-target pictures to the screen needs `#include
  <colorspace_fragment>`, or the picture comes out far too dark.
- Node's fetch (undici) can crash on an unread response body when the server closes: read every body in tests.
- The viewer must link to `location.host`, not the default port: the pretend app runs on any port.
- **Maven Central limits GitHub's shared computers** ("429 Too Many Requests"; the first build of this repository
  failed on it, December 2026, though every test had passed). The workflow keeps Gradle's downloads between builds
  (actions/cache) and, only when that's the cause, waits and builds again. A real mistake still fails at once.
