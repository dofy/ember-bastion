import { ringMenuLayout, type Point, type Rect, type RingButtonSlot, type View } from './world.ts'
import { Battle, refund } from './battle/game.ts'
import { forms, type Upgrade, type Form } from './battle/growth.ts'
import { powers, selfCentered, type Power, type Targeting } from './battle/hero.ts'
import { restricted } from './campaign/rules.ts'
import { canAim, waitingForEnemy } from './battle/abilities.ts'
import { towerKinds, type TowerKind } from './battle/roster.ts'

const icons = {
  upgrade: '<path d="M2 16L16 2L30 16H22V29H10V16Z" fill="#ffe479"/>',
  a: '<path d="M16 2L29 17L16 30L3 17Z" fill="#acffd7"/><path d="M11 22L16 10L21 22M12 19H20" fill="none"/>',
  b: '<path d="M4 6L16 2L28 6V22L16 30L4 22Z" fill="#ffd886"/><path d="M12 22V9H17Q25 12 17 15Q26 20 17 22ZM12 15H17" fill="none"/>',
  bow: '<path fill="#dfac60" d="M5 27Q27 27 26 5L21 8Q21 20 7 21Z"/><path d="M5 27L26 4M3 5L20 19M3 11V4H10" fill="none" stroke="#fff3c3"/>',
  camp: '<path d="M4 5L16 3 28 6 26 20 16 29 5 20Z" fill="#3573cd"/><path d="M16 7V23M8 13H24" stroke="#fff0b9" stroke-width="4"/>',
  magic:
    '<path d="M16 2L27 15 16 30 5 15Z" fill="#a576ff"/><path d="M16 7L22 15 16 24 10 15Z" fill="#71fff3" stroke="none"/>',
  mortar:
    '<circle cx="14" cy="19" r="10" fill="#6a7284"/><path d="M18 10L21 6M9 18L12 14" stroke="#fff5d6"/><path fill="#ffbb36" stroke="#f5761f" d="M24 1L25 5 30 6 26 9 28 14 23 10 19 12 20 7 17 4 22 5Z"/>',
  sell: '<path fill="#edaf39" d="M14 10L9 4H23L19 10Q37 29 16 28Q-4 29 14 10Z"/><path d="M10 10H22M16 15V23M12 19H20" stroke="#885020"/>',
  rally: '<path d="M7 29V3" stroke="#ffdf72" stroke-width="4"/><path d="M8 4L29 11 8 19Z" fill="#579eff"/>',
  confirm: '<path d="M4 16L13 25 28 7" fill="none" stroke="#fffbd7" stroke-width="5"/>',
}
const colors = {
  upgrade: '#d49630',
  a: '#139b78',
  b: '#c36339',
  bow: '#70b85d',
  camp: '#4f94f7',
  magic: '#ad74e7',
  mortar: '#9e90a0',
  sell: '#dd8b22',
  rally: '#3376cc',
}
type Action = TowerKind | Upgrade | 'sell' | 'rally'

const ring = document.querySelector<HTMLElement>('#ring')!
const cancel = document.querySelector<HTMLButtonElement>('#cancel')!
const info = document.querySelector('output')!

function explain(title: string, detail: string) {
  const name = document.createElement('strong')
  name.textContent = title
  info.replaceChildren(name, detail)
}

export class Menu {
  active = -1
  preview: Form | null = null
  aim: Targeting | null = null
  cursor: Point | null = null
  get inspecting() {
    return !cancel.hidden
  }
  private pending: Action | null = null
  private previousGold = -1
  private compact = false
  private waiting = false
  get rally() {
    return this.aim === 'rally'
  }
  arm(game: Battle, power: Power) {
    const same = this.aim === power
    this.close()
    if (same) return 'ui.cancel' as const
    const meta = powers[power]
    const name = power === 'move' ? game.hero.spec.name : meta.name
    if (!canAim(game, power)) {
      const remaining = Math.ceil(game.hero.remaining(power))
      explain(
        name,
        restricted(game.mission.mode, power)
          ? '钢铁挑战禁用全局法术'
          : game.hero.hp <= 0 && power !== 'rain' && power !== 'aid'
            ? game.hero.spec.name + '正在复苏'
            : remaining
            ? '冷却 ' + remaining + ' 秒'
            : '迎战后可用',
      )
      cancel.hidden = false
      return 'ui.deny' as const
    }
    this.aim = power
    this.cursor =
      selfCentered(power) ? game.hero.pos : power === 'slash' ? game.hero.look : game.hero.destination
    cancel.hidden = false
    this.waiting = waitingForEnemy(game, power)
    explain(name, this.waiting ? '敌军尚未入场，暂不可释放' : meta.hint)
    return 'ui.click' as const
  }
  aimAt(game: Battle, p: Point) {
    if (!this.aim) return false
    const site = game.field.sites[this.active]
    if (this.aim === 'rally') {
      if (!site || !game.moveRally(site.id, p)) {
        explain('集结点无效', '重新点选蓝圈内道路')
        return false
      }
    } else if (waitingForEnemy(game, this.aim)) {
      // Keep the cancel button and feedback, never queue a future cast.
      return false
    } else if (!game.cast(this.aim, p)) {
      if (this.aim === 'starfall' || this.aim === 'roots' || this.aim === 'quake') {
        explain(powers[this.aim].name, '范围内没有有效目标')
        return false
      }
      this.close()
      return false
    }
    this.close()
    return true
  }
  private collectObstacles(): Rect[] {
    const obstacles: Rect[] = []
    for (const sel of [
      'header',
      '#speed',
      '#fullscreen-btn',
      '#audio-toggle',
      '#pause',
      // The output normally hides both via visibility, not the hidden attribute.
      '#incoming',
      '#incoming-pill',
      'output',
      '#pwa-update-banner',
    ]) {
      const el = document.querySelector<HTMLElement>(sel)
      if (!el) continue
      const visible =
        typeof el.checkVisibility === 'function'
          ? el.checkVisibility({ visibilityProperty: true })
          : !el.hidden && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden'
      if (!visible) continue
      const r = el.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) continue
      const pad = el.tagName === 'BUTTON' ? 2 : 0
      obstacles.push({
        left: r.left - pad,
        top: r.top - pad,
        right: r.right + pad,
        bottom: r.bottom + pad,
      })
    }
    return obstacles
  }

  private collectSlots(compact: boolean): RingButtonSlot[] {
    const buttons = [...ring.querySelectorAll<HTMLButtonElement>('button[data-action]')]
    const hasBranch = buttons.some((b) => b.dataset.action === 'a')
    return buttons.map((b) => {
      const action = b.dataset.action
      let leftPct = parseFloat(b.style.left) || 50
      let topPct = parseFloat(b.style.top) || 50
      if (compact && action === 'sell') {
        leftPct = -3
        topPct = 67
      } else if ((compact || hasBranch) && action === 'rally') {
        topPct = 67
      }
      return { leftPct, topPct, hasPriceTag: true }
    })
  }

  position(view: View, game: Battle) {
    const site = game.field.sites[this.active]
    if (!site) return
    const center = view.screen(site)
    const { safe } = view
    this.compact = safe.height < 430 || center.y > safe.bottom - 160
    const placed = ringMenuLayout(view, center, {
      compact: this.compact,
      slots: this.collectSlots(this.compact),
      obstacles: this.collectObstacles(),
    })
    ring.style.left = placed.x + 'px'
    ring.style.top = placed.y + 'px'
    ring.classList.toggle('compact', this.compact)
    const dx = center.x - placed.x,
      dy = center.y - placed.y
    ring.style.setProperty('--anchor', Math.hypot(dx, dy) + 'px')
    ring.style.setProperty('--bearing', Math.atan2(dy, dx) + 'rad')
  }

  select(game: Battle, view: View, index: number) {
    this.aim = this.cursor = null
    this.active = index
    this.pending = this.preview = null
    this.previousGold = -1
    cancel.hidden = true
    ring.hidden = index < 0
    ring.replaceChildren()
    info.replaceChildren()
    const site = game.field.sites[index]
    if (!site) return
    ring.setAttribute('aria-label', site.name + '塔位')
    const tower = game.built.get(site.id)
    if (tower) {
      const def = tower.form
      explain(
        def.name + ' · ' + def.level + '级',
        def.detail + ' · 攻 ' + def.damage + ' / ' + def.interval + '秒',
      )
      if (game.upgradeOffer(tower, 'a')) {
        this.button(game, 'a', -1, -1)
        this.button(game, 'b', 1, -1)
      } else if (game.upgradeOffer(tower, 'upgrade')) this.button(game, 'upgrade', 0, -1)
      this.button(game, 'sell', 0, 1)
      if (tower.kind === 'camp') this.button(game, 'rally', 1, 0)
    } else {
      explain(site.name, '选择塔系，再点一次确认建造')
      towerKinds.forEach((kind, i) => {
        if (game.mission.towers.includes(kind)) this.button(game, kind, i % 2 ? 1 : -1, i < 2 ? -1 : 1)
      })
    }
    const close = document.createElement('button')
    close.className = 'close'
    close.setAttribute('aria-label', '关闭菜单')
    close.textContent = '×'
    close.onclick = () => this.close()
    ring.append(close)
    this.refresh(game)
    this.position(view, game)
  }

  close() {
    this.waiting = false
    this.aim = this.cursor = null
    this.active = -1
    this.pending = this.preview = null
    cancel.hidden = true
    ring.hidden = true
    info.replaceChildren()
    ring.replaceChildren()
  }

  private button(game: Battle, action: Action, x: number, y: number) {
    const el = document.createElement('button')
    const radius = x && y ? 38.5 : 53
    el.style.left = 50 + x * radius + '%'
    el.style.top = 50 + y * radius + '%'
    el.style.setProperty('--color', colors[action])
    el.dataset.action = action
    const key =
      action === 'upgrade'
        ? 'U'
        : action === 'a'
          ? 'A'
          : action === 'b'
            ? 'B'
            : action === 'sell'
              ? 'S'
              : action === 'rally'
                ? 'R'
                : String(towerKinds.indexOf(action) + 1)
    el.dataset.key = key
    el.onclick = () => this.choose(game, action)
    ring.append(el)
  }

  choose(game: Battle, action: Action) {
    const site = game.field.sites[this.active]
    if (!site) return
    const tower = game.built.get(site.id)
    if (action === 'rally') {
      if (tower?.kind !== 'camp') return
      this.preview = this.pending = null
      this.aim = 'rally'
      this.cursor = tower.rally
      ring.hidden = true
      cancel.hidden = false
      explain('集结令', '点选蓝圈内的道路')
      return
    }
    if (action === 'sell') {
      if (!tower) return
      if (this.pending === 'sell') {
        game.sell(site.id)
        this.close()
        return
      }
      this.preview = null
      explain('出售' + tower.form.name, '再次确认，返还 ' + refund(tower) + ' 金币')
      this.pending = 'sell'
    } else {
      const spec = this.offer(game, action)
      if (!spec) return
      this.preview = spec
      if (spec.cost > game.gold) {
        this.pending = null
        explain(spec.name, spec.detail + ' · 还差 ' + (spec.cost - game.gold) + ' 金币')
      } else if (this.pending === action) {
        if (action === 'upgrade' || action === 'a' || action === 'b') game.upgrade(site.id, action)
        else game.build(site.id, action)
        this.close()
        return
      } else {
        explain(spec.name + ' · ' + spec.cost, spec.detail + '，再点确认')
        this.pending = action
      }
    }
    this.previousGold = -1
    this.refresh(game)
  }

  private offer(game: Battle, action: Action) {
    const tower = game.built.get(game.field.sites[this.active]!.id)
    if (action === 'sell' || action === 'rally') return
    if (action === 'a' || action === 'b' || action === 'upgrade') return tower && game.upgradeOffer(tower, action)
    if (!tower && game.mission.towers.includes(action)) return game.towerForm(forms[action][0]!)
  }

  refresh(game: Battle) {
    if (this.aim && this.aim !== 'rally' && !canAim(game, this.aim)) this.close()
    if (this.waiting && this.aim && this.aim !== 'rally' && !game.awaitingFirstEnemy) {
      this.waiting = false
      const meta = powers[this.aim]
      explain(meta.name, meta.hint)
    }
    if (this.active < 0 || this.previousGold === game.gold) return
    this.previousGold = game.gold
    const site = game.field.sites[this.active]!
    const tower = game.built.get(site.id)
    if (this.preview && !this.pending && !this.aim) {
      const spec = this.preview
      explain(
        spec.name,
        spec.cost > game.gold
          ? spec.detail + ' · 还差 ' + (spec.cost - game.gold) + ' 金币'
          : '金币已足，点选后再次确认',
      )
    }
    for (const button of ring.querySelectorAll<HTMLButtonElement>('button[data-action]')) {
      const action = button.dataset.action as Action
      const spec = this.offer(game, action)
      const label = spec
        ? spec.name + ' ' + spec.cost
        : action === 'sell'
          ? '出售 +' + refund(tower!)
          : '集结'
      const unavailable = !!spec && game.gold < spec.cost
      const confirm = this.pending === action
      button.setAttribute('aria-label', (confirm ? '确认' : '') + label)
      button.setAttribute('aria-disabled', String(unavailable))
      button.classList.toggle('confirm', confirm)
      button.innerHTML =
        '<svg aria-hidden="true" viewBox="0 0 32 32">' +
        icons[confirm ? 'confirm' : action] +
        '</svg><small>' +
        (confirm ? '确认' : spec ? spec.cost : label) +
        '</small>'
    }
  }
}
