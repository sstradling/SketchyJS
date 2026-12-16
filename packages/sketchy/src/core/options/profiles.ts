import type {
  BrushCap,
  BrushJoin,
  BrushProfile,
  BrushTip,
  CrayonStyle,
  Seed,
  ThicknessProfile,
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
  /** Noise cycles along the stroke. Default 3. */
  frequency?: number;
}

/**
 * `BrushProfile.marker`. With no width change this is a flat tip, butt caps,
 * bevel joins, and an even width. Any variation, bound, taper, or pressure
 * stores `ThicknessProfile.variable` on that same tip.
 */
export function markerBrush(options?: MarkerBrushOptions): BrushProfile {
  const base = {
    tip: { ...FLAT },
    cap: "butt" as const,
    join: "bevel" as const,
    opacityProfile: { kind: "uniform" as const },
  };
  if (!markerChangesWidth(options)) return { ...base, thicknessProfile: { kind: "uniform" } };
  const variation = options?.variation ?? 0;
  return {
    ...base,
    thicknessProfile: {
      kind: "variable",
      width: {
        variation,
        ...(options?.minimum !== undefined ? { minimum: options.minimum } : {}),
        ...(options?.maximum !== undefined ? { maximum: options.maximum } : {}),
        taperStart: options?.taperStart ?? 0,
        taperEnd: options?.taperEnd ?? 0,
        pressure: options?.pressure ?? [],
        seed: options?.seed ?? 1n,
        frequency: options?.frequency ?? 3,
      },
    },
  };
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

function markerChangesWidth(options: MarkerBrushOptions | undefined): boolean {
  if (!options) return false;
  if ((options.variation ?? 0) !== 0) return true;
  if (options.minimum !== undefined || options.maximum !== undefined) return true;
  if ((options.taperStart ?? 0) !== 0 || (options.taperEnd ?? 0) !== 0) return true;
  return (options.pressure?.length ?? 0) > 0;
}

function thicknessChanges(profile: ThicknessProfile): boolean {
  if (profile.kind === "uniform") return false;
  if (profile.kind === "stops") return profile.stops.length > 0;
  return true;
}
