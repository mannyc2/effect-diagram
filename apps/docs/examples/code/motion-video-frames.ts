// Frames for a video. A score over one drawing, its commits and branches revealed in reading order, on a canvas of
// the video's size that a camera fits the drawing into. `Motion.frames` at 30 fps, unpaced, gives every frame as
// fast as it is pulled, and each frame is a scene a PNG writer (or an encoder) takes. The two sizes, landscape and
// portrait, are the corpus's (packages/effect-diagram/test/corpus/frames.json).
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as BunPath from "@effect/platform-bun/BunPath"
import * as Motion from "effect-diagram/Motion"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Stream from "effect/Stream"
import { at, prepare } from "../../src/draw.ts"
import merges from "../git-library-merges.ts"

export const sizes = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }] as const
type Size = (typeof sizes)[number]

/** The score at a size: the drawing on a canvas of that size, the camera fitting it, then each part in turn. */
export const score = (size: Size) => {
  const drawn = at(prepare("mermaid", merges.text, "gitgraph"), size.width).scene
  const parts = Array.map(Scene.parts(drawn), (p) => p.part)
  return Motion.timeline([
    { _tag: "Show", scene: { ...drawn, width: size.width, height: size.height } },
    { _tag: "Camera", frame: parts, duration: 1 },
    ...Array.map(parts, (part): Motion.Step => ({ _tag: "Reveal", targets: [part], duration: 300 }))
  ])
}

/** Every frame at `fps`, as fast as they are pulled. */
export const frames = (size: Size, fps = 30) => Stream.runCollect(Motion.frames(score(size), { fps, paced: false }))

// resvg reads its WASM and the default face through Bun's FileSystem and Path.
const raster = Layer.merge(
  Text.layerFontsBuiltin,
  Png.layerWasm.pipe(Layer.provide(Layer.merge(BunFileSystem.layer, BunPath.layer)))
)

/** A frame as a PNG at one device pixel per px: the video's own size. */
export const png = (frame: Scene.Scene) => Png.write(frame, { scale: 1 }).pipe(Effect.provide(raster))

/** A PNG's width and height in pixels, from its IHDR chunk. */
export const sizeOf = (bytes: Uint8Array): readonly [number, number] => {
  const view = new DataView(bytes.buffer, bytes.byteOffset)
  return [view.getUint32(16), view.getUint32(20)]
}
