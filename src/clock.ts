export const step = 1 / 60

export class Clock {
  private last: number | undefined
  private remainder = 0

  reset() {
    this.last = undefined
    this.remainder = 0
  }

  advance(nowMs: number, tick: (seconds: number) => void) {
    const elapsed = (nowMs - (this.last ?? nowMs)) / 1000
    this.last = nowMs
    this.remainder += Math.max(0, Math.min(elapsed, 0.1))
    while (this.remainder + 1e-10 >= step) {
      tick(step)
      this.remainder -= step
    }
    return Math.max(0, this.remainder / step)
  }
}
