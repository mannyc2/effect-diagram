/**
 * The pipeline `Diagram.draw` runs, plainly: the settings layered (the model's `layout`, then the draw's), the look and the
 * room chosen (the look's reading width when no width is given, capped by the type's `maxWidth`), the type's drawing
 * fitted by `Fit.run`, the scene painted in the look, and every problem gathered: the type's lint, the layout's,
 * fitting's, each mark left out for a number that is not finite (`omitted`), and each label overlap the drawing
 * leaves (`overlap`, by `Scene.lint`'s rule). `draw` adds spans, slices and the engines that wait; nothing here
 * loads Schema.
 */
import type * as Diagram from "../Diagram.ts"
import * as Fit from "../Fit.ts"
import * as Layout from "../Layout.ts"
import type * as Look from "../Look.ts"
import type * as Problem from "../Problem.ts"
import type * as Scene from "../Scene.ts"
import type * as Text from "../Text.ts"
import * as Keys from "./keys.ts"
import * as Looks from "./look.ts"
import * as Run from "./run.ts"
import * as Scenes from "./scene.ts"

/** What a draw takes, with its measure and the engines offered by name (`Layout.Engines`). */
export type Options = Diagram.DrawOptions & {
  readonly measure: Text.Measure
  readonly engines?: ReadonlyArray<Layout.Engine | Layout.EffectEngine> | undefined
}
type Waiting = (engine: Layout.EffectEngine) => Layout.Engine
export type Prepared<M> = ReturnType<typeof prepare<M>>

/** A model's `layout` field: its type's Schema has checked it, so an object there is settings. */
const isSettings = (u: unknown): u is Layout.Settings => Keys.isRec(u)
/** A model's `look` field, checked by its type's Schema as an override. */
const isOverride = (u: unknown): u is Look.Override => Keys.isRec(u)

/**
 * What fitting needs: the drawing as one attempt per settings, the author's settings, the room and the floor. Each
 * engine that waits reaches the drawing as the plain engine `waiting` makes of it. With no `waiting` (widths bisected
 * plainly, `Diagram.responsive`), an engine that waits named by the settings is left out and the type's default
 * places.
 */
export const prepare = <M>(self: Diagram.Drawable<M>, model: M, options: Options, waiting?: Waiting) => {
  const [own, theirs] = Keys.isRec(model) ? [model["layout"], model["look"]] : []
  const look = Looks.merge(options.look ?? Looks.standard, isOverride(theirs) ? theirs : undefined)
  const asked = Layout.combiner.combine(isSettings(own) ? own : {}, options.layout ?? {})
  const offered = options.engines ?? []
  const waits = waiting === undefined && offered.some((e) => "effect" in e && e.name === asked.engine)
  const { engine: _, ...rest } = asked
  // The type's engines come first, so a name it uses is its own engine.
  const engines = [...self.engines, ...offered.flatMap((e) => ("run" in e ? [e] : waiting ? [waiting(e)] : []))]
  const { maxWidth, minText, readingWidth } = look.metrics
  const { measure, previous } = options
  const base = { look, measure, engines, previous }
  const context = (settings: Layout.Settings, width?: number): Diagram.Context => ({ ...base, settings, width })
  return {
    look,
    authored: waits ? rest : asked,
    width: Math.min(options.width ?? readingWidth, maxWidth[self.name] ?? Infinity),
    minText: options.minText ?? minText,
    context,
    draw: (m: M, settings: Layout.Settings, width: number | undefined) => self.drawing(m, context(settings, width))
  }
}

/** A placement of nothing: what an engine that waits gives a graph it has not placed yet, in a pass thrown away. */
const blank = (graph: Layout.Graph): Layout.Placed => {
  const [n, zeros] = [graph.nodes.length, (k: number) => new Float64Array(k)]
  const routes = graph.edges.map(() => zeros(0))
  return { width: 0, height: 0, x: zeros(n), y: zeros(n), routes, groups: zeros(4 * graph.groups.length), unmet: [] }
}

/** A graph a drawing asked an engine that waits to place, and the placement once the engine has run. */
export interface Wanted {
  readonly engine: Layout.EffectEngine
  readonly graph: Layout.Graph
  readonly spacing: Layout.Spacing
  placed?: Layout.Placed | undefined
}

/**
 * An engine that waits, met plainly: a graph it has placed gets its placement; any other is added to `known`
 * unplaced and gets a blank one, so `draw` runs the engine on it and draws again.
 */
export const waiting = (known: Array<Wanted>) => (engine: Layout.EffectEngine): Layout.Engine => ({
  name: engine.name,
  honors: engine.honors,
  run: (graph, spacing) => {
    const same = (w: Wanted) => w.engine === engine && Keys.same(w.graph, graph) && Keys.same(w.spacing, spacing)
    const wanted = known.find(same) ?? { engine, graph, spacing }
    if (!known.includes(wanted)) known.push(wanted)
    return Run.done(wanted.placed ?? blank(graph))
  }
})

/** The fitting run of a prepared draw. */
export const fit = <M>(self: Diagram.Drawable<M>, model: M, p: Prepared<M>): Run.Run<Scene.Scene> =>
  Fit.run(p.draw, self.forms, model, p.authored, p)

/** An array as it is (no copy of an outline's points), or an object's values. */
const values = (u: object): ReadonlyArray<unknown> => (Array.isArray(u) ? u : Object.values(u))
/** Whether every number in a mark is finite, wherever it sits: its place and size, outline, transform and stroke. */
const finite = (u: unknown): boolean =>
  typeof u === "number" ? Number.isFinite(u) : typeof u !== "object" || u === null || values(u).every(finite)

/** A mark left out: `omitted` at each part it draws or shows (the id a pointer token), naming its field not finite. */
const unfinite = (m: Scene.Mark): Array<Problem.Problem> => {
  const message = `${m.id} is not drawn: its ${Object.entries(m).find(([, v]) => !finite(v))?.[0]} is not finite`
  const at = (part = "") => part && `/${part.replace(/(?<=\/).*/s, Keys.escape)}`
  return [m.part, ...m.parts ?? []].map((part) => ({ code: "omitted", severity: "warning", at: at(part), message }))
}

/**
 * The fitted scene painted in the look, with every problem found on the way. A mark drawn with a number that is not
 * finite (a stroke too wide to hold, or any other) draws nowhere: it is left out, and said `omitted` at each part it
 * drew or showed.
 */
export const finish = <M>(self: Diagram.Drawable<M>, model: M, p: Prepared<M>, fitted: Scene.Scene): Diagram.Drawn => {
  const lost = fitted.marks.filter((m) => !finite(m)).flatMap(unfinite)
  const scene = Scenes.repaint(lost.length === 0 ? fitted : Scenes.filter(fitted, finite), p.look)
  const overlaps = Scenes.overlapsOf(scene).filter((problem) => problem.code === "overlap")
  const lint = (self.lint ?? []).flatMap((rule) => rule(model))
  return { scene, problems: [...lint, ...scene.layout, ...scene.fit.problems, ...lost, ...overlaps] }
}

/** A drawing that threw (`omitted`) or ran past its units (`too-large`): an empty scene and why, so no door throws. */
export const failed = (name: string, width: number | undefined, code: Problem.Code, why: unknown): Diagram.Drawn => {
  const said = why instanceof Error ? why.message : String(why)
  const message = `the ${name} drawing ${code === "omitted" ? "threw" : "ran past its units of work"}: ${said}`
  const scene = { ...Scenes.empty(width ?? 0, 0), type: name }
  return { scene, problems: [{ code, severity: "error", at: "", message }] }
}
