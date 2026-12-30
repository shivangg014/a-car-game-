# Split-Screen Racer

Two-player split-screen 3D racing game for the browser (Chrome on macOS).
Three.js + Vite + plain JavaScript modules. No game engine or physics library. Everything is built in code, except an optional car model (see below).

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
| Nitro (hold) | Circle | E | Enter |
| Reset to track | Triangle | R | Backspace |
| Pause / resume | Options | Esc | Esc |

Enter presses the main button on any screen. Options also starts a new race from the results,
after a short wait so a held nitro button can't skip them. Graphics quality (Low / High) is on the start screen.

## Files

Simulation (no rendering or browser code, so it runs in Node):

- `src/config.js`: every tunable number, with comments. Tune here first.
- `src/simulation.js`: one fixed physics step: cars, collisions, race rules
- `src/carPhysics.js`: car movement, grip, map edge, car-to-car bumps
- `src/nitro.js`: nitro tank: fuel, refill and how strongly it pushes
- `src/track.js`: track centre line and queries (nearest point, on road, position at distance)
- `src/race.js`: countdown, checkpoints, laps, positions, reset location, winner

Presentation (reads the simulation, never changes it):

- `src/view.js`: scene, cars, cameras, crash effects, interpolation between physics steps
- `src/renderPipeline.js`: HDR rendering of both views, bloom, ACES tone mapping
- `src/car/carModel.js`: assembles one car and animates it
- `src/car/carBody.js`: bodywork, glass, trim, interior. The curves in `SHAPE` set the car's shape
- `src/car/carWheels.js`, `carSpoiler.js`, `carLights.js`, `carNitro.js`: wheels and brakes, rear wing, lamps and light on the road, bottle and flames
- `src/car/carMaterials.js`: paint, glass, carbon and so on; one set per car
- `src/car/carDamage.js`: dents, scratches, cracked headlight, loose bumper
- `src/car/carGltf.js`: loads `car.glb` if there is one
- `src/car/geometryTools.js`: curves, merging, and projecting details onto the bodywork
- `src/particles.js`: pooled sparks and debris
- `src/speedLines.js`: nitro streaks, one per player's view
- `src/sky.js`: sky, clouds and the reflections taken from them
- `src/chaseCamera.js`: follow camera
- `src/trackMesh.js`: road, lines, start banner
- `src/environment.js`: sun, shadows, grass, trees, fence
- `src/textures.js`: textures drawn in code
- `src/hud.js`, `src/minimap.js`: on-screen race information
- `src/screens.js`: start screen, pause and results dialog

Glue:

- `src/main.js`: main loop and game states (menu, racing, paused, results)
- `src/input.js`: gamepads and keyboard, turned into one control object per player
- `test/`: simulation tests, the autopilot they use, and `closeup.js` (console helpers for inspecting cars)

## Rules to keep

- Physics runs at a fixed timestep (`CONFIG.simulation.timestep`). Never use frame time in it.
- `carPhysics.js` must not import anything visual. `CarModel.update()` only reads
  `forwardSpeed`, `steerAngle`, `braking`, `reversing` and `nitro.level`, so either side can be replaced alone.
- Damage is visual only. The simulation reports crashes through `takeImpacts()`; nothing flows back.
- Things that first appear mid-race must be drawn once in `View.#prepareEffects()`, or they cause a stutter.
- Physics takes `{ steer, throttle, brake, handbrake, nitro }` and does not know the input device.
- New tunable numbers go in `config.js` with a comment.
- Call `input.poll()` exactly once per frame.

## Conventions

- Metres, seconds, radians. Y is up; the ground is the XZ plane.
- Forward is `(sin heading, cos heading)` in (x, z), so models face +Z.
- Positive steer and positive `lateral` mean the driver's right. Turning right lowers `heading`.
- `s` is distance along the centre line from the start line. Gate 0 is the start/finish line.
- Ground surfaces all sit at y = 0 and are layered by `renderOrder` (see `trackMesh.js`).

## Using a downloaded car

Save it as `public/models/car.glb` and reload. The console lists its parts. It is scaled, turned and
split into wheels automatically; wheel parts need "wheel", "tyre" or "rim" in their names. If it drives
backwards, set `reversed` in `CONFIG.carModel.glb`, where the material names for paint and lamps are too.
It gets the lights on the road, flames and damage, but not the code-built wing, nitro bottle or bumpers.

## Looks

- Very bright pure red turns orange under ACES tone mapping. Brake lights therefore stay below about 2
  and get their glow from halos.
- Only values above `effects.bloomThreshold` glow.
- Shadows cover the area around one player at a time and are redrawn for each view.

## Known limits

- Trees and the start banner posts have no collision.
- Controllers must report Chrome's "standard" layout. Others show a warning on the start screen.
- In Chrome's full-screen mode, Esc leaves full screen before it can pause.
- In development, `window.game` exposes the running game in the console.

Not built yet, on purpose: sound, extra menus, more tracks, AI cars, online play.
