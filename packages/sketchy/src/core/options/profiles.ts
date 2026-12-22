import {
  DEFAULT_MARKER_MAX_SLEW,
  DEFAULT_MARKER_WAVELENGTH,
  DEFAULT_MINIMUM_THICKNESS,
  MARKER_VARIANCE_SCALE,
  scaleVariableStrokeWidth,
  variableChangesWidth,
} from "../stroke/profile.js";
import type {
  BrushCap,
  BrushJoin,
  BrushProfile,
  BrushTip,
  CrayonStyle,
  Seed,
  ThicknessProfile,
  VariableStrokeWidth,
} from "../../types/index.js";

const CIRCULAR: BrushTip = { roundness: 1, angle: 0, directionSensitive: false };
const FLAT: BrushTip = { roundness: 0.2, angle: 0, directionSensitive: true };
const CALLIGRAPHIC: BrushTip = { roundness: 0.3, angle: Math.PI / 4, directionSensitive: true };

/**
 * `BrushProfile.default`: a circular tip, even thickness, and round cap and join.
 * Rendering stays on the native stroke. `defaultSketchOptions()` uses this object.
 */
export function defaultBrushProfile(): BrushProfile {
  return {
    tip: { ...CIRCULAR },
    thicknessProfile: { kind: "uniform" },
    cap: "round",
    join: "round",
    opacityProfile: { kind: "uniform" },
  };
}

/** `BrushProfile.calligraphic`: a 45° flat tip with a short taper at both ends. */
export function calligraphicBrush(): BrushProfile {
  return {
    tip: { ...CALLIGRAPHIC },
    thicknessProfile: { kind: "taperBoth", start: 0.15, end: 0.15 },
    cap: "round",
    join: "round",
    opacityProfile: { kind: "uniform" },
  };
}

/** Options for `markerBrush`. Omitted fields match `BrushProfile.marker()`. */
export interface MarkerBrushOptions {
  /** Fraction of `strokeWidth` the width may wander, 0...1. Default 0. */
  variation?: number;
  /** Lower body multiplier of `strokeWidth`. */
  minimum?: number;
  /** Upper body multiplier of `strokeWidth`. */
  maximum?: number;
  /** Fraction of the stroke that thins at the start. Default 0. */
  taperStart?: number;
  /** Fraction of the stroke that thins at the end. Default 0. */
  taperEnd?: number;
  /** Pressure multipliers along the stroke. Default empty. */
  pressure?: readonly number[];
  /** Stable noise seed. Default 1. */
  seed?: Seed;
  /** Cycles along one subpath when `wavelength` is omitted. Default 3. */
  frequency?: number;
  /**
   * Points per noise cycle. Omitted uses 240. `null` keeps `frequency`
   * and is the earlier per-contour noise.
   */
  wavelength?: number | null;
  /**
   * Largest multiplier change per point of arc length. Omitted uses 0.015.
   * `Infinity` does not smooth neighboring samples.
   */
  maxSlew?: number;
  /**
   * Fraction of the resolved span to keep. Omitted uses 0.05. `1` keeps the full span.
   * Applied only by `markerBrush`, not by `variableStrokeWidth`.
   */
  varianceScale?: number;
  /**
   * Painted width floor as a fraction of `strokeWidth`, after the flat tip and the taper.
   * Omitted uses 0.16. `0` disables the floor.
   */
  minimumThickness?: number;
}

/** Arguments for a direct `VariableStrokeWidth`. Defaults are unlimited: no wavelength, no slew. */
export interface VariableStrokeWidthOptions {
  variation?: number;
  minimum?: number;
  maximum?: number;
  taperStart?: number;
  taperEnd?: number;
  pressure?: readonly number[];
  seed?: Seed;
  frequency?: number;
  /** `null` or omitted uses `frequency`. A number is clamped to at least 8. */
  wavelength?: number | null;
  /** Omitted is infinite, so neighboring samples are not smoothed. */
  maxSlew?: number;
}

/**
 * A direct variable profile. `wavelength` stays omitted and `maxSlew` is infinite,
 * so the outline keeps per-contour `frequency` and skips the slew limit.
 * `markerBrush` is the one that defaults those two to 240 and 0.015.
 */
export function variableStrokeWidth(options: VariableStrokeWidthOptions = {}): VariableStrokeWidth {
  const variation = Math.min(1, Math.max(0, options.variation ?? 0));
  const bounds = clampedBounds(options.minimum, options.maximum, variation);
  const wavelength =
    options.wavelength === undefined || options.wavelength === null
      ? undefined
      : Math.max(8, options.wavelength);
  const maxSlew =
    options.maxSlew === undefined
      ? Number.POSITIVE_INFINITY
      : options.maxSlew < 0
        ? 0
        : options.maxSlew;
  return {
    variation,
    ...(bounds ? { minimum: bounds.minimum, maximum: bounds.maximum } : {}),
    taperStart: Math.min(1, Math.max(0, options.taperStart ?? 0)),
    taperEnd: Math.min(1, Math.max(0, options.taperEnd ?? 0)),
    pressure: options.pressure ?? [],
    seed: options.seed ?? 1n,
    frequency: Math.max(0.5, options.frequency ?? 3),
    ...(wavelength !== undefined ? { wavelength } : {}),
    maxSlew,
  };
}

/**
 * `BrushProfile.marker`. With no width change this is a flat tip, butt caps,
 * bevel joins, and an even width. Any variation, bound, taper, or pressure
 * that actually changes the width stores `ThicknessProfile.variable` on that
 * same tip, with a 240-point wavelength, a 0.015 slew, and a variance scale
 * of 0.05 unless the caller sets them. The painted width stays at least 0.16
 * of `strokeWidth` unless `minimumThickness` is set.
 */
export function markerBrush(options?: MarkerBrushOptions): BrushProfile {
  const floor = Math.max(0, options?.minimumThickness ?? DEFAULT_MINIMUM_THICKNESS);
  const base = {
    tip: { ...FLAT },
    cap: "butt" as const,
    join: "bevel" as const,
    opacityProfile: { kind: "uniform" as const },
    minimumThickness: floor,
  };
  const width = scaleVariableStrokeWidth(
    variableStrokeWidth({
      variation: options?.variation ?? 0,
      ...(options?.minimum !== undefined ? { minimum: options.minimum } : {}),
      ...(options?.maximum !== undefined ? { maximum: options.maximum } : {}),
      taperStart: options?.taperStart ?? 0,
      taperEnd: options?.taperEnd ?? 0,
      pressure: options?.pressure ?? [],
      seed: options?.seed ?? 1n,
      frequency: options?.frequency ?? 3,
      wavelength:
        options?.wavelength === undefined ? DEFAULT_MARKER_WAVELENGTH : options.wavelength,
      maxSlew: options?.maxSlew === undefined ? DEFAULT_MARKER_MAX_SLEW : options.maxSlew,
    }),
    options?.varianceScale ?? MARKER_VARIANCE_SCALE,
  );
  if (!variableChangesWidth(width)) return { ...base, thicknessProfile: { kind: "uniform" } };
  return {
    ...base,
    thicknessProfile: { kind: "variable", width },
  };
}

function clampedBounds(
  minimum: number | undefined,
  maximum: number | undefined,
  variation: number,
): { minimum: number; maximum: number } | undefined {
  if (minimum === undefined && maximum === undefined) return undefined;
  const lower = minimum ?? 1 - variation;
  const upper = maximum ?? 1 + variation;
  const low = Math.max(0, Math.min(lower, upper));
  return { minimum: low, maximum: Math.max(low, Math.max(lower, upper)) };
}

/** `BrushProfile.crayon`. `overrides` replace the Swift default crayon fields. */
export function crayonBrush(overrides?: Partial<CrayonStyle>): BrushProfile {
  return {
    ...defaultBrushProfile(),
    crayon: {
      grain: 0.28,
      edgeRoughness: 0.75,
      widthVariation: 0.18,
      opacityVariation: 0.35,
      passes: 2,
      baseOpacity: 0.8,
      baseSoftness: 0.5,
      grit: 0.92,
      flakeSize: 1.45,
      seed: 1n,
      ...overrides,
    },
  };
}

/**
 * False when the stroke can be a native stroke (the Swift `requiresCustomRendering` check).
 * A circular tip with even thickness, round or butt caps, and no texture stays native.
 */
export function brushUsesNativeStroke(profile: BrushProfile): boolean {
  if (profile.crayon || profile.watercolor) return false;
  if (profile.opacityProfile.kind !== "uniform") return false;
  if (typeof profile.join === "object") return false;
  if (thicknessChanges(profile.thicknessProfile)) return false;
  return !(profile.tip.directionSensitive && profile.tip.roundness < 0.99);
}

/** Copies a profile so a later edit of one field does not alias the previous brush. */
export function copyBrushProfile(profile: BrushProfile): BrushProfile {
  return {
    ...profile,
    tip: { ...profile.tip },
    opacityProfile: { ...profile.opacityProfile },
    ...(profile.crayon ? { crayon: { ...profile.crayon } } : {}),
    ...(profile.watercolor ? { watercolor: { ...profile.watercolor } } : {}),
  };
}

/** Cap stored on a profile. Used by `RoughView.strokeCap`. */
export function profileWithCap(profile: BrushProfile, cap: BrushCap): BrushProfile {
  return { ...copyBrushProfile(profile), cap };
}

/** Join stored on a profile. Used by `RoughView.strokeJoin`. */
export function profileWithJoin(profile: BrushProfile, join: BrushJoin): BrushProfile {
  return { ...copyBrushProfile(profile), join };
}

/** Thickness stored on a profile. `widthStops` uses this and keeps the tip, cap, and join. */
export function profileWithThickness(
  profile: BrushProfile,
  thicknessProfile: ThicknessProfile,
): BrushProfile {
  return { ...copyBrushProfile(profile), thicknessProfile };
}

function thicknessChanges(profile: ThicknessProfile): boolean {
  if (profile.kind === "uniform") return false;
  if (profile.kind === "stops") return profile.stops.length > 0;
  return true;
}
