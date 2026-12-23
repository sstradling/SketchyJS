import { describe, expect, it } from "vitest";
import {
  DEFAULT_MARKER_MAX_SLEW,
  DEFAULT_MARKER_WAVELENGTH,
  DEFAULT_MINIMUM_THICKNESS,
  MARKER_VARIANCE_SCALE,
  defaultBrushProfile,
  markerBrush,
  variableStrokeWidth,
} from "@sketchy-js/sketchy/core/options";
import type { Path, VariableStrokeWidth } from "@sketchy-js/sketchy/types";
import {
  limitWidthSlew,
  resolvedVariableStrokeWidth,
  strokeToOutline,
  variableMultiplier,
} from "../../src/core/stroke/index.js";

function variableOf(profile: ReturnType<typeof markerBrush>): VariableStrokeWidth {
  const thickness = profile.thicknessProfile;
  if (thickness.kind !== "variable") throw new Error("expected a variable profile");
  return thickness.width;
}

function outline(profile: ReturnType<typeof markerBrush>, path: Path, width: number): Path {
  return strokeToOutline(path, {
    width,
    cap: profile.cap,
    join: profile.join,
    miterLimit: 4,
    profile,
  });
}

function pointsOf(path: Path): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  for (const op of path) {
    if (op.op === "Z") continue;
    points.push({ x: op.x, y: op.y });
  }
  return points;
}

function samples(width: VariableStrokeWidth, count = 64): number[] {
  return Array.from({ length: count }, (_, index) =>
    variableMultiplier(width, index / (count - 1)),
  );
}

function arcSamples(width: VariableStrokeWidth, arcLength: number, count = 32): number[] {
  return Array.from({ length: count }, (_, index) =>
    variableMultiplier(width, index / (count - 1), arcLength),
  );
}

function span(values: readonly number[]): number {
  return Math.max(...values) - Math.min(...values);
}

const square: Path = [
  { op: "M", x: 10, y: 10 },
  { op: "L", x: 38, y: 10 },
  { op: "L", x: 38, y: 38 },
  { op: "L", x: 10, y: 38 },
  { op: "Z" },
];

describe("marker variable width", () => {
  it("clamps minimum and maximum to a non-negative range", () => {
    const reversed = variableStrokeWidth({ minimum: -2, maximum: 1.4, seed: 2n });
    expect(reversed.minimum).toBeCloseTo(0, 4);
    expect(reversed.maximum).toBeCloseTo(1.4, 4);
    for (const value of samples(reversed)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1.4);
    }

    const bothNegative = variableStrokeWidth({ minimum: -4, maximum: -1, seed: 2n });
    expect(bothNegative.minimum).toBeCloseTo(0, 4);
    expect(bothNegative.maximum).toBeCloseTo(0, 4);
    expect(variableMultiplier(bothNegative, 0.4)).toBeCloseTo(0, 4);
  });

  it("gives marker the wavelength and slew defaults and keeps multiplier(at) on frequency", () => {
    const width = variableOf(markerBrush({ variation: 0.4, seed: 6n }));
    expect(width.wavelength).toBe(DEFAULT_MARKER_WAVELENGTH);
    expect(width.maxSlew).toBe(DEFAULT_MARKER_MAX_SLEW);
    expect(width.frequency).toBeCloseTo(3, 4);
    expect(MARKER_VARIANCE_SCALE).toBeCloseTo(0.05, 4);
    // variation 0.4 resolves to [0.6, 1.4]. Scale 0.05 stores [0.98, 1.02].
    expect(width.minimum).toBeCloseTo(0.98, 4);
    expect(width.maximum).toBeCloseTo(1.02, 4);
    expect(width.taperStart).toBe(0);
    expect(width.taperEnd).toBe(0);
    expect(markerBrush({ variation: 0.4, seed: 6n }).minimumThickness).toBe(
      DEFAULT_MINIMUM_THICKNESS,
    );
    expect(markerBrush().minimumThickness).toBe(DEFAULT_MINIMUM_THICKNESS);
    expect(markerBrush({ variation: 0, seed: 99n }).thicknessProfile).toEqual({ kind: "uniform" });
    expect(markerBrush({ minimum: 1, maximum: 1 }).thicknessProfile).toEqual({ kind: "uniform" });
    expect(markerBrush({ variation: -0.4, seed: 6n }).thicknessProfile).toEqual({
      kind: "uniform",
    });

    // A scale below 0 clamps to 0, which collapses [0.6, 1.4] to the center.
    // That span is identically 1, so the marker stays uniform.
    expect(markerBrush({ variation: 0.4, seed: 6n, varianceScale: -1 })).toEqual(
      markerBrush({ variation: 0.4, seed: 6n, varianceScale: 0 }),
    );
    expect(markerBrush({ variation: 0.4, seed: 6n, varianceScale: -1 }).thicknessProfile).toEqual({
      kind: "uniform",
    });
    // A scale above 1 clamps to 1 and keeps the full resolved span.
    const full = variableOf(markerBrush({ variation: 0.4, seed: 6n, varianceScale: 2 }));
    expect(markerBrush({ variation: 0.4, seed: 6n, varianceScale: 2 })).toEqual(
      markerBrush({ variation: 0.4, seed: 6n, varianceScale: 1 }),
    );
    const fullSpan = resolvedVariableStrokeWidth(full);
    expect(fullSpan.minimum).toBeCloseTo(0.6, 4);
    expect(fullSpan.maximum).toBeCloseTo(1.4, 4);

    const previous = variableOf(
      markerBrush({
        variation: 0.4,
        seed: 6n,
        frequency: 3,
        wavelength: null,
        maxSlew: Number.POSITIVE_INFINITY,
      }),
    );
    expect(previous.wavelength).toBeUndefined();
    expect(previous.maxSlew).toBe(Number.POSITIVE_INFINITY);
  });

  it("keeps a short contour quieter than per-contour frequency", () => {
    const length = 36;
    const limited = variableStrokeWidth({
      variation: 1,
      minimum: 0.25,
      maximum: 1.6,
      seed: 4n,
      wavelength: DEFAULT_MARKER_WAVELENGTH,
      maxSlew: DEFAULT_MARKER_MAX_SLEW,
    });
    const packed = variableStrokeWidth({
      variation: 1,
      minimum: 0.25,
      maximum: 1.6,
      seed: 4n,
      frequency: 3,
      wavelength: null,
      maxSlew: Number.POSITIVE_INFINITY,
    });
    expect(span(arcSamples(limited, length))).toBeLessThan(span(arcSamples(packed, length)) * 0.55);
    for (const value of arcSamples(limited, length)) {
      expect(value).toBeGreaterThanOrEqual(limited.minimum!);
      expect(value).toBeLessThanOrEqual(limited.maximum!);
    }
    for (const value of arcSamples(packed, length)) {
      expect(value).toBeGreaterThanOrEqual(packed.minimum!);
      expect(value).toBeLessThanOrEqual(packed.maximum!);
    }
  });

  it("still lets a taper reach a point after the slew limit", () => {
    const profile = markerBrush({
      variation: 1,
      minimum: 0.25,
      maximum: 1.45,
      taperStart: 0.12,
      taperEnd: 0.16,
      seed: 19n,
      minimumThickness: 0,
    });
    const drawn = pointsOf(
      outline(
        profile,
        [
          { op: "M", x: 24, y: 100 },
          { op: "L", x: 168, y: 100 },
        ],
        18,
      ),
    );
    const spread = (points: readonly { y: number }[]): number =>
      Math.max(...points.map((point) => point.y)) - Math.min(...points.map((point) => point.y));
    const end = drawn.filter((point) => point.x > 164);
    const middle = drawn.filter((point) => point.x > 80 && point.x < 110);
    expect(end.length).toBeGreaterThan(0);
    expect(middle.length).toBeGreaterThan(0);
    expect(spread(end)).toBeLessThan(2);
    expect(spread(middle)).toBeGreaterThan(8);
  });

  it("stops a neighboring sample from jumping", () => {
    const points = [0, 1, 2, 3, 4].map((index) => ({ x: index * 10, y: 0 }));
    const spike = [2, 2, 14, 14, 2];
    const limited = limitWidthSlew(spike, points, false, 0.3);
    expect(limitWidthSlew(spike, points, false, Number.POSITIVE_INFINITY)).toEqual(spike);
    for (let index = 1; index < limited.length; index += 1) {
      expect(Math.abs(limited[index]! - limited[index - 1]!)).toBeLessThanOrEqual(
        0.3 * 10 + 0.0001,
      );
    }
    expect(Math.max(...limited)).toBeLessThan(Math.max(...spike));
  });

  it("keeps an unlimited outline on the unsmoothed profile and changes a short square", () => {
    const unlimited = markerBrush({
      variation: 0.45,
      seed: 21n,
      frequency: 3,
      wavelength: null,
      maxSlew: Number.POSITIVE_INFINITY,
    });
    const again = markerBrush({
      variation: 0.45,
      seed: 21n,
      frequency: 3,
      wavelength: null,
      maxSlew: Number.POSITIVE_INFINITY,
    });
    expect(pointsOf(outline(unlimited, square, 8))).toEqual(pointsOf(outline(again, square, 8)));
    const limited = markerBrush({ variation: 0.45, seed: 21n });
    expect(pointsOf(outline(limited, square, 8))).not.toEqual(
      pointsOf(outline(unlimited, square, 8)),
    );
  });

  it("keeps a direct variable profile on the full span and a default brush at floor 0", () => {
    const width = variableStrokeWidth({ variation: 0.4, seed: 7n });
    const resolved = resolvedVariableStrokeWidth(width);
    expect(resolved.minimum).toBeCloseTo(0.6, 4);
    expect(resolved.maximum).toBeCloseTo(1.4, 4);
    expect(defaultBrushProfile().minimumThickness).toBeUndefined();
  });

  it("keeps a horizontal bar and a tapered end above the marker floor", () => {
    const stroke = 20;
    const floor = stroke * DEFAULT_MINIMUM_THICKNESS;
    const horizontal = outline(
      markerBrush(),
      [
        { op: "M", x: 0, y: 80 },
        { op: "L", x: 240, y: 80 },
      ],
      stroke,
    );
    const vertical = outline(
      markerBrush(),
      [
        { op: "M", x: 80, y: 0 },
        { op: "L", x: 80, y: 240 },
      ],
      stroke,
    );
    const spread = (path: Path, axis: "x" | "y"): number => {
      const values = pointsOf(path).map((point) => point[axis]);
      return Math.max(...values) - Math.min(...values);
    };
    expect(spread(horizontal, "y")).toBeGreaterThan(floor + 4);
    expect(spread(vertical, "x")).toBeGreaterThanOrEqual(floor - 0.05);
    expect(spread(vertical, "x")).toBeLessThan(stroke * 0.35);

    const tapered = markerBrush({
      variation: 1,
      minimum: 0.25,
      maximum: 1.45,
      taperStart: 0.2,
      taperEnd: 0.2,
      seed: 19n,
    });
    const drawn = pointsOf(
      outline(
        tapered,
        [
          { op: "M", x: 0, y: 80 },
          { op: "L", x: 240, y: 80 },
        ],
        stroke,
      ),
    );
    const end = drawn.filter((point) => point.x > 236);
    expect(end.length).toBeGreaterThan(0);
    const endSpread =
      Math.max(...end.map((point) => point.y)) - Math.min(...end.map((point) => point.y));
    expect(endSpread).toBeGreaterThanOrEqual(floor - 0.05);
  });
});
