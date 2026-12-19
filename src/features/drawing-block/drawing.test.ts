import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDrawingSvg,
  clampDrawingHeight,
  computeEffectiveWidth,
  createDefaultDrawingData,
  hitTestStroke,
  resolveStrokeColor,
  type DrawingStroke,
} from './index';

test('computeEffectiveWidth responds to stylus pressure and tilt', () => {
  const light = computeEffectiveWidth(4, { x: 0, y: 0, p: 0.1 }, 'pen');
  const heavy = computeEffectiveWidth(4, { x: 0, y: 0, p: 0.95 }, 'pen');
  const tilted = computeEffectiveWidth(4, { x: 0, y: 0, p: 0.6, tx: 45, ty: 20 }, 'pen');
  const upright = computeEffectiveWidth(4, { x: 0, y: 0, p: 0.6, tx: 0, ty: 0 }, 'pen');

  assert.ok(heavy > light, 'Une pression forte doit produire un trait plus épais');
  assert.ok(tilted > upright, 'Un stylet incliné doit élargir le trait');

  const highlighter = computeEffectiveWidth(4, { x: 0, y: 0, p: 0.5 }, 'highlighter');
  assert.ok(highlighter > heavy, 'Le surligneur doit être nettement plus large que le stylo');
});

test('hitTestStroke detects eraser touches accurately', () => {
  const stroke: DrawingStroke = {
    id: 's1',
    tool: 'pen',
    color: '#1F1E1B',
    size: 4,
    opacity: 1,
    points: [
      { x: 10, y: 10, p: 0.5 },
      { x: 110, y: 10, p: 0.5 },
    ],
  };

  assert.equal(hitTestStroke(stroke, 60, 12, 10), true);
  assert.equal(hitTestStroke(stroke, 60, 80, 10), false);
});

test('buildDrawingSvg generates valid self-contained SVG with background and paths', () => {
  const data = createDefaultDrawingData();
  data.strokes.push(
    {
      id: 'p1',
      tool: 'pen',
      color: '#1F1E1B',
      size: 4,
      opacity: 1,
      points: [
        { x: 20, y: 30, p: 0.3 },
        { x: 60, y: 50, p: 0.8 },
        { x: 100, y: 40, p: 0.4 },
      ],
    },
    {
      id: 'h1',
      tool: 'highlighter',
      color: '#D9730D',
      size: 4,
      opacity: 0.36,
      points: [
        { x: 10, y: 80, p: 0.5 },
        { x: 120, y: 80, p: 0.5 },
      ],
    }
  );

  const svg = buildDrawingSvg(data, { isDark: false, includeBackground: true });
  assert.ok(svg.startsWith('<?xml version="1.0"'));
  assert.ok(svg.includes('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(svg.includes('pattern id="bg-pattern"'));
  assert.ok(svg.includes('#1F1E1B'));
  assert.ok(svg.includes('#D9730D'));
});

test('clampDrawingHeight and resolveStrokeColor enforce safe bounds and dark contrast', () => {
  assert.equal(clampDrawingHeight(50), 220);
  assert.equal(clampDrawingHeight(2000), 1200);
  assert.equal(clampDrawingHeight(420), 420);
  assert.equal(resolveStrokeColor('#1F1E1B', true), '#ECEBE6');
  assert.equal(resolveStrokeColor('#2383E2', true), '#2383E2');
});
