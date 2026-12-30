# Recordings (optional)

The game makes all its sounds in code. To use a real recording instead, save it here under one of
these names, as `.mp3`, `.ogg`, `.wav` or `.m4a`, and reload the page. Any you leave out stay generated.

Loops (should repeat without a gap):

- `engine_low`, `engine_mid`, `engine_high`: car engine held at 2200, 4400 and 7000 rpm
  (if yours differ, change `rpm` in `CONFIG.sound.engineLayers`)
- `truck_engine`: diesel lorry engine at a steady speed
- `nitro_loop`: nitro or jet roar
- `tyre_screech`: tyres sliding on asphalt
- `grass`: driving on grass or dirt
- `mud`: driving through deep, wet mud
- `wind`: wind at speed

Played once:

- `nitro_start`, `nitro_end`: ignition and shut-off
- `gear_shift`
- `splash`: hitting a puddle of mud
- `crash_car`, `crash_barrier`, `crash_wall`, `crash_tree`, `crash_truck`
- `truck_horn`
- `monster_step`, `monster_roar`, `monster_slam`, `monster_sweep`, `monster_breath` (about 2 s of fire), `monster_warning` (an attack begins)
- `car_crush` (destroyed by the monster), `car_back` (back on the track), `near_miss`
- `beep` (countdown), `go`, `checkpoint`, `lap`, `finish`, `missed`

Look for the CC0 licence, for example with the licence filter on freesound.org, and note the source
in `public/CREDITS.md`.
