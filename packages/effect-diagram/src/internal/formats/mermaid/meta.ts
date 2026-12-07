/**
 * Shared pattern constructors and declarative front-matter field helpers for Mermaid grammars. Schema-free.
 */
import type * as Grammar from "../../../Grammar.ts"
import type * as Layout from "../../../Layout.ts"
import { defined, lossy, oneLine } from "./text.ts"

export type Titled = { readonly title?: string | undefined; readonly description?: string | undefined }
type KeysOf<M, V> = { [K in keyof M]-?: [Exclude<M[K], undefined>] extends [V] ? K : never }[keyof M] & string
type NumOpts = {
  readonly min?: number
  readonly max?: number
  readonly scale?: number
  readonly round?: "floor" | "round"
}

// dprint-ignore: a table
export const DIRECTIONS: Readonly<Record<string, Layout.Direction>> = {
  TB: "TB", TD: "TB", BT: "BT", LR: "LR", RL: "RL", v: "TB", "^": "BT", ">": "LR", "<": "RL"
}
const META = /^(?:title\s+(.*)|accTitle\s*:\s*(.*)|accDescr\s*(?::\s*(.*)|\{([^}]*)\}))$/s

export const readMeta = <S extends Titled>(s: S, t: string): S | undefined => {
  const meta = META.exec(t)
  if (!meta) return undefined
  const [, title, acc, said, block] = meta
  return title !== undefined || acc !== undefined
    ? { ...s, title: (title ?? acc ?? "").trim() }
    : { ...s, description: (said ?? block ?? "").trim().replace(/\n\s+/g, "\n") }
}

export const rest = <S>(
  word: string,
  read: (s: S, rest: string, cx: Grammar.Context<S>) => S | void
): Grammar.Pattern<S> => ({ pattern: `${word} {rest:Rest}`, read: (s, v, cx) => read(s, String(v["rest"] ?? ""), cx) })

export const stmt = <S>(read: (s: S, text: string, cx: Grammar.Context<S>) => S | void): Grammar.Pattern<S> => ({
  pattern: "{s:Rest}",
  read: (s, v, cx) => read(s, String(v["s"] ?? ""), cx)
})

export const header = <S>(...words: ReadonlyArray<string>): Grammar.Pattern<S> => ({
  pattern: "{kw}",
  slots: { kw: { _tag: "Word", of: words } },
  read: () => {}
})

export const directedHeader = <S>(
  words: ReadonlyArray<string>,
  set: (s: S, d: Layout.Direction, kw: string, cx: Grammar.Context<S>) => void,
  onWord?: (s: S, kw: string, cx: Grammar.Context<S>) => void
): Grammar.Pattern<S> => ({
  pattern: "{kw}{rest:Rest}",
  slots: { kw: { _tag: "Word", of: words } },
  read: (s, v, cx) => {
    const [kw, d] = [String(v["kw"]), String(v["rest"] ?? "").trim()]
    onWord?.(s, kw, cx)
    if (d === "") return
    const dir = DIRECTIONS[d]
    if (dir) set(s, dir, kw, cx)
    else cx.fail(`expected a direction (TB, TD, BT, LR or RL), found "${d}"`)
  }
})

export const direction = <S>(set: (s: S, d: Layout.Direction, cx: Grammar.Context<S>) => void): Grammar.Pattern<S> => ({
  pattern: "direction {d:Word}",
  slots: { d: { _tag: "Word", of: ["TB", "TD", "BT", "LR", "RL"] } },
  read: (s, v, cx) => set(s, DIRECTIONS[String(v["d"])] ?? "TB", cx)
})

export const skipLine = <S>(word: string, msg?: (rest: string) => string): Grammar.Pattern<S> =>
  rest<S>(word, (_, t, cx) => lossy(cx, msg ? msg(t) : `${word} lines are not kept`))

export const title = <S extends Titled>(map: (s: string) => string = (s) => s): Grammar.Pattern<S> => ({
  pattern: "title {t:Rest}",
  read: (s, v) => ({ ...s, title: map(String(v["t"])) })
})

export const accTitle = <S extends Titled>(ifMissing = false): Grammar.Pattern<S> => ({
  pattern: "accTitle:{t:Rest}",
  read: (s, v, cx) =>
    ifMissing && s.title !== undefined
      ? lossy(cx, "accTitle is kept only when there is no title")
      : { ...s, title: String(v["t"]).trim() }
})

export const accDescr = <S extends Titled>(
  stripBlank = false,
  map: (s: string) => string = (s) => s
): Grammar.Pattern<S> => ({
  pattern: "accDescr{t:Rest}",
  read: (s, v) => {
    const t = String(v["t"]).trim()
    if (!stripBlank) return { ...s, description: map(t.replace(/^:|^\{([\s\S]*)\}$/, "$1").trim()) }
    const block = /^\{([\s\S]*)\}$/.exec(t)?.[1]?.split("\n").map((l) => l.trim()).filter(Boolean)
    return { ...s, description: map(block?.join("\n") ?? t.replace(/^:\s*/, "")) }
  }
})

export const titles = <S extends Titled>(
  mapTitle: (s: string) => string = (s) => s,
  mapDescr: (s: string) => string = (s) => s
): ReadonlyArray<Grammar.Pattern<S>> => [{
  pattern: "{kw}{text:Rest}",
  slots: { kw: { _tag: "Word", of: ["title", "accTitle"] } },
  read: (s, v, cx) =>
    v["kw"] === "title" || s.title === undefined
      ? { ...s, title: mapTitle(String(v["text"] ?? "").trim().replace(/^:\s*/, "")) }
      : lossy(cx, "accTitle is kept only when there is no title")
}, accDescr<S>(true, mapDescr)]

export const plainFront = (m: Titled, extra?: Record<string, unknown>): Record<string, unknown> => ({
  ...(m.title === undefined ? {} : { title: m.title }),
  ...(m.description === undefined ? {} : { description: m.description }),
  ...extra
})

export const chartFront = (m: Titled, section?: string, config?: Readonly<Record<string, unknown>>) => {
  const kept = config && defined({ ...config })
  return {
    ...(m.title !== undefined && !oneLine(m.title) ? { title: m.title } : {}),
    ...(m.description !== undefined && !oneLine(m.description) ? { description: m.description } : {}),
    ...(section && kept ? { config: { [section]: kept } } : {})
  }
}

export const writeChartMeta = (m: Titled, w: Grammar.Writer, fmt: (s: string) => string = (s) => s): void => {
  if (oneLine(m.title)) w.line(`title ${fmt(m.title)}`)
  if (oneLine(m.description)) w.line(`accDescr: ${m.description}`)
}

export const writeDescr = (m: Titled, w: Grammar.Writer): void => {
  if (m.description !== undefined && !m.description.includes("\n")) w.line(`accDescr: ${m.description}`)
}

export const num = <M, K extends KeysOf<M, number>>(key: K, o?: NumOpts): Grammar.FrontField<M> => ({
  read: (m, v) => {
    if (typeof v !== "number" || !Number.isFinite(v) || (o?.min !== undefined && v < o.min)) return undefined
    const s = (o?.max === undefined ? v : Math.min(v, o.max)) * (o?.scale ?? 1)
    return { ...m, [key]: o?.round === "floor" ? Math.floor(s) : o?.round === "round" ? Math.round(s) : s }
  },
  write: (m) => {
    const v = m[key]
    return typeof v !== "number" ? undefined : o?.scale === undefined ? v : v / o.scale
  }
})

export const bool = <M, K extends KeysOf<M, boolean>>(key: K, omitWhen?: boolean): Grammar.FrontField<M> => ({
  read: (m, v) => (typeof v === "boolean" ? (v === omitWhen ? m : { ...m, [key]: v }) : undefined),
  write: (m) => m[key]
})

export const str = <M, K extends KeysOf<M, string>>(key: K): Grammar.FrontField<M> => ({
  read: (m, v) => (typeof v === "string" ? { ...m, [key]: v } : undefined),
  write: (m) => m[key]
})

export const oneOf = <
  M,
  A extends string,
  K extends { [P in keyof M]-?: [A] extends [Exclude<M[P], undefined>] ? P : never }[keyof M] & string
>(
  key: K,
  values: ReadonlyArray<A>,
  def?: string
): Grammar.FrontField<M> => ({
  read: (m, v) => {
    if (typeof v !== "string") return undefined
    const hit = values.find((x) => x === v)
    return hit !== undefined ? { ...m, [key]: hit } : v === def ? m : undefined
  },
  write: (m) => m[key]
})
