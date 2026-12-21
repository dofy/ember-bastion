import { restricted } from './campaign/rules.ts'
import type { Battle } from './battle/game.ts'
import { powers, respawnSeconds, type HeroId, type Power, type Warden } from './battle/hero.ts'
import { heroBadge } from './art/heroes.ts'
import type { Upgrade } from './battle/growth.ts'
import type { Menu } from './menu.ts'
import type { Point } from './world.ts'

export type BattleOrder =
  | { type: 'speed.toggle' }
  | { type: 'hero.select' }
  | { type: 'skill.select'; skill: Power }
  | { type: 'skill.cycle'; direction: 1 | -1 }
  | { type: 'tower.upgrade'; choice: Upgrade }
  | { type: 'target.confirm'; point: Point }

const images: Record<Exclude<Power, 'move'>, string> = {
  starfall: '<circle cx="20" cy="20" r="17" fill="#723aba" stroke="#ffdf74"/><path d="M20 4L34 28H6ZM20 36L6 12H34Z" fill="none" stroke="#ffde8e"/><path d="M20 7L23 17L33 20L23 23L20 33L17 23L7 20L17 17Z" fill="white" stroke="#bdd7ff"/>',
  roots: '<path d="M16 2Q2 22 31 17Q4 33 5 14Q5 5 16 2Z" fill="#fff5ba"/><path d="M6 36Q28 29 19 24T32 6M33 37Q17 31 27 19L37 14" fill="none" stroke="#8bffff" stroke-width="4"/>',
  quake: '<path d="M4 32L12 30L8 25L19 30L24 25L34 31L25 32L19 38Z" fill="#ffa421"/><path d="M15 17L33 3L37 8L20 22Z" fill="#ffc956"/><path d="M3 13L15 5L28 21L16 29Z" fill="#8b99ac"/><path d="M9 13L17 14L12 19L20 20" stroke="#ffcc54" fill="none"/>',
  bulwark: '<path d="M20 2L36 11V29L20 38L4 29V11Z" fill="#ab3c13" stroke="#ffcc55" stroke-width="3"/><path d="M20 7L25 20L29 15Q34 30 20 32Q7 30 11 17L15 21Z" fill="#ffda56"/><path d="M20 20L24 28L20 32L16 28Z" fill="#fffbe0" stroke="none"/>',
  rain: '<path d="M4 25L11 10L13 16L30 2L25 13L37 7L27 29Q16 42 4 32Z" fill="#ff5627"/><path d="M8 27L22 13L19 22L30 15L22 31Z" fill="#ffe478" stroke="none"/><path d="M5 27L12 21L21 23L23 31L16 37L8 35Z" fill="#733531"/><path d="M7 27L12 25L14 31L21 30" fill="none" stroke="#ff9c42"/>',
  aid: '<path d="M5 10L20 4L35 10L32 26L20 37L8 26Z" fill="#aecce4"/><path d="M10 13L20 9L30 13L28 24L20 31L12 24Z" fill="#2c6abd"/><path d="M20 12V27M14 18H26" stroke="#ffeb95" stroke-width="4"/>',
  slash:
    '<path d="M5 30Q4 8 36 5Q15 12 12 30Z" fill="#ff8126"/><path d="M12 25L29 8L36 5L34 13L17 30Z" fill="#e8faff"/><path d="M7 22L21 36M5 37L14 27" stroke="#ffce4c" stroke-width="5"/>',
  horn: '<path d="M6 31Q24 29 23 7L34 12Q31 33 6 35Z" fill="#fff0ba"/><path d="M22 5L36 10L34 16L20 11ZM10 27L13 36L8 38L5 29Z" fill="#d78b27"/><path d="M7 11L15 15M15 3L18 10M4 20L12 20" stroke="#ffda5a" fill="none"/>',
}
const keys = ['1', '2', '3', 'Q', 'E']
const bar = document.createElement('section')
bar.id = 'powers'
document.querySelector('main')!.append(bar)

function createSlots(hero: Warden, send: (order: BattleOrder) => void) {
  bar.replaceChildren()
  bar.setAttribute('aria-label', hero.spec.name + '与战场法术')
  return hero.order.map((key, i) => {
    const button = document.createElement('button')
    button.dataset.power = key
    button.dataset.slot = keys[i]!
    button.className = 'panel'
    const icon = key === 'move' ? heroBadge(hero.id) : `<svg viewBox="0 0 40 40" aria-hidden="true">${images[key]}</svg>`
    button.innerHTML = `${icon}<b></b><i></i><kbd aria-hidden="true">${keys[i]}</kbd>`
    button.onclick = () =>
      send(key === 'move' ? { type: 'hero.select' } : { type: 'skill.select', skill: key })
    bar.append(button)
    return { button, key, level: button.querySelector('b')!, timer: button.querySelector('i')!, state: '' }
  })
}

export function mountOrders(send: (order: BattleOrder) => void) {
  let current: HeroId | undefined
  let slots: ReturnType<typeof createSlots> = []
  return (game: Battle, menu: Menu) => {
    const hero = game.hero
    if (hero.id !== current) {
      current = hero.id
      slots = createSlots(hero, send)
    }
    const active = menu.aim ?? ''
    if (bar.dataset.active !== active) {
      bar.dataset.active = active
      bar.toggleAttribute('data-expanded', active === 'move' || hero.spec.skills.some((key) => key === active))
    }
    for (const slot of slots) {
      const { button, key, timer, level } = slot
      const locked = restricted(game.mission.mode, key)
      const dead = hero.hp <= 0 && key !== 'rain' && key !== 'aid'
      const cd = dead ? hero.revive : hero.remaining(key)
      const mask = Math.ceil((cd / (dead ? respawnSeconds : powers[key].cd || 1)) * 100)
      const seconds = Math.ceil(cd)
      const pressed = active === key
      const hp = Math.round((100 * hero.hp) / hero.maxHp)
      const state = [seconds, mask, dead, pressed, locked, key === 'move' ? `${hero.xp}-${hp}-${hero.levelCap}` : ''].join('/')
      if (slot.state === state) continue
      slot.state = state
      button.hidden = locked
      if (button.getAttribute('aria-pressed') !== String(pressed))
        button.setAttribute('aria-pressed', String(pressed))
      if (seconds) button.classList.remove('ready')
      else if (timer.textContent) button.classList.add('ready')
      button.classList.toggle('dead', dead)
      button.style.setProperty('--cool', mask + '%')
      const countdown = seconds ? String(seconds) : ''
      if (timer.textContent !== countdown) timer.textContent = countdown
      if (key === 'move') {
        if (level.textContent !== 'Lv.' + hero.level) level.textContent = 'Lv.' + hero.level
        button.style.setProperty('--health', hp + '%')
        button.style.setProperty('--xp', (hero.level === hero.levelCap ? 100 : (hero.xp % 10) * 10) + '%')
        button.setAttribute(
          'aria-label',
          hero.spec.name + ' ' +
            hero.level +
            '级 / 上限 ' +
            hero.levelCap +
            ' · 生命 ' +
            Math.ceil(hero.hp) +
            ' · 经验 ' +
            hero.xp + (dead ? ` · 复苏 ${seconds} 秒` : ''),
        )
      } else {
        button.setAttribute('aria-label', powers[key].name +
          (dead ? `，复苏 ${seconds} 秒` : seconds ? `，冷却 ${seconds} 秒` : ''))
      }
    }
  }
}
