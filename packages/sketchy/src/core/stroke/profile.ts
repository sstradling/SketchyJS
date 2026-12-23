import type {
  BrushTip,
  OpacityProfile,
  OpacityStop,
  ThicknessProfile,
  VariableStrokeWidth,
  WidthStop,
} from "../../types/index.js";

const MASK = (1n << 64n) - 1n;

const u64 = (n: bigint): bigint => n & MASK;

/** Wrapping add, Swift `&+` on `UInt64`. */
const add = (a: bigint, b: bigint): bigint => u64(a + b);

/** Wrapping multiply, Swift `&*` on `UInt64`. */
const mul = (a: bigint, b: bigint): bigint => u64(a * b);

/**
 * SplitMix mix of `(seed, lattice index)` into `[0, 1)`.
 * Shared by `SeededNoise` and `VariableStrokeWidth`.
 */
function hashUnit(index: bigint, seed: bigint): number {
  let z = add(seed, mul(index, 0x9e3779b97f4a7c15n));
  z = mul(z ^ (z >> 30n), 0xbf58476d1ce4e5b9n);
  z = mul(z ^ (z >> 27n), 0x94d049bb133111ebn);
  z = z ^ (z >> 31n);
  return Math.fround(Number(z >> 40n) / 16777216);
}

/** 1-D value noise in `[0, 1)`. `x` is in noise cycles. Sketchy's `SeededNoise.unit`. */
export function noiseUnit(x: number, seed: bigint): number {
  const i = Math.floor(x);
  const fraction = x - i;
  const fade = fraction * fraction * (3 - 2 * fraction);
  const left = hashUnit(BigInt(i), seed);
  const right = hashUnit(BigInt(i) + 1n, seed);
  return left + (right - left) * fade;
}

/** Value noise that repeats every `period` lattice cells. `SeededNoise.unitPeriodic`. */
export function noiseUnitPeriodic(x: number, period: number, seed: bigint): number {
  const cells = Math.max(1, period);
  const span = cells;
  let wrapped = x % span;
  if (wrapped < 0) wrapped += span;
  const i = Math.floor(wrapped);
  const fraction = wrapped - i;
  const fade = fraction * fraction * (3 - 2 * fraction);
  const leftIndex = i % cells;
  const rightIndex = (leftIndex + 1) % cells;
  const left = hashUnit(BigInt(leftIndex), seed);
  const right = hashUnit(BigInt(rightIndex), seed);
  return left + (right - left) * fade;
}

/** Smooth value in `[-1, 1]`. `SeededNoise.signed`. */
export function noiseSigned(x: number, seed: bigint): number {
  return noiseUnit(x, seed) * 2 - 1;
}

/** Pulls `value` toward `join` within `window` of either end. Sketchy's `seamBlend`. */
export function seamBlend(value: number, join: number, t: number, window: number): number {
  if (!(window > 0)) return value;
  const edge = Math.min(Math.max(0, t), Math.max(0, 1 - t));
  if (edge >= window) return value;
  const mix = edge / window;
  const smooth = mix * mix * (3 - 2 * mix);
  return join + (value - join) * smooth;
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

function interpolate(values: readonly number[], t: number): number {
  if (values.length === 0) return 1;
  const first = values[0] ?? 1;
  if (values.length === 1) return first;
  const scaled = t * (values.length - 1);
  const lower = Math.floor(scaled);
  const upper = Math.min(lower + 1, values.length - 1);
  const fraction = scaled - lower;
  const a = values[lower] ?? first;
  const b = values[upper] ?? a;
  return a + (b - a) * fraction;
}

interface ResolvedVariable {
  amount: number;
  minimum: number;
  maximum: number;
  taperStart: number;
  taperEnd: number;
  pressure: readonly number[];
  seed: bigint;
  frequency: number;
}

/** Points per cycle `markerBrush` uses when `wavelength` is omitted. */
export const DEFAULT_MARKER_WAVELENGTH = 240;

/** Slew `markerBrush` uses when `maxSlew` is omitted. */
export const DEFAULT_MARKER_MAX_SLEW = 0.015;

/** Fraction of the resolved span `markerBrush` keeps. */
export const MARKER_VARIANCE_SCALE = 0.05;

/** Painted-width floor `markerBrush` uses, as a fraction of `strokeWidth`. */
export const DEFAULT_MINIMUM_THICKNESS = 0.16;

/**
 * Resolves the public `VariableStrokeWidth` arguments the way Swift's initializer does.
 * `amount` is how much of `[minimum, maximum]` the noise uses. Variation alone is the
 * whole span, so the amount is 1. Explicit bounds with variation 0 also use the whole span.
 */
function resolveVariable(width: VariableStrokeWidth): ResolvedVariable {
  const variation = Math.min(1, Math.max(0, width.variation));
  const explicit = width.minimum !== undefined || width.maximum !== undefined;
  let minimum = 1;
  let maximum = 1;
  let amount = 0;
  if (width.amount !== undefined && explicit) {
    const lower = width.minimum ?? 1;
    const upper = width.maximum ?? 1;
    minimum = Math.max(0, Math.min(lower, upper));
    maximum = Math.max(minimum, Math.max(lower, upper));
    amount = Math.min(1, Math.max(0, width.amount));
  } else if (explicit || variation > 0) {
    const lower = width.minimum ?? 1 - variation;
    const upper = width.maximum ?? 1 + variation;
    minimum = Math.max(0, Math.min(lower, upper));
    maximum = Math.max(minimum, Math.max(lower, upper));
    amount = explicit ? (variation > 0 ? variation : 1) : 1;
  } else if (width.pressure.length > 0 || width.taperStart > 0 || width.taperEnd > 0) {
    const peak = width.pressure.reduce((m, v) => Math.max(m, v), 1);
    minimum = 0;
    maximum = Math.max(1, peak);
    amount = 0;
  }
  return {
    amount,
    minimum,
    maximum,
    taperStart: Math.min(1, Math.max(0, width.taperStart)),
    taperEnd: Math.min(1, Math.max(0, width.taperEnd)),
    pressure: width.pressure,
    seed: BigInt(width.seed),
    frequency: Math.max(0.5, width.frequency),
  };
}

/** Resolved bounds and amount, matching Swift's stored `VariableStrokeWidth` fields. */
export function resolvedVariableStrokeWidth(width: VariableStrokeWidth): {
  amount: number;
  minimum: number;
  maximum: number;
} {
  const resolved = resolveVariable(width);
  return { amount: resolved.amount, minimum: resolved.minimum, maximum: resolved.maximum };
}

/**
 * Pulls `[minimum, maximum]` toward its center. `scale` 1 leaves the span.
 * `amount` stays the same. Sketchy's `VariableStrokeWidth.scaledVariance`.
 */
export function scaleVariableStrokeWidth(
  width: VariableStrokeWidth,
  scale: number,
): VariableStrokeWidth {
  const resolved = resolveVariable(width);
  const clamped = Math.min(1, Math.max(0, scale));
  if (!(resolved.amount > 0) || !(resolved.maximum > resolved.minimum) || !(clamped < 1)) {
    return width;
  }
  const center = (resolved.minimum + resolved.maximum) / 2;
  const usedHalf =
    ((resolved.maximum - resolved.minimum) / 2) * Math.min(resolved.amount, 1) * clamped;
  const storedHalf = usedHalf / Math.min(resolved.amount, 1);
  const minimum = Math.max(0, center - storedHalf);
  return {
    ...width,
    amount: resolved.amount,
    minimum,
    maximum: Math.max(minimum, center + storedHalf),
  };
}

/** True when the multiplier is not identically 1. Sketchy's `changesWidth`. */
export function variableChangesWidth(width: VariableStrokeWidth): boolean {
  const resolved = resolveVariable(width);
  if (resolved.taperStart > 0 || resolved.taperEnd > 0 || resolved.pressure.length > 0) return true;
  if (resolved.amount <= 0) return false;
  return Math.abs(resolved.minimum - 1) > 0.000001 || Math.abs(resolved.maximum - 1) > 0.000001;
}

/**
 * Width multiplier of a variable profile. Sketchy's `VariableStrokeWidth.multiplier(at:)`.
 * `arcLength` lets a set `wavelength` count cycles in points. Omitted, the multiplier
 * uses `frequency` even when `wavelength` is set.
 */
export function variableMultiplier(
  width: VariableStrokeWidth,
  t: number,
  arcLength?: number,
): number {
  const resolved = resolveVariable(width);
  return evaluated(resolved, t, cycleCount(width, resolved, arcLength));
}

/** Noise and pressure before the taper, so a slew limit can run and the ends can still reach a point. */
export function variableUntapered(
  width: VariableStrokeWidth,
  t: number,
  arcLength: number,
): number {
  const resolved = resolveVariable(width);
  return untapered(resolved, t, cycleCount(width, resolved, arcLength));
}

/** Taper multiplier in 0...1. `1` when both tapers are 0. */
export function variableTaperFactor(width: VariableStrokeWidth, t: number): number {
  return taperFactor(resolveVariable(width), t);
}

function cycleCount(
  width: VariableStrokeWidth,
  resolved: ResolvedVariable,
  arcLength: number | undefined,
): number {
  if (width.wavelength !== undefined && width.wavelength > 0 && arcLength !== undefined) {
    return Math.max(0, arcLength) / Math.max(8, width.wavelength);
  }
  return resolved.frequency;
}

function taperFactor(width: ResolvedVariable, t: number): number {
  const clamped = clamp01(t);
  if (!(width.taperStart > 0 || width.taperEnd > 0)) return 1;
  return Math.min(taperIn(width.taperStart, clamped), taperOut(width.taperEnd, clamped));
}

function evaluated(width: ResolvedVariable, t: number, cycles: number): number {
  const raw = untapered(width, t, cycles) * taperFactor(width, t);
  const floor = width.taperStart > 0 || width.taperEnd > 0 ? 0 : width.minimum;
  return Math.min(width.maximum, Math.max(floor, raw));
}

function untapered(width: ResolvedVariable, t: number, cycles: number): number {
  const clamped = clamp01(t);
  const body = noisyBody(width, clamped, cycles);
  const pressure = width.pressure.length === 0 ? 1 : interpolate(width.pressure, clamped);
  return Math.min(width.maximum, Math.max(width.minimum, body * pressure));
}

function noisyBody(width: ResolvedVariable, t: number, cycles: number): number {
  if (!(width.amount > 0)) return 1;
  if (!(width.maximum > width.minimum)) return width.minimum;
  const noise = noiseSigned(t * cycles, width.seed);
  const center = (width.minimum + width.maximum) / 2;
  const half = (width.maximum - width.minimum) / 2;
  return center + noise * half * Math.min(width.amount, 1);
}

function taperIn(start: number, t: number): number {
  if (!(start > 0)) return 1;
  return t < start ? t / start : 1;
}

function taperOut(end: number, t: number): number {
  if (!(end > 0)) return 1;
  const endStart = 1 - end;
  return t > endStart ? (1 - t) / end : 1;
}

/** Absolute width through stops. Empty stops return `undefined`. */
export function widthAtStops(stops: readonly WidthStop[], t: number): number | undefined {
  if (stops.length === 0) return undefined;
  const clamped = clamp01(t);
  const sorted = [...stops].sort((a, b) => a.position - b.position);
  const collapsed: WidthStop[] = [];
  for (const stop of sorted) {
    const last = collapsed[collapsed.length - 1];
    if (last && last.position === stop.position) collapsed[collapsed.length - 1] = stop;
    else collapsed.push(stop);
  }
  const first = collapsed[0];
  const last = collapsed[collapsed.length - 1];
  if (!first || !last) return undefined;
  if (clamped <= first.position) return first.width;
  if (clamped >= last.position) return last.width;
  for (let i = 1; i < collapsed.length; i++) {
    const right = collapsed[i]!;
    if (clamped <= right.position) {
      const left = collapsed[i - 1]!;
      const span = right.position - left.position;
      if (span <= 0) return right.width;
      const fraction = (clamped - left.position) / span;
      return left.width + (right.width - left.width) * fraction;
    }
  }
  return last.width;
}

/** Thickness multiplier at `t`. `.stops` returns 1; use `thicknessWidth` for point widths. */
export function thicknessMultiplier(profile: ThicknessProfile, t: number): number {
  const clamped = clamp01(t);
  switch (profile.kind) {
    case "uniform":
      return 1;
    case "taperIn":
      return taperIn(profile.start, clamped);
    case "taperOut":
      return taperOut(profile.end, clamped);
    case "taperBoth":
      return Math.min(taperIn(profile.start, clamped), taperOut(profile.end, clamped));
    case "pressure":
    case "custom":
      return interpolate(profile.values, clamped);
    case "variable":
      return variableMultiplier(profile.width, clamped);
    case "stops":
      return 1;
  }
}

/** Stroke width in points at `t`, before the closed-join blend. Non-empty stops ignore `strokeWidth`. */
function rawThickness(
  profile: ThicknessProfile,
  t: number,
  strokeWidth: number,
  arcLength?: number,
): number {
  if (profile.kind === "stops") return widthAtStops(profile.stops, t) ?? strokeWidth;
  if (profile.kind === "variable")
    return variableMultiplier(profile.width, t, arcLength) * strokeWidth;
  return thicknessMultiplier(profile, t) * strokeWidth;
}

/**
 * Stroke width in points at `t`.
 *
 * Open strokes match the profile directly. A closed contour blends the first
 * and last 6% of the loop toward the width at `t = 0`, so the join meets.
 * A uniform profile is unchanged. Sketchy's `ThicknessProfile.width(at:strokeWidth:closed:)`.
 */
export function thicknessWidth(
  profile: ThicknessProfile,
  t: number,
  strokeWidth: number,
  closed = false,
  arcLength?: number,
): number {
  const raw = rawThickness(profile, t, strokeWidth, arcLength);
  if (!closed || !thicknessVaries(profile)) return raw;
  return seamBlend(raw, rawThickness(profile, 0, strokeWidth, arcLength), clamp01(t), 0.06);
}

/**
 * Limits how fast a sequence of widths may change along a polyline.
 * Infinite `maxDeltaPerPoint` returns `values`. Sketchy's `WidthSlew.limit`.
 */
export function limitWidthSlew(
  values: readonly number[],
  points: readonly { x: number; y: number }[],
  closed: boolean,
  maxDeltaPerPoint: number,
): number[] {
  if (values.length !== points.length || values.length <= 1 || !Number.isFinite(maxDeltaPerPoint)) {
    return [...values];
  }
  const capPerPoint = Math.max(0, maxDeltaPerPoint);
  const step = (current: number, target: number, ds: number): number => {
    const cap = capPerPoint * Math.max(0, ds);
    return target > current ? Math.min(target, current + cap) : Math.max(target, current - cap);
  };
  const distance = (start: number, end: number): number => {
    const from = points[start];
    const to = points[end];
    if (!from || !to) return 0;
    return Math.hypot(to.x - from.x, to.y - from.y);
  };
  const forward = [...values];
  for (let index = 1; index < values.length; index += 1) {
    forward[index] = step(forward[index - 1]!, values[index]!, distance(index - 1, index));
  }
  if (closed) {
    const last = values.length - 1;
    forward[0] = step(forward[last]!, forward[0]!, distance(last, 0));
    for (let index = 1; index < values.length; index += 1) {
      forward[index] = step(forward[index - 1]!, forward[index]!, distance(index - 1, index));
    }
  }
  const backward = [...forward];
  for (let index = values.length - 2; index >= 0; index -= 1) {
    backward[index] = step(backward[index + 1]!, forward[index]!, distance(index, index + 1));
  }
  if (closed) {
    const last = values.length - 1;
    backward[last] = step(backward[0]!, backward[last]!, distance(last, 0));
  }
  return backward;
}

/** True when an open stroke should vary its width. */
export function thicknessVaries(profile: ThicknessProfile): boolean {
  if (profile.kind === "uniform") return false;
  if (profile.kind === "stops") return profile.stops.length > 0;
  return true;
}

/**
 * Effective width of an elliptical tip. A circular tip, or one that is not
 * direction sensitive, returns `baseWidth`. Sketchy's `BrushTip.effectiveWidth`.
 */
export function effectiveWidth(tip: BrushTip, baseWidth: number, strokeAngle: number): number {
  if (!tip.directionSensitive || tip.roundness >= 1) return baseWidth;
  const a = baseWidth / 2;
  const b = a * tip.roundness;
  const relative = strokeAngle - tip.angle;
  const cosTheta = Math.cos(relative);
  const sinTheta = Math.sin(relative);
  const denominator = Math.sqrt((b * cosTheta) ** 2 + (a * sinTheta) ** 2);
  if (denominator <= 0.001) return baseWidth;
  return (2 * a * b) / denominator;
}

function opacityInterpolate(stops: readonly OpacityStop[], t: number): number {
  if (stops.length === 0) return 1;
  const ordered = [...stops].sort((a, b) => a.position - b.position);
  const first = ordered[0]!;
  if (t <= first.position) return first.opacity;
  for (let i = 1; i < ordered.length; i++) {
    const right = ordered[i]!;
    if (t > right.position) continue;
    const left = ordered[i - 1]!;
    const span = right.position - left.position;
    if (span <= 0.000001) return right.opacity;
    const fraction = (t - left.position) / span;
    return left.opacity + (right.opacity - left.opacity) * fraction;
  }
  return ordered[ordered.length - 1]!.opacity;
}

/** Opacity multiplier at `t`, not including `strokeOpacity`. Sketchy's `OpacityProfile.value`. */
export function opacityAt(profile: OpacityProfile, t: number, periodic = false): number {
  const clamped = clamp01(t);
  switch (profile.kind) {
    case "uniform":
      return 1;
    case "values":
      return clamp01(interpolate(profile.values.map(clamp01), clamped));
    case "stops":
      return clamp01(opacityInterpolate(profile.stops, clamped));
    case "noise": {
      const { minimum, maximum, variation, seed, frequency } = profile.noise;
      if (!(maximum > minimum) || !(variation > 0)) return (minimum + maximum) / 2;
      const noise = periodic
        ? noiseUnitPeriodic(
            clamped * Math.max(1, Math.round(frequency)),
            Math.max(1, Math.round(frequency)),
            BigInt(seed),
          )
        : noiseUnit(clamped * frequency, BigInt(seed));
      const signed = noise * 2 - 1;
      const mid = (minimum + maximum) / 2;
      const half = (maximum - minimum) / 2;
      return clamp01(Math.min(maximum, Math.max(minimum, mid + signed * half * variation)));
    }
  }
}

/** True when opacity is not a single constant. Sketchy's `variesAlongStroke`. */
export function opacityVaries(profile: OpacityProfile): boolean {
  switch (profile.kind) {
    case "uniform":
      return false;
    case "values": {
      const values = profile.values.map(clamp01);
      const first = values[0];
      if (first === undefined) return false;
      return values.some((v) => Math.abs(v - first) > 0.000001);
    }
    case "stops": {
      const first = profile.stops[0];
      if (!first) return false;
      return profile.stops.some((s) => Math.abs(s.opacity - first.opacity) > 0.000001);
    }
    case "noise":
      return (
        profile.noise.variation > 0 && profile.noise.maximum - profile.noise.minimum > 0.000001
      );
  }
}
