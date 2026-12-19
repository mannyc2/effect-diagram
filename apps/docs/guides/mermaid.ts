/**
 * Coming from Mermaid: the Mermaid a reader has, read and written back, and the other texts the same models read
 * from and write to. Every example's code runs in test/code.
 */
import { type Guide, page, section, shows, text } from "./guide.ts"

export const guide: Guide = {
  group: "Start",
  page: () =>
    page({
      id: "mermaid",
      title: "Coming from Mermaid",
      lede: "Read the Mermaid you have, edit the model and write it back, or keep the same model as YAML, JSON, " +
        "CSV or a format of your own.",
      blocks: [
        section("roundtrip", "Mermaid in, Mermaid out"),
        text(
          "roundtrip-what",
          "A type's Mermaid codec is a Schema from text to model. Reading is a decode, which checks the model too; " +
            "writing is an encode. In between, the model is data to edit. Here TCP's states are read, one state is " +
            "renamed to the name the RFC's text uses, and the text written back changes on one line."
        ),
        shows("roundtrip-tcp", "format-mermaid-roundtrip", { text: true }),
        section("languages", "The same model in YAML, JSON, JSON5 or TOML"),
        text(
          "languages-what",
          "`Data.codec` gives a type a codec for each data language from its Schema alone, so YAML, JSON, JSON5 and " +
            "TOML need no code of the type's own. Each reads a text into the model and writes the model back. Here " +
            "OpenStreetMap's elements, read from Mermaid, are written in all four, and each text reads back to the " +
            "same model, so a page, a config file and an agent can each keep the one they like."
        ),
        shows("five", "format-five-languages"),
        section("csv", "Tables from CSV"),
        text(
          "csv-series-what",
          "`Data.csv` maps a table onto a type's model as the type's Schema says, in an Effect that fails with a " +
            "`DiagramError` when the table does not read. For an XY chart, the first column names the rows and every " +
            "other column is a series. NOAA's file of yearly CO₂ means reads as it is published, and its years become " +
            "a numeric axis, so 67 of them fit a phone."
        ),
        shows("csv-series", "format-csv-series"),
        text(
          "csv-flows-what",
          "For a Sankey, the table is `source,target,value` rows, and each node is named once, in the order it first " +
            "appears. Mermaid's own sankey text is the same rows under a `sankey-beta` line, so the file and the " +
            "text read to one model."
        ),
        shows("csv-flows", "format-csv-flows"),
        section("markdown", "Diagrams in Markdown"),
        text(
          "markdown-what",
          "A README holds its diagrams in fenced blocks. Find the fences and read each block as an agent's reader " +
            "does: it takes JSON, Mermaid and the line form, and the text names its type. Each of these two pages " +
            "has two blocks. The first, the type's example in the line form, is typed, checked and drawn; the " +
            "second is the type's JSON Schema, which names no diagram, and the check says so."
        ),
        shows("readme", "format-markdown-readme"),
        section("own-format", "A format of your own"),
        text(
          "own-format-what",
          "The reader for a line notation is a grammar: a table of line patterns with typed slots, each saying how " +
            "a line it matches changes the model and how a part prints back. `Grammar.make` gives the reader and " +
            "the writer from that one table, and `Mermaid.make(Flowchart, grammar)` pairs it with a type, named by " +
            "the grammar's keyword. `Mermaid.read` takes the new format beside Mermaid's own readers and picks by a " +
            "text's first word, so `flowchart TD` text still reads, and a line the table doesn't read fails with a " +
            "`syntax` problem at that line."
        ),
        shows("arrows", "format-own-arrows"),
        section("lazy", "Load only the readers a page needs"),
        text(
          "lazy-what",
          "Each type's reader is an entry of its own, and a text's first word, after any front matter, names its " +
            "type before anything loads. So a page can import one reader when a text first names its type, as the " +
            "[playground](/play) does: a text that starts `sequenceDiagram` loads the sequence's reader, not all " +
            "33. `Mermaid.read` reads with the readers at hand, and a text whose reader isn't loaded fails as a " +
            "typed `DiagramError` that says no reader here takes its word."
        ),
        shows("lazy-readers", "format-lazy-grammars")
      ]
    })
}
