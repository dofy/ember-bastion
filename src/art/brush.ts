export type Paint = string | CanvasGradient
export type Context = CanvasRenderingContext2D
export const ink = '#1E1714'
export const shade = 'rgba(22, 16, 20, 0.34)'
export const tau = Math.PI * 2

// The seed keeps painted details fixed between frames and on resize.
export function random(seed: number) {
  return (lo = 0, hi = 1) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return lo + ((hi - lo) * seed) / 4294967296
  }
}

export class Brush {
  readonly c: Context

  constructor(c: Context) {
    this.c = c
    c.lineCap = c.lineJoin = 'round'
  }

  at(x: number, y: number, size: number, draw: () => void, angle = 0) {
    const c = this.c
    c.save()
    c.translate(x, y)
    c.rotate(angle)
    c.scale(size, size)
    draw()
    c.restore()
  }

  path(path: string | Path2D, fill: Paint | null, edge?: Paint, width = 2) {
    const c = this.c
    const shape = typeof path === 'string' ? new Path2D(path) : path
    if (fill) {
      c.fillStyle = fill
      c.fill(shape)
    }
    if (edge) {
      c.lineWidth = width
      c.strokeStyle = edge
      c.stroke(shape)
    }
  }

  oval(
    x: number,
    y: number,
    rx: number,
    ry: number,
    fill: Paint | null,
    edge?: string,
    width = 2,
    angle = 0,
  ) {
    const shape = new Path2D()
    shape.ellipse(x, y, rx, ry, angle, 0, tau)
    this.path(shape, fill, edge, width)
  }

  glow(x: number, y: number, radius: number, color: string) {
    const g = this.c.createRadialGradient(x, y, 0, x, y, radius)
    g.addColorStop(0, color)
    g.addColorStop(1, color.slice(0, 7) + '00')
    this.oval(x, y, radius, radius, g)
  }

  gradient(y: number, height: number, ...colors: string[]) {
    const g = this.c.createLinearGradient(0, y, 0, y + height)
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
    return g
  }
}
