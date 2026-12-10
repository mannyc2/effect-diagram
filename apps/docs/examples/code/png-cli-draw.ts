// A PNG from the command line: the text in a file, the bin's `draw`, the PNG beside it. The words are set in the
// font files the layout measured (Geist, which ships in the package), so a PNG needs no font installed; resvg,
// compiled to WASM, rasterizes (`@resvg/resvg-wasm`, the package's optional peer).
//
//   effect-diagram draw tcp.mmd --png tcp.png --width 390
//
// In this repository the bin runs from its source, which is what `bun --conditions=@effect-diagram/source` asks for;
// installed, the command is `effect-diagram`.
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as Stream from "effect/Stream"
import { text } from "../format-mermaid-roundtrip.ts"

/** The bin, from its source in this repository. */
const bin = Effect.map(
  Path.Path,
  (path) => path.join(import.meta.dirname, "../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts")
)

/** The bin run in `dir` as a shell runs it: its exit status, and what it printed on stdout and stderr. */
const effectDiagram = Effect.fnUntraced(function*(dir: string, args: ReadonlyArray<string | number>) {
  const bun = yield* ChildProcess.make({ cwd: dir })`bun --conditions=@effect-diagram/source ${yield* bin} ${args}`
  const [stdout, stderr, status] = yield* Effect.all([
    Stream.mkString(Stream.decodeText(bun.stdout)),
    Stream.mkString(Stream.decodeText(bun.stderr)),
    bun.exitCode
  ], { concurrency: 3 })
  return { status, stdout, stderr }
}, Effect.scoped)

/** Runs the bin in `dir` as a shell would, and reads back what it wrote. */
export const draw = Effect.fn("docs/png-cli-draw/draw")(function*(dir: string, width: number) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  yield* fs.writeFileString(path.join(dir, "tcp.mmd"), text)
  const run = yield* effectDiagram(dir, ["draw", "tcp.mmd", "--png", "tcp.png", "--width", width])
  return { ...run, png: yield* fs.readFile(path.join(dir, "tcp.png")) }
})

/** A PNG's width and height, from its IHDR chunk. */
export const sizeOf = (png: Uint8Array): readonly [number, number] => {
  const view = new DataView(png.buffer, png.byteOffset)
  return [view.getUint32(16), view.getUint32(20)]
}
