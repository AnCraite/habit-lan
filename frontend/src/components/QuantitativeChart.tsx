import type { QuantitativeSeriesPoint } from '../domain';
import { formatShortDateRu } from '../utils/format';

interface QuantitativeChartProps {
  series: QuantitativeSeriesPoint[];
  targetValue: number | null;
  color: string;
  unit: string | null;
  isDark?: boolean;
}

export function QuantitativeChart({
  series,
  targetValue,
  color,
  unit,
  isDark = false,
}: QuantitativeChartProps) {
  const width = 340;
  const height = 156;
  const padLeft = 34;
  const padRight = 10;
  const padTop = 16;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const gridColor = isDark ? '#27272a' : '#e2e8f0';
  const labelColor = isDark ? '#a1a1aa' : '#64748b';
  const targetTextColor = isDark ? '#f87171' : '#dc2626';

  const numericValues = series
    .map((p) => p.actualValue)
    .filter((v): v is number => v !== null);

  if (series.length === 0) {
    return (
      <div className="h-32 flex items-center justify-center text-xs text-slate-400 dark:text-zinc-500">
        Нет данных
      </div>
    );
  }

  const maxVal = Math.max(targetValue ?? 0, ...numericValues, 1);
  const yMax = Math.ceil(maxVal * 1.15);

  const yFor = (val: number): number => {
    const ratio = Math.max(0, Math.min(1, val / yMax));
    return padTop + plotH - ratio * plotH;
  };

  const slotW = plotW / Math.max(1, series.length);
  const barW = Math.max(2, Math.min(20, slotW * 0.65));

  const firstDate = formatShortDateRu(series[0].date);
  const lastDate = formatShortDateRu(series[series.length - 1].date);

  return (
    <svg
      data-testid="quantitative-chart"
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto block"
      role="img"
      aria-label="График фактических значений привычки"
    >
      <line
        x1={padLeft}
        y1={yFor(0)}
        x2={width - padRight}
        y2={yFor(0)}
        stroke={gridColor}
        strokeWidth={1}
      />
      <text x={padLeft - 5} y={yFor(0) + 3} textAnchor="end" fontSize={9.5} fill={labelColor}>
        0
      </text>
      <text x={padLeft - 5} y={padTop + 4} textAnchor="end" fontSize={9.5} fill={labelColor}>
        {yMax}
      </text>

      {series.map((point, idx) => {
        if (point.actualValue === null || point.actualValue <= 0) return null;
        const x = padLeft + idx * slotW + (slotW - barW) / 2;
        const y = yFor(point.actualValue);
        const h = Math.max(2, yFor(0) - y);
        const barColor =
          point.status === 'completed'
            ? color
            : point.status === 'excused'
              ? '#38bdf8'
              : isDark
                ? '#52525b'
                : '#cbd5e1';
        return (
          <rect
            key={point.date}
            x={x}
            y={y}
            width={barW}
            height={h}
            rx={Math.min(3, barW / 2)}
            fill={barColor}
          >
            <title>{`${point.date}: ${point.actualValue}${unit ? ' ' + unit : ''}`}</title>
          </rect>
        );
      })}

      {targetValue !== null && targetValue > 0 && (
        <g>
          <line
            x1={padLeft}
            y1={yFor(targetValue)}
            x2={width - padRight}
            y2={yFor(targetValue)}
            stroke="#ef4444"
            strokeWidth={1.3}
            strokeDasharray="4 3"
          />
          <text
            x={width - padRight}
            y={Math.max(10, yFor(targetValue) - 4)}
            textAnchor="end"
            fontSize={9.5}
            fill={targetTextColor}
          >
            Цель: {targetValue}
            {unit ? ` ${unit}` : ''}
          </text>
        </g>
      )}

      <text x={padLeft} y={height - 6} fontSize={9.5} fill={labelColor} textAnchor="start">
        {firstDate}
      </text>
      {series.length > 1 && (
        <text
          x={width - padRight}
          y={height - 6}
          fontSize={9.5}
          fill={labelColor}
          textAnchor="end"
        >
          {lastDate}
        </text>
      )}
    </svg>
  );
}
