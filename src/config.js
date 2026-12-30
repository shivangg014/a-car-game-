// Every tunable number lives here. Units: metres, seconds, radians unless noted.

export const CONFIG = {
  simulation: {
    timestep: 1 / 120, // fixed physics step
    maxFrameTime: 0.1, // longest frame we try to catch up on (avoids a jump after a stall)
  },

  race: {
    laps: 3, // laps to finish
    countdownSeconds: 3, // length of 3-2-1 before GO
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
    // Collisions (each car is two circles, front and rear)
    collisionRadius: 1.05, // radius of each circle
    collisionOffset: 1.15, // distance of each circle from the car centre
    bumpRestitution: 0.4, // car-to-car bounciness (0-1)
    wallRestitution: 0.3, // map edge bounciness (0-1)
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
    near: 0.3, // nearest visible distance
    far: 1200, // furthest visible distance
  },

  input: {
    stickDeadzone: 0.14, // stick movement ignored around the centre (0-1)
    stickCurve: 1.4, // above 1 = finer control near the centre
    triggerDeadzone: 0.04, // trigger movement ignored at rest (0-1)
  },

  carModel: {
    playerColors: [0xe02a2a, 0x2a62e8], // P1 red, P2 blue
    wheelRadius: 0.38, // also sets how fast wheels appear to spin
    wheelWidth: 0.3,
    axleOffset: 1.3, // front and rear axle distance from the car centre
    trackWidth: 1.7, // distance between left and right wheels
  },

  environment: {
    treeCount: 170,
    treeRoadClearance: 9, // minimum distance from the road edge to a tree
    randomSeed: 7, // change for a different tree layout
    skyTop: '#3f8fe0',
    skyHorizon: '#cfe6f5',
    fogNear: 250, // where distance haze begins
    fogFar: 900, // where haze is complete
    sunPosition: [140, 200, 90], // direction of sunlight, from the map centre
    sunIntensity: 2.6,
    ambientIntensity: 1.5,
    shadowMapSize: 4096, // lower to 2048 if the game runs slowly
  },

  display: {
    maxPixelRatio: 1.5, // caps Retina resolution; lower for speed, 2 for sharpest
    minimapSize: 190, // minimap width in pixels
  },
};
