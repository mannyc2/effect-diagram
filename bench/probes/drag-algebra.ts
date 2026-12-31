/**
 * The spike's probe (s5, U-drag-algebra): the drag algebra's engine under the yardstick's `drag` and `heap` measures,
 * on contract C2's engine (M2): `Drag.start` over `DragTarget.make`.
 *
 *   DRAG_NODES=<n> DRAG_MODEL=chain|nested bun bench/measure.ts --worktree . --probe bench/probes/drag-algebra.ts \
 *     --only drag,heap --out <file.json>
 *
 * drag  start = time to first feedback: what `Drag.start` does before its actor runs (internal/drag/engine.ts): the
 *       grab, the catalog's spec with a guess per state, the drag's memory (press.ts) and the first preview, the
 *       start; nothing is drawn, and nothing matched till the pointer moves. step = one pointer move on the pointer's
 *       path (glide.ts `step`: the glide, the match, the adoption of landed targets). frame = the step plus composing
 *       what the frame shows and the keyboard's targets it carries, as the actor emits a preview (view.ts `previewOf`
 *       and `keyboardOf`). Between moves, untimed, up to three renders land, as the actor schedules them (land.ts
 *       `next`).
 * heap  drags only: a hundred drags of a node on PTR's feeds through `Drag.start`, each on the event loop (under
 *       `runSync` the actor's fiber never runs, so no render lands) and each move followed by every render landing
 *       (`awaitSettled`) before the next move and the drop, so the drag holds every render it keeps, the worst case,
 *       and what it drops is the same at any load; the drop kept. The same on three nodes, for between the readings
 *       of what thousands of drags keep. `diagrams` and `measures` are not this probe's (they run nothing and read
 *       about 0).
 *
 * DRAG_NODES (default the fixture's 100) draws a chain of that many nodes, as the fixture is; DRAG_MODEL=nested
 * spreads them over groups in groups (3 outer groups of 2 inner ones per 100 nodes).
 *
 * Plain, as every probe is: it runs inside the processes the yardstick times (lib/runner.ts), and bench/behind.ts
 * builds its models with it. Its settings are environment variables because the yardstick hands the probe nothing
 * else.
 */
// pattern-exception: PAT-04 — the probe runs inside the timed processes (bench: measure.ts's probe rows and behind.ts; no harness code inside a measurement)
/* oxlint-disable effecttsgo/prefer-effect-array */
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

/** A preview's stamp: the press's sample, the first epoch, no velocity, renders still to land. */
const STAMP = { pointerSeq: 0, epoch: 0, velocity: { x: 0, y: 0 }, settled: false }

/** A pointer sample's spacing, ms: a frame's. */
const FRAME_MS = 16

const load = async (ctx: Context) => {
  const { Data, Effect, Layer, Option, Result } = await import(ctx.resolve("effect"))
  const Camera = await import(ctx.entry("./Camera"))
  const Diagram = await import(ctx.entry("./Diagram"))
  const DragTarget = await import(ctx.entry("./DragTarget"))
  const Drag = await import(ctx.entry("./Drag"))
  const Patch = await import(ctx.entry("./Patch"))
  const Text = await import(ctx.entry("./Text"))
  const { Flowchart } = await import(ctx.entry("./types/flowchart"))
  // Contract C2's engine is M2's: its `Drag` has the vary's solver, v1's had none. A tree before it (v1's engine, from
  // plan phase 5c until M2 deleted it) is measured by this probe at that tree's own commit.
  if (Drag.VarySolver === undefined) throw new Error("the drag-algebra probe measures contract C2's engine (M2 on)")
  const internal = async (name: string): Promise<Any> => import(ctx.file(`src/internal/drag/${name}.ts`))
  // A tree before `pace.ts` keeps its rules in a record the press is given.
  const Kernel = await internal("kernel").catch((): Any => ({}))
  const [Engine, Glide, Land, Memory, Nodes, Press, Services, View] = await Promise.all(
    ["engine", "glide", "land", "memory", "nodes", "press", "services", "view"].map(internal)
  )
  const services = Effect.runSync(Effect.scoped(Layer.build(Text.layerBuiltin)))
  const run = <A>(e: Any): A => Effect.runSync(Effect.provideContext(e, services))
  // A render job (land.ts `Job`), matched by its kind: this tree's Effect, taken once as the probe loads.
  const { $match: matchJob } = Data.taggedEnum()
  // On the event loop: a forked fiber (the drag's actor, its renders) runs only there, never inside `runSync`.
  const runLoop = <A>(e: Any): Promise<A> => Effect.runPromise(Effect.provideContext(e, services))
  const draw = (model: Any): Any => run<Any>(Diagram.draw(Flowchart, model)).scene
  const target = DragTarget.make(Flowchart)
  const check = Engine.checkOf(target, [])
  /** What `Drag.start` does before its actor runs: the grab, the spec for the press, the memory, the first preview. */
  const press = (model: Any, scene: Any, key: string, at: Any): Any => {
    const memory = Press.press({
      model,
      scene,
      part: key,
      at,
      pointer: at,
      t: 0,
      root: Nodes.resolve(Nodes.nodeOf(target.specAt(model, scene, key, at)), target),
      check,
      keep: 8,
      grab: Memory.grabOf(scene, key, at, target.hasEnds?.(key, model) ?? false),
      feel: Memory.feelOf(Services.Feel.defaultValue(), 1, scene),
      solver: Services.levenbergMarquardt,
      kernel: Kernel.defaultKernel,
      before: undefined,
      beforeKeys: [],
      beforeLabel: "",
      chain: target.chain,
      heldAfter: target.heldAfter,
      decide: false
    })
    View.previewOf(memory, STAMP)
    return memory
  }
  /** What the actor composes for each preview it emits: the frame, and the keyboard's targets. */
  const frame = (m: Any): void => {
    View.previewOf(m, STAMP)
    View.keyboardOf(m, Camera.identity)
  }
  /** The next render the actor would run, drawn as the target draws it and landed; false when none is left. */
  const landNext = (m: Any): boolean => {
    const job = Land.next(m, undefined)
    if (job === undefined) return false
    const drawn = (state: Any): Any => state === undefined ? undefined : run<Any>(target.render(state, m.scene))
    matchJob(job, {
      Leaf: (leaf: Any) => Land.land(m, leaf, drawn(Land.nextModel(m, leaf))),
      Vary: ({ params, vary }: Any) =>
        Land.landVary(m, vary, params, drawn(m.check(m.model, vary.node.state(params).action)?.next)),
      Blend: ({ blend, choice }: Any) => Land.landBlend(blend, choice, drawn(m.check(m.model, choice.action)?.next))
    })
    return true
  }
  return {
    Effect,
    Option,
    Result,
    Drag,
    Patch,
    Flowchart,
    target,
    Memory,
    Glide,
    run,
    runLoop,
    draw,
    press,
    frame,
    landNext
  }
}

export const probe: Probe = {
  name: "drag-algebra",
  notes: {
    drag: `contract C2's drag engine: start is the first feedback, nothing drawn; ${MODEL} of ${NODES} nodes`,
    heap: "drags only, on the event loop, every render landed after each move; diagrams and measures run nothing"
  },

  drag: async (ctx) => {
    const L = await load(ctx)
    return (graph: Graph, part: Part): DragSubject => {
      const model = modelOf(graph)
      const scene = L.draw(model)
      const key = "node" in part ? `nodes/${part.node}` : `edges/${part.edge[0]}->${part.edge[1]}`
      if (L.Memory.mainMark(scene, key) === undefined) throw new Error(`no mark for ${key}`)
      const from = L.Memory.grabIn(scene, key, "node" in part ? L.Memory.CENTER_GRAB : { _tag: "End", end: "to" })
      // Renders land between moves, untimed: nearest first, as the actor lands them.
      const landSome = (m: Any) => {
        for (let k = 0; k < 3 && L.landNext(m); k++);
      }
      return {
        from,
        press: () => L.press(model, scene, key, from),
        candidates: (held: Any) => held.list.length + held.varies.size,
        move: (held: Any, pointer) => (L.Glide.step(held, pointer, held.t + FRAME_MS), held),
        next: (moved: Any) => (landSome(moved), moved),
        preview: (moved: Any) => L.frame(moved)
      }
    }
  },

  heap: async (ctx) => {
    const L = await load(ctx)
    const { Effect } = L
    /** Drags of each node of a flowchart in turn onto the one two after it, each drop kept. */
    const dragsOf = (feeds: Any) => () => {
      let model: Any = {
        title: feeds.title,
        nodes: feeds.nodes.map((n: Any) => ({ id: n.id, label: n.label })),
        edges: feeds.edges.map((e: Any) => ({ from: e.from, to: e.to }))
      }
      const ids: ReadonlyArray<string> = model.nodes.map((n: Any) => n.id)
      return async (index: number) => {
        const scene = L.draw(model)
        const part = ids[index % ids.length]!
        const onto = ids[(index + 2) % ids.length]!
        const from = L.Memory.grabIn(scene, `nodes/${part}`, L.Memory.CENTER_GRAB)
        const to = L.Memory.grabIn(scene, `nodes/${onto}`, L.Memory.CENTER_GRAB)
        const dropped = await L.runLoop<Any>(Effect.scoped(Effect.gen(function*() {
          const session = yield* L.Drag.start(L.target, {
            state: model,
            scene,
            part: `nodes/${part}`,
            pointer: { at: from, t: 0, seq: 0 }
          })
          const path = [{ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, to]
          for (const [i, at] of path.entries()) {
            yield* session.move({ at, t: FRAME_MS * (i + 1), seq: i + 1 })
            // Every render lands before the pointer goes on: the most the drag holds, whatever the machine's load.
            yield* Effect.timeout(session.awaitSettled, 60_000)
          }
          return yield* session.drop
        })))
        if (L.Option.isSome(dropped)) {
          const next = L.Patch.apply(L.Flowchart)(model, dropped.value.patch)
          if (L.Result.isSuccess(next)) model = next.success
        }
      }
    }
    return ({ feeds }: HeapFixture): HeapWork => ({
      diagrams: () => () => {},
      measures: () => () => {},
      drags: dragsOf(feeds),
      littleDrags: dragsOf({ nodes: [{ id: "a" }, { id: "b" }, { id: "c" }], edges: [{ from: "a", to: "b" }] })
    })
  }
}
