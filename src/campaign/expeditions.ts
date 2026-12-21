import { measureRoad } from '../battle/path.ts'
import type { FoeKind } from '../battle/roster.ts'
import { point, sampleCurve, spawn } from '../world.ts'
import type { Field } from './fields.ts'
import type { CampaignStage, SecretId, Wave } from './rules.ts'

function field(
  theme: 'vault' | 'isles',
  nodes: [number, number][],
  pads: [string, string, number, number][],
  startFraction: number,
): Field {
  const route = sampleCurve([spawn, ...nodes.map(([x, y]) => point(x, y))])
  const bridge = theme === 'isles' ? point(635, 357) : null
  return {
    theme, gate: route.at(-1)!, startFraction, bridge,
    stream: bridge ? [-1200, 0, 357, 720, 1920].map((y) => ({ x: bridge.x, y, widthScale: 0.72 })) : [],
    sites: pads.map(([id, name, x, y]) => ({ id, name, x, y, detail: name })),
    ...measureRoad(route),
  }
}

const vault = field('vault', [
  [196, 413], [277, 310], [342, 185], [493, 167], [572, 267],
  [490, 365], [348, 454], [366, 555], [530, 589], [680, 510],
  [723, 352], [770, 207], [892, 199], [936, 322], [863, 465],
  [930, 552], [1074, 492], [1104, 287],
], [
  ['pyrite', '黄铁台', 155, 265], ['ingot', '铸锭棚', 392, 304],
  ['winch', '绞盘岗', 561, 463], ['bronze', '青铜垒', 819, 311],
  ['safe', '锁箱坪', 947, 459], ['lode', '赤金脉', 769, 572],
], 0.959)

// Both switchbacks use the same clock and a single continuous crossing.
const isles = field('isles', [
  [186, 413], [213, 252], [309, 156], [430, 206], [348, 351],
  [270, 456], [346, 570], [473, 528], [505, 382], [545, 357], [590, 357],
  [635, 357], [680, 357], [725, 357], [789, 311], [873, 177], [961, 224],
  [948, 348], [801, 464], [809, 561], [951, 589], [1064, 498], [1115, 305],
], [
  ['dawn', '晨曦台', 90, 220], ['meridian', '子午坛', 380, 468],
  ['sundial', '日晷台', 525, 235], ['orbit', '天轨坪', 930, 501],
  ['dusk', '暮色岩', 293, 273], ['umbra', '影石', 1173, 509],
], 0.69)

function wave(gap: number, groups: number, ...line: FoeKind[]): Wave {
  return { gap, units: Array.from({ length: groups }, () => line).flat() }
}

export const expeditions = {
  'secret-01': {
    name: '遗忘地窖', chapter: 1, field: vault, levelCap: 10, gold: 415,
    briefing: '矿车抵达时补给金币',
    campaign: [
      wave(0.72, 4, 'brute', 'wolf', 'imp', 'imp'),
      wave(0.66, 5, 'knight', 'brute', 'imp', 'shaman'),
      { ...wave(0.53, 6, 'wolf', 'knight', 'wolf', 'imp'), cargo: 55 },
      wave(0.61, 5, 'ogre', 'brute', 'shaman', 'knight'),
      wave(0.56, 6, 'knight', 'wolf', 'ogre', 'shaman', 'brute'),
      { ...wave(0.47, 7, 'wolf', 'shaman', 'knight', 'brute', 'wolf'), cargo: 75 },
      wave(0.48, 7, 'ogre', 'knight', 'wolf', 'ogre', 'shaman'),
      wave(0.44, 6, 'golem', 'wolf', 'shaman', 'ogre', 'knight', 'wolf'),
    ],
  },
  'secret-02': {
    name: '星陨浮岛', chapter: 0, field: isles, levelCap: 10, gold: 420,
    briefing: '留意两翼空袭',
    campaign: [
      wave(0.68, 5, 'imp', 'gargoyle', 'wolf'),
      wave(0.64, 5, 'brute', 'wraith', 'gargoyle', 'imp'),
      wave(0.59, 6, 'gargoyle', 'gargoyle', 'wraith', 'wolf'),
      wave(0.57, 6, 'knight', 'shaman', 'wraith', 'brute'),
      wave(0.53, 6, 'gargoyle', 'wolf', 'wraith', 'gargoyle', 'shaman'),
      wave(0.51, 6, 'ogre', 'wraith', 'wolf', 'knight', 'gargoyle'),
      wave(0.48, 7, 'gargoyle', 'wraith', 'ogre', 'shaman', 'wraith'),
      wave(0.4, 7, 'wraith', 'gargoyle', 'wolf', 'knight', 'shaman', 'gargoyle'),
    ],
  },
} satisfies Record<SecretId, CampaignStage & { chapter: number }>
