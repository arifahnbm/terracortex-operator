interface HeaderProps {
  status?: "ok" | "warn";
  latency?: number;
  unitId?: string;
  cmsi?: number;
  oilTemp?: number;
  rigDispatched?: boolean;
  inferenceMs?: number;
  hmlMs?: number | null;
  brokerStatus?: "connected" | "reconnecting" | "standby";
  isHazardActive?: boolean;
  onSimulateHazard?: () => void;
  onResetNominal?: () => void;
}

export default function Header({
  status = "ok",
  latency = 50,
  unitId = "XCMG-EX-04",
  cmsi = 45,
  oilTemp = 55,
  rigDispatched = false,
  inferenceMs = 0,
  hmlMs = null,
  brokerStatus = "standby",
  isHazardActive = false,
  onSimulateHazard,
  onResetNominal,
}: HeaderProps) {
  const isWarn = status === "warn";
  const colorClass = isWarn
    ? "bg-red-600 shadow-[0_0_8px_#dc2626]"
    : "bg-green-500 shadow-[0_0_8px_#22c55e]";
  const textClass = isWarn ? "WARN" : "OK";

  const isCmsiCritical = cmsi >= 85;
  const isCmsiWarning = cmsi >= 70 && !isCmsiCritical;
  const cmsiBadgeColor = isCmsiCritical
    ? "bg-red-100 text-red-800 border-red-300 ring-1 ring-red-400 animate-pulse"
    : isCmsiWarning
    ? "bg-amber-100 text-amber-900 border-amber-300"
    : "bg-emerald-100 text-emerald-800 border-emerald-300";

  const isOilOverheat = oilTemp >= 90;
  const isOilWarm = oilTemp >= 70 && !isOilOverheat;
  const oilBadgeColor = isOilOverheat
    ? "bg-red-600 text-white border-red-700 animate-bounce font-black"
    : isOilWarm
    ? "bg-orange-100 text-orange-900 border-orange-300"
    : "bg-slate-100 text-slate-800 border-slate-300";

  return (
    <div className="flex flex-wrap justify-between items-center w-full py-2.5 px-3 bg-white/90 backdrop-blur-sm rounded-xl border border-slate-200 shadow-xs text-sm font-bold text-gray-800 gap-2 mb-1">
      {/* Unit ID & Benchmark Quick Controls */}
      <div className="flex items-center gap-2.5 flex-wrap">
        <div className="flex items-center gap-1.5">
          <span className="text-xs uppercase tracking-wider text-slate-400 font-semibold">
            UNIT:
          </span>
          <span className="font-mono text-base font-black text-slate-900">
            {unitId}
          </span>
        </div>

        {onSimulateHazard && onResetNominal && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onSimulateHazard}
              className="px-2 py-0.5 rounded-md text-xs font-semibold bg-red-100 hover:bg-red-200 text-red-800 border border-red-300 transition-colors cursor-pointer"
            >
              Simulasi Anomali (38.5 bar)
            </button>
            <button
              type="button"
              onClick={onResetNominal}
              className="px-2 py-0.5 rounded-md text-xs font-semibold bg-emerald-100 hover:bg-emerald-200 text-emerald-800 border border-emerald-300 transition-colors cursor-pointer"
            >
              Reset Nominal
            </button>
          </div>
        )}
      </div>

      {/* Center Operational Intelligence Indicators */}
      <div className="flex items-center gap-2 flex-wrap">
        {/* CMSI Score Pill */}
        <div
          className={
            "flex items-center gap-1.5 px-3 py-1 rounded-lg border text-xs font-bold transition-all " +
            cmsiBadgeColor
          }
        >
          <span className="text-[10px] uppercase tracking-wider opacity-75 font-medium">
            CMSI:
          </span>
          <span className="font-mono text-sm font-black">{cmsi}</span>
          <span className="text-[10px] uppercase font-bold">
            {isCmsiCritical ? "CRITICAL" : isCmsiWarning ? "WARN" : "NOMINAL"}
          </span>
        </div>

        {/* Oil Temp Pill */}
        <div
          className={
            "flex items-center gap-1.5 px-3 py-1 rounded-lg border text-xs font-bold transition-all " +
            oilBadgeColor
          }
        >
          <span className="text-[10px] uppercase tracking-wider opacity-75 font-medium">
            OIL:
          </span>
          <span className="font-mono text-sm font-black">{oilTemp}°C</span>
          {isOilOverheat && (
            <span className="text-[10px] uppercase font-black tracking-wide">
              OVERHEAT!
            </span>
          )}
        </div>

        {/* Mobile Rig Dispatch Badge */}
        {rigDispatched && (
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border bg-blue-100 text-blue-900 border-blue-300 text-xs font-bold animate-pulse shadow-xs">
            <span>RIG DISPATCHED</span>
          </div>
        )}
      </div>

      {/* Edge AI Inference & Latency */}
      <div className="flex items-center gap-3 font-mono text-xs text-slate-600">
        {isHazardActive && (
          <span className="px-2 py-0.5 rounded bg-slate-900 text-[#00E676] font-bold">
            L-BFGS-B {inferenceMs.toFixed(2)} ms
            {hmlMs !== null ? ` · HML ${hmlMs.toFixed(2)} ms` : ""}
          </span>
        )}
        <span
          className={`px-2 py-0.5 rounded border text-[11px] font-bold ${
            brokerStatus === "connected"
              ? "bg-emerald-50 text-emerald-700 border-emerald-300"
              : brokerStatus === "reconnecting"
              ? "bg-amber-50 text-amber-700 border-amber-300"
              : "bg-slate-100 text-slate-600 border-slate-300"
          }`}
        >
          {brokerStatus === "connected"
            ? "LOCAL WS ON"
            : brokerStatus === "reconnecting"
            ? "LOCAL WS RETRY"
            : "LOCAL STANDBY"}
        </span>
        <div className="flex items-center gap-2">
          <div className={"w-2.5 h-2.5 rounded-full " + colorClass}></div>
          <span>
            EDGE {latency}ms {textClass}
          </span>
        </div>
      </div>
    </div>
  );
}
