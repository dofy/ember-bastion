import { restricted } from './campaign/rules.ts'
import type { Battle } from './battle/game.ts'
import { powers, powersOrder, respawnSeconds, type Power } from './battle/hero.ts'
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

const images: Record<typeof powersOrder[number], string> = {
  move: '<path d="M0 40Q1 27 13 26H28Q37 28 40 40" fill="#3a9662"/><path d="M6 26Q5 1 20 3Q35 4 35 27L27 32L12 30Z" fill="#89412b"/><path d="M10 18L11 12L28 11L31 20Q29 30 20 31Q11 28 10 18Z" fill="#ffce91"/><path d="M6 21Q6 0 23 4Q37 5 33 22L27 13L19 17L21 12L10 20L8 29Z" fill="#a95328"/><path d="M12 11L20 6L27 8" stroke="#ee9645" fill="none"/><path d="M14 20L18 21M23 21L27 19" stroke-width="3.5"/><path d="M9 28L20 33L31 27L26 38H12Z" fill="#2f9951"/><path d="M20 30L24 34L20 39L16 34Z" fill="#ffd759"/>',
  rain: '<path d="M4 25L11 10L13 16L30 2L25 13L37 7L27 29Q16 42 4 32Z" fill="#ff5627"/><path d="M8 27L22 13L19 22L30 15L22 31Z" fill="#ffe478" stroke="none"/><path d="M5 27L12 21L21 23L23 31L16 37L8 35Z" fill="#733531"/><path d="M7 27L12 25L14 31L21 30" fill="none" stroke="#ff9c42"/>',
  aid: '<path d="M5 10L20 4L35 10L32 26L20 37L8 26Z" fill="#aecce4"/><path d="M10 13L20 9L30 13L28 24L20 31L12 24Z" fill="#2c6abd"/><path d="M20 12V27M14 18H26" stroke="#ffeb95" stroke-width="4"/>',
  slash:
    '<path d="M5 30Q4 8 36 5Q15 12 12 30Z" fill="#ff8126"/><path d="M12 25L29 8L36 5L34 13L17 30Z" fill="#e8faff"/><path d="M7 22L21 36M5 37L14 27" stroke="#ffce4c" stroke-width="5"/>',
  horn: '<path d="M6 31Q24 29 23 7L34 12Q31 33 6 35Z" fill="#fff0ba"/><path d="M22 5L36 10L34 16L20 11ZM10 27L13 36L8 38L5 29Z" fill="#d78b27"/><path d="M7 11L15 15M15 3L18 10M4 20L12 20" stroke="#ffda5a" fill="none"/>',
}
const keys = ['1', '2', '3', 'Q', 'E']
const bar = document.createElement('section')
bar.id = 'powers'
bar.setAttribute('aria-label', '凯兰与战场法术')
document.querySelector('main')!.append(bar)

export function mountOrders(send: (order: BattleOrder) => void) {
  const slots = powersOrder.map((key, i) => {
    const button = document.createElement('button')
    button.dataset.power = key
    button.className = 'panel'
    button.setAttribute('aria-label', powers[key].name)
    button.innerHTML =
      '<svg viewBox="0 0 40 40" aria-hidden="true">' +
      images[key] +
      '</svg><b></b><i></i><kbd aria-hidden="true">' +
      keys[i] +
      '</kbd>'
    button.onclick = () =>
      send(key === 'move' ? { type: 'hero.select' } : { type: 'skill.select', skill: key })
    bar.append(button)
    return { button, key, level: button.querySelector('b')!, timer: button.querySelector('i')!, state: '' }
  })
  return (game: Battle, menu: Menu) => {
    const hero = game.hero
    const active = menu.aim ?? ''
    if (bar.dataset.active !== active) bar.dataset.active = active
    for (const slot of slots) {
      const { button, key, timer, level } = slot
      const locked = restricted(game.mission.mode, key)
      const dead = hero.hp <= 0 && (key === 'move' || key === 'slash' || key === 'horn')
      const cd = dead ? hero.revive : hero.cooldown[key]
      const mask = Math.ceil((cd / (dead ? respawnSeconds : powers[key].cd || 1)) * 100)
      const seconds = Math.ceil(cd)
      const pressed = active === key
      const hp = Math.round((100 * hero.hp) / hero.maxHp)
      const state = [seconds, mask, dead, pressed, locked, key === 'move' ? hero.xp + '-' + hp : ''].join('/')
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
          '凯兰 ' +
            hero.level +
            '级 / 上限 ' +
            hero.levelCap +
            ' · 生命 ' +
            Math.ceil(hero.hp) +
            ' · 经验 ' +
            hero.xp,
        )
      }
    }
  }
}
