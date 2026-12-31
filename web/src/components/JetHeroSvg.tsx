import { useEffect, useRef } from "react";
import { animateJetStage } from "../lib/d3-motion.js";

interface JetHeroSvgProps {
  triggerKey: string;
  inService: boolean;
}

export function JetHeroSvg({ triggerKey, inService }: JetHeroSvgProps) {
  const jetRef = useRef<SVGGElement | null>(null);
  const arcRef = useRef<SVGPathElement | null>(null);
  const beaconRef = useRef<SVGCircleElement | null>(null);

  useEffect(() => {
    animateJetStage(jetRef.current, arcRef.current, beaconRef.current);
  }, [triggerKey]);

  const beaconColor = inService ? "var(--good)" : "var(--attention)";

  return (
    <svg
      className="jet-stage-svg"
      viewBox="0 0 1120 230"
      role="img"
      aria-label="Precision aerospace silhouette and flight horizon"
    >
      <defs>
        <linearGradient id="fuselageMetal" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#f8fafc" stopOpacity="0.98" />
          <stop offset="52%" stopColor="#dce4ee" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#8fa0b5" stopOpacity="0.92" />
        </linearGradient>
        <linearGradient id="wingMetal" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#eef2f7" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#7a8ba1" stopOpacity="0.85" />
        </linearGradient>
        <linearGradient id="telemetryArc" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.05" />
          <stop offset="55%" stopColor="var(--brand)" stopOpacity="0.75" />
          <stop offset="100%" stopColor="#e2c893" stopOpacity="0.95" />
        </linearGradient>
        <linearGradient id="horizonLine" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0" />
          <stop offset="20%" stopColor="currentColor" stopOpacity="0.22" />
          <stop offset="80%" stopColor="currentColor" stopOpacity="0.22" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="stageGlow" cx="56%" cy="58%" r="48%">
          <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.28" />
          <stop offset="60%" stopColor="var(--brand)" stopOpacity="0.06" />
          <stop offset="100%" stopColor="var(--brand)" stopOpacity="0" />
        </radialGradient>
        <filter id="softGlow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Ambient horizon glow */}
      <ellipse cx="600" cy="145" rx="460" ry="85" fill="url(#stageGlow)" />

      {/* Precision aviation grid & range ticks */}
      <g opacity="0.16" stroke="currentColor" strokeWidth="1">
        <line x1="60" y1="62" x2="1060" y2="62" strokeDasharray="3 9" />
        <line x1="60" y1="126" x2="1060" y2="126" strokeDasharray="2 12" />
        {[140, 320, 500, 680, 860, 1000].map((x) => (
          <line key={x} x1={x} y1="184" x2={x} y2="196" />
        ))}
      </g>

      {/* Runway / horizon baseline */}
      <rect x="30" y="192" width="1060" height="1.5" fill="url(#horizonLine)" />
      <ellipse cx="560" cy="197" rx="340" ry="6" fill="#000000" opacity="0.28" />

      {/* D3-animated telemetry flight arc */}
      <path
        ref={arcRef}
        d="M 88 186 Q 480 20 996 108"
        fill="none"
        stroke="url(#telemetryArc)"
        strokeWidth="2"
        strokeLinecap="round"
        filter="url(#softGlow)"
      />
      <circle ref={beaconRef} cx="996" cy="108" r="5" fill={beaconColor} opacity="0.2" />
      <circle cx="996" cy="108" r="4" fill={beaconColor} />

      {/* Precision jet profile */}
      <g ref={jetRef}>
        {/* Vertical stabilizer & luxury livery accent */}
        <path d="M244 114 L204 34 L250 34 L318 114 Z" fill="url(#fuselageMetal)" />
        <path d="M214 34 L238 34 L298 114 L274 114 Z" fill="var(--brand)" opacity="0.92" />
        <path d="M246 34 L252 34 L313 114 L306 114 Z" fill="#d8be86" opacity="0.9" />
        {/* Horizontal T-tail */}
        <path d="M184 34 Q187 26 198 26 L268 26 Q278 26 282 34 Z" fill="url(#wingMetal)" />
        {/* Sleek Gulfstream-inspired fuselage */}
        <path
          d="M236 118 C295 103 365 98 442 98 L758 98 C828 98 880 111 914 133 C925 140 923 149 910 153 C874 164 818 168 758 168 L428 168 C346 168 282 146 236 124 Z"
          fill="url(#fuselageMetal)"
        />
        {/* Metallic fuselage cheatline */}
        <path
          d="M262 126 C322 143 386 151 452 151 L770 151 C826 151 875 147 908 139"
          fill="none"
          stroke="var(--brand)"
          strokeWidth="2.5"
          opacity="0.88"
        />
        <path
          d="M270 130 C328 147 390 155 454 155 L768 155 C824 155 872 151 904 143"
          fill="none"
          stroke="#d8be86"
          strokeWidth="1.25"
          opacity="0.85"
        />
        {/* Panoramic flight-deck glazing */}
        <path d="M824 106 C850 110 872 118 891 129 L838 129 Q824 129 822 118 Z" fill="#0d1724" />
        {/* Signature oval panoramic cabin windows */}
        <g fill="#0d1724" stroke="#9fb0c4" strokeWidth="1">
          {[468, 514, 560, 606, 652, 698, 744].map((x) => (
            <rect key={x} x={x} y="113" width="27" height="17" rx="8.5" />
          ))}
        </g>
        {/* Main entry door outline */}
        <rect
          x="784"
          y="108"
          width="26"
          height="50"
          rx="6"
          fill="none"
          stroke="#7b8ea4"
          strokeWidth="1.5"
        />
        {/* Aft turbofan engine nacelle */}
        <path
          d="M336 90 Q336 78 350 78 L442 78 Q462 78 466 94 Q468 114 442 114 L350 114 Q336 114 336 102 Z"
          fill="url(#wingMetal)"
        />
        <path d="M452 80 Q466 84 466 95 T452 112 Q444 96 452 80 Z" fill="#182332" />
        {/* Swept wing & blended winglet */}
        <path d="M472 156 L360 182 L438 182 L630 162 L656 154 Z" fill="url(#wingMetal)" />
        <path d="M360 182 L348 153 L360 153 L381 178 Z" fill="var(--brand)" />
        {/* Landing gear */}
        <g fill="#384759">
          <rect x="543" y="166" width="7" height="23" />
          <rect x="814" y="164" width="6" height="25" />
          <circle cx="546.5" cy="191" r="10.5" fill="#1d2735" stroke="#64748b" strokeWidth="2" />
          <circle cx="817" cy="191" r="8.5" fill="#1d2735" stroke="#64748b" strokeWidth="2" />
        </g>
      </g>
    </svg>
  );
}
