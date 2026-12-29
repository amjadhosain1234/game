export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type EndReason = 'completed' | 'timeout' | 'damage' | null;

export type CameraMode = 'chase' | 'hood' | 'diorama';

export type RouteId = 'civic' | 'harbour';

export type LiveryId = 'vermilion' | 'cobalt' | 'sage' | 'ochre';

export interface LiveryPreset {
  id: LiveryId;
  label: string;
  primary: string;
  accent: string;
  hexPrimary: number;
  hexAccent: number;
}

export const LIVERY_PRESETS: readonly LiveryPreset[] = [
  {
    id: 'vermilion',
    label: 'Vermilion',
    primary: '#E8452C',
    accent: '#F4F3EF',
    hexPrimary: 0xe8452c,
    hexAccent: 0xf4f3ef,
  },
  {
    id: 'cobalt',
    label: 'Cobalt',
    primary: '#1E56D9',
    accent: '#F4F3EF',
    hexPrimary: 0x1e56d9,
    hexAccent: 0xf4f3ef,
  },
  {
    id: 'sage',
    label: 'Botanical',
    primary: '#1B7F62',
    accent: '#F4F3EF',
    hexPrimary: 0x1b7f62,
    hexAccent: 0xf4f3ef,
  },
  {
    id: 'ochre',
    label: 'Sunburst',
    primary: '#D98A14',
    accent: '#181C20',
    hexPrimary: 0xd98a14,
    hexAccent: 0x181c20,
  },
] as const;

export interface Vec2 {
  x: number;
  z: number;
}

export interface RoadStopDef {
  id: string;
  code: string;
  name: string;
  /** Normalized progress along loop spline in [0, 1). */
  t: number;
  /** Number of passengers waiting at this stop. */
  waitingCount: number;
}

export interface RouteDef {
  id: RouteId;
  number: string;
  name: string;
  tagline: string;
  timeLimitSec: number;
  trafficCount: number;
  trafficSpeedFactor: number;
  farePerPassenger: number;
  roadHalfWidth: number;
  sidewalkWidth: number;
  controlPoints: readonly Vec2[];
  stops: readonly RoadStopDef[];
}

export interface SamplePoint {
  x: number;
  z: number;
  tx: number;
  tz: number;
  /** Right-hand outward normal perpendicular to tangent (tx, tz). */
  nx: number;
  nz: number;
  s: number;
  t: number;
}

export interface ResolvedStop extends RoadStopDef {
  index: number;
  /** Center of the curb-side bus bay on the right lane. */
  bayX: number;
  bayZ: number;
  /** Center of the shelter on the right sidewalk. */
  shelterX: number;
  shelterZ: number;
  /** Road center point at stop. */
  roadX: number;
  roadZ: number;
  /** Tangent direction along travel (+forward). */
  tx: number;
  tz: number;
  /** Outward right normal. */
  nx: number;
  nz: number;
  /** Heading angle in radians matching atan2(tx, tz). */
  heading: number;
}

export interface TrafficVehicle {
  id: number;
  laneSign: -1 | 1;
  laneOffset: number;
  s: number;
  speed: number;
  baseSpeed: number;
  length: number;
  width: number;
  x: number;
  z: number;
  heading: number;
  colorIndex: number;
  braking: boolean;
}

export interface InputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  brake: boolean;
  /** Edge-triggered one-shot presses consumed each step. */
  doorTogglePressed: boolean;
  hornPressed: boolean;
}

export interface BusState {
  x: number;
  z: number;
  heading: number;
  /** Signed forward speed in m/s (negative = reverse). */
  speed: number;
  /** Current front wheel steering angle in radians. */
  steerAngle: number;
  /** Smoothed chassis roll angle (body lean in turns). */
  roll: number;
  /** Smoothed chassis pitch angle (dive/squat). */
  pitch: number;
  /** Cumulative wheel roll angle in radians. */
  wheelSpin: number;
  /** Door openness 0 (closed) .. 1 (open). */
  doorOpen: number;
  doorTargetOpen: boolean;
  /** Braking light active. */
  braking: boolean;
  reversing: boolean;
  /** Current closest spline progress in [0, 1) and signed lateral offset from center. */
  roadT: number;
  roadS: number;
  lateralOffset: number;
}

export type SimEventType =
  | 'door_open'
  | 'door_close'
  | 'board_passenger'
  | 'stop_complete'
  | 'collision'
  | 'curb_scrape'
  | 'horn'
  | 'victory'
  | 'gameover';

export interface SimEvent {
  type: SimEventType;
  intensity: number;
  x: number;
  z: number;
  label?: string;
}

export interface BoardingState {
  active: boolean;
  stopIndex: number;
  total: number;
  boarded: number;
  timer: number;
  perPassengerSec: number;
  completedStop: boolean;
  precisionScore: number;
}

export interface SimulationState {
  phase: GamePhase;
  endReason: EndReason;
  routeId: RouteId;
  liveryId: LiveryId;
  cameraMode: CameraMode;
  bus: BusState;
  currentStopIndex: number;
  stopsCompleted: number;
  passengersOnBoard: number;
  totalPassengersBoarded: number;
  score: number;
  bestScore: number;
  comfort: number;
  maxComfort: number;
  timeRemaining: number;
  elapsedTime: number;
  hitstopTimer: number;
  collisionCooldown: number;
  cameraTrauma: number;
  distanceToNextStop: number;
  inActiveBay: boolean;
  canOpenDoors: boolean;
  boarding: BoardingState;
  traffic: TrafficVehicle[];
  bannerText: string;
  bannerTimer: number;
  endDelayTimer: number;
  pendingEndReason: EndReason;
  precisionHits: number;
  collisions: number;
}

export interface MinimapBlip {
  x: number;
  z: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  endReason: EndReason;
  routeId: RouteId;
  routeNumber: string;
  routeName: string;
  liveryId: LiveryId;
  cameraMode: CameraMode;
  speedKmh: number;
  gear: 'P' | 'R' | 'D';
  score: number;
  bestScore: number;
  comfort: number;
  maxComfort: number;
  timeRemaining: number;
  elapsedTime: number;
  currentStopIndex: number;
  totalStops: number;
  nextStopName: string;
  nextStopCode: string;
  distanceToNextStop: number;
  passengersOnBoard: number;
  totalPassengersBoarded: number;
  inActiveBay: boolean;
  canOpenDoors: boolean;
  doorOpen: boolean;
  doorTargetOpen: boolean;
  boardingActive: boolean;
  boardingDone: number;
  boardingTotal: number;
  boardingComplete: boolean;
  bannerText: string;
  precisionHits: number;
  collisions: number;
  busX: number;
  busZ: number;
  busHeading: number;
}

export const BUS_LENGTH = 9.4;
export const BUS_WIDTH = 2.65;
export const BUS_WHEELBASE = 5.4;
export const BUS_MAX_SPEED = 24.5; // ~88 km/h
export const BUS_MAX_REVERSE = -6.5;

export const ROUTES: Record<RouteId, RouteDef> = {
  civic: {
    id: 'civic',
    number: '01',
    name: 'Civic Loop',
    tagline: '6 Stops · Wide Boulevard',
    timeLimitSec: 195,
    trafficCount: 10,
    trafficSpeedFactor: 1.0,
    farePerPassenger: 25,
    roadHalfWidth: 7.4,
    sidewalkWidth: 4.2,
    // Smooth wide architectural loop (~580m perimeter), generous turning radii
    controlPoints: [
      { x: 0, z: 72 },
      { x: 56, z: 70 },
      { x: 90, z: 38 },
      { x: 92, z: -18 },
      { x: 66, z: -66 },
      { x: 10, z: -76 },
      { x: -50, z: -66 },
      { x: -86, z: -26 },
      { x: -88, z: 28 },
      { x: -56, z: 68 },
    ],
    stops: [
      { id: 'central', code: 'S1', name: 'Central Plaza', t: 0.08, waitingCount: 4 },
      { id: 'library', code: 'S2', name: 'Design Library', t: 0.25, waitingCount: 3 },
      { id: 'arcade', code: 'S3', name: 'North Arcade', t: 0.42, waitingCount: 5 },
      { id: 'gallery', code: 'S4', name: 'Modern Gallery', t: 0.59, waitingCount: 4 },
      { id: 'park', code: 'S5', name: 'West Terrace', t: 0.76, waitingCount: 3 },
      { id: 'terminus', code: 'S6', name: 'Grand Terminus', t: 0.93, waitingCount: 4 },
    ],
  },
  harbour: {
    id: 'harbour',
    number: '02',
    name: 'Harbour Express',
    tagline: '8 Stops · Brisk Schedule',
    timeLimitSec: 215,
    trafficCount: 15,
    trafficSpeedFactor: 1.25,
    farePerPassenger: 35,
    roadHalfWidth: 6.9,
    sidewalkWidth: 3.9,
    controlPoints: [
      { x: 0, z: 82 },
      { x: 66, z: 80 },
      { x: 102, z: 42 },
      { x: 84, z: -4 },
      { x: 106, z: -50 },
      { x: 58, z: -84 },
      { x: -2, z: -74 },
      { x: -64, z: -84 },
      { x: -102, z: -40 },
      { x: -86, z: 12 },
      { x: -96, z: 56 },
      { x: -52, z: 82 },
    ],
    stops: [
      { id: 'ferry', code: 'H1', name: 'Ferry Pier', t: 0.06, waitingCount: 4 },
      { id: 'customs', code: 'H2', name: 'Customs House', t: 0.19, waitingCount: 3 },
      { id: 'quayside', code: 'H3', name: 'East Quayside', t: 0.31, waitingCount: 5 },
      { id: 'beacon', code: 'H4', name: 'Beacon Point', t: 0.44, waitingCount: 4 },
      { id: 'promenade', code: 'H5', name: 'Promenade', t: 0.56, waitingCount: 4 },
      { id: 'foundry', code: 'H6', name: 'Old Foundry', t: 0.69, waitingCount: 3 },
      { id: 'canal', code: 'H7', name: 'Canal Bridge', t: 0.82, waitingCount: 5 },
      { id: 'station', code: 'H8', name: 'Harbour Station', t: 0.94, waitingCount: 4 },
    ],
  },
};
