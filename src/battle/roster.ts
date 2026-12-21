export const towers = {
  bow: {
    name: '猎手木哨',
    role: '弓箭',
    cost: 70,
    range: 175,
    damage: 13,
    interval: 0.51,
    detail: '快速射箭，擅长追击轻甲',
  },
  camp: {
    name: '民兵营帐',
    role: '兵营',
    cost: 70,
    range: 163,
    damage: 6,
    interval: 0.9,
    detail: '三名民兵在路上拦截敌军',
  },
  magic: {
    name: '学徒法坛',
    role: '法师',
    cost: 100,
    range: 168,
    damage: 47,
    interval: 1.42,
    detail: '发射奥术飞弹，穿透重甲',
  },
  mortar: {
    name: '铁臼火炮',
    role: '火炮',
    cost: 125,
    range: 181,
    damage: 46,
    interval: 2.05,
    detail: '炮弹在落点炸伤成群敌军',
  },
} as const
export type TowerKind = keyof typeof towers
export const towerKinds: TowerKind[] = ['bow', 'camp', 'magic', 'mortar']

export const foes = {
  boss_skarg: {
    name: '霜鬃巨魔领主·斯卡格',
    hp: 4350,
    speed: 53,
    armor: 0.42,
    resist: 0.27,
    damage: 99,
    gold: 165,
    loss: 20,
  },
  boss_grulk: {
    name: '断牙酋长·格鲁克',
    hp: 3400,
    speed: 48,
    armor: 0.34,
    resist: 0.21,
    damage: 78,
    gold: 115,
    loss: 20,
  },
  imp: { name: '灰皮地精', hp: 39, speed: 91, armor: 0, resist: 0, damage: 7, gold: 7, loss: 1 },
  brute: { name: '焦牙兽兵', hp: 108, speed: 71, armor: 0.12, resist: 0, damage: 16, gold: 10, loss: 2 },
  knight: { name: '黑铁重盾兵', hp: 150, speed: 58, armor: 0.72, resist: 0, damage: 20, gold: 15, loss: 3 },
  wolf: { name: '座狼骑手', hp: 78, speed: 142, armor: 0.05, resist: 0.1, damage: 14, gold: 11, loss: 2 },
  shaman: { name: '灰烬萨满', hp: 110, speed: 67, armor: 0, resist: 0.55, damage: 9, gold: 16, loss: 2 },
} as const
export type FoeKind = keyof typeof foes
export const isBoss = (kind: FoeKind) => kind === 'boss_grulk' || kind === 'boss_skarg'

const pack = (count: number, ...members: FoeKind[]) => Array.from({ length: count }, () => members).flat()
export const waves = [
  { gap: 0.97, units: pack(7, 'imp') },
  { gap: 0.8, units: pack(4, 'imp', 'brute', 'imp') },
  { gap: 0.58, units: [...pack(4, 'wolf'), ...pack(3, 'brute', 'imp', 'wolf')] },
  { gap: 0.81, units: pack(4, 'knight', 'imp', 'brute', 'imp') },
  { gap: 0.56, units: pack(4, 'brute', 'shaman', 'imp', 'wolf', 'imp') },
  { gap: 0.53, units: pack(5, 'knight', 'brute', 'shaman', 'imp', 'wolf') },
]
