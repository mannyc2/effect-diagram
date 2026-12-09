/**
 * The bytes measure: every exports entry, and each page file the config names, built by bench/lib/bytes.ts (minified
 * for a browser, the external modules outside) and gzipped (level 6) per chunk loaded at first.
 */
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Number from "effect/Number"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as os from "node:os"
import { build, OUTSIDE } from "../lib/bytes.ts"
import { exportTarget } from "../lib/context.ts"
import * as Json from "../lib/json.ts"
import { exportsMap, type Loose } from "./common.ts"
import type { Setup } from "./setup.ts"

/** A file to build: an exports entry, or a page file a fixture row of the config names. */
interface Row {
  readonly name: string
  readonly entry: string
  readonly file: string
  readonly first: boolean
  readonly kind: "entry" | "fixture"
}

/** One build, by bench/lib/bytes.ts: minified for `target`, the external modules outside, gzipped per chunk loaded at first. */
const built = Effect.fn("bench/measure/bytes/built")(
  function*(s: Setup, file: string, first: boolean, target: "browser" | "bun") {
    const { chunks, gzipped, minified, modules } = yield* build(file, {
      first,
      target,
      external: s.config.bytes?.external ?? OUTSIDE,
      conditions: s.sourceConditions
    })
    return { minified, gzipped, chunks, modules }
  }
)

/** What a failed build said: its error's message. */
const messageOf = (cause: Cause.Cause<unknown>): string => {
  const error: Loose = Cause.squash(cause)
  return globalThis.String(error?.message ?? error)
}

/** Every exports entry built whole (an entry a fixture row measures named apart), then the fixture rows. */
const rowsOf = (s: Setup, path: Path.Path): ReadonlyArray<Row> => {
  const conditions = new Set([...s.sourceConditions, "import", "default"])
  const fixtures = s.config.bytes?.fixtures ?? []
  const fixtureNames = new Set(Array.map(fixtures, (row) => row.name))
  const entries = Array.flatMap(Record.keys(exportsMap(s.pkg.exports)), (subpath): ReadonlyArray<Row> => {
    if (String.includes(subpath, "*")) return []
    const target = exportTarget(s.pkg.exports, subpath, conditions)
    // An entry a fixture row measures under its own name is also built whole, named apart.
    const name = fixtureNames.has(subpath) ? `${subpath} (whole entry)` : subpath
    return target === undefined
      ? []
      : [{ name, entry: subpath, file: path.join(s.packageDir, target), first: false, kind: "entry" }]
  })
  return [
    ...entries,
    ...Array.map(fixtures, (row): Row => ({
      name: row.name,
      entry: row.entry ?? row.name,
      file: path.join(s.packageDir, row.file),
      first: row.first === true,
      kind: "fixture"
    }))
  ]
}

/** One row built for a browser; an outside row that does not build for one, built for bun and marked. */
const builtRow = Effect.fn("bench/measure/bytes/row")(function*(s: Setup, row: Row) {
  const path = yield* Path.Path
  const outside = s.config.bytes?.outside ?? {}
  const isOutside = Record.has(outside, row.entry) && row.kind === "entry"
  const base = {
    name: row.name,
    entry: row.entry,
    kind: row.kind,
    file: path.relative(s.packageDir, row.file),
    first: row.first,
    outside: isOutside ? outside[row.entry] : null
  }
  const browser = yield* Effect.exit(built(s, row.file, row.first, "browser"))
  if (Exit.isSuccess(browser)) return { ...base, target: "browser", ...browser.value }
  const why = messageOf(browser.cause)
  if (!isOutside) return { ...base, status: "failed", error: String.slice(why, 0, 400) }
  const bun = yield* Effect.exit(built(s, row.file, row.first, "bun"))
  if (Exit.isFailure(bun)) return { ...base, status: "failed", error: String.slice(messageOf(bun.cause), 0, 400) }
  return {
    ...base,
    target: "bun",
    note: `does not build for a browser (${
      String.slice(Array.headNonEmpty(String.split(why, "\n")), 0, 160)
    }); built with target bun`,
    ...bun.value
  }
})

export const measureBytes = Effect.fn("bench/measure/bytes")(function*(s: Setup) {
  const path = yield* Path.Path
  const rows = rowsOf(s, path)
  // Bun.build resolves from the working folder: the package's, while the rows build. They build as many at once as
  // the host has cores.
  const results: ReadonlyArray<Loose> = yield* Effect.acquireUseRelease(
    Effect.sync(() => {
      const cwd = process.cwd()
      process.chdir(s.packageDir)
      return cwd
    }),
    () => Effect.forEach(rows, (row) => builtRow(s, row), { concurrency: os.availableParallelism() }),
    (cwd) => Effect.sync(() => process.chdir(cwd))
  )
  const page = Array.filter(
    results,
    (r) => r.outside === null && r.gzipped !== undefined && !String.endsWith(globalThis.String(r.name), "(whole entry)")
  )
  return {
    status: "ok",
    method: "bench/lib/bytes.ts (today's bench/bytes.ts replicated): Bun.build({ minify, target browser, external " +
      (yield* Json.line(s.config.bytes?.external ?? OUTSIDE)) +
      ", conditions " + (yield* Json.line(s.sourceConditions)) +
      ", splitting only for a `first` row }), chunk names rewritten from their modules (today's bench/chunks.ts), each chunk loaded at first gzipped by Bun.gzipSync at level 6 and summed. Every exports entry is built whole; fixture rows build the page file the config names. Outside rows that fail for a browser are built for bun and marked.",
    rows: results,
    indexSum: {
      gzipped: Number.sumAll(Array.map(page, (r) => r.gzipped)),
      rows: page.length,
      note:
        "sum of the gzipped bytes of every row a page can load (not outside, a fixture row in place of the whole entry it measures): entries share modules, so this is a size index to compare runs by, not any page's load"
    }
  }
})
