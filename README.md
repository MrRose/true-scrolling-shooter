# True Scrolling Shooter

A 3D vertical shoot-'em-up for Android phones, built with [Three.js](https://threejs.org) and packaged as an app with [Capacitor](https://capacitorjs.com).

## Play it

- **On your phone (app):** open the [latest release](../../releases/tag/latest), download `true-scrolling-shooter.apk`, and open it. Android asks you to allow installs from your browser the first time.
- **In the browser:** https://mrrose.github.io/true-scrolling-shooter/ (after GitHub Pages is turned on, see below).

## Controls

World time is frozen until you scroll.

- **Drag down** to move time forward, as fast as you drag. A flick keeps time moving briefly.
- **Drag up** to rewind time. Everything goes back: enemies, bullets, explosions, your ship's path and score.
- **Drag sideways** to steer. A ring marks where you're steering, and the ship only flies there while time moves forward.
- Rewinding drains the **REWIND** meter, which refills slowly while time moves forward (6 seconds of rewind when full).
- You have one life: a single hit destroys the ship. Rewind to before the hit to undo it, or press **Retry**.
- Your ship fires on its own. **P** gems add guns (up to 5), **+** gems add 2 seconds of rewind energy (once per gem, even if you rewind and collect it again).
- A warship boss arrives after about 70 seconds of world time.
- On a computer: mouse wheel up = forward, wheel down = rewind; or arrow keys / WASD (up/down for time, left/right to steer).

## How it's built

| File | What it does |
| --- | --- |
| `src/main.js` | Time control and rewind, game state, player, enemies, waves, boss, collisions, HUD |
| `src/fx.js` | Particles, shockwaves, scrolling world and screen effects, all driven by world time so they rewind |
| `src/models.js` | Ships and bullets, built from primitive shapes (no asset files) |
| `src/audio.js` | Sound effects synthesized with the Web Audio API |
| `android/` | The Capacitor Android app that wraps the game |

Every push to `main` runs two GitHub Actions workflows:

- **Build Android APK** builds the game and publishes the APK on the `latest` release.
- **Deploy web version** publishes the game to GitHub Pages.

## One-time setup: GitHub Pages

In the repository, go to **Settings → Pages** and set **Source** to **GitHub Actions**. Then re-run the "Deploy web version" workflow from the **Actions** tab.

## Developing on a computer (optional)

```sh
npm install
npm run dev        # play at http://localhost:5173
npm run build      # build into dist/
npx cap sync android && cd android && ./gradlew assembleDebug
```

The Capacitor CLI needs Node.js 24 or newer.
