/**
 * The loc measure: lines by bench/lib/loc.ts (the bun port of loc.py) per folder at depth 1, the generated files
 * subtracted from the source, and the largest source files.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { countTree } from "../lib/loc.ts"
import { entriesOf, type Loose, pickCounts } from "./common.ts"
import type { Generated, Setup } from "./setup.ts"

/** A generated file the config marks with a line it does not hold. */
export class NoMarker
  extends Schema.TaggedError<NoMarker, { readonly "~effect-diagram/bench/NoMarker": unique symbol }>()("NoMarker", {
    file: Schema.String,
    marker: Schema.String
  })
{
  override get message(): string {
    return `${this.file} has no marker ${this.marker}`
  }
}

/** loc.py's method over one folder, by its bun port: { total, dirs, files } (code = total - blank - comment-only). */
const locOf = (root: string, sub: string, depth = 1) => countTree(root, [sub], depth)

const NONE = { total: 0, blank: 0, comment: 0, code: 0 }

/** The config's groups, then every folder under each autoGroups glob's head, in name order. */
const groupsOf = Effect.fn("bench/measure/loc/groups")(function*(s: Setup) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const groups = [...(s.config.loc?.groups ?? ["src", "test", "examples", "bench", "scripts", "lint"])]
  for (const glob of s.config.loc?.autoGroups ?? ["apps/*", "packages/*"]) {
    const head = Array.headNonEmpty(String.split(glob, "/*"))
    const base = path.join(s.worktree, head)
    if (!(yield* fs.exists(base))) continue
    for (const entry of yield* entriesOf(base)) {
      if (entry.type === "Directory" && entry.name !== "node_modules") groups.push(`${head}/${entry.name}`)
    }
  }
  return groups
})

/** A file generated above a marker line, cut there: the lines of the generated head and the hand-written tail. */
const cutAt = Effect.fn("bench/measure/loc/cut")(function*(s: Setup, file: string, marker: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const text = yield* fs.readFileString(path.join(s.worktree, file))
  const at = String.indexOf(text, marker)
  if (Option.isNone(at)) return yield* new NoMarker({ file, marker })
  const cut = at.value + marker.length
  const ext = path.extname(file)
  const dir = yield* fs.makeTempDirectory({ directory: s.tmp, prefix: "part-" })
  yield* fs.writeFileString(path.join(dir, `head${ext}`), String.slice(text, 0, cut))
  yield* fs.writeFileString(path.join(dir, `tail${ext}`), String.replace(String.slice(text, cut), /^\r?\n/, ""))
  const parts = (yield* locOf(dir, ".", 0)).files
  return { generated: parts[`head${ext}`], handWritten: parts[`tail${ext}`] }
})

/** One generated file: whether it and its generator exist, whether the generator names it, and its lines. */
const generatedRow = Effect.fn("bench/measure/loc/generated")(
  function*(s: Setup, entry: Generated, srcFiles: Readonly<Record<string, Loose>>) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const full = path.join(s.worktree, entry.file)
    const exists = yield* fs.exists(full)
    const generator = entry.generator === undefined ? undefined : path.join(s.worktree, entry.generator)
    const generatorText = generator !== undefined && (yield* fs.exists(generator))
      ? yield* fs.readFileString(generator)
      : undefined
    const base = path.basename(entry.file)
    const tailOfPath = Array.join(Array.takeRight(String.split(entry.file, "/"), 2), "/")
    const named = generatorText !== undefined &&
      (String.includes(generatorText, tailOfPath) || String.includes(generatorText, base))
    const whole = srcFiles[path.relative(s.worktree, full)] ??
      (exists ? (yield* locOf(s.worktree, entry.file, 0)).files[entry.file] : undefined)
    const parts = exists && entry.through !== undefined ? yield* cutAt(s, entry.file, entry.through) : undefined
    return {
      file: entry.file,
      generator: entry.generator ?? null,
      exists,
      generatorNamesIt: named,
      partial: entry.through !== undefined
        ? {
          marker: entry.through,
          generated: parts === undefined ? whole : parts.generated,
          handWritten: parts === undefined ? NONE : parts.handWritten
        }
        : null,
      counts: whole ?? null
    }
  }
)

/** Every group's lines and bytes per folder, and the source folder's files. */
const groupRows = Effect.fn("bench/measure/loc/groupRows")(function*(s: Setup, groups: ReadonlyArray<string>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const srcDir = s.config.loc?.src ?? "src"
  const byGroup: Record<string, Loose> = {}
  let srcFiles: Record<string, Loose> = {}
  for (const group of groups) {
    if (!(yield* fs.exists(path.join(s.worktree, group)))) {
      byGroup[group] = { missing: true }
      continue
    }
    const found = yield* locOf(s.worktree, group, 1)
    const sizes = yield* Effect.forEach(
      Record.keys(found.files),
      (file) => Effect.map(fs.stat(path.join(s.worktree, file)), (info) => globalThis.Number(info.size)),
      { concurrency: 1 }
    )
    byGroup[group] = {
      ...pickCounts(found.total),
      bytes: Number.sumAll(sizes),
      dirs: Record.map(found.dirs, pickCounts)
    }
    if (group === srcDir) srcFiles = found.files
  }
  return { byGroup, srcFiles }
})

/**
 * The source's counts and files: a group's, or, for a source listed as several folders and files (each package's
 * src/ once the library is split, and the umbrella's own module), theirs counted together.
 */
const srcOf = Effect.fn("bench/measure/loc/src")(
  function*(s: Setup, byGroup: Readonly<Record<string, Loose>>, groupFiles: Readonly<Record<string, Loose>>) {
    const src = s.config.loc?.src ?? "src"
    if (Predicate.isString(src)) return { src: byGroup[src], srcFiles: groupFiles }
    const found = yield* countTree(s.worktree, src, 1)
    return {
      src: Record.isEmptyRecord(found.files) ? { missing: true } : { ...pickCounts(found.total) },
      srcFiles: found.files
    }
  }
)

type Field = "files" | "total" | "code" | "comment" | "blank"

/** A field summed over rows, a missing one as 0. */
const sum = (rows: ReadonlyArray<Loose>, key: Field): number => Number.sumAll(Array.map(rows, (r) => r?.[key] ?? 0))

/** The source's counts less the rows', or null when the source folder is missing. */
const minus = (src: Loose, rows: ReadonlyArray<Loose>) =>
  src?.missing
    ? null
    : {
      files: src.files - sum(rows, "files"),
      total: src.total - sum(rows, "total"),
      code: src.code - sum(rows, "code"),
      comment: src.comment - sum(rows, "comment"),
      blank: src.blank - sum(rows, "blank")
    }

/** The 15 source files with the most code lines. */
const largestOf = (srcFiles: Readonly<Record<string, Loose>>) =>
  Array.take(
    Array.sort(
      Array.map(Record.toEntries(srcFiles), ([file, c]) => ({ file, code: c.code, total: c.total })),
      Order.flip(Order.mapInput(Order.Number, (row: { readonly code: number }) => row.code))
    ),
    15
  )

export const measureLoc = Effect.fn("bench/measure/loc")(function*(s: Setup) {
  const { byGroup, srcFiles: groupFiles } = yield* groupRows(s, yield* groupsOf(s))
  const { src, srcFiles } = yield* srcOf(s, byGroup, groupFiles)
  // Generated files: each must exist, and its generator must exist and name it (by path or file name).
  const generated = yield* Effect.forEach(
    s.config.loc?.generated ?? [],
    (entry) => generatedRow(s, entry, srcFiles),
    { concurrency: 1 }
  )
  const counted = Array.filter(generated, (g) => g.counts !== null)
  const genWhole = Array.map(counted, (g) => ({ files: 1, ...g.counts }))
  const genOnly = Array.map(
    counted,
    (g) => (g.partial === null ? { files: 1, ...g.counts } : { files: 0, ...g.partial.generated })
  )
  return {
    status: "ok",
    method:
      "bench/lib/loc.ts, the bun port of research/tools/loc.py: code = total - blank - comment-only lines (strings tracked); .ts .tsx .mts .cts .js .mjs .cjs .css, not .d.ts, node_modules or dist. Per folder at depth 1; files directly in a folder count under the folder. The source (loc.src) is a group, or a list of folders and files counted together.",
    groups: byGroup,
    allSrc: src?.missing ? null : pickCounts(src),
    handWrittenSrc: minus(src, genOnly),
    handWrittenSrcWholeFiles: minus(src, genWhole),
    handWrittenNote:
      "handWrittenSrc subtracts each generated file, and for a file generated only above a marker (board.css) only the part above it; handWrittenSrcWholeFiles subtracts every listed file whole.",
    generated,
    largestSrcFiles: largestOf(srcFiles),
    srcFiles
  }
})
