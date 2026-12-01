/**
 * Compares two reports of scripts/probe-css.ts: every computed style that differs between them, with each element
 * paired by its place in its board. The differences are grouped by property, change and element, with a kind's own
 * class left out, so the same part of every kind is one group. The groups are listed by how many elements each holds,
 * with up to four of the boards each was seen on. A board whose elements differ in number is listed by itself,
 * since its elements no longer pair.
 *
 *   bun scripts/probe-css-diff.ts before.json after.json
 */
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem, Schema } from "effect"
import { Argument, Command } from "effect/cli"

const Row = Schema.Record(Schema.String, Schema.Unknown).pipe(
  Schema.refine((value): value is Readonly<Record<string, unknown>> & Readonly<{ tag: string; cls: string }> =>
    typeof value["tag"] === "string" && typeof value["cls"] === "string"
  )
)
type Row = typeof Row.Type
const Report = Schema.fromJsonString(Schema.Struct({ cases: Schema.Record(Schema.String, Schema.Array(Row)) }))

/** An element's tag and classes, a kind's own class left out. */
const shape = (row: Row): string => [row.tag, ...row.cls.split(/\s+/).filter((name) => name !== "" && !name.startsWith("ed-kind-"))].join(".")

const command = Command.make(
  "probe-css-diff",
  { before: Argument.String("before"), after: Argument.String("after") },
  Effect.fnUntraced(function*({ before: beforePath, after: afterPath }) {
    const fs = yield* FileSystem.FileSystem
    const read = (path: string) => Effect.flatMap(fs.readFileString(path), (text) => Schema.decodeUnknownEffect(Report)(text))
    const [before, after] = yield* Effect.all([read(beforePath), read(afterPath)], { concurrency: "unbounded" })
    const groups = new Map<string, { count: number; boards: Set<string> }>()
    const lines: Array<string> = []
    for (const [name, rows] of Object.entries(before.cases)) {
      const others = after.cases[name]
      if (others === undefined || others.length !== rows.length) {
        lines.push(`${name}: ${rows.length} elements before, ${others?.length ?? "no board"} after`)
        continue
      }
      rows.forEach((row, index) => {
        const other = others[index]
        if (other === undefined) return
        for (const key of new Set([...Object.keys(row), ...Object.keys(other)])) {
          if (key === "i") continue
          const [was, now] = [JSON.stringify(row[key]), JSON.stringify(other[key])]
          if (was === now) continue
          const group = `${key}: ${was} -> ${now} on ${shape(row)}`
          const seen = groups.get(group) ?? { count: 0, boards: new Set<string>() }
          seen.count++
          seen.boards.add(name)
          groups.set(group, seen)
        }
      })
    }
    for (const name of Object.keys(after.cases).filter((name) => before.cases[name] === undefined)) {
      lines.push(`${name}: no board before, ${after.cases[name]?.length ?? 0} elements after`)
    }
    for (const [group, { count, boards }] of [...groups].sort((p, q) => q[1].count - p[1].count)) {
      const more = boards.size > 4 ? ` +${boards.size - 4}` : ""
      lines.push(`${count}\t${group}   [${[...boards].slice(0, 4).join(" ")}${more}]`)
    }
    if (groups.size === 0) lines.push("No computed style differs.")
    yield* Effect.forEach(lines, (line) => Console.log(line), { discard: true })
  })
)

if (import.meta.main) {
  Command.run(command, { version: "0.1.0" }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
}
