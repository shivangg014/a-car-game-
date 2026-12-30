# Split-Screen Racer

Two-player split-screen 3D racing game for the browser (Chrome on macOS).
Three.js + Vite + plain JavaScript modules. No game engine or physics library. Models and sounds are made in code;
textures and the day and sunset skies are CC0 photos in `public/` (sources in `public/CREDITS.md`).
A 4 km hilly lap with two tunnels, two muddy sections, trucks, solid trees, 8 flagged checkpoints, 3 times of day and 3-5 laps.
Up to 6 AI rivals (3 difficulties) and a 58 m monster that stands over the road, one leg on each side, from 15 s into the race.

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

Menus: D-pad, left stick or arrow keys to move, Cross or Enter to choose. M mutes. Options also starts a new
race from the results, after a short wait so a held nitro button can't skip them. Time of day, laps,
rivals, difficulty, monster, graphics quality and volume are on the start screen (volume is on the pause screen too) and are remembered by the browser.

## Files

Simulation (no rendering or browser code, so it runs in Node):

- `src/config.js`: every tunable number, with comments. Tune here first.
- `src/simulation.js`: one fixed physics step: cars, trucks, collisions, race rules
- `src/carPhysics.js`: car movement, grip, hills, being pushed out of things, car-to-car bumps
- `src/nitro.js`: nitro tank: fuel, refill and how strongly it pushes
- `src/track.js`: centre line, heights and queries (nearest point, on road, slope, position at distance)
- `src/terrain.js`: height of the land around the road
- `src/tunnels.js`: tunnel walls, how dark a place is, keeping the camera inside
- `src/scenery.js`: where trees, bushes, barriers, signs and lamp posts stand
- `src/obstacles.js`: everything solid that stands still
- `src/trucks.js`: truck types, driving, lane changes, horn, collisions, safe reset places
- `src/race.js`: countdown, checkpoints, split times, laps, positions, reset location, winner, race events
- `src/mud.js`: where mud is and what it does to a car
- `src/racingLine.js`, `src/rivals.js`: AI drivers: racing line, braking, overtaking, avoiding cars and trucks, running or waiting when the monster attacks
- `src/monster/monster.js`: the monster's behaviour: dropping into a zone, choosing a fair moment to attack, hits, close calls, stamping, kicking trucks, solid legs
- `src/monster/monsterPlaces.js`: its zones, what the scenery keeps clear for it, the boulders beside its feet
- `src/random.js`: repeatable random numbers

Presentation (reads the simulation, never changes it):

- `src/view.js`: scene, cars, trucks, cameras, crash effects, interpolation between physics steps
- `src/renderPipeline.js`: HDR rendering of both views, bloom, ACES tone mapping
- `src/timeOfDay.js`: switches sky, sun, fog, shadows, reflections and lamps together; `src/sky.js`: the skies
- `src/indoorShading.js`: tunnel darkness and lamp light in the shaders; `src/tunnelMesh.js`: tunnels
- `src/trackMesh.js`, `src/groundMesh.js`, `src/groundShading.js`: road, kerbs, land; `src/stripGeometry.js`: strips along the track
- `src/grass.js`: 3D grass around each camera; `src/trees.js`, `src/treeGeometry.js`: trees in three levels of detail
- `src/roadside.js`: barriers, signs, street lamps; `src/environment.js`: the rest of the scenery
- `src/raceMarkers.js`: checkpoint flags, their glow for one player, start arch
- `src/truckModel.js`: lorries, their lamps, and fading one that hides a player's car
- `src/worldMaterials.js`, `src/images.js`, `src/textures.js`: materials, loading photos, textures drawn in code
- `src/car/`: `carModel.js` assembles a car from `carBody.js` (shape curves in `SHAPE`), `carWheels.js`, `carSpoiler.js`,
  `carLights.js`, `carNitro.js`, `carMaterials.js`; `carDamage.js` dents it; `carGltf.js` loads `car.glb`; `geometryTools.js` helps
- `src/particles.js`, `src/speedLines.js`: sparks and debris, nitro streaks
- `src/effects.js`: mud, smoke, dust, fire and embers, moved entirely by the graphics card
- `src/mudMesh.js`, `src/tyreTracks.js`: mud surface, tyre tracks in and after it
- `src/nameTags.js`: rivals' names; `src/car/carLook.js`, `carLivery.js`, `carFar.js`: who drives what, and the light distant car
- `src/monster/`: `monsterShape.js` (joints and rock), `monsterPose.js` (poses worked out each frame so hands land where
  the simulation says), `lavaRock.js` (material), `monsterModel.js` (puts it together, or plays `monster.glb`), `monsterEffects.js`,
  `rockWall.js` (boulders)
- `src/attackMarker.js`: red danger area, the blow passing over it, then cracked ground; `src/car/carWreck.js`: crushed car
- `src/slowMotion.js`: draws one player's view from the recent past, after a wreck or a close call; the race itself never slows
- `src/chaseCamera.js`: follow camera
- `src/hud.js`, `src/minimap.js`: on-screen race information
- `src/screens.js`: sound gate, start screen, pause and results dialog, moving through menus

Sound:

- `src/audio/gameAudio.js`: mixes and plays everything; one channel per player
- `src/audio/synth.js`: every sound as numbers; `src/audio/library.js`: uses a recording from `public/sounds` if there is one
- `src/audio/gearbox.js`: pretend gears for the engine sound

Glue:

- `src/main.js`: main loop and game states (gate, menu, racing, paused, results)
- `src/input.js`: gamepads and keyboard, turned into one control object per player, and menu controls
- `test/`: simulation and sound tests, the autopilot they use, `escape.js` (a driver who runs or waits when the monster attacks), and `closeup.js` (console helpers: place cameras, `liveFps()`)

## Rules to keep

- Physics runs at a fixed timestep (`CONFIG.simulation.timestep`). Never use frame time in it.
- `carPhysics.js` must not import anything visual. `CarModel.update()` only reads
  `forwardSpeed`, `steerAngle`, `braking`, `reversing` and `nitro.level`, so either side can be replaced alone.
- Damage is visual only. The simulation reports crashes through `takeImpacts()`; nothing flows back.
- Things that first appear mid-race must be drawn once in `View.#prepareEffects()`, or they cause a stutter.
- Physics takes `{ steer, throttle, brake, handbrake, nitro }` and does not know the input device.
- New tunable numbers go in `config.js` with a comment.
- Call `input.poll()` exactly once per frame.
- `track.groundAt(x, z)` is the only source of ground height. Physics, meshes, scenery and cameras all use it.
- Things only one player may see go on layer `1 + player`; per-view values are set just before that view is drawn.
- New objects that can enter a tunnel need `IndoorShading`, or they stay bright inside.
- No more real lights: street and tunnel lamps are done in shaders and road decals, to keep 60 fps.
- Trucks keep `trucks.minGap` apart along the lap whatever their lane. That is what stops them blocking the road.
- After moving a checkpoint, run the tests: one checks that cutting across the grass never pays.

- `simulation.cars` holds the cars racing now (0 and 1 are the players), `simulation.allCars` always all 8. Models exist for all 8.
- The monster decides hits in the simulation from places on the road, measured as metres "before" it; its model follows.
- Every attack covers the whole road from `safeFront` to `attackRange`. Between its legs and just behind is always safe,
  except from a stamp on a car that has stopped there.
- An attack may only begin when every car can either get through its legs in time (`canRun`) or stop before the red area
  (`canWait`), allowing for a person's reaction and for slower cars in front. If not, it waits, or warns for longer.
  `test/monster.test.js` proves this with real driving in every zone. Run it after changing car speed, braking, nitro,
  zones or anything in `CONFIG.monster`.
- A zone needs a gentle road from 45 m before to 15 m behind, no tunnel or mud within 50 m before or 20 m behind, and no
  checkpoint within 50 m before it. Long stretches without a zone leave the monster waiting where nobody comes.
- `monster.keepsAway(s)`: no car may be put back there.
- The model is built 45 m tall and drawn `monster.scale` times larger; poses are worked out in the model's own metres.
- `monster.takeEvents()` and `takeReturned()` are read once per frame in `main.js` and passed to view, sound and HUD.
- Effects must depend only on their start values and `effects.time`, or slow motion breaks. Anything new that moves
  must be added to the `SlowMotion` list in `view.js`, and must set its whole rotation each frame, not just one angle.
- Only the two players have a real headlight; rivals use road decals.

## Conventions

- Metres, seconds, radians. Y is up; the ground is the XZ plane.
- Forward is `(sin heading, cos heading)` in (x, z), so models face +Z.
- Positive steer and positive `lateral` mean the driver's right. Turning right lowers `heading`.
- `s` is distance along the centre line from the start line. Gate 0 is the start/finish line, gates 1-8 the checkpoints.
- The drawn land dips slightly under the road, so the two never flicker.

## Using a downloaded car

Save it as `public/models/car.glb` and reload. The console lists its parts. It is scaled, turned and
split into wheels automatically; wheel parts need "wheel", "tyre" or "rim" in their names. If it drives
backwards, set `reversed` in `CONFIG.carModel.glb`, where the material names for paint and lamps are too.
It gets the lights on the road, flames and damage, but not the code-built wing, nitro bottle or bumpers.

## Using a downloaded monster

Save it as `public/models/monster.glb` and reload. It is scaled to `CONFIG.monster.height`, should face +Z and stand with
its feet about 17 m apart. Animations are found by name: idle, roar, slam, sweep, breath, stomp. Each blow is taken to land half way through its clip. Hits still
follow the red area, so clips whose hand lands elsewhere will look slightly off.

## Looks

- Very bright pure red turns orange under ACES tone mapping. Brake lights therefore stay below about 2
  and get their glow from halos.
- Only values above `effects.bloomThreshold` glow.
- Shadows cover the area around one player at a time and are redrawn for each view.

## Sounds

All generated. To use a recording, drop a file into `public/sounds` under a name listed in its `README.md`.

## Known limits

- Boulders stay beside each monster zone all race, so they show where it can appear, not where it is. The rows reach
  57-67 m from the road; a longer way round is possible but far slower than waiting.
- A player hit by the monster returns at the last checkpoint, which can cost up to about 30 s.
- Rivals still driving when both players finish get an estimated time, marked in the results.
- Bushes and leaves are not solid; trunks, posts, barriers, walls and trucks are.
- Browsers play no sound until a click or key press; a controller button alone may not count.
- Controllers must report Chrome's "standard" layout. Others show a warning on the start screen.
- In Chrome's full-screen mode, Esc leaves full screen before it can pause.
- In development, `window.game` exposes the running game in the console.

Not built yet, on purpose: more tracks, online play.
