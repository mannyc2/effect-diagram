/**
 * The spike's probe (s5, U-drag-algebra): the drag algebra's engine under the yardstick's `drag` and `heap` measures.
 *
 *   DRAG_NODES=<n> DRAG_MODEL=chain|nested bun bench/measure.ts --worktree . --probe bench/probes/drag-algebra.ts \
 *     --only drag,heap --out <file.json>
 *
 * drag  start = time to first feedback: the grab, the catalog's spec with a guess per state, the memory and the
 *       first match; nothing is drawn. step = one pointer move on the pointer's path (the glide, the match, the
 *       adoption of landed targets). frame = the step plus composing what the frame shows (a cached render, the
 *       floating part). Between moves, untimed, up to three renders land, nearest first, as the background fiber
 *       would land them.
 * heap  drags only: a hundred drags of a node on PTR's feeds through `Drag.start`'s engine (internal/drag/engine.ts),
 *       each on the event loop (under `runSync` the renderer fiber never runs, so no render lands) and each move
 *       followed by every render landing (the engine idle) before the next move and the drop, so the drag holds
 *       every state's render, the worst case, and what it drops is the same at any load; the drop kept.
 *       `diagrams` and `measures` are not this probe's (they run nothing and read about 0).
 *
 * DRAG_NODES (default the fixture's 100) draws a chain of that many nodes, as the fixture is; DRAG_MODEL=nested
 * spreads them over groups in groups (3 outer groups of 2 inner ones per 100 nodes).
 *
 * Plain, as every probe is: it runs inside the processes the yardstick times (lib/runner.ts), and bench/behind.ts and
 * bench/press.ts build their models with it. Its settings are environment variables because the yardstick hands the
 * probe nothing else.
 */
// pattern-exception: PAT-04 — the probe runs inside the timed processes (bench: measure.ts's probe rows, behind.ts and press.ts; no harness code inside a measurement)
/* oxlint-disable effecttsgo/async-function, effecttsgo/prefer-effect-array, effecttsgo/process-env */
import type { Context, DragSubject, Graph, HeapFixture, HeapWork, Part, Probe } from "../probe.ts"

// oxlint-disable-next-line typescript/no-explicit-any -- an adapter over computed module paths
type Any = any

const NODES = Number(process.env["DRAG_NODES"] ?? 100)
const MODEL = process.env["DRAG_MODEL"] ?? "chain"

/** The fixture's chain, or groups in groups, at NODES nodes. */
export const modelOf = (graph: Graph | undefined, nodes = NODES, kind = MODEL): Any => {
  const chain = graph !== undefined && nodes === graph.nodes.length && kind === "chain"
  const ids = Array.from({ length: nodes }, (_, i) => `n${i}`)
  const outer = Math.max(1, Math.round((3 * nodes) / 100))
  const groups = kind === "nested"
    ? [
      ...Array.from({ length: outer }, (_, o) => ({ id: `g${o}`, label: `Outer ${o}` })),
      ...Array.from(
        { length: outer },
        (_, o) => [0, 1].map((k) => ({ id: `g${o}_${k}`, label: `Inner ${o}.${k}`, parent: `g${o}` }))
      )
        .flat()
    ]
    : []
  return {
    title: chain ? graph.title : `A chain of ${nodes} nodes`,
    nodes: ids.map((id, i) => ({
      id,
      label: chain ? graph.nodes[i]!.label : `Node ${i}`,
      ...(groups.length === 0 ? {} : { group: groups[i % groups.length]!.id })
    })),
    edges: ids.slice(1).map((id, i) => ({ from: ids[i]!, to: id })),
    ...(groups.length === 0 ? {} : { groups })
  }
}

const load = async (ctx: Context) => {
  const { Effect, Layer, Result } = await import(ctx.resolve("effect"))
  const Diagram = await import(ctx.entry("./Diagram"))
  const Drag = await import(ctx.entry("./Drag"))
  const Patch = await import(ctx.entry("./Patch"))
  const Text = await import(ctx.entry("./Text"))
  const { Flowchart } = await import(ctx.entry("./types/flowchart"))
  // The engine's modules are split under internal/drag/ since plan phase 5c, which also brought `Diagram.dragTargetV1`, a
  // session's target; before, they were one file under internal/board/ and the target was the diagram. An A/B across
  // that commit runs this probe on both trees.
  const split = typeof Diagram.dragTargetV1 === "function"
  const Core = split
    ? {
      ...(await import(ctx.file("src/internal/drag/memory.ts"))),
      ...(await import(ctx.file("src/internal/drag/match.ts"))),
      ...(await import(ctx.file("src/internal/drag/land.ts"))),
      ...(await import(ctx.file("src/internal/drag/view.ts")))
    }
    : await import(ctx.file("src/internal/board/drag.ts"))
  const Engine = await import(ctx.file(split ? "src/internal/drag/engine.ts" : "src/internal/board/dragStart.ts"))
  const services = Effect.runSync(Effect.scoped(Layer.build(Text.layerBuiltin)))
  const run = <A>(e: Any): A => Effect.runSync(Effect.provideContext(e, services))
  // On the event loop: a forked fiber (the drag's renderer, its draws) runs only there, never inside `runSync`.
  const runLoop = <A>(e: Any): Promise<A> => Effect.runPromise(Effect.provideContext(e, services))
  const draw = (model: Any, options: Any = {}): Any => run<Any>(Diagram.draw(Flowchart, model, options)).scene
  const target = split ? Diagram.dragTargetV1(Flowchart) : Flowchart
  return { Effect, Result, Drag, Patch, Flowchart, target, Core, Engine, services, run, runLoop, draw }
}

export const probe: Probe = {
  name: "drag-algebra",
  notes: {
    drag: `the drag algebra's engine (s5): start is the first feedback, nothing drawn; ${MODEL} of ${NODES} nodes`,
    heap: "drags only, on the event loop, every render landed after each move; diagrams and measures run nothing"
  },

  drag: async (ctx) => {
    const L = await load(ctx)
    return (graph: Graph, part: Part): DragSubject => {
      const model = modelOf(graph)
      const scene = L.draw(model)
      const key = "node" in part ? `nodes/${part.node}` : `edges/${part.edge[0]}->${part.edge[1]}`
      const mark = L.Core.mainMark(scene, key)
      if (mark === undefined) throw new Error(`no mark for ${key}`)
      const from = L.Core.grabIn(
        scene,
        key,
        "node" in part ? { _tag: "Body", u: 0.5, v: 0.5 } : { _tag: "End", end: "to" }
      )
      const check = L.Engine.checkOf(L.target)
      const press = () => {
        const grab = L.Core.grabOf(scene, key, from)
        const root = L.Engine.specFor(L.Flowchart, undefined, grab)(model, scene, key)
        return L.Core.press({ model, scene, part: key, at: from, root, check, grab })
      }
      // Renders land between moves, untimed: nearest first, as the background fiber lands them.
      const landSome = (m: Any) => {
        for (let k = 0; k < 3; k++) {
          const job = L.Core.next(m)
          if (job === undefined || !("leaf" in job)) return
          const next = L.Core.nextModel(m, job.leaf)
          L.Core.land(
            m,
            job.leaf,
            next === undefined ? undefined : L.draw(next, { previous: scene, width: scene.fit.given })
          )
        }
      }
      return {
        from,
        press,
        candidates: (held: Any) => held.list.length + held.varies.size,
        move: (held: Any, pointer) => (L.Core.step(held, pointer), held),
        next: (moved: Any) => (landSome(moved), moved),
        preview: (moved: Any) => void L.Core.frame(moved)
      }
    }
  },

  heap: async (ctx) => {
    const L = await load(ctx)
    const { Effect } = L
    return (fixture: HeapFixture): HeapWork => ({
      diagrams: () => () => {},
      measures: () => () => {},
      drags: () => {
        const feeds: Any = fixture.feeds
        let model: Any = {
          title: feeds.title,
          nodes: feeds.nodes.map((n: Any) => ({ id: n.id, label: n.label })),
          edges: feeds.edges.map((e: Any) => ({ from: e.from, to: e.to }))
        }
        const ids: ReadonlyArray<string> = model.nodes.map((n: Any) => n.id)
        return async (index) => {
          const scene = L.draw(model)
          const [part, onto] = [ids[index % ids.length]!, ids[(index + 2) % ids.length]!]
          const from = L.Core.grabIn(scene, `nodes/${part}`, { _tag: "Body", u: 0.5, v: 0.5 })
          const to = L.Core.grabIn(scene, `nodes/${onto}`, { _tag: "Body", u: 0.5, v: 0.5 })
          const dropped = await L.runLoop<Any>(Effect.scoped(Effect.gen(function*() {
            const session = yield* L.Engine.start(L.target, model, scene, { collection: "nodes", id: part }, from)
            for (const at of [{ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, to]) {
              yield* session.move(at)
              // Every render lands before the pointer goes on: the most the drag holds, whatever the machine's load.
              for (let k = 0; !session.idle(); k++) {
                if (k > 100_000) throw new Error("the drag's renders did not settle")
                yield* Effect.yieldNow
              }
            }
            return yield* session.drop
          })))
          if (dropped !== undefined) {
            const next = L.Patch.apply(L.Flowchart)(model, dropped.patch)
            if (L.Result.isSuccess(next)) model = next.success
          }
        }
      }
    })
  }
}
