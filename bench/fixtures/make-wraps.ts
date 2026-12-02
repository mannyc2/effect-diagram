/**
 * Writes bench/fixtures/wraps.json: every wrap today's corpus drawings make (research/r5-perf/prof/hot.ts
 * `wordsOf`, the input of r5's `label-cold`), so both probes time the same 4,402 wraps whatever their scenes hold.
 *
 *   bun --conditions=@effect-diagram/source bench/fixtures/make-wraps.ts <today's worktree>
 *
 * Reads corpus.json, reads each text with today's Formats layer, draws the entries that check (Type.still), and
 * keeps one [text, maxWidth, size] per mark with words, as r5 did. Records the file in manifest.json.
 */
import { createHash } from "node:crypto"
import * as fs from "node:fs"
import * as path from "node:path"

const worktree = path.resolve(process.argv[2] ?? "")
if (!fs.existsSync(path.join(worktree, "src/draw/Type.ts"))) {
  throw new Error("usage: make-wraps.ts <today's worktree (9fed63dc)>")
}
const here = import.meta.dir
const at = (file: string): string => path.join(worktree, file)
const { Effect, Layer } = await import(Bun.resolveSync("effect", worktree))
const { Format } = await import(at("src/index.ts"))
const Type = await import(at("src/draw/Type.ts"))
const { all } = await import(at("src/mermaid/index.ts"))
const Problem = await import(at("src/model/Problem.ts"))

const corpus = JSON.parse(fs.readFileSync(path.join(here, "corpus.json"), "utf8")) as {
  files: Record<string, ReadonlyArray<string>>
}
const context = Effect.runSync(Effect.scoped(Layer.build(Format.Formats.layer([all]))))
const wraps: Array<readonly [string, number, number]> = []
let examples = 0
let pictures = 0
for (const file of Object.keys(corpus.files).sort()) {
  for (const text of corpus.files[file] ?? []) {
    examples++
    const entry =
      Effect.runSync(Format.read({ text, format: "mermaid" }).pipe(Effect.orDie, Effect.provideContext(context)))
        .entries[0]
    if (entry === undefined) continue
    let picture: any
    try {
      if (Problem.errors(entry.type.check(entry.model)).length > 0) continue
      picture = Type.still(entry.type, entry.model)
    } catch {
      continue
    }
    pictures++
    for (const mark of picture.marks) {
      const words = mark.words
      if (words === undefined) continue
      const texts: Array<string> = []
      for (const line of words.lines) texts.push(line.runs.map((run: any) => run.text ?? "").join(""))
      wraps.push([texts.join(" "), Math.max(40, words.width ?? 120), words.size ?? 14])
    }
  }
}
const sha = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: worktree }).stdout.toString().trim()
const text = `${
  JSON.stringify({
    source: {
      repo: "effect-diagram",
      sha,
      what: "research/r5-perf/prof/hot.ts wordsOf over corpus.json: one [text, maxWidth, size] per mark with words",
      examples,
      pictures
    },
    wraps
  })
}\n`
fs.writeFileSync(path.join(here, "wraps.json"), text)
const manifestFile = path.join(here, "manifest.json")
const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"))
manifest.files["wraps.json"] = {
  sha256: createHash("sha256").update(text).digest("hex"),
  bytes: Buffer.byteLength(text),
  by: "bench/fixtures/make-wraps.ts"
}
fs.writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 1)}\n`)
console.log(`wraps.json: ${wraps.length} wraps from ${pictures} drawings of ${examples} examples (${sha.slice(0, 8)})`)
