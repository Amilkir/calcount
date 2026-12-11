"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { CheckIcon } from "./icons";
import ProfileForm, {
  Field,
  INPUT_CLASS,
  MAX_NAME_LENGTH,
  NumberField,
} from "./ProfileForm";
import { compareEs } from "@/lib/text";
import { calculateCalorieTargets, targetForGoal } from "@/lib/calories";
import { BMR_FORMULA_LABELS, GOAL_LABELS, SEX_LABELS } from "@/lib/labels";
import { DEFAULT_PROFILE_VALUES, type ProfileFormValues } from "@/lib/profile-form";
import { Sex } from "@/generated/prisma/enums";

/**
 * Valores con los que se hace el primer cálculo (Step 1): solo se piden los datos
 * básicos; el resto es lo mínimo conservador. Edad, altura y peso arrancan vacíos.
 */
const STEP1_VALUES: ProfileFormValues = {
  ...DEFAULT_PROFILE_VALUES,
  age: 0,
  heightCm: 0,
  weightKg: 0,
  goal: "MAINTENANCE",
  activityLevel: "SEDENTARY",
  bmrFormula: "AUTO",
};

/** Orden alfabético por etiqueta (Femenino antes que Masculino). */
const SEX_OPTIONS = [...Object.values(Sex)].sort((a, b) => compareEs(SEX_LABELS[a], SEX_LABELS[b]));

const TODAY_HREF = "/";
const PROFILE_HREF = "/profile";

type Step = "basics" | "result" | "details" | "refined";

function StepIndicator({ step }: { step: Step }) {
  const current = step === "details" || step === "refined" ? 2 : 1;
  return (
    <ol className="flex items-center gap-3 text-sm" aria-label="Pasos">
      {[
        { n: 1, label: "Datos básicos" },
        { n: 2, label: "Personaliza tu cálculo" },
      ].map(({ n, label }) => (
        <li
          key={n}
          aria-current={n === current ? "step" : undefined}
          className={`flex items-center gap-2 ${n === current ? "font-semibold text-neutral-900" : "text-neutral-500"}`}
        >
          <span
            className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
              n === current ? "bg-brand-700 text-white" : "bg-neutral-200 text-neutral-600"
            }`}
          >
            {n}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}

export default function ProfileWizard({ initialName = "" }: { initialName?: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("basics");
  const [values, setValues] = useState<ProfileFormValues>({
    ...STEP1_VALUES,
    // Viene del registro, pero se puede cambiar.
    name: initialName.trim().slice(0, MAX_NAME_LENGTH),
  });
  // Sin valor por defecto: la persona debe elegirlo.
  const [sex, setSex] = useState<Sex | "">("");
  const [profileId, setProfileId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // El botón del Step 1 solo se habilita con todos los datos completos y dentro de rango.
  const basicsComplete =
    values.name.trim() !== "" &&
    sex !== "" &&
    Number.isInteger(values.age) && values.age >= 1 && values.age <= 120 &&
    values.heightCm >= 50 && values.heightCm <= 250 &&
    values.weightKg >= 20 && values.weightKg <= 400;

  const targets = useMemo(() => calculateCalorieTargets(values), [values]);

  function update<K extends keyof ProfileFormValues>(key: K, value: ProfileFormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function handleBasicsSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!basicsComplete) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...values,
          name: values.name.trim(),
          // Solo aplica a mujeres; el resto de campos opcionales viaja con sus valores por defecto.
          hipCm: null,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "Ocurrió un error al guardar el perfil.");
        return;
      }
      const created = await res.json();
      setProfileId(created.id);
      setStep("result");
    } catch {
      setError("Ocurrió un error al guardar el perfil.");
    } finally {
      setSubmitting(false);
    }
  }

  if (step === "details" && profileId) {
    return (
      <div className="flex flex-col gap-6">
        <StepIndicator step={step} />
        <p className="text-sm text-neutral-600">
          Completa lo que quieras para un cálculo más certero y personalizado. Puedes saltarte lo que no
          sepas o modificar lo que hayas ingresado desde tu Perfil.
        </p>
        <ProfileForm
          mode="edit"
          profileId={profileId}
          initialValues={values}
          hideBasics
          onComplete={(final) => {
            setValues(final);
            setStep("refined");
          }}
        />
      </div>
    );
  }

  if (step === "result" || step === "refined") {
    const refined = step === "refined";
    const firstName = values.name.trim().split(/\s+/)[0];
    return (
      <div className="flex flex-col gap-6">
        <StepIndicator step={step} />
        <div className="flex flex-col gap-1">
          <h2 className="flex items-center gap-2 text-xl font-semibold text-neutral-900">
            <CheckIcon className="shrink-0 text-lagoon-700" />
            {refined ? `¡Listo, ${firstName}!` : `¡Fantástico, ${firstName}!`}
          </h2>
          <p className="text-sm text-neutral-600">
            {refined
              ? "Recalculamos tu Gasto Total Estimado con los datos que completaste: ahora es un cálculo más certero."
              : "Con estos datos ya podemos calcular inicialmente tu Gasto Total Estimado."}
          </p>
        </div>

        <dl className="grid gap-3 rounded-xl bg-lagoon-50 p-4 text-lagoon-900 sm:grid-cols-3">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-lagoon-700">
              Gasto total estimado
            </dt>
            <dd className="text-2xl font-semibold">{targets.tdee} kcal/día</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-lagoon-700">Método</dt>
            <dd className="text-base font-semibold">{BMR_FORMULA_LABELS[targets.bmrFormulaUsed]}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-lagoon-700">
              {refined ? "Objetivo" : "Objetivo por defecto"}
            </dt>
            <dd className="text-base font-semibold">
              {GOAL_LABELS[values.goal]} · {targetForGoal(targets, values.goal)} kcal/día
            </dd>
          </div>
        </dl>
        <p className="text-xs text-neutral-500">
          {refined
            ? "Puedes cambiar estos datos siempre que quieras desde tu Perfil."
            : "Calculado con un nivel de actividad sedentario. Puedes afinarlo con más datos."}
        </p>

        <div className="flex flex-col gap-3 sm:flex-row">
          {refined ? (
            <>
              <Link href={TODAY_HREF} onClick={() => router.refresh()} className="btn-primary text-center">
                Empezar a cargar mis comidas
              </Link>
              <Link href={PROFILE_HREF} onClick={() => router.refresh()} className="btn-secondary text-center">
                Ir al Perfil
              </Link>
            </>
          ) : (
            <>
              <button type="button" onClick={() => setStep("details")} className="btn-primary">
                Completar datos para un cálculo más certero
              </button>
              <Link href={TODAY_HREF} onClick={() => router.refresh()} className="btn-secondary text-center">
                Empezar a cargar mis comidas
              </Link>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleBasicsSubmit} noValidate className="flex flex-col gap-6">
      <StepIndicator step={step} />
      <fieldset className="flex flex-col gap-3">
        <legend className="text-base font-semibold text-neutral-900">Datos básicos</legend>
        <div className="grid gap-4 sm:grid-cols-2">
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
          <Field label="Sexo" required>
            <select
              value={sex}
              onChange={(e) => {
                const next = e.target.value as Sex;
                setSex(next);
                update("sex", next);
              }}
              className={`${INPUT_CLASS} ${sex === "" ? "text-neutral-500" : ""}`}
              required
            >
              <option value="" disabled>
                Seleccione…
              </option>
              {SEX_OPTIONS.map((o) => (
                <option key={o} value={o}>
                  {SEX_LABELS[o]}
                </option>
              ))}
            </select>
          </Field>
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
        </div>
      </fieldset>

      {error && <p className="text-sm text-danger-600">{error}</p>}
      <button type="submit" disabled={submitting || !basicsComplete} className="btn-primary self-start">
        {submitting ? "Calculando..." : "Calcular mis calorías"}
      </button>
    </form>
  );
}
