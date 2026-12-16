---
"@sketchy-js/sketchy": minor
"@sketchy-js/react": minor
---

`roughText` strokes glyph outlines with `brushProfile`. The profile replaces the brush set so far, including earlier width stops. A later `widthStops` replaces only the thickness and keeps the tip, cap, and join. The default brush stays on the existing stroke, a closed glyph blends its join back to the starting width, and a sticker sheet behind the glyphs is unchanged. A uniform marker outline fills even-odd. Variable-width and width-stop ribbons stay nonzero. `SketchyText` takes the same `brushProfile` and `widthStops` props.
