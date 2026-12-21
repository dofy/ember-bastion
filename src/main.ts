import './style.css'
import { Clock, step } from './clock.ts'
import { point, siteAt, sites, viewport, type View } from './world.ts'
import { landscape, motion } from './art/scene.ts'

const canvas = document.querySelector('canvas')!
const ctx = canvas.getContext('2d', { alpha: false })!
const cache = document.createElement('canvas')
const terrain = cache.getContext('2d', { alpha: false })!
const output = document.querySelector('output')!
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const clock = new Clock()
let view: View
let seconds = 0
let active = -1
let hover = -1
let frameId = 0

function transform(c: CanvasRenderingContext2D) {
  c.setTransform(view.pixelsX / view.width, 0, 0, view.pixelsY / view.height, 0, 0)
  c.translate(view.left, view.top)
  c.scale(view.scale, view.scale)
}

function render(alpha = 0) {
  ctx.resetTransform()
  ctx.drawImage(cache, 0, 0)
  transform(ctx)
  motion(ctx, view, seconds + alpha * step, active, hover)
}

function resize() {
  const { width, height } = canvas.getBoundingClientRect()
  if (width < 1 || height < 1) return
  const next = viewport(width, height, devicePixelRatio)
  if (
    view &&
    view.width === width &&
    view.height === height &&
    next.pixelsX === view.pixelsX &&
    next.pixelsY === view.pixelsY
  )
    return
  view = next
  hover = -1
  canvas.style.cursor = 'default'
  canvas.width = cache.width = view.pixelsX
  canvas.height = cache.height = view.pixelsY
  transform(terrain)
  landscape(terrain, view)
  render()
}

function simulate(dt: number) {
  seconds += dt
}

function frame(now: number) {
  render(clock.advance(now, simulate))
  frameId = requestAnimationFrame(frame)
}

function syncClock() {
  cancelAnimationFrame(frameId)
  clock.reset()
  if (!document.hidden && !reduced.matches) frameId = requestAnimationFrame(frame)
}

function select(index: number) {
  active = index
  const site = sites[index]
  output.replaceChildren()
  if (site) {
    const name = document.createElement('strong')
    name.textContent = site.name
    output.append(name, site.detail)
  }
  render()
}

function hit(e: MouseEvent) {
  const box = canvas.getBoundingClientRect()
  return siteAt(view, point(e.clientX - box.left, e.clientY - box.top))
}

function highlight(index: number) {
  if (index === hover) return
  hover = index
  canvas.style.cursor = index < 0 ? 'default' : 'pointer'
  render()
}

canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'touch') highlight(hit(e))
})
canvas.addEventListener('pointerleave', () => highlight(-1))
canvas.addEventListener('click', (e) => {
  const next = hit(e)
  select(active === next ? -1 : next)
})
canvas.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') select(-1)
  else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') select((active + 1) % sites.length)
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') select(active <= 0 ? sites.length - 1 : active - 1)
  else return
  e.preventDefault()
})

function watchDensity() {
  const query = matchMedia(`(resolution: ${devicePixelRatio}dppx)`)
  query.addEventListener(
    'change',
    () => {
      resize()
      watchDensity()
    },
    { once: true },
  )
}

document.addEventListener('visibilitychange', syncClock)
reduced.addEventListener('change', syncClock)
new ResizeObserver(resize).observe(canvas)
watchDensity()
resize()
syncClock()
