import React, { useState } from 'react';

interface WorkerData {
  name: string;
  assigned: number;
  completed: number;
}

interface MomentumData {
  date: string;
  total: number;
  completed: number;
}

export function WorkerPerformanceChart({ data }: { data: WorkerData[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center text-slate-400 py-12">
        <p className="text-xs font-bold uppercase tracking-wider">No contractor task activity in the last 7 days</p>
      </div>
    );
  }

  const maxVal = Math.max(1, ...data.map(d => Math.max(d.assigned, d.completed)));
  const yTicks = [0, Math.ceil(maxVal / 2), maxVal];

  // SVG dimensions
  const height = 260;
  const paddingLeft = 40;
  const paddingRight = 20;
  const paddingTop = 20;
  const paddingBottom = 40;
  const chartHeight = height - paddingTop - paddingBottom;

  return (
    <div className="relative w-full h-full flex flex-col select-none">
      <div className="flex-1 w-full min-h-[240px]">
        <svg viewBox={`0 0 500 ${height}`} className="w-full h-full overflow-visible" preserveAspectRatio="none">
          {/* Horizontal Grid lines */}
          {yTicks.map((val, idx) => {
            const y = height - paddingBottom - (val / maxVal) * chartHeight;
            return (
              <g key={idx}>
                <line
                  x1={paddingLeft}
                  y1={y}
                  x2={500 - paddingRight}
                  y2={y}
                  stroke="#f1f5f9"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                />
                <text
                  x={paddingLeft - 8}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="10"
                  fontWeight="bold"
                  fill="#94a3b8"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {/* Bars */}
          {data.map((d, i) => {
            const groupWidth = (500 - paddingLeft - paddingRight) / data.length;
            const groupX = paddingLeft + i * groupWidth;
            const barWidth = Math.min(22, (groupWidth - 14) / 2);
            const isHovered = hoveredIdx === i;

            const assignedHeight = (d.assigned / maxVal) * chartHeight;
            const completedHeight = (d.completed / maxVal) * chartHeight;

            const assignedY = height - paddingBottom - assignedHeight;
            const completedY = height - paddingBottom - completedHeight;

            const centerX = groupX + groupWidth / 2;
            const bar1X = centerX - barWidth - 2;
            const bar2X = centerX + 2;

            return (
              <g 
                key={i} 
                className="cursor-pointer transition-opacity duration-150"
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                {/* Background hover highlight column */}
                {isHovered && (
                  <rect
                    x={groupX + 4}
                    y={paddingTop}
                    width={groupWidth - 8}
                    height={chartHeight + 10}
                    fill="#f8fafc"
                    rx="8"
                  />
                )}

                {/* Assigned Bar */}
                <rect
                  x={bar1X}
                  y={assignedY}
                  width={barWidth}
                  height={Math.max(2, assignedHeight)}
                  rx="4"
                  fill={isHovered ? "#cbd5e1" : "#e2e8f0"}
                  className="transition-colors duration-150"
                />

                {/* Completed Bar */}
                <rect
                  x={bar2X}
                  y={completedY}
                  width={barWidth}
                  height={Math.max(2, completedHeight)}
                  rx="4"
                  fill={isHovered ? "#4338ca" : "#4f46e5"}
                  className="transition-colors duration-150"
                />

                {/* X Axis Label */}
                <text
                  x={centerX}
                  y={height - paddingBottom + 18}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight={isHovered ? "bold" : "600"}
                  fill={isHovered ? "#1e293b" : "#94a3b8"}
                  className="transition-colors"
                >
                  {d.name.length > 8 ? `${d.name.slice(0, 7)}…` : d.name}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Floating Tooltip */}
      {hoveredIdx !== null && data[hoveredIdx] && (
        <div className="absolute top-2 right-4 bg-slate-900/95 text-white px-3 py-2 rounded-xl text-xs shadow-xl backdrop-blur-xs pointer-events-none border border-slate-700/50 flex flex-col gap-1 z-20">
          <span className="font-black text-slate-200">{data[hoveredIdx].name}</span>
          <div className="flex items-center gap-3 text-[11px]">
            <span className="flex items-center gap-1.5 text-slate-300">
              <span className="w-2 h-2 rounded-full bg-slate-300 inline-block" />
              Assigned: <strong className="text-white">{data[hoveredIdx].assigned}</strong>
            </span>
            <span className="flex items-center gap-1.5 text-indigo-300">
              <span className="w-2 h-2 rounded-full bg-indigo-500 inline-block" />
              Completed: <strong className="text-white">{data[hoveredIdx].completed}</strong>
            </span>
          </div>
        </div>
      )}

      {/* Legend */}
      <div className="flex items-center justify-center gap-6 pt-3 mt-1 border-t border-slate-100 text-xs font-bold">
        <div className="flex items-center gap-2 text-slate-500">
          <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
          <span>Assigned Tasks</span>
        </div>
        <div className="flex items-center gap-2 text-indigo-600">
          <span className="w-2.5 h-2.5 rounded-full bg-indigo-600" />
          <span>Completed Tasks</span>
        </div>
      </div>
    </div>
  );
}

export function ProjectMomentumChart({ data }: { data: MomentumData[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center text-slate-400 py-12">
        <p className="text-xs font-bold uppercase tracking-wider">No task throughput recorded in the last 7 days</p>
      </div>
    );
  }

  const maxVal = Math.max(1, ...data.map(d => Math.max(d.total, d.completed)));
  const yTicks = [0, Math.ceil(maxVal / 2), maxVal];

  const height = 260;
  const paddingLeft = 40;
  const paddingRight = 20;
  const paddingTop = 20;
  const paddingBottom = 40;
  const chartWidth = 500 - paddingLeft - paddingRight;
  const chartHeight = height - paddingTop - paddingBottom;

  const points = data.map((d, i) => {
    const x = paddingLeft + (i / Math.max(1, data.length - 1)) * chartWidth;
    const yTotal = height - paddingBottom - (d.total / maxVal) * chartHeight;
    const yCompleted = height - paddingBottom - (d.completed / maxVal) * chartHeight;
    return { x, yTotal, yCompleted, ...d };
  });

  const totalPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.yTotal}`).join(' ');
  const completedPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.yCompleted}`).join(' ');

  const totalArea = `${totalPath} L ${points[points.length - 1].x} ${height - paddingBottom} L ${points[0].x} ${height - paddingBottom} Z`;
  const completedArea = `${completedPath} L ${points[points.length - 1].x} ${height - paddingBottom} L ${points[0].x} ${height - paddingBottom} Z`;

  return (
    <div className="relative w-full h-full flex flex-col select-none">
      <div className="flex-1 w-full min-h-[240px]">
        <svg viewBox={`0 0 500 ${height}`} className="w-full h-full overflow-visible" preserveAspectRatio="none">
          <defs>
            <linearGradient id="totalGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#e2e8f0" stopOpacity="0.4" />
              <stop offset="100%" stopColor="#e2e8f0" stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id="completedGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.3" />
              <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Grid lines */}
          {yTicks.map((val, idx) => {
            const y = height - paddingBottom - (val / maxVal) * chartHeight;
            return (
              <g key={idx}>
                <line
                  x1={paddingLeft}
                  y1={y}
                  x2={500 - paddingRight}
                  y2={y}
                  stroke="#f1f5f9"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                />
                <text
                  x={paddingLeft - 8}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="10"
                  fontWeight="bold"
                  fill="#94a3b8"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {/* Area Fills */}
          <path d={totalArea} fill="url(#totalGradient)" />
          <path d={completedArea} fill="url(#completedGradient)" />

          {/* Lines */}
          <path d={totalPath} fill="none" stroke="#cbd5e1" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d={completedPath} fill="none" stroke="#06b6d4" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />

          {/* Data Points */}
          {points.map((p, i) => {
            const isHovered = hoveredIdx === i;
            return (
              <g 
                key={i} 
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                {/* Vertical hover guide */}
                {isHovered && (
                  <line
                    x1={p.x}
                    y1={paddingTop}
                    x2={p.x}
                    y2={height - paddingBottom}
                    stroke="#94a3b8"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                )}

                {/* Total point */}
                <circle
                  cx={p.x}
                  cy={p.yTotal}
                  r={isHovered ? 6 : 4}
                  fill="#94a3b8"
                  stroke="#ffffff"
                  strokeWidth="2"
                  className="transition-all duration-150"
                />

                {/* Completed point */}
                <circle
                  cx={p.x}
                  cy={p.yCompleted}
                  r={isHovered ? 7 : 5}
                  fill="#06b6d4"
                  stroke="#ffffff"
                  strokeWidth="2"
                  className="transition-all duration-150"
                />

                {/* X Axis Label */}
                <text
                  x={p.x}
                  y={height - paddingBottom + 18}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight={isHovered ? "bold" : "600"}
                  fill={isHovered ? "#0891b2" : "#94a3b8"}
                  className="transition-colors"
                >
                  {p.date}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Floating Tooltip */}
      {hoveredIdx !== null && points[hoveredIdx] && (
        <div className="absolute top-2 right-4 bg-slate-900/95 text-white px-3 py-2 rounded-xl text-xs shadow-xl backdrop-blur-xs pointer-events-none border border-slate-700/50 flex flex-col gap-1 z-20">
          <span className="font-black text-slate-200">{points[hoveredIdx].date}</span>
          <div className="flex items-center gap-3 text-[11px]">
            <span className="flex items-center gap-1.5 text-slate-300">
              <span className="w-2 h-2 rounded-full bg-slate-400 inline-block" />
              Total Assigned: <strong className="text-white">{points[hoveredIdx].total}</strong>
            </span>
            <span className="flex items-center gap-1.5 text-cyan-300">
              <span className="w-2 h-2 rounded-full bg-cyan-400 inline-block" />
              Completed: <strong className="text-white">{points[hoveredIdx].completed}</strong>
            </span>
          </div>
        </div>
      )}

      {/* Legend */}
      <div className="flex items-center justify-center gap-6 pt-3 mt-1 border-t border-slate-100 text-xs font-bold">
        <div className="flex items-center gap-2 text-slate-500">
          <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
          <span>Assigned Tasks</span>
        </div>
        <div className="flex items-center gap-2 text-cyan-600">
          <span className="w-2.5 h-2.5 rounded-full bg-cyan-500" />
          <span>Completed Tasks</span>
        </div>
      </div>
    </div>
  );
}
