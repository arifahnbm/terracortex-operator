"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { MqttClient } from "mqtt";
import Header from "./components/Header";
import StatusCard from "./components/StatusCard";
import HydraulicPressureChart from "./components/HydraulicPressureChart";
import BucketAngleGauge from "./components/BucketAngleGauge";
import EngineRpmAlert from "./components/EngineRpmAlert";
import MuteButton from "./components/MuteButton";
import {
  solveCounterfactualRecourse,
  type RecourseResult,
} from "./lib/recourseSolver";
import {
  evaluateHazardTrigger,
  parseTelemetryPayload,
  type ParsedTelemetry,
  type RawTelemetryPayload,
} from "./lib/telemetryParser";
import {
  appendHmlRecord,
  clearHmlLogs,
  computeHmlSummary,
  getHmlLogs,
} from "./lib/hmlMetrics";
import {
  clearChimeEvents,
  playSoftChime,
} from "./lib/softChime";

interface ExtendedWindow extends Window {
  webkitAudioContext?: typeof AudioContext;
}

interface PendingRenderMeasurement {
  seq: number;
  scenarioId?: string;
  triggered: boolean;
  tIngest: number;
  tAfterDispatch: number;
  T_eval: number;
  T_infer: number;
  T_pipe: number;
  parsed: ParsedTelemetry;
  recourse: RecourseResult;
}

const INITIAL_TELEMETRY: ParsedTelemetry = {
  unitId: "XCMG-EX-04",
  timestampMs: 0,
  pHyd: 24.5,
  thetaBoom: 35.0,
  thetaArm: 60.0,
  thetaBkt: 45.0,
  rpm: 1400,
  soilStrata: "SOFT",
  soilResistance: 0.3,
  oilTemp: 55.0,
  terrainInclination: 5.0,
  isAnomalyHint: false,
  advisory: "",
  agentDirective: "",
  cmsiScore: 45,
  cavitationFreq: 20,
  rigDispatched: false,
};

const INITIAL_RECOURSE: RecourseResult = {
  triggered: false,
  currentBucketAngleDeg: 45.0,
  currentEngineRpm: 1400,
  targetBucketAngleDeg: null,
  targetEngineRpm: null,
  deltaBucketAngleDeg: 0,
  deltaEngineRpm: 0,
  predictedPressureBar: 24.5,
  evalMs: 0,
  inferenceMs: 0,
  iterations: 0,
  converged: true,
  kfcCompliant: true,
};

function getOrCreateAudioContext(
  ref: React.MutableRefObject<AudioContext | null>
): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ref.current) {
    const win = window as ExtendedWindow;
    const AudioCtx = window.AudioContext || win.webkitAudioContext;
    if (AudioCtx) {
      ref.current = new AudioCtx();
    }
  }
  if (ref.current && ref.current.state === "suspended") {
    void ref.current.resume();
  }
  return ref.current;
}

export default function Home() {
  const [telemetry, setTelemetry] =
    useState<ParsedTelemetry>(INITIAL_TELEMETRY);
  const [recourse, setRecourse] = useState<RecourseResult>(INITIAL_RECOURSE);
  const [latencyMs, setLatencyMs] = useState(12);
  const [lastHmlMs, setLastHmlMs] = useState<number | null>(null);
  const [brokerStatus, setBrokerStatus] = useState<
    "connected" | "reconnecting" | "standby"
  >("standby");
  const [renderSeq, setRenderSeq] = useState(0);

  // Soft Chime Audio State (one-shot transition cue, anti-alarm fatigue)
  const [hasStarted, setHasStarted] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const isHazardActiveRef = useRef<boolean>(false);
  const prevChimeHazardRef = useRef<boolean>(false);

  const pendingRenderRef = useRef<PendingRenderMeasurement | null>(null);
  const seqCounterRef = useRef<number>(0);

  const ingestPayload = useCallback((raw: string | RawTelemetryPayload) => {
    const tIngest = performance.now();

    let parsed: ParsedTelemetry;
    try {
      parsed = parseTelemetryPayload(raw);
    } catch (err) {
      console.error("Failed to parse telemetry payload:", err);
      return;
    }

    const nextTriggered = evaluateHazardTrigger(
      parsed.pHyd,
      isHazardActiveRef.current
    );
    isHazardActiveRef.current = nextTriggered;

    const tAfterEval = performance.now();
    const T_eval = tAfterEval - tIngest;

    const nextRecourse = solveCounterfactualRecourse({
      pressureBar: parsed.pHyd,
      bucketAngleDeg: parsed.thetaBkt,
      engineRpm: parsed.rpm,
      soilStrata: parsed.soilStrata,
      soilResistance: parsed.soilResistance,
      oilTempC: parsed.oilTemp,
      terrainSlopeDeg: parsed.terrainInclination,
      forceTriggered: nextTriggered,
    });

    const tAfterInfer = performance.now();
    const T_infer = Math.max(nextRecourse.inferenceMs, tAfterInfer - tAfterEval);

    if (parsed.timestampMs > 0) {
      const clockDelta = Date.now() - parsed.timestampMs;
      if (clockDelta >= 0 && clockDelta <= 1000) {
        setLatencyMs(Math.round(clockDelta));
      } else {
        setLatencyMs(Math.max(1, Math.round(T_eval + T_infer)));
      }
    }

    const nextSeq = ++seqCounterRef.current;
    setTelemetry(parsed);
    setRecourse(nextRecourse);
    setRenderSeq(nextSeq);

    const tAfterDispatch = performance.now();
    const T_pipe = tAfterDispatch - tAfterInfer;

    pendingRenderRef.current = {
      seq: nextSeq,
      scenarioId: parsed.scenarioId,
      triggered: nextRecourse.triggered,
      tIngest,
      tAfterDispatch,
      T_eval,
      T_infer,
      T_pipe,
      parsed,
      recourse: nextRecourse,
    };
  }, []);

  // Measure UI paint latency via requestAnimationFrame right after React DOM commit
  useLayoutEffect(() => {
    const pending = pendingRenderRef.current;
    if (!pending || pending.seq !== renderSeq) return;
    pendingRenderRef.current = null;

    let rafId = 0;
    rafId = requestAnimationFrame(() => {
      const tRender = performance.now();
      const T_UI = tRender - pending.tAfterDispatch;
      const HML = tRender - pending.tIngest;

      const record = appendHmlRecord({
        scenarioId: pending.scenarioId,
        triggered: pending.triggered,
        t_ingest: pending.tIngest,
        T_eval: pending.T_eval,
        T_infer: pending.T_infer,
        T_pipe: pending.T_pipe,
        T_UI,
        t_render: tRender,
        HML,
        pHyd: pending.parsed.pHyd,
        thetaBkt: pending.parsed.thetaBkt,
        rpm: pending.parsed.rpm,
        targetBucketAngle: pending.recourse.targetBucketAngleDeg,
        targetRpm: pending.recourse.targetEngineRpm,
        deltaBucketAngle: pending.recourse.deltaBucketAngleDeg,
        deltaRpm: pending.recourse.deltaEngineRpm,
        predictedPressureBar: pending.recourse.predictedPressureBar,
        iterations: pending.recourse.iterations,
        converged: pending.recourse.converged,
        kfcCompliant: pending.recourse.kfcCompliant,
        withinBudget:
          HML < 50.0 && pending.T_infer <= 20.0 && pending.T_eval <= 1.0,
      });

      if (pending.triggered) {
        setLastHmlMs(record.HML);
      } else {
        setLastHmlMs(null);
      }
    });

    return () => cancelAnimationFrame(rafId);
  }, [renderSeq]);

  const isHazardActive = recourse.triggered;

  // Play soft chime ONCE on state transitions (hazard activation or safe recovery)
  useEffect(() => {
    const wasHazard = prevChimeHazardRef.current;
    prevChimeHazardRef.current = isHazardActive;

    if (!hasStarted || isMuted) return;

    if (!wasHazard && isHazardActive) {
      playSoftChime(audioCtxRef.current, "hazard");
    } else if (wasHazard && !isHazardActive) {
      playSoftChime(audioCtxRef.current, "safe");
    }
  }, [isHazardActive, hasStarted, isMuted]);

  // Cleanup AudioContext on unmount
  useEffect(() => {
    const ref = audioCtxRef;
    return () => {
      if (ref.current && ref.current.state !== "closed") {
        void ref.current.close();
      }
    };
  }, []);

  // Expose local HML log buffer and injector hook for automated Sprint 4 benchmarking
  useEffect(() => {
    if (typeof window === "undefined") return;
    clearChimeEvents();
    window.__HML_LOGS__ = getHmlLogs();
    window.__HML_CLEAR__ = () => {
      clearHmlLogs();
      clearChimeEvents();
    };
    window.__HML_SUMMARY__ = () => computeHmlSummary(getHmlLogs());
    window.__TERRACORTEX_INJECT__ = (raw: unknown) => {
      ingestPayload(raw as string | RawTelemetryPayload);
    };
    return () => {
      delete window.__TERRACORTEX_INJECT__;
    };
  }, [ingestPayload]);

  // 100% Offline-First Local MQTT/WebSocket Subscription (no external cloud fallback)
  useEffect(() => {
    let client: MqttClient | null = null;
    let cancelled = false;

    const wsUrl =
      process.env.NEXT_PUBLIC_MQTT_WS_URL || "ws://localhost:9001";

    import("mqtt").then((mqttModule) => {
      if (cancelled) return;
      const mqtt = mqttModule.default || mqttModule;

      client = mqtt.connect(wsUrl, {
        reconnectPeriod: 2000,
        connectTimeout: 3000,
        clean: true,
      });

      client.on("connect", () => {
        if (cancelled) return;
        setBrokerStatus("connected");
        client?.subscribe("terracortex/dashboard");
      });

      client.on("reconnect", () => {
        if (!cancelled) setBrokerStatus("reconnecting");
      });

      client.on("offline", () => {
        if (!cancelled) setBrokerStatus("standby");
      });

      client.on("close", () => {
        if (!cancelled) setBrokerStatus("standby");
      });

      client.on("error", () => {
        if (!cancelled) setBrokerStatus("standby");
      });

      client.on("message", (_topic: string, message: Buffer) => {
        ingestPayload(message.toString());
      });
    });

    return () => {
      cancelled = true;
      if (client) {
        client.end(true);
      }
    };
  }, [ingestPayload]);

  let rpmStatus: "ok" | "warn" | "overload" =
    isHazardActive || telemetry.isAnomalyHint || telemetry.cmsiScore >= 85
      ? "overload"
      : telemetry.cmsiScore >= 70
      ? "warn"
      : "ok";
  let displayAdvisory = telemetry.agentDirective || telemetry.advisory;

  if (
    isHazardActive &&
    recourse.targetBucketAngleDeg !== null &&
    recourse.targetEngineRpm !== null
  ) {
    displayAdvisory = `Align bucket to ${recourse.targetBucketAngleDeg.toFixed(
      1
    )}° (${
      recourse.deltaBucketAngleDeg >= 0 ? "+" : ""
    }${recourse.deltaBucketAngleDeg.toFixed(1)}°) and set throttle to ${
      recourse.targetEngineRpm
    } RPM (predicted ${recourse.predictedPressureBar} bar).`;
  } else if (telemetry.oilTemp >= 70) {
    rpmStatus = "overload";
    if (telemetry.oilTemp >= 90) {
      displayAdvisory =
        "CRITICAL THERMAL SHUTDOWN: Oil temperature > 90°C! Shut down machine immediately!";
    } else {
      displayAdvisory =
        "WORK STOPPAGE: Oil temperature >= 70°C! Execute cooling cycle.";
    }
  } else if (telemetry.oilTemp > 65 && rpmStatus !== "overload") {
    rpmStatus = "warn";
    displayAdvisory = "CAUTION: Elevated oil temperature (> 65°C).";
  }

  const pingStatus: "ok" | "warn" = latencyMs > 100 ? "warn" : "ok";

  const handleSimulateHazard = () => {
    getOrCreateAudioContext(audioCtxRef);
    setHasStarted(true);
    ingestPayload({
      excavator_id: telemetry.unitId,
      scenario_id: "manual_hazard_38_5",
      timestamp: Date.now(),
      p_hyd: 38.5,
      theta_boom: 42.0,
      theta_arm: 68.0,
      theta_bkt: 72.0,
      rpm: 1880,
      soil_resistance: 0.92,
      oil_temp: 76.5,
      terrain_inclination: 12.0,
      cortex_inference: {
        soil_strata: "HARD_ROCK",
        is_anomaly: true,
        cmsi_score: 88,
        cavitation_hz: 120,
      },
    });
  };

  const handleResetNominal = () => {
    getOrCreateAudioContext(audioCtxRef);
    setHasStarted(true);
    ingestPayload({
      excavator_id: telemetry.unitId,
      scenario_id: "manual_nominal_21_5",
      timestamp: Date.now(),
      p_hyd: 21.5,
      theta_boom: 32.0,
      theta_arm: 58.0,
      theta_bkt: 42.0,
      rpm: 1520,
      soil_resistance: 0.3,
      oil_temp: 55.0,
      terrain_inclination: 4.0,
      cortex_inference: {
        soil_strata: "NORMAL_SOFT",
        is_anomaly: false,
        cmsi_score: 45,
        cavitation_hz: 20,
      },
    });
  };

  return (
    <>
      {!hasStarted && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 backdrop-blur-sm text-white cursor-pointer"
          onClick={() => {
            getOrCreateAudioContext(audioCtxRef);
            setHasStarted(true);
          }}
        >
          <div className="text-center bg-slate-800 p-8 rounded-2xl shadow-2xl border border-slate-700">
            <h1 className="text-4xl font-bold mb-4 text-emerald-400">
              TERRACORTEX READY
            </h1>
            <p className="text-xl animate-pulse text-slate-300">
              Tap anywhere to start in-cab monitoring
            </p>
          </div>
        </div>
      )}

      <main className="h-screen w-screen overflow-hidden bg-slate-100 p-3 font-sans select-none max-w-[1280px] mx-auto flex flex-col">
        <div className="shrink-0">
          <Header
            status={pingStatus}
            latency={latencyMs}
            unitId={telemetry.unitId}
            cmsi={telemetry.cmsiScore}
            oilTemp={telemetry.oilTemp}
            rigDispatched={
              telemetry.rigDispatched ||
              telemetry.cmsiScore >= 85 ||
              telemetry.oilTemp >= 90
            }
            inferenceMs={recourse.inferenceMs}
            hmlMs={lastHmlMs}
            brokerStatus={brokerStatus}
            isHazardActive={isHazardActive}
            onSimulateHazard={handleSimulateHazard}
            onResetNominal={handleResetNominal}
          />
        </div>

        <div className="flex flex-col gap-3.5 flex-1 min-h-0">
          <div className="flex flex-row gap-3.5 flex-1 min-h-0">
            {/* Left Column */}
            <div className="flex-[1.2] flex flex-col gap-3.5 min-h-0">
              <div className="flex-[1.2] min-h-0">
                <StatusCard
                  strata={telemetry.soilStrata}
                  cmsi={telemetry.cmsiScore}
                  isHazardActive={isHazardActive}
                  targetRpm={recourse.targetEngineRpm}
                  targetBucketAngle={recourse.targetBucketAngleDeg}
                  inferenceMs={recourse.inferenceMs}
                />
              </div>
              <div className="flex-[1] min-h-0">
                <HydraulicPressureChart
                  pressure={telemetry.pHyd}
                  cavitationFreq={telemetry.cavitationFreq}
                />
              </div>
            </div>

            {/* Right Column */}
            <div className="flex-[1] flex flex-col gap-3.5 min-h-0 pt-1">
              <div className="flex-1 min-h-0 flex flex-col justify-center">
                <BucketAngleGauge
                  angle={telemetry.thetaBkt}
                  targetAngle={recourse.targetBucketAngleDeg}
                  isHazardActive={isHazardActive}
                />
              </div>
              <div className="shrink-0">
                <EngineRpmAlert
                  rpm={telemetry.rpm}
                  targetRpm={recourse.targetEngineRpm}
                  deltaRpm={recourse.deltaEngineRpm}
                  status={rpmStatus}
                  pressure={telemetry.pHyd}
                  advisory={displayAdvisory}
                  agentDirective={telemetry.agentDirective}
                  cmsiScore={telemetry.cmsiScore}
                  oilTemp={telemetry.oilTemp}
                  rigDispatched={
                    telemetry.rigDispatched ||
                    telemetry.cmsiScore >= 85 ||
                    telemetry.oilTemp >= 90
                  }
                />
              </div>
            </div>
          </div>

          <div className="shrink-0 pb-1">
            <MuteButton
              isMuted={isMuted}
              onToggle={() => setIsMuted((prev) => !prev)}
            />
          </div>
        </div>
      </main>
    </>
  );
}
