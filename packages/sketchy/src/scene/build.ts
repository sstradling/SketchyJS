import { f, generateDrawing, type Shape } from "../core/index.js";
import { effectiveFillWeight, resolveSketchOptions } from "../core/options/index.js";
import type {
  Diagnostic,
  PluginUse,
  Scene,
  SceneNode,
  Size,
  SketchOptions,
} from "../types/index.js";
import { resolveGlyphContours } from "../stickers/glyph-contours.js";
import { assembleDrawing } from "./assemble.js";
import { attachShades } from "./shades.js";
import { applyCrayon, applyWatercolor, resolvedStyleSeed } from "./brush-host.js";
import { PluginNotRegisteredError } from "./errors.js";
import { createFillStage } from "./fill-stage.js";
import type { ResolvedPlugin } from "./registry.js";

/** The slice of a registry the builder needs. `SketchyRegistry` implements it. */
export interface FillResolver {
  resolveSpec(kind: "fill", spec: unknown): ResolvedPlugin;
}

/** One shape with the options and fill specification in effect when it was drawn. */
export interface DrawItem {
  readonly shape: Shape;
  readonly options: Partial<SketchOptions>;
  /** A plugin object, `plugin.with(...)` reference, or `{ kind, ...options }` spec; overrides `fillStyle`. */
  readonly fill?: unknown;
}

/** Styles the renderer paints itself. Scribble is a fill plugin; watercolor is a brush fill. */
const RENDERER_STYLES: ReadonlySet<string> = new Set(["watercolor"]);

/** Sketchy's `fillSpacingPattern`: one full pass per multiplier with growing fill weight. */
function spacingPasses(o: SketchOptions): SketchOptions[] {
  const pattern = o.fillSpacingPattern;
  if (!pattern || pattern.length === 0) return [o];
  const weight = effectiveFillWeight(o.strokeWidth, o.fillWeight);
  return pattern.map((multiplier, index) => ({
    ...o,
    fillSpacing: f(o.fillSpacing * multiplier),
    fillWeight: f(weight * f(1 + f(index * f(0.01)))),
  }));
}

/**
 * Test-only switch read off the raw draw options before `resolveSketchOptions` drops
 * unknown keys. It is not declared on `SketchOptions`.
 */
function keepInvisibleCrayon(raw: object): boolean {
  return (raw as { keepInvisibleCrayonLayers?: boolean }).keepInvisibleCrayonLayers === true;
}

/** Crayon and watercolor run only when that brush plugin is registered. */
function lookupBrush(
  resolver: FillResolver,
  id: string,
  fields: object,
): ResolvedPlugin | undefined {
  const reg = resolver as FillResolver & {
    has?(kind: string, pluginId: string): boolean;
    resolveSpec(kind: string, spec: unknown): ResolvedPlugin;
  };
  if (typeof reg.has !== "function" || !reg.has("brush", id)) return undefined;
  const { seed: _seed, ...rest } = fields as { seed?: unknown };
  return reg.resolveSpec("brush", { kind: id, ...rest });
}

/** Resolves the fill plugin of an item, reporting (not throwing) for unavailable built-in styles. */
function resolveFill(
  resolver: FillResolver,
  item: DrawItem,
  o: SketchOptions,
  report: (d: Diagnostic) => void,
): ResolvedPlugin | undefined {
  if (item.fill !== undefined) return resolver.resolveSpec("fill", item.fill);
  try {
    if (o.fillStyle === "watercolor") {
      const wash = o.brushProfile.watercolor;
      const drawingSeed = o.seed === undefined ? undefined : BigInt(o.seed);
      const seed = resolvedStyleSeed(wash?.seed, drawingSeed);
      return resolver.resolveSpec("fill", {
        kind: "watercolor",
        seed: Number(seed),
        ...(wash
          ? {
              pigment: wash.pigment,
              wetness: wash.wetness,
              edgeDarkening: wash.edgeDarkening,
              layers: wash.layers,
              variation: wash.variation,
              bleed: wash.bleed,
            }
          : {}),
      });
    }
    return resolver.resolveSpec("fill", { kind: o.fillStyle });
  } catch (error) {
    if (!(error instanceof PluginNotRegisteredError)) throw error;
    const known = RENDERER_STYLES.has(o.fillStyle);
    report({
      code: known ? "fill-style-unsupported" : "fill-not-registered",
      message: known
        ? `fill style "${o.fillStyle}" is not available yet; no fill was drawn`
        : `fill style "${o.fillStyle}" is not registered; no fill was drawn`,
    });
    return undefined;
  }
}

/**
 * Builds a renderer-independent `Scene` from drawn shapes.
 *
 * Request flow: `RoughView.build(size)` or the functional `sketch()` -> here -> per item:
 * `resolveSketchOptions` -> `createFillStage` (fill plugin) -> core `generateDrawing`
 * (one seeded stream, Sketchy draw order) -> `assembleDrawing` (layers) -> scene node. A
 * `fillSpacingPattern` produces one node per pass, like Sketchy's repeated renders.
 *
 * @param resolver registry that resolves fill plugins
 * @param items shapes in paint order
 * @param size canvas size; SVG paths are fitted into it
 */
export function buildScene(resolver: FillResolver, items: readonly DrawItem[], size: Size): Scene {
  const nodes: SceneNode[] = [];
  const diagnostics: Diagnostic[] = [];
  const uses = new Map<string, PluginUse>();
  const seen = new Set<string>();
  const report = (d: Diagnostic): void => {
    const key = `${d.code}|${d.plugin ?? ""}|${d.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    diagnostics.push(d);
  };

  for (const item of items) {
    const base = resolveSketchOptions(item.options);
    const crayonPlugin = base.brushProfile.crayon
      ? lookupBrush(resolver, "crayon", base.brushProfile.crayon)
      : undefined;
    const watercolorPlugin = base.brushProfile.watercolor
      ? lookupBrush(resolver, "watercolor", base.brushProfile.watercolor)
      : undefined;
    if (
      (base.brushProfile.crayon && !crayonPlugin) ||
      (base.brushProfile.watercolor && !watercolorPlugin)
    )
      report({
        code: "brush-unsupported",
        message: base.brushProfile.watercolor
          ? "watercolor is not registered; a plain stroke was drawn"
          : "crayon is not registered; a plain stroke was drawn",
      });
    if (watercolorPlugin)
      uses.set(watercolorPlugin.plugin.id, {
        id: watercolorPlugin.plugin.id,
        version: watercolorPlugin.plugin.version,
        api: watercolorPlugin.plugin.api,
      });
    if (crayonPlugin)
      uses.set(crayonPlugin.plugin.id, {
        id: crayonPlugin.plugin.id,
        version: crayonPlugin.plugin.version,
        api: crayonPlugin.plugin.api,
      });
    if (base.stickerBacking)
      report({
        code: "sticker-unsupported",
        message: "sticker backing is not implemented yet and was ignored",
      });
    const fill = resolveFill(resolver, item, base, report);
    if (fill)
      uses.set(fill.plugin.id, {
        id: fill.plugin.id,
        version: fill.plugin.version,
        api: fill.plugin.api,
      });
    for (const options of spacingPasses(base)) {
      const stage = createFillStage({ fill, options, report });
      // Solid fills of an SVG path are even-odd. Union same-winding overlaps
      // first so a bowl-and-stem glyph stays filled. Other paths are unchanged.
      const shape =
        item.shape.kind === "path" && fill?.plugin.id === "solid"
          ? { ...item.shape, d: resolveGlyphContours(item.shape.d) }
          : item.shape;
      const generated = generateDrawing(shape, options, stage);
      if (!generated) {
        report({
          code: "shape-empty",
          message: `${item.shape.kind} has no points and was skipped`,
        });
        continue;
      }
      const fitSvg = item.shape.kind !== "path" || item.shape.fit !== false;
      const assembled = attachShades(
        assembleDrawing(generated, size, fitSvg),
        item.shape,
        options,
        size,
      );
      const keepInvisible = keepInvisibleCrayon(item.options);
      nodes.push({
        type: "drawing",
        drawing: watercolorPlugin
          ? applyWatercolor(assembled, watercolorPlugin, options)
          : crayonPlugin
            ? applyCrayon(assembled, crayonPlugin, options, keepInvisible)
            : assembled,
      });
    }
  }
  return {
    version: 1,
    size,
    nodes,
    ...(uses.size > 0 ? { plugins: [...uses.values()] } : {}),
    ...(diagnostics.length > 0 ? { diagnostics } : {}),
  };
}
