import { CapsuleIcon, CheckIcon, MinusIcon, PlusIcon } from "./icons";
import { groupDoses } from "@/lib/supplements";

export default function SupplementsCard({
  supplements,
  taken,
  onToggle,
}: {
  /** Dosis del día (una por toma), ver lib/supplements.ts. */
  supplements: string[];
  taken: string[];
  onToggle: (supplement: string, checked: boolean) => void;
}) {
  const takenCount = supplements.filter((s) => taken.includes(s)).length;
  const allTaken = takenCount === supplements.length;
  const pendingCount = supplements.length - takenCount;

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-neutral-200 bg-white/70 p-4">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 font-semibold text-neutral-800">
          <CapsuleIcon className="text-grape-500" />
          Suplementos
        </h3>
        <span
          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${
            allTaken ? "bg-lagoon-100 text-lagoon-700" : "bg-grape-100 text-grape-500"
          }`}
        >
          {allTaken ? (
            <>
              <CheckIcon size={12} /> Todos tomados
            </>
          ) : (
            `Faltan ${pendingCount} ${pendingCount === 1 ? "toma" : "tomas"}`
          )}
        </span>
      </div>

      <ul className="flex flex-col divide-y divide-neutral-100">
        {groupDoses(supplements).map(({ base, label, doses }) => {
          const count = doses.filter((d) => taken.includes(d)).length;
          const total = doses.length;
          const complete = count === total;
          const missing = total - count;
          const nextDose = doses.find((d) => !taken.includes(d));
          const lastTaken = [...doses].reverse().find((d) => taken.includes(d));

          return (
            <li key={base} className="flex min-h-14 items-center gap-3">
              <div className="flex min-w-0 flex-1 flex-col justify-center">
                <span
                  className={`text-sm ${complete ? "text-neutral-500" : "text-neutral-800"}`}
                >
                  {label}
                </span>
                {total > 1 && !complete && (
                  <span className="text-xs font-semibold text-sun-700">
                    {missing === 1 ? "Falta 1 toma" : `Faltan ${missing} tomas`}
                  </span>
                )}
              </div>

              <div role="group" aria-label={label} className="flex shrink-0 items-center gap-2.5">
                <span
                  aria-live="polite"
                  className="min-w-9 text-right text-[13px] font-bold text-neutral-400 tabular-nums"
                >
                  {count}/{total}
                </span>
                <span className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => lastTaken && onToggle(lastTaken, false)}
                    disabled={count === 0}
                    aria-label={`Quitar una toma de ${label}`}
                    className="flex h-8 w-8 items-center justify-center rounded-full border-[1.5px] border-neutral-300 bg-white text-neutral-700 transition-colors hover:bg-neutral-50 disabled:opacity-40 disabled:hover:bg-white"
                  >
                    <MinusIcon size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => nextDose && onToggle(nextDose, true)}
                    disabled={complete}
                    aria-label={
                      complete ? `${label}: todas las tomas marcadas` : `Marcar una toma de ${label}`
                    }
                    className={`flex h-8 w-8 items-center justify-center rounded-full border-[1.5px] transition-colors ${
                      complete
                        ? "border-lagoon-500 bg-lagoon-600 text-white"
                        : "border-grape-500/40 bg-grape-100 text-grape-500 hover:border-grape-500"
                    }`}
                  >
                    {complete ? <CheckIcon size={14} /> : <PlusIcon size={14} />}
                  </button>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
