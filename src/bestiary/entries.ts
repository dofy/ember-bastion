import { Brush, shade } from '../art/brush.ts'
import { valkornBody } from '../art/obsidian.ts'
import { drawTower } from '../art/towers.ts'
import { drawEnemy } from '../art/units.ts'
import { warden } from '../art/warden.ts'
import { heroes, heroUnlocked, powers, Warden } from '../battle/hero.ts'
import { foes, isBoss, towers, type FoeKind } from '../battle/roster.ts'
import { canHitAir } from '../battle/targeting.ts'
import { bosses, regular, towerForms } from './roster.ts'

type Species = Exclude<FoeKind, 'shard'>
const notes: Record<Species, [string, string]> = {
  imp: ['步子轻快，常结队挤上古道。', '用快箭逐个点掉，扎堆时用炮火。'],
  brute: ['披着薄甲，近战时比小个子更耐打。', '让步兵挡住去路，在身后架炮。'],
  knight: ['铁盾能挡下大部分物理伤害。', '用无视护甲的法术集中打击。'],
  wolf: ['奔跑极快，容易冲出炮弹落点。', '在弯道设防，拦下后再集火。'],
  shaman: ['每隔 3 秒为身边伤员恢复 18 点生命。', '魔抗高，在队伍前段布置弓箭。'],
  ogre: ['缓慢而强壮，重击能很快打倒步兵。', '在长直道提前消耗，分段拦截。'],
  gargoyle: ['飞越防线，不受地面拦截。', '用弓箭和法术对空，别靠普通炮弹。'],
  wraith: ['看似飘浮，实际沿地面行进，魔抗很高。', '用步兵截停，配合物理火力。'],
  beetle: ['阵亡时爆裂，伤害附近的英雄和士兵。', '在接近集结点前用远程火力解决。'],
  golem: ['厚甲下藏着两只碎岩怪，击碎后各自前进。', '用法术穿透重甲，在后方留一道拦截线。'],
  boss_grulk: ['战吼使附近同伴加速 4 秒。', '先清随行敌军，别让他们借势冲过防线。'],
  boss_skarg: ['震地迟滞士兵，还会投冰封冻最近的塔。', '点按冰封的塔破冰，让远处的塔补上火力。'],
  boss_velsara: ['吐息拖慢附近两座塔，半血时召来飞行护卫。', '沿途分散布置对空火力，留天火迎击护卫。'],
  boss_valkorn: ['陨石瞄准密集友军，落地后留下 3 秒焦土。', '看见火圈就移开英雄，分散集结点。'],
}
const tactics = {
  bow: '长路追射轻甲，也能截击空中目标。',
  camp: '在火力交汇处集结，拖住地面敌军。',
  magic: '优先覆盖重甲经过的路段，避开高魔抗敌群。',
  mortar: '炮弹有飞行时间，瞄准被拦停的密集敌群。',
}

function silhouette(b: Brush) {
  b.oval(0, 34, 40, 8, shade)
  b.path('M-38 31Q-35 12 -17 9L-25 5Q-23 -31 0 -39Q23 -31 25 5L17 9Q35 12 38 31Q0 42 -38 31Z',
    '#624735', '#3e2a22', 3)
  b.path('M-17 2Q-14 -16 0 -22Q14 -16 17 2Q0 22 -17 2Z', '#39261f')
  b.path('M-25 5L0 20L25 5M-12 14L-19 32M12 14L19 32', null, '#3e2a22', 3)
  b.path('M0 12L7 20L0 28L-7 20Z', '#d3a664', '#3e2a22', 2)
}

export function entry(id?: string, xp = 0) {
  if (!id) return { name: '???', paint: silhouette }
  if (heroUnlocked(id)) {
    const spec = heroes[id]
    const hero = new Warden(xp, 10, undefined, id)
    const [primary, secondary] = spec.skills
    const q = powers[primary], e = powers[secondary]
    return {
      name: `${spec.title}·${spec.name}`,
      stats: `${spec.role} · Lv.${hero.level} · ${hero.xp} 经验`,
      base: `生命 ${hero.maxHp}（每级 +${spec.growth}）　射程 ${spec.range}`,
      detail: `${q.name}（${q.cd} 秒）：${q.hint}。${e.name}（${e.cd} 秒）：${e.hint}。`,
      tactic: id === 'hero_elara' ? '先缠绕地面敌群，再施放星陨阵。高魔抗会削弱星光。'
        : id === 'hero_borrik' ? '在弯道迎敌，敌人靠近再重击。首领不受眩晕影响。'
          : '在兵营附近吹响号角，再朝敌军密集的一侧挥剑。',
      paint(b: Brush) {
        b.at(-4, 32, 1.6, () => warden(b, hero, 0, false, false, true))
      },
    }
  }
  const form = towerForms.get(id)
  if (form) {
    const { name, kind, level, branch, damage, range, detail } = form
    const air = canHitAir({ type: 'tower', form }) ? '可对空' : '仅对地'
    const tactic = kind === 'mortar' && branch === 'b' ? '让电弧在密集的空地敌军间跳跃。'
      : kind === 'magic' && branch === 'a' ? '回退可拖住普通敌军，对首领无效。' : tactics[kind]
    return {
      name, detail, tactic,
      stats: `${towers[kind].role} · ${level}${branch?.toUpperCase() ?? ''} 级 · ${air}`,
      base: `基础攻击 ${damage}　${kind === 'camp' ? '集结' : '射程'} ${range}`,
      paint(b: Brush) {
        const pos = { x: 0, y: 0 }
        b.at(0, 38, 1, () => drawTower(b, {
          form, kind, age: 1, cool: 0, volleys: 0, site: { ...pos, id: '', name: '', detail: '' },
          rally: pos, spent: 0, frozen: 0, mist: 0, ward: 0, buff: 0, guards: [], target: null,
        }, 0, true, false))
      },
    }
  }
  const kind = [...regular, ...bosses].find((foe) => foe === id)
  if (!kind) return { name: '???', paint: silhouette }
  const { name, hp, armor, resist, flying, loss } = foes[kind]
  const [detail, tactic] = notes[kind]
  const size = isBoss(kind) ? 0.73 : kind === 'imp' || kind === 'beetle' ? 2.5
    : kind === 'ogre' || kind === 'golem' || flying ? 1.35 : 1.8
  return {
    name, detail, tactic,
    stats: `${flying ? '空中' : '地面'} · 基础生命 ${hp} · 漏出 −${loss}`,
    base: `护甲 ${Math.round(armor * 100)}%　魔抗 ${Math.round(resist * 100)}%`,
    paint(b: Brush) {
      const enemy = {
        id: 1, kind, hp, progress: 0, pos: { x: 0, y: 0 }, lane: 0, attack: 0, heal: 0, hit: 0,
      }
      b.at(0, 34, size, () => {
        if (kind === 'boss_valkorn') valkornBody(b, enemy, 0, false, true)
        else drawEnemy(b, enemy, 0, false, true, true)
      })
    },
  }
}

export function portrait(item: ReturnType<typeof entry>) {
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  canvas.width = canvas.height = 480
  const brush = new Brush(canvas.getContext('2d')!)
  brush.at(240, 240, 4, () => item.paint(brush))
  return canvas
}
