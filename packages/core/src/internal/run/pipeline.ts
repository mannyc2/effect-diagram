/**
 * The pipeline `Diagram.draw` runs, stage by stage: the settings layered (the model's `layout`, then the draw's), the
 * look and the room chosen (the look's reading width when no width is given, capped by the type's `maxWidth`), the type's drawing
 * fitted by `Fit.run`, the scene painted in the look, and every problem gathered: the type's lint, the layout's,
 * fitting's, each mark left out for a number past SVG's range (`omitted`), and each label overlap the drawing
 * leaves (`overlap`, by `Scene.lint`'s rule). `draw` adds spans, the budget's meter and the solver; nothing here loads
 * Schema. A drawing comes out as `Diagram.Drawn` (`drawnOf`): the model, the scene, its problems and its form,
 * and the scene as a prepared visual made with no second layout, so every draw hands one on at the cost of one small
 * record.
 */
import type * as Kernel from "@effect-diagram/doc/Kernel"
import * as Observe from "@effect-diagram/doc/Observe"
import type * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Solver from "@effect-diagram/scene/Solver"
import * as Visual from "@effect-diagram/scene/Visual"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import { memoize } from "effect/Function"
import * as Inspectable from "effect/Inspectable"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Tracer from "effect/Tracer"
import * as Fit from "../../Fit.ts"
import { spaced } from "../kits/density.ts"
import { matchMark } from "../kits/tags.ts"
import type * as Diagram from "./diagramTypes.ts"
import { charged } from "./meter.ts"
import * as Parts from "./parts.ts"

/**
 * What an attempt's scene was drawn from, for a type whose drawing gives a visual: the visual, its preparation and the
 * last drawing it was prepared over, which fitting carries beside the scene (`Fit.Shot`) for `finish` to prepare the
 * drawing over. A visual taken apart from its painted scene (`Parts.compiled`) has no preparation: its scene is known
 * without one, so only the attempt fitting keeps is laid out, in `finish`.
 */
export type Drew = {
  readonly visual: Visual.Visual
  readonly prepared: Visual.PreparedVisual | undefined
  readonly previous: Visual.PreparedVisual | undefined
} | undefined

/** A fitted scene and what it was drawn from. */
export type Fitted = Fit.Shot<Drew>

/**
 * What a draw takes, with its measure, the engines offered by name (`Layout.Engines`), how the drawing meets each
 * engine (`meet`: `engineIn`'s, for a draw a solver may place), and where the names of the engines that placed the
 * attempts its drawing drew are kept as each is drawn (`ran`).
 */
type Options = Diagram.DrawOptions & {
  readonly measure: Text.Measure
  readonly engines?: ReadonlyArray<Layout.Engine> | undefined
  readonly meet?: ((engine: Layout.Engine) => Layout.Engine) | undefined
  readonly ran?: Set<string> | undefined
}
/** A draw prepared (`prepare`): what each of its fittings and its finish share. */
export type Prepared<M> = ReturnType<typeof prepare<M>>

/** A model's `layout` field: its type's Schema has checked it, so an object there is settings. */
const isSettings = (u: unknown): u is Layout.Settings => Predicate.isObject(u)
/** A model's `look` field, checked by its type's Schema as an override. */
const isOverride = (u: unknown): u is Look.Override => Predicate.isObject(u)

/** A model's lists as `Part.collection` keys them by default, by `id`, else by `from` and `to`: for a page with no catalog. */
export const listsOf = (model: unknown): ReadonlyArray<Part.Keying> =>
  Predicate.isObject(model)
    ? Array.flatMap(Record.keys(model), (
      key
    ) => (Array.isArray(model[key]) ? [{ key, id: "id", ends: ["from", "to"] as const }] : []))
    : []

/**
 * The look's rules for one model: its styles, by the type's collections (a page with no catalog keys each list as
 * `Part.collection` does by default), and the model's own rules, by where a fix removes them.
 */
const stylesOf = <M>(self: Diagram.Drawable<M>, model: M, look: Look.Look, mine: Look.Override | undefined) => {
  const colls = Array.map(self.collections ?? listsOf(model), (c) => ({ ...c, id: c.id ?? "id" }))
  const own = [
    ...Array.map(mine?.rules ?? [], (r, i) => [r, `/look/rules/${i}`] as const),
    ...Array.map(
      mine?.types?.[self.name]?.rules ?? [],
      (r, i) => [r, `/look/types/${JsonPointer.escapeToken(self.name)}/rules/${i}`] as const
    )
  ]
  return [Look.stylesOf(look, self.name, colls, self.derive?.(model) ?? model, self.styles?.(model)), own] as const
}

/**
 * Keeps in `ran` the engine that placed an attempt's scene, when its scene names one the draw offered: a graph's
 * drawing runs the engine its settings pick from `DrawAttempt.engines` and says so (`Scene.engine`); a drawing that runs
 * none names its own way of drawing, which is no engine offered.
 */
const ranOn = (ran: Set<string>, engines: ReadonlyArray<Layout.Engine>, scene: Scene.Scene): void => {
  if (Array.some(engines, (e) => e.name === scene.engine)) ran.add(scene.engine)
}

/**
 * What fitting needs: the drawing as one attempt per settings, the author's settings, the room and the floor. An
 * attempt whose drawing gives a visual is prepared here, unless the scene it compiles to is known (`Parts.compiled`).
 */
export const prepare = <M>(self: Diagram.Drawable<M>, model: M, options: Options) => {
  const [own, theirs] = Predicate.isObject(model) ? [model["layout"], model["look"]] : []
  const mine = isOverride(theirs) ? theirs : undefined
  const scoped = options.look?.types?.[self.name]?.rules
  // Drawn with its `space` at its density; painted alike, since no paint reads the space.
  const look = spaced(Look.forType(Look.merge(options.look ?? Look.standard, mine), self.name))
  const [style, ownRules] = stylesOf(self, model, look, mine)
  const authored = Layout.ReducerSettings.combine(isSettings(own) ? own : {}, options.layout ?? {})
  const offered = options.engines ?? []
  // The type's engines come first, so a name it uses is its own engine.
  const met = [...self.engines, ...offered]
  const { measure, meet, ran } = options
  const engines = meet === undefined ? met : Array.map(met, meet)
  const { maxWidth, minText, readingWidth } = look.metrics
  // The last drawing reaches only the attempt that drew it (`Fit.run`).
  const context = (
    settings: Layout.Settings,
    width?: number,
    previous?: Visual.PreparedVisual,
    prepared?: unknown
  ): Diagram.DrawAttempt => ({ look, style, measure, engines, settings, width, previous, prepared })
  const last = options.previous
  // An attempt drawn costs a unit a mark and one more, beside its layout's.
  const noted = (shot: Fitted): Effect.Effect<Fitted, Kernel.BudgetExceeded> => {
    if (ran !== undefined) ranOn(ran, engines, shot.scene)
    return charged(shot, shot.scene.marks.length + 1)
  }
  // What an attempt's drawing gave, as its scene: a visual laid out, unless the scene it compiles to is known.
  const shotOf = (
    out: Diagram.Picture,
    previous: Visual.PreparedVisual | undefined
  ): Effect.Effect<Fitted, Solver.LayoutError | Kernel.BudgetExceeded> => {
    if (!Visual.isVisual(out)) return noted({ scene: out, from: undefined })
    const known = Parts.compiled(out)
    if (known !== undefined) {
      return noted({ scene: known, from: { visual: out, prepared: undefined, previous } })
    }
    return Effect.flatMap(
      Visual.prepare(out, { look, measure, previous }),
      (prepared) => noted({ scene: prepared.scene, from: { visual: out, prepared, previous } })
    )
  }
  return {
    look,
    style,
    ownRules,
    scoped,
    engines,
    authored,
    width: Math.min(options.width ?? readingWidth, maxWidth[self.name] ?? Infinity),
    minText: options.minText ?? minText,
    measure,
    previous: last === undefined || Visual.isPreparedVisual(last) ? last : preparedOf(last),
    context,
    draw: (
      m: M,
      settings: Layout.Settings,
      width: number | undefined,
      previous?: Visual.PreparedVisual,
      prepared?: unknown
    ) => Effect.flatMap(self.drawing(m, context(settings, width, previous, prepared)), (out) => shotOf(out, previous))
  }
}

const BuiltinsId = /*#__PURE__*/ Symbol.for("~effect-diagram/layout/Builtins")

/** Whether a solver is a hybrid route that sends some requests to built-in engines and others to a foreign solver. */
const isHybridSolver = (solver: Context.Service.Shape<typeof Solver.Solver>): boolean =>
  Predicate.hasProperty(solver, BuiltinsId) && Predicate.hasProperty(solver[BuiltinsId], "for") &&
  typeof solver[BuiltinsId].for === "function"

/** The names a solver is asked by (`Layout.requestOf`'s `kind`): the built-in engines', as data, so none is loaded. */
const SOLVED: ReadonlySet<string> = /*#__PURE__*/ new Set([
  "layered",
  "tree",
  "grid",
  "radial",
  "stress",
  "rail",
  "manual"
])

/**
 * An engine as a draw's drawing meets it. Under a `solver`, one of a built-in's name has its graphs placed by that
 * solver, unless the solver would send the graph to the built-ins anyway: then the engine runs itself. An engine of any
 * other name runs itself always. Each graph the solver or such an engine places is told to `placed`, and timed as a
 * span; a built-in's own run is part of the layout's.
 */
export const engineIn = (
  solver: Context.Service.Shape<typeof Solver.Solver> | undefined,
  placed: (by: "engine" | "solver") => void
) =>
(engine: Layout.Engine): Layout.Engine => {
  if (!SOLVED.has(engine.name)) {
    return {
      ...engine,
      run: (graph, spacing, options) => timed(() => engine.run(graph, spacing, options), placed, "engine")
    }
  }
  if (solver === undefined) return engine
  const honors = isHybridSolver(solver) ? engine.honors : Layout.honoursOf(engine, solver.capabilities)
  return {
    name: engine.name,
    honors,
    run: (graph, spacing, options) => {
      const request = Layout.requestOf(engine.name, graph, spacing)
      return Layout.isBuiltins(solver, request)
        ? engine.run(graph, spacing, options)
        : timed(
          () => Effect.map(solver.solve(request), (answer) => Layout.placementOf(graph, answer, honors)),
          placed,
          "solver"
        )
    }
  }
}

/**
 * A placement as a span of its own, told to `placed` as it starts; a solver's linked to the layout that asked for it,
 * as a solve handed on is (`Layout.singlePass`), so a trace's flow arrows run from the draw to the solver.
 */
const timed = <A, E>(
  place: () => Effect.Effect<A, E>,
  placed: (by: "engine" | "solver") => void,
  by: "engine" | "solver"
): Effect.Effect<A, E> =>
  Effect.withFiber((fiber) => {
    const caller = by === "solver" ? Context.getOrUndefined(fiber.context, Tracer.ParentSpan) : undefined
    return Effect.withSpan(
      Effect.suspend(() => {
        placed(by)
        return place()
      }),
      "effect-diagram/engine",
      {
        links: caller === undefined ? [] : [{ span: caller, attributes: { "ed.link": "layout.solver" } }],
        captureStackTrace: false
      }
    )
  })

/** A prepared draw fitted, at the draw's room or at `width` (within the type's cap, as a draw asked for it is). */
export const fit = <M>(
  self: Diagram.Drawable<M>,
  model: M,
  p: Prepared<M>,
  width = p.width
): Effect.Effect<Fitted, Solver.LayoutError | Kernel.BudgetExceeded> =>
  Fit.runWith(p.draw, self.forms, model, p.authored, { ...p, width })

/**
 * SVG promises single precision only (SVG 1.1, basic data types): a number past ±3.4028235e38 draws in no viewer one
 * can count on, as NaN and the infinities draw in none.
 */
const RANGE = 3.4028235e38
/** Whether SVG draws a number (an absent one is none). */
// pattern-exception: PAT-04 — every number of every mark of every scene drawn (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
// oxlint-disable-next-line effecttsgo/prefer-effect-number
const holds = (n: number | undefined) => n === undefined || (n >= -RANGE && n <= RANGE)
/** `name` when SVG can't draw a number, else "". */
const out = (name: string, n: number | undefined) => (holds(n) ? "" : name)
/** `name` when SVG can't draw a number of a list, else "": by index (`every` costs three times as much). */
const outs = (name: string, ns: ReadonlyArray<number> | undefined) => {
  for (let i = 0; ns !== undefined && i < ns.length; i++) if (!holds(ns[i])) return name
  return ""
}
/** `x` or `y` when SVG can't draw a mark's place, else "". */
const place = (m: Scene.Rect | Scene.Image | Scene.Text | Scene.Icon) => out("x", m.x) || out("y", m.y)

/** A box's field holding a number SVG can't draw, its place's first, else "". */
const box = (m: Scene.Rect | Scene.Image) =>
  place(m) || out("width", m.width) || out("height", m.height) || out("radius", m.radius)
/** The field of a mark's own kind holding a number SVG can't draw, else "". A kind added fails to compile here. */
const own: (m: Scene.Mark) => string = /*#__PURE__*/ matchMark({
  Rect: box,
  Image: box,
  Ellipse: (m) => out("cx", m.cx) || out("cy", m.cy) || out("rx", m.rx) || out("ry", m.ry),
  Path: (m) => outs("outline", Array.flatMap(m.outline.contours, (c) => c.points)),
  Text: (m) =>
    place(m) || outs("text width", m.widths) || out("font size", m.font.size) || out("font weight", m.font.weight) ||
    out("line height", m.font.lineHeight),
  Icon: (m) => place(m) || out("size", m.size)
})
/** The field of a mark holding a number SVG can't draw, its paint's first, else "". */
const outside = (m: Scene.Mark): string =>
  out("stroke width", m.paint?.strokeWidth) || out("opacity", m.paint?.opacity) || outs("dash", m.paint?.dash) ||
  outs("transform", m.transform) || out("row", m.row) || own(m)
/** Whether SVG draws a named point. */
const held = (q: Scene.Point) => holds(q.x) && holds(q.y)

/**
 * What SVG draws of a scene: the marks and named points it can draw, and its size, or where that is past the range,
 * the size of the marks kept (0 with none).
 */
const drawable = (s: Scene.Scene): Scene.Scene => {
  const marks = Array.filter(s.marks, (m) => outside(m) === "")
  const box = Scene.bounds(marks)
  const edge = (size: number, far: number) => (holds(size) ? size : Number.clamp(far, { minimum: 0, maximum: RANGE }))
  const points = Record.fromEntries(Array.filter(Record.toEntries(s.points), ([, q]) => held(q)))
  return { ...s, marks, points, width: edge(s.width, box.x + box.width), height: edge(s.height, box.y + box.height) }
}

/** A mark left out: `omitted` at each part it draws or shows (the id a pointer token), naming its field. */
const unseen = (m: Scene.Mark): Array<Problem.Problem> => {
  const message = `${m.id} is not drawn: its ${outside(m)} is out of SVG's range`
  // pattern-exception: PAT-04 — the id after a part's slash as one pointer token (no Effect form: String.replace takes no replacer function)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string
  const at = (part = "") => part && `/${part.replace(/(?<=\/).*/s, JsonPointer.escapeToken)}`
  return Array.map([m.part, ...m.parts ?? []], (part) => Problem.make("omitted", at(part), message))
}

/** A drawing finished, and for a type whose drawing gave a visual, the visual it is prepared from. */
export interface Finished<M> {
  readonly drawn: Diagram.Drawn<M>
  readonly visual: Visual.Visual | undefined
}

/**
 * The fitted scene painted in the look, its text made to read on authors' colours (`legible`), with every problem
 * found on the way, and for a type whose drawing gave a visual, the visual the drawing is prepared from (what
 * `Diagram.toVisual` gives). A number past SVG's range (a stroke too wide to hold, or any other) draws nowhere: a mark
 * holding one is left out, and said `omitted` at each part it drew or showed; a named point holding one is dropped; a
 * size past the range is the size of the marks kept. The painting is told to `sink`.
 */
export const finish = <M>(
  self: Diagram.Drawable<M>,
  model: M,
  p: Prepared<M>,
  { from, scene: fitted }: Fitted,
  sink?: Observe.Sink
): Effect.Effect<Finished<M>, Solver.LayoutError> => {
  const { kept, problems, scene } = painted(self, model, p, fitted, sink)
  // A visual whose marks the painting changed is not the drawing: the painted scene stands as it.
  return from === undefined || !kept
    ? Effect.succeed({ drawn: drawnOf(model, scene, problems), visual: undefined })
    : pictured(model, p, scene, from, problems)
}

/**
 * The fitted scene painted (see `finish`), every problem found on the way, and whether the painting left the
 * drawing's marks as they were. The painting and its checks are told to `sink`.
 */
const painted = <M>(
  self: Diagram.Drawable<M>,
  model: M,
  p: Prepared<M>,
  fitted: Scene.Scene,
  sink: Observe.Sink | undefined
): { readonly scene: Scene.Scene; readonly problems: ReadonlyArray<Problem.Problem>; readonly kept: boolean } => {
  const draws = typeof self.draws === "function" ? self.draws(fitted) : self.draws ?? []
  // The look's rules first: a width or dash they set can be past SVG's range too.
  const styled = Look.paint(fitted, p.style, p.look, draws, sink)
  const lost = Array.filter(styled.marks, (m) => outside(m) !== "")
  const whole = lost.length === 0 && holds(styled.width) && holds(styled.height) &&
    Array.every(Record.values(styled.points), held)
  const [scene, legible] = Scene.legible(Scene.repaint(whole ? styled : drawable(styled), p.look), p.look, sink)
  const overlaps = Scene.overlaps(scene, sink)
  const lint = Array.flatMap(self.lint ?? [], (rule) => rule(model))
  const looks = Look.unhonored(p.style, self.name, draws, p.ownRules, p.scoped, fitted.marks)
  const problems = [
    ...lint,
    ...scene.layout,
    ...scene.fit.problems,
    ...looks,
    ...Array.flatMap(lost, unseen),
    ...overlaps
  ]
  // A drawing that says its own contrast (venn, radar, xychart) is not said twice.
  const said = new Set(Array.flatMap(problems, (q) => (q.code === "low-contrast" ? [q.at] : [])))
  const all = [...problems, ...Array.filter(legible, (q) => !said.has(q.at))]
  // A visual whose marks the painting changed (one left out, or not painted as the draw paints) is not the drawing:
  // the scene stands as it.
  const kept = Array.every(scene.marks, (m, i) => m === fitted.marks[i]) && scene.marks.length === fitted.marks.length
  return { scene, problems: all, kept }
}

/**
 * A drawing whose type drew a visual: that visual under the painted scene emptied of marks, prepared over the
 * attempt's preparation (whose kept subtrees it reuses; a scene leaf is never kept), else over the last drawing the
 * attempt was drawn over. The type painted its marks as the draw paints them, so the draw's painting left them as
 * they are, and the scene it prepares to is the painted one. It is the one layout of a visual whose scene was known.
 */
const pictured = <M>(
  model: M,
  p: Prepared<M>,
  painted: Scene.Scene,
  drew: NonNullable<Drew>,
  problems: ReadonlyArray<Problem.Problem>
): Effect.Effect<Finished<M>, Solver.LayoutError> => {
  const visual = Visual.withBackdrop(Visual.fromScene({ ...painted, marks: [] }), drew.visual)
  const options = { look: p.look, measure: p.measure, previous: drew.prepared ?? drew.previous }
  return Effect.map(Visual.prepare(visual, options), (prepared) => ({
    drawn: { model, prepared, scene: prepared.scene, problems, form: prepared.scene.fit.form },
    visual
  }))
}

/** A drawing that threw (`omitted`) or ran past its units (`too-large`): an empty scene and why, so no door throws. */
export const failed = <M>(
  name: string,
  model: M,
  width: number | undefined,
  code: Problem.Code,
  why: unknown
): Diagram.Drawn<M> => {
  const said = why instanceof Error ? why.message : String(why)
  const message = `the ${name} drawing ${code === "omitted" ? "threw" : "ran past its units of work"}: ${said}`
  const scene = { ...Scene.empty(width ?? 0, 0), type: name }
  return drawnOf(model, scene, [Problem.make(code, "", message, { severity: "error" })])
}

/** The groups a scene names, its own and its marks', read once a scene. */
const groupNames: (scene: Scene.Scene) => ReadonlySet<string> = /*#__PURE__*/ memoize((scene: Scene.Scene) => {
  const names = new Set(Array.map(scene.groups ?? [], (g) => g.id))
  for (const m of scene.marks) if (m.group !== undefined) names.add(m.group)
  return names
})

/**
 * A drawn scene as a prepared visual: its scene at rest, its size, and the box of a mark, part or group by id. It was
 * not made by `Visual.prepare`, so `Visual.evaluate` gives its scene at rest and a next preparation starts afresh.
 */
class PreparedScene extends Inspectable.Class implements Visual.PreparedVisual {
  readonly [Visual.PreparedTypeId] = Visual.PreparedTypeId
  readonly scene: Scene.Scene
  readonly size: { readonly width: number; readonly height: number }
  constructor(scene: Scene.Scene) {
    super()
    this.scene = scene
    this.size = { width: scene.width, height: scene.height }
  }
  boxOf(ref: Visual.Ref | string): Option.Option<Scene.Box> {
    const id = typeof ref === "string" ? ref : ref.id
    const named = Option.isSome(Scene.find(this.scene, id)) ||
      Scene.ofPart(this.scene, id).length > 0 ||
      groupNames(this.scene).has(id)
    return named ? Option.some(Scene.boundsOf(this.scene, [id], 0)) : Option.none()
  }
  toJSON(): unknown {
    return { _id: "PreparedVisual", type: this.scene.type, size: this.size }
  }
}

/** The scene as a prepared visual, with no second layout. */
export const preparedOf = (scene: Scene.Scene): Visual.PreparedVisual => new PreparedScene(scene)

/** A number of a box as a pass snapshot holds it: one SVG cannot draw (not a number, or past the range) is 0. */
const orZero = (n: number) => (holds(n) ? n : 0)

/**
 * Each mark's box where it is drawn, its groups, pose and the camera applied as `Scene.extent` places them, by the
 * mark's id and the part it draws: what a pass snapshot (`Observe.PassSnapshot`) holds, in the scene's order.
 */
export const boxesOf = (scene: Scene.Scene): Array<Observe.Box> => {
  const spaced = (scene.groups?.length ?? 0) > 0 || scene.camera !== undefined
  return Array.map(scene.marks, (m): Observe.Box => {
    const placed = spaced || m.pose !== undefined ? { ...m, transform: Scene.worldTransform(scene, m) } : m
    const b = Scene.bounds([placed])
    const box = { id: m.id, x: orZero(b.x), y: orZero(b.y), w: orZero(b.width), h: orZero(b.height) }
    return m.part === undefined ? box : { ...box, part: m.part }
  })
}

/** A drawing of `model`: its scene, as a prepared visual too, its problems and its form. */
export const drawnOf = <M>(
  model: M,
  scene: Scene.Scene,
  problems: ReadonlyArray<Problem.Problem>
): Diagram.Drawn<M> => ({
  model,
  prepared: preparedOf(scene),
  scene,
  problems,
  form: scene.fit.form
})
