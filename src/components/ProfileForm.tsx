"use client";

import DecimalInput from "./DecimalInput";
import { compareEs } from "@/lib/text";
import { AlertIcon, CheckIcon, CloseIcon } from "./icons";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  ActivityLevel,
  ActivityMode,
  BmrFormula,
  Climate,
  Goal,
  JobActivity,
  MacroPreset,
  PhysiologicalState,
  Sex,
  StressLevel,
  ThyroidCondition,
  WorkoutType,
} from "@/generated/prisma/enums";
import {
  ACTIVITY_LEVEL_LABELS,
  ACTIVITY_MODE_DESCRIPTIONS,
  ACTIVITY_MODE_LABELS,
  BMR_FORMULA_DESCRIPTIONS,
  BMR_FORMULA_LABELS,
  CLIMATE_LABELS,
  GOAL_LABELS,
  JOB_ACTIVITY_LABELS,
  MACRO_PRESET_DESCRIPTIONS,
  MACRO_PRESET_LABELS,
  PHYSIOLOGICAL_STATE_LABELS,
  SEX_LABELS,
  STRESS_LABELS,
  THYROID_LABELS,
  WORKOUT_TYPE_LABELS,
} from "@/lib/labels";
import { calculateCalorieTargets, targetForGoal } from "@/lib/calories";
import {
  MAX_CUSTOM_SUPPLEMENT_LENGTH,
  MAX_SUPPLEMENT_TIMES,
  SUPPLEMENTS,
  SUPPLEMENT_LABELS,
  customSupplementId,
  isSupplement,
  supplementLabel,
  type Supplement,
  type SupplementPlan,
} from "@/lib/supplements";
import SportIcon from "./SportIcon";
import {
  DEFAULT_SPORT_MINUTES,
  MAX_SPORTS,
  MAX_SPORT_MINUTES,
  SPORTS,
  SPORT_LABELS,
  sportCreditKcal,
  type Sport,
  type SportPlan,
} from "@/lib/sports";

/** Fila de suplemento del formulario; "" es una fila nueva sin elegir todavía. */
const OTHER_SUPPLEMENT = "OTHER";
type SupplementRow = {
  choice: Supplement | typeof OTHER_SUPPLEMENT | "";
  customName: string;
  times: number;
};

const newSupplementRow = (): SupplementRow => ({ choice: "", customName: "", times: 1 });

function planToRow({ id, times }: SupplementPlan): SupplementRow {
  return isSupplement(id)
    ? { choice: id, customName: "", times }
    : { choice: OTHER_SUPPLEMENT, customName: supplementLabel(id), times };
}

/** El suplemento del plan que representa la fila; null si todavía está incompleta. */
function rowToPlan(row: SupplementRow): SupplementPlan | null {
  if (row.choice === "") return null;
  if (row.choice === OTHER_SUPPLEMENT) {
    const name = row.customName.trim();
    return name ? { id: customSupplementId(name), times: row.times } : null;
  }
  return { id: row.choice, times: row.times };
}

/** Fila de deporte del formulario; "" es una fila nueva sin deporte elegido todavía. */
type SportRow = Omit<SportPlan, "sport"> & { sport: Sport | "" };

const newSportRow = (): SportRow => ({ sport: "", minutes: DEFAULT_SPORT_MINUTES, perWeek: 1 });
import {
  DEFAULT_PROFILE_VALUES,
  type ProfileFormValues,
} from "@/lib/profile-form";

export type { ProfileFormValues };

export const MAX_NAME_LENGTH = 50;

export const INPUT_CLASS = "rounded-lg border border-neutral-300 px-3 py-2";

type WizardTab = "body" | "metabolism" | "activity" | "goal";

const WIZARD_TABS: { id: WizardTab; label: string }[] = [
  { id: "body", label: "Composición corporal" },
  { id: "metabolism", label: "Metabolismo y salud" },
  { id: "activity", label: "Actividad y deportes" },
  { id: "goal", label: "Objetivo y nutrición" },
];

export function Field({
  label,
  hint,
  className = "",
  required = false,
  hideLabel = false,
  children,
}: {
  label: string;
  hint?: string;
  className?: string;
  required?: boolean;
  /** Oculta el rótulo en pantalla pero lo conserva para lectores de pantalla. */
  hideLabel?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className={`flex flex-col gap-1 ${className}`}>
      <span className={`text-sm font-medium text-neutral-700 ${hideLabel ? "sr-only" : ""}`}>
        {label}
        {required && (
          <span className="ml-0.5 text-danger-600" aria-hidden="true">
            *
          </span>
        )}
      </span>
      {children}
      {hint && <span className="text-xs text-neutral-500">{hint}</span>}
    </label>
  );
}

export function NumberField({
  label,
  hint,
  value,
  onChange,
  optional = false,
  hideOptionalTag = false,
  ...inputProps
}: {
  label: string;
  hint?: string;
  value: number | null;
  onChange: (value: number | null) => void;
  optional?: boolean;
  /** Omite "(opcional)" cuando la sección ya lo aclara. */
  hideOptionalTag?: boolean;
  min?: number;
  max?: number;
  integer?: boolean;
  placeholder?: string;
  blockAboveMax?: boolean;
  step?: number;
}) {
  return (
    <Field label={optional && !hideOptionalTag ? `${label} (opcional)` : label} hint={hint} required={!optional}>
      <DecimalInput
        value={value}
        onValueChange={onChange}
        className={INPUT_CLASS}
        required={!optional}
        {...inputProps}
      />
    </Field>
  );
}

export function SelectField<T extends string>({
  label,
  hint,
  value,
  onChange,
  options,
  labels,
  className,
  hideLabel,
}: {
  label: string;
  hint?: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly T[];
  labels: Record<T, string>;
  className?: string;
  hideLabel?: boolean;
}) {
  return (
    <Field label={label} hint={hint} className={className} hideLabel={hideLabel}>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className={INPUT_CLASS}
      >
        {options.map((o) => (
          <option key={o} value={o}>
            {labels[o]}
          </option>
        ))}
      </select>
    </Field>
  );
}

function CheckboxField({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2 sm:col-span-2">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 h-4 w-4"
      />
      <span className="flex flex-col">
        <span className="text-sm font-medium text-neutral-700">{label}</span>
        {hint && <span className="text-xs text-neutral-500">{hint}</span>}
      </span>
    </label>
  );
}

function Section({
  title,
  description,
  bare = false,
  children,
}: {
  title: string;
  description?: string;
  /** Solo los campos, sin título: para agruparlos bajo el título de otra sección. */
  bare?: boolean;
  children: React.ReactNode;
}) {
  if (bare) return <>{children}</>;
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-base font-semibold text-neutral-900">{title}</legend>
      {description && <p className="mt-1 text-xs text-neutral-500">{description}</p>}
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

export default function ProfileForm({
  mode,
  profileId,
  initialValues,
  hideBasics = false,
  onComplete,
}: {
  mode: "create" | "edit";
  profileId?: string;
  initialValues?: ProfileFormValues;
  /** Oculta "Datos básicos" (ya se cargaron en el Step 1 del asistente). */
  hideBasics?: boolean;
  /**
   * Modo asistente (Step 2): campos en pestañas, sin recuadro de resultados; al refinar
   * (guardando si hubo cambios) se llama con los valores finales.
   */
  onComplete?: (values: ProfileFormValues) => void;
}) {
  const router = useRouter();
  const wizard = onComplete != null;
  const [tab, setTab] = useState<WizardTab>("body");
  const [values, setValues] = useState<ProfileFormValues>(
    initialValues ?? DEFAULT_PROFILE_VALUES
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState(false);
  const [takesSupplements, setTakesSupplements] = useState(
    () => (initialValues?.supplements.length ?? 0) > 0
  );
  const [supplementRows, setSupplementRowsState] = useState<SupplementRow[]>(
    () => initialValues?.supplements.map(planToRow) ?? []
  );
  const plannedSupplements = supplementRows.map(rowToPlan);
  const supplementLabels = plannedSupplements.flatMap((p) =>
    p ? [supplementLabel(p.id).toLowerCase()] : []
  );
  const duplicateSupplement = new Set(supplementLabels).size !== supplementLabels.length;
  const incompleteSupplement = plannedSupplements.includes(null);
  const pendingSupplement = incompleteSupplement || duplicateSupplement;

  function setSupplementRows(rows: SupplementRow[]) {
    setSupplementRowsState(rows);
    update(
      "supplements",
      rows.flatMap((row) => rowToPlan(row) ?? [])
    );
  }

  function updateSupplement(index: number, change: Partial<SupplementRow>) {
    setSupplementRows(supplementRows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  }

  const [playsSports, setPlaysSports] = useState(() => (initialValues?.sports.length ?? 0) > 0);
  const [sportRows, setSportRowsState] = useState<SportRow[]>(() => initialValues?.sports ?? []);
  const pendingSport = sportRows.some((r) => r.sport === "");

  function setSportRows(rows: SportRow[]) {
    setSportRowsState(rows);
    update(
      "sports",
      rows.filter((r): r is SportPlan => r.sport !== "")
    );
  }

  function updateSport(index: number, change: Partial<SportRow>) {
    setSportRows(sportRows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  }

  const targets = useMemo(() => calculateCalorieTargets(values), [values]);
  const isEdit = mode === "edit";
  const dirty = !isEdit || JSON.stringify(values) !== JSON.stringify(initialValues);
  // Meta del perfil tal como está guardado, para mostrar cuánto cambia con lo que se edita.
  const savedGoal = useMemo(
    () =>
      isEdit && initialValues
        ? targetForGoal(calculateCalorieTargets(initialValues), initialValues.goal)
        : null,
    [isEdit, initialValues]
  );

  function update<K extends keyof ProfileFormValues>(
    key: K,
    value: ProfileFormValues[K]
  ) {
    setSaved(false);
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    // Step 2 del asistente: sin cambios no hay nada que guardar, solo se continúa.
    if (onComplete && !dirty) {
      onComplete(values);
      return;
    }
    if (!values.name.trim()) {
      setError("Ingresa un nombre para el perfil.");
      return;
    }
    if (pendingSupplement) {
      setError("Elige un suplemento en cada fila o quita las que estén vacías.");
      return;
    }
    if (pendingSport) {
      setError("Elige un deporte en cada fila o quita las que estén vacías.");
      return;
    }
    if (
      sportRows.some(
        (s) =>
          !Number.isInteger(s.minutes) ||
          s.minutes < 1 ||
          s.minutes > MAX_SPORT_MINUTES ||
          !Number.isInteger(s.perWeek) ||
          s.perWeek < 1 ||
          s.perWeek > 14
      )
    ) {
      setError("Indica los minutos y las veces por semana de cada deporte.");
      return;
    }

    const payload: ProfileFormValues = {
      ...values,
      physiologicalState: values.sex === "FEMALE" ? values.physiologicalState : "NONE",
      hipCm: values.sex === "FEMALE" ? values.hipCm : null,
    };

    setSubmitting(true);
    try {
      const url = mode === "create" ? "/api/profiles" : `/api/profiles/${profileId}`;
      const method = mode === "create" ? "POST" : "PATCH";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isEdit ? { ...payload, changeNote: note } : payload),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "Ocurrió un error al guardar el perfil.");
        setSubmitting(false);
        return;
      }
      const result = await res.json();
      if (onComplete) {
        setSubmitting(false);
        onComplete(payload);
        return;
      }
      if (isEdit) {
        setNote("");
        setSaved(true);
        setSubmitting(false);
        router.refresh();
        return;
      }
      router.push(`/profiles/${result.id}`);
      router.refresh();
    } catch {
      setError("Ocurrió un error al guardar el perfil.");
      setSubmitting(false);
    }
  }

  const isFemale = values.sex === "FEMALE";
  const hasGoalAdjustment = values.goal !== "MAINTENANCE";
  const goalCalories = targetForGoal(targets, values.goal);


  const bodySection = (
      <Section
        title="Composición corporal"
        description={`Si no tienes cómo medir el % de grasa, déjalo vacío: se usará la fórmula estándar. Si lo ingresas, tiene prioridad sobre la estimación por medidas. Con ${isFemale ? "cuello, cintura y cadera" : "cuello y cintura"} se puede estimar con una cinta métrica; mide la cintura a la altura del ombligo.`}
      >
        <NumberField
          label="Porcentaje de grasa corporal"
          value={values.bodyFatPct}
          onChange={(v) => update("bodyFatPct", v)}
          optional
          hideOptionalTag
          min={0}
          max={100}
          blockAboveMax
        />
        <div
          className={`grid gap-4 sm:col-span-2 ${isFemale ? "grid-cols-3" : "grid-cols-2"}`}
        >
          <NumberField
            label="Cuello (cm)"
            value={values.neckCm}
            onChange={(v) => update("neckCm", v)}
            optional
            hideOptionalTag
            min={10}
            max={100}
            blockAboveMax
          />
          <NumberField
            label="Cintura (cm)"
            value={values.waistCm}
            onChange={(v) => update("waistCm", v)}
            optional
            hideOptionalTag
            min={30}
            max={200}
            blockAboveMax
          />
          {isFemale && (
            <NumberField
              label="Cadera (cm)"
              value={values.hipCm}
              onChange={(v) => update("hipCm", v)}
              optional
              hideOptionalTag
              min={30}
              max={200}
              blockAboveMax
            />
          )}
        </div>
        {targets.bodyFatPct != null && (
          <p className="text-sm text-neutral-600 sm:col-span-2">
            % de grasa usado:{" "}
            <span className="font-semibold">{targets.bodyFatPct} %</span>{" "}
            ({targets.bodyFatSource === "manual" ? "ingresado" : "estimado por medidas"})
            {targets.leanMassKg != null && <> · masa magra: {targets.leanMassKg} kg</>}
          </p>
        )}
      </Section>
  );

  const activitySection = (
      <Section title="Actividad">
        <SelectField
          label="Cómo medir tu actividad"
          hideLabel
          value={values.activityMode}
          onChange={(v) => update("activityMode", v)}
          options={Object.values(ActivityMode)}
          labels={ACTIVITY_MODE_LABELS}
          hint={ACTIVITY_MODE_DESCRIPTIONS[values.activityMode]}
          className="sm:col-span-2"
        />
        {values.activityMode === "SIMPLE" ? (
          <>
            <SelectField
              label="Nivel de actividad"
              value={values.activityLevel}
              onChange={(v) => update("activityLevel", v)}
              options={Object.values(ActivityLevel)}
              labels={ACTIVITY_LEVEL_LABELS}
              className="sm:col-span-2"
            />
            {values.activityLevel !== "SEDENTARY" && (
              <>
                <SelectField
                  label="Tipo de entrenamiento"
                  value={values.workoutType}
                  onChange={(v) => update("workoutType", v)}
                  options={Object.values(WorkoutType)}
                  labels={WORKOUT_TYPE_LABELS}
                />
                <NumberField
                  label="Minutos por sesión"
                  integer
                  value={values.workoutMinutes}
                  onChange={(v) => update("workoutMinutes", v)}
                  optional
                  hideOptionalTag
                  min={1}
                  max={300}
                />
              </>
            )}
          </>
        ) : (
          <>
            <SelectField
              label="Actividad diaria (fuera del ejercicio)"
              value={values.jobActivity}
              onChange={(v) => update("jobActivity", v)}
              options={Object.values(JobActivity)}
              labels={JOB_ACTIVITY_LABELS}
              className="sm:col-span-2"
            />
            <NumberField
              label="Pasos diarios"
              integer
              value={values.dailySteps}
              onChange={(v) => update("dailySteps", v)}
              optional
              min={0}
              max={60000}
              hint="Se cuentan los pasos por encima de 3 000."
            />
            <SelectField
              label="Tipo de entrenamiento"
              value={values.workoutType}
              onChange={(v) => update("workoutType", v)}
              options={Object.values(WorkoutType)}
              labels={WORKOUT_TYPE_LABELS}
            />
            <NumberField
              label="Entrenamientos por semana"
              integer
              value={values.workoutsPerWeek}
              onChange={(v) => update("workoutsPerWeek", v)}
              optional
              min={0}
              max={14}
            />
            <NumberField
              label="Minutos por sesión"
              integer
              value={values.workoutMinutes}
              onChange={(v) => update("workoutMinutes", v)}
              optional
              min={0}
              max={300}
            />
          </>
        )}
      </Section>
  );

  const sportsSection = (
      <Section
        title="Deportes"
        description="Deportes intensos que practicas aparte de tu entrenamiento regular. No se suman a tu meta base: en «Hoy» marcas si jugaste y ese día se suma lo que gastaste."
      >
        <CheckboxField
          label="Practico algún deporte"
          checked={playsSports}
          onChange={(checked) => {
            setPlaysSports(checked);
            setSportRows(checked ? [newSportRow()] : []);
          }}
        />
        {playsSports && (
          <div className="flex flex-col gap-2 sm:col-span-2">
            {sportRows.map((row, index) => (
              <div
                key={index}
                className="flex flex-col gap-2 rounded-lg border border-neutral-100 p-2 sm:flex-row sm:items-center sm:border-none sm:p-0"
              >
                <div className="flex items-center gap-2 sm:flex-1">
                  {row.sport ? (
                    <SportIcon sport={row.sport} size={20} />
                  ) : (
                    <span className="h-[34px] w-[34px] shrink-0 rounded-lg border border-dashed border-neutral-300" />
                  )}
                  <select
                    value={row.sport}
                    aria-label={`Deporte ${index + 1}`}
                    onChange={(e) => updateSport(index, { sport: e.target.value as Sport })}
                    className={`${INPUT_CLASS} min-w-0 flex-1 ${row.sport === "" ? "text-neutral-500" : ""}`}
                    required
                  >
                    <option value="" disabled>
                      Seleccione…
                    </option>
                    {SPORTS.filter(
                      (s) => s === row.sport || !sportRows.some((r) => r.sport === s)
                    ).map((s) => (
                      <option key={s} value={s}>
                        {SPORT_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1 text-sm text-neutral-600">
                    <DecimalInput
                      integer
                      min={1}
                      max={MAX_SPORT_MINUTES}
                      value={row.minutes || null}
                      onValueChange={(next) => updateSport(index, { minutes: next ?? 0 })}
                      aria-label={`Minutos por sesión del deporte ${index + 1}`}
                      className={`${INPUT_CLASS} w-20`}
                      required
                    />
                    min
                  </label>
                  <label className="flex items-center gap-1 text-sm text-neutral-600">
                    <DecimalInput
                      integer
                      min={1}
                      max={14}
                      value={row.perWeek || null}
                      onValueChange={(next) => updateSport(index, { perWeek: next ?? 0 })}
                      aria-label={`Veces por semana del deporte ${index + 1}`}
                      className={`${INPUT_CLASS} w-16`}
                      required
                    />
                    ×/sem
                  </label>
                  <span className="ml-auto whitespace-nowrap text-xs text-neutral-500 sm:w-24 sm:text-right">
                    {row.sport !== "" &&
                      row.minutes > 0 &&
                      `+${sportCreditKcal(row.sport, row.minutes, values.weightKg, values.goal)} kcal`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = sportRows.filter((_, i) => i !== index);
                      setSportRows(next);
                      if (next.length === 0) setPlaysSports(false);
                    }}
                    aria-label={`Quitar deporte ${index + 1}`}
                    className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-neutral-500 hover:bg-danger-50 hover:text-danger-600"
                  >
                    <CloseIcon />
                  </button>
                </div>
              </div>
            ))}
            <p className="text-xs text-neutral-500">
              Las kcal son lo que se suma a tu meta el día que lo marcas
              {values.goal === "DEFICIT"
                ? " (el 65 % del gasto estimado, para no comerte el déficit)"
                : values.goal === "MAINTENANCE"
                  ? " (el 95 % del gasto estimado)"
                  : ""}
              .
            </p>
            {pendingSport && (
              <p className="text-xs text-sun-700">
                Elige un deporte en cada fila (o quítala) para poder guardar.
              </p>
            )}
            {sportRows.length < MAX_SPORTS && (
              <button
                type="button"
                onClick={() => setSportRows([...sportRows, newSportRow()])}
                disabled={pendingSport}
                className="btn-secondary self-start"
              >
                + Añadir deporte
              </button>
            )}
          </div>
        )}
      </Section>
  );

  const goalSection = (
      <Section title="Objetivo">
        <SelectField
          label="Meta"
          value={values.goal}
          onChange={(v) => {
            update("goal", v);
            update("adjustmentPct", null);
          }}
          options={Object.values(Goal)}
          labels={GOAL_LABELS}
        />
        <NumberField
          label="Peso objetivo (kg)"
          value={values.targetWeightKg}
          onChange={(v) => update("targetWeightKg", v)}
          optional
          min={20}
          max={400}
        />
        {hasGoalAdjustment && (
          <>
            <NumberField
              label={values.goal === "DEFICIT" ? "Déficit (%)" : "Superávit (%)"}
              value={values.adjustmentPct}
              onChange={(v) => update("adjustmentPct", v)}
              optional
              min={1}
              max={50}
              placeholder={values.goal === "DEFICIT" ? "20" : "10"}
              hint="Si lo dejas vacío se usa el valor por defecto."
            />
            <NumberField
              label="Ritmo semanal (kg/semana)"
              value={values.weeklyRateKg}
              onChange={(v) => update("weeklyRateKg", v)}
              optional
              min={0.05}
              max={1.5}
              placeholder="Ej. 0,5"
              hint="Si lo indicas, reemplaza al porcentaje."
            />
          </>
        )}
      </Section>
  );

  const metabolismSection = (bare = false) => (
      <Section bare={bare} title="Metabolismo y salud" description="Ajustes avanzados; los valores por defecto funcionan bien para la mayoría.">
        <SelectField
          label="Fórmula de metabolismo basal"
          value={values.bmrFormula}
          onChange={(v) => update("bmrFormula", v)}
          options={Object.values(BmrFormula)}
          labels={BMR_FORMULA_LABELS}
          hint={BMR_FORMULA_DESCRIPTIONS[values.bmrFormula]}
          className="sm:col-span-2"
        />
        {isFemale && (
          <SelectField
            label="Embarazo / lactancia"
            value={values.physiologicalState}
            onChange={(v) => update("physiologicalState", v)}
            options={Object.values(PhysiologicalState)}
            labels={PHYSIOLOGICAL_STATE_LABELS}
          />
        )}
        <SelectField
          label="Condición de tiroides"
          value={values.thyroidCondition}
          onChange={(v) => update("thyroidCondition", v)}
          options={Object.values(ThyroidCondition)}
          labels={THYROID_LABELS}
        />
      </Section>
  );

  const macrosSection = (
      <Section title="Macronutrientes e hidratación">
        <SelectField
          label="Distribución de macros"
          value={values.macroPreset}
          onChange={(v) => update("macroPreset", v)}
          options={Object.values(MacroPreset)}
          labels={MACRO_PRESET_LABELS}
          hint={MACRO_PRESET_DESCRIPTIONS[values.macroPreset]}
        />
        {values.macroPreset === "CUSTOM" && (
          <NumberField
            label="Proteína (g por kg)"
            value={values.proteinPerKg}
            onChange={(v) => update("proteinPerKg", v)}
            min={0.8}
            max={3.5}
          />
        )}
        <SelectField
          label="Clima"
          value={values.climate}
          onChange={(v) => update("climate", v)}
          options={Object.values(Climate)}
          labels={CLIMATE_LABELS}
        />
      </Section>
  );

  const lifestyleSection = (bare = false) => (
      <Section bare={bare} title="Estilo de vida" description="Opcional; solo genera recomendaciones, no cambia las calorías.">
        <NumberField
          label="Horas de sueño por noche"
          value={values.sleepHours}
          onChange={(v) => update("sleepHours", v)}
          optional
          hideOptionalTag={bare}
          min={1}
          max={12}
          step={0.5}
          blockAboveMax
          hint="Entre 1 y 12 horas, en pasos de 0,5."
        />
        <Field label={bare ? "Nivel de estrés" : "Nivel de estrés (opcional)"}>
          <select
            value={values.stressLevel ?? ""}
            onChange={(e) =>
              update("stressLevel", e.target.value === "" ? null : (e.target.value as StressLevel))
            }
            className={INPUT_CLASS}
          >
            <option value="">Sin indicar</option>
            {Object.values(StressLevel).map((s) => (
              <option key={s} value={s}>
                {STRESS_LABELS[s]}
              </option>
            ))}
          </select>
        </Field>
      </Section>
  );

  const supplementsSection = (bare = false) => (
      <Section bare={bare}
        title="Suplementos"
        description="Los suplementos que agregues aparecerán cada día en el panel para marcar si los tomaste."
      >
        <CheckboxField
          label="Tomo suplementos de forma recurrente"
          checked={takesSupplements}
          onChange={(checked) => {
            setTakesSupplements(checked);
            setSupplementRows(checked ? [newSupplementRow()] : []);
          }}
        />
        {takesSupplements && (
          <div className="flex flex-col gap-2 sm:col-span-2">
            <p className="text-xs text-neutral-500">
              Sirve para generar recordatorio de consumo, no cambia el cálculo de calorías.
            </p>
            {supplementRows.map((row, index) => (
              <div key={index} className="flex flex-wrap items-center gap-2">
                <select
                  value={row.choice}
                  aria-label={`Suplemento ${index + 1}`}
                  onChange={(e) =>
                    updateSupplement(index, { choice: e.target.value as SupplementRow["choice"] })
                  }
                  className={`${INPUT_CLASS} w-44 ${row.choice === "" ? "text-neutral-500" : ""}`}
                  required
                >
                  <option value="" disabled>
                    Seleccione…
                  </option>
                  {SUPPLEMENTS.filter(
                    (sup) => sup === row.choice || !supplementRows.some((r) => r.choice === sup)
                  )
                    .sort((x, y) => compareEs(SUPPLEMENT_LABELS[x], SUPPLEMENT_LABELS[y]))
                    .map((sup) => (
                      <option key={sup} value={sup}>
                        {SUPPLEMENT_LABELS[sup]}
                      </option>
                    ))}
                  <option value={OTHER_SUPPLEMENT}>Otro</option>
                </select>
                {row.choice === OTHER_SUPPLEMENT && (
                  <input
                    type="text"
                    value={row.customName}
                    onChange={(e) =>
                      updateSupplement(index, { customName: e.target.value.replace(/#/g, "") })
                    }
                    maxLength={MAX_CUSTOM_SUPPLEMENT_LENGTH}
                    aria-label={`Nombre del suplemento ${index + 1}`}
                    placeholder="Nombre del suplemento"
                    className={`${INPUT_CLASS} w-48`}
                    required
                  />
                )}
                <label className="flex items-center gap-1 text-sm text-neutral-600">
                  <select
                    value={row.times}
                    aria-label={`Veces por día del suplemento ${index + 1}`}
                    onChange={(e) => updateSupplement(index, { times: Number(e.target.value) })}
                    className={`${INPUT_CLASS} w-16`}
                  >
                    {Array.from({ length: MAX_SUPPLEMENT_TIMES }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                  × día
                </label>
                <button
                  type="button"
                  onClick={() => setSupplementRows(supplementRows.filter((_, i) => i !== index))}
                  aria-label={`Quitar suplemento ${index + 1}`}
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-neutral-500 hover:bg-danger-50 hover:text-danger-600"
                >
                  <CloseIcon />
                </button>
              </div>
            ))}
            {duplicateSupplement && (
              <p className="text-xs text-sun-700">
                Hay un suplemento repetido: usa «veces por día» en lugar de agregarlo dos veces.
              </p>
            )}
            <button
              type="button"
              onClick={() => setSupplementRows([...supplementRows, newSupplementRow()])}
              disabled={pendingSupplement || supplementRows.length >= 12}
              className="btn-secondary self-start"
            >
              + Añadir suplemento
            </button>
          </div>
        )}
      </Section>
  );

  const dynamicSection = (
      <Section title="Ajuste dinámico">
        <CheckboxField
          label="Ajustar mi gasto según mi peso real"
          hint="Con registros de peso y comidas de las últimas 4 semanas, la app estima tu gasto real y corrige el mantenimiento (máx. ±25 % respecto a la fórmula). Registra tu peso desde el panel del perfil."
          checked={values.adaptiveTdee}
          onChange={(v) => update("adaptiveTdee", v)}
        />
      </Section>
  );

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-8">
      {!hideBasics && (
      <Section title="Datos básicos">
        <Field label="Nombre" className="sm:col-span-2" required>
          <input
            type="text"
            value={values.name}
            onChange={(e) => update("name", e.target.value)}
            maxLength={MAX_NAME_LENGTH}
            className={INPUT_CLASS}
            placeholder="Ej. María"
            required
          />
        </Field>

        <SelectField
          label="Sexo"
          value={values.sex}
          onChange={(v) => update("sex", v)}
          options={Object.values(Sex)}
          labels={SEX_LABELS}
        />

        <NumberField
          label="Edad (años)"
          integer
          value={values.age || null}
          onChange={(v) => update("age", v ?? 0)}
          min={1}
          max={120}
        />
        <NumberField
          label="Altura (cm)"
          value={values.heightCm || null}
          onChange={(v) => update("heightCm", v ?? 0)}
          min={50}
          max={250}
        />
        <NumberField
          label="Peso (kg)"
          value={values.weightKg || null}
          onChange={(v) => update("weightKg", v ?? 0)}
          min={20}
          max={400}
        />
      </Section>
      )}

      {wizard ? (
        <>
          <div role="tablist" aria-label="Datos para personalizar" className="flex flex-wrap gap-2">
            {WIZARD_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`rounded-full border px-4 py-2 text-sm font-medium ${
                  tab === t.id
                    ? "border-brand-700 bg-brand-700 text-white"
                    : "border-neutral-300 text-neutral-700 hover:bg-neutral-50"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tab === "body" && bodySection}
          {tab === "metabolism" && (
            <Section
              title="Metabolismo y salud"
              description="Ajustes avanzados; los valores por defecto funcionan bien para la mayoría."
            >
              {metabolismSection(true)}
              {lifestyleSection(true)}
              {supplementsSection(true)}
            </Section>
          )}
          {tab === "activity" && (
            <>
              {activitySection}
              {sportsSection}
            </>
          )}
          {tab === "goal" && (
            <>
              {goalSection}
              {macrosSection}
            </>
          )}
        </>
      ) : (
        <>
          {bodySection}
          {activitySection}
          {sportsSection}
          {goalSection}
          {metabolismSection()}
          {macrosSection}
          {lifestyleSection()}
          {supplementsSection()}
          {dynamicSection}
        </>
      )}


      {!wizard && (
      <div className="flex flex-col gap-1 rounded-xl bg-lagoon-50 p-4 text-sm text-lagoon-900">
        <p className="font-medium">Calorías calculadas con estos datos:</p>
        <p>
          Metabolismo basal: {targets.bmr} kcal ·{" "}
          {BMR_FORMULA_LABELS[targets.bmrFormulaUsed].split(" (")[0]}
        </p>
        <p>Gasto total (TDEE): {targets.tdee} kcal/día</p>
        <p>Mantenimiento: {targets.maintenanceCalories} kcal/día</p>
        <p>Déficit (pérdida de grasa): {targets.deficitCalories} kcal/día</p>
        <p>Superávit (aumento de masa): {targets.surplusCalories} kcal/día</p>
        <p className="mt-1 font-semibold">
          Meta seleccionada: {goalCalories} kcal/día
          {savedGoal != null && savedGoal !== goalCalories && (
            <span className="ml-2 rounded-full bg-white px-2 py-0.5 text-xs font-bold text-lagoon-700">
              {goalCalories > savedGoal ? "+" : ""}
              {goalCalories - savedGoal} kcal vs. tu perfil guardado ({savedGoal})
            </span>
          )}
        </p>
        <p>
          Macros objetivo: {targets.macros.proteinG} g proteína · {targets.macros.carbsG} g
          carbohidratos · {targets.macros.fatG} g grasa
        </p>
        <p>Agua recomendada: {(targets.waterMl / 1000).toFixed(2)} L/día</p>
        {targets.weeklyChangeKg !== 0 && (
          <p>
            Cambio estimado: {targets.weeklyChangeKg > 0 ? "+" : ""}
            {targets.weeklyChangeKg} kg/semana
            {targets.weeksToTarget != null &&
              targets.weeksToTarget > 0 &&
              ` · peso objetivo en ~${targets.weeksToTarget} semanas`}
          </p>
        )}
        {targets.warnings.map((w) => (
          <p key={w} className="mt-1 flex items-start gap-1.5 text-sun-800">
            <AlertIcon size={14} className="mt-0.5 shrink-0" />
            {w}
          </p>
        ))}
        {targets.notes.map((n) => (
          <p key={n} className="text-lagoon-700">
            {n}
          </p>
        ))}
      </div>
      )}

      {isEdit && !wizard && (
        <Field
          label="¿Qué cambió y por qué? (opcional)"
          hint="Queda anotado en el historial junto con el efecto en tus calorías. Ej.: «Empecé a entrenar 4 días» o «Duermo peor por trabajo»."
        >
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={2}
            className={INPUT_CLASS}
          />
        </Field>
      )}

      {error && <p className="text-sm text-danger-600">{error}</p>}
      {saved && (
        <p className="flex items-center gap-1.5 text-sm font-semibold text-lagoon-700">
          <CheckIcon className="shrink-0" />
          Cambios guardados. Mira el efecto en la pestaña Historial.
        </p>
      )}

      {pendingSport && (
        <ul className="list-disc pl-5 text-sm text-sun-700">
          <li>En «Actividad y deportes»: elige un deporte en cada fila (o quítala).</li>
        </ul>
      )}

      <button
        type="submit"
        disabled={submitting || (!dirty && !wizard) || pendingSupplement || pendingSport}
        className="btn-primary self-start"
      >
        {submitting
          ? "Guardando..."
          : wizard
            ? "Refinar mi cálculo de calorías"
            : mode === "create"
            ? "Crear perfil"
            : dirty
              ? "Guardar cambios"
              : "Sin cambios"}
      </button>
    </form>
  );
}
