import { Brush, ink, random, tau } from '../art/brush.ts'
import { emblem, flame, fort, pennant } from '../art/bastion.ts'
import { mill, sails } from '../art/accents.ts'
import { broadleaf, pine } from '../art/woods.ts'
import type { IntroBeat } from './storyboard.ts'

const LOGICAL_W = 1280
const LOGICAL_H = 720

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t)
  return 1 - u * u * u
}

function easeInOutQuad(t: number): number {
  const x = clamp01(t)
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2
}

/**
 * Compute virtual 1280x720 -> canvas pixel framing transform.
 * Uses smart cover scaling so there are never black margins while keeping
 * focal subjects centered in both landscape and portrait viewports.
 */
function beginFrame(
  ctx: CanvasRenderingContext2D,
  pixelW: number,
  pixelH: number,
  focusShiftX = 0,
  zoom = 1,
) {
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  const scale = Math.max(pixelW / LOGICAL_W, pixelH / LOGICAL_H) * zoom
  const ox = (pixelW - LOGICAL_W * scale) / 2 + focusShiftX * scale
  const oy = (pixelH - LOGICAL_H * scale) / 2
  ctx.translate(ox, oy)
  ctx.scale(scale, scale)
  return { portrait: pixelH > pixelW, scale, ox, oy }
}

function drawInkCloud(b: Brush, x: number, y: number, scale: number, fill: string, edge: string) {
  b.at(x, y, scale, () => {
    b.path(
      'M-95 16Q-112 12 -106 -4Q-102 -22 -76 -22Q-66 -46 -32 -44Q-12 -64 24 -52Q56 -56 72 -28Q104 -26 106 -2Q108 16 84 18Z',
      fill,
      edge,
      2.6,
    )
  })
}

function drawBird(b: Brush, x: number, y: number, scale: number, phase: number, color = '#fff7df') {
  const wing = Math.sin(phase) * 9
  b.at(x, y, scale, () => {
    b.path(
      `M-22 ${-4 + wing}Q-10 ${-14 - wing * 0.4} 0 0Q10 ${-14 - wing * 0.4} 22 ${-4 + wing}Q10 ${-4 - wing * 0.2} 0 4Q-10 ${-4 - wing * 0.2} -22 ${-4 + wing}Z`,
      color,
      ink,
      1.6,
    )
  })
}

function drawEmberParticles(
  b: Brush,
  t: number,
  count: number,
  seed: number,
  colors: readonly [string, string],
  converge = 0,
  targetX = 640,
  targetY = 230,
) {
  const r = random(seed)
  b.c.save()
  for (let i = 0; i < count; i++) {
    const phase = (r(0, 1) + t * r(0.08, 0.22)) % 1
    const baseX = r(40, 1240) + Math.sin(t * 1.4 + i * 2.1) * 28
    const baseY = 740 - phase * 780
    const x = baseX + (targetX - baseX) * converge
    const y = baseY + (targetY - baseY) * converge
    const radius = (1 - Math.abs(phase - 0.5) * 1.5) * r(2.2, 5.2) + 1.1
    const alpha = Math.max(0.15, 1 - Math.abs(phase - 0.52) * 1.8)
    b.c.globalAlpha = alpha
    b.glow(x, y, radius * 4.2, colors[0])
    b.oval(x, y, radius, radius * 1.15, colors[1])
  }
  b.c.restore()
}

function drawVignette(ctx: CanvasRenderingContext2D, pixelW: number, pixelH: number, strength = 0.55) {
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  const g = ctx.createRadialGradient(
    pixelW * 0.5,
    pixelH * 0.48,
    Math.min(pixelW, pixelH) * 0.28,
    pixelW * 0.5,
    pixelH * 0.5,
    Math.hypot(pixelW, pixelH) * 0.62,
  )
  g.addColorStop(0, 'rgba(18, 12, 14, 0)')
  g.addColorStop(0.68, `rgba(18, 12, 14, ${strength * 0.22})`)
  g.addColorStop(1, `rgba(14, 9, 12, ${strength})`)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, pixelW, pixelH)
  ctx.restore()
}

/**
 * Shared Act 5 & Title Screen twilight panorama (docs/art-spec.md §8.1 & §8.3 Act 5).
 */
export function renderTitleBackdrop(
  ctx: CanvasRenderingContext2D,
  pixelW: number,
  pixelH: number,
  timeSec: number,
  reducedMotion: boolean,
  options: {
    emberConverge?: number
    crestReveal?: number
    cameraLift?: number
    castleOffsetDeviceY?: number
  } = {},
) {
  const t = reducedMotion ? 1.2 : timeSec
  const lift = options.cameraLift ?? 0
  const converge = options.emberConverge ?? 0
  const crestReveal = options.crestReveal ?? 0

  const frame = beginFrame(ctx, pixelW, pixelH, 0, 1.02 - lift * 0.02)
  const castleShiftLogical = (options.castleOffsetDeviceY ?? 0) / frame.scale
  const b = new Brush(ctx)

  // 1. Twilight plum-crimson sky with northern volcanic glow
  const sky = ctx.createLinearGradient(0, 0, 0, LOGICAL_H)
  sky.addColorStop(0, '#1B1126')
  sky.addColorStop(0.32, '#3D1D36')
  sky.addColorStop(0.64, '#8A3330')
  sky.addColorStop(0.84, '#D97B38')
  sky.addColorStop(1, '#26171C')
  ctx.fillStyle = sky
  ctx.fillRect(-160, -80, LOGICAL_W + 320, LOGICAL_H + 160)

  // Warm sunset / ember halo behind the bastion
  b.glow(640, 420 + lift * 24 + castleShiftLogical, 420, '#ff8e3866')
  b.glow(980, 385, 290, '#f2481858')

  // Subtle stars in upper twilight sky
  const starRng = random(4041)
  for (let i = 0; i < 34; i++) {
    const sx = starRng(40, 1240)
    const sy = starRng(24, 240)
    const twinkle = 0.45 + 0.55 * Math.sin(t * 2.1 + i * 1.9)
    ctx.globalAlpha = twinkle * 0.72
    b.oval(sx, sy, starRng(1.1, 2.2), starRng(1.1, 2.2), '#fff1bf')
  }
  ctx.globalAlpha = 1

  // 2. Distant Obsidian Caldera silhouette & organic lava fissures (far right)
  b.path(
    'M760 510L875 340L942 355L984 268L1026 272L1086 355L1175 335L1350 510Z',
    '#291826',
    ink,
    3,
  )
  b.glow(1005, 280, 130, '#ff591c66')
  b.path('M986 270Q1005 288 1024 272L1014 318L1024 352L1002 330L988 364L994 316Z', '#f25a18', '#ffbb4a', 1.4)
  b.path('M998 282L1008 320L996 346', null, '#ffdf78', 2.2)

  // Distant mountain chain (left & center)
  b.path(
    'M-120 515L40 370L175 420L310 338L445 405L580 362L740 432L865 398L1010 485L-120 530Z',
    '#341E30',
    ink,
    2.8,
  )

  // Drifting thick-ink twilight clouds
  const cloudDrift = ((t * 10) % 1500) - 120
  drawInkCloud(b, ((180 + cloudDrift) % 1460) - 100, 140, 1.05, '#4A253B', '#1E1714')
  drawInkCloud(b, ((760 + cloudDrift * 0.72) % 1460) - 100, 106, 0.86, '#58293E', '#1E1714')
  drawInkCloud(b, ((1080 + cloudDrift * 0.55) % 1460) - 100, 188, 1.12, '#3E1F34', '#1E1714')

  // 3. Midground cliff & Ember Bastion perched cleanly in center-horizon window
  b.at(0, lift * 36 + castleShiftLogical, 1, () => {
    // Craggy cliff pedestal
    b.path(
      'M330 780L416 558L488 524L568 508L712 508L794 526L882 566L960 780Z',
      '#2B2127',
      ink,
      3.5,
    )
    b.path('M420 558L566 510L622 586L532 645L400 675Z', '#423338')
    b.path('M568 510L712 510L760 574L640 604Z', '#5A433D')

    // Winding torchlit king's road climbing the cliff
    b.path('M588 780Q608 650 636 592Q650 555 640 524', null, '#9E6F46', 22)
    b.path('M592 780Q610 650 638 592Q650 558 640 526', null, '#D7B882', 11)

    // Ember Bastion perched atop the cliff (framed cleanly between title crest & buttons!)
    b.at(640, 524, 0.84, () => {
      fort(b)
      for (const side of [-1, 1]) {
        b.at(side * 59, -31, 0.89, () => flame(b, t + side + 1))
        b.at(side * 89, -176, 0.89, () => pennant(b, t + side + 1))
      }
    })
  })

  // 4. Foreground dark pine forest ridges flanking left and right
  b.path('M-140 740L-140 538Q95 495 295 572Q415 620 510 740Z', '#191922', ink, 3.2)
  b.path('M1420 740L1420 530Q1185 492 975 568Q860 618 775 740Z', '#191922', ink, 3.2)

  for (const [px, py, ps] of [
    [62, 695, 1.35],
    [160, 710, 1.15],
    [258, 720, 0.98],
    [352, 735, 0.82],
    [945, 735, 0.86],
    [1045, 716, 1.08],
    [1145, 704, 1.28],
    [1238, 692, 1.4],
  ] as const) {
    b.at(px, py, ps, () => pine(b, Math.round(px * 17), true))
  }

  // 5. Rising warm-gold ember sparks (28 particles)
  drawEmberParticles(b, t, 28, 8821, ['#ff8d2b66', '#ffe47a'], converge, 640, 215)

  // Optional Act 5 crest emergence at top-center
  if (crestReveal > 0.01) {
    const e = easeOutCubic(crestReveal)
    ctx.save()
    ctx.globalAlpha = e
    b.at(640, 215 + (1 - e) * 18, 0.84 + e * 0.16, () => {
      b.glow(0, 0, 145 * e, '#ffaa3868')
      // Forged-iron & gilded shield emblem
      b.path(
        'M-56 -64L0 -86L56 -64L48 6L0 52L-48 6Z',
        '#3E2620',
        ink,
        5,
      )
      b.path('M-48 -58L0 -77L48 -58L41 2L0 42L-41 2Z', '#9E2F21', '#FFE787', 3.4)
      b.at(0, -14, 1.65, () => emblem(b))
      // Title typography engraved below crest
      ctx.font = '900 54px "Songti SC", "Noto Serif SC", Georgia, serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineWidth = 8
      ctx.strokeStyle = ink
      ctx.strokeText('余 烬 堡 垒', 0, 102)
      const tg = ctx.createLinearGradient(0, 74, 0, 130)
      tg.addColorStop(0, '#FFF5BD')
      tg.addColorStop(0.5, '#F2BE54')
      tg.addColorStop(1, '#B86E1A')
      ctx.fillStyle = tg
      ctx.fillText('余 烬 堡 垒', 0, 102)

      ctx.font = '800 18px Georgia, "Times New Roman", serif'
      ctx.lineWidth = 4
      ctx.strokeStyle = ink
      ctx.strokeText('E M B E R   B A S T I O N', 0, 142)
      ctx.fillStyle = '#FFE299'
      ctx.fillText('E M B E R   B A S T I O N', 0, 142)
    })
    ctx.restore()
  }

  ctx.restore()
  drawVignette(ctx, pixelW, pixelH, 0.52)
}

/** Act 1 (0.0s - 4.0s): 盛世余晖 — Golden sunrise over Greenvale Downs, spinning windmill, Ember Bastion, 3 white birds */
function renderAct1(
  ctx: CanvasRenderingContext2D,
  pixelW: number,
  pixelH: number,
  beat: IntroBeat,
  reducedMotion: boolean,
) {
  const p = beat.localProgress
  const panX = reducedMotion ? -55 : -120 * easeInOutQuad(p)
  const t = reducedMotion ? 1.5 : beat.time

  beginFrame(ctx, pixelW, pixelH, panX * 0.45, 1.05)
  const b = new Brush(ctx)

  // Warm morning sky (#FCE4A6 -> #F6D28B -> soft sky blue)
  const sky = ctx.createLinearGradient(0, 0, 0, LOGICAL_H)
  sky.addColorStop(0, '#69A2B8')
  sky.addColorStop(0.36, '#BFD9C7')
  sky.addColorStop(0.68, '#F6D28B')
  sky.addColorStop(1, '#FCE7A8')
  ctx.fillStyle = sky
  ctx.fillRect(-200, -80, LOGICAL_W + 460, LOGICAL_H + 160)

  // Rising golden sun behind Ember Bastion
  b.glow(910 + panX * 0.2, 235, 300, '#fff2b099')
  b.oval(910 + panX * 0.2, 235, 68, 68, '#FFF7CC', '#F6D28B', 3)

  // Soft golden-edged clouds
  drawInkCloud(b, 260 + panX * 0.25, 145, 0.92, '#FFF5DC', '#9C8362')
  drawInkCloud(b, 690 + panX * 0.2, 112, 0.78, '#FFF8E6', '#A78B65')
  drawInkCloud(b, 1140 + panX * 0.18, 165, 0.95, '#FFEFC9', '#9B7F5D')

  // Far sunlit mountain silhouette
  b.at(panX * 0.35, 0, 1, () => {
    b.path(
      'M-180 430L60 280L210 340L390 250L560 325L740 265L940 315L1140 245L1460 410L1460 520L-180 520Z',
      '#7A9B8E',
      '#46635E',
      2.6,
    )
  })

  // Midground rolling Greenvale hills & distant Ember Bastion bathed in morning gold
  b.at(panX * 0.65, 0, 1, () => {
    b.path(
      'M-180 470Q160 365 460 420Q760 465 1040 370Q1280 320 1480 440L1480 740L-180 740Z',
      '#63943C',
      '#3A5C28',
      2.8,
    )
    // Ember Bastion perched in golden light on the distant eastern hill
    b.at(935, 392, 0.74, () => {
      b.glow(0, -100, 180, '#ffe99470')
      fort(b)
      for (const side of [-1, 1]) {
        b.at(side * 59, -31, 0.89, () => flame(b, t + side))
        b.at(side * 89, -176, 0.89, () => pennant(b, t + side))
      }
    })
  })

  // Foreground emerald meadow, winding King's Road, turning windmill & ancient oaks
  b.at(panX, 0, 1, () => {
    b.path(
      'M-180 515Q220 435 580 505Q920 568 1480 480L1480 760L-180 760Z',
      '#7CB04F',
      '#477030',
      3,
    )
    // Sunlit cobblestone King's Road
    b.path('M-120 695Q280 555 565 550Q790 545 940 432', null, '#A98752', 56)
    b.path('M-120 695Q280 555 565 550Q790 545 940 432', null, '#D7B882', 42)
    b.path('M-120 695Q280 555 565 550Q790 545 940 432', null, '#E9CFA0', 18)

    // Spinning Greenvale windmill
    b.at(385, 515, 1.05, () => {
      mill(b)
      b.at(0, -69, 1, () => sails(b, t * 1.4))
    })

    // Ancient oaks & pines framing the valley
    b.at(135, 585, 1.15, () => broadleaf(b, 70, 0))
    b.at(245, 535, 0.78, () => pine(b, 512))
    b.at(675, 578, 0.92, () => broadleaf(b, 184, 1))
    b.at(1180, 595, 1.18, () => broadleaf(b, 390, 0))
    b.at(1275, 560, 0.95, () => pine(b, 701))
  })

  // 3 graceful white silhouette birds gliding across the golden morning sky
  for (let i = 0; i < 3; i++) {
    const bx = 260 + i * 74 + p * 340
    const by = 175 + Math.sin(p * tau + i * 1.3) * 18 + i * 24
    drawBird(b, bx, by, 0.85 - i * 0.1, t * 7 + i * 1.6)
  }

  // Sunlit floating pollen motes
  drawEmberParticles(b, t * 0.65, 18, 1201, ['#fff4a655', '#fff9d6'], 0)

  ctx.restore()
  drawVignette(ctx, pixelW, pixelH, 0.34)
}

/** Act 2 (4.0s - 8.5s): 裂隙苏醒 — Volcanic clouds sweep in, Obsidian Caldera erupts, Valkorn's thorn crown & crimson eyes awaken */
function renderAct2(
  ctx: CanvasRenderingContext2D,
  pixelW: number,
  pixelH: number,
  beat: IntroBeat,
  reducedMotion: boolean,
) {
  const p = beat.localProgress
  const t = reducedMotion ? 6.2 : beat.time
  const zoom = reducedMotion ? 1.04 : 1 + 0.12 * easeOutCubic(p)
  const quake = !reducedMotion && p > 0.32 ? Math.sin(t * 48) * 5 * (1 - Math.abs(p - 0.58) * 1.5) : 0

  beginFrame(ctx, pixelW, pixelH, quake, zoom)
  const b = new Brush(ctx)

  // Sky darkens from bruised amber-violet into deep obsidian purple (#231426)
  const sky = ctx.createLinearGradient(0, 0, 0, LOGICAL_H)
  sky.addColorStop(0, '#140B1A')
  sky.addColorStop(0.42, '#231426')
  sky.addColorStop(0.76, '#5A1B21')
  sky.addColorStop(1, '#261217')
  ctx.fillStyle = sky
  ctx.fillRect(-200, -100, LOGICAL_W + 400, LOGICAL_H + 200)

  // Sweeping volcanic storm clouds from right edge
  const cloudSweep = reducedMotion ? 0 : (1 - easeOutCubic(Math.min(1, p * 1.5))) * 360
  drawInkCloud(b, 860 + cloudSweep, 145, 1.75, '#2A1624', ink)
  drawInkCloud(b, 460 + cloudSweep * 0.9, 120, 1.55, '#331929', ink)
  drawInkCloud(b, 1080 + cloudSweep * 0.7, 240, 1.85, '#1F111B', ink)

  // Erupting molten pillar shooting out of Obsidian Caldera
  const erupt = easeOutCubic(clamp01((p - 0.08) / 0.52))
  const pillarH = 120 + erupt * 460
  b.glow(640, 480 - erupt * 90, 290 + erupt * 140, '#f2481878')
  b.path(
    `M588 530L${610 - erupt * 26} ${530 - pillarH}L${670 + erupt * 26} ${530 - pillarH}L692 530Z`,
    b.gradient(530 - pillarH, pillarH, '#FFDD66', '#F24818', '#A31F14'),
  )
  b.path(
    `M614 530L${626 - erupt * 12} ${530 - pillarH * 0.88}L${654 + erupt * 12} ${530 - pillarH * 0.88}L666 530Z`,
    '#FFF0A8',
  )

  // Jagged Obsidian Caldera ridges & glowing lava fissures
  b.path(
    'M-140 740L120 490L295 535L490 365L570 430L710 430L792 360L985 520L1170 470L1420 740Z',
    '#281E24',
    ink,
    4,
  )
  b.path('M490 365L570 430L540 560L420 620L295 535Z', '#3A2A32')
  b.path('M570 430L710 430L755 565L638 610L535 555Z', '#4A2424')
  // Molten cracks down the caldera slopes
  b.path('M592 436L566 510L590 565L555 655', null, '#F24818', 5)
  b.path('M592 436L566 510L590 565L555 655', null, '#FFDD66', 2)
  b.path('M686 436L718 520L694 580L730 660', null, '#F24818', 5)
  b.path('M686 436L718 520L694 580L730 660', null, '#FFDD66', 2)

  // Valkorn, the Cinder Sovereign emerging in volcanic shadow above the crater
  const rise = easeOutCubic(clamp01((p - 0.16) / 0.55))
  const eyesFlare = easeOutCubic(clamp01((p - 0.36) / 0.32))
  if (rise > 0.01) {
    ctx.save()
    ctx.globalAlpha = Math.min(1, rise * 1.15)
    b.at(640, 415 + (1 - rise) * 70, 0.88 + rise * 0.12, () => {
      // Spiked obsidian pauldrons, jagged war-mantle & tattered smoke cloak
      b.path(
        'M-235 165L-195 10L-215 -42L-148 -72L-165 -112L-95 -102L-52 -118L0 -106L52 -118L95 -102L165 -112L148 -72L215 -42L195 10L235 165L145 142L88 168L0 144L-88 168L-145 142Z',
        '#191017',
        '#7A221A',
        3.6,
      )
      // Chest obsidian plate highlight & molten core fissure
      b.path('M-98 -82L-64 78L0 112L64 78L98 -82L48 -56L0 -74L-48 -56Z', '#251722', '#4E1818', 2.8)
      b.path('M-16 -24L0 -52L16 -24L6 42L0 68L-6 42Z', '#f24818', '#ffdd66', 1.6)
      // Sculpted obsidian war-helm with cheek guards
      b.path('M-64 -92L-76 -168L-44 -198L0 -214L44 -198L76 -168L64 -92L46 -56L0 -30L-46 -56Z', '#22151E', ink, 4)
      b.path('M-50 -102L-34 -152L0 -164L34 -152L50 -102L26 -62L0 -48L-26 -62Z', '#150D14')
      // Burning black-iron thorn crown (5 jagged curved spikes)
      b.path(
        'M-76 -166L-112 -244L-54 -192L-42 -276L-12 -208L0 -260L12 -208L42 -276L54 -192L112 -244L76 -166Z',
        '#1A1015',
        '#F24818',
        3.2,
      )
      // Crown embers & flame tips
      if (eyesFlare > 0.1) {
        for (const [cx, cy] of [
          [-108, -242],
          [-42, -272],
          [0, -256],
          [42, -272],
          [108, -242],
        ] as const) {
          b.glow(cx, cy, 26 * eyesFlare, '#ff681c88')
          b.oval(cx, cy, 4.5, 6.5, '#FFDD66')
        }
      }
      // Blazing crimson eyes snapping awake
      if (eyesFlare > 0.02) {
        const ey = -132
        b.glow(-28, ey, 44 * eyesFlare, '#ff2d1f99')
        b.glow(28, ey, 44 * eyesFlare, '#ff2d1f99')
        b.path(`M-48 ${ey - 8}L-10 ${ey + 2}L-22 ${ey + 11}L-46 ${ey + 3}Z`, '#FF473D', '#FFF0B8', 1.4)
        b.path(`M48 ${ey - 8}L10 ${ey + 2}L22 ${ey + 11}L46 ${ey + 3}Z`, '#FF473D', '#FFF0B8', 1.4)
      }
    })
    ctx.restore()
  }

  // Rising volcanic cinders
  drawEmberParticles(b, t * 1.4, 34, 2901, ['#f2481880', '#ffdd66'], 0)

  ctx.restore()
  drawVignette(ctx, pixelW, pixelH, 0.56)
}

/** Act 3 (8.5s - 13.0s): 灰烬大军 — Blood moon, 3 parallax marching Ashborn silhouette layers, scorched ash wave */
function renderAct3(
  ctx: CanvasRenderingContext2D,
  pixelW: number,
  pixelH: number,
  beat: IntroBeat,
  reducedMotion: boolean,
) {
  const p = beat.localProgress
  const t = reducedMotion ? 10.7 : beat.time
  const march = reducedMotion ? 0.45 : p

  beginFrame(ctx, pixelW, pixelH, 0, 1.02)
  const b = new Brush(ctx)

  // Blood-red war sky
  const sky = ctx.createLinearGradient(0, 0, 0, LOGICAL_H)
  sky.addColorStop(0, '#1D0C14')
  sky.addColorStop(0.45, '#59161A')
  sky.addColorStop(0.78, '#8F2420')
  sky.addColorStop(1, '#2B1418')
  ctx.fillStyle = sky
  ctx.fillRect(-200, -100, LOGICAL_W + 400, LOGICAL_H + 200)

  // Huge crimson blood moon
  b.glow(660, 240, 290, '#d9362266')
  b.oval(660, 240, 132, 132, '#B62D24', '#3D1014', 4)
  b.oval(625, 210, 88, 88, '#D64830')
  b.oval(708, 268, 28, 22, '#8F2420')
  b.oval(612, 274, 18, 14, '#8F2420')

  // Drifting smoky crimson clouds
  drawInkCloud(b, 300 - march * 90, 185, 1.25, '#3E141B', ink)
  drawInkCloud(b, 940 - march * 110, 210, 1.35, '#341118', ink)

  // Layer 1 (High sky): Winged stone gargoyles sweeping across the blood moon
  for (let i = 0; i < 6; i++) {
    const gx = ((1320 - (march * 520 + i * 215)) % 1560 + 1560) % 1560 - 140
    const gy = 148 + (i % 3) * 58 + Math.sin(t * 5 + i * 2) * 14
    const flap = Math.sin(t * 10 + i * 1.7) * 18
    b.at(gx, gy, 0.78 + (i % 2) * 0.22, () => {
      b.path(
        `M-42 ${-10 + flap}L-14 -16L0 -2L14 -16L42 ${-10 + flap}L20 8L6 16L0 6L-6 16L-20 8Z`,
        '#1D141B',
        '#4A1E24',
        2,
      )
      b.oval(-5, -2, 2.2, 2.2, '#FF473D')
      b.oval(3, -2, 2.2, 2.2, '#FF473D')
    })
  }

  // Far hillside ridge & burning northern outpost silhouette
  b.path('M-160 475Q260 400 660 445Q1020 480 1440 415L1440 740L-160 740Z', '#2F171C', ink, 3)

  // Layer 2 (Midground): Dire-wolf riders & hulking Mire Ogres marching right-to-left
  for (let i = 0; i < 7; i++) {
    const mx = ((1360 - (march * 680 + i * 210)) % 1620 + 1620) % 1620 - 160
    const isOgre = i % 2 === 0
    const bounce = Math.abs(Math.sin(t * (isOgre ? 6 : 11) + i)) * (isOgre ? 6 : 11)
    b.at(mx, 515 - bounce, isOgre ? 1.15 : 0.96, () => {
      if (isOgre) {
        // Hulking Mire Ogre silhouette with hunched shoulders, horned brow & spiked war-club
        b.path(
          'M-34 0L-38 -36Q-42 -76 -12 -86Q6 -94 24 -80Q40 -66 34 -34L28 0L12 0L8 -22L-10 -22L-14 0Z',
          '#1C151B',
          '#5C1F22',
          2.6,
        )
        b.path('M-18 -84L-26 -102L-8 -88ZM6 -86L16 -102L14 -82Z', '#2A181E', '#5C1F22', 1.8)
        b.path('M-22 -58L-56 -110L-42 -124L-32 -112L-40 -106L-10 -70Z', '#24181D', '#5E2022', 2.4)
        b.oval(-14, -68, 3.2, 2.5, '#FF473D')
      } else {
        // Dire-wolf rider silhouette: pointed wolf snout, ears, bushy tail, bounding legs & goblin lancer
        b.path(
          'M-50 -22L-34 -38L-26 -48L-18 -38L16 -36L46 -50L38 -24L52 -4L34 -4L24 -16L-16 -16L-32 -2L-46 -4L-34 -18Z',
          '#1A1319',
          '#591E22',
          2.4,
        )
        b.path('M-10 -38L-14 -64L-22 -72L-4 -66L8 -72L6 -62L12 -38Z', '#1A1319', '#4A1C22', 2)
        b.path('M-52 -58L28 -68', null, '#D4B692', 3)
        b.path('M-58 -57L-44 -63L-45 -52Z', '#E6CFA0', ink, 1.4)
        b.oval(-35, -29, 3, 2.4, '#FF473D')
      }
    })
  }

  // Ground terrain: organic jagged scorched-ash wave turning emerald meadow into charred earth
  const scorchFrontX = 1320 - easeInOutQuad(march) * 1440
  b.path('M-160 560Q320 515 760 555Q1100 585 1440 535L1440 760L-160 760Z', '#4A6E38', '#263D1E', 3)
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(scorchFrontX + 26, 490)
  ctx.quadraticCurveTo(scorchFrontX - 24, 560, scorchFrontX + 18, 610)
  ctx.quadraticCurveTo(scorchFrontX - 32, 665, scorchFrontX + 12, 760)
  ctx.lineTo(1500, 760)
  ctx.lineTo(1500, 490)
  ctx.closePath()
  ctx.clip()
  b.path('M-160 560Q320 515 760 555Q1100 585 1440 535L1440 760L-160 760Z', '#2A2024', ink, 3)
  // Glowing jagged ember front edge
  b.glow(scorchFrontX + 12, 615, 115, '#f248188c')
  b.path(
    `M${scorchFrontX + 16} 535Q${scorchFrontX - 18} 580 ${scorchFrontX + 14} 625Q${scorchFrontX - 20} 675 ${scorchFrontX + 10} 740`,
    null,
    '#ff6a24',
    6,
  )
  ctx.restore()

  // Layer 3 (Foreground): Fast leaping Ashling Goblins charging left with spears & red eyes
  for (let i = 0; i < 9; i++) {
    const fx = ((1420 - (march * 940 + i * 175)) % 1680 + 1680) % 1680 - 160
    const hop = Math.abs(Math.sin(t * 13 + i * 1.4)) * 18
    b.at(fx, 678 - hop, 1.08 + (i % 3) * 0.12, () => {
      b.path(
        'M-18 0L-16 -36L-28 -48L-10 -46Q0 -62 12 -46L26 -50L16 -36L20 0L6 0L2 -16L-6 -16L-8 0Z',
        '#140E13',
        '#3D171C',
        2.5,
      )
      b.path('M-44 -48L24 -32', null, '#A88E72', 3)
      b.oval(-8, -38, 3, 2.5, '#FF473D')
      b.oval(1, -38, 2.5, 2.3, '#FF473D')
    })
  }

  // Drifting red war-sparks
  drawEmberParticles(b, t * 1.3, 26, 3311, ['#f2481878', '#ff9b42'], 0)

  ctx.restore()
  drawVignette(ctx, pixelW, pixelH, 0.54)
}

/** Helper to draw one comic-style faction panel emblem for Act 4 */
function drawFactionArt(b: Brush, index: number, t: number) {
  switch (index) {
    case 0: {
      // 1. Ranger Watch (林地箭塔 — taut golden bow & emerald ranger hood)
      b.glow(0, -10, 120, '#7cc46866')
      b.path('M-46 58L-30 -24Q0 -58 34 -24L48 58Z', '#2B592D', ink, 3.6)
      b.path('M-34 52L-20 -18Q0 -44 22 -18L34 52Z', '#4A8A45')
      b.oval(0, -34, 24, 22, '#FBD089', ink, 3)
      b.path('M-32 -32Q-26 -72 2 -68Q30 -72 34 -32Q8 -46 -32 -32Z', '#2B592D', ink, 3.2)
      b.path('M-18 -54Q2 -64 20 -50Q4 -48 -18 -54Z', '#7CC468')
      // Drawn longbow & gleaming arrow
      b.path('M18 -64Q64 0 18 64', null, ink, 10)
      b.path('M18 -64Q64 0 18 64', null, '#E5A93B', 5)
      b.path('M18 -64L-18 0L18 64', null, '#F5F1E3', 2.4)
      b.path('M-22 0L68 0', null, ink, 6.5)
      b.path('M-22 0L68 0', null, '#FFE787', 3.2)
      b.path('M58 -10L78 0L58 10Z', '#5CF28E', ink, 2.4)
      break
    }
    case 1: {
      // 2. Ember Paladin (圣火骑士 — oathguard kite shield & golden sun blade)
      b.glow(0, -6, 120, '#679ce066')
      // Radiant blade behind shield
      b.path('M-54 58L42 -66L58 -52L-36 70Z', '#E8F2FC', ink, 3.4)
      b.path('M-46 54L46 -58', null, '#FFE787', 3.5)
      // Raised Cobalt Kite Shield
      b.path('M-44 -54L0 -68L44 -54L38 14L0 62L-38 14Z', '#3869B0', ink, 4)
      b.path('M-35 -47L0 -59L35 -47L30 10L0 50L-30 10Z', '#679CE0', '#FFE787', 3)
      b.at(0, -8, 1.2, () => emblem(b))
      break
    }
    case 2: {
      // 3. Astral Spire (星纹秘塔 — levitating runic crystal & orbiting gold star rings)
      b.glow(0, -4, 130, '#ad7ae875')
      const hover = Math.sin(t * 5) * 6
      b.oval(0, hover, 68, 22, null, '#FFE07A', 3.6, -0.35)
      b.oval(0, hover, 68, 22, null, '#4CE8E0', 3, 0.35)
      b.path(`M0 ${-64 + hover}L34 ${hover}L0 ${64 + hover}L-34 ${hover}Z`, '#7A46C2', ink, 4)
      b.path(`M0 ${-54 + hover}L22 ${hover}L0 ${54 + hover}L-22 ${hover}Z`, '#AD7AE8')
      b.path(`M0 ${-40 + hover}L-16 ${hover}L0 ${14 + hover}L12 ${-10 + hover}Z`, '#4CE8E0')
      b.glow(0, hover, 48, '#4ce8e066')
      break
    }
    default: {
      // 4. Forgeworks Bombard (熔炉重炮 — iron mortar barrel & sparking ignited fuse)
      b.glow(12, -26, 125, '#f5662375')
      b.path('M-52 38L-36 -28L46 -12L26 52Q-24 68 -52 38Z', '#31343D', ink, 4)
      b.path('M-44 34L-32 -16L10 -8L-12 52Z', '#7E838F')
      b.path('M-48 8L38 24L33 38L-52 22Z', '#F56623', ink, 3)
      b.oval(6, -20, 40, 20, '#7E838F', ink, 3.6, 0.22)
      b.oval(6, -20, 27, 12, '#1D1820', ink, 2.4, 0.22)
      b.oval(6, -16, 18, 6, '#FF6820')
      // Lit fuse & spark star
      b.path('M-34 26Q-58 8 -46 -22Q-40 -40 -22 -46', null, '#C78B46', 4)
      b.at(-22, -46, 1.15, () => {
        b.glow(0, 0, 38, '#ffdd6699')
        b.path('M0 -20L6 -6L20 0L6 6L0 20L-6 6L-20 0L-6 -6Z', '#FFE787', '#F56623', 2)
      })
      break
    }
  }
}

/** Act 4 (13.0s - 17.0s): 盟约集结 — 4 diagonal golden comic panels (0.45s stagger), then Three Heroes on the battlements */
function renderAct4(
  ctx: CanvasRenderingContext2D,
  pixelW: number,
  pixelH: number,
  beat: IntroBeat,
  reducedMotion: boolean,
) {
  const lt = beat.localTime // 0..4.0s
  const t = reducedMotion ? 15.2 : beat.time
  const heroMix = easeInOutQuad(clamp01((lt - 2.3) / 0.55))

  const frame = beginFrame(ctx, pixelW, pixelH, 0, 1)
  const b = new Brush(ctx)

  // Deep obsidian-gold comic canvas backdrop
  const bg = ctx.createLinearGradient(0, 0, LOGICAL_W, LOGICAL_H)
  bg.addColorStop(0, '#1A131A')
  bg.addColorStop(0.5, '#2A1D22')
  bg.addColorStop(1, '#191318')
  ctx.fillStyle = bg
  ctx.fillRect(-160, -80, LOGICAL_W + 320, LOGICAL_H + 160)

  const panelThemes = [
    { top: '#2B592D', bot: '#18331B', accent: '#7CC468', label: '林地哨塔' },
    { top: '#3869B0', bot: '#1A315A', accent: '#679CE0', label: '誓盾营垒' },
    { top: '#6D3BB3', bot: '#2D1652', accent: '#AD7AE8', label: '星纹秘塔' },
    { top: '#C44918', bot: '#3E1C18', accent: '#F56623', label: '熔炉重炮' },
  ] as const

  // Part A: 4 diagonal golden-framed panels popping in at 0.45s intervals
  if (heroMix < 0.99) {
    ctx.save()
    ctx.globalAlpha = 1 - heroMix
    if (frame.portrait) {
      // 2x2 golden-framed comic grid fitted strictly inside the visible portrait viewport width
      const visW = pixelW / frame.scale
      const padX = Math.max(16, visW * 0.055)
      const gapX = Math.max(12, visW * 0.04)
      const cardW = Math.min(240, (visW - padX * 2 - gapX) / 2)
      const cardH = Math.min(200, cardW * 1.18)
      const hw = cardW / 2
      const hh = cardH / 2
      const slantY = 7
      const cols = [640 - (cardW + gapX) / 2, 640 + (cardW + gapX) / 2] as const
      const rows = [345 - cardH / 2 - 12, 345 + cardH / 2 + 12] as const
      const artScale = Math.min(0.9, cardW / 215)
      for (let i = 0; i < 4; i++) {
        const reveal = easeOutCubic(clamp01((lt - i * 0.45) / 0.34))
        if (reveal <= 0.01) continue
        const cx = cols[i % 2]!
        const cy = rows[Math.floor(i / 2)]!
        const theme = panelThemes[i]!
        ctx.save()
        ctx.translate(cx, cy + (1 - reveal) * 28)
        ctx.scale(0.88 + reveal * 0.12, 0.88 + reveal * 0.12)
        const card = new Path2D(
          `M${-hw} ${-hh + slantY}L${hw} ${-hh - slantY}L${hw} ${hh - slantY}L${-hw} ${hh + slantY}Z`,
        )
        ctx.save()
        ctx.clip(card)
        const pg = ctx.createLinearGradient(0, -hh - slantY, 0, hh + slantY)
        pg.addColorStop(0, theme.top)
        pg.addColorStop(1, theme.bot)
        ctx.fillStyle = pg
        ctx.fillRect(-hw - 12, -hh - 20, cardW + 24, cardH + 40)
        b.at(0, 0, artScale, () => drawFactionArt(b, i, t))
        ctx.restore()
        b.path(card, null, ink, 7)
        b.path(card, null, '#FFE787', 3.4)
        ctx.restore()
      }
    } else {
      // Landscape 4 slanted diagonal ribbons across the 1280x720 frame
      const slant = 64
      const marginX = 56
      const gap = 18
      const usableW = LOGICAL_W - marginX * 2 - gap * 3
      const slotW = usableW / 4
      const topY = 82
      const botY = 588
      for (let i = 0; i < 4; i++) {
        const reveal = easeOutCubic(clamp01((lt - i * 0.45) / 0.34))
        if (reveal <= 0.01) continue
        const x0 = marginX + i * (slotW + gap)
        const slideY = (1 - reveal) * (i % 2 === 0 ? -90 : 90)
        const theme = panelThemes[i]!
        ctx.save()
        ctx.translate(0, slideY)
        const poly = new Path2D()
        poly.moveTo(x0 + slant * 0.5, topY)
        poly.lineTo(x0 + slotW + slant * 0.5, topY)
        poly.lineTo(x0 + slotW - slant * 0.5, botY)
        poly.lineTo(x0 - slant * 0.5, botY)
        poly.closePath()

        ctx.save()
        ctx.clip(poly)
        const pg = ctx.createLinearGradient(x0, topY, x0, botY)
        pg.addColorStop(0, theme.top)
        pg.addColorStop(1, theme.bot)
        ctx.fillStyle = pg
        ctx.fillRect(x0 - 80, topY - 20, slotW + 160, botY - topY + 40)
        // Diagonal sunbeam stripe inside each panel
        b.path(
          `M${x0 - 30} ${botY}L${x0 + slotW * 0.55} ${topY}L${x0 + slotW * 0.85} ${topY}L${x0 + slotW * 0.25} ${botY}Z`,
          'rgba(255, 244, 196, 0.12)',
        )
        b.at(x0 + slotW * 0.5, (topY + botY) * 0.48, 1.05, () => drawFactionArt(b, i, t))
        ctx.restore()

        b.path(poly, null, ink, 11)
        b.path(poly, null, '#FFE787', 4.5)
        ctx.restore()
      }
    }
    ctx.restore()
  }

  // Part B (2.3s - 4.0s): Three Heroes standing on the Ember Bastion battlements facing north
  if (heroMix > 0.01) {
    ctx.save()
    ctx.globalAlpha = heroMix

    // Dramatic amber-crimson horizon glow behind battlements
    const hSky = ctx.createLinearGradient(0, 0, 0, LOGICAL_H)
    hSky.addColorStop(0, '#221426')
    hSky.addColorStop(0.5, '#6E282A')
    hSky.addColorStop(0.82, '#E58D3B')
    hSky.addColorStop(1, '#311D1E')
    ctx.fillStyle = hSky
    ctx.fillRect(-160, -80, LOGICAL_W + 320, LOGICAL_H + 160)
    b.glow(640, 415, 360, '#ffd4787a')

    // Distant volcanic storm silhouette
    b.path('M-140 500L160 365L420 420L640 315L860 415L1120 350L1420 500Z', '#341A26', ink, 3)

    // Bastion stone battlement parapet & crenels
    b.path(
      'M-140 540H120V488H210V540H320V488H410V540H870V488H960V540H1070V488H1160V540H1420V760H-140Z',
      '#4E4540',
      ink,
      4.5,
    )
    b.path('M-140 540H1420V562H-140Z', '#786B5E')

    // Twin blazing braziers & snapping war banners flanking the three heroes
    for (const side of [-1, 1]) {
      b.at(640 + side * 265, 512, 1.15, () => flame(b, t + side))
      b.at(640 + side * 320, 350, 1.25, () => {
        b.path('M0 175V-15', null, ink, 7)
        b.path('M0 175V-15', null, '#D4A24A', 3)
        b.c.scale(side, 1)
        pennant(b, t + side * 1.4)
      })
    }

    // 1) Left hero: Elara, Starlight Weaver (ivory-blue flowing robe + glowing crescent staff)
    b.at(495, 540, 1.25, () => {
      b.path('M-34 4L-24 -88L0 -116L24 -88L38 4Z', '#2F3654', '#FFE787', 3)
      b.path('M-18 -114Q0 -146 18 -114Q12 -96 -18 -96Z', '#E6EEF8', ink, 2.8)
      b.path('M34 4L42 -136', null, ink, 6)
      b.path('M34 4L42 -136', null, '#D7E8F8', 2.8)
      b.glow(44, -146, 36, '#4ce8e088')
      b.path('M30 -158Q54 -166 56 -142Q46 -152 34 -144Q44 -134 56 -136Q46 -118 28 -134Z', '#4CE8E0', '#FFE787', 2)
    })

    // 2) Center hero: Kaelen, Warden of the Flame (forest-green ranger cloak, longsword & bow)
    b.at(640, 542, 1.38, () => {
      const sway = Math.sin(t * 3.5) * 8
      b.path(
        `M-38 4L-30 -96L0 -114L30 -96L${42 + sway} 4L0 -6Z`,
        '#1F4D36',
        '#FFE787',
        3.2,
      )
      b.path('M-22 -112Q0 -152 22 -112L14 -92L-14 -92Z', '#6E3219', ink, 3)
      // Back longbow + drawn ember sword
      b.path('M-32 -128Q-64 -76 -30 -24', null, '#E5A93B', 4)
      b.path('M34 -26L58 -138L68 -132L44 -20Z', '#E8F3FF', '#FFE787', 2.6)
      b.glow(58, -110, 44, '#ff9a3855')
    })

    // 3) Right hero: Borrik Ironbeard (broad armored dwarf silhouette, braided fiery beard & glowing runic warhammer)
    b.at(785, 542, 1.24, () => {
      b.path('M-46 4L-44 -76L0 -96L44 -76L46 4Z', '#3A3A46', '#FFE787', 3.2)
      b.path('M-24 -94Q0 -126 24 -94L20 -72L-20 -72Z', '#7D8794', ink, 3)
      b.path('M-36 -74L-46 -40L-28 -44Z M36 -74L46 -40L28 -44Z', '#D96426', ink, 2.2)
      // Runic warhammer resting on shoulder
      b.path('M30 4L56 -116', null, ink, 7)
      b.path('M30 4L56 -116', null, '#B07B42', 3.4)
      b.path('M28 -126L86 -114L80 -82L22 -94Z', '#4A4E59', '#F56623', 3)
      b.glow(54, -104, 34, '#f5662375')
    })

    drawEmberParticles(b, t, 22, 4123, ['#ffaa3866', '#ffe787'], 0)
    ctx.restore()
  }

  ctx.restore()
  drawVignette(ctx, pixelW, pixelH, 0.45)
}

/** Act 5 (17.0s - 20.0s): 余烬再燃 — Pulls smoothly up into the Title Screen panorama as embers form EMBER BASTION crest */
function renderAct5(
  ctx: CanvasRenderingContext2D,
  pixelW: number,
  pixelH: number,
  beat: IntroBeat,
  reducedMotion: boolean,
) {
  const p = beat.localProgress
  const lift = easeInOutQuad(p)
  const converge = easeOutCubic(clamp01(p * 1.25)) * (1 - clamp01((p - 0.72) / 0.28) * 0.5)
  const crestReveal = easeOutCubic(clamp01((p - 0.22) / 0.62))
  renderTitleBackdrop(ctx, pixelW, pixelH, beat.time, reducedMotion, {
    emberConverge: reducedMotion ? 0 : converge,
    crestReveal,
    cameraLift: reducedMotion ? 0.5 : 1 - lift,
  })
}

export function renderIntroFrame(
  ctx: CanvasRenderingContext2D,
  pixelW: number,
  pixelH: number,
  beat: IntroBeat,
  reducedMotion: boolean,
) {
  switch (beat.act.id) {
    case 'act-1':
      renderAct1(ctx, pixelW, pixelH, beat, reducedMotion)
      break
    case 'act-2':
      renderAct2(ctx, pixelW, pixelH, beat, reducedMotion)
      break
    case 'act-3':
      renderAct3(ctx, pixelW, pixelH, beat, reducedMotion)
      break
    case 'act-4':
      renderAct4(ctx, pixelW, pixelH, beat, reducedMotion)
      break
    case 'act-5':
      renderAct5(ctx, pixelW, pixelH, beat, reducedMotion)
      break
  }

  // Smooth cross-act flash/dissolve transitions (0.24s)
  if (!reducedMotion && beat.localTime < 0.24 && beat.actIndex > 0) {
    const fade = 1 - beat.localTime / 0.24
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = `rgba(18, 11, 16, ${fade * 0.72})`
    ctx.fillRect(0, 0, pixelW, pixelH)
    ctx.restore()
  }
}
