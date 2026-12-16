import type { Food } from "@/generated/prisma/client";
import type { FoodEntryWithFood } from "@/lib/types";

/*
 * Fábricas de datos de prueba: devuelven un objeto COMPLETO y válido con valores neutros, y cada
 * test sobrescribe solo lo que le importa. Así el lector ve de un vistazo qué dato causa el resultado.
 */

export function makeFood(overrides: Partial<Food> = {}): Food {
  return {
    id: "food-1",
    userId: null,
    name: "Alimento de prueba",
    category: "Prueba",
    icon: "x",
    servingUnit: "GRAMS_100",
    foodType: "CARBOHIDRATOS",
    calories: 200,
    protein: null,
    carbs: null,
    fat: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

export function makeEntry(overrides: Partial<FoodEntryWithFood> = {}): FoodEntryWithFood {
  return {
    id: "entry-1",
    profileId: "profile-1",
    foodId: null,
    mealSlot: "LUNCH",
    quantity: null,
    freeDescription: null,
    calories: 0,
    portions: null,
    icon: null,
    protein: null,
    carbs: null,
    fat: null,
    date: "2026-12-15",
    createdAt: new Date("2026-12-15T12:00:00Z"),
    food: null,
    ...overrides,
  };
}
