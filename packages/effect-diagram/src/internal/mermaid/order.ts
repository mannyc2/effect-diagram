/**
 * Shared order-family Mermaid helpers extracted from `internal/order.ts:326-429` (no `Track`/`Look`/`Scene` imports).
 */
import type * as Grammar from "../../Grammar.ts"
import type * as Layout from "../../Layout.ts"
import { plainFront, type Titled } from "./meta.ts"
import { brs, cleaner, dashSlug, lossy } from "./text.ts"

export type Named = { readonly id: string; readonly name: string }

export const orderFront = (
  m: Titled & { readonly layout?: Layout.Settings | undefined },
  header: ReadonlyArray<string>,
  config?: Readonly<Record<string, unknown>>
): Record<string, unknown> => {
  const { direction, ...rest } = m.layout ?? {}
  const layout = direction !== undefined && header.includes(direction) ? rest : (m.layout ?? {})
  return plainFront(m, { ...(config ? { config } : {}), layout: Object.keys(layout).length === 0 ? undefined : layout })
}

export const section = <S extends { readonly sections?: ReadonlyArray<Named> | undefined }>(): Grammar.Pattern<S> => ({
  pattern: "section {name:Rest}",
  read: (s, v, cx) => {
    const name = brs(String(v["name"] ?? ""))
    const base = dashSlug(name, "section")
    let id = base
    for (let n = 2; (s.sections ?? []).some((x) => x.id === id); n++) id = `${base}-${n}`
    cx.state["section"] = id
    return { ...s, sections: [...(s.sections ?? []), { id, name }] }
  }
})

export const inSection = <S>(cx: Grammar.Context<S>): { readonly section?: string } =>
  typeof cx.state["section"] === "string" ? { section: cx.state["section"] } : {}

export const writeSectioned = <I extends { readonly section?: string | undefined; readonly name: string }>(
  items: ReadonlyArray<I>,
  sections: ReadonlyArray<Named>,
  w: Grammar.Writer,
  writeItem: (item: I) => string,
  report: Grammar.Report
): void => {
  const [said, clean] = [new Set<string>(), cleaner(report)]
  const head = (id: string) => w.line(`section ${clean(sections.find((s) => s.id === id)?.name ?? id, /:/g, "colon")}`)
  let at: string | undefined
  for (const it of items) {
    if (it.section !== at && it.section !== undefined) head(it.section)
    else if (it.section !== at) lossy({ report }, `${it.name} is read back in section ${at}`)
    if (it.section !== undefined) said.add(it.section)
    at = it.section ?? at
    w.line(writeItem(it))
  }
  for (const s of sections) if (!said.has(s.id)) head(s.id)
}
