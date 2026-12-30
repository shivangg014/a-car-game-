# Split-Screen Racer

Two-player split-screen 3D racing game for the browser (Chrome on macOS).
Three.js + Vite + plain JavaScript modules. No game engine, physics library or downloaded assets.

## Run

- `npm install`, then `npm run dev`, and open the printed address (normally http://localhost:5173)
- `npm test` runs the simulation tests in Node, including a full 3-lap race driven by an autopilot
- `npm run build` makes a production build in `dist/`

## Controls

| Action | DualShock 4 | WASD player | Arrows player |
| --- | --- | --- | --- |
| Steer | Left stick | A / D | Left / Right |
| Accelerate | R2 (analog) | W | Up |
| Brake / reverse | L2 (analog) | S | Down |
| Handbrake | Square | Space | Right Shift |
| Reset to track | Triangle | R | Backspace |
| Pause / resume | Options | Esc | Esc |

Enter presses the main button on any screen. Options also starts a new race from the results.

## Files

Simulation (no rendering or browser code, so it runs in Node):

- `src/config.js`: every tunable number, with comments. Tune here first.
- `src/simulation.js`: one fixed physics step: cars, collisions, race rules
- `src/carPhysics.js`: car movement, grip, map edge, car-to-car bumps
- `src/track.js`: track centre line and queries (nearest point, on road, position at distance)
- `src/race.js`: countdown, checkpoints, laps, positions, reset location, winner

Presentation (reads the simulation, never changes it):

- `src/view.js`: renderer, two viewports, interpolation between physics steps
- `src/carModel.js`: car shape and wheel animation
- `src/chaseCamera.js`: follow camera
- `src/trackMesh.js`: road, lines, start banner
- `src/environment.js`: sky, sun, shadows, grass, trees, fence
- `src/textures.js`: textures drawn in code
- `src/hud.js`, `src/minimap.js`: on-screen race information
- `src/screens.js`: start screen, pause and results dialog

Glue:

- `src/main.js`: main loop and game states (menu, racing, paused, results)
- `src/input.js`: gamepads and keyboard, turned into one control object per player
- `test/`: simulation tests and the autopilot they use

## Rules to keep

- Physics runs at a fixed timestep (`CONFIG.simulation.timestep`). Never use frame time in it.
- `carPhysics.js` must not import anything visual. `CarModel.update()` only receives
  `forwardSpeed` and `steerAngle`, so either side can be replaced alone.
- Physics takes `{ steer, throttle, brake, handbrake }` and does not know the input device.
- New tunable numbers go in `config.js` with a comment.
- Call `input.poll()` exactly once per frame.

## Conventions

- Metres, seconds, radians. Y is up; the ground is the XZ plane.
- Forward is `(sin heading, cos heading)` in (x, z), so models face +Z.
- Positive steer and positive `lateral` mean the driver's right. Turning right lowers `heading`.
- `s` is distance along the centre line from the start line. Gate 0 is the start/finish line.
- Ground surfaces all sit at y = 0 and are layered by `renderOrder` (see `trackMesh.js`).

## Known limits

- Trees and the start banner posts have no collision.
- Controllers must report Chrome's "standard" layout. Others show a warning on the start screen.
- In Chrome's full-screen mode, Esc leaves full screen before it can pause.
- In development, `window.game` exposes the running game in the console.

Not built yet, on purpose: sound, extra menus, more tracks, AI cars, power-ups, online play.
