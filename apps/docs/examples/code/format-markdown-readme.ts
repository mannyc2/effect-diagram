// Every diagram in a Markdown file. The fences are found by a pattern; each block is typed by the agent's reader
// (it takes JSON, Mermaid and the line form, the type from the text), checked, and drawn in words when it is a
// diagram. The files are the Agent Skill's pages for flowchart and pie, as `effect-diagram types --skill` writes
// them: each shows its type's example in the line form, then its JSON Schema, which reads as no diagram.
import * as Agent from "effect-diagram/Agent"
import * as Diagram from "effect-diagram/Diagram"
import * as Png from "effect-diagram/Png"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Pie } from "effect-diagram/types/pie"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as fs from "node:fs"

/** The skill's page for each type, by its path. */
export const pages = Object.entries(Agent.skill([Flowchart, Pie]).files ?? {}).flatMap(([path, md]) =>
  path.startsWith("types/") && typeof md === "string" ? [[path, md] as const] : []
)

/** A Markdown file's fenced blocks, each with the word after its opening fence. */
export const fences = (md: string) =>
  [...md.matchAll(/^```(\w*)\n([\s\S]*?)^```$/gm)].map(([, lang = "", text = ""]) => ({ lang, text }))

// The host: refs, measuring and fonts, PNGs through resvg (draw's other forms), and the type.
const files = FileSystem.layerNoop({ readFile: (file) => Effect.sync(() => new Uint8Array(fs.readFileSync(file))) })
const host = Layer.mergeAll(
  Agent.refs(),
  Text.layerBuiltin,
  Text.layerFontsBuiltin,
  Png.layerWasm.pipe(Layer.provide(Layer.merge(files, Path.layer))),
  Diagram.register([Flowchart, Pie])
)

/** Each block of each page: its type (none when it reads as no diagram), its check, and its drawing in words. */
export const every = Effect.forEach(
  pages,
  ([page, md]) =>
    Effect.forEach(fences(md), (block) =>
      Effect.gen(function*() {
        const checked = yield* Agent.check({ diagram: block.text })
        const drawn = checked.type === undefined ? undefined : yield* Agent.draw({ diagram: block.text, as: "words" })
        return { page, fence: block.lang, type: checked.type, summary: checked.summary, words: drawn?.words }
      }), { concurrency: 1 }),
  { concurrency: 1 }
).pipe(Effect.map((all) => all.flat()), Effect.provide(host))
