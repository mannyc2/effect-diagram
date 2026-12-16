/**
 * A worker of `Png.layerWasmPool`. `run` answers its pool: one `Setup` (resvg's compiled WASM, the fonts, the
 * pictures, the scale and the format), then a frame per `Render` with any pictures that frame alone draws, its bytes
 * handed back without a copy: into the buffer the pool handed over with it when there is one (the pool's buffers go
 * back and forth, so the frames of a video reuse them). The pool starts a worker from a one-line module that imports
 * this one and calls `run` (a host's thread hands it its port), so importing it does nothing. Plain: a worker carries
 * no Effect runtime.
 */
import { drawFrame, FACE } from "./resvg.ts"
import type { Frame, Tree } from "./resvg.ts"

/** What the pool asks: to set up once, then to draw a frame. */
export type Request =
  | {
    readonly _tag: "Setup"
    readonly wasm: WebAssembly.Module
    readonly fonts: ReadonlyArray<Uint8Array>
    readonly images: ReadonlyArray<readonly [string, Uint8Array]>
    readonly scale: number
    readonly format: "rgba" | "png"
  }
  | {
    readonly _tag: "Render"
    readonly svg: string
    /** Pictures for this frame alone, beside the setup's. */
    readonly images?: ReadonlyArray<readonly [string, Uint8Array]> | undefined
    /** A buffer handed over for the frame's raw pixels, when it is exactly their size: filled and handed back. */
    readonly target?: Uint8Array | undefined
  }

/** What a worker answers: it is set up, a frame, or why it failed. */
export type Reply =
  | { readonly _tag: "Ready" }
  | ({ readonly _tag: "Done" } & Frame)
  | { readonly _tag: "Failed"; readonly reason: string }

// A worker's global scope speaks as a port does: messages in, messages (and their transfers) out.
declare const self: MessagePort

const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Answers the pool until it is terminated, on `port` (a host's thread's: Node's `parentPort`) or its global scope. */
export const run = (port?: MessagePort): void => {
  const io = port ?? self
  let draw:
    | ((svg: string, extra: ReadonlyMap<string, Uint8Array> | undefined, target: Uint8Array | undefined) => Frame)
    | undefined
  const reply = (r: Reply, transfer: Array<Transferable> = []): void => io.postMessage(r, transfer)
  const setUp = (m: Extract<Request, { readonly _tag: "Setup" }>) =>
    import("@resvg/resvg-wasm").then((resvg) =>
      resvg.initWasm(m.wasm).then(() => {
        const setup = { format: m.format, images: new Map(m.images) }
        const font = {
          fontBuffers: [...m.fonts],
          defaultFontFamily: FACE,
          sansSerifFamily: FACE,
          monospaceFamily: FACE
        }
        const parse = (svg: string): Tree => new resvg.Resvg(svg, { fitTo: { mode: "zoom", value: m.scale }, font })
        draw = (svg, extra, target) => drawFrame(parse, setup, svg, extra, target)
        reply({ _tag: "Ready" })
      })
    ).catch((e: unknown) => reply({ _tag: "Failed", reason: reasonOf(e) }))
  io.addEventListener("message", (event: MessageEvent<Request>) => {
    const m = event.data
    if (m._tag === "Setup") return void setUp(m)
    if (draw === undefined) return reply({ _tag: "Failed", reason: "the worker was asked to draw before its setup" })
    try {
      const frame = draw(m.svg, m.images === undefined ? undefined : new Map(m.images), m.target)
      reply({ _tag: "Done", ...frame }, frame.data.buffer instanceof ArrayBuffer ? [frame.data.buffer] : [])
    } catch (e) {
      reply({ _tag: "Failed", reason: reasonOf(e) })
    }
  })
}
