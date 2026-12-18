import { prisma } from "./db";
import type { ServingUnit } from "@/generated/prisma/enums";

export type FoodIdentity = {
  name: string;
  servingUnit: ServingUnit;
  calories: number;
  protein?: number | null;
  carbs?: number | null;
  fat?: number | null;
};

/**
 * Un alimento es duplicado solo si coincide con otro visible para el usuario (propio o del catálogo)
 * en nombre, unidad de porción, calorías y macros. Categoría, tipo e ícono no cuentan.
 * Un macro sin valor equivale a null.
 */
export function findIdenticalFood(identity: FoodIdentity, userId: string, excludeId?: string) {
  return prisma.food.findFirst({
    where: {
      name: identity.name,
      servingUnit: identity.servingUnit,
      calories: identity.calories,
      protein: identity.protein ?? null,
      carbs: identity.carbs ?? null,
      fat: identity.fat ?? null,
      OR: [{ userId: null }, { userId }],
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
  });
}
