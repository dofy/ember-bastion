import type { TowerKind } from '../src/battle/roster.ts'
import type { SecretId } from '../src/campaign/rules.ts'
import { price } from './greenvale-plans.ts'

type Build = [number, TowerKind, 'a' | 'b']
const plans: Record<SecretId, Build[]> = {
  'secret-01': [[1, 'mortar', 'b'], [2, 'bow', 'b'], [3, 'magic', 'a'], [4, 'mortar', 'b'],
    [5, 'bow', 'a'], [0, 'magic', 'b']],
  'secret-02': [[1, 'bow', 'b'], [4, 'bow', 'a'], [3, 'mortar', 'b'], [2, 'bow', 'a'],
    [0, 'bow', 'b'], [5, 'magic', 'b']],
}

export function purchases(id: SecretId) {
  return price(plans[id].flatMap(([site, kind, branch]) => [
    [site, kind], [site, 'upgrade'], [site, 'upgrade'], [site, branch],
  ]))
}
