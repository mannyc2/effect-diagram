/**
 * The probe for the rewrite (packages/effect-diagram), written in step 1 against the declared API (plan/API.md).
 * Each loader asks `ctx.has` for the entries it needs and throws an Error named "Unsupported" until they exist, so
 * a measure reports `unsupported` with the missing entries as its reason; a lane whose modules land makes its rows
 * run with no change here. What each measure calls:
 *   layout      BUDGETS `time`: the graph fixture sized with the Measure `Text.layerBuiltin` prepares (labels at 14 px,
 *               group padding), then Effect.runSync(Kernel.run(Layout.layered.run(graph, spacing))), all inside the
 *               timed call; the Measure is prepared once, outside it
 *   typeDraw    public entries only: Mermaid.read([codec]) (read and check), Diagram.draw(codec.diagram) run by
 *               Effect.runSync with Text.layerBuiltin's services built once outside the timed call, Svg.write
 *   firstDraw   the same, in a fresh process, building the services included
 *   firstBoard  Board.make on the flowchart fixture, then Effect UI's server render of BoardView (effect-diagram/ui)
 *   hot         r5's paths on the new API: parse (Mermaid.read with all 33 codecs), check (Diagram.check), draw
 *               (Diagram.draw, as typeDraw runs it), paint (Svg.write), textWraps (the prepared Measure over
 *               wraps.json), boardFirstHtml
 *   drawAt      the render audit's drawing: Mermaid.read, then Diagram.draw at a width, then Svg.write
 *   drag        Drag.probe and Drag.preview on the hundred-node flowchart, after Diagram.draw
 *   elements    BoardView rendered on the server, as the board ships
 *   heap        not ported until step 10's board exists (its three workloads need Board.make's session)
 *   motion      BUDGETS `motion`: both drawings by typeDraw's path at their widths (untimed), Motion.between (the
 *               setup), then Transition.at(t) per frame, alone and with Svg.write
 * Fixture conversion (plain JSON to the rewrite's Flowchart model) happens in the loader or the prepare step.
 */
import type {
  Context,
  Corpus,
  DragSubject,
  Elements,
  First,
  Graph,
  Hot,
  HotOp,
  Motion,
  Part,
  Probe,
  Wraps
} from "../probe.ts"

// The rewrite's modules are reached by computed paths, so they are typed loosely here: the probe is an adapter.
type Any = any

/** Today's type names (the fixtures') as the rewrite's folders under types/. */
const folder = (type: string): string => (type === "quadrantChart" ? "quadrant" : type.toLowerCase())

const TYPES = [
  "agentflow",
  "architecture",
  "block",
  "c4",
  "class",
  "cynefin",
  "er",
  "eventmodeling",
  "flowchart",
  "gantt",
  "gitGraph",
  "info",
  "ishikawa",
  "journey",
  "kanban",
  "mindmap",
  "packet",
  "pie",
  "quadrantChart",
  "radar",
  "railroad",
  "requirement",
  "sankey",
  "sequence",
  "state",
  "swimlane",
  "timeline",
  "treemap",
  "treeView",
  "usecase",
  "venn",
  "wardley",
  "xychart"
]

/** The probe contract's convention: an Error named "Unsupported" says the modules a measure needs do not exist yet. */
const Unsupported = function(this: unknown, reason: string): Error {
  return Object.assign(new Error(reason), { name: "Unsupported" })
} as unknown as new(reason: string) => Error

/** Throws Unsupported unless every entry is exported under this run's conditions. */
const needs = (ctx: Context, ...entries: ReadonlyArray<string>): void => {
  const missing = entries.filter((entry) => !ctx.has(entry))
  if (missing.length > 0) throw new Unsupported(`not exported yet: ${missing.join(", ")}`)
}

const isFailure = (result: Any): boolean => result?._tag === "Failure"
const failure = (result: Any): string => JSON.stringify(result?.failure ?? result).slice(0, 300)

/** Diagram.draw run by Effect.runSync, with Text.layerBuiltin's services built once (outside any timed call). */
const drawer = async (ctx: Context) => {
  needs(ctx, "./Diagram", "./Text")
  const { Effect, Layer } = await import(ctx.resolve("effect"))
  const Diagram = await import(ctx.entry("./Diagram"))
  const Text = await import(ctx.entry("./Text"))
  const services = Effect.runSync(Effect.scoped(Layer.build(Text.layerBuiltin)))
  return (diagram: Any, model: Any, options: Any = {}): Any =>
    Effect.runSync(Effect.provideContext(Diagram.draw(diagram)(model, options), services))
}

/** Mermaid.read with codecs, then Diagram.draw and Svg.write: the reader's whole path. */
const pipeline = async (ctx: Context, types: ReadonlyArray<string>) => {
  needs(ctx, "./Mermaid", "./Diagram", "./Svg", ...types.map((type) => `./types/${folder(type)}/mermaid`))
  const Mermaid = await import(ctx.entry("./Mermaid"))
  const Diagram = await import(ctx.entry("./Diagram"))
  const Svg = await import(ctx.entry("./Svg"))
  const draw = await drawer(ctx)
  const codecs: Array<Any> = []
  for (const type of types) codecs.push((await import(ctx.entry(`./types/${folder(type)}/mermaid`))).mermaid)
  const read = Mermaid.read(codecs)
  /** The codec a read came from: Mermaid.read names the type it detected. */
  const codecOf = (type: string): Any =>
    codecs.find((c) => c.keyword === type || c.diagram?.name === type || c.diagram?.type === type) ??
      (codecs.length === 1 ? codecs[0] : undefined)
  return { Mermaid, Diagram, Svg, codecs, read, codecOf, draw }
}

/** One Mermaid text to SVG, failing loudly so an error is never timed as a success. */
const drawText = (
  p: Awaited<ReturnType<typeof pipeline>>,
  text: string,
  options: Any = {}
): { svg: string; drawn: Any } => {
  const read = p.read(text)
  if (isFailure(read)) throw new Error(`read failed: ${failure(read)}`)
  const codec = p.codecOf(read.success.type)
  if (codec === undefined) throw new Error(`no codec for ${read.success.type}`)
  const drawn = p.draw(codec.diagram, read.success.model, options)
  return { svg: p.Svg.write(drawn.scene), drawn }
}

/** A graph fixture as the rewrite's Flowchart model: nodes, edges, and groups (`group` becomes `parent`). */
const toFlowchart = (graph: Graph): Any => ({
  title: graph.title,
  nodes: graph.nodes.map((n) => ({ id: n.id, label: n.label, ...(n.group === undefined ? {} : { group: n.group }) })),
  edges: graph.edges.map((e) => ({ from: e.from, to: e.to, ...(e.label === undefined ? {} : { label: e.label }) })),
  ...(graph.groups === undefined || graph.groups.length === 0
    ? {}
    : {
      groups: graph.groups.map((g) => ({
        id: g.id,
        ...(g.label === undefined ? {} : { label: g.label }),
        ...(g.group === undefined ? {} : { parent: g.group })
      }))
    })
})

/** A flowchart's board rendered on the server before it measures its room: Board.make, then BoardView's HTML. */
const boardHtml = async (ctx: Context): Promise<(model: Any) => string> => {
  needs(ctx, "./Board", "./types/flowchart", "./ui")
  const { Effect } = await import(ctx.resolve("effect"))
  const { Html, HtmlServer } = await import(ctx.resolve("effect/ui/html"))
  const Board = await import(ctx.entry("./Board"))
  const { Flowchart } = await import(ctx.entry("./types/flowchart"))
  const { BoardView } = await import(ctx.entry("./ui"))
  return (model) =>
    Effect.runSync(
      Effect.scoped(
        Effect.gen(function*() {
          const board = yield* Board.make(Flowchart)(model)
          const Page = Html.component({ name: "Board" }).make({
            init: () => null,
            update: ($: Any) => $.model,
            view: (h: Any) => BoardView(h, board)
          })
          return (yield* HtmlServer.renderToHtml(Page, {}, { budget: 0 })).html as string
        })
      )
    )
}

const LABEL = { family: "Geist", size: 14, weight: 500 }

/** The Measure Text.layerBuiltin prepares: what Diagram.draw measures with on a page that has no font file. */
const prepared = async (ctx: Context): Promise<(run: Any) => Any> => {
  needs(ctx, "./Text")
  const { Effect } = await import(ctx.resolve("effect"))
  const Text = await import(ctx.entry("./Text"))
  const prepare = Effect.flatMap(Text.TextMetrics, (metrics: Any) => metrics.prepare([LABEL]))
  return Effect.runSync(Effect.provide(prepare, Text.layerBuiltin))
}
const SPACING = { node: 24, rank: 48, edge: 12 }

const probe: Probe = {
  name: "rewrite",
  notes: {
    layout:
      "Text.layerBuiltin's Measure (prepared once) for every label, the Layout.Graph built, then Effect.runSync(Kernel.run(Layout.layered.run(graph, spacing))), inside the timed call",
    typeDraw:
      "Mermaid.read([codec]) + Diagram.draw(codec.diagram) by Effect.runSync (services built once) + Svg.write, public entries only",
    firstDraw:
      "imports effect-diagram/Mermaid, /Diagram, /Svg and /types/flowchart/mermaid, then reads, draws and writes the flowchart fixture",
    firstBoard:
      "imports effect, effect/ui/html (Effect UI), effect-diagram/Board and effect-diagram/ui; Board.make, then the server render of BoardView",
    hot:
      "r5's paths on the new API: Mermaid.read with every codec, Diagram.check, Diagram.draw by Effect.runSync, Svg.write, Text.layerBuiltin's Measure over wraps.json, the 200-node board's server render",
    motion:
      "both texts read and drawn as typeDraw does (untimed), Motion.between(from, to, { duration }) as the setup, then Transition.at(t) per frame, alone and with Svg.write; public entries only"
  },

  layout: async (ctx) => {
    needs(ctx, "./Layout", "./Kernel")
    const { Effect } = await import(ctx.resolve("effect"))
    const Layout = await import(ctx.entry("./Layout"))
    const Kernel = await import(ctx.entry("./Kernel"))
    const measure = await prepared(ctx)
    return (graph: Graph) => () => {
      const box = (text: string) => measure({ text, font: LABEL, maxWidth: 200 })
      const sized = {
        direction: "TB",
        nodes: graph.nodes.map((n) => {
          const b = box(n.label)
          return {
            id: n.id,
            width: b.width + 24,
            height: b.height + 16,
            ...(n.group === undefined ? {} : { group: n.group })
          }
        }),
        edges: graph.edges.map((e, i) => ({
          id: `${e.from}->${e.to}#${i}`,
          from: e.from,
          to: e.to,
          ...(e.label === undefined ? {} : { label: box(e.label) })
        })),
        groups: (graph.groups ?? []).map((g) => ({
          id: g.id,
          padding: 16,
          ...(g.group === undefined ? {} : { parent: g.group }),
          ...(g.label === undefined ? {} : { label: box(g.label) })
        })),
        rules: []
      }
      Effect.runSync(Kernel.run(Layout.layered.run(sized, SPACING), "layout"))
    }
  },

  typeDraw: async (ctx) => {
    // The runner calls the returned function per type synchronously, so each type's pipeline is imported here.
    const pipelines = new Map<string, Awaited<ReturnType<typeof pipeline>>>()
    for (const type of TYPES) {
      if (ctx.has(`./types/${folder(type)}/mermaid`)) pipelines.set(type, await pipeline(ctx, [type]))
    }
    if (pipelines.size === 0) throw new Unsupported("no type's ./types/<name>/mermaid is exported yet")
    return (type, mermaid) => {
      const p = pipelines.get(type)
      if (p === undefined) throw new Unsupported(`not exported yet: ./types/${folder(type)}/mermaid`)
      return () => drawText(p, mermaid).svg
    }
  },

  firstDraw: async (ctx): Promise<First> => {
    const p = await pipeline(ctx, ["flowchart"])
    return (mermaid) => drawText(p, mermaid).svg
  },

  firstBoard: async (ctx): Promise<First> => {
    needs(ctx, "./Mermaid", "./types/flowchart/mermaid")
    const Mermaid = await import(ctx.entry("./Mermaid"))
    const { mermaid: codec } = await import(ctx.entry("./types/flowchart/mermaid"))
    const html = await boardHtml(ctx)
    return (text) => {
      const read = Mermaid.read([codec])(text)
      if (isFailure(read)) throw new Error("the flowchart fixture didn't read")
      return html(read.success.model)
    }
  },

  hot: async (ctx): Promise<Hot> => {
    let loaded: Promise<Awaited<ReturnType<typeof corpusOf>>> | undefined
    const C = (corpus: Corpus) => (loaded ??= corpusOf(ctx, corpus))
    return {
      parse: async (corpus): Promise<HotOp<ReadonlyArray<string>>> => {
        const { examples, read } = await C(corpus)
        return {
          items: examples.length,
          input: () => examples,
          run: (texts) => {
            for (const text of texts) read(text)
          }
        }
      },
      check: async (corpus): Promise<HotOp<Array<unknown>>> => {
        const { entries, p } = await (await C(corpus)).models()
        const checks = entries.map((e) => p.Diagram.check(e.codec.diagram))
        return {
          items: entries.length,
          input: () => entries.map((e) => structuredClone(e.model)),
          run: (models) => models.forEach((m, i) => checks[i](m))
        }
      },
      draw: async (corpus): Promise<HotOp<Array<unknown>>> => {
        const { drawable, p } = await (await C(corpus)).models()
        return {
          items: drawable.length,
          input: () => drawable.map((e) => structuredClone(e.model)),
          run: (models) => models.forEach((m, i) => p.draw(drawable[i]!.codec.diagram, m))
        }
      },
      paint: async (corpus): Promise<HotOp<ReadonlyArray<Any>>> => {
        const { scenes, p } = await (await C(corpus)).models()
        return {
          items: scenes.length,
          input: () => scenes,
          run: (ss) => {
            for (const scene of ss) p.Svg.write(scene)
          }
        }
      },
      textWraps: async ({ wraps }: Wraps): Promise<HotOp<Wraps["wraps"]>> => {
        // A Measure from the tables, prepared once: it keeps no cache, so each wrap is a first layout.
        const measure = await prepared(ctx)
        return {
          items: wraps.length,
          input: () => wraps,
          run: (ws) => {
            for (const [text, maxWidth, size] of ws) measure({ text, font: { family: "Geist", size }, maxWidth })
          }
        }
      },
      boardFirstHtml: async (graph): Promise<HotOp<Any>> => {
        const html = await boardHtml(ctx)
        return { input: () => toFlowchart(structuredClone(graph)), run: html }
      }
    }
  },

  drawAt: async (ctx) => {
    const p = await pipeline(
      ctx,
      TYPES.filter((type) => ctx.has(`./types/${folder(type)}/mermaid`)).length > 0
        ? TYPES.filter((type) => ctx.has(`./types/${folder(type)}/mermaid`))
        : ["flowchart"]
    )
    return (mermaid, { width }) => {
      const read = p.read(mermaid)
      if (isFailure(read)) return undefined
      const { svg, drawn } = drawText(p, mermaid, width === undefined ? {} : { width })
      return { svg, problems: drawn.problems.map((problem: Any) => `${problem.code}: ${problem.message}`) }
    }
  },

  drag: async (ctx) => {
    needs(ctx, "./Drag", "./Diagram", "./types/flowchart")
    const Drag = await import(ctx.entry("./Drag"))
    const { Flowchart } = await import(ctx.entry("./types/flowchart"))
    const draw = await drawer(ctx)
    return (graph: Graph, part: Part): DragSubject => {
      const model = toFlowchart(graph)
      const { scene } = draw(Flowchart, model)
      const ref = "node" in part
        ? ["nodes", graph.nodes.findIndex((n) => n.id === part.node)]
        : ["edges", graph.edges.findIndex((e) => e.from === part.edge[0] && e.to === part.edge[1])]
      const mark = scene.marks.find((m: Any) => JSON.stringify(m.of ?? m.part) === JSON.stringify(ref))
      if (mark === undefined) throw new Unsupported("the scene's marks carry no part reference yet")
      const from = { x: mark.x + (mark.width ?? 0) / 2, y: mark.y + (mark.height ?? 0) / 2 }
      const probeAt = Drag.probe(Flowchart)
      const preview = Drag.preview(Flowchart)
      return {
        from,
        press: () => ({ states: Drag.states(Flowchart)(model, scene, ref), at: from }),
        candidates: (held: Any) => held.states.length,
        move: (_held: Any, pointer) => probeAt(model, scene, ref, pointer),
        next: (moved: Any) => ({ states: [], at: moved }),
        preview: (moved: Any) => {
          if (moved !== undefined) preview(model, scene, moved)
        }
      }
    }
  },

  motion: async (ctx): Promise<Motion> => {
    needs(ctx, "./Motion")
    const Motion = await import(ctx.entry("./Motion"))
    const p = await pipeline(
      ctx,
      ["flowchart", "pie", "xychart"].filter((t) => ctx.has(`./types/${folder(t)}/mermaid`))
    )
    return (from, to) => {
      const a = drawText(p, from.mermaid, { width: from.width }).drawn.scene
      const b = drawText(p, to.mermaid, { width: to.width }).drawn.scene
      return {
        make: (duration) => Motion.between(a, b, { duration }).at,
        write: (frame) => p.Svg.write(frame),
        marks: (frame: Any) => frame.marks.length
      }
    }
  },
  elements: async (ctx): Promise<Elements> => {
    needs(ctx, "./Board", "./types/flowchart", "./types/flowchart/mermaid", "./Mermaid", "./Diagram", "./Svg")
    const first = await probe.firstBoard!(ctx)
    const html = await boardHtml(ctx)
    const p = await pipeline(ctx, TYPES.filter((type) => ctx.has(`./types/${folder(type)}/mermaid`)))
    return {
      board: (diagram) => ({ shipped: html(diagram) }),
      boardFromMermaid: (text) => ({ shipped: String(first(text)) }),
      figure: (text) => {
        const read = p.read(text)
        return isFailure(read) ? undefined : { shipped: drawText(p, text).svg }
      }
    }
  }
}

/** The corpus read once with every codec the package exports: what parse, check, draw and paint run over. */
/**
 * The corpus's texts and Mermaid.read with every type's codec: all `parse` needs (./Mermaid and the types' mermaid
 * modules), so it runs from step 7. The models, the drawable ones and their scenes (check, draw and paint) are made
 * when first asked, through the whole pipeline.
 */
const corpusOf = async (ctx: Context, corpus: Corpus) => {
  const types = TYPES.filter((type) => ctx.has(`./types/${folder(type)}/mermaid`))
  if (types.length === 0) throw new Unsupported("no type's ./types/<name>/mermaid is exported yet")
  needs(ctx, "./Mermaid")
  const Mermaid = await import(ctx.entry("./Mermaid"))
  const codecs: Array<Any> = []
  for (const type of types) codecs.push((await import(ctx.entry(`./types/${folder(type)}/mermaid`))).mermaid)
  const read: (text: string) => Any = Mermaid.read(codecs)
  const examples = Object.keys(corpus.files).sort().flatMap((file) => [...(corpus.files[file] ?? [])])
  const made = async () => {
    const p = await pipeline(ctx, types)
    const entries = examples.flatMap((text) => {
      const read = p.read(text)
      if (isFailure(read)) return []
      const codec = p.codecOf(read.success.type)
      return codec === undefined ? [] : [{ codec, model: read.success.model }]
    })
    const drawable = entries.filter((e) => !isFailure(p.Diagram.check(e.codec.diagram)(e.model)))
    const scenes = drawable.map((e) => p.draw(e.codec.diagram, e.model).scene)
    return { entries, drawable, scenes, p }
  }
  let models: ReturnType<typeof made> | undefined
  return { examples, read, models: () => (models ??= made()) }
}

export default probe
