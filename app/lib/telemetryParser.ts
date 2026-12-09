/**
 * Telemetry Payload Parser & Deterministic Hazard Trigger (Sprint 2A & 2B)
 *
 * Compatible with:
 * 1. Legacy `terracortex-iot` MQTT payload (`sensors.hydraulic_pressure_bar`, `cortex_inference.*`)
 * 2. Extended Bab 3.3.1–3.3.2 payload (`p_hyd`, `theta_boom`, `theta_arm`, `theta_bkt`,
 *    `rpm`, `soil_resistance`, `oil_temp`, `terrain_inclination`, `timestamp`).
 */

const BUCKET_ANGLE_MIN = 10;
const BUCKET_ANGLE_MAX = 80;
const ENGINE_RPM_MIN = 1200;
const ENGINE_RPM_MAX = 2000;
const PRESSURE_CRITICAL_BAR = 34.8;
const PRESSURE_SAFE_TARGET_BAR = 28.0;

export interface RawTelemetryPayload {
  excavator_id?: string;
  unit_id?: string;
  scenario_id?: string;
  timestamp?: number | string;
  p_hyd?: number;
  theta_boom?: number;
  theta_arm?: number;
  theta_bkt?: number;
  rpm?: number;
  soil_resistance?: number;
  oil_temp?: number;
  terrain_inclination?: number;
  sensors?: {
    hydraulic_pressure_bar?: number;
    p_hyd?: number;
    boom_angle?: number;
    theta_boom?: number;
    arm_angle?: number;
    theta_arm?: number;
    bucket_angle?: number;
    theta_bkt?: number;
    engine_rpm?: number;
    rpm?: number;
    oil_temperature?: number;
    oil_temperature_c?: number;
    oil_temp?: number;
    temp?: number;
    soil_resistance?: number;
    terrain_inclination?: number;
    terrain_slope_deg?: number;
    cavitation_freq_hz?: number;
  };
  cortex_inference?: {
    soil_strata?: string;
    is_anomaly?: boolean;
    action_advisory?: string;
    agent_directive?: string;
    cmsi_score?: number;
    cavitation_hz?: number;
    rig_dispatched?: boolean;
    dtc_code?: string;
  };
}

export interface ParsedTelemetry {
  unitId: string;
  scenarioId?: string;
  timestampMs: number;
  pHyd: number;
  thetaBoom: number;
  thetaArm: number;
  thetaBkt: number;
  rpm: number;
  soilStrata: "SOFT" | "ROCK";
  soilResistance: number;
  oilTemp: number;
  terrainInclination: number;
  isAnomalyHint: boolean;
  advisory: string;
  agentDirective: string;
  cmsiScore: number;
  cavitationFreq: number;
  rigDispatched: boolean;
}

function finiteNumber(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function parseTimestampMs(ts: unknown): number {
  if (typeof ts === "number" && Number.isFinite(ts)) {
    // Support seconds (< 1e11) and milliseconds (>= 1e11)
    return ts > 1e11 ? ts : ts * 1000;
  }
  if (typeof ts === "string" && ts.trim() !== "") {
    const asNum = Number(ts);
    if (Number.isFinite(asNum)) {
      return asNum > 1e11 ? asNum : asNum * 1000;
    }
    const parsedIso = Date.parse(ts);
    if (Number.isFinite(parsedIso)) {
      return parsedIso;
    }
  }
  return Date.now();
}

export function parseTelemetryPayload(
  raw: string | RawTelemetryPayload
): ParsedTelemetry {
  const data: RawTelemetryPayload =
    typeof raw === "string" ? (JSON.parse(raw) as RawTelemetryPayload) : raw;

  const s = data.sensors ?? {};
  const inf = data.cortex_inference ?? {};

  const unitId = String(data.excavator_id || data.unit_id || "XCMG-EX-04");
  const scenarioId =
    typeof data.scenario_id === "string" ? data.scenario_id : undefined;

  const timestampMs = parseTimestampMs(data.timestamp);

  // Pressure in bar: support direct bar (<= 60) or legacy ESP32/simulator x10 (> 60)
  const rawPressure = finiteNumber(
    data.p_hyd ?? s.p_hyd ?? s.hydraulic_pressure_bar,
    24.5
  );
  const pHyd = Number(
    (rawPressure > 60 ? rawPressure / 10.0 : rawPressure).toFixed(3)
  );

  const thetaBoom = clamp(
    finiteNumber(data.theta_boom ?? s.theta_boom ?? s.boom_angle, 35.0),
    0,
    120
  );
  const thetaArm = clamp(
    finiteNumber(data.theta_arm ?? s.theta_arm ?? s.arm_angle, 60.0),
    0,
    150
  );
  const thetaBkt = clamp(
    finiteNumber(data.theta_bkt ?? s.theta_bkt ?? s.bucket_angle, 45.0),
    BUCKET_ANGLE_MIN,
    BUCKET_ANGLE_MAX
  );

  const rpm = clamp(
    Math.round(finiteNumber(data.rpm ?? s.rpm ?? s.engine_rpm, 1400)),
    ENGINE_RPM_MIN,
    ENGINE_RPM_MAX
  );

  const rawStrata = String(inf.soil_strata ?? "").toUpperCase();
  const inferredRock =
    rawStrata === "HARD_ROCK" || rawStrata === "ROCK" || pHyd > 28.0;

  const rawSoilRes =
    data.soil_resistance ??
    s.soil_resistance ??
    (inferredRock ? 0.9 : 0.3);
  const soilResistance = clamp(finiteNumber(rawSoilRes, 0.3), 0, 1);

  const soilStrata: "SOFT" | "ROCK" =
    rawStrata === "HARD_ROCK" || rawStrata === "ROCK"
      ? "ROCK"
      : rawStrata === "NORMAL_SOFT" || rawStrata === "SOFT"
      ? "SOFT"
      : soilResistance >= 0.65
      ? "ROCK"
      : "SOFT";

  const oilTemp = clamp(
    finiteNumber(
      data.oil_temp ??
        s.oil_temp ??
        s.oil_temperature ??
        s.oil_temperature_c ??
        s.temp,
      55.0
    ),
    0,
    140
  );

  const terrainInclination = clamp(
    finiteNumber(
      data.terrain_inclination ?? s.terrain_inclination ?? s.terrain_slope_deg,
      5.0
    ),
    0,
    45
  );

  const cmsiScore = clamp(finiteNumber(inf.cmsi_score, 45), 0, 100);
  const cavitationFreq = Math.max(
    0,
    finiteNumber(inf.cavitation_hz ?? s.cavitation_freq_hz, 20)
  );

  return {
    unitId,
    scenarioId,
    timestampMs,
    pHyd,
    thetaBoom,
    thetaArm,
    thetaBkt,
    rpm,
    soilStrata,
    soilResistance,
    oilTemp,
    terrainInclination,
    isAnomalyHint: Boolean(inf.is_anomaly),
    advisory: typeof inf.action_advisory === "string" ? inf.action_advisory : "",
    agentDirective:
      typeof inf.agent_directive === "string" ? inf.agent_directive : "",
    cmsiScore,
    cavitationFreq,
    rigDispatched: Boolean(inf.rig_dispatched),
  };
}

/**
 * Deterministic hazard state transition:
 * - Activates immediately when pHyd > 34.8 bar
 * - Returns to nominal (Target Ghost Needle dormant) when pHyd <= 28.0 bar
 * - Preserves guidance during recovery while 28.0 < pHyd <= 34.8 bar
 */
export function evaluateHazardTrigger(
  pHyd: number,
  previouslyActive: boolean
): boolean {
  if (pHyd > PRESSURE_CRITICAL_BAR) return true;
  if (pHyd <= PRESSURE_SAFE_TARGET_BAR) return false;
  return previouslyActive;
}
