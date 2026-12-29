import { useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RoadTrack } from '../game/road';
import {
  type CameraMode,
  type HudSnapshot,
  LIVERY_PRESETS,
  type LiveryId,
} from '../game/types';
import { Minimap } from './Minimap';

interface GameHudProps {
  hud: HudSnapshot;
  track: RoadTrack;
  muted: boolean;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onRestart: () => void;
  onCycleCamera: () => void;
  onSelectCamera: (mode: CameraMode) => void;
  onSelectLivery: (id: LiveryId) => void;
  onDoorToggle: () => void;
  onVirtualInput: (
    key: 'forward' | 'backward' | 'left' | 'right' | 'brake',
    down: boolean,
  ) => void;
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function GameHud({
  hud,
  track,
  muted,
  onToggleMute,
  onTogglePause,
  onRestart,
  onCycleCamera,
  onSelectCamera,
  onSelectLivery,
  onDoorToggle,
  onVirtualInput,
}: GameHudProps) {
  const [dockOpen, setDockOpen] = useState(false);

  const comfortPct = Math.max(0, Math.min(100, (hud.comfort / hud.maxComfort) * 100));
  const comfortLow = comfortPct <= 30;
  const timeLow = hud.timeRemaining <= 25;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-5">
      {/* Top Row: Left Route Strip | Right Utilities + Minimap */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Swiss Transit Route Strip */}
        <div className="hud-surface flex items-center gap-3 rounded-xl px-4 py-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#e8452c] text-sm font-bold text-white tabular-nums">
            {hud.routeNumber}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium text-[#14171a]/65">
              <span className="truncate">{hud.routeName}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                Stop {Math.min(hud.currentStopIndex + 1, hud.totalStops)}/{hud.totalStops}
              </span>
            </div>
            <div className="flex items-baseline gap-2.5">
              <span className="truncate text-base font-bold tracking-tight text-[#14171a]">
                {hud.nextStopCode} {hud.nextStopName}
              </span>
              <span className="font-mono text-xs font-semibold text-[#e8452c] tabular-nums">
                {hud.distanceToNextStop}m
              </span>
            </div>
          </div>
        </div>

        {/* Top-Right: Compact Utility Icon Buttons + Minimap */}
        <div className="flex flex-col items-end gap-2">
          <div className="pointer-events-auto flex items-center gap-1.5">
            <button
              type="button"
              tabIndex={-1}
              aria-label={`Switch camera (${hud.cameraMode})`}
              title="Camera [C]"
              onClick={(e) => {
                e.currentTarget.blur();
                onCycleCamera();
              }}
              className="hud-surface flex h-9 w-9 items-center justify-center rounded-lg text-[#14171a] transition-colors hover:bg-white"
            >
              <Camera className="h-4 w-4" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              title="Audio [M]"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className="hud-surface flex h-9 w-9 items-center justify-center rounded-lg text-[#14171a] transition-colors hover:bg-white"
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Restart route"
              title="Restart [R]"
              onClick={(e) => {
                e.currentTarget.blur();
                onRestart();
              }}
              className="hud-surface flex h-9 w-9 items-center justify-center rounded-lg text-[#14171a] transition-colors hover:bg-white"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Pause game"
              title="Pause [Esc]"
              onClick={(e) => {
                e.currentTarget.blur();
                onTogglePause();
              }}
              className="hud-surface flex h-9 w-9 items-center justify-center rounded-lg text-[#14171a] transition-colors hover:bg-white"
            >
              <Pause className="h-4 w-4" />
            </button>
          </div>
          <Minimap
            track={track}
            busX={hud.busX}
            busZ={hud.busZ}
            busHeading={hud.busHeading}
            currentStopIndex={hud.currentStopIndex}
          />
        </div>
      </div>

      {/* Transient center-upper event feedback banner (non-blocking) */}
      {hud.bannerText && (
        <div className="pointer-events-none fixed left-1/2 top-20 -translate-x-1/2">
          <div className="hud-surface-dark rounded-lg px-4 py-1.5 text-sm font-semibold tracking-wide text-[#f4f3ef]">
            {hud.bannerText}
          </div>
        </div>
      )}

      {/* Bottom Row: Speedometer/Metrics | Contextual Stop Action | Collapsible Mini Dock */}
      <div className="flex items-end justify-between gap-4">
        {/* Bottom-Left: Crisp Swiss Speedometer + Comfort + Timer + Fare */}
        <div className="hud-surface flex items-end gap-4 rounded-xl px-4 py-2.5">
          <div className="flex items-baseline gap-1.5">
            <span
              data-testid="hud-speed"
              className="font-mono text-4xl font-bold leading-none tracking-tight text-[#14171a] tabular-nums"
            >
              {hud.speedKmh}
            </span>
            <div className="flex flex-col leading-tight">
              <span className="font-mono text-[10px] font-bold text-[#14171a]/55">KM/H</span>
              <span className="font-mono text-xs font-bold text-[#e8452c]">{hud.gear}</span>
            </div>
          </div>

          <div className="h-9 w-px bg-[#14171a]/12" aria-hidden="true" />

          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-3 text-xs font-medium text-[#14171a]/75">
              <span>
                Time{' '}
                <strong
                  className={`font-mono font-bold tabular-nums ${
                    timeLow ? 'text-[#e8452c]' : 'text-[#14171a]'
                  }`}
                >
                  {formatTime(hud.timeRemaining)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Score{' '}
                <strong
                  data-testid="hud-score"
                  className="font-mono font-bold text-[#14171a] tabular-nums"
                >
                  {hud.score}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-[#14171a]/60">Comfort</span>
              <div className="h-2 w-24 overflow-hidden rounded-full bg-[#14171a]/12">
                <div
                  className="h-full transition-transform duration-150 ease-out"
                  style={{
                    transformOrigin: 'left center',
                    transform: `scaleX(${comfortPct / 100})`,
                    backgroundColor: comfortLow ? '#e8452c' : '#1b7f62',
                  }}
                />
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#14171a] tabular-nums">
                {hud.comfort}%
              </span>
            </div>
          </div>
        </div>

        {/* Bottom-Center: Contextual Stop Door / Boarding Prompt */}
        {(hud.canOpenDoors || hud.boardingActive || hud.doorOpen) && (
          <div className="pointer-events-auto mb-1 flex flex-col items-center gap-1.5">
            {hud.boardingActive && !hud.boardingComplete && (
              <div className="hud-surface-dark flex items-center gap-3 rounded-lg px-4 py-2 text-xs font-semibold text-[#f4f3ef]">
                <span>Boarding</span>
                <span className="font-mono text-[#ffd166] tabular-nums">
                  {hud.boardingDone}/{hud.boardingTotal}
                </span>
                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-white/20">
                  <div
                    className="h-full bg-[#ffd166] transition-transform duration-150"
                    style={{
                      transformOrigin: 'left center',
                      transform: `scaleX(${hud.boardingTotal > 0 ? hud.boardingDone / hud.boardingTotal : 0})`,
                    }}
                  />
                </div>
              </div>
            )}
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onDoorToggle();
              }}
              className="rounded-lg bg-[#e8452c] px-4 py-2 text-sm font-bold text-white shadow-md transition-transform hover:bg-[#d63b23] active:scale-95 whitespace-nowrap"
            >
              {hud.doorTargetOpen
                ? hud.boardingComplete
                  ? 'Close Doors & Depart [B]'
                  : 'Close Doors [B]'
                : 'Open Doors [B]'}
            </button>
          </div>
        )}

        {/* Bottom-Right: Compact Collapsible Livery & Camera Dock */}
        <div className="pointer-events-auto hidden flex-col items-end gap-1.5 sm:flex">
          {dockOpen && (
            <div className="hud-surface flex flex-col gap-2.5 rounded-xl p-3">
              <div className="flex items-center gap-2">
                <span className="w-12 text-[11px] font-semibold text-[#14171a]/60">View</span>
                <div className="flex items-center gap-1 rounded-lg bg-[#14171a]/8 p-0.5">
                  {(['chase', 'hood', 'diorama'] as CameraMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onSelectCamera(mode);
                      }}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold capitalize transition-colors whitespace-nowrap ${
                        hud.cameraMode === mode
                          ? 'bg-[#14171a] text-white'
                          : 'text-[#14171a]/70 hover:text-[#14171a]'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-12 text-[11px] font-semibold text-[#14171a]/60">Livery</span>
                <div className="flex items-center gap-1.5">
                  {LIVERY_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      tabIndex={-1}
                      aria-label={`Select ${preset.label} livery`}
                      title={preset.label}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onSelectLivery(preset.id);
                      }}
                      className={`h-6 w-6 rounded-full border-2 transition-transform ${
                        hud.liveryId === preset.id
                          ? 'scale-110 border-[#14171a]'
                          : 'border-white hover:scale-105'
                      }`}
                      style={{ backgroundColor: preset.primary }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}
          <button
            type="button"
            tabIndex={-1}
            aria-expanded={dockOpen}
            onClick={(e) => {
              e.currentTarget.blur();
              setDockOpen((v) => !v);
            }}
            className="hud-surface flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-[#14171a] transition-colors hover:bg-white whitespace-nowrap"
          >
            <span>Customize</span>
            {dockOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </button>
        </div>

        {/* Touch Drive Controls (mobile only) */}
        <div className="pointer-events-auto flex items-center gap-1.5 sm:hidden">
          <button
            type="button"
            aria-label="Steer left"
            onPointerDown={() => onVirtualInput('left', true)}
            onPointerUp={() => onVirtualInput('left', false)}
            onPointerLeave={() => onVirtualInput('left', false)}
            className="hud-surface flex h-11 w-11 items-center justify-center rounded-lg text-base font-bold"
          >
            ←
          </button>
          <button
            type="button"
            aria-label="Steer right"
            onPointerDown={() => onVirtualInput('right', true)}
            onPointerUp={() => onVirtualInput('right', false)}
            onPointerLeave={() => onVirtualInput('right', false)}
            className="hud-surface flex h-11 w-11 items-center justify-center rounded-lg text-base font-bold"
          >
            →
          </button>
          <button
            type="button"
            aria-label="Brake"
            onPointerDown={() => onVirtualInput('brake', true)}
            onPointerUp={() => onVirtualInput('brake', false)}
            onPointerLeave={() => onVirtualInput('brake', false)}
            className="hud-surface flex h-11 px-3 items-center justify-center rounded-lg text-xs font-bold text-[#e8452c]"
          >
            STOP
          </button>
          <button
            type="button"
            aria-label="Accelerate"
            onPointerDown={() => onVirtualInput('forward', true)}
            onPointerUp={() => onVirtualInput('forward', false)}
            onPointerLeave={() => onVirtualInput('forward', false)}
            className="flex h-11 px-3.5 items-center justify-center rounded-lg bg-[#14171a] text-xs font-bold text-white"
          >
            GO
          </button>
        </div>
      </div>
    </div>
  );
}
