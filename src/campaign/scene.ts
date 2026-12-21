export type Screen = 'splash' | 'intro' | 'title' | 'map' | 'battle'
export type Layer = 'map' | 'fullscreen' | 'pause' | 'result' | 'briefing' | 'achievements' | 'bestiary' | 'skills'
export class Scenes {
  private base: Screen = 'battle'
  private layers: Layer[] = []
  get screen(): Screen {
    return this.layers.includes('map') ? 'map' : this.base
  }
  get baseScreen(): Screen {
    return this.base
  }
  get top() {
    return this.layers.at(-1)
  }
  get fighting() {
    return this.screen === 'battle' && !this.top
  }
  open(layer: Layer) {
    if (this.top !== layer) this.layers.push(layer)
  }
  back() {
    // A result is terminal. Only a deliberate new deployment can leave it for battle.
    if (this.top !== 'result') this.layers.pop()
  }
  enter(screen: Screen) {
    this.base = screen
    this.layers = []
  }
}
