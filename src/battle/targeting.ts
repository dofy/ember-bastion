import type { Form } from './growth.ts'
import { isFlying, type FoeKind } from './roster.ts'

export type AttackChannel =
  | { type: 'tower'; form: Pick<Form, 'kind' | 'branch'> }
  | { type: 'guard' }
  | { type: 'lava' }
  | { type: 'hero'; mode: 'melee' | 'ranged' | 'slash' }
  | { type: 'spell'; spell: 'rain' | 'aid' }

/**
 * Single-source anti-air / ground targeting contract.
 * - Air-capable: bow (all), magic (all), mortar Lv4-B (Stormcoil Tesla), hero ranged, spell rain.
 * - Ground-only (skips flying: true): camp (all, incl. Lv4-B spin), aid militia, magic Lv4-B golem,
 *   mortar Lv1-3 & Lv4-A (shell + splash + lava), hero melee block & slash.
 */
export function canHitAir(channel: AttackChannel): boolean {
  switch (channel.type) {
    case 'tower':
      if (channel.form.kind === 'bow' || channel.form.kind === 'magic') return true
      if (channel.form.kind === 'mortar') return channel.form.branch === 'b'
      return false
    case 'guard':
    case 'lava':
      return false
    case 'hero':
      return channel.mode === 'ranged'
    case 'spell':
      return channel.spell === 'rain'
  }
}

export function canTargetFoe(channel: AttackChannel, kind: FoeKind): boolean {
  return !isFlying(kind) || canHitAir(channel)
}
