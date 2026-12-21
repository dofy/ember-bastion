import { sites, type View } from './world.ts'
import { Battle, refund } from './battle/game.ts'
import { towers, towerKinds, type TowerKind } from './battle/roster.ts'

const icons = {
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
  bow: '#70b85d',
  camp: '#4f94f7',
  magic: '#ad74e7',
  mortar: '#9e90a0',
  sell: '#dd8b22',
  rally: '#3376cc',
}
type Action = TowerKind | 'sell' | 'rally'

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
  preview: TowerKind | null = null
  private pending: Action | null = null
  private previousGold = -1
  get rally() {
    return this.pending === 'rally'
  }

  position(view: View) {
    const site = sites[this.active]
    if (!site) return
    const center = view.screen(site)
    const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))
    // Leave room for the right-hand rally flag and the price below Sell.
    ring.style.left = clamp(center.x, 88, view.width - 104) + 'px'
    ring.style.top = clamp(center.y, 96, view.height - 168) + 'px'
  }

  select(game: Battle, view: View, index: number) {
    this.active = index
    this.pending = this.preview = null
    this.previousGold = -1
    cancel.hidden = true
    ring.hidden = index < 0
    ring.replaceChildren()
    info.replaceChildren()
    const site = sites[index]
    if (!site) return
    this.position(view)
    ring.setAttribute('aria-label', site.name + '塔位')
    const tower = game.built.get(site.id)
    if (tower) {
      const def = towers[tower.kind]
      explain(site.name + ' · ' + def.name, def.detail)
      this.button(game, 'sell', 0, 1)
      if (tower.kind === 'camp') this.button(game, 'rally', 1, 0)
    } else {
      explain(site.name, '选择塔系，再点一次确认建造')
      towerKinds.forEach((kind, i) => this.button(game, kind, i % 2 ? 1 : -1, i < 2 ? -1 : 1))
    }
    const close = document.createElement('button')
    close.className = 'close'
    close.setAttribute('aria-label', '关闭菜单')
    close.textContent = '×'
    close.onclick = () => this.close()
    ring.append(close)
    this.refresh(game)
  }

  close() {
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
    const key = action === 'sell' ? 'S' : action === 'rally' ? 'R' : String(towerKinds.indexOf(action) + 1)
    el.dataset.key = key
    el.onclick = () => this.choose(game, action)
    ring.append(el)
  }

  choose(game: Battle, action: Action) {
    const site = sites[this.active]
    if (!site) return
    const tower = game.built.get(site.id)
    if (action === 'rally') {
      if (tower?.kind !== 'camp') return
      this.pending = 'rally'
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
      explain('出售' + towers[tower.kind].name, '再次确认，返还 ' + refund(tower.kind) + ' 金币')
      this.pending = 'sell'
    } else {
      if (tower) return
      const spec = towers[action]
      this.preview = action
      if (spec.cost > game.gold) {
        this.pending = null
        explain(spec.name, '还差 ' + (spec.cost - game.gold) + ' 金币')
      } else if (this.pending === action) {
        game.build(site.id, action)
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

  refresh(game: Battle) {
    if (this.active < 0 || this.previousGold === game.gold) return
    this.previousGold = game.gold
    const site = sites[this.active]!
    const tower = game.built.get(site.id)
    if (!tower && this.preview && !this.pending) {
      const spec = towers[this.preview]
      explain(
        spec.name,
        spec.cost > game.gold ? '还差 ' + (spec.cost - game.gold) + ' 金币' : '金币已足，点选后确认建造',
      )
    }
    for (const button of ring.querySelectorAll<HTMLButtonElement>('button[data-action]')) {
      const action = button.dataset.action as Action
      const spec = action === 'sell' || action === 'rally' ? null : towers[action]
      const label = spec
        ? spec.role + ' ' + spec.cost
        : action === 'sell'
          ? '出售 +' + refund(tower!.kind)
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
