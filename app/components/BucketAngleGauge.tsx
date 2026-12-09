"use client";

import { useEffect, useRef, useState } from "react";

interface BucketAngleGaugeProps {
  angle: number;
  targetAngle?: number | null;
  isHazardActive?: boolean;
}

export default function BucketAngleGauge({
  angle = 45,
  targetAngle = null,
  isHazardActive = false,
}: BucketAngleGaugeProps) {
  // Smooth 60fps requestAnimationFrame interpolation for current needle
  const [renderedAngle, setRenderedAngle] = useState(angle);
  const currentRef = useRef(angle);
  const targetRef = useRef(angle);

  useEffect(() => {
    targetRef.current = angle;
    let rafId = 0;

    const animate = () => {
      const diff = targetRef.current - currentRef.current;
      if (Math.abs(diff) < 0.05) {
        currentRef.current = targetRef.current;
        setRenderedAngle(targetRef.current);
        return;
      }
      currentRef.current += diff * 0.28;
      setRenderedAngle(currentRef.current);
      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafId);
  }, [angle]);

  // Convert bucket angle (0..100 deg) to dial polar angle (180..0 deg)
  const valueToAngle = (val: number) => {
    return 180 - (Math.max(0, Math.min(100, val)) / 100) * 180;
  };

  const polarToCartesian = (
    centerX: number,
    centerY: number,
    radius: number,
    angleInDegrees: number
  ) => {
    const angleInRadians = (angleInDegrees * Math.PI) / 180.0;
    return {
      x: Number((centerX + radius * Math.cos(angleInRadians)).toFixed(2)),
      y: Number((centerY - radius * Math.sin(angleInRadians)).toFixed(2)),
    };
  };

  const ticks = [];
  for (let i = 0; i <= 100; i += 2) {
    const isMajor = i % 10 === 0;
    const isMedium = i % 5 === 0 && !isMajor;

    const deg = valueToAngle(i);
    const outerRadius = 85;
    const innerRadius = isMajor ? 70 : isMedium ? 75 : 80;

    const p1 = polarToCartesian(150, 150, innerRadius, deg);
    const p2 = polarToCartesian(150, 150, outerRadius, deg);

    // Highlight [10, 80] deg KFC valid actuator bounds
    let color = "#22c55e";
    if (i < 10 || i > 80) color = "#ef4444";
    else if (i <= 20) color = "#f97316";

    ticks.push(
      <line
        key={i}
        x1={p1.x}
        y1={p1.y}
        x2={p2.x}
        y2={p2.y}
        stroke={color}
        strokeWidth={isMajor ? 3 : 2}
        strokeLinecap="round"
      />
    );
  }

  const labels = [];
  for (let i = 0; i <= 100; i += 10) {
    const deg = valueToAngle(i);
    const p = polarToCartesian(150, 150, 105, deg);
    const rotation = Number((90 - deg).toFixed(2));

    labels.push(
      <g
        key={`label-${i}`}
        transform={`translate(${p.x}, ${p.y}) rotate(${rotation})`}
      >
        <text
          x="0"
          y="0"
          textAnchor="middle"
          alignmentBaseline="middle"
          fill="#111827"
          fontSize="12"
          fontWeight="bold"
        >
          {i}
        </text>
      </g>
    );
  }

  const currentDialDeg = valueToAngle(renderedAngle);
  const currentCssRotation = Number((90 - currentDialDeg).toFixed(2));

  const showGhost = isHazardActive && targetAngle !== null;
  const ghostDialDeg =
    showGhost && targetAngle !== null
      ? valueToAngle(targetAngle)
      : currentDialDeg;
  const ghostCssRotation = Number((90 - ghostDialDeg).toFixed(2));
  const deltaAngle =
    showGhost && targetAngle !== null ? (targetAngle - angle).toFixed(1) : null;

  return (
    <div className="flex flex-col w-full h-full">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-xl font-bold text-gray-900 tracking-wide">
          Bucket Angle &amp; Target Ghost Needle
        </h2>
        {showGhost && targetAngle !== null ? (
          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-950 text-[#00E676] border border-[#00E676]/60 shadow-sm">
            Target: {targetAngle.toFixed(1)}° (
            {Number(deltaAngle) >= 0 ? "+" : ""}
            {deltaAngle}°)
          </span>
        ) : (
          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-200 text-slate-600">
            Nominal (Ghost Dormant)
          </span>
        )}
      </div>

      <div className="relative flex-1 flex items-center justify-center">
        <svg
          viewBox="0 0 300 200"
          className="w-full max-w-[320px] overflow-visible drop-shadow-xl"
        >
          <defs>
            <linearGradient
              id="gaugeGradient"
              x1="0%"
              y1="0%"
              x2="100%"
              y2="0%"
            >
              <stop offset="0%" stopColor="#ef4444" />
              <stop offset="12%" stopColor="#f97316" />
              <stop offset="50%" stopColor="#22c55e" />
              <stop offset="80%" stopColor="#22c55e" />
              <stop offset="100%" stopColor="#ef4444" />
            </linearGradient>
            <filter
              id="ghostGlow"
              x="-40%"
              y="-40%"
              width="180%"
              height="180%"
            >
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Outer Segmented Arc */}
          <path
            d="M 55,150 A 95 95 0 0 1 245,150"
            fill="none"
            stroke="url(#gaugeGradient)"
            strokeWidth="6"
            strokeDasharray="6 4"
            strokeLinecap="round"
          />

          {/* Ticks & Labels */}
          <g>{ticks}</g>
          <g>{labels}</g>

          {/* Center Digital Readout */}
          <text
            x="150"
            y="128"
            textAnchor="middle"
            fill="#111827"
            fontSize="38"
            fontWeight="900"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {Math.round(angle)}°
          </text>
          <text
            x="150"
            y="148"
            textAnchor="middle"
            fill={showGhost ? "#059669" : "#4b5563"}
            fontSize="11"
            fontWeight="bold"
            letterSpacing="2"
          >
            {showGhost && targetAngle !== null
              ? `TARGET ${targetAngle.toFixed(1)}°`
              : "ACTUAL"}
          </text>

          {/* Target Ghost Needle (#00E676 Luminous Neon Green, GPU-accelerated) */}
          {showGhost && (
            <g
              data-testid="target-ghost-needle"
              style={{
                transform: `translate(150px, 150px) rotate(${ghostCssRotation}deg)`,
                transformOrigin: "0px 0px",
                willChange: "transform",
                transition: "transform 160ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
              opacity="0.82"
              filter="url(#ghostGlow)"
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="-72"
                stroke="#00E676"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray="5 3"
              />
              <polygon points="-7,-64 7,-64 0,-78" fill="#00E676" />
              <circle cx="0" cy="0" r="7" fill="#00E676" opacity="0.65" />
            </g>
          )}

          {/* Current Position Needle (Solid High-Contrast Needle, GPU-accelerated) */}
          <g
            data-testid="actual-bucket-needle"
            style={{
              transform: `translate(150px, 150px) rotate(${currentCssRotation}deg)`,
              transformOrigin: "0px 0px",
              willChange: "transform",
            }}
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="-64"
              stroke="#0f172a"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <polygon
              points="-6,-58 6,-58 0,-70"
              fill="#f8fafc"
              stroke="#0f172a"
              strokeWidth="1.5"
            />
            <circle cx="0" cy="0" r="6" fill="#0f172a" />
          </g>
        </svg>
      </div>
    </div>
  );
}
