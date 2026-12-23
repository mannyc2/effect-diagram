/**
 * What `Png.layerWasmPool`'s workers speak (`effect/rpc` over `effect/workers`): one `Setup` as each worker's initial
 * message (`RpcWorker.InitialMessage`), then a `Render` request per frame, answered with the frame or a `PngError`.
 * A worker's protocol is structured clone, each schema's JSON codec only collecting what a message hands over
 * (`Transferable.schema`): the bytes pass as they are, never as text.
 *
 * Nothing a caller still holds is handed over: a buffer goes only when it is the whole of its `ArrayBuffer` (a transfer
 * takes the buffer behind the bytes, and with it whatever else lives there), and a frame's own pictures are copied.
 */
import * as Rpc from "effect/rpc/Rpc"
import * as RpcGroup from "effect/rpc/RpcGroup"
import * as Schema from "effect/Schema"
import * as Transferable from "effect/workers/Transferable"
import { PngError } from "./rasterizer.ts"

/** The buffer behind some bytes, when they are the whole of it. */
export const wholeBuffer = (bytes: Uint8Array): ReadonlyArray<ArrayBuffer> =>
  bytes.buffer instanceof ArrayBuffer && bytes.byteLength === bytes.buffer.byteLength ? [bytes.buffer] : []

/** Bytes handed over without a copy when they are the whole of their buffer, else copied. */
const Handed = /*#__PURE__*/ Transferable.schema(Schema.Uint8Array, wholeBuffer)

/** Bytes copied into the message: the caller keeps its own. */
const Copied = /*#__PURE__*/ Transferable.schema(Schema.Uint8Array, () => [])

/** Pictures by address, as a message carries them. */
const Images = /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Tuple([Schema.String, Copied]))

/**
 * A worker's setup, sent once as it starts: resvg's compiled WASM (cloned: a module crosses threads as it is), the
 * fonts and the pictures every frame may draw (each worker's own copies, handed over), the scale and the format.
 */
export const Setup = /*#__PURE__*/ Schema.Struct({
  wasm: /*#__PURE__*/ Transferable.schema(/*#__PURE__*/ Schema.instanceOf(WebAssembly.Module), () => []),
  fonts: /*#__PURE__*/ Schema.Array(Handed),
  images: /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Tuple([Schema.String, Handed])),
  scale: Schema.Finite,
  format: /*#__PURE__*/ Schema.Literals(["rgba", "png"])
})
export type Setup = typeof Setup.Type

/** A frame as a worker draws it: its bytes, handed back without a copy, and its size. */
export const Frame = /*#__PURE__*/ Schema.Struct({
  data: Handed,
  width: Schema.Finite,
  height: Schema.Finite,
  /** Whether `data` is the buffer handed over for it, refilled. */
  filled: /*#__PURE__*/ Schema.optional(Schema.Boolean)
})

/** The pool's requests: a frame's SVG, the pictures it alone draws and the buffer it hands over to be filled. */
export const RenderRpc = /*#__PURE__*/ RpcGroup.make(
  /*#__PURE__*/ Rpc.make("Render", {
    payload: {
      svg: Schema.String,
      /** Pictures for this frame alone, beside the setup's. */
      images: /*#__PURE__*/ Schema.optional(Images),
      /** A buffer for the frame's raw pixels, when it is exactly their size: filled and handed back. */
      target: /*#__PURE__*/ Schema.optional(Handed)
    },
    success: Frame,
    error: PngError
  })
)
export type RenderRpc = RpcGroup.Rpcs<typeof RenderRpc>
