import { AlertIcon } from "./icons";
import type { CalorieTargets } from "@/lib/calories";
import type { FoodEntryWithFood } from "@/lib/types";
import { entryMacros, sumDayMacros } from "@/lib/macros";

type MacroKey = "CARBOHIDRATOS" | "PROTEINAS" | "GRASAS" | "OTROS";

const MACRO_ORDER: MacroKey[] = ["CARBOHIDRATOS", "PROTEINAS", "GRASAS", "OTROS"];

const MACRO_COLORS: Record<MacroKey, string> = {
  CARBOHIDRATOS: "var(--color-carbs)",
  PROTEINAS: "var(--color-protein)",
  GRASAS: "var(--color-fat)",
  OTROS: "var(--color-macro-other)",
};

const BARS = [
  { key: "protein", goalKey: "proteinG", label: "Proteína", color: "var(--color-protein)" },
  { key: "carbs", goalKey: "carbsG", label: "Carbohidratos", color: "var(--color-carbs)" },
  { key: "fat", goalKey: "fatG", label: "Grasa", color: "var(--color-fat)" },
] as const;

const SIZE = 160;
const RADIUS = SIZE / 2;
const CENTER = SIZE / 2;
const LABEL_MIN_PERCENT = 8;

function pointOnCircle(angle: number) {
  return { x: CENTER + RADIUS * Math.cos(angle), y: CENTER + RADIUS * Math.sin(angle) };
}

function slicePath(startAngle: number, endAngle: number): string {
  const start = pointOnCircle(startAngle);
  const end = pointOnCircle(endAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
  return `M ${CENTER} ${CENTER} L ${start.x} ${start.y} A ${RADIUS} ${RADIUS} 0 ${largeArc} 1 ${end.x} ${end.y} Z`;
}

export default function MacroPieChart({
  entries,
  targets,
}: {
  entries: FoodEntryWithFood[];
  targets: CalorieTargets;
}) {
  const day = sumDayMacros(entries);
  const totals: Record<MacroKey, number> = {
    CARBOHIDRATOS: 0,
    PROTEINAS: 0,
    GRASAS: 0,
    OTROS: 0,
  };
  for (const entry of entries) {
    const m = entryMacros(entry);
    if (m.kind === "other") {
      totals.OTROS += entry.calories;
    } else {
      totals.PROTEINAS += m.protein * 4;
      totals.CARBOHIDRATOS += m.carbs * 4;
      totals.GRASAS += m.fat * 9;
    }
  }
  const total = MACRO_ORDER.reduce((sum, key) => sum + totals[key], 0);

  const slices = MACRO_ORDER.filter((key) => totals[key] > 0).map((key) => ({
    key,
    calories: totals[key],
    percent: total > 0 ? (totals[key] / total) * 100 : 0,
  }));

  const drawnSlices = slices.reduce<
    Array<(typeof slices)[number] & { endAngle: number; path: string; labelPoint: { x: number; y: number } }>
  >(
    (acc, slice) => {
      const cursor = acc.length > 0 ? acc[acc.length - 1].endAngle : -Math.PI / 2;
      const sliceAngle = (slice.percent / 100) * Math.PI * 2;
      const endAngle = cursor + sliceAngle;
      const midAngle = (cursor + endAngle) / 2;
      acc.push({
        ...slice,
        endAngle,
        path: slicePath(cursor, endAngle),
        labelPoint: {
          x: CENTER + RADIUS * 0.65 * Math.cos(midAngle),
          y: CENTER + RADIUS * 0.65 * Math.sin(midAngle),
        },
      });
      return acc;
    },
    []
  );

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-4 sm:flex-row sm:gap-0">
        <div className="flex flex-col items-center sm:w-1/3 sm:shrink-0 sm:border-r sm:border-neutral-100 sm:pr-4">
          <p className="self-start text-xs font-medium uppercase tracking-wide text-neutral-500">
            Progreso del día
          </p>
          {total === 0 ? (
            <p className="mt-6 text-center text-sm text-neutral-500">
              Todavía no hay registros este día.
            </p>
          ) : (
            <div className="mt-3 shrink-0">
              <svg
                width={SIZE}
                height={SIZE}
                viewBox={`0 0 ${SIZE} ${SIZE}`}
                role="img"
                aria-label="Distribución de macronutrientes del día"
              >
                {drawnSlices.map((slice) => (
                  <path
                    key={slice.key}
                    d={slice.path}
                    style={{ fill: MACRO_COLORS[slice.key] }}
                    stroke="#fcfcfb"
                    strokeWidth={2}
                  />
                ))}
                {drawnSlices
                  .filter((slice) => slice.percent >= LABEL_MIN_PERCENT)
                  .map((slice) => (
                    <text
                      key={slice.key}
                      x={slice.labelPoint.x}
                      y={slice.labelPoint.y}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontSize={12}
                      fontWeight={600}
                      fill="#ffffff"
                      stroke="rgba(11,11,11,0.45)"
                      strokeWidth={3}
                      paintOrder="stroke"
                    >
                      {Math.round(slice.percent)}%
                    </text>
                  ))}
              </svg>
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-3 sm:pl-6">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
            Distribución de macronutrientes
          </p>
          {BARS.map((bar) => {
            const goal = targets.macros[bar.goalKey];
            const consumed = Math.round(day[bar.key]);
            const percent = goal > 0 ? Math.min(100, (consumed / goal) * 100) : 0;
            return (
              <div key={bar.key}>
                <div className="flex justify-between text-xs sm:text-sm">
                  <span className="font-medium text-neutral-700">{bar.label}</span>
                  <span className="tabular-nums text-neutral-500">
                    {consumed} / {goal} g
                  </span>
                </div>
                <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-neutral-100">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${percent}%`, backgroundColor: bar.color }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {(day.estimated || day.otherKcal > 0) && (
        <p className="text-xs text-neutral-500">
          {day.estimated && "Algunos alimentos no tienen macros guardados y se estimaron por su tipo. "}
          {day.otherKcal > 0 &&
            `${Math.round(day.otherKcal)} kcal de Cheat Meal no se cuentan en los macros.`}
        </p>
      )}

      <dl className="grid grid-cols-2 gap-3 border-t border-neutral-100 pt-3 text-xs sm:grid-cols-4 sm:text-sm">
        <div className="min-w-0">
          <dt className="text-xs text-neutral-500">Metabolismo basal</dt>
          <dd className="font-semibold text-neutral-800">{targets.bmr} kcal</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-neutral-500">
            Mantenimiento{targets.maintenanceSource === "adaptive" ? " (ajustado)" : ""}
          </dt>
          <dd className="font-semibold text-neutral-800">{targets.maintenanceCalories} kcal</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-neutral-500">Agua recomendada</dt>
          <dd className="font-semibold text-neutral-800">
            {(targets.waterMl / 1000).toFixed(2)} L
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-neutral-500">Ritmo estimado</dt>
          <dd className="font-semibold text-neutral-800">
            {targets.weeklyChangeKg > 0 ? "+" : ""}
            {targets.weeklyChangeKg} kg/sem
          </dd>
        </div>
      </dl>

      {targets.weeksToTarget != null && targets.weeksToTarget > 0 && (
        <p className="text-xs sm:text-sm text-neutral-600">
          Peso objetivo en ~{targets.weeksToTarget} semanas a este ritmo.
        </p>
      )}

      {targets.warnings.map((w) => (
        <p key={w} className="flex items-start gap-1.5 rounded-lg bg-sun-50 p-2 text-xs text-sun-800">
          <AlertIcon size={14} className="mt-px shrink-0" />
          <span>{w}</span>
        </p>
      ))}
      {targets.notes.map((n) => (
        <p key={n} className="text-xs text-neutral-500">
          {n}
        </p>
      ))}
    </div>
  );
}
