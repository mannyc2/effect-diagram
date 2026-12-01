/**
 * Every documented flowchart example as one static HTML page: Mermaid's text, the library's drawing of it
 * beside Pele's, and what the library's reader or checks say about it. `bun scripts/flowchart-gallery.ts
 * <out.html> [3,98,101]` writes them all, or only the examples named. Pele is a dev dependency, for this
 * page and the oracle only.
 */
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem, Option, Path, Result } from "effect"
import { Argument, Command } from "effect/cli"
import * as Mermaid from "../src/mermaid/Mermaid.ts"
import * as Picture from "../src/picture/Picture.ts"
import * as Svg from "../src/picture/Svg.ts"
import * as Flowchart from "../src/types/Flowchart.ts"

const escaped = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

const command = Command.make(
  "flowchart-gallery",
  {
    out: Argument.String("out").pipe(Argument.withDefault("flowchart-gallery.html")),
    only: Argument.String("only").pipe(Argument.optional)
  },
  Effect.fnUntraced(function*({ out, only: rawOnly }) {
    const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
    const corpus = yield* path.fromFileUrl(new URL("../test/corpus/flowchart-docs.json", import.meta.url))
    const examples: ReadonlyArray<string> = JSON.parse(yield* fs.readFileString(corpus))
    const only = Option.isSome(rawOnly) ? new Set(rawOnly.value.split(",").map(Number)) : undefined
    let drawn = 0
    const cards = examples.flatMap((text, index) => (only !== undefined && !only.has(index) ? [] : [{ text, index }])).map(({ text, index }) => {
      const read = Mermaid.Flowchart.read(text)
      const ours = Result.match(read, {
        onFailure: (error) => `<p class="note">${escaped(error.message)}</p>`,
        onSuccess: ({ model: diagram, notes }) => {
          const picture = Flowchart.type.draw(diagram)
          const problems = [...Flowchart.type.check(diagram).filter((problem) => problem.severity === "error"), ...Picture.problems(picture)]
          if (picture.marks.length > 0) drawn++
          const said = [...notes, ...problems].map((problem) => `<li>${escaped(`${problem.code}: ${problem.what}`)}</li>`).join("")
          return `${Svg.render(picture, { idPrefix: `f${index}-`, theme: "light" })}${said === "" ? "" : `<ul class="note">${said}</ul>`}`
        }
      })
      return `<section id="example-${index}"><h2>Example ${index}</h2><details><summary>Mermaid</summary><pre>${escaped(text)}</pre></details><figure><figcaption>effect-diagram</figcaption>${ours}</figure></section>`
    })
    yield* fs.writeFileString(
      out,
      `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Flowchart gallery</title>
<style>
body{font:14px/1.4 system-ui,sans-serif;margin:0 auto;padding:16px;max-width:1400px;background:#fff;color:#111}
h1{font-size:20px}h2{font-size:15px;margin:0 0 6px}
section{border-top:1px solid #ddd;padding:12px 0}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px;align-items:start}
figure{margin:0;min-width:0}figcaption{font-size:12px;color:#555;margin-bottom:4px}
figure svg{max-width:100%;height:auto;max-height:640px}
pre{background:#f6f6f6;padding:8px;overflow:auto;font-size:12px}
.note{color:#8a3b00;font-size:12px}
@media (max-width:700px){.pair{grid-template-columns:1fr}}
</style>
<h1>Flowchart gallery</h1>
<p>Each of Mermaid's ${examples.length} documented flowchart examples, from Pele 1.13.0's corpus: the library's drawing on the left, Pele's on the right. Under the library's drawing is anything its reader left out or its checks report.</p>
${cards.join("\n")}
</html>`
    )
    yield* Console.log(`${drawn} of ${examples.length} examples drawn to ${out}`)
  })
)

if (import.meta.main) {
  Command.run(command, { version: "0.1.0" }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
}
