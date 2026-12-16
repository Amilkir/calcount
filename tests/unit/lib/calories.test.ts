import { describe, expect, it } from "vitest";
import { calculateCalorieTargets, type CalorieInput } from "@/lib/calories";

// Perfil base reutilizable: hombre de 30 años, 175 cm, 80 kg, modo simple.
// Los tests parten de él y cambian solo lo que quieren probar.
const baseInput: CalorieInput = {
  sex: "MALE",
  age: 30,
  heightCm: 175,
  weightKg: 80,
  activityLevel: "SEDENTARY",
  activityMode: "SIMPLE",
  goal: "DEFICIT",
};

describe("calculateCalorieTargets · BMR y mantenimiento", () => {
  it("calcula el BMR con Mifflin-St Jeor para un hombre", () => {
    // 10*80 + 6.25*175 - 5*30 + 5 = 1748.75
    const result = calculateCalorieTargets(baseInput);

    expect(result.bmrFormulaUsed).toBe("MIFFLIN");
    expect(result.bmr).toBe(1749);
  });

  it("en modo simple el mantenimiento es BMR × 1.2, sin importar el nivel de actividad", () => {
    // Regla de negocio confirmada: el ejercicio se suma el día que se marca en "Hoy",
    // no entra en la meta base.
    const sedentary = calculateCalorieTargets({ ...baseInput, activityLevel: "SEDENTARY" });
    const active = calculateCalorieTargets({ ...baseInput, activityLevel: "ACTIVE" });

    // 1748.75 × 1.2 = 2098.5 exacto; Math.round lo redondea hacia arriba.
    expect(sedentary.maintenanceCalories).toBe(2099);
    expect(active.maintenanceCalories).toBe(sedentary.maintenanceCalories);
  });
});
