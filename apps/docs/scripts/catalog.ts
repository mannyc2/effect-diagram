/**
 * Reads the plan's example catalog (research/r9-docs-examples/catalog.md, §A and §B) into src/catalog.json: every
 * planned example with its real source, which the gallery shows as "Not drawn yet" until an example file draws it.
 *
 *   bun scripts/catalog.ts <path to catalog.md>
 */
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Repo from "./repo.ts"

/** Where a line of the catalog stands: in its section (`## §A`) and its group (`### Flowcharts (12)`, counted). */
interface Place {
  readonly section: string
  readonly group: string
}

/** The place after a line: the section or the group it opens, if it opens one. */
const after = (place: Place, line: string): Place => ({
  section: String.startsWith(line, "## §") ? String.trim(String.slice(line, 3, 5)) : place.section,
  group: String.startsWith(line, "### ") ? String.replace(String.slice(line, 4), /\s*\(\d+\)\s*$/, "") : place.group
})

const unquoted = String.replace(/`/g, "")

/** What a row marked **NEW** needs: what its mark says, or a capability not built. */
const needs = (line: string): string | undefined =>
  /\*\*NEW\*\*/.test(line)
    ? pipe(
      String.match(line, /\(\*\*NEW\*\*:?\s*([^)]*)\)/),
      Option.flatMap((m) => Option.fromNullishOr(m[1])),
      Option.map(String.trim),
      Option.filter(String.isNonEmpty),
      Option.getOrElse(() => "a capability not built")
    )
    : undefined

/** A row of the §A or §B tables, at its place; none for any other line. */
const row = (line: string, place: Place) => {
  if (!String.startsWith(line, "| `") || (place.section !== "§A" && place.section !== "§B")) return Option.none()
  const cells = Array.map(String.split(line, " | "), (c) => String.trim(String.replace(c, /^\|\s*|\s*\|$/g, "")))
  const [id, title, types, features, level, source, story] = cells
  if (id === undefined || story === undefined) return Option.none()
  const urls = Array.map(Array.fromIterable(String.matchAll(source ?? "", /<(https?:\/\/[^>]+)>/g)), (m) => m[1])
  const cite = pipe(source ?? "", String.replace(/\s*<https?:\/\/[^>]+>/g, ""), unquoted, String.trim)
  return Option.some({
    id: unquoted(id),
    title: unquoted(title!),
    types: Array.map(String.split(types!, ","), String.trim),
    features: Array.filter(Array.map(String.split(features!, ","), String.trim), (f) => f !== "" && f !== "—"),
    level: Number(level),
    source: { cite, ...(urls.length > 0 ? { url: urls[0] } : {}) },
    story: pipe(
      story,
      String.replace(/\s*\*\*W\d+\*\*/g, ""),
      String.replace(/\s*\(\*\*NEW\*\*[^)]*\)/g, ""),
      String.replace(/\*\*/g, ""),
      String.trim
    ),
    group: place.group,
    needs: needs(line)
  })
}

const json = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 1 }))

const program = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = process.argv[2]
  if (file === undefined) {
    return yield* new Repo.Unexpected({ message: "usage: bun scripts/catalog.ts <path to catalog.md>" })
  }
  const lines = String.split(yield* fs.readFileString(file), "\n")
  const [, read] = Array.mapAccum(lines, { section: "", group: "" }, (place, line) => {
    const here = after(place, line)
    return [here, row(line, here)] as const
  })
  const rows = Array.getSomes(read)
  const out = path.join(import.meta.dirname, "../src/catalog.json")
  yield* fs.writeFileString(out, `${yield* json(rows)}\n`)
  yield* Console.log(
    `${rows.length} catalog rows (${
      Array.filter(rows, (r) => r.needs !== undefined).length
    } need a capability) -> ${out}`
  )
})

program.pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
