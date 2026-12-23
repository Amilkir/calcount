import { describe, expect, it } from "vitest";
import {
  MAX_CUSTOM_SUPPLEMENT_LENGTH,
  SUPPLEMENTS,
  customSupplementId,
  decodeDoseIds,
  decodeSupplementPlan,
  doseIds,
  doseLabel,
  formatSupplementPlan,
  groupDoses,
  isSupplement,
  parseDoseIds,
  parseSupplementPlan,
  supplementLabel,
} from "@/lib/supplements";

describe("identificadores y nombres", () => {
  it("isSupplement solo acepta las claves conocidas, con esa capitalización", () => {
    for (const s of SUPPLEMENTS) expect(isSupplement(s)).toBe(true);
    for (const v of ["creatine", "Creatine", "custom:Zinc", "", null, 5]) expect(isSupplement(v)).toBe(false);
  });

  it("customSupplementId recorta el nombre", () => {
    expect(customSupplementId("  Zinc ")).toBe("custom:Zinc");
  });

  it("supplementLabel: conocidos en español y personalizados con su nombre", () => {
    expect(supplementLabel("CREATINE")).toBe("Creatina");
    expect(supplementLabel("OMEGA_3")).toBe("Omega 3");
    expect(supplementLabel("custom:Zinc")).toBe("Zinc");
  });
});

describe("parseSupplementPlan", () => {
  it("acepta la lista vacía y el formato { id, times }", () => {
    expect(parseSupplementPlan([])).toEqual([]);
    const plan = [{ id: "CREATINE", times: 2 }, { id: "custom:Zinc", times: 1 }];
    expect(parseSupplementPlan(plan)).toEqual(plan);
  });

  it("acepta el formato antiguo (solo la clave = 1 vez al día)", () => {
    expect(parseSupplementPlan(["BCAA", "CREATINE"])).toEqual([
      { id: "BCAA", times: 1 },
      { id: "CREATINE", times: 1 },
    ]);
  });

  it("no es una lista: null", () => {
    for (const v of [null, undefined, "x", 5, {}]) expect(parseSupplementPlan(v)).toBeNull();
  });

  it("las tomas por día van de 1 a 4 y son enteras", () => {
    for (const times of [1, 4]) expect(parseSupplementPlan([{ id: "BCAA", times }])).toHaveLength(1);
    for (const times of [0, 5, 1.5, -1, "2", null, undefined]) {
      expect(parseSupplementPlan([{ id: "BCAA", times }])).toBeNull();
    }
  });

  it("rechaza ids desconocidos, en minúscula, y entradas que no son texto ni objeto", () => {
    for (const id of ["creatine", "XYZ", "", 5, null, undefined]) {
      expect(parseSupplementPlan([{ id, times: 1 }])).toBeNull();
    }
    expect(parseSupplementPlan(["creatine"])).toBeNull();
    expect(parseSupplementPlan([null])).toBeNull();
    expect(parseSupplementPlan([5])).toBeNull();
    // El formato antiguo no admite personalizados.
    expect(parseSupplementPlan(["custom:Zinc"])).toBeNull();
  });

  it("nombres personalizados: de 1 a 30 caracteres, sin espacios en los bordes ni #", () => {
    const ok = (name: string) => parseSupplementPlan([{ id: `custom:${name}`, times: 1 }]) !== null;
    expect(ok("Z")).toBe(true);
    expect(ok("a".repeat(MAX_CUSTOM_SUPPLEMENT_LENGTH))).toBe(true);
    expect(ok("a".repeat(MAX_CUSTOM_SUPPLEMENT_LENGTH + 1))).toBe(false);
    expect(ok("")).toBe(false);
    expect(ok(" Zinc")).toBe(false);
    expect(ok("Zinc ")).toBe(false);
    expect(ok("Zi#nc")).toBe(false);
    expect(ok("Vitamina D3")).toBe(true);
  });

  it("no admite repetidos, sin distinguir mayúsculas", () => {
    expect(parseSupplementPlan([{ id: "BCAA", times: 1 }, { id: "BCAA", times: 2 }])).toBeNull();
    expect(parseSupplementPlan(["BCAA", { id: "BCAA", times: 1 }])).toBeNull();
    expect(parseSupplementPlan([{ id: "custom:Zinc", times: 1 }, { id: "custom:zinc", times: 1 }])).toBeNull();
  });

  it("admite hasta 30 suplementos", () => {
    const custom = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `custom:S${i}`, times: 1 }));
    expect(parseSupplementPlan(custom(30))).toHaveLength(30);
    expect(parseSupplementPlan(custom(31))).toBeNull();
  });
});

describe("decodeSupplementPlan (lee lo guardado sin romperse)", () => {
  it("lee un JSON válido, también en formato antiguo", () => {
    expect(decodeSupplementPlan(JSON.stringify([{ id: "CREATINE", times: 2 }]))).toEqual([{ id: "CREATINE", times: 2 }]);
    expect(decodeSupplementPlan('["BCAA"]')).toEqual([{ id: "BCAA", times: 1 }]);
  });

  it("JSON corrupto, vacío o que no es lista da []", () => {
    for (const v of ["{no es json", "", null, undefined, "{}", '"x"', "5"]) {
      expect(decodeSupplementPlan(v)).toEqual([]);
    }
  });

  it("ignora entradas inválidas y repetidas (sin distinguir mayúsculas) y conserva el resto", () => {
    const stored = JSON.stringify([
      { id: "BCAA", times: 1 },
      { id: "BCAA", times: 3 },
      { id: "XYZ", times: 1 },
      { id: "CREATINE", times: 9 },
      null,
      { id: "custom:Zinc", times: 1 },
      { id: "custom:zinc", times: 2 },
    ]);
    expect(decodeSupplementPlan(stored)).toEqual([
      { id: "BCAA", times: 1 },
      { id: "custom:Zinc", times: 1 },
    ]);
  });
});

describe("doseIds (una dosis por toma)", () => {
  it("la 1.ª toma usa el id y las siguientes id#2, id#3…", () => {
    expect(
      doseIds([
        { id: "CREATINE", times: 3 },
        { id: "custom:Zinc", times: 1 },
        { id: "BCAA", times: 2 },
      ])
    ).toEqual(["CREATINE", "CREATINE#2", "CREATINE#3", "custom:Zinc", "BCAA", "BCAA#2"]);
    expect(doseIds([])).toEqual([]);
  });
});

describe("parseDoseIds y decodeDoseIds", () => {
  it("acepta dosis de ids conocidos y personalizados con #2 a #4, y quita repetidas", () => {
    expect(parseDoseIds(["CREATINE", "CREATINE#2", "custom:Zinc#4", "CREATINE"])).toEqual([
      "CREATINE",
      "CREATINE#2",
      "custom:Zinc#4",
    ]);
    expect(parseDoseIds([])).toEqual([]);
  });

  it("rechaza #1, #5, ids desconocidos, valores que no son texto y listas que no son listas", () => {
    for (const dose of ["CREATINE#1", "CREATINE#5", "XYZ", "XYZ#2", "creatine", "custom:", 5, null]) {
      expect(parseDoseIds([dose])).toBeNull();
    }
    expect(parseDoseIds(["CREATINE", "XYZ"])).toBeNull();
    for (const v of [null, undefined, "CREATINE", {}]) expect(parseDoseIds(v)).toBeNull();
  });

  it("admite como máximo 30 suplementos × 4 tomas = 120 dosis", () => {
    const distinct = (n: number) => Array.from({ length: n }, (_, i) => `custom:S${i}`);
    expect(parseDoseIds(distinct(120))).toHaveLength(120);
    expect(parseDoseIds(distinct(121))).toBeNull();
  });

  it("decodeDoseIds ignora lo inválido y los repetidos; JSON corrupto da []", () => {
    expect(decodeDoseIds('["CREATINE","CREATINE#2","XYZ",5,"CREATINE"]')).toEqual(["CREATINE", "CREATINE#2"]);
    for (const v of ["{no es json", "", null, undefined, "{}", "5"]) expect(decodeDoseIds(v)).toEqual([]);
  });
});

describe("groupDoses y doseLabel", () => {
  const all = ["CREATINE", "CREATINE#2", "custom:Zinc", "BCAA"];

  it("agrupa las dosis por suplemento, en orden de aparición", () => {
    expect(groupDoses(all)).toEqual([
      { base: "CREATINE", label: "Creatina", doses: ["CREATINE", "CREATINE#2"] },
      { base: "custom:Zinc", label: "Zinc", doses: ["custom:Zinc"] },
      { base: "BCAA", label: "BCAA", doses: ["BCAA"] },
    ]);
    expect(groupDoses([])).toEqual([]);
  });

  it("junta dosis de un mismo suplemento aunque estén separadas", () => {
    const groups = groupDoses(["CREATINE", "BCAA", "CREATINE#2"]);
    expect(groups.map((g) => g.base)).toEqual(["CREATINE", "BCAA"]);
    expect(groups[0].doses).toEqual(["CREATINE", "CREATINE#2"]);
  });

  it("doseLabel agrega (n/total) solo si hay varias tomas", () => {
    expect(doseLabel("CREATINE", all)).toBe("Creatina (1/2)");
    expect(doseLabel("CREATINE#2", all)).toBe("Creatina (2/2)");
    expect(doseLabel("custom:Zinc", all)).toBe("Zinc");
    expect(doseLabel("BCAA", all)).toBe("BCAA");
  });
});

describe("formatSupplementPlan", () => {
  it("sin suplementos dice Ninguno", () => {
    expect(formatSupplementPlan([])).toBe("Ninguno");
  });

  it("una toma al día solo lleva el nombre; varias indican las veces", () => {
    expect(formatSupplementPlan([{ id: "BCAA", times: 1 }])).toBe("BCAA");
    expect(
      formatSupplementPlan([
        { id: "CREATINE", times: 2 },
        { id: "custom:Zinc", times: 1 },
      ])
    ).toBe("Creatina (2 veces/día), Zinc");
  });
});
