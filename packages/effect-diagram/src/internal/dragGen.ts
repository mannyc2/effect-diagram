/**
 * The catalog's drags as specs (s1's generator, rewritten onto the algebra): every state is a `fixed` with a guess
 * read from the scene on screen in one pass, or a `vary` with an exact guess. A move offers only what the engine
 * that drew the scene honours (`honors`): a layered engine's ranks and places, an engine that pins a free place, a
 * sequence engine's places in reading order. Plain.
 */
import type * as Part from "../Part.ts"
import type * as Scene from "../Scene.ts"
import * as Core from "./drag.ts"
import * as Keys from "./keys.ts"
import * as Scenes from "./scene.ts"

type Rec = Keys.Rec
type Box = Scene.Box
type Point = Scene.Point
type Spec = Core.Spec
type Choice = Core.Choice

export interface Generated {
  readonly stay: Spec
  readonly into: Spec | undefined
  readonly order: Spec | undefined
  readonly move: Spec | undefined
  readonly value: Spec | undefined
  readonly end: Spec | undefined
  readonly all: Spec
}

const fixed = (state: Choice, guess: Point | undefined): Spec => Core.make({ _tag: "Fixed", state, guess })
const closest = (specs: ReadonlyArray<Spec>, stickiness = 8): Spec | undefined =>
  specs.length === 0 ? undefined : Core.make({ _tag: "Closest", specs, stickiness })
const center = (b: Box): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

/** Layout rules written into the model: earlier move rules on the same parts give way. */
const ruleOps = (model: Rec, rules: ReadonlyArray<Rec>, parts: ReadonlySet<string>): Choice["patch"] => {
  const layout = model["layout"]
  if (!Keys.isRec(layout)) return [{ op: "add", path: "/layout", value: { rules } as never }]
  const existing = layout["rules"]
  if (!Array.isArray(existing)) return [{ op: "add", path: "/layout/rules", value: rules as never }]
  const ops: Array<Choice["patch"][number]> = []
  for (let i = existing.length - 1; i >= 0; i--) {
    const r = existing[i] as Rec
    const targets = r["targets"]
    const pinned = r["_tag"] === "Pin" && typeof r["part"] === "string" && parts.has(r["part"])
    if (
      pinned ||
      ((r["_tag"] === "Order" || r["_tag"] === "Rank") && Keys.isStrings(targets) && targets.some((t) => parts.has(t)))
    ) {
      ops.push({ op: "remove", path: `/layout/rules/${i}` })
    }
  }
  for (const r of rules) ops.push({ op: "add", path: "/layout/rules/-", value: r as never })
  return ops
}

export const generate = (
  catalog: Part.Catalog,
  model: unknown,
  scene: Scene.Scene,
  part: Part.Ref,
  grab: Core.Grab,
  honors: ReadonlyArray<string>
): Generated => {
  const rec = (Keys.isRec(model) ? model : {}) as Rec
  const colls = Keys.collsOf(catalog)
  const cache = new Map<
    string,
    { info: Part.Collection; elements: ReadonlyArray<unknown>; keys: ReadonlyArray<string>; index: Map<string, number> }
  >()
  const collOf = (key: string) => {
    const known = cache.get(key)
    if (known !== undefined) return known
    const info = catalog.collections.find((c) => c.key === key)
    const elements = rec[key]
    if (info === undefined || !Array.isArray(elements)) return undefined
    const keys = Keys.keysOf(elements, colls.find((c) => c.key === key)!)
    const c = { info, elements, keys, index: new Map(keys.map((k, i) => [k, i] as const)) }
    cache.set(key, c)
    return c
  }
  const self = `${part.collection}/${part.id}`
  const name = (c: NonNullable<ReturnType<typeof collOf>>, i: number): string => {
    const e = c.elements[i]
    const v = c.info.label !== undefined && Keys.isRec(e) ? e[c.info.label] : undefined
    return typeof v === "string" && v !== "" ? v : c.keys[i]!
  }
  const stayChoice: Choice = { key: "stay", gesture: "custom", label: "Put it back", patch: [], layout: [] }
  const stay = fixed(stayChoice, undefined)
  const own = collOf(part.collection)
  const i = own?.index.get(part.id)
  if (own === undefined || i === undefined) {
    return { stay, into: undefined, order: undefined, move: undefined, value: undefined, end: undefined, all: stay }
  }
  // One pass over the scene: each part's main mark box.
  const boxes = new Map<string, Box>()
  for (const m of scene.marks) if (m.part !== undefined && m.id === m.part) boxes.set(m.part, Scenes.bounds([m]))
  const element = (Keys.isRec(own.elements[i]) ? own.elements[i] : {}) as Rec
  const label = name(own, i)
  const at = (field: string) => Keys.pointer([part.collection, part.id, field])
  const home = boxes.get(self)

  // Into: a parent reference takes each part of its collections (never the part itself or what it holds), or none.
  const into: Array<Spec> = []
  for (const r of catalog.refs) {
    if (r.from !== part.collection || !r.parent || r.at.length !== 1 || grab.end !== undefined) continue
    const field = r.at[0]!
    const current = element[field]
    const held = new Set<string>([part.id])
    if (r.to.includes(part.collection)) {
      for (let grew = true; grew;) {
        grew = false
        own.elements.forEach((e, j) => {
          const v = Keys.isRec(e) ? e[field] : undefined
          if (typeof v === "string" && held.has(v) && !held.has(own.keys[j]!)) (held.add(own.keys[j]!), (grew = true))
        })
      }
    }
    for (const t of r.to) {
      const target = collOf(t)
      if (target === undefined) continue
      target.keys.forEach((k, j) => {
        if (k === current || (t === part.collection && held.has(k))) return
        const box = boxes.get(`${t}/${k}`)
        into.push(fixed({
          key: `into:${field}:${t}/${k}`,
          gesture: "into",
          label: `Move ${label} into ${name(target, j)}`,
          patch: [{ op: current === undefined ? "add" : "replace", path: at(field), value: k }],
          layout: []
        }, box === undefined ? undefined : center(box)))
      })
    }
    if (r.optional && typeof current === "string") {
      const parent = r.to.map((t) => [t, collOf(t)] as const).find(([, c]) => c?.index.has(current))
      const box = parent === undefined ? undefined : boxes.get(`${parent[0]}/${current}`)
      into.push(fixed(
        {
          key: `into:${field}:-`,
          gesture: "into",
          label: `Move ${label} out of ${
            parent === undefined ? current : name(parent[1]!, parent[1]!.index.get(current)!)
          }`,
          patch: [{ op: "remove", path: at(field) }],
          layout: []
        },
        box === undefined || home === undefined
          ? undefined
          : { x: center(home).x, y: box.y + box.height + home.height / 2 + 16 }
      ))
    }
  }

  // The part's siblings: the parts of its collection that share its parent.
  const parentRef = catalog.refs.find((r) => r.from === part.collection && r.parent && r.at.length === 1)
  const parentOf = (
    j: number
  ) => (parentRef === undefined ? undefined : (own.elements[j] as Rec | undefined)?.[parentRef.at[0]!])
  const siblings: Array<number> = []
  own.elements.forEach((_, j) => {
    if (parentOf(j) === parentOf(i)) siblings.push(j)
  })
  const placed = siblings.map((j) => ({ j, box: boxes.get(`${part.collection}/${own.keys[j]}`) })).filter((
    s
  ): s is { j: number; box: Box } => s.box !== undefined)

  // Order: an ordered collection puts the part before each sibling, or after the last.
  const order: Array<Spec> = []
  if (own.info.order && siblings.length > 1 && grab.end === undefined) {
    const spread = (axis: "x" | "y") => {
      const v = placed.map((s) => s.box[axis] + (axis === "x" ? s.box.width : s.box.height) / 2)
      return v.length === 0 ? 0 : Math.max(...v) - Math.min(...v)
    }
    const along: "x" | "y" = spread("x") >= spread("y") ? "x" : "y"
    const others = siblings.filter((j) => j !== i)
    const ordered = placed.filter((s) => s.j !== i).sort((a, b) => a.box[along] - b.box[along])
    for (let s = 0; s <= others.length; s++) {
      const before = others[s]
      const after = others[s - 1]
      const to: number = before !== undefined ? (before > i ? before - 1 : before) : after! > i ? after! : after! + 1
      if (to === i) continue
      const prev = ordered[s - 1]
      const nextBox = ordered[s]
      const size = along === "x" ? "width" : "height"
      const cross = along === "x" ? "y" : "x"
      const crossSize = along === "x" ? "height" : "width"
      const ref = nextBox ?? prev
      const pos = ref === undefined
        ? undefined
        : prev === undefined
        ? nextBox!.box[along] - 8
        : nextBox === undefined
        ? prev.box[along] + prev.box[size] + 8
        : (prev.box[along] + prev.box[size] + nextBox.box[along]) / 2
      const c = ref === undefined ? undefined : ref.box[cross] + ref.box[crossSize] / 2
      order.push(fixed({
        key: `order:${s}`,
        gesture: "order",
        label: before !== undefined
          ? `Put ${label} before ${name(own, before)}`
          : `Put ${label} after ${name(own, after!)}`,
        patch: [{ op: "remove", path: Keys.pointer([part.collection, i]) }, {
          op: "add",
          path: Keys.pointer([part.collection, to]),
          value: own.elements[i] as never
        }],
        layout: []
      }, pos === undefined || c === undefined ? undefined : along === "x" ? { x: pos, y: c } : { x: c, y: pos }))
    }
  }

  // End: the grabbed end of a line goes to each other part its reference may name.
  const end: Array<Spec> = []
  for (const r of catalog.refs) {
    if (r.from !== part.collection || r.end === undefined || r.end !== grab.end || r.at.length !== 1) continue
    const field = r.at[0]!
    const current = element[field]
    for (const t of r.to) {
      const target = collOf(t)
      if (target === undefined) continue
      target.keys.forEach((k, j) => {
        if (k === current) return
        const box = boxes.get(`${t}/${k}`)
        end.push(fixed({
          key: `end:${field}:${t}/${k}`,
          gesture: "end",
          label: `Connect ${label} ${r.end === "from" ? "from" : "to"} ${name(target, j)}`,
          patch: [{ op: "replace", path: at(field), value: k }],
          layout: []
        }, box === undefined ? undefined : center(box)))
      })
    }
  }

  // Move: a layered engine takes another place in a rank (Order) or another rank (Rank); a free engine moves the
  // part anywhere (Pin); a sequence engine that only orders (rail) takes another place in reading order (Order).
  const move: Array<Spec> = []
  if (own.info.role === "node" && home !== undefined && grab.end === undefined) {
    if (scene.engine === "layered") {
      const dir = directionOf(rec, scene)
      const flow: "x" | "y" = dir === "TB" || dir === "BT" ? "y" : "x"
      const across: "x" | "y" = flow === "y" ? "x" : "y"
      const size = (b: Box, axis: "x" | "y") => (axis === "x" ? b.width : b.height)
      const mid = (b: Box, axis: "x" | "y") => b[axis] + size(b, axis) / 2
      const bands: Array<{ at: number; members: Array<{ j: number; box: Box }> }> = []
      for (const s of [...placed].sort((a, b) => mid(a.box, flow) - mid(b.box, flow))) {
        const last = bands[bands.length - 1]
        if (last !== undefined && Math.abs(mid(s.box, flow) - last.at) <= 2) last.members.push(s)
        else bands.push({ at: mid(s.box, flow), members: [s] })
      }
      for (const band of bands) {
        const members = band.members.filter((s) => s.j !== i).sort((a, b) => mid(a.box, across) - mid(b.box, across))
        const mine = band.members.some((s) => s.j === i)
        const ids = members.map((s) => own.keys[s.j]!)
        const current = mine
          ? band.members.slice().sort((a, b) => mid(a.box, across) - mid(b.box, across)).map((s) => own.keys[s.j]!)
          : []
        for (let s = 0; s <= members.length; s++) {
          const ord = [...ids.slice(0, s), part.id, ...ids.slice(s)]
          if (mine && ord.join("\u0000") === current.join("\u0000")) continue
          const prev = members[s - 1]
          const nxt = members[s]
          const pos = prev === undefined && nxt === undefined
            ? mid(home, across)
            : prev === undefined
            ? nxt!.box[across] - 12 - size(home, across) / 2
            : nxt === undefined
            ? prev.box[across] + size(prev.box, across) + 12 + size(home, across) / 2
            : (prev.box[across] + size(prev.box, across) + nxt.box[across]) / 2
          const rules: Array<Rec> = []
          if (!mine && members[0] !== undefined) {
            rules.push({ _tag: "Rank", targets: [part.id, own.keys[members[0].j]!], rank: "same" })
          }
          if (ord.length > 1) rules.push({ _tag: "Order", targets: ord, axis: "across" })
          if (rules.length === 0) continue
          const where = nxt !== undefined
            ? `before ${name(own, nxt.j)}`
            : prev !== undefined
            ? `after ${name(own, prev.j)}`
            : "alone"
          // The guess is the grabbed point, not the part's middle: the part's box moved to the slot.
          const cx = flow === "y" ? pos : band.at
          const cy = flow === "y" ? band.at : pos
          move.push(fixed({
            key: `move:${band.at.toFixed(1)}:${s}`,
            gesture: "move",
            label: mine
              ? `Move ${label} ${where}`
              : `Move ${label} to the rank of ${name(own, members[0]!.j)}, ${where}`,
            patch: ruleOps(rec, rules, new Set(ord)),
            layout: rules as never
          }, { x: cx + (grab.u - 0.5) * home.width, y: cy + (grab.v - 0.5) * home.height }))
        }
      }
    } else if (!honors.includes("Pin") && honors.includes("Order")) {
      const seq = [...placed].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
      const others = seq.filter((s) => s.j !== i)
      const ids = others.map((s) => own.keys[s.j]!)
      const holds = seq.findIndex((s) => s.j === i)
      for (let s = 0; s <= others.length && others.length > 0; s++) {
        if (s === holds) continue
        const prev = others[s - 1]
        const nxt = others[s]
        const ord = [...ids.slice(0, s), part.id, ...ids.slice(s)]
        const y = prev === undefined
          ? nxt!.box.y - 12 - home.height / 2
          : nxt === undefined
          ? prev.box.y + prev.box.height + 12 + home.height / 2
          : (prev.box.y + prev.box.height + nxt.box.y) / 2
        const x = (nxt ?? prev)!.box.x + home.width / 2
        const rules: Array<Rec> = [{ _tag: "Order", targets: ord, axis: "flow" }]
        move.push(fixed({
          key: `move:seq:${s}`,
          gesture: "move",
          label: nxt !== undefined
            ? `Move ${label} before ${name(own, nxt.j)}`
            : `Move ${label} after ${name(own, prev!.j)}`,
          patch: ruleOps(rec, rules, new Set(ord)),
          layout: rules as never
        }, { x: x + (grab.u - 0.5) * home.width, y: y + (grab.v - 0.5) * home.height }))
      }
    } else if (honors.includes("Pin") && scene.engine === "manual") {
      // Only a free engine puts a pinned part exactly at its pin; grid pins to a cell (step 10: a state per cell).
      const c0 = center(home)
      const pin = (q: ReadonlyArray<number>): Choice => {
        const [x = 0, y = 0] = q
        const rule = { _tag: "Pin", part: part.id, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }
        return {
          key: `move:pin:${rule.x}:${rule.y}`,
          gesture: "move",
          label: `Move ${label} to ${rule.x}, ${rule.y}`,
          patch: ruleOps(rec, [rule], new Set([part.id])),
          layout: [rule as never]
        }
      }
      move.push(Core.make({
        _tag: "Vary",
        params: [c0.x, c0.y],
        state: pin,
        constraint: ([x = 0, y = 0]) => [home.width / 2 - x, home.height / 2 - y],
        guess: ([x = 0, y = 0]) => ({ x: x + (grab.u - 0.5) * home.width, y: y + (grab.v - 0.5) * home.height }),
        step: undefined
      }))
    }
  }
  const free = move.length === 1 && move[0]!._tag === "Vary" ? move[0] : undefined
  const g = { into: closest(into), order: closest(order), move: free ?? closest(move), end: closest(end) }
  // One flat closest over every discrete state, so its stickiness is the only boundary between two of them; past
  // 48 px from all of them the part floats where it was, or moves freely in an engine that pins.
  const near = Core.make({
    _tag: "Floating",
    spec: closest([stay, ...into, ...order, ...(free === undefined ? move : []), ...end])!,
    snap: undefined
  })
  const all = Core.make({
    _tag: "WhenFar",
    spec: near,
    background: free ?? Core.make({ _tag: "Floating", spec: stay, snap: undefined }),
    gap: 48
  })
  return { stay, ...g, value: undefined, all }
}

/** The direction the scene was drawn in: the author's, else the form's, else top to bottom. */
const directionOf = (model: Rec, scene: Scene.Scene): string => {
  const own = Keys.isRec(model["layout"]) ? (model["layout"] as Rec)["direction"] : undefined
  if (typeof own === "string") return own
  const change = scene.fit.changes.find((c) => c.path === "/layout/direction")
  return typeof change?.value === "string" ? change.value : "TB"
}
