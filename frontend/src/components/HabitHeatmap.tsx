import { addDays, getIsoWeekday, type DailyProductivityPoint } from '../domain';
import { formatDayNumber, formatWeekdayShort } from '../utils/format';

interface HabitHeatmapProps {
  series: DailyProductivityPoint[];
  isDark?: boolean;
}

function colorForPoint(point: DailyProductivityPoint, isDark: boolean): string {
  if (point.isFuture) return isDark ? '#18181b' : '#f1f5f9';
  if (point.productivity === null) {
    if (point.excused > 0) return isDark ? '#0369a1' : '#bae6fd';
    return isDark ? '#27272a' : '#e2e8f0';
  }
  if (point.productivity === 0) return isDark ? '#78350f' : '#fde68a';
  if (point.productivity < 50) return isDark ? '#065f46' : '#a7f3d0';
  if (point.productivity < 80) return isDark ? '#059669' : '#34d399';
  return isDark ? '#34d399' : '#059669';
}

function tooltipForPoint(point: DailyProductivityPoint): string {
  if (point.productivity === null) {
    return point.excused > 0 ? `${point.date}: уваж.` : `${point.date}: нет данных`;
  }
  return `${point.date}: ${Math.round(point.productivity)}% (${point.completed}/${point.denominator})`;
}

export function HabitHeatmap({ series, isDark = false }: HabitHeatmapProps) {
  if (series.length === 0) {
    return (
      <div className="h-24 flex items-center justify-center text-xs text-slate-400 dark:text-zinc-500">
        Нет дней для отображения
      </div>
    );
  }

  const labelColor = isDark ? '#a1a1aa' : '#64748b';
  const dayNumColor = isDark ? '#e4e4e7' : '#334155';

  const legend = (
    <div className="flex flex-wrap items-center justify-end gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
      <span className="flex items-center gap-1">
        <span className="inline-block w-2.5 h-2.5 rounded-sm bg-slate-200 dark:bg-zinc-800" />
        нет
      </span>
      <span className="flex items-center gap-1">
        <span className="inline-block w-2.5 h-2.5 rounded-sm bg-sky-200 dark:bg-sky-700" />
        уваж.
      </span>
      <span className="flex items-center gap-1">
        <span className="inline-block w-2.5 h-2.5 rounded-sm bg-amber-200 dark:bg-amber-900" />
        0%
      </span>
      <span className="flex items-center gap-1">
        <span className="inline-block w-2.5 h-2.5 rounded-sm bg-emerald-300 dark:bg-emerald-600" />
        &lt;80%
      </span>
      <span className="flex items-center gap-1">
        <span className="inline-block w-2.5 h-2.5 rounded-sm bg-emerald-600 dark:bg-emerald-400" />
        80–100%
      </span>
    </div>
  );

  // Для коротких периодов («День», «Неделя», кастом <= 7 дней) рисуем ровную горизонтальную ленту,
  // чтобы воскресенье не отделялось в одиночную колонку слева.
  if (series.length <= 7) {
    const count = series.length;
    const cellSize = 36;
    const gap = 8;
    const padX = 4;
    const headerH = 16;
    const footerH = 16;
    const contentW = count * cellSize + (count - 1) * gap;
    const minW = 7 * cellSize + 6 * gap;
    const width = Math.max(contentW, minW) + padX * 2;
    const offsetX = (width - contentW) / 2;
    const height = headerH + cellSize + footerH;

    return (
      <div className="space-y-2.5">
        <svg
          data-testid="habit-heatmap"
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto block max-h-28"
          role="img"
          aria-label="Тепловая карта выполнения привычек"
        >
          {series.map((point, idx) => {
            const x = offsetX + idx * (cellSize + gap);
            const cx = x + cellSize / 2;
            const fill = colorForPoint(point, isDark);
            return (
              <g key={point.date}>
                <title>{tooltipForPoint(point)}</title>
                <text
                  x={cx}
                  y={11}
                  textAnchor="middle"
                  fontSize={10}
                  fill={labelColor}
                >
                  {formatWeekdayShort(point.date)}
                </text>
                <rect
                  x={x}
                  y={headerH}
                  width={cellSize}
                  height={cellSize}
                  rx={8}
                  fill={fill}
                />
                <text
                  x={cx}
                  y={headerH + cellSize + 12}
                  textAnchor="middle"
                  fontSize={10}
                  fontWeight={600}
                  fill={dayNumColor}
                >
                  {formatDayNumber(point.date)}
                </text>
              </g>
            );
          })}
        </svg>
        {legend}
      </div>
    );
  }

  // Классическая GitHub-сетка по ISO-неделям (Пн–Вс) для диапазонов > 7 дней
  const firstWeekday = getIsoWeekday(series[0].date);
  const leadingEmpty = firstWeekday - 1;

  const cells: Array<{
    key: string;
    col: number;
    row: number;
    fill: string;
    title: string;
  }> = [];

  for (let i = 0; i < leadingEmpty; i += 1) {
    const padDate = addDays(series[0].date, -(leadingEmpty - i));
    cells.push({
      key: `pad-${padDate}`,
      col: 0,
      row: i,
      fill: 'transparent',
      title: '',
    });
  }

  for (let i = 0; i < series.length; i += 1) {
    const point = series[i];
    const slot = leadingEmpty + i;
    const col = Math.floor(slot / 7);
    const row = slot % 7;
    cells.push({
      key: point.date,
      col,
      row,
      fill: colorForPoint(point, isDark),
      title: tooltipForPoint(point),
    });
  }

  const totalCols = Math.max(1, Math.ceil((leadingEmpty + series.length) / 7));
  const labelW = totalCols > 30 ? 18 : 20;
  const cellSize = totalCols > 30 ? 9 : totalCols > 14 ? 13 : 20;
  const gap = totalCols > 30 ? 2 : 3.5;
  const width = labelW + totalCols * (cellSize + gap);
  const height = 7 * (cellSize + gap);

  const dayLabels: Array<{ row: number; text: string }> = [
    { row: 0, text: 'Пн' },
    { row: 2, text: 'Ср' },
    { row: 4, text: 'Пт' },
    { row: 6, text: 'Вс' },
  ];

  return (
    <div className="space-y-2.5">
      <svg
        data-testid="habit-heatmap"
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block max-h-56"
        role="img"
        aria-label="Тепловая карта выполнения привычек"
      >
        {dayLabels.map((lbl) => (
          <text
            key={lbl.row}
            x={0}
            y={lbl.row * (cellSize + gap) + cellSize * 0.78}
            fontSize={totalCols > 30 ? 6.5 : 8.5}
            fill={labelColor}
          >
            {lbl.text}
          </text>
        ))}

        {cells.map((cell) =>
          cell.fill === 'transparent' ? null : (
            <rect
              key={cell.key}
              x={labelW + cell.col * (cellSize + gap)}
              y={cell.row * (cellSize + gap)}
              width={cellSize}
              height={cellSize}
              rx={totalCols > 30 ? 2 : 3.5}
              fill={cell.fill}
            >
              <title>{cell.title}</title>
            </rect>
          )
        )}
      </svg>

      {legend}
    </div>
  );
}
