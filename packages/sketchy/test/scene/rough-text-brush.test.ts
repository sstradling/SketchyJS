import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  brushUsesNativeStroke,
  calligraphicBrush,
  crayonBrush,
  defaultBrushProfile,
  markerBrush,
} from "@sketchy-js/sketchy/core/options";
import { roughText, type TextFont } from "@sketchy-js/sketchy/scene/text";
import type { DrawLayer, Path, PathOp, Scene, StickerBacking } from "@sketchy-js/sketchy/types";

interface GlyphCommand {
  type: string;
  x?: number;
  y?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
}

interface GlyphPath {
  commands: readonly GlyphCommand[];
}

interface Glyph {
  advanceWidth: number;
  getPath(x: number, y: number, fontSize: number): GlyphPath;
}

interface GlyphFont {
  unitsPerEm: number;
  ascender: number;
  descender: number;
  charToGlyph(char: string): Glyph;
}

interface OpentypeModule {
  parse(data: Buffer): GlyphFont;
}

const require = createRequire(import.meta.url);
const opentype = require("opentype.js") as OpentypeModule;
const parseFont = (data: Buffer): GlyphFont => opentype.parse(data);

/** SVG for one glyph. A contour that returns to its start is closed with `Z`. */
function glyphOutline(commands: readonly GlyphCommand[]): string {
  const n = (value: number | undefined): string => (value ?? 0).toFixed(2);
  let path = "";
  let open = false;
  let startX = 0;
  let startY = 0;
  let x = 0;
  let y = 0;
  const closeIfLoop = (): void => {
    if (!open) return;
    if (Math.hypot(x - startX, y - startY) < 0.05) path += "Z";
    open = false;
  };
  for (const command of commands) {
    if (command.type === "M") {
      closeIfLoop();
      x = command.x ?? 0;
      y = command.y ?? 0;
      startX = x;
      startY = y;
      open = true;
      path += `M${n(x)} ${n(y)}`;
    } else if (command.type === "L") {
      x = command.x ?? x;
      y = command.y ?? y;
      path += `L${n(x)} ${n(y)}`;
    } else if (command.type === "Q") {
      x = command.x ?? x;
      y = command.y ?? y;
      path += `Q${n(command.x1)} ${n(command.y1)} ${n(x)} ${n(y)}`;
    } else if (command.type === "C") {
      x = command.x ?? x;
      y = command.y ?? y;
      path += `C${n(command.x1)} ${n(command.y1)} ${n(command.x2)} ${n(command.y2)} ${n(x)} ${n(y)}`;
    } else if (command.type === "Z") {
      path += "Z";
      open = false;
    }
  }
  closeIfLoop();
  return path;
}

const fredoka = parseFont(
  readFileSync(fileURLToPath(new URL("../fonts/Fredoka-SemiBold.ttf", import.meta.url))),
);

/** Fredoka SemiBold as a `TextFont`. The package does not parse the font itself. */
function fredokaFont(): TextFont {
  return {
    measure(text, fontSize) {
      const scale = fontSize / fredoka.unitsPerEm;
      let width = 0;
      for (const char of text) width += fredoka.charToGlyph(char).advanceWidth * scale;
      return { width, height: (fredoka.ascender - fredoka.descender) * scale };
    },
    outline(text, fontSize) {
      const scale = fontSize / fredoka.unitsPerEm;
      let x = 0;
      let path = "";
      const baseline = fredoka.ascender * scale;
      for (const char of text) {
        const glyph = fredoka.charToGlyph(char);
        path += glyphOutline(glyph.getPath(x, baseline, fontSize).commands);
        x += glyph.advanceWidth * scale;
      }
      return path;
    },
  };
}

/** Stroke 8, clear fill, no roughness, seed 11. */
function ink(text: string) {
  return roughText(text, fredokaFont(), 72).with({
    seed: 11n,
    roughness: 0,
    bowing: 0,
    maxRandomnessOffset: 0,
    strokeWidth: 8,
    strokeColor: [0, 0, 0, 1],
    fillStyle: "solid",
    fillColor: [0, 0, 0, 0],
  });
}

/** The Swift letter: "O". */
function letter() {
  return ink("O");
}

function layersOf(scene: Scene): readonly DrawLayer[] {
  const node = scene.nodes[0];
  return node?.type === "drawing" ? node.drawing.layers : [];
}

function fingerprint(layers: readonly DrawLayer[]): string {
  return JSON.stringify(
    layers.map((layer) => ({
      role: layer.role,
      width: layer.strokeWidth ?? null,
      cap: layer.cap ?? null,
      join: layer.join ?? null,
      rule: layer.fillRule,
      paths: layer.paths,
    })),
  );
}

const SHEET = new Set(["sheet-shadow", "sheet", "sticker-image", "texture"]);

function splitSheet(layers: readonly DrawLayer[]): {
  sheet: readonly DrawLayer[];
  ink: readonly DrawLayer[];
} {
  const inkAt = layers.findIndex((layer) => !SHEET.has(layer.role));
  if (inkAt < 0) return { sheet: layers, ink: [] };
  return { sheet: layers.slice(0, inkAt), ink: layers.slice(inkAt) };
}

describe("RoughText brush profile", () => {
  it("leaves an unset brush on the default stroke", () => {
    const plain = letter();
    const explicit = letter().brushProfile(defaultBrushProfile());
    expect(plain.options.brushProfile).toEqual(defaultBrushProfile());
    expect(brushUsesNativeStroke(plain.options.brushProfile)).toBe(true);
    expect(plain.options).toEqual(explicit.options);
    const plainLayers = layersOf(plain.build());
    expect(fingerprint(plainLayers)).toBe(fingerprint(layersOf(explicit.build())));
    const strokes = plainLayers.filter((layer) => layer.strokeWidth !== undefined);
    expect(strokes.length).toBeGreaterThan(0);
    expect(
      strokes.every(
        (layer) => layer.strokeWidth === 8 && layer.cap === "round" && layer.join === "round",
      ),
    ).toBe(true);
    const drawn = plain.drawable();
    expect(drawn?.kind).toBe("path");
    if (drawn?.kind === "path") expect(drawn.d).toMatch(/[Zz]/);
  });

  it("fills a flat marker outline and keeps a closed variable profile", () => {
    const flat = markerBrush();
    expect(flat.tip).toEqual({ roundness: 0.2, angle: 0, directionSensitive: true });
    expect(flat.cap).toBe("butt");
    expect(flat.join).toBe("bevel");
    expect(flat.thicknessProfile).toEqual({ kind: "uniform" });
    expect(flat.minimumThickness).toBe(0.16);
    const flatLayers = layersOf(letter().brushProfile(flat).build());
    const outlines = flatLayers.filter((layer) => layer.role === "stroke");
    expect(outlines.length).toBeGreaterThan(0);
    expect(
      outlines.every((layer) => layer.strokeWidth === undefined && layer.fillRule === "evenodd"),
    ).toBe(true);
    expect(fingerprint(flatLayers)).not.toBe(fingerprint(layersOf(letter().build())));

    const variable = markerBrush({ variation: 0.9, minimum: 0.2, maximum: 1.6, seed: 5n });
    expect(variable.thicknessProfile.kind).toBe("variable");
    if (variable.thicknessProfile.kind === "variable") {
      // [0.2, 1.6] is centered on 0.9. Scale 0.05 stores [0.865, 0.935].
      expect(variable.thicknessProfile.width.minimum).toBeCloseTo(0.865, 4);
      expect(variable.thicknessProfile.width.maximum).toBeCloseTo(0.935, 4);
      expect(variable.thicknessProfile.width.taperStart).toBe(0);
      expect(variable.thicknessProfile.width.taperEnd).toBe(0);
    }
    expect(variable.minimumThickness).toBeCloseTo(0.16, 4);
    const once = letter().brushProfile(variable).build();
    const twice = letter().brushProfile(variable).build();
    expect(fingerprint(layersOf(once))).toBe(fingerprint(layersOf(twice)));
    const ribbons = layersOf(once).filter((layer) => layer.role === "stroke");
    expect(
      ribbons.every((layer) => layer.fillRule === "nonzero" && layer.strokeWidth === undefined),
    ).toBe(true);
    expect(fingerprint(layersOf(once))).not.toBe(fingerprint(flatLayers));
  });

  it("lets a later widthStops replace only thickness", () => {
    const marker = markerBrush({ variation: 0.55, seed: 9n });
    const stops = [
      { position: 0, width: 3 },
      { position: 0.5, width: 18 },
      { position: 1, width: 3 },
    ];
    const text = letter().brushProfile(marker).widthStops(stops);
    expect(text.options.brushProfile.tip).toEqual(marker.tip);
    expect(text.options.brushProfile.cap).toBe("butt");
    expect(text.options.brushProfile.join).toBe("bevel");
    expect(text.options.brushProfile.minimumThickness).toBe(marker.minimumThickness);
    expect(text.options.brushProfile.thicknessProfile).toEqual({ kind: "stops", stops });
    const stopped = layersOf(text.build());
    expect(stopped.some((layer) => layer.role === "stroke" && layer.fillRule === "nonzero")).toBe(
      true,
    );
    expect(fingerprint(stopped)).not.toBe(
      fingerprint(layersOf(letter().brushProfile(marker).build())),
    );
  });

  it("lets brushProfile replace an earlier widthStops, cap, and join", () => {
    const marker = markerBrush({ variation: 0.55, seed: 9n });
    const replaced = letter()
      .widthStops([
        { position: 0, width: 4 },
        { position: 1, width: 16 },
      ])
      .brushProfile(marker);
    const direct = letter().brushProfile(marker);
    expect(replaced.options.brushProfile).toEqual(marker);
    expect(replaced.options.brushProfile).toEqual(direct.options.brushProfile);
    expect(fingerprint(layersOf(replaced.build()))).toBe(fingerprint(layersOf(direct.build())));

    const calligraphic = letter()
      .strokeCap("square")
      .strokeJoin("miter")
      .brushProfile(calligraphicBrush());
    expect(calligraphic.options.brushProfile).toEqual(calligraphicBrush());
    expect(calligraphic.options.brushProfile.cap).toBe("round");
    expect(calligraphic.options.brushProfile.join).toBe("round");
  });

  it("paints crayon wax over the glyph outlines", () => {
    const wax = letter()
      .with({ strokeWidth: 6 })
      .brushProfile(crayonBrush({ seed: 4n }));
    expect(wax.options.brushProfile.crayon?.seed).toBe(4n);
    const plain = layersOf(letter().with({ strokeWidth: 6 }).build());
    const painted = layersOf(wax.build());
    expect(painted.length).toBeGreaterThan(plain.length);
    expect(painted.every((layer) => layer.strokeWidth === undefined)).toBe(true);
  });

  it("keeps the sticker sheet when the brush changes", () => {
    const backing: StickerBacking = {
      width: 12,
      smoothness: 0,
      edge: "smooth",
      color: [1, 1, 1, 1],
    };
    const marker = markerBrush({ variation: 0.8, seed: 4n });
    const plainSheet = letter().stickerBacking(backing);
    const markedSheet = letter().stickerBacking(backing).brushProfile(marker);
    const markedInk = letter().brushProfile(marker);
    expect(markedSheet.options.stickerBacking?.width).toBe(12);
    const plainLayers = splitSheet(layersOf(plainSheet.build()));
    const markedLayers = splitSheet(layersOf(markedSheet.build()));
    expect(plainLayers.sheet.length).toBeGreaterThan(0);
    expect(fingerprint(plainLayers.sheet)).toBe(fingerprint(markedLayers.sheet));
    expect(fingerprint(markedLayers.ink)).toBe(fingerprint(layersOf(markedInk.build())));
    expect(fingerprint(markedLayers.ink)).not.toBe(fingerprint(layersOf(letter().build())));
  });

  it("fills uniform marker overlaps on Fredoka e and B even-odd", () => {
    for (const text of ["e", "B"]) {
      const flat = layersOf(ink(text).brushProfile(markerBrush()).build());
      const outlines = flat.filter(
        (layer) => layer.role === "stroke" && layer.strokeWidth === undefined,
      );
      expect(outlines.length, text).toBeGreaterThan(0);
      expect(
        outlines.every((layer) => layer.fillRule === "evenodd"),
        text,
      ).toBe(true);
      const overlaps = outlines.reduce(
        (count, layer) =>
          count + layer.paths.reduce((sum, path) => sum + sameWindingOverlaps(path), 0),
        0,
      );
      expect(overlaps, text).toBeGreaterThan(0);

      const variable = layersOf(
        ink(text)
          .brushProfile(markerBrush({ variation: 0.9, minimum: 0.2, maximum: 1.6, seed: 5n }))
          .build(),
      );
      const ribbons = variable.filter(
        (layer) => layer.role === "stroke" && layer.strokeWidth === undefined,
      );
      expect(
        ribbons.every((layer) => layer.fillRule === "nonzero"),
        text,
      ).toBe(true);
    }
  });

  it("keeps each glyph contour one subpath", () => {
    const drawn = ink("O").drawable();
    expect(drawn?.kind).toBe("path");
    if (drawn?.kind !== "path") return;
    const moves = drawn.d.match(/M/gi)?.length ?? 0;
    const segments = drawn.d.match(/[LQC]/gi)?.length ?? 0;
    expect(segments).toBeGreaterThan(moves * 3);
    expect(moves).toBeLessThanOrEqual(8);
  });
});

interface SamplePoint {
  x: number;
  y: number;
}

/** Points covered by an even, non-zero number of ribbon loops. Nonzero fills them; even-odd does not. */
function sameWindingOverlaps(path: Path): number {
  const rings = ringsOf(path);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const ring of rings) {
    for (const point of ring) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  if (!Number.isFinite(minX)) return 0;
  let overlaps = 0;
  for (let y = Math.floor(minY); y <= maxY; y += 1) {
    for (let x = Math.floor(minX); x <= maxX; x += 1) {
      const winding = windingAt(rings, x + 0.5, y + 0.5);
      if (winding !== 0 && Math.abs(winding) % 2 === 0) overlaps += 1;
    }
  }
  return overlaps;
}

function ringsOf(path: Path): SamplePoint[][] {
  const rings: SamplePoint[][] = [];
  let current: SamplePoint[] = [];
  let cursor: SamplePoint | undefined;
  let start: SamplePoint | undefined;
  const flush = (): void => {
    if (current.length > 1) rings.push(current);
    current = [];
  };
  for (const op of path) {
    if (op.op === "M") {
      flush();
      cursor = { x: op.x, y: op.y };
      start = cursor;
      current = [cursor];
      continue;
    }
    if (op.op === "Z") {
      if (start) current.push(start);
      flush();
      cursor = start;
      continue;
    }
    if (!cursor) continue;
    const next = samplesOf(op, cursor);
    current.push(...next);
    cursor = next[next.length - 1];
  }
  flush();
  return rings;
}

function samplesOf(
  op: Exclude<PathOp, { op: "M" } | { op: "Z" }>,
  from: SamplePoint,
): SamplePoint[] {
  const steps = 8;
  const out: SamplePoint[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const u = 1 - t;
    if (op.op === "L") {
      out.push({ x: op.x, y: op.y });
      break;
    }
    if (op.op === "Q") {
      out.push({
        x: u * u * from.x + 2 * u * t * op.cx + t * t * op.x,
        y: u * u * from.y + 2 * u * t * op.cy + t * t * op.y,
      });
    } else {
      out.push({
        x: u * u * u * from.x + 3 * u * u * t * op.c1x + 3 * u * t * t * op.c2x + t * t * t * op.x,
        y: u * u * u * from.y + 3 * u * u * t * op.c1y + 3 * u * t * t * op.c2y + t * t * t * op.y,
      });
    }
  }
  return out;
}

function windingAt(rings: readonly SamplePoint[][], x: number, y: number): number {
  let winding = 0;
  for (const poly of rings) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
      const a = poly[j]!;
      const b = poly[i]!;
      if (a.y > y === b.y > y) continue;
      const at = a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y);
      if (x < at) winding += b.y > a.y ? 1 : -1;
    }
  }
  return winding;
}
