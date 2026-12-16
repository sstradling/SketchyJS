import { crayon } from "../brushes/crayon.js";
import { watercolor } from "../brushes/watercolor.js";
import { path, type Shape } from "../core/index.js";
import { resolveSketchOptions } from "../core/options/index.js";
import type {
  BrushCap,
  BrushJoin,
  BrushProfile,
  Scene,
  Size,
  SketchOptions,
  StickerBacking,
  WidthStop,
} from "../types/index.js";
import { basicSketchy, type ViewOptions } from "./basic.js";
import { buildStickerScene } from "./stickers.js";
import { RoughView } from "./view.js";

/**
 * Fills from the basic scene, plus the built-in crayon and watercolor brushes.
 * `scene/basic` does not import those brushes. Text does, because a glyph stroke
 * uses the same brush plugins a path does.
 */
const textSketchy = /*#__PURE__*/ basicSketchy.use(crayon).use(watercolor);

/**
 * Outlines and typographic size for one font.
 *
 * The caller owns the font. This package does not parse OpenType and does not
 * read a system font. A closed glyph outline ends in `Z` so the stroke keeps
 * its thickness profile and blends the join back to the starting width.
 */
export interface TextFont {
  /** SVG path of `text` at `fontSize`, y down, origin at the top-left of the typographic box. */
  outline(text: string, fontSize: number): string;
  /** Typographic size of `text` at `fontSize`, matching the box the outlines are placed in. */
  measure(text: string, fontSize: number): Size;
}

/**
 * Glyph outlines drawn with the same brush as a path.
 *
 * Routing: modifiers update the wrapped `RoughView`. `build` draws one unfitted
 * path of every glyph, then the basic scene. A sticker sheet is painted first
 * by the sticker scene and is not restroked when the brush changes.
 *
 * `brushProfile` replaces the whole brush set so far. A later `widthStops`
 * replaces only the thickness and keeps the tip, cap, and join. With neither
 * call the brush is `BrushProfile.default` and the glyph stays a native stroke.
 */
export class RoughText {
  constructor(
    private readonly view: RoughView,
    readonly text: string,
    readonly font: TextFont,
    readonly fontSize: number,
  ) {}

  /** Drawing options, with Swift defaults filled in for anything not set. */
  get options(): SketchOptions {
    return resolveSketchOptions(this.view.pendingOptions());
  }

  /** The glyph outline this text will stroke. Empty when the font returns no path. */
  drawable(): Shape | undefined {
    const d = this.font.outline(this.text, this.fontSize);
    if (d.trim().length === 0) return undefined;
    return path(d, { fit: false });
  }

  /** Merges `options` over the current ones. A `brushProfile` here replaces the whole brush. */
  with(options: ViewOptions): RoughText {
    return this.copy(this.view.with(options));
  }

  /** Replaces tip, thickness, cap, join, crayon, opacity, and watercolor, including earlier stops. */
  brushProfile(profile: BrushProfile): RoughText {
    return this.copy(this.view.brushProfile(profile));
  }

  /** Replaces only the thickness profile. The tip, cap, join, and textures stay. */
  widthStops(stops: readonly WidthStop[]): RoughText {
    return this.copy(this.view.widthStops(stops));
  }

  /** Sets the cap. A later `brushProfile` replaces it with the profile's cap. */
  strokeCap(cap: BrushCap): RoughText {
    return this.copy(this.view.strokeCap(cap));
  }

  /** Sets the join. A later `brushProfile` replaces it with the profile's join. */
  strokeJoin(join: BrushJoin): RoughText {
    return this.copy(this.view.strokeJoin(join));
  }

  /** Paper behind the glyphs. The sheet is not redrawn when the brush changes. */
  stickerBacking(backing: StickerBacking | undefined): RoughText {
    return this.copy(this.view.stickerBacking(backing));
  }

  /**
   * Builds the scene at the font's typographic size.
   * A sticker backing paints the sheet, then the glyph ink, through the sticker scene.
   */
  build(): Scene {
    const size = this.font.measure(this.text, this.fontSize);
    const drawable = this.drawable();
    if (!drawable) return this.view.build(size);
    const drawn = this.view.draw(drawable);
    const items = drawn.contents();
    if (items.some((item) => item.options.stickerBacking)) {
      return buildStickerScene(drawn.registry(), items, size);
    }
    return drawn.build(size);
  }

  private copy(view: RoughView): RoughText {
    return new RoughText(view, this.text, this.font, this.fontSize);
  }
}

/** A text view with the default brush. Chain `brushProfile` or `widthStops` before `build`. */
export function roughText(text: string, font: TextFont, fontSize: number): RoughText {
  return new RoughText(new RoughView(textSketchy), text, font, fontSize);
}
