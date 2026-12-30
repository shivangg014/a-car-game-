// Every tunable number lives here. Units: metres, seconds, radians unless noted.

export const CONFIG = {
  simulation: {
    timestep: 1 / 120, // fixed physics step
    maxFrameTime: 0.1, // longest frame we try to catch up on (avoids a jump after a stall)
  },

  race: {
    laps: 3, // laps to finish, unless changed on the start screen
    timeOfDay: 'day', // day, sunset or night, unless changed on the start screen
    countdownSeconds: 3, // length of 3-2-1 before GO
    resultsDelay: 1.5, // seconds before a button press can leave the results screen
    goMessageSeconds: 1, // how long "GO!" stays on screen
    lapChoices: [3, 4, 5], // offered on the start screen
    // Places on the lap (0-1). All must be passed in order. Two are in the middle of the
    // tight corners, so that cutting across the grass never pays.
    checkpoints: [0.12, 0.24, 0.34, 0.475, 0.622, 0.73, 0.838, 0.945],
    checkpointMargin: 1.8, // the flags stand this far off the road; pass between them
    messageSeconds: 2.6, // how long checkpoint messages stay on screen
    gridDistance: 8, // how far behind the start line the first row stands
    gridRow: 9, // distance between rows; the two players share the last one
    gridSpacing: 3, // sideways offset of each car from the centre line on the grid
    wrongWaySpeed: 3, // speed against the track direction that counts as wrong way
    wrongWayDelay: 1, // seconds of it before the warning shows
    missedGateDistance: 10, // distance beyond a missed gate before the warning shows
    finishedBrake: 0.6, // automatic brake applied to a car after it finishes (0-1)
  },

  car: {
    // Speed
    topSpeed: 55, // forward top speed on road (55 m/s = 198 km/h)
    acceleration: 15, // pull from standstill; fades to 0 at top speed
    brakeDeceleration: 32, // full brake force
    reverseTopSpeed: 12, // top speed backwards
    reverseAcceleration: 9, // pull when reversing
    drag: 3.5, // slowing when off the throttle
    // Steering
    wheelbase: 2.6, // axle distance; shorter turns tighter
    steerAngleLowSpeed: 0.55, // max front wheel angle when slow
    steerAngleHighSpeed: 0.09, // max front wheel angle at top speed
    steerFalloff: 0.5, // below 1 = steering tightens up sooner as speed rises
    steerRate: 9, // how fast wheels follow the stick (higher = snappier)
    maxCorneringForce: 27, // sideways acceleration limit; lower = wider corners at speed
    // Grip: how quickly sideways sliding is cancelled (higher = less sliding)
    grip: 9,
    handbrakeGrip: 1.6,
    grassGrip: 4,
    gripRecovery: 5, // how fast grip returns after a slide
    handbrakeDeceleration: 9, // slowing while the handbrake is held
    handbrakeTurnBoost: 1.45, // extra rotation while the handbrake is held
    // Hills
    slopePull: 9.8, // gravity along the slope (m/s2 on a vertical drop)
    slopeTopSpeed: 0.7, // change in top speed per unit of slope (8% uphill = -5.6%)
    // Grass
    grassTopSpeed: 20, // speed the car can hold on grass
    grassDeceleration: 20, // slowing on grass when above that speed
    // Collisions (each car is three circles: front, middle, rear)
    collisionRadius: 1.05, // radius of each circle
    collisionOffset: 1.15, // distance of the outer circles from the car centre
    bumpRestitution: 0.4, // car-to-car bounciness (0-1)
    wreckFriction: 15, // how quickly a destroyed car slides to a stop
    wallRestitution: 0.3, // bounciness of walls, barriers and trees (0-1)
    wallFriction: 0.25, // speed lost scraping along them (0-1)
  },

  nitro: {
    duration: 3, // seconds a full tank lasts
    refillTime: 14, // seconds from empty to full
    refillDelay: 1, // seconds after use before refilling starts
    accelerationBoost: 1.3, // extra acceleration (1.3 = +130%)
    topSpeedBoost: 0.25, // extra top speed (0.25 = +25%)
    rampUp: 6, // how quickly the push builds (higher = more sudden)
    rampDown: 1.6, // how quickly it fades afterwards
    slowdown: 7, // braking back to normal top speed once it fades
    // Effects
    flameLength: 1.15, // metres
    cameraFov: 9, // degrees added to the view
    cameraShake: 0.035, // metres of camera movement
    speedLines: 0.3, // brightness of the streaks
    rumbleStrong: 0.25, // controller vibration, 0-1 (heavy motor)
    rumbleWeak: 0.6, // (light motor)
  },

  // Crash damage: looks only, never affects driving.
  damage: {
    minSpeed: 3.5, // hits slower than this (m/s) leave no mark
    maxSpeed: 28, // hits this fast do the most damage
    cooldown: 0.5, // seconds before the same car can be damaged again
    maxTotal: 2.6, // limit on added-up damage (a hardest hit counts as 1)
    dentRadius: 0.38, // metres of bodywork a hit affects
    dentDepth: 0.075, // metres pushed in by the hardest hit
    maxOffset: 0.085, // furthest any point can move, however many hits
    maxWear: 0.7, // limit on scratches and scuffs (0-1)
    crackLightAt: 0.55, // hit strength (0-1) that cracks a headlight
    loosenBumperAt: 0.65, // hit strength that loosens a bumper
    bumperTilt: 0.05, // radians a loose bumper hangs down
    cameraShake: 0.2, // metres of shake from the hardest hit
    sparkPool: 160, // most sparks alive at once
    sparksPerHit: 55, // from the hardest hit
    debrisPool: 48, // most debris pieces alive at once
    debrisPerHit: 14,
  },

  track: {
    width: 16, // road width: room for two cars and a truck side by side
    sampleSpacing: 2, // distance between points the curve is cut into
    mapMargin: 60, // distance from the road to the fence at the map edge
    kerbBendRadius: 130, // bends tighter than this get red and white kerbs
    kerbWidth: 0.95,
    edgeLineWidth: 0.22, // white lines at the road edges
    centreDash: 4, // length of centre dashes and of the gaps between them
    shoulder: 4, // strip beside the road that stays level with it
    // Centre line as [x, z], in driving direction. The curve is closed automatically.
    points: [
      [-260, 300], [-130, 300], [0, 300], [130, 300], [260, 296], // start straight
      [370, 268], [440, 200], [455, 110], // fast sweeper
      [425, 30], [378, -35], [368, -105], [408, -170], [425, -240], // S-bend
      [385, -300], [300, -320], [180, -318], [60, -312], [-60, -310], // back straight
      [-165, -290], [-212, -225], [-180, -160], [-90, -130], [20, -125], [130, -112], // long curve
      [205, -84], [238, -62], [241, -29], [212, -5], [165, 8], [95, 20], [10, 26], [-80, 24], // tight corner 1
      [-170, 34], [-250, 24], [-312, -36], [-352, -120], [-396, -190], // fast bends
      [-432, -217], [-464, -207], [-478, -172], [-474, -100], [-462, 0], [-456, 100], // tight corner 2
      [-436, 200], [-380, 274], // final sweeper
    ],
    // Hills and dips. at: place on the lap (0-1), length: metres from foot to foot,
    // height: metres (negative = dip). Steepest slope = height x 3.14 / length.
    hills: [
      { at: 0.155, height: 7, length: 300 },
      { at: 0.265, height: -5, length: 220 },
      { at: 0.505, height: 8.5, length: 340 },
      { at: 0.655, height: -5.5, length: 240 },
      { at: 0.955, height: 5, length: 210 },
    ],
    maxSlope: 0.08, // steepest road allowed (checked by the tests)
  },

  // Computer-driven cars. They use the same physics, top speed and nitro as the players.
  rivals: {
    choices: [0, 4, 5, 6], // offered on the start screen
    count: 5, // unless changed there
    difficulty: 'medium', // easy, medium or hard, unless changed there
    difficulties: {
      // cornering: share of the grip they use in bends. braking: how late they dare to brake.
      // reaction: seconds between decisions. mistakes: chance per corner. nitro: how eagerly
      // they use it. dodging: chance of judging a monster attack rightly: run through or wait.
      easy: { cornering: 0.22, braking: 0.42, reaction: 0.34, mistakes: 0.13, nitro: 0.25, dodging: 0.7 },
      medium: { cornering: 0.42, braking: 0.58, reaction: 0.22, mistakes: 0.075, nitro: 0.6, dodging: 0.82 },
      hard: { cornering: 0.84, braking: 0.76, reaction: 0.12, mistakes: 0.03, nitro: 1, dodging: 0.93 },
    },
    styles: {
      // risk: closeness of passes. defence: chance of blocking. mistakes: times the chance
      // above. cornering: times the cornering above. care: times the chance to dodge.
      aggressive: { risk: 1.6, defence: 0.45, mistakes: 1.1, cornering: 1.01, care: 0.95 },
      defensive: { risk: 0.9, defence: 0.95, mistakes: 0.8, cornering: 0.98, care: 1 },
      smooth: { risk: 1, defence: 0.35, mistakes: 0.35, cornering: 1, care: 1.05 },
      wild: { risk: 1.8, defence: 0.5, mistakes: 2.6, cornering: 1.05, care: 0.85 },
    },
    // Looks: wing and stripe can be left out; rims: colour of the wheels
    drivers: [
      { name: 'Blaze', number: 27, color: 0xd44a02, style: 'aggressive', stripe: 0x101114, rims: 0x1b1c1f },
      { name: 'Ivy', number: 8, color: 0x0c6b33, style: 'smooth', stripe: 0xe8e2c8, rims: 0xb08d3c },
      { name: 'Rook', number: 66, color: 0x25282d, style: 'defensive', stripe: 0xb8bdc4, wing: false, rims: 0x9aa0a8 },
      { name: 'Comet', number: 5, color: 0xd6a300, style: 'wild', stripe: 0x15171a, rims: 0x1b1c1f },
      { name: 'Nova', number: 91, color: 0x5a1790, style: 'aggressive', stripe: 0xe04fb0, rims: 0xc9ced6 },
      { name: 'Frost', number: 14, color: 0xc9d3dc, style: 'defensive', stripe: 0x1583b8, wing: false, rims: 0x3d4148 },
    ],
    roadEdge: 1.7, // they keep the middle of the car this far from the edge of the road
    passGap: 0.75, // room wanted beside another car when passing
    crossSpeed: 5.2, // sideways speed when changing place on the road
    mudDislike: 9, // higher = more willing to queue for the dry strip
    blockPause: 9, // seconds before the same driver may block again
    pressure: 1.8, // mistakes are this many times likelier with a car close behind
    stuckSeconds: 4, // put back on the track after this long without progress
    detailRange: 24, // full detail, including dents, for rivals this close to a camera
    tagRange: 85, // names show over rivals nearer than this
    tagHeight: 0.026, // size of the names
    finishedSpeed: 26, // they drive on calmly after the finish
    randomSeed: 21,
  },

  monster: {
    level: 'normal', // off, normal or brutal, unless changed on the start screen
    // Places on the lap (0-1) where it can stand over the road: no tunnels, mud, sharp corners,
    // start line, or checkpoint within its reach.
    zones: [0.0582, 0.688, 0.4338, 0.9081, 0.1379],
    firstSeconds: 15, // it never appears earlier than this in a race
    levels: {
      // warning: seconds the road glows before a blow. pause: least and most seconds between
      // attacks. openShare: times the moment after an attack in which its hands are stuck.
      // stay: seconds in one zone after the first car comes near. away: seconds before it drops in elsewhere. zones: how many
      // it uses. attacks: how often it uses each kind, compared with the others.
      normal: { warning: 1.3, pause: [1.75, 3], openShare: 1, stay: [8, 13], away: [1, 2.5], zones: 5, attacks: { slam: 1, sweep: 1, breath: 0.8 } },
      brutal: { warning: 1.05, pause: [1, 1.8], openShare: 0.75, stay: [10, 16], away: [0.5, 2], zones: 5, attacks: { slam: 1, sweep: 1, breath: 1 } },
    },
    waitLongest: 60, // seconds it waits in a zone where nobody comes
    moveOnAfter: 450, // with no car within this many metres it soon leaves for another zone
    finalPause: 0.7, // times the pause on the final lap
    legGap: 0.55, // share of the road left free between its legs
    attackRange: 36, // metres in front of it that every attack covers
    attackHalfWidth: 13, // sideways from the middle of the road, so the grass is no way out
    safeFront: 6, // from here to behind its legs nothing is hit
    underBack: 9, // the space under it ends this far behind
    // What a car can do when it is warned. An attack waits until every car can either get
    // through or stop in time.
    reaction: 0.3, // seconds a person needs
    crossSpeed: 5, // sideways speed when lining up with the gap
    stretch: { slowSpeed: 18, patience: 1.5, longest: 2.9 }, // longer warnings for cars this slow, or after waiting this long
    eager: 80, // it strikes at cars that would be this close to the red area at the blow; higher = more attacks
    // active: seconds it can hit. open: seconds afterwards in which it can do nothing.
    // strikeAt: metres in front of it.
    slam: { strikeAt: 17, active: 0.4, open: 1.3, hand: 8.4, radius: 4, waveSpeed: 42, waveWidth: 9 }, // hand: sideways place of each hand
    sweep: { strikeAt: 24, active: 0.5, open: 1.1, thickness: 2.6, throwSpeed: 15, throwUp: 8 },
    breath: { strikeAt: 20, active: 1.5, open: 1.2, spreadSeconds: 0.3 },
    stomp: { after: 3, warning: 1.5, active: 0.15, open: 0.9, reach: 4.2, movingSpeed: 4, escapeSpeed: 9, height: 9 }, // for cars that stop under it for longer than after; faster than escapeSpeed gets away
    kick: { after: 0.9, patience: 3.5, warning: 0.7, active: 0.2, open: 0.7, along: 15, side: 13, up: 11 }, // for trucks; speeds they fly at
    legHit: { fromSpeed: 6, keepSpeed: 0.4, damage: 1.6, destroySpeed: 40 }, // speed is measured into the leg
    closeCallNitro: 0.2, // share of a tank for getting through during an attack
    returnSeconds: 2.2, // a destroyed car comes back after this long...
    protectSeconds: 3, // ...and can't be touched for this long
    truckWreckSeconds: 6, // a smashed truck stays this long, then drives on elsewhere
    clearAhead: 280, // it only drops in with no car closer than this in front...
    clearBehindDrop: 30, // ...or this behind
    dropHeight: 230,
    dropSeconds: 1.5,
    crouchSeconds: 0.6, // before it leaps away
    roarSeconds: 2,
    scale: 1.3, // of the model, whose own height is 45 m
    footRadius: 4,
    toes: { ahead: 5, radius: 3.4 },
    cameraMargin: 0.7, // metres a camera keeps from its legs
    clearSide: 24, // no trees, posts or barriers this near the road in its reach
    clearBehind: 14,
    rocks: { first: 14.8, gap: 3.5, radius: 2.2, reach: 70, behind: 2 }, // rows beside its feet; first, gap and reach: from the middle of the road
    glb: '/models/monster.glb', // used instead of the code-built monster if the file exists
    height: 58, // such a file is scaled to this
    shake: 0.3, // metres of camera shake from a blow close by
    // On one player's side only. wreck: for a player who was hit. closecall: for getting through
    // during an attack; lag is how many seconds the picture falls behind before it catches up.
    slowMotion: { wreck: { seconds: 1.3, speed: 0.38 }, closecall: { seconds: 1.1, lag: 0.26 } },
    warnFrom: 420, // "MONSTER AHEAD" shows when a player is this close to it...
    warnTo: 110, // ...and no longer below this
    detailRange: 190, // full detail within this distance of a camera
    shadowRange: 130, // it casts shadows within this distance
    randomSeed: 77,
  },

  mud: {
    // at: middle of the section as a place on the lap (0-1). dry: side of the road with the
    // drier strip (-1 left, 1 right).
    sections: [
      { at: 0.4482, dry: -1 }, // after the first tunnel, almost straight
      { at: 0.7682, dry: 1 }, // leaving a medium right-hand bend
    ],
    length: 40,
    dryWidth: 3.2, // the drier strip: just wide enough for one car
    softEdge: 3, // the mud gets deeper over this distance
    // Everything below is for a car with all four wheels in deep mud; fewer wheels, less effect.
    topSpeed: 0.5, // share of normal top speed
    deceleration: 21, // slowing when faster than that
    acceleration: 0.6, // share of normal acceleration
    grip: 0.45, // share of normal grip
    cornering: 0.6, // share of normal cornering force
    nitroPush: 0.5, // share of the nitro's push
    nitroDrain: 1.7, // the tank empties this many times faster
    tyreSeconds: 2, // tyres stay muddy this long afterwards...
    tyreGrip: 0.8, // ...with this share of normal grip at first
    truckSpeed: 0.7, // share of a truck's normal speed
    signDistance: 80, // warning sign this far before each section
    // Looks and feel
    sprayPerMetre: 2.6, // mud clods thrown up by each wheel
    trackSeconds: 16, // tyre tracks fade over this time
    splatterMetres: 50, // driving this far in deep mud covers a car completely
    splatterSeconds: 55, // and it wears off over this time
    rumbleStrong: 0.12, // light controller vibration (0-1)
    rumbleWeak: 0.3,
  },

  trucks: {
    count: 5, // 0 to 6
    speed: 0.37, // share of the cars' top speed
    laneOffset: 3.9, // distance of a lane's middle from the centre line
    weight: 14, // in cars: higher = moves less when hit
    acceleration: 1.6,
    braking: 5,
    cornerForce: 4.5, // sideways acceleration allowed in bends; lower = slower corners
    minGap: 70, // trucks stay this far apart, so they never block both lanes
    startClear: 420, // no truck this close to the start line when a race begins
    laneChangeEvery: 26, // seconds between lane changes, on average
    laneChangeSpeed: 1.6, // sideways speed
    signalSeconds: 2.4, // indicator time before moving over
    stopDistance: 13, // gap left to a stopped car
    blockedPatience: 2.5, // seconds behind a stopped car before going round it
    hornPause: 4, // shortest time between two blasts of the horn
    resetBehind: 95, // a reset car is placed at least this far ahead of a truck
    resetAhead: 25, // and this far behind one
    randomSeed: 3,
  },

  tunnels: {
    // from and to are places on the lap (0-1)
    places: [
      { from: 0.366, to: 0.42 }, // back straight
      { from: 0.545, to: 0.597 }, // on a gentle bend
    ],
    ledge: 0.9, // gap between the road edge and the wall
    wallHeight: 4.4, // where the walls start to curve over
    ceiling: 6.6, // height of the middle of the ceiling
    bankWidth: 17, // earth bank outside the walls
    bankHeight: 9.5,
    lampSpacing: 22, // metres between lamps
    lampBrightness: 0.8, // light from each lamp on the walls and road
    flickeringLamps: 0.25, // share of lamps that flicker (0-1)
    ambient: 0.055, // light that is left everywhere inside (0 = pitch black)
    fadeOutside: 2, // daylight starts to fade this far before the entrance
    fadeInside: 32, // and is gone this far in
    hazeColor: 0x1c1914,
    hazeNear: 12, // inside, haze begins at this distance
    hazeFar: 150, // and hides everything here: lower = shorter view
  },

  // Ground away from the road
  terrain: {
    cell: 4, // metres between height points
    levelDistance: 18, // ground is level with the road this far from its centre
    blendDistance: 70, // rolling ground reaches full height this far from the road
    roll: 3.2, // height of the rolling ground in metres
    farHills: 38, // height of the hills beyond the fence
    farDistance: 1500, // how far the ground reaches beyond the fence
  },

  camera: {
    truckInTheWay: 0.16, // how solid a truck looks while it blocks the view of a player's car
    fov: 62, // field of view in degrees when standing still
    fovSpeedBoost: 14, // degrees added at top speed
    distance: 7.5, // distance behind the car
    speedDistance: 2, // extra distance at top speed
    height: 3.2, // height above the car
    minGroundClearance: 1.2, // never closer to the ground than this
    slopeFollow: 4, // how fast the view tips when a hill begins (higher = sooner)
    lookAhead: 6, // how far in front of the car the camera aims
    lookHeight: 1.1, // height of the aim point
    turnFollow: 5, // how fast the camera swings behind the car (higher = stiffer)
    zoomFollow: 3, // how fast distance and fov react to speed
    maxShake: 0.4, // strongest camera shake after a crash, in metres
    shakeFade: 6, // how fast that shake dies away
    near: 0.4, // nearest visible distance
    far: 2200, // furthest visible distance
  },

  input: {
    stickDeadzone: 0.14, // stick movement ignored around the centre (0-1)
    stickCurve: 1.4, // above 1 = finer control near the centre
    triggerDeadzone: 0.04, // trigger movement ignored at rest (0-1)
  },

  carModel: {
    playerColors: [0xa80410, 0x0734a4], // P1 red, P2 blue
    plates: ['PL4YER 1', 'PL4YER 2'], // number plate text
    seatColors: [0x5a0d10, 0x142c66],
    caliperColor: 0xf2b705,
    wheelRadius: 0.35, // also sets how fast wheels appear to spin
    wheelWidth: 0.27,
    archRadius: 0.405, // wheel arch opening
    axleOffset: 1.3, // front and rear axle distance from the car centre
    trackWidth: 1.62, // distance between left and right wheels
    paintMetalness: 0.72, // 0 = plain gloss, 1 = pure metal
    paintRoughness: 0.34, // of the colour layer under the clear coat
    paintFlakes: 0.07, // strength of the metallic sparkle
    reflectionStrength: 1.15, // surroundings reflected in the paint
    glassTint: 0.62, // 0 = clear, 1 = black
    contactShadow: 0.75, // darkness of the soft shadow under the car
    lights: {
      headlightGlow: 6, // brightness of the lamps themselves
      roadBeam: 0.2, // light on the road ahead by day
      roadBeamDark: 0.26, // and in the dark, on top of the spotlight
      beamReachDark: 2.1, // how many times further the beam reaches in the dark
      spotIntensity: 4, // light on cars and scenery ahead by day
      spotIntensityDark: 20, // and in the dark
      tailGlow: 0.35, // tail lights when not braking
      brakeGlow: 1.9, // tail lights when braking (much higher turns orange)
      brakeHalo: 0.75, // red glow around them
      reverseGlow: 5,
      brakePool: 0.3, // red or white light on the road behind
      response: 22, // how fast lamps switch on and off
    },
    glb: {
      url: '/models/car.glb', // used instead of the built-in car if this file exists
      length: 4.4, // scale the model to this many metres
      reversed: false, // set true if the model drives backwards
      paintMaterial: /paint|body|carros/i, // materials with these names get the player colour
      lamps: { // materials with these names light up when needed
        headGlowL: { name: /head.?light|headlamp/i, glow: 0xdcebff },
        tail: { name: /tail|brake.?light|rear.?light/i, glow: 0xff0a04 },
        reverse: { name: /reverse/i, glow: 0xf4f8ff },
      },
    },
  },

  // What stands beside the road. Trees, barriers, signs and lamp posts are solid.
  scenery: {
    randomSeed: 7, // change for a different layout
    treeCount: 1300,
    treeRoadClearance: 7.5, // minimum distance from the road edge to a trunk
    bushCount: 700, // bushes are not solid
    bushRoadClearance: 5,
    barrierBendRadius: 150, // bends tighter than this get a barrier on the outside
    barrierRunOn: 22, // barriers continue this far past the bend
    barrierGap: 3.4, // distance from the road edge to a barrier
    tightCornerRadius: 62, // bends tighter than this get arrow boards and a warning sign
    lampSections: [ // stretches with street lamps, as places on the lap (0-1)
      { from: 0.94, to: 0.1 }, { from: 0.29, to: 0.355 }, { from: 0.6, to: 0.66 }, { from: 0.8, to: 0.87 },
    ],
    lampPostSpacing: 32,
  },

  environment: {
    shadowReach: 75, // shadows are drawn this far around each player's view
    streetLampGlow: 5.5, // brightness of the lamps themselves at night
    streetLampPool: 20, // how much they brighten the road below
    streetLampReach: 11, // metres of road lit by each lamp
    // The three choices on the start screen
    times: {
      day: {
        skyBrightness: 0.95,
        skyTintLow: [1, 1, 1], skyTintHigh: [1, 1, 1], // red, green, blue near the horizon and overhead
        sunGlare: 40, // caps the brightness of the sun in the sky
        sunAngles: [34.3, 47.9], // degrees round the horizon and up; matches the sun in the photo
        sunColor: 0xfff0dc, sunIntensity: 4.4, shadowSoftness: 1.6,
        ambientSky: 0xbfd8ff, ambientGround: 0x6d7a55, ambientIntensity: 0.45,
        reflectionLight: 1.0, // light from the sky on the ground and in the paint
        haze: '#a9bccf', hazeBrightness: 0.95, fogNear: 220, fogFar: 1900,
        groundColor: '#3a3d33', exposure: 0.92,
        lampsNeeded: 0, // 0-1: how much cars and street lamps light the way
      },
      sunset: {
        skyBrightness: 0.6,
        skyTintLow: [1.45, 0.72, 0.5], skyTintHigh: [1.3, 0.74, 0.95],
        sunGlare: 2.8,
        sunAngles: [51.7, 8.5],
        sunColor: 0xff9a52, sunIntensity: 4.6, shadowSoftness: 2.6,
        ambientSky: 0xb79ac8, ambientGround: 0x5e4a3c, ambientIntensity: 0.5,
        reflectionLight: 0.55,
        haze: '#e08a66', hazeBrightness: 0.85, fogNear: 120, fogFar: 1500,
        groundColor: '#33261f', exposure: 0.95,
        lampsNeeded: 0.45,
      },
      night: {
        skyBrightness: 1.15,
        skyTintLow: [1, 1, 1], skyTintHigh: [1, 1, 1], sunGlare: 5,
        sunAngles: [215, 34], // the moon
        sunColor: 0x9dbcff, sunIntensity: 0.6, shadowSoftness: 2.2,
        ambientSky: 0x3a5590, ambientGround: 0x10131c, ambientIntensity: 0.55,
        reflectionLight: 2.4,
        haze: '#1b2740', hazeBrightness: 0.55, fogNear: 60, fogFar: 900,
        groundColor: '#05070c', exposure: 1.4,
        lampsNeeded: 1,
      },
    },
  },

  // Graphics quality, chosen on the start screen.
  quality: {
    low: {
      maxPixelRatio: 1, // caps Retina resolution
      antialias: 0, // samples per pixel: 0, 2 or 4
      shadowMapSize: 1024,
      bloom: false,
      particles: 0.4, // share of sparks and debris
      treeNear: 32, // detailed trees up to this distance (metres)
      treeMiddle: 90, // simpler trees up to this distance, then flat pictures
      grassTufts: 7000, // 3D grass around each player
    },
    high: {
      maxPixelRatio: 1.5,
      antialias: 4,
      shadowMapSize: 4096,
      bloom: true,
      particles: 1,
      treeNear: 60,
      grassTufts: 52000,
      treeMiddle: 190,
    },
  },

  sound: {
    volume: 0.9, // overall, before the players' own volume setting
    choices: [0, 0.25, 0.5, 0.75, 1], // offered in the menus; 0 = mute
    startVolume: 0.75,
    volumes: { // loudness of each kind of sound
      engine: 0.34, gearShift: 0.16, nitro: 0.5, nitroStart: 0.7, nitroEnd: 0.4,
      crash: 1.1, screech: 0.3, grass: 0.55, wind: 0.32, truckEngine: 0.75, horn: 0.6, mud: 0.7, splash: 0.6, rivalEngine: 0.4,
      monsterStep: 1.1, monsterRoar: 1.1, monsterSlam: 1.3, monsterSweep: 0.9, monsterBreath: 1.1, warning: 0.5, crush: 1.2,
      countdown: 0.4, checkpoint: 0.35, lap: 0.4, finish: 0.55, missed: 0.4,
    },
    pan: 0.4, // player 1 this far left, player 2 this far right (1 = fully)
    tunnelEcho: 0.55,
    rivalVoices: 2, // engines of this many rivals are heard by each player, nearest first
    rivalRange: 11, // metres at which a rival has half its loudness
    monsterRange: 55, // metres at which the monster's steps have half their loudness
    truckRange: 16, // metres at which a truck has half its loudness
    crashFrom: 1.5, // impact speeds (m/s): quietest crash that is heard...
    crashFull: 28, // ...and the speed that gives full loudness
    crashPause: 0.22, // seconds in which another touch counts as the same crash
    screechFrom: 3, // sideways speed at which tyres begin to screech...
    screechFull: 11, // ...and are loudest
    engineLayers: [{ name: 'engine_low', rpm: 2200 }, { name: 'engine_mid', rpm: 4400 }, { name: 'engine_high', rpm: 7000 }],
    gearbox: { // only for the sound; the car has no real gears
      gears: [0.17, 0.31, 0.47, 0.65, 0.84, 1.3], // share of top speed at which each gear ends
      downshift: 0.86, // shift down below this share of the lower gear's end
      idleRpm: 1000,
      maxRpm: 7800,
      shiftSeconds: 0.16,
    },
  },

  effects: {
    softParticles: 4500, // most mud, smoke and dust puffs alive at once
    glowParticles: 2600, // most flames and embers
    bloomThreshold: 2.2, // only things brighter than this glow (sunlit white is about 1.2)
    brightnessLimit: 5, // caps sun glints so they sparkle rather than flare
    bloomStrength: 0.22,
    bloomRadius: 0.35,
  },

  display: {
    minimapSize: 230, // longest side of the minimap in pixels
  },
};
