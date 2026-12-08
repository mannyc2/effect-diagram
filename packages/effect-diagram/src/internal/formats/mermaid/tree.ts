/**
 * Shared indent-stack Mermaid helpers for tree grammars (`treemap`, `treeview`, `ishikawa`, `mindmap`).
 */
import type * as Grammar from "../../../Grammar.ts"
import type * as Problem from "../../../Problem.ts"
import { kidsOf } from "../../kits/tree.ts"
import { lossy, uniqueId } from "./text.ts"

export interface TreeState<T> {
  title?: string | undefined
  description?: string | undefined
  base?: number | undefined
  headed?: boolean | undefined
  readonly items: Array<T>
  readonly spans: Array<Problem.Span>
  readonly open: Array<{ readonly id: string; readonly level: number }>
  readonly ids: Set<string>
}

export const initTree = <T>(): TreeState<T> => ({ items: [], spans: [], open: [], ids: new Set() })

export const pushTree = <T>(s: TreeState<T>, level: number, raw: string, open = true) => {
  while ((s.open.at(-1)?.level ?? -Infinity) >= level) s.open.pop()
  const parent = s.open.at(-1)?.id
  const id = uniqueId(s.ids, raw)
  if (open) s.open.push({ id, level })
  return [id, parent] as const
}

export const onceHeader = <S extends { headed?: boolean | undefined }>(
  words: ReadonlyArray<string>,
  what: string
): Grammar.Pattern<S> => ({
  pattern: "{kw}",
  slots: { kw: { _tag: "Word", of: words } },
  read: (s, _, cx) => (s.headed ? cx.fail(`${words[0]} is the header, not ${what}`) : void (s.headed = true))
})

export const checkId = (readBack: string, orig: string, coll: string, report: Grammar.Report): void => {
  if (readBack !== orig) lossy({ report }, `${orig} reads back as ${readBack}`, `/${coll}/${orig}`)
}

export const writeTree = <T extends { readonly id: string; readonly parent?: string | undefined }>(
  items: ReadonlyArray<T>,
  each: (item: T, walkKids: () => void, hasKids: boolean, next: (raw: string) => string) => void
): void => {
  const kids = kidsOf(items)
  const given = new Set<string>()
  const next = (raw: string) => uniqueId(given, raw)
  const walk = (n: T): void => {
    const children = kids.get(n.id) ?? []
    each(n, () => children.forEach(walk), children.length > 0, next)
  }
  for (const root of kids.get(undefined) ?? []) walk(root)
}
