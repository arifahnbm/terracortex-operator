/**
 * Adaptive Soft Chime Utility (Web Audio API)
 *
 * Replaces continuous harsh square-wave buzzers with brief (~220 ms),
 * non-intrusive sinusoidal transition cues to prevent alarm fatigue:
 * - 'hazard': played once when Target Ghost Needle activates
 * - 'safe':   played once when hydraulic pressure recovers to nominal zone
 */

export type ChimeTransitionType = "hazard" | "safe";

export interface ChimeEventLog {
  type: ChimeTransitionType;
  timestampMs: number;
}

const chimeEventBuffer: ChimeEventLog[] = [];

declare global {
  interface Window {
    __CHIME_EVENTS__?: ChimeEventLog[];
    __CHIME_CLEAR__?: () => void;
  }
}

export function clearChimeEvents(): void {
  chimeEventBuffer.length = 0;
  if (typeof window !== "undefined") {
    window.__CHIME_EVENTS__ = chimeEventBuffer;
  }
}

function scheduleTone(
  ctx: AudioContext,
  freqHz: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const startTime = ctx.currentTime + startOffsetSec;

  osc.type = "sine";
  osc.frequency.setValueAtTime(freqHz, startTime);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + durationSec + 0.02);
}

export function playSoftChime(
  ctx: AudioContext | null,
  type: ChimeTransitionType
): void {
  chimeEventBuffer.push({
    type,
    timestampMs: typeof performance !== "undefined" ? performance.now() : Date.now(),
  });
  if (typeof window !== "undefined") {
    window.__CHIME_EVENTS__ = chimeEventBuffer;
    window.__CHIME_CLEAR__ = clearChimeEvents;
  }

  if (!ctx || ctx.state === "closed") return;
  if (ctx.state === "suspended") {
    void ctx.resume();
  }

  if (type === "hazard") {
    scheduleTone(ctx, 587.33, 0.0, 0.11, 0.12);
    scheduleTone(ctx, 783.99, 0.09, 0.13, 0.12);
  } else {
    scheduleTone(ctx, 659.25, 0.0, 0.11, 0.1);
    scheduleTone(ctx, 523.25, 0.09, 0.15, 0.1);
  }
}
