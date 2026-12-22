import { forms } from '../battle/growth.ts'
import { balance, bonus, powerBase, prices, talentIds, tracks, type Talent } from './talents.ts'
import { saveKey, type CampaignStore } from '../save/campaign.ts'
import './dial.css'

const glyphs = {
  bow: '<path d="M6 32Q29 34 33 7L26 13Q21 24 11 26Z" fill="#bced76"/><path d="M5 6 27 28M6 14V6H14M7 30 30 8" stroke="#fff7d3" fill="none"/>',
  camp: '<path d="M5 8 20 3 35 8 33 25 20 37 7 25Z" fill="#5099e7"/><path d="M20 9V29M11 17H29" stroke="#fff0bb" stroke-width="5"/>',
  magic: '<path d="M20 2 35 19 20 38 5 19Z" fill="#bb7fff"/><path d="M20 8 28 19 20 28 12 19Z" stroke="#edccff" fill="#84fff9"/>',
  mortar: '<circle cx="17" cy="23" r="13" fill="#8390b9"/><path d="M10 19Q11 16 15 16M23 11 29 6" stroke="#fffacb"/><path d="M30 1 32 5 38 5 34 10 35 15 30 12 24 15 26 9 23 5 28 5Z" fill="#ffbd54"/>',
  rain: '<path d="M36 3Q29 7 15 10L20 13Q3 12 4 26C4 39 25 41 29 25L32 27Z" fill="#fb6b36"/><path d="M26 16Q9 19 11 28Q19 39 26 16" fill="#fff397" stroke="none"/>',
  aid: '<path d="M9 33V13Q18 5 29 13V33L23 29V22H15V29Z" fill="#fbca75"/><path d="M4 21C5 1 33 1 35 21L20 18Z" fill="#9ce2c1"/><path d="M20 3V16" stroke="#ffe78d" stroke-width="4"/>',
}

const rose = `<svg class="rose" viewBox="-100 -100 200 200" aria-hidden="true">
 <circle r="91" fill="#143759" stroke="#8c6238" stroke-width="4"/>
 <circle r="91" stroke="#f3ca71"/><circle r="86" stroke-dasharray="1 3.5" stroke-width="4"/>
 <circle r="73"/><circle r="56" stroke-dasharray="2 3"/>
 <path d="M0-73 63 36H-63ZM0 73 63-36H-63Z" stroke="#5391ac"/>
 <circle r="34" fill="#102b42"/><circle r="30"/>
 <path d="M0-41 7-12 28-17 14 0 28 17 7 12 0 41-7 12-28 17-14 0-28-17-7-12Z" fill="#cd8a32"/>
 <path d="M0-39 0 0 7-12ZM28 17 0 0 14 0ZM-28 17 0 0-7 12ZM0 39 0 0 7 12ZM-28-17 0 0-14 0ZM28-17 0 0 7-12Z" fill="#ffeab1"/>
 <circle r="9" fill="#144352"/><circle r="5" fill="#74edda"/>
</svg>`

const behavior: Partial<Record<Talent, string>> = {
  bow: '优先守住原射程，外圈伺机补射',
}

function values(id: Talent, rank: number) {
  const bases = id === 'rain' || id === 'aid'
    ? [powerBase[id]]
    : forms[id].map((f) => id === 'bow' ? f.range : id === 'camp' ? f.hp : f.damage)
  const amount = (base: number, n: number) => base + bonus({ [id]: n }, id, base)
  const labels = bases.length === 1 ? ['实值'] : ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ A', 'Ⅳ B']
  const preview = rank < prices.length
  const column = (label: string, current: string, next: string) =>
    '<span><small>' + label + '</small><b>' + current + '</b>' + (preview ? '<em>' + next + '</em>' : '') + '</span>'
  return column('阶位', '当前', '升级') + bases.map((base, i) =>
    column(labels[i]!, String(amount(base, rank)), String(amount(base, rank + 1)))).join('')
}

export function mountTalents(store: CampaignStore, close: () => void) {
  const panel = document.getElementById('talents')!
  const dial = document.getElementById('constellation')!
  const buy = panel.querySelector<HTMLButtonElement>('#talent-buy')!
  const reset = panel.querySelector<HTMLButtonElement>('#talent-reset')!
  const exit = panel.querySelector<HTMLButtonElement>('#talent-back')!
  const notice = document.getElementById('talent-notice')!
  let selected: Talent = 'bow'
  let revision = 0
  let resetting = false
  let armed = true
  let busy = false
  dial.innerHTML = rose
  const nodes = talentIds.map((id, i) => {
    const el = document.createElement('button')
    el.dataset.talent = id
    const angle = i * Math.PI / 3
    el.style.left = 50 + 36 * Math.sin(angle) + '%'
    el.style.top = 50 - 36 * Math.cos(angle) + '%'
    el.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true">' + glyphs[id] + '</svg><span></span>'
    el.onclick = () => {
      if (busy) return
      selected = id
      resetting = false
      armed = true
      render()
      if (buy.getAttribute('aria-disabled') === 'false') buy.focus({ preventScroll: true })
    }
    dial.append(el)
    return el
  })

  function render(message = '') {
    const save = store.data
    revision = save.talentRevision
    const { total, spent, free } = balance(save)
    const rank = save.talents[selected] ?? 0
    const price = prices[rank]
    const track = tracks[selected]
    document.getElementById('talent-stars')!.textContent = '可用 ★ ' + free + '　已投 ' + spent + ' / ' + total
    nodes.forEach((el, i) => {
      const id = talentIds[i]!
      const n = save.talents[id] ?? 0
      el.setAttribute('aria-pressed', String(!resetting && selected === id))
      el.setAttribute('aria-label', tracks[id].title + '，' + tracks[id].target + '，' + n + ' 级')
      el.querySelector('span')!.textContent = '★'.repeat(n) + '☆'.repeat(prices.length - n)
    })
    const amount = rank * track.percent
    document.getElementById('talent-values')!.innerHTML = resetting ? '' : values(selected, rank)
    const note = resetting ? '' : behavior[selected] ?? ''
    const behaviorEl = document.getElementById('talent-behavior')!
    behaviorEl.textContent = note
    behaviorEl.hidden = !note
    document.getElementById('talent-name')!.textContent = resetting ? '重置所有天赋？' : track.title + ' · ' + rank + ' 级'
    document.getElementById('talent-bonus')!.textContent = resetting
      ? '返还全部 ' + spent + ' 星，保留关卡星级'
      : track.target + ' +' + amount + '%' + (price ? ' → +' + (amount + track.percent) + '%' : '')
    if (message) notice.textContent = message
    else if (resetting) notice.textContent = '确认后立即重置'
    else if (!price) notice.textContent = '此天赋已满级'
    else if (free < price) notice.textContent = '还差 ' + (price - free) + ' 星，提升战役星级可获得'
    else notice.textContent = '选择星徽，投入主线星星'
    buy.textContent = resetting ? '确认洗点' : price ? '升级 ★ ' + price : '已满级'
    buy.setAttribute('aria-disabled', String(busy || (!resetting && (!armed || !price || price > free))))
    reset.textContent = resetting ? '取消' : '洗点'
    reset.setAttribute('aria-disabled', String(busy || !spent))
    document.getElementById('talent-rule')!.textContent = store.status === 'session'
      ? '本地存储不可用，变更仅在本页保留'
      : '出战或重开时生效，挑战禁用项除外'
  }
  function back() {
    if (busy) return
    if (resetting) {
      resetting = false
      render()
      reset.focus()
      return
    }
    panel.hidden = true
    close()
  }
  exit.onclick = back
  reset.onclick = () => {
    if (reset.getAttribute('aria-disabled') === 'true') return
    resetting = !resetting
    render()
  }
  buy.onclick = async () => {
    if (buy.getAttribute('aria-disabled') === 'true' || busy) return
    const action = resetting ? 'reset' : selected
    busy = true
    buy.setAttribute('aria-disabled', 'true')
    reset.setAttribute('aria-disabled', 'true')
    try {
      const result = await store.changeTalents(action, revision)
      const wasReset = action === 'reset'
      resetting = false
      armed = result === 'ok' && !wasReset
      busy = false
      let message = '星盘已变化，请重新选择星徽'
      if (result === 'ok') {
        if (wasReset) {
          message = '星星已全部返还，请选择星徽'
        } else {
          const nextRank = store.data.talents[selected] ?? 0
          const nextPrice = prices[nextRank]
          const { free } = balance(store.data)
          if (!nextPrice) message = '升级成功，此天赋已满级'
          else if (nextPrice > free) message = '升级成功，剩余星数不足下级'
          else message = '升级成功，可继续升级或切换星徽'
        }
      }
      render(message)
      if (panel.closest('dialog')?.open) {
        if (buy.getAttribute('aria-disabled') === 'false') {
          buy.focus({ preventScroll: true })
        } else {
          nodes[talentIds.indexOf(selected)]!.focus({ preventScroll: true })
        }
      }
    } catch {
      busy = false
      render('无法保存，请稍后重试')
    }
  }
  panel.addEventListener('keydown', (event) => {
    if (event.repeat && ['Enter', ' ', 'Escape'].includes(event.key)) event.preventDefault()
  })
  // Only consume Escape on this layer. The underlying map keeps its native dialog behavior.
  panel.closest('dialog')!.addEventListener('keydown', (event) => {
    if (!panel.hidden && event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault()
      back()
    }
  })
  window.addEventListener('storage', (event) => {
    if (event.key !== saveKey && event.key !== null) return
    store.refresh()
    if (panel.hidden || busy) return
    resetting = false
    armed = false
    render('别处的进度已同步，请重新选择星徽')
  })
  return {
    panel,
    back,
    show() {
      store.refresh()
      resetting = false
      armed = true
      panel.hidden = false
      render()
      nodes[talentIds.indexOf(selected)]!.focus({ preventScroll: true })
    },
    refresh() {
      if (panel.hidden || busy) return
      store.refresh()
      render()
    },
  }
}
