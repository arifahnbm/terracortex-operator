interface HeaderProps {
  status: "ok" | "warn";
  latency: number;
  inferenceMs?: number;
  isHazardActive?: boolean;
  onSimulateHazard?: () => void;
  onResetNominal?: () => void;
}

export default function Header({
  status = "ok",
  latency = 50,
  inferenceMs = 0,
  isHazardActive = false,
  onSimulateHazard,
  onResetNominal,
}: HeaderProps) {
  const isWarn = status === "warn";
  const colorClass = isWarn
    ? "bg-red-600 shadow-[0_0_8px_#dc2626]"
    : "bg-green-500 shadow-[0_0_8px_#22c55e]";
  const textClass = isWarn ? "WARN" : "OK";

  return (
    <div className="flex flex-wrap justify-between items-center w-full py-3 text-sm font-bold text-gray-800 gap-2">
      <div className="flex items-center gap-3">
        <span>XCMG-XE215 #01</span>
        {onSimulateHazard && onResetNominal && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onSimulateHazard}
              className="px-2.5 py-1 rounded-md text-xs font-semibold bg-red-100 hover:bg-red-200 text-red-800 border border-red-300 transition-colors cursor-pointer"
            >
              Simulasi Anomali (38.5 bar)
            </button>
            <button
              type="button"
              onClick={onResetNominal}
              className="px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-100 hover:bg-emerald-200 text-emerald-800 border border-emerald-300 transition-colors cursor-pointer"
            >
              Reset Nominal
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center gap-3">
        {isHazardActive && (
          <span className="px-2 py-0.5 rounded bg-slate-900 text-[#00E676] text-xs font-mono">
            L-BFGS-B {inferenceMs.toFixed(2)} ms
          </span>
        )}
        <div className="flex items-center gap-2">
          <div className={`w-3 h-3 rounded-full ${colorClass}`}></div>
          <span>
            EDGE {latency}ms {textClass}
          </span>
        </div>
      </div>
    </div>
  );
}
