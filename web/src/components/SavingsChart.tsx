import { useEffect, useRef } from "react";
import { animateSvgBarWidth } from "../lib/d3-motion.js";
import { formatMoneyCents } from "../lib/format.js";

interface SavingsChartProps {
  provenCents: number;
  feesCents: number;
  afterFeesCents: number;
  year: number;
}

export function SavingsChart({
  provenCents,
  feesCents,
  afterFeesCents,
  year,
}: SavingsChartProps) {
  const provenRectRef = useRef<SVGRectElement | null>(null);
  const feesRectRef = useRef<SVGRectElement | null>(null);

  const trackWidth = 460;
  const maxVal = Math.max(provenCents, feesCents, 1);
  const provenW = (provenCents / maxVal) * trackWidth;
  const feesW = (feesCents / maxVal) * trackWidth;

  useEffect(() => {
    animateSvgBarWidth(provenRectRef.current, provenW, 60);
    animateSvgBarWidth(feesRectRef.current, feesW, 180);
  }, [provenW, feesW]);

  const positive = afterFeesCents >= 0;

  return (
    <section
      className="card glass-card glass-reveal"
      data-selected="true"
      aria-label="Savings versus management fees chart"
    >
      <div className="row row-full">
        <div>
          <span className="eyebrow">{year} Financial Impact</span>
          <h2>Value delivered vs. fees</h2>
        </div>
        <span className={`tag ${positive ? "ok" : "warn"}`}>
          {positive ? "Net positive" : "Net cost"}
        </span>
      </div>

      <svg
        className="savings-chart-svg"
        viewBox="0 0 500 182"
        role="img"
        aria-label={`Proven savings ${formatMoneyCents(provenCents)} compared with management fees ${formatMoneyCents(feesCents)}`}
      >
        <defs>
          <linearGradient id="provenGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--brand)" />
            <stop offset="100%" stopColor="#6fa8ff" />
          </linearGradient>
          <linearGradient id="feesGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#64748b" />
            <stop offset="100%" stopColor="#94a3b8" />
          </linearGradient>
        </defs>

        {/* Subtle reference ticks */}
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const x = 20 + t * trackWidth;
          return (
            <line
              key={t}
              x1={x}
              y1={24}
              x2={x}
              y2={156}
              stroke="currentColor"
              strokeOpacity="0.1"
              strokeDasharray="2 5"
            />
          );
        })}

        {/* Row 1: Proven savings */}
        <text x="20" y="34" fill="currentColor" fontSize="13" fontWeight="600" opacity="0.78">
          Proven savings (documented)
        </text>
        <text
          x="480"
          y="34"
          textAnchor="end"
          fill="currentColor"
          fontSize="15"
          fontWeight="800"
        >
          {formatMoneyCents(provenCents)}
        </text>
        <rect x="20" y="46" width={trackWidth} height="22" rx="11" fill="currentColor" opacity="0.09" />
        <rect ref={provenRectRef} x="20" y="46" width="0" height="22" rx="11" fill="url(#provenGrad)" />

        {/* Row 2: Management fees */}
        <text x="20" y="106" fill="currentColor" fontSize="13" fontWeight="600" opacity="0.78">
          Management fees invoiced
        </text>
        <text
          x="480"
          y="106"
          textAnchor="end"
          fill="currentColor"
          fontSize="15"
          fontWeight="800"
        >
          {formatMoneyCents(feesCents)}
        </text>
        <rect x="20" y="118" width={trackWidth} height="22" rx="11" fill="currentColor" opacity="0.09" />
        <rect ref={feesRectRef} x="20" y="118" width="0" height="22" rx="11" fill="url(#feesGrad)" />
      </svg>

      <div className="net-callout">
        <div>
          <span className="eyebrow">Net savings after fees</span>
          <p className="quiet">Fees are always shown alongside proven savings.</p>
        </div>
        <div className="big">{formatMoneyCents(afterFeesCents)}</div>
      </div>
    </section>
  );
}
