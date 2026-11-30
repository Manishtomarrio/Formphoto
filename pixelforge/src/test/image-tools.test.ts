import { describe, expect, it } from "vitest";
import { fromPx, toPx } from "@/lib/image-tools";
describe("unit conversion", () => {
  it("2 in at 300 DPI is 600 px", () => expect(toPx(2, "in", 300)).toBe(600));
  it("35 mm at 300 DPI is ~413 px", () => expect(Math.round(toPx(35, "mm", 300))).toBe(413));
  it("round-trips cm", () => expect(fromPx(toPx(5, "cm", 150), "cm", 150)).toBeCloseTo(5));
});
