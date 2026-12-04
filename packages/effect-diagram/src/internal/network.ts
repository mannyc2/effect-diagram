/**
 * `Diagram.network`: any model drawn from its catalog alone, for a type with no drawing of its own. A part of an edge
 * collection whose ends are refs (`end: "from"` and `"to"`) is a line between the parts they name; every other part is
 * a box with its label (the collection's `label` field, else its id), and a part whose `parent` ref names another sits
 * inside it, which becomes a frame with its label as the caption. Laid out by the type's engine (the first, unless the
 * settings name another) with the settings' direction and spacing; plain. A line whose end names no box, a parent that
 * names none or holds the part itself, and a part the engine gave no place are left out and reported `omitted`; every
 * layout rule comes back `unhonored`.
 */
import type * as Diagram from "../Diagram.ts"
import type * as Layout from "../Layout.ts"
import type * as Part from "../Part.ts"
import type * as Problem from "../Problem.ts"
import type * as Scene from "../Scene.ts"
import type * as Text from "../Text.ts"
import * as Compose from "./compose.ts"
import * as Keys from "./keys.ts"
import * as Run from "./run.ts"
import * as Scenes from "./scene.ts"

export const draw = (
  catalog: Part.Catalog,
  model: unknown,
  context: Diagram.Context,
  description: string
): Run.Run<Scene.Scene> => {
  const { look, settings } = context
  const [font, colls] = [look.metrics.font, Keys.collsOf(catalog)]
  const small = { ...font, size: 12 }
  const wrap = context.width === undefined ? undefined : Math.max(96, context.width / 4)
  const measure = (text: string, f: Text.Font) => context.measure({ text, font: f, maxWidth: wrap })
  const lost: Array<Problem.Problem> = []
  const omit = (at: string, message: string) => {
    lost.push({ code: "omitted", severity: "warning", at: `/${at}`, message })
  }
  const parts = catalog.collections.flatMap((c, i) => {
    const elements = Keys.elementsOf(model, c.key)
    const coll: Keys.Coll = colls[i] ?? c
    return Keys.keysOf(elements, coll).map((id, j) => {
      const e: Keys.Rec = Keys.isRec(elements[j]) ? elements[j] : {}
      const said = e[c.label ?? ""]
      const label = typeof said === "string" && said !== "" ? said : undefined
      return { c, id, key: `${c.key}/${id}`, e, line: c.role === "edge" && coll.ends !== undefined, label }
    })
  })
  const boxes = new Map(parts.flatMap((p) => (p.line ? [] : [[p.key, { p, text: measure(p.label ?? p.id, font) }]])))
  const size = (box: Text.Box, w: number, h: number) => ({ width: box.width + w, height: box.height + h })
  /** The box a part's ref field names, by the catalog's site for the field `pick` finds. */
  const named = (p: (typeof parts)[number], pick: (r: Part.RefSite) => boolean) => {
    const s = catalog.refs.find((r) => r.from === p.c.key && r.at.length === 1 && pick(r))
    const v = s === undefined ? undefined : p.e[s.at[0] ?? ""]
    const to = typeof v === "string" ? s?.to.map((t) => `${t}/${v}`).find((k) => boxes.has(k)) : undefined
    return { to, given: typeof v === "string" ? v : undefined, at: `${p.key}/${s?.at[0]}` }
  }
  const parent = new Map<string, string>()
  for (const { p } of boxes.values()) {
    const up = named(p, (r) => r.parent)
    if (up.to !== undefined) parent.set(p.key, up.to)
    else if (up.given !== undefined) omit(up.at, `${p.key} sits in ${up.given}, which names no part: drawn outside`)
    // A parent that leads back to the part would hold it inside itself: it is drawn outside.
    for (let at = parent.get(p.key), n = 0; at !== undefined && n <= boxes.size; at = parent.get(at), n++) {
      if (at !== p.key) continue
      parent.delete(p.key)
      omit(up.at, `${p.key} would sit inside itself: drawn outside`)
    }
  }
  const lines = parts.flatMap((p) => {
    if (!p.line) return []
    const [from, to] = [named(p, (r) => r.end === "from").to, named(p, (r) => r.end === "to").to]
    if (from !== undefined && to !== undefined) {
      return [{ key: p.key, from, to, text: p.label === undefined ? undefined : measure(p.label, small) }]
    }
    omit(p.key, `the line ${p.key} names no part at one end`)
    return []
  })
  const holds = new Set(parent.values())
  const nodes = [...boxes].filter(([key]) => !holds.has(key))
  const groups = [...boxes].filter(([key]) => holds.has(key))
    .map(([key, { p }]) => ({ key, caption: measure(p.label ?? p.id, small) }))
  const graph: Layout.Graph = {
    direction: settings.direction ?? "TB",
    nodes: nodes.map(([id, { text }]) => ({ id, ...size(text, 24, 16), group: parent.get(id) })),
    edges: lines.map((l) => ({ id: l.key, from: l.from, to: l.to, label: l.text && size(l.text, 8, 4) })),
    groups: groups.map((g) => ({ id: g.key, parent: parent.get(g.key), padding: 12, label: size(g.caption, 8, 4) })),
    rules: []
  }
  const picked = Compose.pick(context.engines, settings, context.engines[0] ?? Compose.layered)
  const spacing = { node: settings.spacing?.node ?? 24, rank: settings.spacing?.rank ?? 48, edge: 12 }
  return Run.map(picked.engine.run(graph, spacing), (placed) => {
    const o = 8
    const { radius, stroke } = look.metrics
    const [marks, texts]: [Array<Scene.Mark>, Array<Scene.Mark>] = [[], []]
    const text = (part: string, box: Text.Box, font: Text.Font, x: number, top: number, anchor: "start" | "middle") => {
      const [id, y] = [`${part}#label`, top + box.ascent]
      texts.push({ _tag: "Text", id, role: "label", part, x, y, lines: box.lines, widths: box.widths, font, anchor })
    }
    const rect = (id: string, role: Scene.Role, part: string, at: ReadonlyArray<number>, paint: Scene.Paint) => {
      const [x = 0, y = 0, width = 0, height = 0, radius = 0] = at
      return { _tag: "Rect", id, role, part, x, y, width, height, radius, paint } satisfies Scene.Rect
    }
    groups.forEach(({ key: id, caption }, i) => {
      const [x = NaN, y = NaN, w = NaN, h = NaN] = placed.groups.subarray(4 * i, 4 * i + 4)
      if (![x, y, w, h].every(Number.isFinite)) return omit(id, `${id} has no place`)
      const paint = { fill: "subtle", stroke: "border", strokeWidth: stroke.border }
      marks.push(rect(id, "group", id, [x + o, y + o, w, h, radius.group], paint))
      text(id, caption, small, x + o + 8, y + o + 4, "start")
    })
    lines.forEach((l, i) => {
      const r = placed.routes[i] ?? new Float64Array(0)
      if (r.length < 8 || !r.every(Number.isFinite)) return omit(l.key, `the line ${l.key} has no route`)
      const outline = { points: Array.from(r, (v) => v + o), closed: false }
      const paint = { fill: "none", stroke: "edge", strokeWidth: stroke.edge }
      marks.push({ _tag: "Path", id: l.key, role: "edge", part: l.key, outline, paint })
      if (l.text === undefined) return
      // Where the engine put the label, else halfway along the line.
      const [lx = NaN, ly = NaN] = placed.labels?.subarray(2 * i, 2 * i + 2) ?? []
      const half = Scenes.pointAt(outline, { share: 0.5 }).point
      const [cx, cy] = Number.isFinite(lx + ly) ? [lx + o, ly + o] : [half.x, half.y]
      const { width: w, height: h } = size(l.text, 8, 4)
      texts.push(rect(`${l.key}#back`, "label", l.key, [cx - w / 2, cy - h / 2, w, h, 4], { fill: "canvas" }))
      text(l.key, l.text, small, cx, cy - l.text.height / 2, "middle")
    })
    nodes.forEach(([id, { text: box }], i) => {
      const [x, y] = [(placed.x[i] ?? NaN) + o, (placed.y[i] ?? NaN) + o]
      if (!Number.isFinite(x) || !Number.isFinite(y)) return omit(id, `${id} has no place`)
      const { width: w, height: h } = size(box, 24, 16)
      const paint = { fill: "surface", stroke: "border", strokeWidth: stroke.border }
      marks.push(rect(id, "node", id, [x - w / 2, y - h / 2, w, h, radius.node], paint))
      text(id, box, font, x, y - box.height / 2, "middle")
    })
    const base = Scenes.empty(placed.width + 2 * o, placed.height + 2 * o)
    const title = Keys.valueAt(model, ["title"])
    return {
      ...base,
      type: "network",
      title: typeof title === "string" ? title : "",
      description,
      marks: [...marks, ...texts],
      engine: picked.engine.name,
      layout: [...picked.problems, ...Compose.honorsNone("network", settings.rules)],
      fit: { ...base.fit, problems: lost }
    }
  })
}
