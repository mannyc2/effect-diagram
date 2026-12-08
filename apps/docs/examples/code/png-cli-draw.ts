// A PNG from the command line: the text in a file, the bin's `draw`, the PNG beside it. The words are set in the
// font files the layout measured (Geist, which ships in the package), so a PNG needs no font installed; resvg,
// compiled to WASM, rasterizes (`@resvg/resvg-wasm`, the package's optional peer).
//
//   effect-diagram draw tcp.mmd --png tcp.png --width 390
//
// In this repository the bin runs from its source, which is what `bun --conditions=@effect-diagram/source` asks for;
// installed, the command is `effect-diagram`.
import { spawnSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { text } from "../format-mermaid-roundtrip.ts"

const bin = fileURLToPath(new URL("../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts", import.meta.url))

/** Runs the bin in `dir` as a shell would, and reads back what it wrote. */
export const draw = (dir: string, width: number) => {
  writeFileSync(join(dir, "tcp.mmd"), text)
  const args = ["draw", "tcp.mmd", "--png", "tcp.png", "--width", String(width)]
  const run = spawnSync("bun", ["--conditions=@effect-diagram/source", bin, ...args], { cwd: dir, encoding: "utf8" })
  return { status: run.status, stdout: run.stdout, stderr: run.stderr, png: readFileSync(join(dir, "tcp.png")) }
}

/** A PNG's width and height, from its IHDR chunk. */
export const sizeOf = (png: Uint8Array): readonly [number, number] => {
  const view = new DataView(png.buffer, png.byteOffset)
  return [view.getUint32(16), view.getUint32(20)]
}
