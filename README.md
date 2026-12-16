# True Scrolling Shooter

A 3D vertical shoot-'em-up for Android phones, built with [Three.js](https://threejs.org) and packaged as an app with [Capacitor](https://capacitorjs.com).

## Play it

- **On your phone (app):** open the [latest release](../../releases/tag/latest), download `true-scrolling-shooter.apk`, and open it. Android asks you to allow installs from your browser the first time.
- **In the browser:** https://mrrose.github.io/true-scrolling-shooter/ (after GitHub Pages is turned on, see below).

## Controls

World time is frozen until you scroll.

- **Drag down** to move time forward, as fast as you drag. A flick keeps time moving briefly.
- **Drag up** to rewind time. The world goes back: enemies, bullets, explosions, your ship's path and score.
- **Drag sideways** to steer. A ring marks where you're steering (red if that spot is a wall), and the ship only flies there while time moves forward.
- Rewinding drains the **REWIND** meter (15 seconds when full), which refills slowly while time moves forward.
- On a computer: mouse wheel up = forward, wheel down = rewind; or arrow keys / WASD.

## Rules

- **Walls, turrets and bullets are deadly.** One hit and the ship is gone. Rewind to before the crash, or press **Retry**.
- **Bonuses travel back in time with you.** Keys, gun upgrades and energy stay yours when you rewind, and a bonus you took never comes back.
- **Keys open doors.** A key opens every door of its color, for good.
- **Your gun is a key too.** Armored walls and armored enemies only take damage from a gun at their level or higher. Weaker shots bounce off.
- **Turrets can't be destroyed.** Curtain turrets fire rows of bullets with a moving gap; stream turrets fire pulsing columns. Walls stop bullets.
- **Every rewind creates a new timeline.** The path you abandoned stays on the ground as a ghost trail, so you can see where your earlier attempts went.

## Making levels

Levels are text maps in `src/level.js`: 8 characters per line, read from the bottom up (the ship starts on the bottom line). The full legend is at the top of that file: `#` wall, `2`–`5` armored wall, `r`/`R` red key/door, `P` gun upgrade, `+` energy, `d` drone, `T` curtain turret, `E` exit, and so on. Hint messages are attached to line numbers.

`npm run check-level` checks that the exit can be reached: it explores the level, collects every key and upgrade it can reach, and repeats until nothing new opens up. The Android and web builds run this check first, so a level that can't be finished fails the build.

## How it's built

| File | What it does |
| --- | --- |
| `src/level.js` | Level maps, the map legend and the map parser |
| `src/main.js` | Time control and rewind, inventory, level collisions, enemies, timelines, HUD |
| `scripts/check-level.mjs` | Checks that each level can be finished |
| `src/fx.js` | Particles, shockwaves, scrolling world and screen effects, all driven by world time so they rewind |
| `src/models.js` | Ships, enemies, keys and bullets, built from primitive shapes (no asset files) |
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
