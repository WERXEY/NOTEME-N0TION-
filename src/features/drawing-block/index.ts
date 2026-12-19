export {
  DRAWING_DEFAULT_WIDTH,
  DRAWING_MIN_HEIGHT,
  DRAWING_MAX_HEIGHT,
  DRAWING_DEFAULT_COLORS,
  DRAWING_SIZES,
  createDefaultDrawingData,
  type DrawingTool,
  type DrawingBackground,
  type DrawingBackgroundImage,
  type DrawingPoint,
  type DrawingStroke,
  type DrawingData,
} from './drawingTypes';

export {
  clampDrawingHeight,
  resolveStrokeColor,
  computeEffectiveWidth,
  computeFittedBackgroundRect,
  hitTestStroke,
  strokePointsToSvgPath,
  buildDrawingSvg,
} from './geometry';

export { exportDrawingAsSvg, exportDrawingAsPng } from './exportUtils';
export { DrawingBlock } from './DrawingBlock';
