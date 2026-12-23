export { nativePolylineOutline } from "./native.js";
export { centerlines, strokeToOutline, sampleSubpath } from "./outline.js";
export type { StrokeOutlineStyle, StrokeSample } from "./outline.js";
export { opacityRibbon, ribbonPieces } from "./ribbon.js";
export type { RibbonPiece } from "./ribbon.js";
export {
  DEFAULT_MARKER_MAX_SLEW,
  DEFAULT_MARKER_WAVELENGTH,
  effectiveWidth,
  limitWidthSlew,
  noiseSigned,
  noiseUnit,
  noiseUnitPeriodic,
  opacityAt,
  opacityVaries,
  seamBlend,
  thicknessMultiplier,
  thicknessVaries,
  thicknessWidth,
  resolvedVariableStrokeWidth,
  variableMultiplier,
  variableTaperFactor,
  variableUntapered,
} from "./profile.js";
