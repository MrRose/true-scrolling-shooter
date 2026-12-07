# True Scrolling Shooter

A 3D vertical shoot-'em-up for Android phones, built with [Three.js](https://threejs.org) and packaged as an app with [Capacitor](https://capacitorjs.com).

## Play it

- **On your phone (app):** open the [latest release](../../releases/tag/latest), download `true-scrolling-shooter.apk`, and open it. Android asks you to allow installs from your browser the first time.
- **In the browser:** https://mrrose.github.io/true-scrolling-shooter/ (after GitHub Pages is turned on, see below).

## Controls

- Drag anywhere on the screen to fly. The ship follows your finger's movement, so your finger never covers it.
- Your ship fires on its own.
- **P** gems add guns (up to 5), **+** gems give an extra life.
- A warship boss arrives about every 70 seconds.
- On a computer: arrow keys or WASD to fly, P or Esc to pause.

## How it's built

| File | What it does |
| --- | --- |
| `src/main.js` | Game loop, player, enemies, waves, boss, collisions, HUD |
| `src/fx.js` | Particles, shockwaves, scrolling neon world, bloom and screen effects |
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
