/**
 * A bun port of research/tools/loc.py, the one line counter of record ("loc.py code lines"):
 *   total   = every line of the file
 *   blank   = lines with only whitespace
 *   comment = lines whose only non-whitespace content is comment: // ... , or inside /* ... *\/ (JSDoc included)
 *   code    = total - blank - comment   (a line with code and a trailing comment is code)
 * Strings ('...', "...", `...` including multi-line templates) are tracked so `//` or `/*` inside them is not a
 * comment. Files: .ts .tsx .mts .cts .js .mjs .cjs .css, not .d.ts, not under node_modules, dist or .git.
 * bench/test/loc.test.ts holds it to loc.py's own output.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as String from "effect/String"

export interface Counts {
  readonly total: number
  readonly blank: number
  readonly comment: number
  readonly code: number
}

export interface DirCounts extends Counts {
  readonly files: number
}

export const EXTS: ReadonlySet<string> = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs", ".css"])
const SKIP_DIRS: ReadonlySet<string> = new Set(["node_modules", "dist", ".git"])

/** Python's str.splitlines: every line boundary it knows, no trailing empty line. */
// oxlint-disable-next-line no-control-regex
const LINE_BREAK = /\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/
export const splitLines = (text: string): Array<string> => {
  if (text === "") return []
  const lines = String.split(text, LINE_BREAK)
  const trailing = lines[lines.length - 1] === "" && LINE_BREAK.test(String.slice(text, -2))
  return trailing ? Array.dropRight(lines, 1) : lines
}

const isSpace = (c: string): boolean => /\s/u.test(c) || c === "\x1c" || c === "\x1d" || c === "\x1e" || c === "\x1f"

/** What the scan carries from one line to the next: an open block comment, an open template string. */
interface Open {
  block: boolean
  template: boolean
}

/** One line's characters scanned as loc.py does: whether it holds code, and whether it holds comment. */
const scan = (line: ReadonlyArray<string>, open: Open): { readonly code: boolean; readonly comment: boolean } => {
  let hasCode = false
  let hasComment = open.block
  let quote: string | undefined = open.template ? "`" : undefined
  const n = line.length
  const startsWith = (s: string, at: number): boolean => line[at] === s[0] && line[at + 1] === s[1]
  let i = 0
  while (i < n) {
    const c = line[i]!
    if (open.block) {
      hasComment = true
      if (startsWith("*/", i)) {
        open.block = false
        i += 2
        continue
      }
      i += 1
      continue
    }
    if (quote !== undefined) {
      hasCode = true
      if (c === "\\") {
        i += 2
        continue
      }
      if (c === quote) {
        quote = undefined
        if (c === "`") open.template = false
      }
      i += 1
      continue
    }
    if (startsWith("//", i)) return { code: hasCode, comment: true }
    if (startsWith("/*", i)) {
      open.block = true
      hasComment = true
      i += 2
      continue
    }
    if (c === "'" || c === "\"" || c === "`") {
      quote = c
      hasCode = true
      if (c === "`") open.template = true
      i += 1
      continue
    }
    if (!isSpace(c)) hasCode = true
    i += 1
  }
  return { code: hasCode, comment: hasComment }
}

/** loc.py's `count`, step for step. */
export const countText = (text: string): Counts => {
  let total = 0
  let blank = 0
  let comment = 0
  const open: Open = { block: false, template: false }
  for (const raw of splitLines(text)) {
    total++
    const line = Array.fromIterable(raw)
    if (Array.every(line, isSpace) && !open.block && !open.template) {
      blank++
      continue
    }
    const seen = scan(line, open)
    if (seen.code) continue
    if (seen.comment) comment++
    else blank++
  }
  return { total, blank, comment, code: total - blank - comment }
}

export const isCounted = (path: Path.Path, file: string): boolean =>
  EXTS.has(path.extname(file)) && !String.endsWith(file, ".d.ts")

/** Python sorts Path objects part by part; comparing the parts gives the same order. */
const byParts = (sep: string): Order.Order<string> => (a, b) => {
  const pa = String.split(a, sep)
  const pb = String.split(b, sep)
  for (let k = 0; k < Math.min(pa.length, pb.length); k++) {
    if (pa[k] !== pb[k]) return pa[k]! < pb[k]! ? -1 : 1
  }
  return pa.length < pb.length ? -1 : pa.length > pb.length ? 1 : 0
}

/** loc.py's `files_under`: a file, or every counted file below a folder, sorted, skipping node_modules, dist, .git. */
export const filesUnder = Effect.fn("bench/loc/filesUnder")(function*(base: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  if (!(yield* fs.exists(base))) return Array.empty<string>()
  if ((yield* fs.stat(base)).type === "File") return Array.of(base)
  const walk = (dir: string): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError> =>
    Effect.flatMap(fs.readDirectoryEntries(dir), (found) =>
      Effect.map(
        Effect.forEach(found, (ent) => {
          const full = path.join(dir, ent.name)
          if (ent.type === "Directory") return SKIP_DIRS.has(ent.name) ? Effect.succeed([]) : walk(full)
          return Effect.succeed(ent.type === "File" && isCounted(path, full) ? [full] : [])
        }, { concurrency: 1 }),
        Array.flatten
      ))
  return Array.sort(yield* walk(base), byParts(path.sep))
})

const decoder = new TextDecoder("utf-8", { fatal: false })
export const countFile = Effect.fn("bench/loc/countFile")(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  return countText(decoder.decode(yield* fs.readFile(file)))
})

export interface Report {
  readonly method: string
  readonly total: DirCounts
  readonly dirs: Record<string, DirCounts>
  readonly files: Record<string, Counts>
}

const add = (into: { files: number; total: number; blank: number; comment: number; code: number }, c: Counts): void => {
  into.files += 1
  into.total += c.total
  into.blank += c.blank
  into.comment += c.comment
  into.code += c.code
}

/** loc.py's `main` with --json: per file, per folder (aggregated `depth` levels below each subpath) and the total. */
export const countTree = Effect.fn("bench/loc/countTree")(
  function*(root: string, subs: ReadonlyArray<string> = ["."], depth = 1) {
    const path = yield* Path.Path
    const absRoot = path.resolve(root)
    const files: Record<string, Counts> = {}
    const dirs: Record<string, { files: number; total: number; blank: number; comment: number; code: number }> = {}
    const total = { files: 0, total: 0, blank: 0, comment: 0, code: 0 }
    for (const sub of subs) {
      const base = path.resolve(absRoot, sub)
      const subParts = sub === "." ? 0 : Array.filter(String.split(sub, "/"), (p) => p !== "" && p !== ".").length
      for (const file of yield* filesUnder(base)) {
        const c = yield* countFile(file)
        const rel = path.relative(absRoot, file)
        files[rel] = c
        const parts = String.split(rel, path.sep)
        const key = Array.join(Array.take(parts, Math.min(parts.length - 1, subParts + depth)), "/") || rel
        add(dirs[key] ??= { files: 0, total: 0, blank: 0, comment: 0, code: 0 }, c)
        add(total, c)
      }
    }
    return { method: "loc.py: code = total - blank - comment-only lines", total, dirs, files } satisfies Report
  }
)
