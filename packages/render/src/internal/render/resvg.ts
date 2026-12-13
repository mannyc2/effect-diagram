/**
 * One frame through resvg, for every rasterizer that draws many (`Png`'s sessions: in WASM, natively, and in a pool's
 * workers): the SVG read with the session's fonts at its scale, each picture handed over by the address the SVG names
 * it by, drawn, and returned as straight-alpha RGBA or as PNG. Plain: a worker runs it with no Effect runtime.
 */

/** The family the default face's files carry, and what every generic family resolves to. */
export const FACE = "Geist ED"

/**
 * The reserved address of the `n`th picture a rasterizer is handed beside the SVG: a domain that never resolves (RFC
 * 2606), so nothing fetches it.
 */
export const pictureAt = (n: number): string => `https://effect-diagram.invalid/${n}`

/** The reserved address of the `n`th sprite `Frames` draws, pastes and hands back to the session beside a frame. */
export const layerAt = (n: number): string => `https://effect-diagram.invalid/layer-${n}`

/** A parsed SVG as both resvgs give it: WASM's is freed by hand, the native one by the garbage collector. */
export interface Tree {
  readonly width: number
  readonly height: number
  readonly imagesToResolve: () => ReadonlyArray<unknown>
  readonly resolveImage: (href: string, bytes: Uint8Array) => void
  readonly render: () => Drawn
  readonly free?: (() => void) | undefined
}

/** What resvg drew: premultiplied RGBA pixels, or PNG bytes. */
export interface Drawn {
  readonly width: number
  readonly height: number
  readonly pixels: Uint8Array
  readonly asPng: () => Uint8Array
  readonly free?: (() => void) | undefined
}

/** How a session draws each frame: the pictures it hands over and what it returns. */
export interface Setup {
  readonly format: "rgba" | "png"
  readonly images: ReadonlyMap<string, Uint8Array>
}

/** A frame as drawn: its bytes in the session's format and its size in device pixels. */
export interface Frame {
  readonly data: Uint8Array
  readonly width: number
  readonly height: number
  /** Whether `data` is the buffer handed over for it, refilled. */
  readonly filled?: boolean | undefined
}

/**
 * resvg's premultiplied pixels made straight, in place: each colour divided by its pixel's alpha, as `rgba` means for
 * PNG, a canvas's `ImageData` and ffmpeg. Opaque and empty pixels are left as they are.
 */
export const straight = (px: Uint8Array): Uint8Array => {
  // pattern-exception: PAT-04 — a per-pixel loop over millions of bytes a frame (no Effect form: typed-array math)
  for (let i = 3; i < px.length; i += 4) {
    const a = px[i] ?? 255
    if (a === 255 || a === 0) continue
    const k = 255 / a
    px[i - 3] = Math.min(255, Math.round((px[i - 3] ?? 0) * k))
    px[i - 2] = Math.min(255, Math.round((px[i - 2] ?? 0) * k))
    px[i - 1] = Math.min(255, Math.round((px[i - 1] ?? 0) * k))
  }
  return px
}

/**
 * One frame: `parse` reads the SVG with the session's fonts and scale; its pictures handed over, the session's and
 * `extra`, this frame's alone; drawn and freed. Raw pixels go into `target` when it is exactly their size (resvg
 * hands its pixels out as a fresh copy, so the caller's buffer is filled from it and the copy dropped).
 */
export const drawFrame = (
  parse: (svg: string) => Tree,
  setup: Setup,
  svg: string,
  extra?: ReadonlyMap<string, Uint8Array>,
  target?: Uint8Array
): Frame => {
  const tree = parse(svg)
  try {
    if (setup.images.size > 0 || (extra !== undefined && extra.size > 0)) {
      for (const href of tree.imagesToResolve()) {
        if (typeof href !== "string") continue
        const bytes = setup.images.get(href) ?? extra?.get(href)
        if (bytes !== undefined) tree.resolveImage(href, bytes)
      }
    }
    const drawn = tree.render()
    try {
      if (setup.format === "png") return { data: drawn.asPng(), width: drawn.width, height: drawn.height }
      const pixels = drawn.pixels
      const into = target !== undefined && target.length === pixels.length ? target : undefined
      if (into !== undefined) into.set(pixels)
      return { data: straight(into ?? pixels), width: drawn.width, height: drawn.height, filled: into !== undefined }
    } finally {
      drawn.free?.()
    }
  } finally {
    tree.free?.()
  }
}
