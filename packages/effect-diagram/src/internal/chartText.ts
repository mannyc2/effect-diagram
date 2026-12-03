/**
 * What the chart readers share: `title`, `accTitle` and `accDescr` lines, a quoted label, a number Mermaid reads
 * back, and the front matter a chart writes for what its lines cannot hold. Plain.
 */
import type * as Grammar from "../Grammar.ts"

type Doc = { readonly title?: string | undefined; readonly description?: string | undefined }

const one = (s: string | undefined): s is string => s !== undefined && s !== "" && !s.includes("\n")

/** `title ...`: the chart's title (one written on several lines goes to front matter). */
export const title = <M extends Doc>(): Grammar.Pattern<M> => ({
  pattern: "title {t:Rest}",
  slots: {},
  read: (m, v) => ({ ...m, title: String(v["t"]) }),
  print: (m) => (one(m.title) ? [{ t: m.title }] : [])
})

/** `accTitle: ...`: the title when there is none, else reported (the model holds one title). */
export const accTitle = <M extends Doc>(): Grammar.Pattern<M> => ({
  pattern: "accTitle :{t:Rest}",
  slots: {},
  read: (m, v, cx) => {
    if (m.title === undefined) return { ...m, title: String(v["t"]) }
    cx.report({ code: "lossy", severity: "info", at: "", message: "accTitle is kept only when there is no title" })
    return m
  }
})

/** `accDescr: ...` or `accDescr { ... }`: the description (one on several lines is written as front matter). */
export const accDescr = <M extends Doc>(): Grammar.Pattern<M> => ({
  pattern: "accDescr{t:Rest}",
  slots: {},
  read: (m, v) => {
    const t = String(v["t"]).trim()
    const block = /^\{([\s\S]*)\}$/.exec(t)?.[1]
    const lines = block?.split("\n").map((l) => l.trim()).filter((l) => l !== "")
    return { ...m, description: lines?.join("\n") ?? t.replace(/^:\s*/, "") }
  },
  print: (m) => (one(m.description) ? [{ t: `: ${m.description}` }] : [])
})

/** A label as the grammar's `Label` slot reads it back: quoted, with `\` and `"` escaped. */
export const quote = (s: string): string => `"${s.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`

/** A number as the `Number` slot reads it: no exponent (from 10²¹ up a number is a whole one, written out). */
export const written = (v: number): string => {
  const s = String(v)
  if (!s.includes("e")) return s
  return Math.abs(v) >= 1e21 ? BigInt(v).toString() : v.toFixed(20).replace(/\.?0+$/, "")
}

/** Front matter for a title or description on several lines, and the chart's own `config` section when it has one. */
export const front = (m: Doc, section: string, config: Readonly<Record<string, unknown>>) => {
  const kept = Object.entries(config).filter(([, v]) => v !== undefined)
  return {
    ...(m.title !== undefined && !one(m.title) ? { title: m.title } : {}),
    ...(m.description !== undefined && !one(m.description) ? { description: m.description } : {}),
    ...(kept.length > 0 ? { config: { [section]: Object.fromEntries(kept) } } : {})
  }
}
