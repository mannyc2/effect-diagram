/**
 * With Effect: the one-line presets, measurement as a service each runner provides, a rasterizer and a solver swapped
 * for one's own, drawing's spans in Effect's devtools, a repository's diagrams rendered by a program, a stream of
 * models drawn, and a board inside an Effect UI component. Every example's code runs in test/code; the providers are a
 * file under `effect/`, which test/guidePrograms.test.ts runs.
 * test/guideGoal4.test.ts runs ELK behind a worker, under a route and a plan.
 */
import { code, file, type Guide, page, section, shows, text } from "./guide.ts"

export const files = { providers: "guides/effect/providers.ts" } as const

export const guide: Guide = {
  group: "Going further",
  files,
  page: (read) =>
    page({
      id: "effect",
      title: "With Effect",
      lede: "The library is Effect code: measurement is a service you provide, drawing runs as spans, a stream of " +
        "models draws, and a board lives inside an Effect UI component.",
      blocks: [
        section("presets", "One line of services"),
        text(
          "presets-what",
          "A drawing is an Effect, and what it needs is in its type: `Diagram.draw` and `Visual.compile` ask for " +
            "`Text.TextMetrics`, a PNG for `Png.Rasterizer` and `Text.Fonts`, a video for `Video.Encoder`. A " +
            "program that leaves one out does not compile. `effect-diagram/Layers` provides the usual sets in one " +
            "`Effect.provide`:\n\n" +
            "- `Layers.headless`: the measure and the fonts of the face the package ships, the built-in layout " +
            "engines as the `Solver`, the drag's solver, and motion at full strength. No platform, no files, no " +
            "network: it runs anywhere.\n" +
            "- `Layers.render`: `headless` and the fastest rasterizer the host has (`Png.layerAuto`: the native " +
            "resvg where it is installed, else the WASM one). It asks the host for `FileSystem` and `Path`, " +
            "which `@effect/platform-bun`'s `BunServices.layer` or Node's provides.\n" +
            "- `Layers.browser`: a page's. `headless`'s measure and solvers, so server and browser draw alike, with " +
            "the window's animation frames, the reader's `prefers-reduced-motion`, an `A11y.Announcer` that " +
            "speaks through live regions, and the `AtomRegistry` a board's view reads through.\n" +
            "- `Layers.test`: `headless`, whose measure is the same on every machine and whose clock a `TestClock` " +
            "steps."
        ),
        code(
          "presets-code",
          "ts",
          "import * as BunServices from \"@effect/platform-bun/BunServices\"\n" +
            "import * as Layers from \"effect-diagram/Layers\"\n\n" +
            "const svg = Diagram.draw(Flowchart, model).pipe(\n" +
            "  Effect.map((drawn) => Svg.write(drawn.scene)),\n" +
            "  Effect.provide(Layers.headless)\n)\n\n" +
            "const png = Diagram.draw(Flowchart, model).pipe(\n" +
            "  Effect.flatMap((drawn) => Png.write(drawn.scene, { scale: 2 })),\n" +
            "  Effect.provide(Layer.provide(Layers.render, BunServices.layer))\n)"
        ),
        text(
          "presets-draw",
          "`Diagram.draw(type, model, { width })` answers `{ model, scene, prepared, problems, form }`: the scene " +
            "to write, the prepared visual to animate, and what drawing found. `Diagram.drawUnknown` takes input " +
            "nobody has checked ([Check and fix](/guides/check-and-fix#repair))."
        ),
        section("providers", "Swap a provider"),
        text(
          "providers-what",
          "Each capability is declared once as a service and implemented by layers, so swapping one is providing " +
            "another layer. Five swaps, in one file:"
        ),
        file("providers-code", files.providers, read),
        text(
          "providers-how",
          "- **A rasterizer.** `Png.Rasterizer` is one function, `rasterize(svg, { scale })`, to PNG bytes. " +
            "`Png.write` calls whichever is in context, here at `scale: 2`, and hands back exactly the bytes it " +
            "returned. A failure is a `PngError` with a `reason` and the `cause`.\n" +
            "- **A solver.** `Solver.Solver` is handed the graph a layout engine gets, with the engine's name " +
            "(`kind`) and its `spacing`, answers as an engine does, and says what it supports in `capabilities`. " +
            "`Diagram.draw` reads it from context for every graph it lays out. " +
            "`effect-diagram/Elk` has ELK's (`Elk.layerElk`, `Elk.layerElkWorker`), with `elkjs` an optional peer.\n" +
            "- **ELK.** `Elk.layerElk` runs ELK in process and asks for nothing. `Elk.layerElkWorker` runs it " +
            "behind a worker and leaves `Elk.ElkWorker` in the program's requirements: the host's side, one " +
            "field, `connect`, an Effect that gives an ELK and ends it with its scope. The file's fifth swap, " +
            "`layerElkBehind(connect)`, provides it. The module also ships the two usual fallbacks: " +
            "`Elk.layerElkOrBuiltin`, ELK if it loads and else the built-in engines, and " +
            "`Elk.planElkThenBuiltin`, a plan that tries ELK in process twice and then the built-in engines " +
            "(marked unstable, as Effect's `ExecutionPlan` is).\n" +
            "- **By the input.** `Layout.route([{ when, layer }], otherwise)` sends each request to the first route " +
            "whose `when` holds, else to `otherwise`, and builds each layer once. With the route in the file, a " +
            "chain of 41 nodes goes to the solver given and one of 40 to the built-in engines. Every route's " +
            "layer is built when the routed layer is, before any request is read: a route to a worker's ELK " +
            "connects the worker for a draw of 3 nodes too, and a worker that cannot connect fails that draw.\n" +
            "- **By failure.** `ExecutionPlan.make({ provide, attempts }, { provide })` is Effect's own: " +
            "`Effect.withExecutionPlan` runs the draw with the first step's layer, again on failure, then with the " +
            "next step's. Routing reads the input and a plan reads the outcome; they are different tools, and " +
            "they nest: a step's `provide` takes a route, as `planOf(layerRouted(big))` does, which is " +
            "`ExecutionPlan.make({ provide: Layout.route(...), attempts: 2 }, { provide: Layout.layerBuiltins })`. " +
            "Then a worker that cannot connect costs the first step's two attempts, and the built-in engines " +
            "draw.\n\n" +
            "`Effect.provide([Layers.headless, rasterizer])` provides both in one call. The plan's solver wins over " +
            "the preset's because it is provided nearer the draw."
        ),
        section("layers", "Fonts and measurement are Layers"),
        text(
          "layers-what",
          "A drawing asks for `TextMetrics` and never names a font file: its look names the family. Whoever runs it " +
            "provides the measure: Geist's own glyph tables (`Text.layerTables` over the fonts the package ships), " +
            "fonts of your own (`FontFiles.layer` reads their files, `FontFiles.layerBytes` takes their bytes), the " +
            "test font that gives every character one width (`Testing.fixedText`), or a browser's canvas on a page " +
            "(`Text.layerCanvas`). The program is the same value whichever Layer runs it."
        ),
        shows("fonts", "effect-layers-fonts"),
        section("spans", "Drawing in Effect's devtools"),
        text(
          "spans-what",
          "A drawing runs as spans: `effect-diagram/draw`, around measuring, each round of the layout and the paint. " +
            "Reading and checking are plain functions, so a program gives them spans of its own. `DevTools.layer()` " +
            "sends every span to Effect's devtools; in a test, a tracer that keeps each span's name and its " +
            "parent's shows the same tree."
        ),
        shows("devtools", "effect-devtools-spans"),
        section("repo", "Every diagram in a repository"),
        text(
          "repo-what",
          "A program reads, draws and writes many files the way `effect-diagram draw --png` does one. `FileSystem` " +
            "and `Path` come from `@effect/platform-bun`; each text is drawn at 960 px and written as a PNG, and a " +
            "text that fails is kept as a typed failure, so one bad diagram stops nothing."
        ),
        shows("render-repo", "effect-render-repo"),
        section("stream", "A stream of models"),
        text(
          "stream-what",
          "Each earthquake of magnitude 4.5 or more arrives in time order, as a poll of the USGS feed would deliver " +
            "it, and `Stream.scan` folds them into one chart after another, each drawn in turn. Successive scenes " +
            "pair their marks by key, so `Transition.between` brings in the new bar and slides the rest over. For a " +
            "feed that outruns drawing, `Diagram.scenes` cancels a stale layout and draws only the newest model."
        ),
        shows("quakes", "effect-stream-earthquakes"),
        section("board", "A board inside a component"),
        text(
          "board-what",
          "A board is an Effect UI view, so it lives inside a page's own component. Here the page keeps which " +
            "message is pinned in its own model. Its Back and Next buttons ask the board to pin a message " +
            "(`Board.select`), and the page hears every pin from the board's state, the reader's own included: an " +
            "arrow key on the board moves the page too."
        ),
        shows("board-component", "effect-board-component")
      ]
    })
}
