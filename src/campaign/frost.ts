import { measureRoad } from '../battle/path.ts'
import { point, sampleCurve, spawn, type Site } from '../world.ts'
import type { Field } from './fields.ts'
import type { Stage, Wave } from './rules.ts'
import type { FoeKind } from '../battle/roster.ts'

type Waypoint = [number, number]
function pass(theme: Field['theme'], nodes: Waypoint[], pads: [string, string, number, number][]): Field {
  const route = sampleCurve([spawn, ...nodes.map(([x, y]) => point(x, y))])
  const sites = pads.map(([id, name, x, y]): Site => ({ id, name, x, y, detail: name }))
  return {
    theme,
    gate: route.at(-1)!,
    startFraction: 0.83,
    bridge: null,
    stream: [],
    sites,
    ...measureRoad(route),
  }
}

const beacons = pass(
  'beacons',
  [
    [216, 413],
    [296, 540],
    [430, 546],
    [485, 421],
    [392, 326],
    [455, 242],
    [644, 261],
    [726, 367],
    [656, 506],
    [732, 582],
    [893, 543],
    [911, 405],
    [837, 315],
    [873, 245],
    [961, 316],
    [1008, 393],
    [1090, 398],
    [1101, 280],
  ],
  [
    ['ledge', '狐尾岩', 270, 335],
    ['cairn', '猎户丘', 360, 470],
    ['pines', '松针台', 490, 315],
    ['floe', '浮冰坡', 570, 490],
    ['den', '白狼窝', 815, 460],
    ['arch', '霜拱门', 1015, 490],
  ],
)

const span = pass(
  'span',
  [
    [177, 413],
    [270, 542],
    [409, 570],
    [473, 472],
    [380, 350],
    [299, 246],
    [374, 147],
    [501, 188],
    [525, 311],
    [568, 360],
    [641, 360],
    [730, 360],
    [804, 433],
    [770, 535],
    [882, 600],
    [1007, 510],
    [958, 375],
    [800, 283],
    [847, 201],
    [937, 258],
    [977, 344],
    [1055, 375],
    [1092, 271],
  ],
  [
    ['drum', '擂鼓坡', 260, 390],
    ['moraine', '冰碛岗', 235, 190],
    ['fissure', '裂谷', 395, 480],
    ['pillar', '擎石', 440, 235],
    ['silt', '银沙岸', 860, 505],
    ['ramp', '东斜坡', 1085, 475],
  ],
)

span.bridge = point(641, 360)
span.stream = sampleCurve([
  point(680, -1200),
  point(653, -30),
  point(626, 100),
  point(641, 219),
  point(641, 290),
  span.bridge,
  point(641, 430),
  point(641, 510),
  point(601, 620),
  point(574, 769),
  point(540, 1800),
]).map((p) => ({ ...p, widthScale: 0.78 }))

const citadel = pass(
  'citadel',
  [
    [216, 413],
    [245, 240],
    [373, 166],
    [495, 237],
    [466, 370],
    [333, 422],
    [390, 552],
    [577, 550],
    [646, 425],
    [612, 242],
    [736, 151],
    [851, 240],
    [792, 392],
    [832, 553],
    [1009, 565],
    [1079, 442],
    [1056, 287],
  ],
  [
    ['stone', '寒石坳', 165, 235],
    ['anvil', '铁砧坪', 370, 300],
    ['hall', '铸甲营', 460, 475],
    ['wolf', '狼牙脊', 555, 185],
    ['bluff', '断雪崖', 715, 510],
    ['saddle', '风鞍', 735, 275],
    ['wolfgate', '雪堡外庭', 900, 415],
  ],
)

const pack = (gap: number, n: number, ...kinds: FoeKind[]): Wave => ({
  gap,
  units: Array.from({ length: n }, () => kinds).flat(),
})

export const frostStages = {
  'stage-04': {
    name: '白狼烽火台',
    field: beacons,
    gold: 325,
    levelCap: 7,
    campaign: [
      pack(0.64, 5, 'wolf', 'imp', 'imp', 'wolf'),
      pack(0.61, 5, 'brute', 'brute', 'wolf', 'shaman'),
      pack(0.48, 5, 'imp', 'wolf', 'knight', 'wolf', 'imp'),
      pack(0.71, 5, 'knight', 'knight', 'shaman', 'brute', 'wolf'),
      pack(0.53, 6, 'brute', 'wolf', 'shaman', 'wolf', 'wolf'),
      pack(0.45, 6, 'knight', 'wolf', 'brute', 'brute', 'shaman'),
      pack(0.38, 7, 'wolf', 'wolf', 'shaman', 'brute', 'wolf', 'knight'),
    ],
    heroic: {
      gold: 705,
      hpScale: 1.62,
      towers: ['camp', 'magic', 'mortar'],
      waves: [pack(0.61, 6, 'brute', 'knight', 'shaman', 'knight', 'wolf')],
    },
    iron: {
      gold: 630,
      hpScale: 1.37,
      towers: ['bow', 'magic'],
      waves: [
        pack(0.62, 5, 'imp', 'wolf', 'brute', 'imp'),
        pack(0.54, 5, 'knight', 'wolf', 'brute', 'shaman'),
        pack(0.6, 6, 'brute', 'wolf', 'wolf', 'shaman'),
        pack(0.5, 6, 'knight', 'shaman', 'brute', 'wolf'),
      ],
    },
  },
  'stage-05': {
    name: '冰穹断桥',
    field: span,
    gold: 335,
    levelCap: 8,
    campaign: [
      pack(0.64, 6, 'brute', 'wolf', 'imp'),
      pack(0.59, 5, 'wolf', 'shaman', 'wolf', 'brute'),
      pack(0.57, 5, 'knight', 'imp', 'knight', 'wolf', 'brute'),
      pack(0.53, 6, 'knight', 'shaman', 'wolf', 'wolf'),
      pack(0.48, 7, 'brute', 'wolf', 'shaman', 'knight'),
      pack(0.46, 7, 'wolf', 'wolf', 'brute', 'shaman', 'brute'),
      pack(0.49, 7, 'knight', 'shaman', 'knight', 'wolf', 'brute'),
      pack(0.38, 7, 'knight', 'wolf', 'shaman', 'brute', 'knight', 'wolf'),
    ],
    heroic: {
      gold: 730,
      hpScale: 1.74,
      towers: ['bow', 'camp', 'mortar'],
      waves: [pack(0.57, 7, 'wolf', 'brute', 'brute', 'shaman', 'knight')],
    },
    iron: {
      gold: 615,
      hpScale: 1.42,
      towers: ['camp', 'mortar'],
      waves: [
        pack(0.62, 5, 'imp', 'brute', 'brute'),
        pack(0.64, 5, 'imp', 'shaman', 'brute', 'wolf'),
        pack(0.61, 5, 'brute', 'imp', 'knight', 'brute'),
        pack(0.53, 6, 'wolf', 'brute', 'brute', 'shaman'),
      ],
    },
  },
  'stage-06': {
    name: '寒铁雪堡',
    field: citadel,
    gold: 355,
    levelCap: 9,
    campaign: [
      pack(0.67, 5, 'brute', 'imp', 'wolf', 'imp'),
      pack(0.56, 5, 'wolf', 'knight', 'imp', 'wolf'),
      pack(0.56, 5, 'brute', 'brute', 'knight', 'shaman', 'wolf'),
      pack(0.49, 6, 'wolf', 'wolf', 'shaman', 'wolf', 'brute'),
      pack(0.45, 7, 'knight', 'wolf', 'brute', 'shaman'),
      pack(0.42, 7, 'wolf', 'shaman', 'knight', 'brute', 'wolf'),
      pack(0.42, 6, 'brute', 'knight', 'knight', 'shaman', 'wolf', 'shaman'),
      pack(0.39, 7, 'wolf', 'knight', 'brute', 'shaman', 'wolf', 'wolf'),
      pack(
        0.64,
        1,
        'knight',
        'brute',
        'knight',
        'boss_skarg',
        'shaman',
        'brute',
        'wolf',
        'knight',
        'shaman',
        'wolf',
        'wolf',
        'knight',
        'brute',
        'shaman',
        'wolf',
        'knight',
        'brute',
        'knight',
        'wolf',
        'wolf',
      ),
    ],
    heroic: {
      gold: 785,
      hpScale: 1.78,
      towers: ['bow', 'magic', 'mortar'],
      waves: [pack(0.48, 7, 'knight', 'brute', 'wolf', 'knight', 'shaman', 'wolf')],
    },
    iron: {
      gold: 710,
      hpScale: 1.53,
      towers: ['bow', 'camp', 'magic'],
      waves: [
        pack(0.62, 5, 'wolf', 'brute', 'imp', 'imp'),
        pack(0.55, 5, 'knight', 'wolf', 'wolf', 'brute'),
        pack(0.65, 6, 'brute', 'knight', 'shaman', 'knight'),
        pack(0.49, 7, 'wolf', 'brute', 'wolf', 'knight', 'shaman'),
      ],
    },
  },
} satisfies Record<string, Stage>
