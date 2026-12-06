/**
 * With Effect: measurement as a service each runner provides, drawing's spans in Effect's devtools, a repository's
 * diagrams rendered by a program, a stream of models drawn, and a board inside an Effect UI component. Every
 * example's code runs in test/code.test.ts.
 */
import { type Guide, page, section, shows, text } from "./guide.ts"

export const guide: Guide = {
  group: "Going further",
  page: () =>
    page({
      id: "effect",
      title: "With Effect",
      lede: "The library is Effect code: measurement is a service you provide, drawing runs as spans, a stream of " +
        "models draws, and a board lives inside an Effect UI component.",
      blocks: [
        section("layers", "Fonts and measurement are Layers"),
        text(
          "layers-what",
          "A drawing asks for `TextMetrics` and never names a font. Whoever runs it provides one: Geist's own glyph " +
            "tables (`Text.layerTables` over the fonts the package ships), the test font that gives every " +
            "character one width (`Testing.fixedText`), or a browser's canvas on a page (`Text.layerCanvas`). The " +
            "program is the same value whichever Layer runs it."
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
            "pair their marks by key, so `Motion.between` brings in the new bar and slides the rest over. For a " +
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
