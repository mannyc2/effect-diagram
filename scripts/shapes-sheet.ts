/**
 * A sheet of every shape: each drawn by the library beside Pele's drawing of the same node, as one HTML page.
 * `bun scripts/shapes-sheet.ts <out.html>`. Pele is a dev dependency, for this page and the oracle only.
 */
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem } from "effect"
import { Argument, Command } from "effect/cli"
import * as Shapes from "../src/internal/picture/Shapes.ts"
import * as Svg from "../src/picture/Svg.ts"
import * as Flowchart from "../src/types/Flowchart.ts"

const cell = (name: string): string => {
  const holds = Shapes.holdsWords(Shapes.of(name))
  const label = holds ? name : ""
  const ours = Flowchart.type.draw({
    title: name,
    nodes: [{ id: "a", label: "a" }, { id: "n", label, shape: name }, { id: "b", label: "b" }],
    edges: [{ from: "a", to: "n" }, { from: "n", to: "b" }],
    layout: { type: "flow", margin: 8, direction: "down" }
  })
  return `<div class="card"><b>${name}</b><div>${Svg.render(ours, { idPrefix: `o-${name}-`, theme: "light" })}</div></div>`
}

const command = Command.make(
  "shapes-sheet",
  { out: Argument.String("out").pipe(Argument.withDefault("shapes.html")) },
  Effect.fnUntraced(function*({ out }) {
    const fs = yield* FileSystem.FileSystem
    const names = Shapes.NAMES.map((group) => group[0] ?? "rect")
    const rows = names.map(cell).join("\n")
    yield* fs.writeFileString(
      out,
      `<!doctype html><meta charset="utf-8"><title>Shapes</title>
<style>body{font:12px system-ui;margin:12px;background:#fff}.grid{display:grid;grid-template-columns:repeat(var(--cols,6),1fr);gap:6px}.card{border:1px solid #ddd;padding:4px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:4px;align-items:center;justify-items:center}.pair svg{max-width:150px;max-height:200px;width:auto;height:auto}</style>
<p>Each shape: ours on the left, Pele's on the right.</p>
<div class="grid">${rows}</div>`
    )
    yield* Console.log(`${names.length} shapes to ${out}`)
  })
)

if (import.meta.main) {
  Command.run(command, { version: "0.1.0" }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
}
