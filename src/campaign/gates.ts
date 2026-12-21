import type { SecretId } from './rules.ts'

export const mainEggIds = new Set([
  'egg.s01.fluffy_sheep',
  'egg.s01.waterfall_vault',
  'egg.s01.windmill_meal',
  'egg.s02.bridge_warden',
  'egg.s02.river_skillet',
  'egg.s03.hay_scarecrow',
  'egg.s03.sleepy_oak',
  'egg.s04.seven_beacons',
  'egg.s04.snow_recruit',
  'egg.s05.moon_door',
  'egg.s05.snow_bowling',
  'egg.s06.frozen_mug',
  'egg.s06.tally_board',
  'egg.s07.cloak_rock',
  'egg.s07.glow_chime',
  'egg.s08.marsh_lights',
  'egg.s08.tiny_spider',
  'egg.s09.elven_bread',
  'egg.s09.mirror_basin',
  'egg.s10.lava_fish',
  'egg.s10.walk_sign',
  'egg.s11.anvil_sparks',
  'egg.s11.great_eagles',
  'egg.s12.fiery_farewell',
  'egg.s12.horn_banner',
  'egg.s12.sore_eye',
])

export const localFinds = {
  'secret-01': 'egg.sec01.sleeping_drake',
  'secret-02': 'egg.sec02.constellation_owl',
} as const satisfies Record<SecretId, string>

// Never trust a saved unlock flag. Only recognized main-map finds can open a secret.
export function secretUnlocks(found: readonly string[]): SecretId[] {
  const main = new Set(found.filter((id) => mainEggIds.has(id)))
  const result: SecretId[] = []
  if (main.has('egg.s01.waterfall_vault') && main.has('egg.s05.moon_door')) result.push('secret-01')
  if (main.size >= 10) result.push('secret-02')
  return result
}

export function validFind(id: string, unlocked: readonly SecretId[]) {
  return mainEggIds.has(id) || unlocked.some((stage) => localFinds[stage] === id)
}
