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

function normalizeAvoid(avoidBoxes?: AtlasRect | readonly AtlasRect[] | null): AtlasRect[] {
  if (!avoidBoxes) return []
  const list = Array.isArray(avoidBoxes) ? avoidBoxes : [avoidBoxes]
  return list.filter((b) => b.right > b.left && b.bottom > b.top)
}

function applyAvoidY(
  minY: number,
  maxY: number,
  xOffset: number,
  markerBoxes: readonly AtlasRect[],
  avoid: readonly AtlasRect[],
): { minY: number; maxY: number } {
  let lo = minY
  let hi = maxY
  for (const box of avoid) {
    const boxMidY = (box.top + box.bottom) / 2
    for (const b of markerBoxes) {
      const fx0 = b.left + xOffset
      const fx1 = b.right + xOffset
      if (fx1 > box.left - 4 && fx0 < box.right + 4) {
        const markerMidY = (b.top + b.bottom) / 2
        if (markerMidY <= boxMidY) {
          hi = Math.min(hi, box.top - 4 - b.bottom)
        } else {
          lo = Math.max(lo, box.bottom + 4 - b.top)
        }
      }
    }
  }
  return { minY: lo, maxY: hi }
}

/**
 * Compute effective pan range after intersecting:
 *  1) full-bleed #chart CSS-pixel overflow headroom,
 *  2) all stage markers (including stars/badges) strictly inside safeRect, and
 *  3) visible header/footer chrome exclusions (#chapter-title, .chapter-turn, #tally, .atlas-footer-btn).
 */
export function computeAtlasPanRange(
  chartLimit: { x: number; y: number },
  safeRect: AtlasRect,
  markerBoxes: readonly AtlasRect[],
  avoidBoxes?: AtlasRect | readonly AtlasRect[] | null,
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
  const avoid = normalizeAvoid(avoidBoxes)
  const yRange = applyAvoidY(minY, maxY, sampleX, markerBoxes, avoid)
  const ySpan = yRange.minY <= yRange.maxY ? yRange.maxY - yRange.minY : 0
  return {
    minX,
    maxX,
    minY: yRange.minY,
    maxY: yRange.maxY,
    pannable: xSpan > 1 || ySpan > 1,
  }
}

/**
 * Clamp world-map pan offset to the intersection of:
 *  1) full-bleed #chart pan headroom (never expose empty border outside parchment),
 *  2) all stage markers (including stars/badges) strictly inside safeRect, and
 *  3) visible header/footer chrome exclusions (#chapter-title, .chapter-turn, #tally, .atlas-footer-btn).
 */
export function computeAtlasPanClamp(
  next: Point,
  chartLimit: { x: number; y: number },
  safeRect: AtlasRect,
  markerBoxes: readonly AtlasRect[],
  avoidBoxes?: AtlasRect | readonly AtlasRect[] | null,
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
  const avoid = normalizeAvoid(avoidBoxes)
  const yRange = applyAvoidY(minY, maxY, clampedX, markerBoxes, avoid)
  const clampedY =
    yRange.minY <= yRange.maxY ? Math.max(yRange.minY, Math.min(yRange.maxY, next.y)) : 0
  return point(clampedX, clampedY)
}
