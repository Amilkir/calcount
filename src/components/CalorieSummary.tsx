export default function CalorieSummary({
  consumed,
  goalCalories,
}: {
  consumed: number;
  goalCalories: number;
}) {
  const remaining = Math.round(goalCalories - consumed);
  const percent = goalCalories > 0 ? Math.min(100, Math.round((consumed / goalCalories) * 100)) : 0;
  const over = remaining < 0;
  const ratio = goalCalories > 0 ? consumed / goalCalories : 0;
  // Verde hasta 100% inclusive, amarillo entre 100% y 110%, rojo por encima de 110%.
  const level = ratio > 1.1 ? "danger" : ratio > 1 ? "warn" : "ok";
  const numberColor = { ok: "text-lagoon-700", warn: "text-sun-700", danger: "text-danger-600" }[level];
  const barColor = { ok: "bg-lagoon-500", warn: "bg-sun-500", danger: "bg-danger-500" }[level];

  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4 sm:p-6 shadow-md shadow-brand-600/5">
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <p className="text-xs sm:text-sm text-neutral-500">Calorías restantes hoy</p>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span
              className={`font-display text-4xl sm:text-5xl font-semibold tabular-nums ${numberColor}`}
            >
              {remaining}
            </span>
            <span className="text-base sm:text-lg font-normal text-neutral-500">kcal</span>
            {over && (
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                  level === "danger" ? "bg-danger-50 text-danger-600" : "bg-sun-50 text-sun-800"
                }`}
              >
                excedido
              </span>
            )}
          </div>
        </div>
        <div className="text-right text-xs sm:text-sm text-neutral-500">
          <p>
            Consumido: <span className="font-semibold text-neutral-800">{Math.round(consumed)}</span> kcal
          </p>
          <p>
            Meta: <span className="font-semibold text-neutral-800">{Math.round(goalCalories)}</span> kcal
          </p>
        </div>
      </div>
      <div className="mt-4 h-3 w-full overflow-hidden rounded-full bg-neutral-100">
        <div
          className={`h-full rounded-full transition-all ${barColor}`}
          style={{ width: `${over ? 100 : percent}%` }}
        />
      </div>
    </div>
  );
}
