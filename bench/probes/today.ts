/**
 * The probe for today's API (effect-diagram main 9fed63dc). Each loader ports the worktree's own bench code for its
 * measure, line for line where the bench has one, so its numbers calibrate against `bun run bench`, bench/heap.ts
 * and `bun run elements`:
 *   layout      bench/run.ts `drawn`: Arrange.draw(diagram, Algorithm.choose(Data.ALL, diagram.layout?.type))
 *   drag        bench/drag.ts `flowchart()` and `time()`'s press, move, preview and prepared press
 *   heap        bench/heap.ts `readAndDrawn`, `measured`, `dragged`
 *   elements    bench/ui/elements.ts `ofBoard`, `ofFigure`, `boardAt`, `formAt`, `shiftsOf`
 *   typeDraw    bench/mermaid.ts `renderMermaid` (Format.render: read, check, draw, SVG), public entries only
 *   firstDraw   the same render, in a fresh process, public entries only
 *   firstBoard  Mermaid.Flowchart.read, Flowchart.checked, then Effect UI's HtmlServer.renderToHtml of Board.Board
 *   hot         research/r5-perf/prof/hot.ts with its corpus.ts and ssr.ts, line for line: the corpus read once through
 *               the Formats layer, each path over the entries that read (check), check clean (draw), draw (paint)
 * Erasable TypeScript only, so Node can strip it.
 */
import type {
  Context,
  Corpus,
  DragSubject,
  Elements,
  First,
  Graph,
  HeapFixture,
  HeapWork,
  Hot,
  HotOp,
  Part,
  Probe,
  Shown
} from "../probe.ts"

// Today's modules are reached by computed paths, so they are typed loosely here: the probe is an adapter.
type Any = any

const idOf = (part: Part): string => ("node" in part ? `node:${part.node}` : `edge:${part.edge[0]}>${part.edge[1]}`)

/** bench/mermaid.ts's renderMermaid, built from the public entries "." and "./mermaid". */
const renderer = async (ctx: Context) => {
  const { Effect } = await import(ctx.resolve("effect"))
  const { Format, Limits } = await import(ctx.entry("."))
  const { all } = await import(ctx.entry("./mermaid"))
  const MERMAID = Format.Formats.layer([all])
  return (text: string): Any =>
    Effect.runSync(
      Effect.result(
        Format.render({ text, format: "mermaid" }, {}).pipe(
          Effect.catchTag("LoadError", (error: unknown) => Effect.die(error)),
          Effect.provideService(Limits.Current, {}),
          Effect.provide(MERMAID)
        )
      )
    )
}

const svgOf = (rendered: Any): string => {
  if (rendered._tag !== "Success") throw new Error(`render failed: ${JSON.stringify(rendered.failure).slice(0, 300)}`)
  return rendered.success.svg
}

/** research/r5-perf/prof/corpus.ts: the corpus read once, with the pieces each hot path needs. */
const corpusOf = async (ctx: Context, corpus: Corpus) => {
  const { Effect, Layer } = await import(ctx.resolve("effect"))
  const { Format } = await import(ctx.file("src/index.ts"))
  const Type = await import(ctx.file("src/draw/Type.ts"))
  const { all } = await import(ctx.file("src/mermaid/index.ts"))
  const Problem = await import(ctx.file("src/model/Problem.ts"))
  const examples = Object.keys(corpus.files).sort().flatMap((file) => (corpus.files[file] ?? []).map((text) => text))
  const MERMAID = Format.Formats.layer([all])
  const context = Effect.runSync(Effect.scoped(Layer.build(MERMAID)))
  const readOnce = (text: string): Any =>
    Effect.runSync(Format.read({ text, format: "mermaid" }).pipe(Effect.orDie, Effect.provideContext(context)))
  const entries = examples.flatMap((text) => {
    const entry = readOnce(text).entries[0]
    return entry === undefined ? [] : [{ type: entry.type, model: entry.model }]
  })
  const drawable = entries.filter((entry) => {
    try {
      return Problem.errors(entry.type.check(entry.model)).length === 0
    } catch {
      return false
    }
  })
  const pictures = drawable.flatMap((entry) => {
    try {
      return [Type.still(entry.type, entry.model)]
    } catch {
      return []
    }
  })
  return { examples, readOnce, entries, drawable, pictures, Type }
}

const hot = async (ctx: Context): Promise<Hot> => {
  let loaded: ReturnType<typeof corpusOf> | undefined
  const C = (corpus: Corpus) => (loaded ??= corpusOf(ctx, corpus))
  return {
    parse: async (corpus): Promise<HotOp<ReadonlyArray<string>>> => {
      const { examples, readOnce } = await C(corpus)
      return {
        items: examples.length,
        input: () => examples,
        run: (texts) => {
          for (const text of texts) readOnce(text)
        }
      }
    },
    check: async (corpus): Promise<HotOp<Array<unknown>>> => {
      const { entries } = await C(corpus)
      return {
        items: entries.length,
        input: () => entries.map((e) => structuredClone(e.model)),
        run: (models) => models.forEach((m, i) => entries[i]!.type.check(m))
      }
    },
    draw: async (corpus): Promise<HotOp<Array<unknown>>> => {
      const { drawable, Type } = await C(corpus)
      return {
        items: drawable.length,
        input: () => drawable.map((e) => structuredClone(e.model)),
        run: (models) => models.forEach((m, i) => Type.still(drawable[i]!.type, m))
      }
    },
    paint: async (corpus): Promise<HotOp<ReadonlyArray<Any>>> => {
      const { pictures } = await C(corpus)
      const Svg = await import(ctx.file("src/picture/Svg.ts"))
      return {
        items: pictures.length,
        input: () => pictures,
        run: (ps) => {
          for (const picture of ps) Svg.render(picture)
        }
      }
    },
    textWraps: async ({ wraps }): Promise<HotOp<ReadonlyArray<readonly [string, number, number]>>> => {
      const Measure = await import(ctx.file("src/internal/text/Measure.ts"))
      const Label = await import(ctx.file("src/text/Label.ts"))
      return {
        items: wraps.length,
        input: () => wraps,
        run: (ws) => {
          for (const [text, maxWidth, size] of ws) Label.layout(text, { maxWidth, size, measure: Measure.geist })
        }
      }
    },
    boardFirstHtml: async (graph): Promise<HotOp<Any>> => {
      const boardHtml = await boardHtmlOf(ctx)
      return { input: () => structuredClone(graph), run: boardHtml }
    }
  }
}

/** research/r5-perf/prof/ssr.ts: a flowchart's board rendered to HTML before it has measured its room. */
const boardHtmlOf = async (ctx: Context) => {
  const { Effect, Option, Schema } = await import(ctx.resolve("effect"))
  const { Html, HtmlServer } = await import(ctx.resolve("@effect/ui/html"))
  const Flowchart = await import(ctx.file("src/types/Flowchart.ts"))
  const { Board } = await import(ctx.file("src/ui/index.ts"))
  const Elements = await import(ctx.file("src/ui/internal/Elements.ts"))
  const MARKERS = /<!--(?:[[\]][^>]*?|)-->/g
  const toString = (view: (h: Any) => Any): string => {
    const Page = Html.component({ name: "BoardPage", model: Schema.Null, message: Schema.Never }).make({
      init: () => null,
      update: ($: Any) => $.model,
      view: (h: Any) => view(h)
    })
    return Effect.runSync(HtmlServer.renderToHtml(Page, {}, { budget: 0 })).html.replace(MARKERS, "")
  }
  const cardOf = (diagram: Any, h: Any) => (mark: Any) => {
    const [part, at] = mark.of
    const node = mark.role === "node" && part === "nodes" && typeof at === "number" ? diagram.nodes[at] : undefined
    return node === undefined
      ? undefined
      : h.div.class("tile").children(
        h.span.class("label").children(node.label),
        ...(node.note === undefined ? [] : [h.span.class("note").children(node.note)])
      )
  }
  return (diagram: Any): string =>
    toString((h) => {
      const model = { ...Board.init({ id: "board" }), width: Option.none() }
      return Elements.element(
        Board.elements(model, { type: Flowchart.type, state: diagram, allow: [Board.pin] }, {
          card: cardOf(diagram, h)
        }),
        h
      )
    })
}

const probe: Probe = {
  name: "today (9fed63dc)",
  notes: {
    layout: "Arrange.draw with Algorithm.choose(Data.ALL, layout), as bench/run.ts times layout (no paint)",
    drag:
      "Drag.of(Flowchart); press = Drag.spec + Drag.press with candidates placed by Flowchart.type.place; step = Drag.move (bench/drag.ts)",
    heap: "Board.drawn / Board.update loops of bench/heap.ts on its FLOW and Ptr.feeds",
    elements:
      "Board.elements rendered by Effect UI HtmlServer.renderToHtml (budget 0), comment markers removed (bench/ui/elements.ts)",
    typeDraw:
      "Format.render({ format: 'mermaid' }) with effect-diagram/mermaid's `all`: read + check + draw + Svg.render",
    firstDraw: "imports effect, effect-diagram and effect-diagram/mermaid, then Format.render of the flowchart fixture",
    firstBoard:
      "imports effect, @effect/ui/html, effect-diagram/mermaid, /types and /ui; Mermaid.Flowchart.read, Flowchart.checked, HtmlServer.renderToHtml(Board.Board, allow pin, steps, zoom)",
    hot:
      "research/r5-perf/prof/hot.ts's modes on today's internals (Format.read through a built Formats context, type.check, Type.still, Svg.render, Label.layout with Measure.geist, r5's ssr.ts boardHtml)"
  },

  hot,

  layout: async (ctx) => {
    const { Result } = await import(ctx.resolve("effect"))
    const Algorithm = await import(ctx.file("src/draw/Algorithm.ts"))
    const Arrange = await import(ctx.file("src/internal/draw/Arrange.ts"))
    const Data = await import(ctx.file("src/internal/draw/graph/Data.ts"))
    return (graph: Graph) => {
      const diagram: Any = graph
      return () => {
        if (Result.isFailure(Arrange.draw(diagram, Algorithm.choose(Data.ALL, diagram.layout?.type)))) {
          throw new Error(`${diagram.title} didn't draw`)
        }
      }
    }
  },

  drag: async (ctx) => {
    const { Option } = await import(ctx.resolve("effect"))
    const Mark = await import(ctx.file("src/model/Mark.ts"))
    const { errors } = await import(ctx.file("src/model/Problem.ts"))
    const PictureOps = await import(ctx.file("src/picture/Picture.ts"))
    const { Drag } = await import(ctx.file("src/drag/index.ts"))
    const Flowchart = await import(ctx.file("src/types/Flowchart.ts"))
    const DRAG = Drag.of(Flowchart)
    /** bench/drag.ts `flowchart()`: each state's drawing and placement kept as a board keeps them. */
    const flowchart = () => {
      const drawings = new WeakMap<object, Any>()
      const draw = (state: Any): Any => {
        const known = drawings.get(state)
        if (known !== undefined) return known
        const picture = Flowchart.type.draw(state)
        drawings.set(state, picture)
        return picture
      }
      const drag = (state: Any, part: string): Any => {
        const mark = PictureOps.find(draw(state), part)
        return mark === undefined ? undefined : Option.getOrUndefined(Drag.spec(DRAG, state, mark))
      }
      const placements = new WeakMap<object, Any>()
      const place = (state: Any, part: string): Any => {
        const known = placements.get(state)
        const placed = known ?? Flowchart.type.place?.(state) ?? draw(state)
        if (known === undefined) placements.set(state, placed)
        return PictureOps.find(placed, part)
      }
      return { draw, drag, check: (state: Any) => errors(Flowchart.type.check(state)).length === 0, place }
    }
    return (graph: Graph, target: Part): DragSubject => {
      const subject = flowchart()
      const state: Any = graph
      const part = idOf(target)
      const mark = PictureOps.find(subject.draw(state), part)
      if (mark === undefined) throw new Error(`no ${part}`)
      const press = () => {
        const spec = subject.drag(state, part)
        if (spec === undefined) throw new Error(`${part} doesn't drag`)
        return Drag.press(spec, {
          draw: subject.draw,
          part,
          anchor: { x: 0.5, y: 0.5 },
          start: state,
          check: subject.check,
          drag: subject.drag,
          place: subject.place
        })
      }
      return {
        from: Mark.middle(mark),
        press,
        candidates: (held: Any) => Drag.targets(held.memory).length,
        move: (held: Any, pointer) => Drag.move(held, pointer),
        next: (moved: Any) => moved.held,
        preview: (moved: Any) => moved.step.preview(),
        prepared: () => {
          const spec = subject.drag(state, part)
          if (spec === undefined) throw new Error(`${part} doesn't drag`)
          const context = {
            draw: subject.draw,
            part,
            anchor: { x: 0.5, y: 0.5 },
            start: state,
            check: subject.check,
            drag: subject.drag,
            place: subject.place
          }
          for (const work = Drag.prepare(spec, context); work.next().done !== true;);
          return () => Drag.press(spec, context)
        }
      }
    }
  },

  heap: async (ctx) => {
    const { Option, Result } = await import(ctx.resolve("effect"))
    const Board = await import(ctx.file("src/draw/Board.ts"))
    const Diagram = await import(ctx.file("src/model/Diagram.ts"))
    const Mark = await import(ctx.file("src/model/Mark.ts"))
    const PictureOps = await import(ctx.file("src/picture/Picture.ts"))
    const { Drag } = await import(ctx.file("src/drag/index.ts"))
    const Flowchart = await import(ctx.file("src/types/Flowchart.ts"))
    return (fixture: HeapFixture): HeapWork => {
      const ROOMS = fixture.rooms.map((room) => (room === null ? undefined : room))
      const STEPS = fixture.steps
      const flow = (): Any => Diagram.make(fixture.flow)
      const roomed = (room: number | undefined, sizes: Any = {}): Any => ({
        ...Board.init({ id: "flow" }),
        width: Option.fromUndefinedOr(room),
        sizes
      })
      const drawn = (model: Any, state: Any): void => {
        if (Board.drawn(model, { type: Flowchart.type, state }).marks.length < STEPS) {
          throw new Error("the heap bench's flow didn't draw")
        }
      }
      return {
        diagrams: () => (index) => {
          const made = flow()
          drawn(roomed(undefined), made)
          drawn(roomed(ROOMS[index % ROOMS.length]), Result.getOrThrow(Flowchart.checked(made)))
        },
        measures: () => {
          const made = flow()
          return (index) =>
            drawn(
              roomed(ROOMS[index % ROOMS.length], {
                "node:n0": { width: 164 + (index % 40), height: 52 + (index % 9) }
              }),
              made
            )
        },
        drags: () => {
          const feeds: Any = fixture.feeds
          const allow = [Drag.of(Flowchart)]
          let model: Any = Board.init({ id: "feeds" })
          let state: Any = feeds
          const ids: ReadonlyArray<string> = feeds.nodes.map((node: Any) => node.id)
          const step = (event: Any): ReadonlyArray<Any> => {
            const [next, requests] = Board.update(model, event, { type: Flowchart.type, state, allow })
            model = next
            for (const request of requests) if (request._tag === "Dropped") state = request.state
            return requests
          }
          return (index) => {
            const [part, onto] = [`node:${ids[index % ids.length]}`, `node:${ids[(index + 2) % ids.length]}`]
            const picture = Flowchart.type.draw(state)
            const [mark, target] = [PictureOps.find(picture, part), PictureOps.find(picture, onto)]
            if (mark === undefined || target === undefined) {
              throw new Error(`the heap bench's feeds has no ${part} or ${onto}`)
            }
            const from = Mark.middle(mark)
            const to = Mark.middle(target)
            const by = { x: to.x - from.x, y: to.y - from.y }
            const before = state
            step({ _tag: "Grabbed", id: part, at: from })
            step({ _tag: "Moved", at: { x: from.x + by.x / 2, y: from.y + by.y / 2 } })
            step({ _tag: "Moved", at: to })
            const asked = step({ _tag: "Released", at: to })
            if (state === before) throw new Error(`the heap bench's drag of ${part} changed nothing`)
            for (const request of asked) {
              if (request._tag === "Frame") step({ _tag: "Frame", ticket: request.ticket, now: 0, isReduced: true })
            }
            if (Option.isSome(model.play.playing)) throw new Error(`the heap bench's drop of ${part} still plays`)
          }
        }
      }
    }
  },

  elements: async (ctx): Promise<Elements> => {
    const { Html, HtmlServer } = await import(ctx.resolve("@effect/ui/html"))
    const { Effect, Option, Result, Schema } = await import(ctx.resolve("effect"))
    const { Mermaid } = await import(ctx.entry("./mermaid"))
    const { Flowchart } = await import(ctx.entry("./types"))
    const { Board } = await import(ctx.entry("./ui"))
    const Elements = await import(ctx.file("src/ui/internal/Elements.ts"))
    const render = await renderer(ctx)
    const MARKERS = /<!--(?:[[\]][^>]*?|)-->/g
    const toString = (view: (h: Any) => Any): string => {
      const Page = Html.component({ name: "BoardPage", model: Schema.Null, message: Schema.Never }).make({
        init: () => null,
        update: ($: Any) => $.model,
        view: (h: Any) => view(h)
      })
      return Effect.runSync(HtmlServer.renderToHtml(Page, {}, { budget: 0 })).html.replace(MARKERS, "")
    }
    const cardOf = (diagram: Any, h: Any) => (mark: Any) => {
      const [part, at] = mark.of
      const node = mark.role === "node" && part === "nodes" && typeof at === "number" ? diagram.nodes[at] : undefined
      return node === undefined
        ? undefined
        : h.div.class("tile").children(
          h.span.class("label").children(node.label),
          ...(node.note === undefined ? [] : [h.span.class("note").children(node.note)])
        )
    }
    type ShownBoard = { readonly board: Any; readonly diagram: Any }
    const boardAt = (shown: ShownBoard, width: number | undefined): string =>
      toString((h) => {
        const model = { ...Board.init({ id: "board" }), width: Option.fromUndefinedOr(width) }
        const card = shown.diagram === undefined ? undefined : cardOf(shown.diagram, h)
        return Elements.element(Board.elements(model, shown.board, { card }), h)
      })
    const PICTURE = { draw: (picture: Any) => picture }
    const PINNED = [Board.pin]
    const formAt = (shown: ShownBoard, width: number): string =>
      boardAt({
        ...shown,
        board: {
          type: PICTURE,
          state: Board.drawn({ ...Board.init({ id: "board" }), width: Option.some(width) }, shown.board),
          allow: PINNED
        }
      }, undefined)
    const said = (html: string, what: string, pattern: RegExp): RegExpExecArray => {
      const found = pattern.exec(html)
      if (found === null) throw new Error(`a board's HTML states no ${what}: ${html.slice(0, 200)}`)
      return found
    }
    const PLANE = /class="ed-plane[^"]*" style="position: relative; width: ([\d.]+)px; height: ([\d.]+)px/
    const planeOf = (html: string): string => {
      const [, width, height] = said(html, "box for its plane", PLANE)
      const marks = [...html.matchAll(/data-mark="([^"]*)"/g)].map((found) => found[1])
      return `its plane, ${width} by ${height} pixels, with ${marks.length} marks: ${marks.join(" ")}`
    }
    const ROOMS = [1200, 700, 390] as const
    const short = (shown: string): string => shown.replace(/, with .*$/, "")
    const shiftsOf = (shown: ShownBoard, rooms: ReadonlyArray<number>) => {
      const was = planeOf(boardAt(shown, undefined))
      return rooms.flatMap((room) => {
        const is = planeOf(boardAt(shown, room))
        return was === is
          ? []
          : [{ room, was: short(was), is: short(was) === short(is) ? `${short(is)}, not the same marks` : short(is) }]
      })
    }
    const ROOM = { wide: 100_000, narrow: 1 }
    const PHONE = 600
    const BUILT_ROOMS = [ROOMS[0], ROOMS[2], PHONE, PHONE - 1]
    const ofBoard = (diagram: Any): Shown | undefined => {
      if (Result.isFailure(Flowchart.checked(diagram))) return undefined
      const flow: ShownBoard = { board: { type: Flowchart.type, state: diagram, allow: PINNED }, diagram }
      const built: ShownBoard = {
        board: { type: PICTURE, state: Flowchart.type.draw(diagram), allow: PINNED },
        diagram
      }
      const wide = formAt(flow, ROOM.wide)
      const narrow = formAt(flow, ROOM.narrow)
      return {
        shipped: boardAt(flow, undefined),
        // elements.ts holds the larger form by bytes, the wide one on a tie: the runner picks the first largest.
        forms: [wide, narrow],
        readings: BUILT_ROOMS.length,
        shifts: shiftsOf(built, BUILT_ROOMS).map((shift) =>
          `shifts in a room of ${shift.room} pixels: ${shift.was} before the board measures, ${shift.is} after`
        ),
        refits: shiftsOf(flow, ROOMS).map((shift) => shift.room)
      }
    }
    return {
      board: (diagram) => ofBoard(diagram),
      boardFromMermaid: (text) => {
        const read = Mermaid.Flowchart.read(text)
        return Result.isSuccess(read) ? ofBoard(read.success.model) : undefined
      },
      figure: (text) => {
        const drawn = render(text)
        if (Result.isFailure(drawn)) return undefined
        const html = boardAt({ board: { type: PICTURE, state: drawn.success.picture }, diagram: undefined }, undefined)
        return { shipped: html, forms: [html], readings: 0, shifts: [], refits: [] }
      }
    }
  },

  typeDraw: async (ctx) => {
    const render = await renderer(ctx)
    return (_type, mermaid) => () => svgOf(render(mermaid))
  },

  firstDraw: async (ctx): Promise<First> => {
    const render = await renderer(ctx)
    return (mermaid) => svgOf(render(mermaid))
  },

  firstBoard: async (ctx): Promise<First> => {
    const { Effect, Result } = await import(ctx.resolve("effect"))
    const { HtmlServer } = await import(ctx.resolve("@effect/ui/html"))
    const { Mermaid } = await import(ctx.entry("./mermaid"))
    const { Flowchart } = await import(ctx.entry("./types"))
    const { Board } = await import(ctx.entry("./ui"))
    return (mermaid) => {
      const read = Mermaid.Flowchart.read(mermaid)
      if (Result.isFailure(read)) throw new Error("the flowchart fixture didn't read")
      const model = read.success.model
      if (Result.isFailure(Flowchart.checked(model))) throw new Error("the flowchart fixture didn't check")
      const { html } = Effect.runSync(
        HtmlServer.renderToHtml(Board.Board, {
          id: "board",
          type: Flowchart.type,
          state: model,
          allow: [Board.pin, Board.steps, Board.zoom]
        }, { budget: 0 })
      )
      return html
    }
  }
}

export default probe
