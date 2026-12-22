# @sketchy-js/react

SVG React bindings. This entry does not import the canvas renderer, so an app can render sketches without Canvas.

## Install

```bash
pnpm add @sketchy-js/react react
```

`react` is the only peer dependency. The package depends on `@sketchy-js/sketchy`, which includes Canvas. `@sketchy-js/react/canvas` is the Canvas binding.

The published tarball contains `LICENSE` and no `THIRD_PARTY_NOTICES`. This package does not vendor third-party code. Clipper's BSL-1.0 notice ships with `@sketchy-js/sketchy`, the package that depends on `clipper2-ts`.

## Usage

```tsx
import { rectangle } from "@sketchy-js/sketchy/core";
import { Sketchy } from "@sketchy-js/react";

export function Card() {
  return (
    <Sketchy
      shapes={rectangle(8, 8, 120, 80)}
      size={{ width: 160, height: 120 }}
      options={{ seed: 7n, fillStyle: "hachure" }}
      label="A hatched rectangle"
    />
  );
}
```

`useSketch` memoizes on the option values. `useSketchAnimation` memoizes the current frame and does not rebuild the scene key on every tick.

`SketchyText` takes a `TextFont`, `fontSize`, and the same `options` as `Sketchy`. `brushProfile` replaces the whole brush. `widthStops` is applied after it and replaces only the thickness. A `markerBrush({ variation })` profile uses a 240-point wavelength, a 0.015 slew, a 0.05 variance scale, and a minimum thickness of 0.16 of the stroke width.

## Subpaths

| Import | What it exports |
| --- | --- |
| `@sketchy-js/react` | `Sketchy`, `SketchyText`, `SketchySvg`, `useSketch`, `useSketchAnimation` |
| `@sketchy-js/react/canvas` | `SketchyCanvas`, which calls `renderToCanvas` |

## Docs

[Phase 4](https://github.com/sstradling/SketchyJS/blob/master/docs/phase-4.md) and the [root README](https://github.com/sstradling/SketchyJS/blob/master/README.md).
