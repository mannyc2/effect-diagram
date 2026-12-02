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
import * as fs from "node:fs"
import * as path from "node:path"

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
  const lines = text.split(LINE_BREAK)
  if (lines.length > 0 && lines[lines.length - 1] === "" && LINE_BREAK.test(text.slice(-2))) lines.pop()
  return lines
}

const isSpace = (c: string): boolean => /\s/u.test(c) || c === "\x1c" || c === "\x1d" || c === "\x1e" || c === "\x1f"

/** loc.py's `count`, step for step. */
export const countText = (text: string): Counts => {
  let total = 0
  let blank = 0
  let comment = 0
  let inBlock = false
  let inTemplate = false
  for (const raw of splitLines(text)) {
    total++
    const line = Array.from(raw)
    if (line.every(isSpace) && !inBlock && !inTemplate) {
      blank++
      continue
    }
    let hasCode = false
    let hasComment = inBlock
    let quote: string | undefined = inTemplate ? "`" : undefined
    const n = line.length
    const startsWith = (s: string, at: number): boolean => line[at] === s[0] && line[at + 1] === s[1]
    let i = 0
    while (i < n) {
      const c = line[i]!
      if (inBlock) {
        hasComment = true
        if (startsWith("*/", i)) {
          inBlock = false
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
          if (c === "`") inTemplate = false
        }
        i += 1
        continue
      }
      if (startsWith("//", i)) {
        hasComment = true
        break
      }
      if (startsWith("/*", i)) {
        inBlock = true
        hasComment = true
        i += 2
        continue
      }
      if (c === "'" || c === "\"" || c === "`") {
        quote = c
        hasCode = true
        if (c === "`") inTemplate = true
        i += 1
        continue
      }
      if (!isSpace(c)) hasCode = true
      i += 1
    }
    if (hasCode) {
      // code
    } else if (hasComment) comment++
    else blank++
  }
  return { total, blank, comment, code: total - blank - comment }
}

export const isCounted = (file: string): boolean => EXTS.has(path.extname(file)) && !file.endsWith(".d.ts")

/** loc.py's `files_under`: a file, or every counted file below a folder, sorted, skipping node_modules, dist, .git. */
export const filesUnder = (base: string): Array<string> => {
  if (!fs.existsSync(base)) return []
  if (fs.statSync(base).isFile()) return [base]
  const out: Array<string> = []
  const walk = (dir: string): void => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name)
      if (ent.isDirectory()) {
        if (!SKIP_DIRS.has(ent.name)) walk(full)
      } else if (ent.isFile() && isCounted(full)) out.push(full)
    }
  }
  walk(base)
  // Python sorts Path objects part by part; comparing the parts gives the same order.
  return out.sort((a, b) => {
    const pa = a.split(path.sep)
    const pb = b.split(path.sep)
    for (let k = 0; k < Math.min(pa.length, pb.length); k++) {
      if (pa[k] !== pb[k]) return pa[k]! < pb[k]! ? -1 : 1
    }
    return pa.length - pb.length
  })
}

const decoder = new TextDecoder("utf-8", { fatal: false })
export const countFile = (file: string): Counts => countText(decoder.decode(fs.readFileSync(file)))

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
export const countTree = (root: string, subs: ReadonlyArray<string> = ["."], depth = 1): Report => {
  const absRoot = path.resolve(root)
  const files: Record<string, Counts> = {}
  const dirs: Record<string, { files: number; total: number; blank: number; comment: number; code: number }> = {}
  const total = { files: 0, total: 0, blank: 0, comment: 0, code: 0 }
  for (const sub of subs) {
    const base = path.resolve(absRoot, sub)
    const subParts = sub === "." ? 0 : sub.split("/").filter((p) => p !== "" && p !== ".").length
    for (const file of filesUnder(base)) {
      const c = countFile(file)
      const rel = path.relative(absRoot, file)
      files[rel] = c
      const parts = rel.split(path.sep)
      const key = parts.slice(0, Math.min(parts.length - 1, subParts + depth)).join("/") || rel
      add(dirs[key] ??= { files: 0, total: 0, blank: 0, comment: 0, code: 0 }, c)
      add(total, c)
    }
  }
  return { method: "loc.py: code = total - blank - comment-only lines", total, dirs, files }
}
