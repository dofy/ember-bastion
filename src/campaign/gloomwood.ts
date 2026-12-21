import { measureRoad } from '../battle/path.ts'
import { point, sampleCurve, spawn, type Site } from '../world.ts'
import type { Field } from './fields.ts'
import type { Stage, Wave } from './rules.ts'
import type { FoeKind } from '../battle/roster.ts'

type Waypoint = [number, number]
function weald(theme: Field['theme'], nodes: Waypoint[], pads: [string, string, number, number][]): Field {
  const route = sampleCurve([spawn, ...nodes.map(([x, y]) => point(x, y))])
  const sites = pads.map(([id, name, x, y]): Site => ({ id, name, x, y, detail: name }))
  return {
    theme,
    gate: route.at(-1)!,
    startFraction: 0.85,
    bridge: null,
    stream: [],
    sites,
    ...measureRoad(route),
  }
}

const ruins = weald(
  'ruins',
  [
    [205, 413],
    [280, 520],
    [418, 535],
    [486, 418],
    [422, 260],
    [540, 178],
    [682, 240],
    [676, 392],
    [624, 526],
    [746, 588],
    [886, 524],
    [912, 368],
    [838, 246],
    [940, 198],
    [1028, 304],
    [1066, 418],
    [1086, 286],
  ],
  [
    ['lichen', '苔石台', 262, 318],
    ['archway', '星拱残垣', 352, 434],
    ['shrine', '古林石龛', 562, 314],
    ['hollow', '荧光树洞', 542, 502],
    ['broken', '断柱台', 776, 344],
    ['canopy', '翠荫坡', 778, 480],
    ['stump', '巨木桩', 990, 492],
  ],
)

const causeway = weald(
  'causeway',
  [
    [194, 413],
    [258, 262],
    [388, 200],
    [474, 304],
    [424, 466],
    [364, 558],
    [478, 594],
    [536, 468],
    [556, 360],
    [640, 360],
    [726, 360],
    [806, 444],
    [784, 556],
    [906, 592],
    [998, 494],
    [946, 336],
    [852, 236],
    [968, 208],
    [1068, 326],
    [1088, 266],
  ],
  [
    ['reed', '芦苇墩', 264, 482],
    ['mire', '泥潭坡', 350, 338],
    ['bog', '碧苔岸', 542, 236],
    ['plank', '腐木坪', 760, 240],
    ['lantern', '幽灯台', 888, 464],
    ['tangle', '盘根丘', 706, 514],
    ['causeway', '沼东岗', 1082, 492],
  ],
)

causeway.bridge = point(640, 360)
causeway.stream = sampleCurve([
  point(666, -1200),
  point(648, -40),
  point(632, 110),
  point(640, 224),
  point(640, 290),
  causeway.bridge,
  point(640, 430),
  point(640, 510),
  point(612, 636),
  point(586, 780),
  point(562, 1800),
]).map((p) => ({ ...p, widthScale: 0.78 }))

const grove = weald(
  'grove',
  [
    [206, 413],
    [262, 268],
    [392, 182],
    [514, 244],
    [474, 384],
    [340, 444],
    [364, 574],
    [524, 586],
    [608, 464],
    [602, 256],
    [712, 168],
    [838, 222],
    [814, 386],
    [758, 528],
    [878, 594],
    [1002, 518],
    [1018, 368],
    [1086, 272],
  ],
  [
    ['root', '盘根阶', 172, 266],
    ['glade', '幽光林间', 366, 306],
    ['moss', '青苔坪', 488, 492],
    ['altar', '星露祭台', 540, 146],
    ['bark', '苍皮坡', 716, 326],
    ['dew', '露影岗', 710, 415],
    ['bough', '暮枝台', 918, 322],
    ['sanctum', '圣林外庭', 918, 486],
  ],
)

const pack = (gap: number, n: number, ...kinds: FoeKind[]): Wave => ({
  gap,
  units: Array.from({ length: n }, () => kinds).flat(),
})

export const gloomwoodStages = {
  'stage-07': {
    name: '星树遗迹',
    field: ruins,
    gold: 400,
    levelCap: 9,
    campaign: [
      pack(0.62, 5, 'wolf', 'imp', 'gargoyle', 'imp'),
      pack(0.58, 5, 'brute', 'ogre', 'wolf', 'shaman'),
      pack(0.52, 6, 'gargoyle', 'wraith', 'wolf', 'brute'),
      pack(0.55, 5, 'knight', 'ogre', 'wraith', 'gargoyle'),
      pack(0.49, 6, 'wraith', 'gargoyle', 'shaman', 'brute', 'wolf'),
      pack(0.47, 6, 'ogre', 'knight', 'wraith', 'gargoyle', 'shaman'),
      pack(0.44, 6, 'wraith', 'gargoyle', 'ogre', 'knight', 'wolf'),
      pack(0.41, 7, 'ogre', 'wraith', 'gargoyle', 'knight', 'shaman', 'wolf'),
    ],
    heroic: {
      gold: 960,
      hpScale: 1.48,
      towers: ['bow', 'camp', 'magic'],
      waves: [pack(0.54, 6, 'ogre', 'gargoyle', 'wraith', 'knight', 'shaman')],
    },
    iron: {
      gold: 780,
      hpScale: 1.32,
      towers: ['bow', 'magic'],
      waves: [
        pack(0.58, 5, 'gargoyle', 'wraith', 'brute', 'wolf'),
        pack(0.55, 5, 'ogre', 'gargoyle', 'wraith', 'shaman'),
        pack(0.52, 5, 'knight', 'gargoyle', 'wraith', 'ogre'),
        pack(0.48, 6, 'gargoyle', 'wraith', 'ogre', 'knight', 'shaman'),
      ],
    },
  },
  'stage-08': {
    name: '腐沼秘径',
    field: causeway,
    gold: 430,
    levelCap: 10,
    campaign: [
      pack(0.62, 5, 'gargoyle', 'brute', 'wraith', 'imp'),
      pack(0.57, 5, 'ogre', 'gargoyle', 'wraith', 'wolf'),
      pack(0.53, 6, 'wraith', 'knight', 'gargoyle', 'shaman'),
      pack(0.51, 6, 'ogre', 'wraith', 'gargoyle', 'brute', 'wolf'),
      pack(0.48, 6, 'gargoyle', 'gargoyle', 'wraith', 'ogre', 'shaman'),
      pack(0.45, 7, 'wraith', 'knight', 'ogre', 'gargoyle', 'wolf'),
      pack(0.43, 6, 'ogre', 'wraith', 'gargoyle', 'knight', 'shaman', 'wolf'),
      pack(0.4, 7, 'gargoyle', 'wraith', 'ogre', 'knight', 'shaman', 'gargoyle'),
    ],
    heroic: {
      gold: 940,
      hpScale: 1.55,
      towers: ['camp', 'magic', 'mortar'],
      waves: [pack(0.55, 6, 'ogre', 'gargoyle', 'wraith', 'knight', 'shaman')],
    },
    iron: {
      gold: 840,
      hpScale: 1.32,
      towers: ['magic', 'mortar'],
      waves: [
        pack(0.6, 5, 'gargoyle', 'wraith', 'brute', 'ogre'),
        pack(0.56, 5, 'wraith', 'gargoyle', 'knight', 'shaman'),
        pack(0.53, 5, 'ogre', 'gargoyle', 'wraith', 'brute'),
        pack(0.49, 6, 'gargoyle', 'wraith', 'ogre', 'knight', 'shaman'),
      ],
    },
  },
  'stage-09': {
    name: '暮影圣林',
    field: grove,
    gold: 460,
    levelCap: 10,
    campaign: [
      pack(0.6, 5, 'wraith', 'gargoyle', 'brute', 'wolf'),
      pack(0.56, 5, 'ogre', 'gargoyle', 'wraith', 'shaman'),
      pack(0.52, 6, 'knight', 'gargoyle', 'wraith', 'wolf', 'brute'),
      pack(0.5, 6, 'ogre', 'wraith', 'gargoyle', 'knight', 'shaman'),
      pack(0.47, 6, 'wraith', 'gargoyle', 'ogre', 'wolf', 'knight'),
      pack(0.45, 7, 'gargoyle', 'wraith', 'ogre', 'knight', 'shaman'),
      pack(0.43, 7, 'ogre', 'gargoyle', 'wraith', 'knight', 'shaman', 'wolf'),
      pack(0.41, 7, 'wraith', 'ogre', 'gargoyle', 'knight', 'wolf', 'shaman'),
      pack(
        0.62,
        1,
        'knight',
        'ogre',
        'gargoyle',
        'boss_velsara',
        'wraith',
        'shaman',
        'ogre',
        'gargoyle',
        'wraith',
        'knight',
        'shaman',
        'gargoyle',
        'ogre',
        'wraith',
        'wolf',
        'knight',
        'shaman',
        'gargoyle',
        'wraith',
      ),
    ],
    heroic: {
      gold: 1060,
      hpScale: 1.48,
      towers: ['bow', 'camp', 'magic'],
      waves: [pack(0.53, 6, 'ogre', 'gargoyle', 'wraith', 'knight', 'shaman')],
    },
    iron: {
      gold: 940,
      hpScale: 1.32,
      towers: ['bow', 'magic'],
      waves: [
        pack(0.58, 5, 'gargoyle', 'wraith', 'ogre', 'wolf'),
        pack(0.54, 5, 'wraith', 'gargoyle', 'knight', 'shaman'),
        pack(0.51, 6, 'ogre', 'gargoyle', 'wraith', 'brute'),
        pack(0.48, 6, 'gargoyle', 'wraith', 'ogre', 'knight', 'shaman'),
      ],
    },
  },
} satisfies Record<string, Stage>
