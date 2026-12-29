/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { MetrolineEngine } from './game/engine';
import type { RoadTrack } from './game/road';
import {
  type CameraMode,
  type HudSnapshot,
  LIVERY_PRESETS,
  type LiveryId,
  type RouteId,
  ROUTES,
} from './game/types';

function formatClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MetrolineEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [track, setTrack] = useState<RoadTrack | null>(null);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';

    const engine = new MetrolineEngine(
      el,
      {
        onHudUpdate: (snap) => setHud(snap),
        onTrackChange: (nextTrack) => setTrack(nextTrack),
      },
      autostart,
    );
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleStart = () => engineRef.current?.start();
  const handleTogglePause = () => engineRef.current?.togglePause();
  const handleTitle = () => engineRef.current?.returnToTitle();
  const handleRoute = (id: RouteId) => engineRef.current?.selectRoute(id);
  const handleLivery = (id: LiveryId) => engineRef.current?.setLivery(id);
  const handleCameraCycle = () => engineRef.current?.cycleCamera();
  const handleCameraSelect = (mode: CameraMode) => engineRef.current?.setCameraMode(mode);
  const handleDoorToggle = () => engineRef.current?.triggerDoorToggle();
  const handleToggleMute = () => {
    if (!engineRef.current) return;
    setMuted(engineRef.current.toggleMute());
  };

  const phase = hud?.phase ?? 'title';

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#dce8f2]">
      {/* Isolated WebGL canvas host outside re-rendering React UI */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* TITLE SCREEN OVERLAY — Swiss architectural lockup over crisp light surface */}
      {phase === 'title' && (
        <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-6 sm:p-10">
          <div className="pointer-events-auto flex max-w-md flex-col items-start gap-4">
            {/* Custom inline SVG Swiss transit emblem & wordmark inside crisp architectural plaque */}
            <div className="hud-surface flex flex-col items-start gap-2 rounded-2xl px-5 py-4">
              <svg
                width="290"
                height="56"
                viewBox="0 0 310 62"
                role="img"
                aria-label="METROLINE"
                className="max-w-[76vw]"
              >
                <rect x="0" y="9" width="44" height="44" rx="8" fill="#e8452c" />
                <line x1="10" y1="31" x2="34" y2="31" stroke="#f4f3ef" strokeWidth="4" />
                <circle cx="14" cy="31" r="4.5" fill="#f4f3ef" />
                <circle cx="30" cy="31" r="4.5" fill="#e8452c" stroke="#f4f3ef" strokeWidth="3.5" />
                <text
                  x="56"
                  y="42"
                  fill="#14171a"
                  fontFamily="Outfit, system-ui, sans-serif"
                  fontWeight="800"
                  fontSize="40"
                  letterSpacing="-1.2"
                >
                  METROLINE
                </text>
              </svg>
              <p className="text-sm font-medium text-[#14171a]/75">
                Pilot an electric city coach across sunlit modern boulevards.
              </p>
            </div>

            {/* Clean Route Selector Segmented Control */}
            <div className="hud-surface flex flex-col gap-3 rounded-xl p-3.5">
              <div className="flex items-center gap-1.5 rounded-lg bg-[#14171a]/8 p-1">
                {(['civic', 'harbour'] as RouteId[]).map((rid) => {
                  const r = ROUTES[rid];
                  const active = (hud?.routeId ?? 'civic') === rid;
                  return (
                    <button
                      key={rid}
                      type="button"
                      onClick={() => handleRoute(rid)}
                      className={`rounded-md px-3 py-1.5 text-left text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#14171a] text-white'
                          : 'text-[#14171a]/75 hover:text-[#14171a]'
                      }`}
                    >
                      {r.number} {r.name}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-4 px-1">
                <span className="text-xs font-medium text-[#14171a]/65">
                  {ROUTES[hud?.routeId ?? 'civic'].tagline}
                </span>
                <div className="flex items-center gap-1.5">
                  {LIVERY_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      aria-label={`Choose ${preset.label} livery`}
                      title={preset.label}
                      onClick={() => handleLivery(preset.id)}
                      className={`h-5 w-5 rounded-full border-2 transition-transform ${
                        (hud?.liveryId ?? 'vermilion') === preset.id
                          ? 'scale-110 border-[#14171a]'
                          : 'border-white hover:scale-105'
                      }`}
                      style={{ backgroundColor: preset.primary }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <button
              type="button"
              data-start="true"
              onClick={handleStart}
              className="rounded-xl bg-[#e8452c] px-8 py-3.5 text-base font-bold tracking-tight text-white shadow-lg transition-colors hover:bg-[#d33a22] active:scale-[0.99] whitespace-nowrap"
            >
              Start Route
            </button>
          </div>

          {/* Flat borderless inline control hint with crisp light contrast chip */}
          <div className="flex items-center justify-center">
            <div className="hud-surface-dark flex items-center rounded-lg px-4 py-1.5 text-xs font-medium tracking-wide text-[#f4f3ef]">
              <span>WASD / Arrows Drive</span>
              <span className="mx-2.5 opacity-40" aria-hidden="true">·</span>
              <span>Space Brake</span>
              <span className="mx-2.5 opacity-40" aria-hidden="true">·</span>
              <span>B Doors</span>
              <span className="mx-2.5 opacity-40" aria-hidden="true">·</span>
              <span>C Camera</span>
              <span className="mx-2.5 opacity-40" aria-hidden="true">·</span>
              <span>Esc Pause</span>
            </div>
          </div>
        </div>
      )}

      {/* ACTIVE PLAYING HUD */}
      {phase === 'playing' && hud && track && (
        <GameHud
          hud={hud}
          track={track}
          muted={muted}
          onToggleMute={handleToggleMute}
          onTogglePause={handleTogglePause}
          onRestart={handleStart}
          onCycleCamera={handleCameraCycle}
          onSelectCamera={handleCameraSelect}
          onSelectLivery={handleLivery}
          onDoorToggle={handleDoorToggle}
          onVirtualInput={(k, down) => engineRef.current?.setVirtualInput(k, down)}
        />
      )}

      {/* PAUSE MODAL */}
      {phase === 'paused' && hud && (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center bg-[#14171a]/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pause-title"
        >
          <div className="hud-surface flex w-full max-w-sm flex-col gap-5 rounded-2xl p-6">
            <div>
              <h2 id="pause-title" className="text-2xl font-bold tracking-tight text-[#14171a]">
                Paused
              </h2>
              <p className="mt-1 text-xs font-medium text-[#14171a]/65">
                {hud.routeNumber} {hud.routeName} · Stop {hud.currentStopIndex + 1}/{hud.totalStops}
              </p>
            </div>
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleTogglePause}
                className="w-full rounded-xl bg-[#e8452c] py-3 text-sm font-bold text-white transition-colors hover:bg-[#d33a22]"
              >
                Resume Route
              </button>
              <button
                type="button"
                onClick={handleStart}
                className="w-full rounded-xl bg-[#14171a] py-3 text-sm font-bold text-white transition-colors hover:bg-[#262b30]"
              >
                Restart Route
              </button>
              <button
                type="button"
                onClick={handleTitle}
                className="w-full rounded-xl border border-[#14171a]/15 bg-white py-2.5 text-sm font-semibold text-[#14171a] transition-colors hover:bg-[#f4f3ef]"
              >
                Return to Title
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VICTORY / GAME OVER MODAL */}
      {phase === 'gameover' && hud && (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center bg-[#14171a]/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="end-title"
        >
          <div className="hud-surface flex w-full max-w-md flex-col gap-5 rounded-2xl p-6">
            <div>
              <h2 id="end-title" className="text-3xl font-extrabold tracking-tight text-[#14171a]">
                {hud.endReason === 'completed'
                  ? 'Route Complete'
                  : hud.endReason === 'timeout'
                    ? 'Schedule Expired'
                    : 'Run Ended'}
              </h2>
              <p className="mt-1 text-sm font-medium text-[#14171a]/65">
                {hud.routeNumber} {hud.routeName} · {hud.totalPassengersBoarded} passengers carried
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3 border-y border-[#14171a]/12 py-4">
              <div>
                <div className="text-[11px] font-semibold text-[#14171a]/55">Score</div>
                <div className="font-mono text-2xl font-bold text-[#14171a] tabular-nums">
                  {hud.score}
                </div>
                <div className="font-mono text-[11px] text-[#14171a]/50 tabular-nums">
                  Best {hud.bestScore}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-[#14171a]/55">
                  {hud.endReason === 'completed' ? 'Time' : 'Stops'}
                </div>
                <div className="font-mono text-2xl font-bold text-[#14171a] tabular-nums">
                  {hud.endReason === 'completed'
                    ? formatClock(hud.elapsedTime)
                    : `${hud.currentStopIndex}/${hud.totalStops}`}
                </div>
                <div className="font-mono text-[11px] text-[#14171a]/50 tabular-nums">
                  {hud.precisionHits} precise
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-[#14171a]/55">Comfort</div>
                <div className="font-mono text-2xl font-bold text-[#14171a] tabular-nums">
                  {hud.comfort}%
                </div>
                <div className="font-mono text-[11px] text-[#14171a]/50 tabular-nums">
                  {hud.collisions} hits
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                data-start="true"
                onClick={handleStart}
                className="flex-1 rounded-xl bg-[#e8452c] py-3 text-sm font-bold text-white transition-colors hover:bg-[#d33a22]"
              >
                {hud.endReason === 'completed' ? 'Play Again' : 'Try Again'}
              </button>
              <button
                type="button"
                onClick={handleTitle}
                className="rounded-xl border border-[#14171a]/15 bg-white px-5 py-3 text-sm font-semibold text-[#14171a] transition-colors hover:bg-[#f4f3ef]"
              >
                Title
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
