interface StatusCardProps {
  strata: "SOFT" | "ROCK";
  targetRpm?: number | null;
  targetBucketAngle?: number | null;
  inferenceMs?: number;
  isHazardActive?: boolean;
}

export default function StatusCard({
  strata = "ROCK",
  targetRpm = null,
  targetBucketAngle = null,
  inferenceMs = 0,
  isHazardActive = false,
}: StatusCardProps) {
  const isSoft = strata === "SOFT" && !isHazardActive;

  const glowColor = isSoft ? "from-green-500" : "from-red-500";
  const centerColor = isSoft ? "#16a34a" : "#ef4444";
  const ringColor = isSoft ? "ring-green-600/30" : "ring-red-600/30";
  const shadowColor = isSoft
    ? "shadow-[0_8px_30px_rgba(34,197,94,0.25)]"
    : "shadow-[0_8px_30px_rgba(239,68,68,0.25)]";

  const titleText = isHazardActive
    ? "HAZARD/\nRECOURSE"
    : strata === "SOFT"
    ? "SOFT GROUND"
    : "ROCK/\nOVERLOAD";

  return (
    <div
      className={`relative rounded-xl border border-gray-300 bg-white p-6 overflow-hidden ${shadowColor} ring-1 ${ringColor} w-full h-full flex flex-col justify-center`}
    >
      {/* Glow effect */}
      <div
        className={`absolute top-0 left-0 right-0 h-4 bg-gradient-to-b ${glowColor} to-transparent opacity-80`}
      ></div>
      <div
        className={`absolute top-0 bottom-0 left-0 w-4 bg-gradient-to-r ${glowColor} to-transparent opacity-80`}
      ></div>
      <div
        className={`absolute top-0 bottom-0 right-0 w-4 bg-gradient-to-l ${glowColor} to-transparent opacity-80`}
      ></div>
      <div
        className={`absolute bottom-0 left-0 right-0 h-4 bg-gradient-to-t ${glowColor} to-transparent opacity-80`}
      ></div>

      <div className="flex flex-row items-center justify-between w-full relative z-10 px-4">
        <div className="relative w-36 h-36 xl:w-48 xl:h-48 shrink-0 flex items-center justify-center">
          <svg viewBox="0 0 200 200" className="w-full h-full drop-shadow-2xl">
            <path
              d="M 30,120 C 10,80 50,20 100,10 C 160,0 190,60 180,120 C 170,180 120,200 60,180 C 20,160 40,140 30,120 Z"
              fill="#9ca3af"
            />
            <path
              d="M 40,120 C 25,85 55,30 100,20 C 150,10 175,65 165,120 C 155,170 115,185 65,170 C 35,155 50,140 40,120 Z"
              fill="#e5e7eb"
            />
            <path
              d="M 55,120 C 45,95 65,50 100,45 C 130,40 150,85 140,120 C 130,155 100,165 70,155 C 50,145 60,135 55,120 Z"
              fill={centerColor}
              className="transition-colors duration-500"
            />
          </svg>
        </div>

        <div className="flex flex-col ml-6">
          <h2 className="text-2xl font-bold text-gray-700 mb-1">Status:</h2>
          <h1 className="text-3xl xl:text-4xl font-black text-gray-900 leading-tight whitespace-pre-line">
            {titleText}
          </h1>

          {isHazardActive && targetRpm !== null && targetBucketAngle !== null && (
            <div className="mt-3 inline-flex flex-wrap items-center gap-2 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-[#00E676] border border-[#00E676]/40">
              <span>Target: {Math.round(targetRpm)} RPM</span>
              <span className="text-slate-400">•</span>
              <span>Bucket: {targetBucketAngle.toFixed(1)}°</span>
              <span className="text-slate-400">•</span>
              <span className="text-slate-200">
                L-BFGS-B {inferenceMs.toFixed(2)} ms
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
