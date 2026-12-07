import { useState } from 'react';
import type { BwssbMonthlyUsage } from '../lib/bwssb';

interface UsageChartProps {
  history: BwssbMonthlyUsage[];
  thresholdKl: number;
}

export function UsageChart({ history, thresholdKl }: UsageChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!history.length) {
    return (
      <div className="flex h-64 items-center justify-center border border-dashed border-slate-200 rounded-lg text-sm text-slate-500">
        No monthly consumption history available for this account.
      </div>
    );
  }

  const maxKl = Math.max(...history.map((h) => h.consumptionKl), thresholdKl, 10);
  const chartHeight = 200;
  const chartWidth = 640;
  const padLeft = 40;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 28;
  const innerWidth = chartWidth - padLeft - padRight;
  const innerHeight = chartHeight - padTop - padBottom;
  const slotWidth = innerWidth / history.length;
  const barWidth = Math.min(28, slotWidth * 0.58);

  const thresholdY =
    thresholdKl <= maxKl
      ? padTop + innerHeight - (thresholdKl / maxKl) * innerHeight
      : null;

  const activePoint = hoveredIdx !== null ? history[hoveredIdx] : history[history.length - 1];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 text-xs text-slate-500">
        <span>
          Focused month:{' '}
          <strong className="font-medium text-slate-900">{activePoint.label} 2026</strong>
          <span aria-hidden="true"> · </span>
          <span className="font-mono tabular-nums text-slate-900">
            {activePoint.consumptionKl.toFixed(1)} kL ({activePoint.consumptionLitres.toLocaleString('en-IN')} L)
          </span>
          <span aria-hidden="true"> · </span>
          <span className="font-mono tabular-nums text-slate-900">
            ₹{activePoint.billAmount.toLocaleString('en-IN')}
          </span>
        </span>
        <span className="font-mono tabular-nums text-slate-500">
          Alert threshold: {thresholdKl} kL
        </span>
      </div>

      <svg
        viewBox={`0 0 ${chartWidth} ${chartHeight}`}
        className="w-full h-56 overflow-visible"
        role="img"
        aria-label="12-month BWSSB water consumption bar chart"
      >
        {/* Horizontal gridlines */}
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = padTop + innerHeight * (1 - ratio);
          const val = Math.round(maxKl * ratio);
          return (
            <g key={ratio}>
              <line
                x1={padLeft}
                x2={chartWidth - padRight}
                y1={y}
                y2={y}
                stroke="#e2e8f0"
                strokeWidth="1"
              />
              <text
                x={padLeft - 6}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-mono tabular-nums"
              >
                {val}
              </text>
            </g>
          );
        })}

        {/* Threshold reference line */}
        {thresholdY !== null && (
          <line
            x1={padLeft}
            x2={chartWidth - padRight}
            y1={thresholdY}
            y2={thresholdY}
            stroke="#d97706"
            strokeWidth="1.5"
            strokeDasharray="4 4"
          />
        )}

        {/* Bars */}
        {history.map((item, idx) => {
          const barHeight = Math.max(2, (item.consumptionKl / maxKl) * innerHeight);
          const x = padLeft + idx * slotWidth + (slotWidth - barWidth) / 2;
          const y = padTop + innerHeight - barHeight;
          const isAboveThreshold = item.consumptionKl > thresholdKl;
          const isHovered = hoveredIdx === idx;
          const fill = isAboveThreshold
            ? isHovered
              ? '#b45309'
              : '#d97706'
            : isHovered
            ? '#0369a1'
            : '#0284c7';

          return (
            <g
              key={item.month}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              <rect
                x={x}
                y={y}
                width={barWidth}
                height={barHeight}
                rx={3}
                fill={fill}
                className="transition-colors duration-150"
              />
              <text
                x={x + barWidth / 2}
                y={chartHeight - 8}
                textAnchor="middle"
                className={`text-[10px] font-mono ${
                  isHovered ? 'fill-slate-900 font-semibold' : 'fill-slate-500'
                }`}
              >
                {item.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
