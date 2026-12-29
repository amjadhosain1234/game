import {
  buildRoadTrack,
  forwardArcDistance,
  normalizeAngle,
  projectPointToTrack,
  type RoadTrack,
  sampleTrackAtS,
  wrapS,
} from './road';
import {
  BUS_LENGTH,
  BUS_MAX_REVERSE,
  BUS_MAX_SPEED,
  BUS_WHEELBASE,
  BUS_WIDTH,
  type CameraMode,
  type EndReason,
  type HudSnapshot,
  type InputState,
  type LiveryId,
  type RouteId,
  ROUTES,
  type SimEvent,
  type SimulationState,
  type TrafficVehicle,
} from './types';

export function createEmptyInput(): InputState {
  return {
    forward: false,
    backward: false,
    left: false,
    right: false,
    brake: false,
    doorTogglePressed: false,
    hornPressed: false,
  };
}

export function buildTraffic(track: RoadTrack): TrafficVehicle[] {
  const count = track.route.trafficCount;
  const laneOffset = track.route.roadHalfWidth * 0.48;
  const spawnS = wrapS(0.015 * track.totalLength, track.totalLength);
  const vehicles: TrafficVehicle[] = [];
  for (let i = 0; i < count; i++) {
    const laneSign: -1 | 1 = i % 2 === 0 ? -1 : 1;
    let s = wrapS(((i + 0.5) / count) * track.totalLength + 46, track.totalLength);
    // Keep same-direction lane generously clear around the bus spawn
    const fwdDist = forwardArcDistance(spawnS, s, track.totalLength);
    const backDist = forwardArcDistance(s, spawnS, track.totalLength);
    if (laneSign === 1 && (fwdDist < 28 || backDist < 28)) {
      s = wrapS(s + 36, track.totalLength);
    }
    const sp = sampleTrackAtS(track, s);
    const offset = laneSign === 1 ? laneOffset * 0.42 : -laneOffset * 1.02;
    const dir = laneSign;
    const baseSpeed = (8.8 + (i % 4) * 1.45) * track.route.trafficSpeedFactor;
    vehicles.push({
      id: i,
      laneSign,
      laneOffset: offset,
      s,
      speed: baseSpeed,
      baseSpeed,
      length: 4.5,
      width: 2.0,
      x: sp.x + sp.nx * offset,
      z: sp.z + sp.nz * offset,
      heading: Math.atan2(sp.tx * dir, sp.tz * dir),
      colorIndex: i % 5,
      braking: false,
    });
  }
  return vehicles;
}

export function createInitialState(
  routeId: RouteId = 'civic',
  bestScore = 0,
  liveryId: LiveryId = 'vermilion',
  cameraMode: CameraMode = 'chase',
): { state: SimulationState; track: RoadTrack } {
  const route = ROUTES[routeId];
  const track = buildRoadTrack(route);

  // Spawn slightly before the first stop on a wide, clear right-hand lane
  const spawnS = wrapS(0.015 * track.totalLength, track.totalLength);
  const sp = sampleTrackAtS(track, spawnS);
  const laneOffset = route.roadHalfWidth * 0.42;
  const spawnX = sp.x + sp.nx * laneOffset;
  const spawnZ = sp.z + sp.nz * laneOffset;
  const heading = Math.atan2(sp.tx, sp.tz);

  const firstStop = track.stops[0];
  const distToFirst = Math.hypot(firstStop.bayX - spawnX, firstStop.bayZ - spawnZ);

  const state: SimulationState = {
    phase: 'title',
    endReason: null,
    routeId,
    liveryId,
    cameraMode,
    bus: {
      x: spawnX,
      z: spawnZ,
      heading,
      speed: 0,
      steerAngle: 0,
      roll: 0,
      pitch: 0,
      wheelSpin: 0,
      doorOpen: 0,
      doorTargetOpen: false,
      braking: false,
      reversing: false,
      roadT: spawnS / track.totalLength,
      roadS: spawnS,
      lateralOffset: laneOffset,
    },
    currentStopIndex: 0,
    stopsCompleted: 0,
    passengersOnBoard: 0,
    totalPassengersBoarded: 0,
    score: 0,
    bestScore,
    comfort: 100,
    maxComfort: 100,
    timeRemaining: route.timeLimitSec,
    elapsedTime: 0,
    hitstopTimer: 0,
    collisionCooldown: 0,
    cameraTrauma: 0,
    distanceToNextStop: distToFirst,
    inActiveBay: false,
    canOpenDoors: false,
    boarding: {
      active: false,
      stopIndex: -1,
      total: 0,
      boarded: 0,
      timer: 0,
      perPassengerSec: 0.45,
      completedStop: false,
      precisionScore: 0,
    },
    traffic: buildTraffic(track),
    bannerText: '',
    bannerTimer: 0,
    endDelayTimer: 0,
    pendingEndReason: null,
    precisionHits: 0,
    collisions: 0,
  };

  return { state, track };
}

export function startGame(state: SimulationState, track: RoadTrack): void {
  const best = state.bestScore;
  const routeId = state.routeId;
  const liveryId = state.liveryId;
  const cameraMode = state.cameraMode;
  const fresh = createInitialState(routeId, best, liveryId, cameraMode).state;
  Object.assign(state, fresh);
  state.phase = 'playing';
  state.bannerText = `Next: ${track.stops[0].name}`;
  state.bannerTimer = 2.6;
}

export function stepTraffic(
  state: SimulationState,
  track: RoadTrack,
  dt: number,
  respectBus = true,
): void {
  const bus = state.bus;
  const busForwardX = Math.sin(bus.heading);
  const busForwardZ = Math.cos(bus.heading);
  const totalLen = track.totalLength;

  for (let i = 0; i < state.traffic.length; i++) {
    const car = state.traffic[i];
    const dir = car.laneSign;
    let targetSpeed = car.baseSpeed;
    car.braking = false;

    // Check vehicle ahead in same lane
    for (let j = 0; j < state.traffic.length; j++) {
      if (i === j) continue;
      const other = state.traffic[j];
      if (other.laneSign !== car.laneSign) continue;
      const gap =
        dir === 1
          ? forwardArcDistance(car.s, other.s, totalLen)
          : forwardArcDistance(other.s, car.s, totalLen);
      if (gap > 0 && gap < 14) {
        targetSpeed = Math.min(targetSpeed, gap < 8 ? 0 : other.baseSpeed * 0.55);
        car.braking = true;
      }
    }

    // Check bus ahead in car's path
    if (respectBus && state.phase === 'playing') {
      const toBusX = bus.x - car.x;
      const toBusZ = bus.z - car.z;
      const carDirX = Math.sin(car.heading);
      const carDirZ = Math.cos(car.heading);
      const forwardDist = toBusX * carDirX + toBusZ * carDirZ;
      const sideDist = Math.abs(-toBusZ * carDirX + toBusX * carDirZ);
      if (forwardDist > 1.5 && forwardDist < 17 && sideDist < 3.2) {
        // Yield politely if bus is blocking the lane
        targetSpeed = forwardDist < 9.5 ? 0 : Math.min(targetSpeed, 4.0);
        car.braking = true;
      }
    }

    // Smooth accel/decel
    const rate = targetSpeed < car.speed ? 14.0 : 5.5;
    const diff = targetSpeed - car.speed;
    if (Math.abs(diff) <= rate * dt) car.speed = targetSpeed;
    else car.speed += Math.sign(diff) * rate * dt;

    // Prevent micro-reverse
    if (car.speed < 0) car.speed = 0;

    car.s = wrapS(car.s + car.speed * dir * dt, totalLen);
    const sp = sampleTrackAtS(track, car.s);
    car.x = sp.x + sp.nx * car.laneOffset;
    car.z = sp.z + sp.nz * car.laneOffset;
    car.heading = Math.atan2(sp.tx * dir, sp.tz * dir);

    // Avoid unused warning if busForward is useful later
    void busForwardX;
    void busForwardZ;
  }
}

export function stepSimulation(
  state: SimulationState,
  track: RoadTrack,
  input: InputState,
  rawDt: number,
): SimEvent[] {
  const events: SimEvent[] = [];
  const dt = Math.min(Math.max(rawDt, 0), 0.05);

  // Decay trauma/banner even during brief hitstop
  state.cameraTrauma = Math.max(0, state.cameraTrauma - dt * 2.4);
  if (state.bannerTimer > 0) {
    state.bannerTimer = Math.max(0, state.bannerTimer - dt);
    if (state.bannerTimer === 0) state.bannerText = '';
  }

  // Always consume edge inputs outside playing so they never buffer awkwardly
  if (state.phase !== 'playing') {
    input.doorTogglePressed = false;
    input.hornPressed = false;
    // Ambient live traffic cruises gently on title screen
    if (state.phase === 'title') {
      stepTraffic(state, track, dt, false);
    }
    return events;
  }

  // Handle brief defeat/victory beat before modal freeze
  if (state.pendingEndReason !== null) {
    state.endDelayTimer -= dt;
    stepTraffic(state, track, dt * 0.4, false);
    if (state.endDelayTimer <= 0) {
      state.endReason = state.pendingEndReason;
      state.pendingEndReason = null;
      state.phase = 'gameover';
      if (state.score > state.bestScore) {
        state.bestScore = state.score;
      }
      events.push({
        type: state.endReason === 'completed' ? 'victory' : 'gameover',
        intensity: 1,
        x: state.bus.x,
        z: state.bus.z,
      });
    }
    input.doorTogglePressed = false;
    input.hornPressed = false;
    return events;
  }

  // Sim hitstop freeze on heavy collisions (keeps camera trauma ticking)
  if (state.hitstopTimer > 0) {
    state.hitstopTimer = Math.max(0, state.hitstopTimer - dt);
    return events;
  }

  const bus = state.bus;
  state.elapsedTime += dt;
  state.timeRemaining = Math.max(0, state.timeRemaining - dt);
  if (state.collisionCooldown > 0) {
    state.collisionCooldown = Math.max(0, state.collisionCooldown - dt);
  }

  // Horn cue
  if (input.hornPressed) {
    input.hornPressed = false;
    events.push({ type: 'horn', intensity: 1, x: bus.x, z: bus.z });
  }

  // Active target stop check
  const activeStop = track.stops[state.currentStopIndex];
  const distToStop = activeStop
    ? Math.hypot(activeStop.bayX - bus.x, activeStop.bayZ - bus.z)
    : Infinity;
  state.distanceToNextStop = distToStop;

  // Generous bay radius for fun, satisfying arcade precision
  const inBay = activeStop !== undefined && distToStop < 6.4;
  state.inActiveBay = inBay;
  const nearStopped = Math.abs(bus.speed) < 2.6;
  state.canOpenDoors = inBay && nearStopped;

  // Door toggle edge trigger
  if (input.doorTogglePressed) {
    input.doorTogglePressed = false;
    if (bus.doorTargetOpen) {
      bus.doorTargetOpen = false;
      events.push({ type: 'door_close', intensity: 0.7, x: bus.x, z: bus.z });
      if (state.boarding.completedStop) {
        advanceToNextStop(state, track, events);
      }
    } else if (inBay && nearStopped) {
      bus.doorTargetOpen = true;
      bus.speed *= 0.2;
      events.push({ type: 'door_open', intensity: 0.9, x: bus.x, z: bus.z });
      // Begin boarding if not already active for this stop
      if (!state.boarding.active || state.boarding.stopIndex !== state.currentStopIndex) {
        const precisionScore =
          distToStop < 2.0 ? 150 : distToStop < 3.6 ? 90 : distToStop < 5.2 ? 40 : 15;
        state.boarding = {
          active: true,
          stopIndex: state.currentStopIndex,
          total: activeStop.waitingCount,
          boarded: 0,
          timer: 0,
          perPassengerSec: 0.42,
          completedStop: false,
          precisionScore,
        };
        if (precisionScore >= 90) {
          state.precisionHits += 1;
        }
      }
    } else if (nearStopped) {
      // Allow opening doors gently anywhere stopped for realism
      bus.doorTargetOpen = true;
      events.push({ type: 'door_open', intensity: 0.5, x: bus.x, z: bus.z });
    }
  }

  // Auto-close doors & advance once boarding finishes and player taps throttle
  if (
    bus.doorTargetOpen &&
    state.boarding.active &&
    state.boarding.completedStop &&
    (input.forward || input.backward)
  ) {
    bus.doorTargetOpen = false;
    events.push({ type: 'door_close', intensity: 0.7, x: bus.x, z: bus.z });
    advanceToNextStop(state, track, events);
  }

  // Animate pneumatic doors smoothly
  const doorRate = 2.6;
  const doorGoal = bus.doorTargetOpen ? 1 : 0;
  if (Math.abs(doorGoal - bus.doorOpen) <= doorRate * dt) bus.doorOpen = doorGoal;
  else bus.doorOpen += Math.sign(doorGoal - bus.doorOpen) * doorRate * dt;

  // Boarding progression while doors are open inside the active bay
  if (bus.doorTargetOpen && bus.doorOpen > 0.45 && state.boarding.active && !state.boarding.completedStop) {
    state.boarding.timer += dt;
    while (
      state.boarding.timer >= state.boarding.perPassengerSec &&
      state.boarding.boarded < state.boarding.total
    ) {
      state.boarding.timer -= state.boarding.perPassengerSec;
      state.boarding.boarded += 1;
      state.passengersOnBoard += 1;
      state.totalPassengersBoarded += 1;
      const fare = track.route.farePerPassenger;
      state.score += fare;
      events.push({
        type: 'board_passenger',
        intensity: state.boarding.boarded / Math.max(1, state.boarding.total),
        x: bus.x,
        z: bus.z,
        label: `+$${fare}`,
      });
    }

    if (state.boarding.boarded >= state.boarding.total) {
      state.boarding.completedStop = true;
      const timeBonus = Math.round(Math.min(100, state.timeRemaining * 0.5));
      const bonus = state.boarding.precisionScore + timeBonus;
      state.score += bonus;
      state.comfort = Math.min(state.maxComfort, state.comfort + 8);
      state.bannerText =
        state.boarding.precisionScore >= 90
          ? `Precision Stop +${bonus}`
          : `All Aboard +${bonus}`;
      state.bannerTimer = 2.2;
      events.push({
        type: 'stop_complete',
        intensity: 1,
        x: bus.x,
        z: bus.z,
        label: state.bannerText,
      });

      // Check immediate route finish if last stop
      if (state.currentStopIndex >= track.stops.length - 1) {
        state.stopsCompleted = track.stops.length;
        state.pendingEndReason = 'completed';
        state.endDelayTimer = 0.65;
        state.boarding.active = false;
        bus.doorTargetOpen = false;
        const finishBonus = Math.round(state.timeRemaining * 10 + state.comfort * 4);
        state.score += finishBonus;
        state.bannerText = `Route Complete +${finishBonus}`;
        state.bannerTimer = 2.5;
        return events;
      }
    }
  }

  // Vehicle steering & drive kinematics
  const prevSpeed = bus.speed;
  const lockedByDoors = bus.doorOpen > 0.12 && bus.doorTargetOpen;
  const speedRatio = Math.min(1, Math.abs(bus.speed) / BUS_MAX_SPEED);
  const maxSteer = 0.52 - speedRatio * 0.19; // Speed-sensitive steering curve
  const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const targetSteer = steerInput * maxSteer;
  const steerLerp = 1 - Math.exp(-9.5 * dt);
  bus.steerAngle += (targetSteer - bus.steerAngle) * steerLerp;

  bus.braking = false;
  bus.reversing = false;

  if (lockedByDoors) {
    // Interlock brake while doors are open
    bus.speed *= Math.exp(-8 * dt);
    if (Math.abs(bus.speed) < 0.05) bus.speed = 0;
    bus.braking = true;
  } else {
    const accel = 9.4;
    const brakePower = 20.5;
    const reverseAccel = 6.2;
    const drag = 2.25;

    if (input.brake) {
      bus.braking = true;
      const dec = brakePower * dt;
      if (Math.abs(bus.speed) <= dec) bus.speed = 0;
      else bus.speed -= Math.sign(bus.speed) * dec;
    } else if (input.forward && !input.backward) {
      if (bus.speed < -0.5) {
        bus.braking = true;
        bus.speed += brakePower * dt;
      } else {
        // Gentle low-end torque curve for crisp bus launch
        const torque = 1 - (bus.speed / BUS_MAX_SPEED) * 0.55;
        bus.speed = Math.min(BUS_MAX_SPEED, bus.speed + accel * torque * dt);
      }
    } else if (input.backward && !input.forward) {
      if (bus.speed > 0.8) {
        bus.braking = true;
        bus.speed -= brakePower * 0.85 * dt;
      } else {
        bus.reversing = true;
        bus.speed = Math.max(BUS_MAX_REVERSE, bus.speed - reverseAccel * dt);
      }
    } else {
      // Natural rolling coast resistance
      const dec = (drag + Math.abs(bus.speed) * 0.14) * dt;
      if (Math.abs(bus.speed) <= dec) bus.speed = 0;
      else bus.speed -= Math.sign(bus.speed) * dec;
    }
  }

  // Bicycle-model turning kinematics around rear axle feel
  if (Math.abs(bus.speed) > 0.02) {
    const angularVel = (bus.speed / BUS_WHEELBASE) * Math.tan(bus.steerAngle);
    bus.heading = normalizeAngle(bus.heading + angularVel * dt);
  }

  const moveX = Math.sin(bus.heading) * bus.speed * dt;
  const moveZ = Math.cos(bus.heading) * bus.speed * dt;
  bus.x += moveX;
  bus.z += moveZ;
  bus.wheelSpin += (bus.speed * dt) / 0.52;

  // Chassis suspension pitch & body roll (damped spring feel)
  const longAccel = (bus.speed - prevSpeed) / Math.max(dt, 0.001);
  const targetPitch = Math.max(-0.045, Math.min(0.045, -longAccel * 0.0038));
  const targetRoll = Math.max(-0.065, Math.min(0.065, -bus.steerAngle * bus.speed * 0.009));
  const dampFactor = 1 - Math.exp(-8.5 * dt);
  bus.pitch += (targetPitch - bus.pitch) * dampFactor;
  bus.roll += (targetRoll - bus.roll) * dampFactor;

  // Soft road corridor boundary (curb/barrier collision keeps bus on the scenic city loop)
  const proj = projectPointToTrack(track, bus.x, bus.z);
  bus.roadT = proj.t;
  bus.roadS = proj.s;
  bus.lateralOffset = proj.lateralOffset;

  const maxLateral = track.route.roadHalfWidth + 1.05;
  if (Math.abs(proj.lateralOffset) > maxLateral) {
    const sign = Math.sign(proj.lateralOffset);
    const excess = Math.abs(proj.lateralOffset) - maxLateral;
    bus.x -= proj.sample.nx * sign * excess;
    bus.z -= proj.sample.nz * sign * excess;
    bus.lateralOffset = sign * maxLateral;

    // Gentle wall-slide damping + small curb bump if scraping fast
    const impactSpeed = Math.abs(bus.speed);
    bus.speed *= 0.88;
    if (impactSpeed > 6 && state.collisionCooldown <= 0) {
      state.collisionCooldown = 0.45;
      state.comfort = Math.max(0, state.comfort - 4);
      state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.25);
      events.push({
        type: 'curb_scrape',
        intensity: Math.min(1, impactSpeed / 20),
        x: bus.x + proj.sample.nx * sign * (BUS_WIDTH * 0.5),
        z: bus.z + proj.sample.nz * sign * (BUS_WIDTH * 0.5),
      });
    }
  }

  // Update traffic AI vehicles
  stepTraffic(state, track, dt, true);

  // Bus <-> traffic oriented bounding circle/capsule check
  const busHalfLen = BUS_LENGTH * 0.42;
  const fwdX = Math.sin(bus.heading);
  const fwdZ = Math.cos(bus.heading);

  for (let i = 0; i < state.traffic.length; i++) {
    const car = state.traffic[i];
    // Test 2 spheres along bus spine (front/rear) for accurate elongated bus hitbox
    let hit = false;
    let pushX = 0;
    let pushZ = 0;
    let minDist = Infinity;

    for (const offset of [-busHalfLen * 0.65, 0, busHalfLen * 0.65]) {
      const bx = bus.x + fwdX * offset;
      const bz = bus.z + fwdZ * offset;
      const dx = bx - car.x;
      const dz = bz - car.z;
      const dist = Math.hypot(dx, dz);
      const minAllowed = BUS_WIDTH * 0.52 + car.width * 0.55;
      if (dist < minAllowed && dist < minDist) {
        minDist = dist;
        hit = true;
        const inv = dist > 0.001 ? 1 / dist : 1;
        pushX = dx * inv * (minAllowed - dist + 0.08);
        pushZ = dz * inv * (minAllowed - dist + 0.08);
      }
    }

    if (hit) {
      bus.x += pushX * 0.65;
      bus.z += pushZ * 0.65;
      const relSpeed = Math.abs(bus.speed - car.speed * car.laneSign);
      bus.speed *= 0.42;
      car.speed *= 0.2;

      if (state.collisionCooldown <= 0) {
        state.collisionCooldown = 0.7;
        state.collisions += 1;
        const damage = Math.round(Math.max(8, Math.min(22, 6 + relSpeed * 0.85)));
        state.comfort = Math.max(0, state.comfort - damage);
        state.hitstopTimer = 0.04;
        state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.62);
        state.bannerText = `Impact -${damage} Comfort`;
        state.bannerTimer = 1.6;
        events.push({
          type: 'collision',
          intensity: Math.min(1, relSpeed / 18),
          x: (bus.x + car.x) * 0.5,
          z: (bus.z + car.z) * 0.5,
          label: `-${damage}%`,
        });
      }
    }
  }

  // Recompute distance after physics resolution
  if (activeStop) {
    state.distanceToNextStop = Math.hypot(activeStop.bayX - bus.x, activeStop.bayZ - bus.z);
  }

  // Check defeat conditions (reachable timeout or comfort depleted)
  if (state.comfort <= 0) {
    state.pendingEndReason = 'damage';
    state.endDelayTimer = 0.55;
    state.bannerText = 'Ride Comfort Depleted';
    state.bannerTimer = 2.0;
  } else if (state.timeRemaining <= 0) {
    state.pendingEndReason = 'timeout';
    state.endDelayTimer = 0.55;
    state.bannerText = 'Schedule Expired';
    state.bannerTimer = 2.0;
  }

  return events;
}

function advanceToNextStop(
  state: SimulationState,
  track: RoadTrack,
  events: SimEvent[],
): void {
  state.stopsCompleted = Math.min(track.stops.length, state.currentStopIndex + 1);
  if (state.currentStopIndex < track.stops.length - 1) {
    state.currentStopIndex += 1;
    const next = track.stops[state.currentStopIndex];
    state.distanceToNextStop = Math.hypot(next.bayX - state.bus.x, next.bayZ - state.bus.z);
    state.boarding = {
      active: false,
      stopIndex: -1,
      total: 0,
      boarded: 0,
      timer: 0,
      perPassengerSec: 0.42,
      completedStop: false,
      precisionScore: 0,
    };
    state.bannerText = `Next: ${next.name}`;
    state.bannerTimer = 2.4;
    void events;
  }
}

export function buildHudSnapshot(state: SimulationState, track: RoadTrack): HudSnapshot {
  const stop = track.stops[Math.min(state.currentStopIndex, track.stops.length - 1)];
  const absSpeed = Math.abs(state.bus.speed);
  const gear: 'P' | 'R' | 'D' =
    absSpeed < 0.25 && state.bus.doorTargetOpen
      ? 'P'
      : state.bus.speed < -0.25
        ? 'R'
        : 'D';

  return {
    phase: state.phase,
    endReason: state.endReason,
    routeId: state.routeId,
    routeNumber: track.route.number,
    routeName: track.route.name,
    liveryId: state.liveryId,
    cameraMode: state.cameraMode,
    speedKmh: Math.round(absSpeed * 3.6),
    gear,
    score: Math.round(state.score),
    bestScore: Math.round(Math.max(state.bestScore, state.score)),
    comfort: Math.round(state.comfort),
    maxComfort: state.maxComfort,
    timeRemaining: Math.ceil(state.timeRemaining),
    elapsedTime: state.elapsedTime,
    currentStopIndex: state.currentStopIndex,
    totalStops: track.stops.length,
    nextStopName: stop.name,
    nextStopCode: stop.code,
    distanceToNextStop: Math.round(state.distanceToNextStop),
    passengersOnBoard: state.passengersOnBoard,
    totalPassengersBoarded: state.totalPassengersBoarded,
    inActiveBay: state.inActiveBay,
    canOpenDoors: state.canOpenDoors,
    doorOpen: state.bus.doorOpen > 0.15,
    doorTargetOpen: state.bus.doorTargetOpen,
    boardingActive: state.boarding.active,
    boardingDone: state.boarding.boarded,
    boardingTotal: state.boarding.total,
    boardingComplete: state.boarding.completedStop,
    bannerText: state.bannerText,
    precisionHits: state.precisionHits,
    collisions: state.collisions,
    busX: state.bus.x,
    busZ: state.bus.z,
    busHeading: state.bus.heading,
  };
}
