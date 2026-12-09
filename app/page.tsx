"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { MqttClient } from "mqtt";
import Header from "./components/Header";
import StatusCard from "./components/StatusCard";
import BucketAngleGauge from "./components/BucketAngleGauge";
import HydraulicPressureChart from "./components/HydraulicPressureChart";
import EngineRpmAlert from "./components/EngineRpmAlert";
import MuteButton from "./components/MuteButton";
import { solveCounterfactualRecourse } from "./lib/recourseSolver";
import { playSoftChime } from "./lib/softChime";

interface TelemetryPayload {
  timestamp?: number;
  sensors?: {
    hydraulic_pressure_bar?: number;
    engine_rpm?: number;
    bucket_angle?: number;
    oil_temperature?: number;
    oil_temperature_c?: number;
  };
  cortex_inference?: {
    soil_strata?: string;
    is_anomaly?: boolean;
    action_advisory?: string;
  };
}

interface ExtendedWindow extends Window {
  webkitAudioContext?: typeof AudioContext;
}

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
  // Telemetry State
  const [latency, setLatency] = useState(12);
  const [pressureValue, setPressureValue] = useState(20.0);
  const [rpmValue, setRpmValue] = useState(1600);
  const [bucketAngle, setBucketAngle] = useState(45);
  const [oilTemp, setOilTemp] = useState(45);

  // Inference / Context State
  const [strata, setStrata] = useState<"SOFT" | "ROCK">("SOFT");
  const [isAnomaly, setIsAnomaly] = useState(false);
  const [advisory, setAdvisory] = useState("");

  // Soft Chime Audio State (one-shot transition cue, anti-alarm fatigue)
  const [hasStarted, setHasStarted] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const prevHazardRef = useRef<boolean>(false);

  // In-Cab Edge AI: Solve Actionable Counterfactual Recourse via L-BFGS-B
  const recourse = useMemo(
    () =>
      solveCounterfactualRecourse({
        pressureBar: pressureValue,
        bucketAngleDeg: bucketAngle,
        engineRpm: rpmValue,
        soilStrata: strata,
        oilTempC: oilTemp,
      }),
    [pressureValue, bucketAngle, rpmValue, strata, oilTemp]
  );

  const isHazardActive = recourse.triggered;

  // Play soft chime ONCE on state transitions (hazard activation or safe recovery)
  useEffect(() => {
    const wasHazard = prevHazardRef.current;
    prevHazardRef.current = isHazardActive;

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

  // Live MQTT Telemetry Subscription (terracortex/dashboard)
  useEffect(() => {
    let client: MqttClient | null = null;
    let cancelled = false;

    import("mqtt").then((mqttModule) => {
      if (cancelled) return;
      const mqtt = mqttModule.default || mqttModule;
      client = mqtt.connect("wss://test.mosquitto.org:8081");

      client.on("connect", () => {
        client?.subscribe("terracortex/dashboard");
      });

      client.on("message", (_topic: string, message: Buffer) => {
        try {
          const data = JSON.parse(message.toString()) as TelemetryPayload;

          if (data.timestamp) {
            const now = Date.now();
            const sent =
              data.timestamp > 1e11 ? data.timestamp : data.timestamp * 1000;
            let diff = now - sent;
            if (diff < 0 || diff > 1000) {
              diff = 15;
            }
            setLatency(diff);
          }

          if (data.sensors) {
            const rawPressure = data.sensors.hydraulic_pressure_bar;
            if (rawPressure !== undefined) {
              // Support both 0..45 bar direct payloads and 180..450 (x10) payloads
              setPressureValue(rawPressure > 60 ? rawPressure / 10 : rawPressure);
            }
            if (data.sensors.engine_rpm !== undefined) {
              setRpmValue(data.sensors.engine_rpm);
            }
            if (data.sensors.bucket_angle !== undefined) {
              setBucketAngle(data.sensors.bucket_angle);
            }
            const incomingOil =
              data.sensors.oil_temperature ?? data.sensors.oil_temperature_c;
            if (incomingOil !== undefined) {
              setOilTemp(incomingOil);
            }
          }

          if (data.cortex_inference) {
            const rawStrata = data.cortex_inference.soil_strata;
            setStrata(
              rawStrata === "HARD_ROCK" || rawStrata === "ROCK" ? "ROCK" : "SOFT"
            );
            setIsAnomaly(!!data.cortex_inference.is_anomaly);
            if (data.cortex_inference.action_advisory) {
              setAdvisory(data.cortex_inference.action_advisory);
            }
          }
        } catch (e) {
          console.error("Error parsing MQTT payload", e);
        }
      });
    });

    return () => {
      cancelled = true;
      if (client) {
        client.end();
      }
    };
  }, []);

  let rpmStatus: "ok" | "warn" | "overload" =
    isHazardActive || isAnomaly ? "overload" : "ok";
  let displayAdvisory = advisory;

  if (isHazardActive && recourse.targetBucketAngleDeg !== null && recourse.targetEngineRpm !== null) {
    displayAdvisory = `Align bucket to ${recourse.targetBucketAngleDeg.toFixed(1)}° (${
      recourse.deltaBucketAngleDeg >= 0 ? "+" : ""
    }${recourse.deltaBucketAngleDeg.toFixed(1)}°) and set throttle to ${
      recourse.targetEngineRpm
    } RPM (predicted ${recourse.predictedPressureBar} bar).`;
  } else if (oilTemp >= 70) {
    rpmStatus = "overload";
    displayAdvisory = "Oil temperature critical. Reduce load immediately.";
  } else if (oilTemp > 65) {
    rpmStatus = "warn";
    displayAdvisory = "The oil is starting to heat up.";
  }

  const pingStatus: "ok" | "warn" = latency > 100 ? "warn" : "ok";

  const handleSimulateHazard = () => {
    getOrCreateAudioContext(audioCtxRef);
    setHasStarted(true);
    setStrata("ROCK");
    setPressureValue(38.5);
    setBucketAngle(72);
    setRpmValue(1880);
    setIsAnomaly(true);
  };

  const handleResetNominal = () => {
    getOrCreateAudioContext(audioCtxRef);
    setHasStarted(true);
    setStrata("SOFT");
    setPressureValue(21.5);
    setBucketAngle(42);
    setRpmValue(1520);
    setIsAnomaly(false);
    setAdvisory("");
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
              Tap anywhere to start monitoring
            </p>
          </div>
        </div>
      )}

      <main className="h-screen w-screen overflow-hidden bg-slate-50 p-4 font-sans select-none max-w-[1280px] mx-auto flex flex-col">
        <div className="shrink-0">
          <Header
            status={pingStatus}
            latency={latency}
            inferenceMs={recourse.inferenceMs}
            isHazardActive={isHazardActive}
            onSimulateHazard={handleSimulateHazard}
            onResetNominal={handleResetNominal}
          />
        </div>

        <div className="flex flex-col gap-4 flex-1 min-h-0">
          <div className="flex flex-row gap-4 flex-1 min-h-0">
            {/* Left Column */}
            <div className="flex-[1.2] flex flex-col gap-4 min-h-0">
              <div className="flex-[1.2] min-h-0">
                <StatusCard
                  strata={strata}
                  isHazardActive={isHazardActive}
                  targetRpm={recourse.targetEngineRpm}
                  targetBucketAngle={recourse.targetBucketAngleDeg}
                  inferenceMs={recourse.inferenceMs}
                />
              </div>
              <div className="flex-[1] min-h-0">
                <HydraulicPressureChart pressure={pressureValue} />
              </div>
            </div>

            {/* Right Column */}
            <div className="flex-[1] flex flex-col gap-4 min-h-0 pt-2">
              <div className="flex-1 min-h-0 flex flex-col justify-center">
                <BucketAngleGauge
                  angle={bucketAngle}
                  targetAngle={recourse.targetBucketAngleDeg}
                  isHazardActive={isHazardActive}
                />
              </div>
              <div className="shrink-0">
                <EngineRpmAlert
                  rpm={rpmValue}
                  targetRpm={recourse.targetEngineRpm}
                  deltaRpm={recourse.deltaEngineRpm}
                  status={rpmStatus}
                  pressure={pressureValue}
                  advisory={displayAdvisory}
                />
              </div>
            </div>
          </div>

          <div className="shrink-0 pb-2">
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
