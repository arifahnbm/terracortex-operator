interface EngineRpmAlertProps {
  rpm: number;
  targetRpm?: number | null;
  deltaRpm?: number;
  status: "ok" | "warn" | "overload";
  pressure: number;
  advisory?: string;
  agentDirective?: string;
  cmsiScore?: number;
  oilTemp?: number;
  rigDispatched?: boolean;
}

export default function EngineRpmAlert({
  rpm,
  targetRpm = null,
  deltaRpm = 0,
  status,
  pressure,
  advisory,
  agentDirective,
  cmsiScore = 45,
  oilTemp = 55,
  rigDispatched = false,
}: EngineRpmAlertProps) {
  const isOverload = status === "overload" || cmsiScore >= 85 || oilTemp >= 70;
  const isCriticalThermal = oilTemp >= 90;
  const hasTarget = targetRpm !== null && isOverload;

  // Calculate percentage for the indicator line (0..2000 RPM mapped to 0..100%)
  const indicatorPos = Math.min(100, Math.max(0, (rpm / 2000) * 100));
  const targetPos =
    hasTarget && targetRpm !== null
      ? Math.min(100, Math.max(0, (targetRpm / 2000) * 100))
      : null;

  const directiveText =
    advisory ||
    agentDirective ||
    (isCriticalThermal
      ? "CRITICAL THERMAL SHUTDOWN: Oil temperature > 90°C! Shut down hydraulic pump immediately for safety!"
      : isOverload
      ? "Align bucket needle to green Target Ghost Needle and adjust throttle to Target RPM."
      : status === "warn"
      ? "Check engine metrics and avoid prolonged relief valve stall."
      : "Maintain current penetration angle and RPM. Ground conditions nominal.");

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
        <h2 className="text-xl font-bold text-gray-900">
          Engine RPM: {Math.round(rpm)} RPM
        </h2>
        {hasTarget && targetRpm !== null ? (
          <span
            data-testid="rpm-target-badge"
            className="px-3 py-1 rounded-lg text-sm font-extrabold bg-emerald-950 text-[#00E676] border border-[#00E676]/60 shadow-sm"
          >
            Target: {Math.round(targetRpm)} RPM ({deltaRpm >= 0 ? "+" : ""}
            {Math.round(deltaRpm)})
          </span>
        ) : (
          <span className="text-xs font-semibold text-gray-500 uppercase">
            Safe: 1200–2000 RPM ({pressure.toFixed(1)} bar)
          </span>
        )}
      </div>

      {/* RPM Bar */}
      <div className="relative mb-5">
        <div className="flex h-3 w-full rounded-full overflow-hidden bg-gray-200">
          <div className="w-[60%] bg-gray-400"></div>
          <div className="w-[40%] bg-green-500"></div>
        </div>

        {/* Target RPM Ghost Marker (#00E676) */}
        {targetPos !== null && (
          <div
            data-testid="rpm-target-marker"
            className="absolute top-[-10px] bottom-[-10px] w-[4px] rounded-full bg-[#00E676] shadow-[0_0_8px_#00E676] z-20 transition-all duration-150"
            style={{ left: `${targetPos}%` }}
            title={`Target: ${targetRpm} RPM`}
          />
        )}

        {/* Current RPM Indicator */}
        <div
          className="absolute top-[-8px] bottom-[-8px] w-[3px] bg-gray-950 shadow-xs z-10 transition-all duration-150"
          style={{ left: `${indicatorPos}%` }}
        ></div>

        {/* Labels */}
        <div className="flex justify-between mt-1.5 text-xs font-bold text-gray-600">
          <div>
            0<br />
            RPM
          </div>
          <div>
            1200
            <br />
            MIN
          </div>
          <div>
            1600
            <br />
            NOM
          </div>
          <div>
            2000
            <br />
            MAX
          </div>
        </div>
      </div>

      {/* Prescriptive / Agent Directive Box */}
      <div
        className={`rounded-xl p-4 flex gap-3.5 shadow-md transition-all duration-300 border ${
          isCriticalThermal
            ? "bg-rose-100 border-rose-400 ring-2 ring-rose-500/50"
            : isOverload
            ? "bg-red-50 border-red-300 ring-1 ring-red-400/40"
            : status === "warn"
            ? "bg-orange-50 border-orange-200"
            : "bg-white border-gray-300"
        }`}
      >
        <div className="shrink-0 mt-0.5">
          {isOverload ? (
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={
                isCriticalThermal ? "text-red-700 animate-bounce" : "text-red-600"
              }
            >
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
              <line x1="12" y1="9" x2="12" y2="13"></line>
              <line x1="12" y1="17" x2="12.01" y2="17"></line>
            </svg>
          ) : status === "warn" ? (
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-orange-500"
            >
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
              <line x1="12" y1="9" x2="12" y2="13"></line>
              <line x1="12" y1="17" x2="12.01" y2="17"></line>
            </svg>
          ) : (
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-emerald-500"
            >
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
              <polyline points="22 4 12 14.01 9 11.01"></polyline>
            </svg>
          )}
        </div>

        <div className="flex flex-col flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2 mb-1">
            <h3
              className={`font-black text-xs uppercase tracking-wide flex items-center gap-1.5 ${
                isCriticalThermal
                  ? "text-red-900"
                  : isOverload
                  ? "text-red-800"
                  : status === "warn"
                  ? "text-orange-800"
                  : "text-slate-800"
              }`}
            >
              <span>
                {hasTarget
                  ? "PRESCRIPTIVE RECOURSE ACTIVE"
                  : "TERRACORTEX EDGE GUIDANCE"}
              </span>
              {isOverload && (
                <span className="w-2 h-2 rounded-full bg-red-600 animate-ping"></span>
              )}
            </h3>

            {rigDispatched && (
              <span className="text-[10px] bg-blue-600 text-white font-bold px-2 py-0.5 rounded-full uppercase tracking-wider shrink-0">
                RIG DISPATCHED
              </span>
            )}
          </div>

          <p
            className={`text-sm font-semibold leading-snug ${
              isCriticalThermal
                ? "text-red-950 font-bold"
                : isOverload
                ? "text-red-900"
                : status === "warn"
                ? "text-orange-900"
                : "text-slate-700"
            }`}
          >
            {directiveText}
          </p>
        </div>
      </div>
    </div>
  );
}
