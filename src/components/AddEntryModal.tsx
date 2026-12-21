"use client";

import DecimalInput from "./DecimalInput";
import { normalizeText, sortByNameEs } from "@/lib/text";
import { CheckIcon, CloseIcon } from "./icons";
import Link from "next/link";
import type { Remaining } from "@/lib/autofill";
import AutofillPanel from "./AutofillPanel";
import { useMemo, useState } from "react";
import type { Food } from "@/lib/types";
import { SERVING_UNIT_LABELS } from "@/lib/labels";
import { foodDisambiguators } from "@/lib/food-label";
import { foodMacrosPerServing, type PredominantMacro } from "@/lib/macros";
import {
  PORTION_STEP,
  entryCalories,
  formatGrams,
  formatPortions,
  gramsPerServing,
  gramsToPortions,
  isValidCookedGrams,
  kcalPer100Cooked,
  isValidPortion,
  portionTotals,
  templateCalories,
  type MealTemplateWithItems,
} from "@/lib/meals";

type CustomMacros = { protein: number | null; carbs: number | null; fat: number | null };
const CUSTOM_MACRO_FIELDS: { key: keyof CustomMacros; label: string }[] = [
  { key: "protein", label: "Proteínas (g)" },
  { key: "carbs", label: "Carbos (g)" },
  { key: "fat", label: "Grasas (g)" },
];

// La API acepta hasta 20 alimentos por envío.
const MAX_PLATE = 20;

export type NewEntryPayload =
  | { kind: "food"; foodId: string; quantity: number }
  | { kind: "free"; description: string; calories: number; macro: PredominantMacro }
  // Personalizado: todo escrito a mano, no se calcula nada.
  | {
      kind: "custom";
      description: string;
      calories: number;
      protein: number;
      carbs: number;
      fat: number;
    }
  | { kind: "meal"; mealTemplateId: string; items: { itemId: string; quantity: number }[] }
  | { kind: "portion"; mealTemplateId: string; portions: number }
  // Comida porcionable con peso cocido: gramos cocidos que se comieron.
  | { kind: "portion"; mealTemplateId: string; cookedGrams: number }
  | { kind: "batch"; foods: { foodId: string; quantity: number }[] };

// "CUSTOM": los macros se escriben a mano y no se calcula nada.
type FreeMacroChoice = PredominantMacro | "CUSTOM";

const FREE_MACRO_OPTIONS: {
  key: FreeMacroChoice;
  label: string;
  icon: string;
  desc: string;
}[] = [
  {
    key: "CARBOHIDRATOS",
    label: "Carbohidratos",
    icon: "🍞",
    desc: "Se calcularán gramos de carbohidratos estimados (4 kcal/g).",
  },
  {
    key: "PROTEINAS",
    label: "Proteínas",
    icon: "🥩",
    desc: "Se calcularán gramos de proteína estimados (4 kcal/g).",
  },
  {
    key: "GRASAS",
    label: "Grasas",
    icon: "🥑",
    desc: "Se calcularán gramos de grasa estimados (9 kcal/g).",
  },
  {
    key: "CHEAT_MEAL",
    label: "Cheat Meal",
    icon: "🍔",
    desc: "Comida permitida: se suma a las calorías del día, sin asignarse a un macro específico.",
  },
  {
    key: "CUSTOM",
    label: "Custom",
    icon: "✏️",
    desc: "Escribe tus macros: se suman tal cual, sin calcular nada.",
  },
];

export default function AddEntryModal({
  foods,
  meals,
  remaining,
  mealLabel,
  onClose,
  onSubmit,
}: {
  foods: Food[];
  meals: MealTemplateWithItems[];
  remaining: Remaining;
  mealLabel: string;
  onClose: () => void;
  onSubmit: (payload: NewEntryPayload) => Promise<void>;
}) {
  const [mode, setMode] = useState<"food" | "meal" | "autofill" | "free">("food");
  const [selectedMealId, setSelectedMealId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  // El plato: varios alimentos con su cantidad. null = campo vacío (no se puede agregar aún).
  const [plate, setPlate] = useState<{ foodId: string; quantity: number | null }[]>([]);
  const [description, setDescription] = useState("");
  const [freeCalories, setFreeCalories] = useState<number | null>(null);
  const [freeMacro, setFreeMacro] = useState<FreeMacroChoice>("CHEAT_MEAL");
  const [customMacros, setCustomMacros] = useState<CustomMacros>({
    protein: null,
    carbs: null,
    fat: null,
  });
  const [submitting, setSubmitting] = useState(false);

  const details = useMemo(() => foodDisambiguators(foods), [foods]);
  const withDetail = (food: { id: string; name: string }) =>
    details.has(food.id) ? `${food.name} (${details.get(food.id)})` : food.name;

  const filtered = useMemo(() => {
    const q = normalizeText(search.trim());
    const sorted = sortByNameEs(foods);
    if (!q) return sorted;
    return sorted.filter(
      (f) => normalizeText(f.name).includes(q) || normalizeText(f.category).includes(q)
    );
  }, [foods, search]);

  const plateRows = plate
    .map((row) => {
      const food = foods.find((f) => f.id === row.foodId);
      if (!food) return null;
      const servings = row.quantity ? (food.servingUnit === "UNIT" ? row.quantity : row.quantity / 100) : 0;
      const per = foodMacrosPerServing(food);
      return {
        ...row,
        food,
        calories: per.calories * servings,
        protein: per.protein * servings,
        carbs: per.carbs * servings,
        fat: per.fat * servings,
      };
    })
    .filter((r) => r !== null);

  const plateTotals = plateRows.reduce(
    (t, r) => ({
      calories: t.calories + r.calories,
      protein: t.protein + r.protein,
      carbs: t.carbs + r.carbs,
      fat: t.fat + r.fat,
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0 }
  );

  const plateInvalid =
    plateRows.length === 0 || plateRows.some((r) => r.quantity == null || r.quantity <= 0);

  function addToPlate(food: Food) {
    if (plate.some((r) => r.foodId === food.id) || plate.length >= MAX_PLATE) return;
    setPlate((prev) => [...prev, { foodId: food.id, quantity: food.servingUnit === "UNIT" ? 1 : 100 }]);
  }

  async function handleSubmitFood(e: React.FormEvent) {
    e.preventDefault();
    if (plateInvalid) return;
    setSubmitting(true);
    await onSubmit({
      kind: "batch",
      foods: plateRows.map((r) => ({ foodId: r.foodId, quantity: r.quantity as number })),
    });
    setSubmitting(false);
  }

  const selectedMeal = meals.find((m) => m.id === selectedMealId) ?? null;
  // Cantidades de esta carga (parten de las de la plantilla) y alimentos desmarcados.
  const [mealQuantities, setMealQuantities] = useState<Record<string, number | null>>({});
  const [mealExcluded, setMealExcluded] = useState<Set<string>>(new Set());
  // Comida porcionable: cuántas porciones se comieron (null = campo vacío).
  const [portions, setPortions] = useState<number | null>(1);
  // Comida con peso cocido: se puede cargar por porciones o por gramos cocidos.
  const [byWeight, setByWeight] = useState(false);
  const [cookedGrams, setCookedGrams] = useState<number | null>(null);

  function selectMeal(meal: MealTemplateWithItems) {
    setSelectedMealId(meal.id);
    setMealQuantities(Object.fromEntries(meal.items.map((i) => [i.id, i.quantity])));
    setMealExcluded(new Set());
    setPortions(1);
    setByWeight(meal.cookedWeight != null);
    setCookedGrams(null);
  }

  // Se carga como un solo registro si rinde porciones o si se pesa ya cocida.
  const portionable =
    selectedMeal && (selectedMeal.servings != null || selectedMeal.cookedWeight != null)
      ? selectedMeal
      : null;
  const hasServings = portionable?.servings != null;
  const cookedWeight = portionable?.cookedWeight ?? null;
  const weighing = byWeight && cookedWeight != null;
  const portionsValid = weighing ? isValidCookedGrams(cookedGrams) : isValidPortion(portions);
  const portionPreview =
    portionable && portionsValid
      ? portionTotals(
          portionable,
          weighing
            ? gramsToPortions({ servings: portionable.servings, cookedWeight }, cookedGrams as number)
            : (portions as number)
        )
      : null;

  async function handleSubmitPortions(e: React.FormEvent) {
    e.preventDefault();
    if (!portionable || !portionsValid) return;
    setSubmitting(true);
    await onSubmit(
      weighing
        ? { kind: "portion", mealTemplateId: portionable.id, cookedGrams: cookedGrams as number }
        : { kind: "portion", mealTemplateId: portionable.id, portions: portions as number }
    );
    setSubmitting(false);
  }

  const mealSelection = (selectedMeal?.items ?? [])
    .filter((item) => !mealExcluded.has(item.id))
    .map((item) => ({ item, quantity: mealQuantities[item.id] ?? null }));
  const mealInvalid =
    mealSelection.length === 0 || mealSelection.some((s) => s.quantity == null || s.quantity <= 0);
  const mealTotal = mealSelection.reduce(
    (sum, s) => sum + (s.quantity ? entryCalories(s.item.food, s.quantity) : 0),
    0
  );

  async function handleSubmitMeal(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedMeal || mealInvalid) return;
    setSubmitting(true);
    await onSubmit({
      kind: "meal",
      mealTemplateId: selectedMeal.id,
      items: mealSelection.map((s) => ({ itemId: s.item.id, quantity: s.quantity as number })),
    });
    setSubmitting(false);
  }

  const freeInvalid = !description.trim() || freeCalories == null || freeCalories <= 0;

  async function handleSubmitFree(e: React.FormEvent) {
    e.preventDefault();
    if (freeInvalid || freeCalories == null) return;
    setSubmitting(true);
    await onSubmit(
      freeMacro === "CUSTOM"
        ? {
            kind: "custom",
            description: description.trim(),
            calories: freeCalories,
            protein: customMacros.protein ?? 0,
            carbs: customMacros.carbs ?? 0,
            fat: customMacros.fat ?? 0,
          }
        : {
            kind: "free",
            description: description.trim(),
            calories: freeCalories,
            macro: freeMacro,
          }
    );
    setSubmitting(false);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-3 sm:px-4 pt-[4vh] sm:pt-[6vh] pb-3 sm:pb-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Agregar a ${mealLabel}`}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-4 sm:p-6 shadow-lg"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base sm:text-lg font-semibold">Agregar a {mealLabel}</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-neutral-600"
            aria-label="Cerrar"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="mt-4 flex gap-1 rounded-full bg-neutral-100 p-1 text-xs sm:text-sm font-semibold">
          <button
            type="button"
            onClick={() => setMode("food")}
            className={`flex-auto whitespace-nowrap rounded-full px-2 py-1.5 transition-colors ${
              mode === "food" ? "bg-white shadow-sm text-brand-700" : "text-neutral-500"
            }`}
          >
            Alimento
          </button>
          <button
            type="button"
            onClick={() => setMode("meal")}
            className={`flex-auto whitespace-nowrap rounded-full px-2 py-1.5 transition-colors ${
              mode === "meal" ? "bg-white shadow-sm text-brand-700" : "text-neutral-500"
            }`}
          >
            Comidas
          </button>
          <button
            type="button"
            onClick={() => setMode("autofill")}
            className={`flex-auto whitespace-nowrap rounded-full px-2 py-1.5 transition-colors ${
              mode === "autofill" ? "bg-white shadow-sm text-brand-700" : "text-neutral-500"
            }`}
          >
            Autocompletar
          </button>
          <button
            type="button"
            onClick={() => setMode("free")}
            className={`flex-auto whitespace-nowrap rounded-full px-2 py-1.5 transition-colors ${
              mode === "free" ? "bg-white shadow-sm text-brand-700" : "text-neutral-500"
            }`}
          >
            Libre
          </button>
        </div>

        {mode === "autofill" ? (
          <AutofillPanel
            foods={foods}
            remaining={remaining}
            onSubmit={(items) => onSubmit({ kind: "batch", foods: items })}
          />
        ) : mode === "meal" ? (
          !selectedMeal ? (
            <div className="mt-4 max-h-80 overflow-y-auto rounded-lg border border-neutral-100">
              {meals.length === 0 && (
                <p className="p-4 text-sm text-neutral-500">
                  No tienes comidas guardadas. Créalas en{" "}
                  <Link href="/foods" className="font-semibold text-brand-700 hover:underline">
                    Alimentos → Comidas
                  </Link>
                  .
                </p>
              )}
              {meals.map((meal) => (
                <button
                  type="button"
                  key={meal.id}
                  onClick={() => selectMeal(meal)}
                  className="flex w-full items-center gap-3 border-b border-neutral-100 px-3 py-2 text-left last:border-none hover:bg-neutral-50"
                >
                  <span className="text-xl shrink-0">{meal.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-neutral-800">{meal.name}</span>
                    <span className="block truncate text-xs text-neutral-500">
                      {meal.servings != null
                        ? `Rinde ${meal.servings} porciones`
                        : meal.cookedWeight != null
                          ? `Se pesa cocida · ${formatGrams(meal.cookedWeight)} en total`
                          : meal.items.map((i) => i.food.name).join(", ")}
                    </span>
                  </span>
                  <span className="shrink-0 whitespace-nowrap text-xs text-neutral-500">
                    {meal.servings != null
                      ? `${Math.round(templateCalories(meal) / meal.servings)} kcal/porción`
                      : meal.cookedWeight != null
                        ? `${Math.round(kcalPer100Cooked(templateCalories(meal), meal.cookedWeight))} kcal/100 g`
                      : `${Math.round(templateCalories(meal))} kcal`}
                  </span>
                </button>
              ))}
            </div>
          ) : portionable ? (
            <form onSubmit={handleSubmitPortions} className="mt-4 flex flex-col gap-4">
              <div className="flex items-center gap-3 rounded-lg bg-neutral-50 p-3">
                <span className="text-2xl">{portionable.icon}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{portionable.name}</p>
                  <p className="text-xs text-neutral-500">
                    {hasServings ? (
                      <>
                        Rinde {portionable.servings} porciones ·{" "}
                        {Math.round(templateCalories(portionable) / portionable.servings!)} kcal por
                        porción
                        {gramsPerServing(portionable) != null && (
                          <> · {formatGrams(gramsPerServing(portionable)!)} cocidos c/u</>
                        )}
                      </>
                    ) : (
                      <>
                        Pesa {formatGrams(cookedWeight!)} cocida ·{" "}
                        {Math.round(kcalPer100Cooked(templateCalories(portionable), cookedWeight!))}{" "}
                        kcal por 100 g
                      </>
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMealId(null)}
                  className="text-xs font-semibold text-brand-700 hover:underline"
                >
                  Cambiar
                </button>
              </div>

              {cookedWeight != null && hasServings && (
                <div className="flex gap-1 rounded-full bg-neutral-100 p-1 text-xs font-semibold">
                  {[
                    { key: true, label: "Gramos cocidos" },
                    { key: false, label: "Porciones" },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setByWeight(opt.key)}
                      className={`flex-1 rounded-full px-2 py-1.5 transition-colors ${
                        byWeight === opt.key ? "bg-white shadow-sm text-brand-700" : "text-neutral-500"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              {weighing ? (
                <>
                  <label className="flex flex-wrap items-center gap-2 text-sm font-medium text-neutral-700">
                    ¿Cuántos gramos (ya cocidos) te serviste?
                    <span className="flex items-center gap-1">
                      <DecimalInput
                        min={0.1}
                        value={cookedGrams}
                        onValueChange={setCookedGrams}
                        aria-label="Gramos cocidos consumidos"
                        className="w-24 rounded-lg border border-neutral-300 px-2 py-1 text-sm"
                        autoFocus
                        required
                      />
                      <span className="text-xs text-neutral-500">g</span>
                    </span>
                  </label>
                  <p className="text-xs text-neutral-500">
                    Toda la receta pesa {formatGrams(cookedWeight)} cocida. Pon tu plato en la
                    balanza, márcala en cero y sírvete.
                    {portionPreview && hasServings && (
                      <>
                        {" "}
                        Eso equivale a ≈{" "}
                        {formatPortions(
                          Math.round(
                            gramsToPortions(
                              { servings: portionable.servings, cookedWeight },
                              cookedGrams as number
                            ) * 10
                          ) / 10
                        )}
                        .
                      </>
                    )}
                  </p>
                </>
              ) : (
                <>
                  <label className="flex flex-wrap items-center gap-2 text-sm font-medium text-neutral-700">
                    ¿Cuántas porciones comiste?
                    <DecimalInput
                      min={PORTION_STEP}
                      value={portions}
                      onValueChange={setPortions}
                      aria-label="Porciones consumidas"
                      className="w-20 rounded-lg border border-neutral-300 px-2 py-1 text-sm"
                      autoFocus
                      required
                    />
                  </label>
                  {portions != null && !portionsValid && (
                    <p className="text-xs text-danger-600">Usa porciones enteras o medias (ej.: 1, 1,5, 2).</p>
                  )}
                  {portionsValid && gramsPerServing(portionable) != null && (
                    <p className="text-xs text-neutral-500">
                      Sírvete ≈ {formatGrams(gramsPerServing(portionable)! * (portions as number))}{" "}
                      ya cocidos.
                    </p>
                  )}
                </>
              )}

              {portionPreview && (
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-lg border border-neutral-200 px-3 py-2 text-sm">
                  <span className="font-semibold text-neutral-900">
                    {Math.round(portionPreview.calories)} kcal
                  </span>
                  <span className="text-xs text-neutral-500">
                    P {Math.round(portionPreview.protein)} g · C {Math.round(portionPreview.carbs)} g · G{" "}
                    {Math.round(portionPreview.fat)} g
                  </span>
                </div>
              )}

              <p className="text-xs text-neutral-500">
                Se carga como un solo registro. Si después editas la receta, lo que ya registraste no
                cambia.
              </p>

              <button type="submit" disabled={submitting || !portionsValid} className="btn-primary">
                {submitting
                  ? "Agregando..."
                  : portionsValid
                    ? `Agregar ${weighing ? `${formatGrams(cookedGrams as number)} cocidos` : formatPortions(portions as number)}`
                    : "Agregar"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSubmitMeal} className="mt-4 flex flex-col gap-4">
              <div className="flex items-center gap-3 rounded-lg bg-neutral-50 p-3">
                <span className="text-2xl">{selectedMeal.icon}</span>
                <p className="flex-1 text-sm font-medium">{selectedMeal.name}</p>
                <button
                  type="button"
                  onClick={() => setSelectedMealId(null)}
                  className="text-xs font-semibold text-brand-700 hover:underline"
                >
                  Cambiar
                </button>
              </div>

              <p className="text-xs text-neutral-500">
                Ajusta las cantidades de hoy o desmarca lo que no comiste. La comida guardada no cambia.
              </p>

              <ul className="flex max-h-72 flex-col divide-y divide-neutral-100 overflow-y-auto text-sm">
                {selectedMeal.items.map((item) => {
                  const included = !mealExcluded.has(item.id);
                  const qty = mealQuantities[item.id] ?? null;
                  return (
                    <li key={item.id} className="flex items-center gap-2 py-1.5">
                      <input
                        type="checkbox"
                        checked={included}
                        onChange={(e) =>
                          setMealExcluded((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.delete(item.id);
                            else next.add(item.id);
                            return next;
                          })
                        }
                        aria-label={`Incluir ${item.food.name}`}
                        className="h-4 w-4 shrink-0 accent-brand-600"
                      />
                      <span
                        className={`min-w-0 flex-1 truncate ${
                          included ? "text-neutral-700" : "text-neutral-400 line-through"
                        }`}
                      >
                        {item.food.icon} {withDetail(item.food)}
                      </span>
                      <DecimalInput
                        min={0.1}
                        value={qty ?? null}
                        disabled={!included}
                        onValueChange={(next) =>
                          setMealQuantities((prev) => ({
                            ...prev,
                            [item.id]: next,
                          }))
                        }
                        aria-label={`Cantidad de ${item.food.name}`}
                        className="w-16 sm:w-20 rounded-lg border border-neutral-300 px-2 py-1 disabled:opacity-50 text-sm"
                        required={included}
                      />
                      <span className="w-4 text-xs sm:text-sm text-neutral-500">
                        {item.food.servingUnit === "UNIT" ? "u" : "g"}
                      </span>
                      <span className="w-14 sm:w-16 whitespace-nowrap text-right text-xs sm:text-sm text-neutral-500">
                        {included && qty ? `${Math.round(entryCalories(item.food, qty))} kcal` : "–"}
                      </span>
                    </li>
                  );
                })}
              </ul>

              <p className="text-sm text-neutral-600">
                Total:{" "}
                <span className="font-semibold text-neutral-900">{Math.round(mealTotal)} kcal</span>
              </p>

              <button type="submit" disabled={submitting || mealInvalid} className="btn-primary">
                {submitting
                  ? "Agregando..."
                  : `Agregar ${mealSelection.length} ${
                      mealSelection.length === 1 ? "alimento" : "alimentos"
                    }`}
              </button>
            </form>
          )
        ) : mode === "food" ? (
          <form onSubmit={handleSubmitFood} className="mt-4 flex flex-col gap-3">
            <input
              autoFocus
              type="text"
              placeholder="Buscar alimento..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Buscar alimento"
              className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
            {/* Tocar un alimento lo suma al plato; los que ya están se marcan. */}
            <div
              className={`overflow-y-auto rounded-lg border border-neutral-100 ${
                plateRows.length > 0 ? "max-h-48" : "max-h-72"
              }`}
            >
              {filtered.length === 0 && (
                <p className="p-4 text-sm text-neutral-400">No se encontraron alimentos.</p>
              )}
              {filtered.map((food) => {
                const inPlate = plate.some((r) => r.foodId === food.id);
                return (
                  <button
                    type="button"
                    key={food.id}
                    onClick={() => addToPlate(food)}
                    disabled={inPlate}
                    aria-label={inPlate ? `${food.name} (ya en el plato)` : `Sumar ${food.name}`}
                    className={`flex w-full items-center gap-2 sm:gap-3 border-b border-neutral-100 px-3 py-2 text-left last:border-none ${
                      inPlate ? "cursor-default bg-lagoon-50" : "hover:bg-neutral-50"
                    }`}
                  >
                    <span className="text-xl shrink-0">{food.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-neutral-800">
                        {food.name}
                      </span>
                      <span className="block truncate text-xs text-neutral-400">
                        {food.category}
                        {details.has(food.id) && ` · ${details.get(food.id)}`}
                      </span>
                    </span>
                    {inPlate ? (
                      <CheckIcon className="shrink-0 text-lagoon-700" />
                    ) : (
                      <span className="shrink-0 whitespace-nowrap text-xs text-neutral-500">
                        {food.calories} kcal {SERVING_UNIT_LABELS[food.servingUnit]}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {plateRows.length === 0 ? (
              <p className="text-xs text-neutral-500">
                Toca los alimentos que vas a comer; puedes sumar varios y ajustar cada cantidad antes de
                agregarlos.
              </p>
            ) : (
              <div className="flex flex-col rounded-lg border border-neutral-200">
                <ul className="flex flex-col divide-y divide-neutral-100 px-3 text-sm">
                  {plateRows.map((row) => (
                    <li key={row.foodId} className="flex items-center gap-2 py-2">
                      <span className="min-w-0 flex-1 truncate text-neutral-800">
                        {row.food.icon} {withDetail(row.food)}
                      </span>
                      <DecimalInput
                        min={row.food.servingUnit === "UNIT" ? 0.5 : 1}
                        value={row.quantity ?? null}
                        onValueChange={(value) => {
                          setPlate((prev) =>
                            prev.map((r) => (r.foodId === row.foodId ? { ...r, quantity: value } : r))
                          );
                        }}
                        aria-label={`Cantidad de ${row.food.name}`}
                        className="w-16 sm:w-20 rounded-lg border border-neutral-300 px-2 py-1 text-sm"
                      />
                      <span className="w-4 text-xs sm:text-sm text-neutral-500">
                        {row.food.servingUnit === "UNIT" ? "u" : "g"}
                      </span>
                      <span className="w-14 sm:w-16 whitespace-nowrap text-right tabular-nums text-xs sm:text-sm text-neutral-500">
                        {row.quantity ? `${Math.round(row.calories)} kcal` : "–"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPlate((prev) => prev.filter((r) => r.foodId !== row.foodId))}
                        aria-label={`Quitar ${row.food.name}`}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-danger-50 hover:text-danger-600"
                      >
                        <CloseIcon />
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-neutral-200 bg-neutral-50 px-3 py-2 text-xs sm:text-sm">
                  <span className="font-semibold text-neutral-900">
                    Total {Math.round(plateTotals.calories)} kcal
                  </span>
                  <span className="text-xs text-neutral-500">
                    P {Math.round(plateTotals.protein)} g · C {Math.round(plateTotals.carbs)} g · G{" "}
                    {Math.round(plateTotals.fat)} g
                  </span>
                </div>
              </div>
            )}

            <button type="submit" disabled={submitting || plateInvalid} className="btn-primary">
              {submitting
                ? "Agregando..."
                : plateRows.length > 1
                  ? `Agregar ${plateRows.length} alimentos`
                  : "Agregar"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleSubmitFree} className="mt-4 flex flex-col gap-4">
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-neutral-700">Descripción</span>
              <input
                autoFocus
                type="text"
                placeholder="Ej. Pizza, pollo frito, galletas..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                required
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-neutral-700">Calorías</span>
              <DecimalInput
                integer
                min={1}
                value={freeCalories}
                onValueChange={setFreeCalories}
                className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                required
              />
            </label>

            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-neutral-700">
                Macronutriente predominante / Tipo
              </span>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {FREE_MACRO_OPTIONS.map((item) => {
                  const isSelected = freeMacro === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setFreeMacro(item.key)}
                      className={`flex flex-col items-center justify-center rounded-xl border p-2 text-center text-xs font-semibold transition-all ${
                        isSelected
                          ? "border-brand-600 bg-brand-50 text-brand-700 shadow-sm"
                          : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"
                      }`}
                    >
                      <span className="text-lg">{item.icon}</span>
                      <span className="mt-1 leading-tight">{item.label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-neutral-500">
                {FREE_MACRO_OPTIONS.find((o) => o.key === freeMacro)?.desc}
              </p>
            </div>

            {freeMacro === "CUSTOM" && (
              <div className="grid grid-cols-3 gap-2">
                {CUSTOM_MACRO_FIELDS.map(({ key, label }) => (
                  <label key={key} className="flex flex-col gap-1">
                    <span className="text-sm font-medium text-neutral-700">{label}</span>
                    <DecimalInput
                      min={0}
                      placeholder="0"
                      value={customMacros[key]}
                      onValueChange={(v) => setCustomMacros((m) => ({ ...m, [key]: v }))}
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                    />
                  </label>
                ))}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || freeInvalid}
              className="btn-primary"
            >
              {submitting ? "Agregando..." : "Agregar"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
