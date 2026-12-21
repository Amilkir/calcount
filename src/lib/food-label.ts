import type { Food } from "./types";
import { normalizeText } from "./text";
import { SERVING_UNIT_LABELS } from "./labels";

type FoodLike = Pick<Food, "id" | "name" | "servingUnit" | "calories" | "protein" | "carbs" | "fat">;

const grams = (value: number | null) => (value == null ? "–" : String(Math.round(value * 10) / 10));

/**
 * Texto que distingue a los alimentos que comparten nombre: calorías y unidad de porción, y los
 * macros cuando eso tampoco alcanza. Los alimentos con nombre único no aparecen en el resultado.
 */
export function foodDisambiguators(foods: readonly FoodLike[]): Map<string, string> {
  const groups = new Map<string, FoodLike[]>();
  for (const food of foods) {
    const key = normalizeText(food.name.trim());
    groups.set(key, [...(groups.get(key) ?? []), food]);
  }

  const details = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const base = (f: FoodLike) => `${f.calories} kcal ${SERVING_UNIT_LABELS[f.servingUnit]}`;
    for (const food of group) {
      const tied = group.some((other) => other.id !== food.id && base(other) === base(food));
      details.set(
        food.id,
        tied ? `${base(food)} · P ${grams(food.protein)} C ${grams(food.carbs)} G ${grams(food.fat)}` : base(food)
      );
    }
  }
  return details;
}
