# Changelog

## v1.0.0 (app version 1), 2 December 2026: the first version

- **The app** reads a USB webcam on the ceiling over USB, finds your hands (MediaPipe, on the graphics chip) and your
  red headset in every picture, records the phone's head turn, and serves it all at `http://127.0.0.1:47800` (a
  WebSocket for looks, settings for every page, small pictures for the viewer). It also gets each picture a second way
  (a preview copy), in case the webcam library's frame callback stays silent on a phone.
- **The brain** (`web/bodylink.js`) turns the looks into a smooth upper body for any page: head, neck, shoulders,
  elbows, wrists, hands with fingers, grip and pinch. The camera lines itself up from the headset and the motion
  sensor, mirrored webcams are found by themselves, hands are told apart (even crossed), and the game's view is lined
  up by itself (and again after a recentre). There are Kalman filters, prediction, fading of jumps between looks, and
  calibration with your arms straight out in front.
- **Ready-made arms** for three.js games (`web/bodylink-three.js`).
- **The viewer**: what the webcam sees (dots and arrow drawn over it), your body in 3D, checks, settings, spoken
  calibration, your games, and a headset view (the Galaxy S23 Ultra holder layout) with balls to touch.
- Tests:
  - 48 Node checks, including a simulated room scored per movement and the app's real Java server with real
    WebSocket clients;
  - 78 Java checks (the headset finder gives exactly what the Zombie Shooter's does on 42 pictures);
  - the Android code compiled against stand-ins;
  - 22 headless-Chrome checks of the viewer against a pretend app.
