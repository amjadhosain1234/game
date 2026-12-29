import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoadTrack, projectPointToTrack } from './road';
import { createEmptyInput, createInitialState, startGame, stepSimulation } from './sim';
import { ROUTES } from './types';

test('road track closes smoothly and places stops along right-hand curb', () => {
  for (const route of Object.values(ROUTES)) {
    const track = buildRoadTrack(route);
    assert.ok(track.totalLength > 400, 'route loop should be spacious');
    assert.equal(track.stops.length, route.stops.length);
    for (const stop of track.stops) {
      const proj = projectPointToTrack(track, stop.bayX, stop.bayZ);
      assert.ok(proj.lateralOffset > 0, 'bus bay must sit on right-hand curb');
      assert.ok(proj.lateralOffset < route.roadHalfWidth, 'bus bay must sit inside road width');
    }
  }
});

test('bus spawns cleanly on open right lane facing forward', () => {
  const { state, track } = createInitialState('civic');
  const proj = projectPointToTrack(track, state.bus.x, state.bus.z);
  assert.ok(proj.lateralOffset > 1 && proj.lateralOffset < track.route.roadHalfWidth);
  assert.equal(state.phase, 'title');
  assert.ok(state.distanceToNextStop > 15);
});

test('throttle accelerates bus and steering turns heading smoothly', () => {
  const { state, track } = createInitialState('civic');
  startGame(state, track);
  assert.equal(state.phase, 'playing');

  const startX = state.bus.x;
  const startZ = state.bus.z;
  const startHeading = state.bus.heading;
  const input = createEmptyInput();
  input.forward = true;
  input.left = true;

  for (let i = 0; i < 40; i++) {
    stepSimulation(state, track, input, 0.03);
  }

  const moved = Math.hypot(state.bus.x - startX, state.bus.z - startZ);
  assert.ok(state.bus.speed > 5, `expected speed > 5, got ${state.bus.speed}`);
  assert.ok(moved > 3, `expected displacement > 3m, got ${moved}`);
  assert.notEqual(state.bus.heading, startHeading);
});

test('brake stops moving bus and doors interlock throttle', () => {
  const { state, track } = createInitialState('civic');
  startGame(state, track);
  const input = createEmptyInput();
  input.forward = true;
  for (let i = 0; i < 40; i++) stepSimulation(state, track, input, 0.03);

  input.forward = false;
  input.brake = true;
  for (let i = 0; i < 60; i++) stepSimulation(state, track, input, 0.03);
  assert.ok(Math.abs(state.bus.speed) < 0.2, 'bus should come to a stop under brake');

  input.brake = false;
  input.doorTogglePressed = true;
  stepSimulation(state, track, input, 0.03);
  assert.equal(state.bus.doorTargetOpen, true);

  input.forward = true;
  for (let i = 0; i < 10; i++) stepSimulation(state, track, input, 0.03);
  assert.equal(state.bus.speed, 0, 'bus must not launch while doors are locked open');
});

test('opening doors inside active stop boards all passengers and awards bonus', () => {
  const { state, track } = createInitialState('civic');
  startGame(state, track);
  const stop = track.stops[0];

  // Park dead-center in first stop bay
  state.bus.x = stop.bayX;
  state.bus.z = stop.bayZ;
  state.bus.heading = stop.heading;
  state.bus.speed = 0;

  const input = createEmptyInput();
  input.doorTogglePressed = true;
  const openEvents = stepSimulation(state, track, input, 0.03);
  assert.ok(openEvents.some((e) => e.type === 'door_open'));
  assert.equal(state.inActiveBay, true);
  assert.equal(state.boarding.active, true);

  // Let boarding finish
  for (let i = 0; i < 120; i++) {
    stepSimulation(state, track, input, 0.03);
  }
  assert.equal(state.boarding.completedStop, true);
  assert.equal(state.passengersOnBoard, stop.waitingCount);
  assert.ok(state.score > stop.waitingCount * track.route.farePerPassenger);

  // Throttle closes doors and advances to next stop
  input.forward = true;
  stepSimulation(state, track, input, 0.03);
  assert.equal(state.currentStopIndex, 1);
  assert.equal(state.bus.doorTargetOpen, false);
});

test('completing final stop triggers victory gameover state', () => {
  const { state, track } = createInitialState('civic');
  startGame(state, track);
  const lastIdx = track.stops.length - 1;
  state.currentStopIndex = lastIdx;
  const lastStop = track.stops[lastIdx];
  state.bus.x = lastStop.bayX;
  state.bus.z = lastStop.bayZ;
  state.bus.heading = lastStop.heading;
  state.bus.speed = 0;

  const input = createEmptyInput();
  input.doorTogglePressed = true;
  stepSimulation(state, track, input, 0.03);
  for (let i = 0; i < 160; i++) {
    stepSimulation(state, track, input, 0.03);
  }

  assert.equal(state.phase, 'gameover');
  assert.equal(state.endReason, 'completed');
  assert.ok(state.score > 200);
});

test('timeout triggers defeat gameover state cleanly', () => {
  const { state, track } = createInitialState('civic');
  startGame(state, track);
  state.timeRemaining = 0.02;
  const input = createEmptyInput();
  for (let i = 0; i < 30; i++) {
    stepSimulation(state, track, input, 0.03);
  }
  assert.equal(state.phase, 'gameover');
  assert.equal(state.endReason, 'timeout');
});

test('traffic collision drops comfort and applies cooldown', () => {
  const { state, track } = createInitialState('civic');
  startGame(state, track);
  const car = state.traffic[0];
  state.bus.x = car.x;
  state.bus.z = car.z;
  state.bus.heading = car.heading;
  state.bus.speed = 14;

  const input = createEmptyInput();
  const events = stepSimulation(state, track, input, 0.03);
  assert.ok(events.some((e) => e.type === 'collision'));
  assert.ok(state.comfort < 100);
  assert.equal(state.collisions, 1);
  assert.ok(state.collisionCooldown > 0);
});
