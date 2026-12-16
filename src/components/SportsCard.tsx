"use client";

import { useState } from "react";
import { CheckIcon } from "./icons";
import SportIcon from "./SportIcon";
import DecimalInput from "./DecimalInput";
import {
  MAX_SPORT_MINUTES,
  activityLabel,
  sportsBonusKcal,
  type ActivityId,
  type SportDone,
} from "@/lib/sports";

/** Minutos de un entrenamiento o deporte marcado: se editan libremente y se guardan al salir del campo. */
function MinutesInput({
  sport,
  minutes,
  onCommit,
}: {
  sport: ActivityId;
  minutes: number;
  onCommit: (minutes: number) => void;
}) {
  const [draft, setDraft] = useState<number | null>(minutes);
  const [prev, setPrev] = useState(minutes);
  if (prev !== minutes) {
    setPrev(minutes);
    setDraft(minutes);
  }

  function commit() {
    if (draft != null && Number.isInteger(draft) && draft >= 1 && draft <= MAX_SPORT_MINUTES) {
      if (draft !== minutes) onCommit(draft);
    } else {
      setDraft(minutes);
    }
  }

  return (
    <label className="flex items-center gap-1 text-xs text-neutral-500">
      <DecimalInput
        integer
        min={1}
        max={MAX_SPORT_MINUTES}
        value={draft}
        onValueChange={setDraft}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
        aria-label={`Minutos de ${activityLabel(sport)}`}
        className="w-14 rounded-lg border border-neutral-300 px-1.5 py-1 text-sm text-neutral-800"
      />
      min
    </label>
  );
}

export default function SportsCard({
  plan,
  done,
  creditFor,
  onChange,
}: {
  plan: { sport: ActivityId; minutes: number }[];
  done: SportDone[];
  /** Kcal que se sumarían a la meta por `minutes` de `sport`. */
  creditFor: (sport: ActivityId, minutes: number) => number;
  onChange: (done: SportDone[]) => void;
}) {
  // Los entrenamientos y deportes del perfil, más los que se marcaron ese día y ya no están en el perfil.
  const sports: { sport: ActivityId; minutes: number }[] = [
    ...plan.map((p) => ({ sport: p.sport, minutes: p.minutes })),
    ...done.filter((d) => !plan.some((p) => p.sport === d.sport)),
  ];
  const bonus = sportsBonusKcal(done);

  function toggle(sport: ActivityId, minutes: number, checked: boolean) {
    onChange(
      checked
        ? [...done, { sport, minutes, kcal: creditFor(sport, minutes) }]
        : done.filter((d) => d.sport !== sport)
    );
  }

  function setMinutes(sport: ActivityId, minutes: number) {
    onChange(
      done.map((d) => (d.sport === sport ? { sport, minutes, kcal: creditFor(sport, minutes) } : d))
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-neutral-200 bg-white/70 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-neutral-800">Entrenamiento / Deportes</h3>
        {bonus > 0 && (
          <span className="inline-flex items-center gap-1 rounded-md bg-lagoon-100 px-2 py-0.5 text-xs font-semibold text-lagoon-700">
            <CheckIcon size={12} /> +{Math.round(bonus)} kcal a tu meta
          </span>
        )}
      </div>

      <ul className="flex flex-col gap-1">
        {sports.map(({ sport, minutes: planned }) => {
          const entry = done.find((d) => d.sport === sport);
          const checked = entry != null;
          return (
            <li
              key={sport}
              className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg px-2 hover:bg-neutral-50"
            >
              <label
                className="flex min-w-max flex-1 cursor-pointer items-center gap-2"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => toggle(sport, planned, e.target.checked)}
                  className="h-4 w-4 accent-lagoon-600"
                />
                <SportIcon sport={sport} size={16} />
                <span className="text-sm text-neutral-800">{activityLabel(sport)}</span>
              </label>
              {checked ? (
                <span className="ml-auto flex items-center gap-1.5">
                  <MinutesInput
                    sport={sport}
                    minutes={entry.minutes}
                    onCommit={(m) => setMinutes(sport, m)}
                  />
                  <span className="text-right text-xs font-semibold text-lagoon-700 tabular-nums whitespace-nowrap">
                    +{Math.round(entry.kcal)} kcal
                  </span>
                </span>
              ) : (
                <span className="text-xs text-neutral-400">
                  {planned} min · +{creditFor(sport, planned)} kcal
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
