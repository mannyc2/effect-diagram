/**
 * The pipeline both doors run, plainly: the settings layered (the model's `layout`, then the draw's), the look and the
 * room chosen (the look's reading width when no width is given, capped by the type's `maxWidth`), the type's drawing
 * fitted by `Fit.run`, the scene painted in the look, and every problem gathered: the type's lint, the layout's,
 * fitting's, and each label overlap the drawing leaves (`overlap`, by `Scene.lint`'s rule). The Effect door adds
 * spans, slices and the engines that wait; nothing here loads Schema.
 */
import type * as Diagram from "../Diagram.ts"
import * as Fit from "../Fit.ts"
import * as Layout from "../Layout.ts"
import type * as Problem from "../Problem.ts"
import type * as Scene from "../Scene.ts"
import * as Keys from "./keys.ts"
import * as Looks from "./look.ts"
import * as Run from "./run.ts"
import * as Scenes from "./scene.ts"
import * as Texts from "./text.ts"

/** What `Diagram.drawSync` takes. */
export type Options = NonNullable<Parameters<ReturnType<typeof Diagram.drawSync>>[1]>
type Waiting = (engine: Layout.EffectEngine) => Layout.Engine
export type Prepared<M> = ReturnType<typeof prepare<M>>

/** A model's `layout` field: its type's Schema has checked it, so an object there is settings. */
const isSettings = (u: unknown): u is Layout.Settings => Keys.isRec(u)

const THROUGH_DRAW = "draw through `Diagram.draw`, which runs engines that wait"

/**
 * What fitting needs: the drawing as one attempt per settings, the author's settings, the room and the floor. With
 * no `waiting`, an engine that waits named by the settings is dropped and reported `unhonored` (the plain door);
 * with it, each such engine reaches the drawing as the plain engine `waiting` makes of it.
 */
export const prepare = <M>(self: Diagram.Drawable<M>, model: M, options: Options, waiting?: Waiting) => {
  const look = options.look ?? Looks.standard
  const measure = options.measure ?? Texts.measure
  const own = Keys.isRec(model) ? model["layout"] : undefined
  const asked = Layout.combiner.combine(isSettings(own) ? own : {}, options.layout ?? {})
  const offered = options.engines ?? []
  const waits = waiting === undefined ? offered.find((e) => "effect" in e && e.name === asked.engine) : undefined
  const { engine: _, ...rest } = asked
  const fix: Problem.Problem["fix"] = [{ op: "remove", path: "/layout/engine", description: THROUGH_DRAW }]
  const message = `the ${waits?.name} engine waits for its placement; drawn with ${self.engines[0]?.name}`
  const unhonored: Problem.Problem = { code: "unhonored", severity: "warning", at: "/layout/engine", message, fix }
  // The type's engines come first, so a name it uses is its own engine.
  const engines = [...self.engines, ...offered.flatMap((e) => ("run" in e ? [e] : waiting ? [waiting(e)] : []))]
  const { maxWidth, minText, readingWidth } = look.metrics
  return {
    look,
    problems: waits === undefined ? [] : [unhonored],
    authored: waits === undefined ? asked : rest,
    width: Math.min(options.width ?? readingWidth, maxWidth[self.name] ?? Infinity),
    minText: options.minText ?? minText,
    draw: (m: M, settings: Layout.Settings, width: number | undefined) =>
      self.drawing(m, { look, width, measure, settings, engines, previous: options.previous })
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
 * unplaced and gets a blank one, so the Effect door runs the engine on it and draws again.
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

/** The fitted scene painted in the look, with every problem found on the way. */
export const finish = <M>(self: Diagram.Drawable<M>, model: M, p: Prepared<M>, fitted: Scene.Scene): Diagram.Drawn => {
  const scene = Scenes.repaint(fitted, p.look)
  const overlaps = Scenes.lint(scene).filter((problem) => problem.code === "overlap")
  const lint = (self.lint ?? []).flatMap((rule) => rule(model))
  return { scene, problems: [...p.problems, ...lint, ...scene.layout, ...scene.fit.problems, ...overlaps] }
}

/** A drawing that threw (`omitted`) or ran past its units (`too-large`): an empty scene and why, so no door throws. */
export const failed = (name: string, width: number | undefined, code: Problem.Code, why: unknown): Diagram.Drawn => {
  const said = why instanceof Error ? why.message : String(why)
  const message = `the ${name} drawing ${code === "omitted" ? "threw" : "ran past its units of work"}: ${said}`
  const scene = { ...Scenes.empty(width ?? 0, 0), type: name }
  return { scene, problems: [{ code, severity: "error", at: "", message }] }
}

/** The plain door: bundled font tables unless a measure is given, layout run to the end within the budget. */
export const drawSync = <M>(self: Diagram.Drawable<M>, model: M, options: Options): Diagram.Drawn => {
  try {
    const p = prepare(self, model, options)
    const { maxUnits } = Run.limits(options.budget)
    const out = Run.toEnd(fit(self, model, p), maxUnits)
    return out === undefined ? failed(self.name, p.width, "too-large", maxUnits) : finish(self, model, p, out.value)
  } catch (e) {
    return failed(self.name, options.width, "omitted", e)
  }
}
