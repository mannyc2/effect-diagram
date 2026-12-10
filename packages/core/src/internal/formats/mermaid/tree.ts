/**
 * Shared indent-stack Mermaid helpers for tree grammars (`treemap`, `treeview`, `ishikawa`, `mindmap`).
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import { kidsOf } from "../../../kit/Tree.ts"
import { lossy, uniqueId } from "./text.ts"

/** A tree grammar's state while it reads an indented outline: its items so far and the ones still open. */
export interface TreeState<T> {
  /** The title read so far. */
  title?: string | undefined
  /** The description read so far. */
  description?: string | undefined
  /** The first item's indent: levels count from it. */
  base?: number | undefined
  /** Whether the header line was read (`onceHeader`). */
  headed?: boolean | undefined
  /** The items read, in order. */
  readonly items: Array<T>
  /** Each item's span, by its index. */
  readonly spans: Array<Problem.Span>
  /** The items still open, outermost first, with their levels: a deeper line's parent is the last. */
  readonly open: Array<{ readonly id: string; readonly level: number }>
  /** The ids taken. */
  readonly ids: Set<string>
}

/** A tree state with nothing read. */
export const initTree = <T>(): TreeState<T> => ({ items: [], spans: [], open: [], ids: new Set() })

/**
 * An item at `level`: closes the open items at that level or deeper, takes a unique id from `raw` (`uniqueId`), and
 * returns it with its parent's, the last item still open. `open` leaves it open for deeper lines.
 */
export const pushTree = <T>(s: TreeState<T>, level: number, raw: string, open = true) => {
  while ((s.open.at(-1)?.level ?? -Infinity) >= level) s.open.pop()
  const parent = s.open.at(-1)?.id
  const id = uniqueId(s.ids, raw)
  if (open) s.open.push({ id, level })
  return [id, parent] as const
}

/** A header that may come once: a second fails the line as `<words[0]> is the header, not <what>`. */
export const onceHeader = <S extends { headed?: boolean | undefined }>(
  words: ReadonlyArray<string>,
  what: string
): Grammar.Pattern<S> => ({
  pattern: "{kw}",
  slots: { kw: { _tag: "Word", of: words } },
  read: (s, _, cx) => (s.headed ? cx.fail(`${words[0]} is the header, not ${what}`) : void (s.headed = true))
})

/** Reports `lossy` when the id `orig` reads back as another (`readBack`), at its pointer in `coll`. */
export const checkId = (readBack: string, orig: string, coll: string, report: Grammar.Report): void => {
  if (readBack !== orig) lossy({ report }, `${orig} reads back as ${readBack}`, `/${coll}/${orig}`)
}

/**
 * Walks a parent-map tree from its roots, depth first (`kidsOf`): `each` gets an item, a call that walks its children,
 * whether it has any, and a unique-id maker for what it writes.
 */
export const writeTree = <T extends { readonly id: string; readonly parent?: string | undefined }>(
  items: ReadonlyArray<T>,
  each: (item: T, walkKids: () => void, hasKids: boolean, next: (raw: string) => string) => void
): void => {
  const kids = kidsOf(items)
  const given = new Set<string>()
  const next = (raw: string) => uniqueId(given, raw)
  const walk = (n: T): void => {
    const children = kids.get(n.id) ?? []
    each(n, () => Array.forEach(children, walk), children.length > 0, next)
  }
  for (const root of kids.get(undefined) ?? []) walk(root)
}
