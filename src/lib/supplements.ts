// Suplementos del plan del perfil. Se guardan como JSON en Profile.supplements:
// [{ "id": "CREATINE", "times": 2 }, { "id": "custom:Zinc", "times": 1 }].
// Las "dosis" (una por toma diaria) son lo que se marca en DailyLog.supplementsPlanned /
// supplementsTaken: "CREATINE", "CREATINE#2", "custom:Zinc"...
export const SUPPLEMENTS = [
  "BCAA",
  "CREATINE",
  "OMEGA_3",
  "MULTIVITAMIN",
  "VITAMIN_C",
  "COLLAGEN",
  "INOSITOL",
  "MAGNESIUM",
  "MELATONIN",
] as const;

export type Supplement = (typeof SUPPLEMENTS)[number];

export const SUPPLEMENT_LABELS: Record<Supplement, string> = {
  BCAA: "BCAA",
  CREATINE: "Creatina",
  OMEGA_3: "Omega 3",
  MULTIVITAMIN: "Multivitamínico",
  VITAMIN_C: "Vitamina C",
  COLLAGEN: "Colágeno",
  INOSITOL: "Inositol",
  MAGNESIUM: "Magnesio",
  MELATONIN: "Melatonina",
};

export const MAX_CUSTOM_SUPPLEMENT_LENGTH = 30;
export const MAX_SUPPLEMENT_TIMES = 4;
const MAX_SUPPLEMENTS = 30;
const CUSTOM_PREFIX = "custom:";

/** Un suplemento del plan: clave conocida o `custom:<nombre>`, y cuántas veces al día. */
export interface SupplementPlan {
  id: string;
  times: number;
}

export function isSupplement(value: unknown): value is Supplement {
  return typeof value === "string" && (SUPPLEMENTS as readonly string[]).includes(value);
}

export function customSupplementId(name: string): string {
  return `${CUSTOM_PREFIX}${name.trim()}`;
}

function isSupplementId(value: unknown): value is string {
  if (isSupplement(value)) return true;
  if (typeof value !== "string" || !value.startsWith(CUSTOM_PREFIX)) return false;
  const name = value.slice(CUSTOM_PREFIX.length);
  return name === name.trim() && !name.includes("#") && name.length >= 1 && name.length <= MAX_CUSTOM_SUPPLEMENT_LENGTH;
}

/** Nombre a mostrar de un suplemento (clave conocida o `custom:<nombre>`). */
export function supplementLabel(id: string): string {
  return isSupplement(id) ? SUPPLEMENT_LABELS[id] : id.slice(CUSTOM_PREFIX.length);
}

function normalizeItem(item: unknown): SupplementPlan | null {
  // Formato antiguo: solo la clave (1 vez al día).
  if (typeof item === "string") return isSupplement(item) ? { id: item, times: 1 } : null;
  if (typeof item !== "object" || item === null) return null;
  const { id, times } = item as { id?: unknown; times?: unknown };
  if (!isSupplementId(id)) return null;
  if (!Number.isInteger(times) || (times as number) < 1 || (times as number) > MAX_SUPPLEMENT_TIMES) {
    return null;
  }
  return { id, times: times as number };
}

/** Valida el plan de suplementos: ids válidos, 1-4 veces al día y sin repetir. */
export function parseSupplementPlan(value: unknown): SupplementPlan[] | null {
  if (!Array.isArray(value) || value.length > MAX_SUPPLEMENTS) return null;
  const out: SupplementPlan[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    const item = normalizeItem(raw);
    if (!item) return null;
    const key = item.id.toLowerCase();
    if (seen.has(key)) return null;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/** Lee el plan guardado como JSON, ignorando valores corruptos o repetidos. */
export function decodeSupplementPlan(json: string | null | undefined): SupplementPlan[] {
  try {
    const parsed: unknown = JSON.parse(json ?? "[]");
    if (!Array.isArray(parsed)) return [];
    const out: SupplementPlan[] = [];
    const seen = new Set<string>();
    for (const raw of parsed) {
      const item = normalizeItem(raw);
      if (!item || seen.has(item.id.toLowerCase())) continue;
      seen.add(item.id.toLowerCase());
      out.push(item);
    }
    return out;
  } catch {
    return [];
  }
}

/** Una dosis por cada toma diaria: la 1.ª usa el id base, las siguientes `id#2`, `id#3`... */
export function doseIds(plan: SupplementPlan[]): string[] {
  return plan.flatMap(({ id, times }) =>
    Array.from({ length: times }, (_, i) => (i === 0 ? id : `${id}#${i + 1}`))
  );
}

function splitDose(dose: string): { base: string; n: number } {
  const match = /^(.*)#([2-4])$/.exec(dose);
  return match ? { base: match[1], n: Number(match[2]) } : { base: dose, n: 1 };
}

function isDoseId(value: unknown): value is string {
  return typeof value === "string" && isSupplementId(splitDose(value).base);
}

/** Valida una lista de dosis (lo que se marca como tomado). */
export function parseDoseIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_SUPPLEMENTS * MAX_SUPPLEMENT_TIMES) return null;
  if (!value.every(isDoseId)) return null;
  return [...new Set(value)];
}

export function decodeDoseIds(json: string | null | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(json ?? "[]");
    return Array.isArray(parsed) ? [...new Set(parsed.filter(isDoseId))] : [];
  } catch {
    return [];
  }
}

/** Agrupa las dosis por suplemento, en orden: [{ label: "Creatina", doses: ["creatine", "creatine#2"] }]. */
export function groupDoses(allDoses: string[]): { base: string; label: string; doses: string[] }[] {
  const groups = new Map<string, string[]>();
  for (const dose of allDoses) {
    const { base } = splitDose(dose);
    groups.set(base, [...(groups.get(base) ?? []), dose]);
  }
  return [...groups].map(([base, doses]) => ({ base, label: supplementLabel(base), doses }));
}

/** "Creatina" o "Creatina (2/3)" cuando el suplemento se toma varias veces al día. */
export function doseLabel(dose: string, allDoses: string[]): string {
  const { base, n } = splitDose(dose);
  const total = allDoses.filter((d) => splitDose(d).base === base).length;
  return total > 1 ? `${supplementLabel(base)} (${n}/${total})` : supplementLabel(base);
}

export function formatSupplementPlan(plan: SupplementPlan[]): string {
  return plan.length
    ? plan
        .map((s) => (s.times > 1 ? `${supplementLabel(s.id)} (${s.times} veces/día)` : supplementLabel(s.id)))
        .join(", ")
    : "Ninguno";
}
