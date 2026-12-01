/**
 * What the presenter's code does, one top-level declaration at a time, for the split between the core and the
 * presenter (REDESIGN.md at f57f40e5a, "One board"). Each declaration in this package's `src` and `src/internal` is
 * one of these:
 *
 * - a **view**: it draws HTML, through `View` or the html module's `Html`, or the `h` it's handed;
 * - **Effect UI's state**: it uses another of Effect UI's names, such as a Command, a mount, a Subscription,
 *   `UiSchema` or `Component`;
 * - **browser**: it uses the browser and nothing of Effect UI, such as `ResizeObserver` or `document`;
 * - **plain**: it uses neither, so it's logic the core could hold, unless it's what Effect UI asks of a binding;
 * - a **type**: a type alias or an interface.
 *
 * The package's TypeScript is 7's native port, which has no JavaScript API to parse with, so this reads the
 * formatted source itself. It blanks comments, strings and regular expressions. A declaration then runs from a line
 * that starts with a word in the first column to the next one, so a curried function's next arrow, which the
 * formatter starts in the first column, stays in its declaration. A name is matched wherever it's written, a
 * property's name included, so `element.closest(...)` counts as the browser, but a name the file imports is its
 * own, such as Paint's type `Element`.
 *
 * test/Presenters.test.ts holds the presenter to no browser code, and to no plain logic but what Effect UI asks of a
 * binding, by name. `bun test/ui/declarations.ts` prints the presenter's lines of each kind, and its largest plain and
 * browser declarations.
 */
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

export type Kind = "view" | "state" | "browser" | "plain" | "type"

export type Declaration = Readonly<{ file: string; name: string; line: number; lines: number; kind: Kind }>

/** The folders this measures, from the package's root: its entry's modules, and its elements under src/internal. */
export const FOLDERS = ["src/ui", "src/ui/internal"]

/** The browser's names, besides Effect UI's: what a declaration that runs only in a browser uses. */
const BROWSER = new Set([
  "document", "window", "navigator", "performance", "matchMedia", "getComputedStyle", "requestAnimationFrame",
  "cancelAnimationFrame", "Element", "HTMLElement", "SVGElement", "SVGGraphicsElement", "HTMLCanvasElement",
  "OffscreenCanvas", "DOMRect", "getBoundingClientRect", "querySelector", "querySelectorAll", "closest",
  "setPointerCapture", "ResizeObserver", "MutationObserver", "IntersectionObserver", "Event", "PointerEvent",
  "KeyboardEvent", "MouseEvent", "Blob", "ClipboardItem", "Image", "fonts"
])

/** Characters after which a `/` starts a regular expression, not a division. */
const BEFORE_PATTERN = "(,=:[!&|?{};+-*%<>~^"

/** The source with every comment, string and regular expression blanked to spaces, its lines kept. */
export const blanked = (text: string): string => {
  const out = text.split("")
  const blank = (from: number, to: number) => {
    for (let at = from; at < to; at++) if (out[at] !== "\n") out[at] = " "
  }
  /** The brace depth at each `${` still open, so its `}` is told from a block's. */
  const holes: Array<number> = []
  let depth = 0
  let last = ""
  let at = 0
  while (at < text.length) {
    const char = text[at]!
    const next = text[at + 1]
    if (char === "/" && next === "/") {
      const end = text.indexOf("\n", at)
      const stop = end === -1 ? text.length : end
      blank(at, stop)
      at = stop
      continue
    }
    if (char === "/" && next === "*") {
      const end = text.indexOf("*/", at + 2)
      const stop = end === -1 ? text.length : end + 2
      blank(at, stop)
      at = stop
      continue
    }
    if (char === "'" || char === '"') {
      let end = at + 1
      while (end < text.length && text[end] !== char && text[end] !== "\n") end += text[end] === "\\" ? 2 : 1
      blank(at + 1, end)
      at = end + 1
      last = char
      continue
    }
    if (char === "`" || (char === "}" && holes.length > 0 && holes[holes.length - 1] === depth)) {
      if (char === "}") holes.pop()
      let end = at + 1
      while (end < text.length && text[end] !== "`" && !(text[end] === "$" && text[end + 1] === "{")) end += text[end] === "\\" ? 2 : 1
      blank(at + 1, end)
      if (text[end] === "$") {
        holes.push(depth)
        at = end + 2
        last = "{"
        continue
      }
      at = end + 1
      last = "`"
      continue
    }
    if (char === "/" && (last === "" || BEFORE_PATTERN.includes(last) || /\b(?:return|typeof)$/.test(text.slice(Math.max(0, at - 8), at).trimEnd()))) {
      let end = at + 1
      let inClass = false
      while (end < text.length && text[end] !== "\n") {
        const each = text[end]
        if (each === "\\") {
          end += 2
          continue
        }
        if (each === "[") inClass = true
        else if (each === "]") inClass = false
        else if (each === "/" && !inClass) break
        end++
      }
      blank(at + 1, end)
      at = end + 1
      last = "/"
      continue
    }
    if (char === "{") depth++
    if (char === "}") depth--
    if (!/\s/.test(char)) last = char
    at++
  }
  return out.join("")
}

/** The names an import brings into the file: `{ a, b as c }`, `* as N`, a default, each without `type`. */
const localNames = (clause: string): ReadonlyArray<string> =>
  clause
    .replace(/[{}]/g, ",")
    .split(",")
    .map((part) => part.trim().replace(/^type\s+/, ""))
    .filter((part) => part !== "" && part !== "type")
    .map((part) => /\bas\s+([\w$]+)$/.exec(part)?.[1] ?? part)

/** Each name a file imports, by the module it's from. */
const imported = (text: string): ReadonlyMap<string, string> => {
  const names = new Map<string, string>()
  // The clause holds no quote, so a match never runs on past one import's module into the next import.
  for (const match of text.matchAll(/^import\s+(?:type\s+)?([^"']*?)\s+from\s+["']([^"']+)["']/gm)) {
    for (const name of localNames(match[1]!)) names.set(name, match[2]!)
  }
  return names
}

/** The modules whose names are Effect UI's: its core and its html module. */
const EFFECT_UI = new Set(["@effect/ui", "@effect/ui/html"])

/** Effect UI's names a view writes with: `View`, for an element's helper and children, and the html module's `Html`. */
const VIEW = new Set(["View", "Html"])

/** Each of Effect UI's names in a file, as a view's or as state's. */
const effectUiNames = (names: ReadonlyMap<string, string>): ReadonlyMap<string, "view" | "state"> =>
  new Map(
    [...names].flatMap(([name, module]) => (EFFECT_UI.has(module) ? [[name, VIEW.has(name) ? "view" : "state"] as const] : []))
  )

const NAMED = /^(?:export\s+)?(?:declare\s+)?(?:default\s+)?(?:async\s+)?(?:const|let|var|function\*?|class|type|interface|enum)\s+([\w$]+)/

/** One file's top-level declarations, each with what it does. */
export const declarations = (path: string): ReadonlyArray<Declaration> => declarationsOf(path.split("/").pop()!, readFileSync(path, "utf8"))

/** The top-level declarations of a file's text, each with what it does. */
export const declarationsOf = (file: string, text: string): ReadonlyArray<Declaration> => {
  const own = imported(text)
  const names = effectUiNames(own)
  const lines = blanked(text).split("\n")
  const starts = lines.flatMap((line, index) => (/^[\w$@]/.test(line) ? [index] : []))
  return starts.flatMap((start, index): ReadonlyArray<Declaration> => {
    let end = (starts[index + 1] ?? lines.length) - 1
    while (end > start && lines[end]!.trim() === "") end--
    const code = lines.slice(start, end + 1).join("\n")
    if (/^(?:import\b|export\s+(?:\*|\{[^}]*\}\s+from|type\s+\{[^}]*\}\s+from))/.test(code)) return []
    const name = NAMED.exec(code)?.[1] ?? code.slice(0, 24).trim()
    const used = new Set(code.match(/[A-Za-z_$][\w$]*/g) ?? [])
    const draws = /(?:^|[^\w$.])h\./m.test(code) || [...used].some((each) => names.get(each) === "view")
    const kind: Kind = /^(?:export\s+)?(?:declare\s+)?(?:type|interface)\s/.test(code)
      ? "type"
      : draws
        ? "view"
        : [...used].some((each) => names.get(each) === "state")
          ? "state"
          : [...used].some((each) => BROWSER.has(each) && !own.has(each))
            ? "browser"
            : "plain"
    return [{ file, name, line: start + 1, lines: end - start + 1, kind }]
  })
}

/** Every declaration of the presenter, read from the package's root. */
export const presenter = (root: string): ReadonlyArray<Declaration> =>
  FOLDERS.flatMap((folder) =>
    readdirSync(join(root, folder))
      .filter((name) => name.endsWith(".ts"))
      .sort()
      .flatMap((name) => declarations(join(root, folder, name)))
  )

/** The lines of each kind. */
export const totals = (all: ReadonlyArray<Declaration>): Readonly<Record<Kind, number>> => {
  const sums: Record<Kind, number> = { view: 0, state: 0, browser: 0, plain: 0, type: 0 }
  for (const each of all) sums[each.kind] += each.lines
  return sums
}

if (import.meta.main) {
  const all = presenter(join(import.meta.dir, "../.."))
  console.log(totals(all))
  for (const kind of ["plain", "browser"] as const) {
    const largest = all.filter((each) => each.kind === kind).sort((a, b) => b.lines - a.lines).slice(0, 12)
    console.log(kind, largest.map((each) => `${each.file}:${each.line} ${each.name} ${each.lines}`).join("; "))
  }
}
