export type DecodedImage = {
  width: number
  height: number
  pixels: Uint8Array
}

export type InspectFullBleedOptions = {
  width: number
  height: number
  insets?: { top?: number; right?: number; bottom?: number; left?: number }
  scene: 'intro' | 'title' | 'atlas' | 'battle'
  label: string
  hudBoxes?: readonly { left: number; top: number; right: number; bottom: number }[]
}

export function decodePng(buf: Buffer | Uint8Array): DecodedImage

export function inspectFullBleedImage(
  pngBuf: Buffer | Uint8Array | DecodedImage,
  options: InspectFullBleedOptions,
): {
  outermost: Record<string, { exactColors: number; fallbackRatio: number }>
  bands: Record<string, { exactColors: number; fallbackRatio: number }>
  interior: { uniqueBins: number; lumaStd: number }
  safeStrips: Record<
    string,
    { fallbackRatio: number; uniqueBins: number; seamMeanDelta: number; seamSamples: number }
  >
}
