import { describe, expect, it } from "vitest";
import { buildOutline, countLabel, topicsFor } from "./outline";

const rows = [
  { chapter: "Gravitation", topic: "Orbits", n: 5, fresh: 5, due: 0 },
  { chapter: "Laws of Motion", topic: "Impulse", n: 4, fresh: 1, due: 0 },
  { chapter: "Laws of Motion", topic: "Friction", n: 6, fresh: 0, due: 3 },
  { chapter: "Ray Optics", topic: "Lenses", n: 7, fresh: 2, due: 1 },
  { chapter: "", topic: "(general)", n: 2, fresh: 2, due: 0 },
  { chapter: "Atoms", topic: "Bohr", n: 3, fresh: 3, due: 0 },
];
describe("flashcard outline", () => {
  it("follows the planner's chapter order, then A to Z, with no-chapter cards last", () => {
    const o = buildOutline(rows, ["Laws of Motion", "Ray Optics", "Gravitation"]);
    expect(o.map((c) => c.name)).toEqual(["Laws of Motion", "Ray Optics", "Gravitation", "Atoms", ""]);
    expect(o[0].inPlan).toBe(true); expect(o[3].inPlan).toBe(false);
  });
  it("matches planner names loosely", () => { expect(buildOutline(rows, ["ray  optics!", "laws of motion"]).map((c) => c.name).slice(0, 2)).toEqual(["Ray Optics", "Laws of Motion"]); });
  it("totals chapters and puts due topics first", () => {
    const c = buildOutline(rows)[buildOutline(rows).findIndex((x) => x.name === "Laws of Motion")];
    expect(c).toMatchObject({ n: 10, fresh: 1, due: 3 }); expect(c.topics.map((t) => t.name)).toEqual(["Friction", "Impulse"]);
  });
  it("offers only the chosen chapter's topics, or all of them merged", () => {
    const o = buildOutline(rows); expect(topicsFor(o, "Laws of Motion").map((t) => t.name)).toEqual(["Friction", "Impulse"]);
    expect(topicsFor(o, "").length).toBe(6); expect(topicsFor(o, "Nope")).toEqual([]);
    expect(topicsFor(buildOutline([...rows, { chapter: "Atoms", topic: "Friction", n: 1, fresh: 0, due: 0 }]), "").find((t) => t.name === "Friction")?.n).toBe(7);
  });
  it("labels counts", () => { expect(countLabel({ n: 1, due: 0 })).toBe("1 card"); expect(countLabel({ n: 12, due: 3 })).toBe("12 cards, 3 due"); });
});
