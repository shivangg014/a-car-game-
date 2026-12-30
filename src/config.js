// Every tunable number lives here. Units: metres, seconds, radians unless noted.

export const CONFIG = {
  simulation: {
    timestep: 1 / 120, // fixed physics step
    maxFrameTime: 0.1, // longest frame we try to catch up on (avoids a jump after a stall)
  },

  race: {
    laps: 3, // laps to finish
    countdownSeconds: 3, // length of 3-2-1 before GO
    resultsDelay: 1.5, // seconds before a button press can leave the results screen
    goMessageSeconds: 1, // how long "GO!" stays on screen
    checkpoints: 16, // gates spread evenly round the lap; all must be passed in order
    checkpointMargin: 8, // how far off the road edge still counts as passing a gate
    gridDistance: 8, // how far behind the start line cars begin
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
    // Grass
    grassTopSpeed: 20, // speed the car can hold on grass
    grassDeceleration: 20, // slowing on grass when above that speed
    // Collisions (each car is three circles: front, middle, rear)
    collisionRadius: 1.05, // radius of each circle
    collisionOffset: 1.15, // distance of the outer circles from the car centre
    bumpRestitution: 0.4, // car-to-car bounciness (0-1)
    wallRestitution: 0.3, // map edge bounciness (0-1)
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
    width: 14, // road width
    sampleSpacing: 2, // distance between points the curve is cut into
    mapMargin: 45, // distance from the road to the fence at the map edge
    edgeLineWidth: 0.35, // white lines at the road edges
    centreDash: 4, // length of centre dashes and of the gaps between them
    // Centre line as [x, z], in driving direction. The curve is closed automatically.
    points: [
      [-130, 140], [-50, 140], [30, 140], [110, 138], // start straight
      [170, 112], [198, 55], [178, -5], [122, -36], // fast left-hand sweep
      [75, -70], [30, -115], [-35, -138], [-115, -142], // right-left kink, then back straight
      [-175, -142], [-192, -135], [-199, -118], [-192, -101], [-175, -94], // tight corner
      [-125, -88], [-68, -80], [-24, -56], [-8, -18], [-26, 20], [-70, 40], // long right-hander
      [-115, 44], [-160, 45], [-194, 58], [-208, 92], [-194, 126], [-160, 139], // long left-hander
    ],
  },

  camera: {
    fov: 62, // field of view in degrees when standing still
    fovSpeedBoost: 14, // degrees added at top speed
    distance: 7.5, // distance behind the car
    speedDistance: 2, // extra distance at top speed
    height: 3.2, // height above the car
    lookAhead: 6, // how far in front of the car the camera aims
    lookHeight: 1.1, // height of the aim point
    turnFollow: 5, // how fast the camera swings behind the car (higher = stiffer)
    zoomFollow: 3, // how fast distance and fov react to speed
    maxShake: 0.22, // strongest camera shake after a crash, in metres
    shakeFade: 6, // how fast that shake dies away
    near: 0.3, // nearest visible distance
    far: 1200, // furthest visible distance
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
      roadBeam: 0.5, // light on the road ahead
      spotIntensity: 90, // light on cars and scenery ahead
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

  environment: {
    treeCount: 170,
    treeRoadClearance: 9, // minimum distance from the road edge to a tree
    randomSeed: 7, // change for a different tree layout
    skyTop: '#1f5fbe',
    skyHorizon: '#bcd6ec',
    cloudAmount: 0.4, // 0 = clear sky, 1 = overcast
    fogNear: 250, // where distance haze begins
    fogFar: 1000, // where haze is complete
    sunPosition: [140, 105, 90], // direction of sunlight
    sunColor: 0xffe2b8,
    sunIntensity: 4.2,
    ambientIntensity: 0.9,
    reflectionLight: 1.25, // light from the sky reflected by the cars
    shadowReach: 75, // shadows are drawn this far around each player's view
    shadowSoftness: 2.5, // blur of shadow edges
  },

  // Graphics quality, chosen on the start screen.
  quality: {
    low: {
      maxPixelRatio: 1, // caps Retina resolution
      antialias: 0, // samples per pixel: 0, 2 or 4
      shadowMapSize: 1024,
      bloom: false,
      particles: 0.4, // share of sparks and debris
    },
    high: {
      maxPixelRatio: 1.5,
      antialias: 4,
      shadowMapSize: 4096,
      bloom: true,
      particles: 1,
    },
  },

  effects: {
    exposure: 1.0, // overall brightness
    bloomThreshold: 2.2, // only things brighter than this glow (sunlit white is about 1.2)
    brightnessLimit: 5, // caps sun glints so they sparkle rather than flare
    bloomStrength: 0.22,
    bloomRadius: 0.35,
  },

  display: {
    minimapSize: 190, // minimap width in pixels
  },
};
