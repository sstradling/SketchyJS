# API parity with Sketchy 1.6.0

Marks: **same** (same drawing semantics), **web** (same idea, web types or names), **experimental** (usable, still moving), **n/a** (no web equivalent, or deliberately not ported).

| Sketchy | SketchyJS | Mark |
| --- | --- | --- |
| `RoughView` modifiers | `RoughView.with({ ... })` | web |
| `sketch` / functional draw | `sketch(shape, size, options)` | web |
| Shapes (`rectangle`, `ellipse`, `circle`, `polygon`, `arc`, `curve`, `path`, `linearPath`, `roundedRectangle`, `egg`, `line`) | same constructors | same |
| `seed`, roughness, bowing, fill angle in degrees | same fields | same |
| Hachure, solid, zigzag, cross-hatch, dots, dashed, zigzag-line, sunburst, starburst | fill plugins | same |
| Scribble | `scribble` fill | same |
| Watercolor fill and brush | `@sketchy-js/sketchy/brushes` | same |
| Crayon | `@sketchy-js/sketchy/brushes` | same |
| `.widthStops`, `.variable`, caps and joins | `brushProfile` | same |
| Closed contour keeps stops and `.variable`, 6% join blend | `thicknessWidth(..., closed)` | same |
| Winding fill so two rough passes union | `fillRule: "nonzero"` on those outlines | same |
| `.fillStyle(.contour)` | `fillStyle: "contour"` | same |
| `contourGuide` arc and polyline | `{ kind: "arc" \| "polyline" }` | web |
| `ContourGuide.path` (CGPath flatten) | not a built-in. Pass the polyline | web |
| Intensity, start/end, angle, easing, falloff | same fields | same |
| `.animatedContour` | `contourDrift` plus `useContourPhase` | web |
| `.fillStyle(.wash)`, `WashPass.sky` | `fillStyle: "wash"`, `skyWash` | same |
| `.interiorShades`, pit, recess, edge, halo | `interiorShades` and the preset functions | same |
| Shade blur kernel | SVG and Canvas approximations | web |
| `SilhouetteShadow`, `.tree(image:at:)` | `@sketchy-js/sketchy/scene/silhouette` | web |
| `StickerShadow` | sheet shadow on the sticker backing | same |
| `StickerBacking`, edges, paper, groups | `@sketchy-js/sketchy/stickers`, `@sketchy-js/sketchy/scene/stickers` | same |
| `StickerImage` / `UIImage` | `@sketchy-js/sketchy/stickers/image`, caller-decoded source | web |
| `SketchGroup` / `SketchPart` | same names | web |
| SwiftUI `.frame`, `.offset`, `.scaleEffect` | renderer size; part transforms are explicit | n/a |
| `UIColor` / SwiftUI `Color` | `Color` | web |
| CoreText `RoughText` | `roughText(text, font, size)` from `@sketchy-js/sketchy/scene/text`. The caller supplies a `TextFont`. No system font and no CoreText | web |
| `AnimatedRoughView` | `createAnimation` | web |
| Drawing cache | no process-wide cache. Generation is pure. Shades and silhouette stay out of it | web |
| Plugin API 1.0 | `defineFill` and the other three | same |
| rough.js as a dependency | not used | n/a |

`nonzero` is the winding rule. `evenodd` is even-odd. Closed variable-width and stopped strokes fill nonzero so the two rough passes union. The outline is still a ribbon, so the middle of a ring stays empty.

`roughText` stores the brush on the wrapped view, the same profile paths already use. `brushProfile()` replaces the whole brush, including an earlier `widthStops`. A later `widthStops()` replaces only the thickness and keeps the tip, cap, and join. Leaving the brush unset matches `defaultBrushProfile()` and stays on the native stroke, so current drawings are unchanged. A glyph outline is an unfitted SVG path. A closed contour (`Z`) keeps the thickness profile and uses the existing 6% join blend. A sticker sheet is painted behind the glyphs and is not restroked when the brush changes. `@sketchy-js/react` `SketchyText` takes `brushProfile` and `widthStops` props with that same order.

A flat marker is `markerBrush()` (flat tip, butt cap, bevel join), not a `/brushes/marker` plugin. Its filled outline uses even-odd, matching Swift: a same-winding overlap of two ribbons punches out. `.variable` and non-empty `.stops` stay `nonzero` so two rough passes union. `crayonBrush()` and `calligraphicBrush()` are the other presets. `BrushProfile.default` uses `BrushTip.circular` (`directionSensitive: false`) on both sides. The published package does not parse OpenType. Tests load Fredoka SemiBold through `opentype.js` and pass the outlines in.

`markerBrush` stores `wavelength` 240, `maxSlew` 0.015, variance scale 0.05, and `minimumThickness` 0.16. `wavelength` is points per noise cycle, clamped to at least 8, so a short glyph contour does not pack `frequency` cycles into a few points. `maxSlew` is the most the width multiplier may change per point of arc length, applied after the flat tip. The taper is applied after that limit, so the ends can still reach a point, and the floor then lifts each half-width to `minimumThickness * strokeWidth / 2`. Variance scale narrows the resolved span around its center and is applied only by `markerBrush`. `variableStrokeWidth()` leaves `wavelength` omitted and `maxSlew` infinite, keeps the full span, and crayon and watercolor stay on that path. Pass `wavelength: null`, `maxSlew: Infinity`, `varianceScale: 1`, and `minimumThickness: 0` to `markerBrush` for the earlier look. The default `0.16` floor still lifts a tapered end. A profile that omits `wavelength`, `maxSlew`, and `minimumThickness` keeps the previous outline. `widthStops`, `strokeCap`, and `strokeJoin` keep `minimumThickness`.
