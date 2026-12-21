import type { FoeKind } from './roster.ts'

export type TowerKind = 'bow' | 'camp' | 'magic' | 'mortar'

export type DamageSource = TowerKind | 'hero' | 'spell'

export type BattleEvent =
  | { type: 'tower.build'; towerKind: TowerKind; siteId?: string }
  | { type: 'tower.upgrade'; towerKind: TowerKind; level?: number; siteId?: string }
  | { type: 'tower.sell'; towerKind: TowerKind; siteId?: string; refund?: number }
  | { type: 'tower.rally'; towerKind?: 'camp'; siteId?: string }
  | { type: 'tower.fire'; towerKind: TowerKind; siteId?: string }
  | { type: 'enemy.enter'; foeKind: Exclude<FoeKind, 'shard'> }
  | { type: 'enemy.hit'; sourceKind: DamageSource; enemyId?: number }
  | {
      type: 'enemy.death'
      enemyId?: number
      bossId?: string
      sourceKind?: DamageSource
      spellId?: 'rain' | 'aid'
      foeKind?: FoeKind
      flying?: boolean
    }
  | { type: 'enemy.leak'; enemyId?: number; loss?: number }
  | { type: 'wave.start'; wave: number; isBoss?: boolean; early?: boolean }
  | { type: 'battle.win'; wave?: number }
  | { type: 'battle.lose'; wave?: number }
  | { type: 'hero.move'; heroId?: string }
  | { type: 'hero.skill'; heroId?: string; skillId?: string }
  | { type: 'spell.cast'; spellId?: string }
  | { type: 'ui.click' }
  | { type: 'ui.cancel' }
  | { type: 'ui.deny' }

export type BattleEventType = BattleEvent['type']

export type BattleEventListener = (event: BattleEvent) => void
