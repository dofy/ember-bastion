import { measureRoad } from '../battle/path.ts'
import type { FoeKind } from '../battle/roster.ts'
import { point, sampleCurve, spawn } from '../world.ts'
import type { Field } from './fields.ts'
import type { Stage, Wave } from './rules.ts'

function caldera(
  theme: Field['theme'],
  nodes: [number, number][],
  pads: [string, string, number, number][],
  startFraction: number,
): Field {
  const route = sampleCurve([spawn, ...nodes.map(([x, y]) => point(x, y))])
  return {
    theme, startFraction, gate: route.at(-1)!, bridge: null, stream: [],
    sites: pads.map(([id, name, x, y]) => ({ id, name, x, y, detail: name })),
    ...measureRoad(route),
  }
}

const cinderrock = caldera('cinderrock', [
  [210, 413], [293, 263], [420, 186], [520, 269], [454, 426], [357, 532],
  [488, 598], [632, 511], [680, 310], [776, 195], [901, 225], [925, 363],
  [821, 495], [905, 588], [1050, 511], [1088, 280],
], [
  ['cinders', '焦砂台', 202, 257], ['kiln', '瓦窑坡', 368, 373],
  ['coal', '乌煤堆', 531, 469], ['seam', '岩缝哨', 590, 323],
  ['sulfur', '硫黄台', 796, 286], ['scoria', '浮渣丘', 737, 438],
  ['clinker', '炉灰垛', 989, 410], ['ash-bank', '灰岸岗', 701, 586],
], 0.834)

const forgegate = caldera('forgegate', [
  [206, 413], [286, 553], [421, 558], [482, 440], [373, 337], [330, 225],
  [469, 176], [580, 248], [605, 421], [703, 553], [821, 550], [836, 405],
  [743, 306], [810, 190], [938, 235], [964, 408], [1072, 439], [1110, 272],
], [
  ['coal-cart', '矿车坪', 246, 292], ['ladle', '铁水湾', 349, 449],
  ['wedge', '楔石台', 497, 325], ['bellows', '风箱坪', 562, 508],
  ['die', '铸模丘', 669, 264], ['quench', '淬火池', 705, 410],
  ['press', '锻压台', 857, 296], ['slag', '渣石滩', 814, 645],
], 0.95)

const throne = caldera('throne', [
  [201, 413], [247, 286], [337, 201], [463, 213], [503, 336], [389, 400],
  [313, 491], [406, 586], [554, 531], [625, 386], [649, 238], [744, 168],
  [856, 258], [808, 408], [721, 518], [832, 598], [981, 542], [1008, 411], [1088, 313],
], [
  ['sentinel', '守望角', 188, 233], ['scepter', '权杖坪', 347, 330],
  ['altar-ash', '余烬坛', 444, 492], ['seal', '残印座', 566, 221],
  ['mantle', '披风岩', 733, 261], ['brazier', '火鼎台', 700, 408],
  ['oath', '旧誓岗', 922, 350], ['diadem', '冠冕丘', 848, 501],
  ['dais', '王阶下', 638, 559],
], 0.916)

const rank = (gap: number, n: number, ...line: FoeKind[]): Wave => ({
  gap, units: Array.from({ length: n }, () => line).flat(),
})

export const obsidianStages = {
  'stage-10': {
    name: '焦岩前哨', field: cinderrock, gold: 490, levelCap: 10,
    briefing: '自爆虫濒死时远离',
    campaign: [
      rank(0.62, 6, 'wolf', 'beetle', 'brute', 'imp'),
      rank(0.56, 6, 'knight', 'beetle', 'shaman', 'wolf'),
      rank(0.55, 6, 'ogre', 'gargoyle', 'beetle', 'wraith'),
      rank(0.54, 5, 'beetle', 'beetle', 'ogre', 'knight', 'shaman', 'wolf'),
      rank(0.48, 6, 'wraith', 'gargoyle', 'wolf', 'beetle', 'ogre'),
      rank(0.52, 5, 'golem', 'brute', 'beetle', 'shaman', 'wolf', 'wolf'),
      rank(0.43, 7, 'gargoyle', 'wraith', 'knight', 'beetle', 'ogre'),
      rank(0.41, 7, 'ogre', 'wolf', 'beetle', 'golem', 'shaman', 'knight'),
      rank(0.39, 7, 'beetle', 'gargoyle', 'golem', 'wraith', 'ogre', 'shaman', 'wolf'),
    ],
    heroic: {
      towers: ['bow', 'magic', 'mortar'], gold: 1080, hpScale: 1.52,
      waves: [rank(0.51, 6, 'knight', 'ogre', 'beetle', 'gargoyle', 'wraith', 'shaman', 'wolf')],
    },
    iron: {
      towers: ['camp', 'mortar'], gold: 840, hpScale: 1.31,
      waves: [
        rank(0.58, 5, 'brute', 'beetle', 'wolf', 'ogre', 'shaman'),
        rank(0.54, 3, 'ogre', 'knight', 'wolf', 'beetle', 'gargoyle', 'wraith', 'shaman', 'brute'),
        rank(0.5, 3, 'golem', 'wolf', 'knight', 'beetle', 'ogre', 'gargoyle', 'brute', 'shaman'),
        rank(0.44, 4, 'ogre', 'beetle', 'wraith', 'wolf', 'golem', 'shaman', 'gargoyle', 'knight'),
      ],
    },
  },
  'stage-11': {
    name: '熔炉关隘', field: forgegate, gold: 515, levelCap: 10,
    briefing: '魔像碎裂，留守后路',
    campaign: [
      rank(0.6, 5, 'knight', 'brute', 'beetle', 'wolf', 'gargoyle'),
      rank(0.61, 4, 'golem', 'beetle', 'brute', 'shaman', 'wolf'),
      rank(0.52, 6, 'wraith', 'gargoyle', 'ogre', 'wolf', 'beetle'),
      rank(0.48, 6, 'knight', 'shaman', 'golem', 'beetle', 'wolf'),
      rank(0.49, 6, 'ogre', 'gargoyle', 'wraith', 'beetle', 'shaman', 'gargoyle'),
      rank(0.47, 6, 'brute', 'golem', 'ogre', 'shaman', 'wolf', 'beetle'),
      rank(0.44, 7, 'gargoyle', 'wraith', 'knight', 'ogre', 'shaman', 'gargoyle'),
      rank(0.42, 7, 'golem', 'beetle', 'wolf', 'knight', 'golem', 'shaman'),
      rank(0.39, 7, 'wraith', 'ogre', 'gargoyle', 'golem', 'beetle', 'shaman', 'knight'),
    ],
    heroic: {
      towers: ['bow', 'camp', 'mortar'], gold: 1120, hpScale: 1.5,
      waves: [rank(0.53, 6, 'beetle', 'ogre', 'gargoyle', 'knight', 'wolf', 'wraith', 'shaman')],
    },
    iron: {
      towers: ['bow', 'magic', 'mortar'], gold: 890, hpScale: 1.37,
      waves: [
        rank(0.56, 5, 'wraith', 'gargoyle', 'beetle', 'ogre', 'wolf'),
        rank(0.53, 5, 'knight', 'golem', 'beetle', 'gargoyle', 'brute'),
        rank(0.49, 5, 'ogre', 'wolf', 'shaman', 'wraith', 'beetle', 'knight'),
        rank(0.45, 6, 'golem', 'beetle', 'gargoyle', 'ogre', 'wraith', 'shaman'),
      ],
    },
  },
  'stage-12': {
    name: '余烬王座', field: throne, gold: 540, levelCap: 10,
    briefing: '红圈锁定后移开凯兰',
    campaign: [
      rank(0.57, 6, 'wolf', 'beetle', 'wraith', 'gargoyle', 'brute'),
      rank(0.55, 6, 'knight', 'ogre', 'shaman', 'beetle', 'wolf'),
      rank(0.55, 5, 'golem', 'beetle', 'gargoyle', 'wraith', 'knight', 'shaman'),
      rank(0.48, 6, 'wolf', 'gargoyle', 'ogre', 'wraith', 'gargoyle', 'beetle'),
      rank(0.47, 6, 'knight', 'golem', 'wolf', 'ogre', 'shaman', 'beetle'),
      rank(0.44, 7, 'wraith', 'beetle', 'ogre', 'gargoyle', 'knight', 'shaman'),
      rank(0.43, 7, 'golem', 'knight', 'beetle', 'golem', 'shaman', 'wolf'),
      rank(0.39, 7, 'gargoyle', 'golem', 'ogre', 'beetle', 'shaman', 'wraith', 'gargoyle'),
      rank(0.38, 8, 'knight', 'beetle', 'ogre', 'wolf', 'golem', 'shaman', 'wraith'),
      rank(0.63, 1, 'golem', 'knight', 'gargoyle', 'boss_valkorn', 'shaman', 'beetle', 'ogre',
        'wolf', 'wraith', 'golem', 'shaman', 'gargoyle', 'knight', 'ogre', 'beetle', 'wolf',
        'gargoyle', 'shaman', 'wraith', 'ogre', 'golem', 'beetle', 'knight', 'wolf', 'golem'),
    ],
    heroic: {
      towers: ['bow', 'camp', 'magic', 'mortar'], maxTowerLevel: 3, gold: 1280, hpScale: 1.48,
      waves: [rank(0.58, 1,
        ...rank(1, 3, 'knight', 'beetle', 'ogre', 'gargoyle', 'brute').units,
        ...rank(1, 3, 'wolf', 'wraith', 'shaman', 'gargoyle', 'beetle').units,
        ...rank(1, 3, 'golem', 'knight', 'beetle', 'wolf', 'brute').units)],
    },
    iron: {
      towers: ['camp', 'magic', 'mortar'], gold: 980, hpScale: 1.39,
      waves: [
        rank(0.56, 5, 'gargoyle', 'brute', 'wolf', 'beetle', 'ogre'),
        rank(0.52, 5, 'beetle', 'knight', 'golem', 'gargoyle', 'shaman'),
        rank(0.47, 6, 'wraith', 'beetle', 'ogre', 'wolf', 'gargoyle', 'shaman'),
        rank(0.43, 6, 'golem', 'ogre', 'beetle', 'knight', 'gargoyle', 'wraith', 'shaman'),
      ],
    },
  },
} satisfies Record<string, Stage>
