/**
 * Shared indent-stack Mermaid reader and writer helpers for the tree family (`treemap`, `treeview`, `ishikawa`,
 * `mindmap`): id slugging with `_2`/`_3` deduplication, per-read indent stack state, multi-line continuation,
 * pre-order parent-map tree walking, and plain front matter. Schema-free.
 */
import type * as Grammar from "../Grammar.ts"

export interface TreeState<T> {
  base?: number | undefined
  headed?: boolean | undefined
  readonly items: Array<T>
  readonly open: Array<{ readonly id: string; readonly level: number }>
  readonly ids: Set<string>
}

/** Per-read mutable indent state stored in a WeakMap keyed by `cx.state`. */
export const state = <T>() => {
  const by = new WeakMap<object, TreeState<T>>()
  return (cx: { readonly state: Record<string, unknown> }): TreeState<T> => {
    let s = by.get(cx.state)
    if (s === undefined) by.set(cx.state, s = { items: [], open: [], ids: new Set() })
    return s
  }
}

/** A name as a part id: non-id characters become `_`, a leading `-` becomes `_`, empty becomes `_`. */
export const slug = (s: string): string => s.trim().replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^-/, "_") || "_"

/** Allocates a unique id from `raw` inside `ids`, appending `_2`, `_3`, ... on repeats. */
export const uniqueId = (ids: Set<string>, raw: string): string => {
  let id = slug(raw)
  for (let k = 2, first = id; ids.has(id); k++) id = `${first}_${k}`
  ids.add(id)
  return id
}

/** Pops ancestors at or deeper than `level`, allocates a unique id from `raw`, and pushes it when `open` is true. */
export const push = <T>(
  s: TreeState<T>,
  level: number,
  raw: string,
  open = true
): readonly [id: string, parent: string | undefined] => {
  while ((s.open.at(-1)?.level ?? -Infinity) >= level) s.open.pop()
  const parent = s.open.at(-1)?.id
  const id = uniqueId(s.ids, raw)
  if (open) s.open.push({ id, level })
  return [id, parent]
}

/** Joins logical lines while `more(current)` holds. */
export const joinLines = (text: string, more: (line: string) => boolean): Array<Grammar.Line> => {
  const raw = text.split(/\r?\n/)
  const out: Array<Grammar.Line> = []
  for (let i = 0; i < raw.length; i++) {
    const start = i
    let t = raw[i] ?? ""
    while (more(t) && i + 1 < raw.length) t += `\n${raw[++i]}`
    out.push({ line: start + 1, text: t, endLine: i + 1 })
  }
  return out
}

/** A header keyword allowed once at the top of a tree diagram. */
export const onceHeader = <M, T>(
  words: ReadonlyArray<string>,
  of: (cx: Grammar.Context<M>) => TreeState<T>,
  what: string
): Grammar.Pattern<M> => ({
  pattern: "{kw}",
  slots: { kw: { _tag: "Word", of: words } },
  read: (m, _, cx) => {
    const s = of(cx)
    if (s.headed === true) throw new Error(`${words[0]} is the header, not ${what}`)
    s.headed = true
    return m
  }
})

/** Front matter with optional title, description, and caller-supplied extra keys. */
export const front = (
  m: { readonly title?: string | undefined; readonly description?: string | undefined },
  extra?: Record<string, unknown>
): Record<string, unknown> => ({
  ...(m.title === undefined ? {} : { title: m.title }),
  ...(m.description === undefined ? {} : { description: m.description }),
  ...extra
})

/** Reports a `lossy` info problem when the id read back from Mermaid differs from the model's `orig`. */
export const checkId = (readBack: string, orig: string, coll: string, report: Grammar.Report): void => {
  if (readBack !== orig) {
    report({ code: "lossy", severity: "info", at: `/${coll}/${orig}`, message: `${orig} reads back as ${readBack}` })
  }
}

/** Groups `items` by valid parent id (`undefined` for roots, ignoring dangling or self parents). */
export const kidsOf = <T extends { readonly id: string; readonly parent?: string | undefined }>(
  items: ReadonlyArray<T>
): Map<string | undefined, Array<T>> => {
  const ids = new Set(items.map((n) => n.id))
  const kids = new Map<string | undefined, Array<T>>()
  for (const n of items) {
    const p = n.parent !== undefined && n.parent !== n.id && ids.has(n.parent) ? n.parent : undefined
    const list = kids.get(p)
    if (list === undefined) kids.set(p, [n])
    else list.push(n)
  }
  return kids
}

/** Walks `items` pre-order by `parent` (ignoring dangling or self parents) into nested `Grammar.Row`s. */
export const treeRows = <M, T extends { readonly id: string; readonly parent?: string | undefined }>(
  items: ReadonlyArray<T>,
  each: (item: T, walk: () => Array<Grammar.Row<M>>, next: (raw: string) => string) => Grammar.Row<M>
): Array<Grammar.Row<M>> => {
  const kids = kidsOf(items)
  const given = new Set<string>()
  const next = (raw: string) => uniqueId(given, raw)
  const walk = (n: T): Grammar.Row<M> => each(n, () => (kids.get(n.id) ?? []).map(walk), next)
  return (kids.get(undefined) ?? []).map(walk)
}
