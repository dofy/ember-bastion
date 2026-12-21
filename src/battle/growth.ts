import { towers, type TowerKind } from './roster.ts'

export type Branch = 'a' | 'b'
export type Upgrade = 'upgrade' | Branch
export type Form = {
  kind: TowerKind
  level: 1 | 2 | 3 | 4
  branch: Branch | null
  name: string
  detail: string
  cost: number
  damage: number
  interval: number
  range: number
  hp: number
  splash: number
}

// Cost is the price of this step only. Shots retain the form that fired them.
type Tier = [
  name: string,
  detail: string,
  cost: number,
  damage: number,
  interval: number,
  range: number,
  special?: number,
]
function line(kind: TowerKind, levels: [Tier, Tier, Tier, Tier]) {
  const first: Form = {
    ...towers[kind],
    kind,
    level: 1,
    branch: null,
    hp: kind === 'camp' ? 64 : 0,
    splash: kind === 'mortar' ? 68 : 0,
  }
  return [
    first,
    ...levels.map(
      ([name, detail, cost, damage, interval, range, special = 0], i): Form => ({
        kind,
        level: i === 0 ? 2 : i === 1 ? 3 : 4,
        branch: i === 2 ? 'a' : i === 3 ? 'b' : null,
        name,
        detail,
        cost,
        damage,
        interval,
        range,
        hp: kind === 'mortar' ? 0 : special,
        splash: kind === 'mortar' ? special : 0,
      }),
    ),
  ]
}

export const forms = {
  bow: line('bow', [
    ['巡林望楼', '双哨交替快射', 55, 18, 0.44, 185],
    ['鹰眼箭堡', '远距长弓，穿风快箭', 75, 25, 0.39, 198],
    ['银叶神射手', '毒藤减速 35%，持续伤害', 110, 31, 0.37, 215],
    ['疾风连弩楼', '三连射，穿透半数护甲', 120, 23, 0.63, 202],
  ]),
  camp: line('camp', [
    ['步卒石营', '锁甲步卒，生命 96', 50, 9, 0.83, 175, 96],
    ['骑士要塞', '板甲骑士，生命 136', 75, 14, 0.79, 188, 136],
    ['圣火裁决殿', '圣火骑士，定期治疗', 100, 18, 0.76, 200, 190],
    ['蛮斧狂战士营', '双斧旋风，群体斩击', 110, 23, 0.72, 200, 158],
  ]),
  magic: line('magic', [
    ['秘术高塔', '强化秘法球，穿透护甲', 65, 64, 1.29, 178],
    ['星界尖塔', '双色飞弹，无视护甲', 85, 83, 1.17, 189],
    ['晨星大法师塔', '每三击星光回退敌人', 125, 103, 1.06, 205],
    ['暮光诅咒塔', '裂甲诅咒，召唤石傀儡', 115, 87, 1.02, 193, 160],
  ]),
  mortar: line('mortar', [
    ['熔铜重炮', '扩大爆破范围', 75, 60, 1.92, 190, 76],
    ['雷霆攻城炮', '重型爆弹，震击成群敌人', 95, 75, 1.8, 200, 82],
    ['龙息熔岩臼', '熔岩灼烧地面四秒', 125, 88, 1.75, 211, 85],
    ['雷穹特斯拉塔', '瞬发电弧，连锁四人', 135, 44, 0.88, 206],
  ]),
} satisfies Record<TowerKind, Form[]>

export function nextForm(current: Form, action: Upgrade): Form | undefined {
  if (current.level === 4) return
  if (current.level === 3) {
    if (action === 'a' || action === 'b') return forms[current.kind][action === 'a' ? 3 : 4]
  } else if (action === 'upgrade') return forms[current.kind][current.level]
}

export const saleValue = (spent: number) => Math.floor((spent * 7) / 10)
