import { point, type Point } from '../world.ts'

export type AtlasRect = {
  left: number
  top: number
  right: number
  bottom: number
}

export type AtlasPanRange = {
  minX: number
  maxX: number
  minY: number
  maxY: number
  pannable: boolean
}

/**
 * Compute effective pan range after intersecting:
 *  1) full-bleed #chart CSS-pixel overflow headroom,
 *  2) all stage markers (including stars/badges) strictly inside safeRect, and
 *  3) bottom-right #map-back button clearance.
 */
export function computeAtlasPanRange(
  chartLimit: { x: number; y: number },
  safeRect: AtlasRect,
  markerBoxes: readonly AtlasRect[],
  backBox?: AtlasRect | null,
): AtlasPanRange {
  let minX = -Math.max(0, chartLimit.x)
  let maxX = Math.max(0, chartLimit.x)
  let minY = -Math.max(0, chartLimit.y)
  let maxY = Math.max(0, chartLimit.y)

  for (const b of markerBoxes) {
    minX = Math.max(minX, safeRect.left - b.left)
    maxX = Math.min(maxX, safeRect.right - b.right)
    minY = Math.max(minY, safeRect.top - b.top)
    maxY = Math.min(maxY, safeRect.bottom - b.bottom)
  }

  const xValid = minX <= maxX
  const xSpan = xValid ? maxX - minX : 0
  const sampleX = xValid ? Math.max(minX, Math.min(maxX, 0)) : 0
  let effMaxY = maxY
  if (backBox && backBox.right > backBox.left && backBox.bottom > backBox.top) {
    for (const b of markerBoxes) {
      const fx0 = b.left + sampleX
      const fx1 = b.right + sampleX
      if (fx1 > backBox.left - 4 && fx0 < backBox.right + 4) {
        effMaxY = Math.min(effMaxY, backBox.top - 4 - b.bottom)
      }
    }
  }
  const ySpan = minY <= effMaxY ? effMaxY - minY : 0
  return {
    minX,
    maxX,
    minY,
    maxY: effMaxY,
    pannable: xSpan > 1 || ySpan > 1,
  }
}

/**
 * Clamp world-map pan offset to the intersection of:
 *  1) full-bleed #chart pan headroom (never expose empty border outside parchment),
 *  2) all stage markers (including stars/badges) strictly inside safeRect, and
 *  3) bottom-right #map-back button clearance.
 */
export function computeAtlasPanClamp(
  next: Point,
  chartLimit: { x: number; y: number },
  safeRect: AtlasRect,
  markerBoxes: readonly AtlasRect[],
  backBox?: AtlasRect | null,
): Point {
  let minX = -Math.max(0, chartLimit.x)
  let maxX = Math.max(0, chartLimit.x)
  let minY = -Math.max(0, chartLimit.y)
  let maxY = Math.max(0, chartLimit.y)

  for (const b of markerBoxes) {
    minX = Math.max(minX, safeRect.left - b.left)
    maxX = Math.min(maxX, safeRect.right - b.right)
    minY = Math.max(minY, safeRect.top - b.top)
    maxY = Math.min(maxY, safeRect.bottom - b.bottom)
  }

  const clampedX = minX <= maxX ? Math.max(minX, Math.min(maxX, next.x)) : 0
  let finalMaxY = maxY
  if (backBox && backBox.right > backBox.left && backBox.bottom > backBox.top) {
    for (const b of markerBoxes) {
      const fx0 = b.left + clampedX
      const fx1 = b.right + clampedX
      if (fx1 > backBox.left - 4 && fx0 < backBox.right + 4) {
        finalMaxY = Math.min(finalMaxY, backBox.top - 4 - b.bottom)
      }
    }
  }
  const clampedY = minY <= finalMaxY ? Math.max(minY, Math.min(finalMaxY, next.y)) : 0
  return point(clampedX, clampedY)
}
