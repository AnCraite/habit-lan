import type { DailyProductivityPoint } from '../domain';
import { formatShortDateRu } from '../utils/format';

interface ProductivityChartProps {
  series: DailyProductivityPoint[];
  isDark?: boolean;
}

export function ProductivityChart({ series, isDark = false }: ProductivityChartProps) {
  const width = 420;
  const height = 190;
  const padLeft = 36;
  const padRight = 12;
  const padTop = 16;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const gridColor = isDark ? '#27272a' : '#e2e8f0';
  const labelColor = isDark ? '#a1a1aa' : '#64748b';
  const lineColor = isDark ? '#34d399' : '#10b981';
  const dotColor = isDark ? '#10b981' : '#059669';

  const validPoints = series
    .map((point, index) => ({ point, index }))
    .filter((item) => item.point.productivity !== null);

  if (series.length === 0 || validPoints.length === 0) {
    return (
      <div
        data-testid="productivity-chart-empty"
        className="h-44 flex items-center justify-center text-xs text-slate-400 dark:text-zinc-500 border border-dashed border-slate-200 dark:border-zinc-700 rounded-xl bg-slate-50/60 dark:bg-zinc-800/40"
      >
        Нет данных за выбранный период
      </div>
    );
  }

  const xFor = (idx: number): number => {
    if (series.length <= 1) return padLeft + plotW / 2;
    return padLeft + (idx / (series.length - 1)) * plotW;
  };

  const yFor = (val: number): number => {
    const clamped = Math.max(0, Math.min(100, val));
    return padTop + plotH - (clamped / 100) * plotH;
  };

  const segments: string[] = [];
  let currentSegment: string[] = [];
  for (let i = 0; i < series.length; i += 1) {
    const val = series[i].productivity;
    if (val === null) {
      if (currentSegment.length > 0) {
        segments.push(currentSegment.join(' '));
        currentSegment = [];
      }
      continue;
    }
    currentSegment.push(`${xFor(i).toFixed(1)},${yFor(val).toFixed(1)}`);
  }
  if (currentSegment.length > 0) {
    segments.push(currentSegment.join(' '));
  }

  const firstDate = formatShortDateRu(series[0].date);
  const lastDate = formatShortDateRu(series[series.length - 1].date);
  const midDate =
    series.length >= 3 ? formatShortDateRu(series[Math.floor(series.length / 2)].date) : null;

  return (
    <svg
      data-testid="productivity-chart"
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto block"
      role="img"
      aria-label="График динамики продуктивности"
    >
      {[0, 50, 100].map((tick) => {
        const y = yFor(tick);
        return (
          <g key={tick}>
            <line
              x1={padLeft}
              y1={y}
              x2={width - padRight}
              y2={y}
              stroke={gridColor}
              strokeWidth={1}
              strokeDasharray={tick === 0 ? undefined : '3 3'}
            />
            <text
              x={padLeft - 6}
              y={y + 3.5}
              textAnchor="end"
              fill={labelColor}
              fontSize={10}
            >
              {tick}%
            </text>
          </g>
        );
      })}

      {segments.map((points, idx) => (
        <polyline
          key={idx}
          fill="none"
          stroke={lineColor}
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
          points={points}
        />
      ))}

      {series.length <= 35 &&
        validPoints.map(({ point, index }) => (
          <circle
            key={point.date}
            cx={xFor(index)}
            cy={yFor(point.productivity!)}
            r={series.length <= 10 ? 4 : 2.6}
            fill={dotColor}
          >
            <title>{`${point.date}: ${Math.round(point.productivity!)}%`}</title>
          </circle>
        ))}

      <text x={padLeft} y={height - 6} fill={labelColor} fontSize={10} textAnchor="start">
        {firstDate}
      </text>
      {midDate && (
        <text
          x={padLeft + plotW / 2}
          y={height - 6}
          fill={labelColor}
          fontSize={10}
          textAnchor="middle"
        >
          {midDate}
        </text>
      )}
      {series.length > 1 && (
        <text
          x={width - padRight}
          y={height - 6}
          fill={labelColor}
          fontSize={10}
          textAnchor="end"
        >
          {lastDate}
        </text>
      )}
    </svg>
  );
}
