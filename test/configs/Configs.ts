// A Mermaid text for each key of the config a reader in packages/effect-diagram/src/mermaid reads, each read by
// that reader's grammar: the key with a good value, with a value of the wrong kind, where the reader checks a range
// at each bound and just outside it, where it checks a set of words with a word outside it, and where a number is
// read with the infinities and NaN YAML can write (`.inf`, `.nan`). Once per reader the section is given as a
// number, and where a reader's writer gives its config as a `%%{init}%%` directive, once that way. Each is named by
// the reader, the key and what the value tests.

/** The name of a grammar in `Mermaid`, by which a case is read. */
export type Reader = "Agentflow" | "Cynefin" | "Flowchart" | "Gantt" | "GitGraph" | "Kanban" | "Mindmap" | "Packet" | "Pie" | "Quadrant" | "Radar" | "Sankey" | "Sequence" | "Timeline" | "TreeView" | "Treemap" | "Wardley" | "XyChart"

/** A Mermaid text and the grammar that reads it. */
export type Case = Readonly<{ reader: Reader; text: string }>

/** Front matter whose config gives the lines, each indented under the config. */
const front = (lines: ReadonlyArray<string>): string => `---\nconfig:\n${lines.map((line) => `  ${line}`).join("\n")}\n---\n`

/** Front matter whose config gives the section the lines, each indented under it. */
const section = (name: string, lines: ReadonlyArray<string>): string => front([`${name}:`, ...lines.map((line) => `  ${line}`)])

/** The cases for one key: each value's YAML, by what it tests. */
type Values = Readonly<Record<string, string>>

/** A number's cases besides its bounds: a good value, the wrong kind, the infinities and NaN. */
const number = (good: string): Values => ({ good, "wrong kind": `'${good}'`, infinite: ".inf", "negative infinite": "-.inf", "not a number": ".nan" })

/** A flag's cases: each of its values, a string and a number. */
const FLAG: Values = { true: "true", false: "false", "wrong kind": "'true'", "wrong kind number": "1" }

/**
 * A reader's cases: for each key, each of its values in the section over the body, and the section given as a number.
 * `also` are lines the section gives beside each key, which the key needs to show.
 */
const reader = (name: Reader, sectionName: string, body: string, keys: Readonly<Record<string, Values>>, also: Readonly<Record<string, ReadonlyArray<string>>> = {}): ReadonlyArray<readonly [string, Case]> => [
  ...Object.entries(keys).flatMap(([key, values]) =>
    Object.entries(values).map(([what, value]) => [`${name.toLowerCase()} ${key} ${what}`, { reader: name, text: section(sectionName, [...(also[key] ?? []), `${key}: ${value}`]) + body }] as const)
  ),
  [`${name.toLowerCase()} section not a record`, { reader: name, text: front([`${sectionName}: 5`]) + body }]
]

/** A case whose text is written whole. */
const whole = (name: string, reader: Reader, text: string): readonly [string, Case] => [name, { reader, text }]

const GANTT = "gantt\n  dateFormat YYYY-MM-DD\n  section A\n  One :a1, 2024-01-01, 3d\n"
const GANTT_NUMBERS = ["barHeight", "barGap", "fontSize", "sectionFontSize", "leftPadding", "rightPadding", "topPadding", "gridLineStartPadding", "numberSectionStyles", "useWidth"]

const WARDLEY = "wardley-beta\ncomponent Tea [0.5, 0.5]\n"
const GITGRAPH = "gitGraph\n  commit\n"
const SANKEY = "sankey\n\nA,B,10\n"
const MINDMAP = "mindmap\n  root\n    child\n"
const PIE = "pie\n  \"a\" : 1\n  \"b\" : 2\n"
const XYCHART = "xychart\n  x-axis [a, b]\n  bar [1, 2]\n"
const QUADRANT = "quadrantChart\n  A: [0.3, 0.6]\n"
const TREEVIEW = "treeView-beta\n  src/\n    index.ts\n    main.rs icon(rocket)\n  README.md\n"
const TIMELINE = "timeline\n  2004 : Facebook\n"
const AGENTFLOW = "agentflow-beta\n  flow f[\"F\"]\n    a[\"A\"]@{ shape: task }\n  end\n"
const RADAR = "radar-beta\n  axis a, b, c\n  curve x{1, 2, 3}\n"
const PACKET = "packet\n  0-15: \"Source\"\n  16-31: \"Target\"\n"
const TREEMAP = "treemap-beta\n\"A\"\n    \"b\": 1\n"
const KANBAN = "kanban\n  todo[To do]\n    card[A card]\n"
const SEQUENCE = "sequenceDiagram\n  Alice->>Bob: Hi\n"
const CYNEFIN = "cynefin-beta\n  complex\n    \"Probe\"\n"
const FLOWCHART = "flowchart LR\n  subgraph s[S]\n    a --> b\n  end\n"

/** Every case, by name. */
export const CONFIGS: Readonly<Record<string, Case>> = Object.fromEntries([
  ...reader("Gantt", "gantt", GANTT, {
    ...Object.fromEntries(GANTT_NUMBERS.map((key) => [key, { ...number("30"), negative: "-5", fractional: "2.5" }])),
    displayMode: { good: "compact", "word outside": "standard", "wrong kind": "5" },
    axisFormat: { good: "'%Y'", blank: "'  '", "wrong kind": "5" },
    tickInterval: { good: "1week", "wrong kind": "7" },
    weekday: { good: "monday", "word outside": "someday", "wrong kind": "1" },
    topAxis: FLAG
  }),
  whole("gantt displayMode top level", "Gantt", `---\ndisplayMode: compact\n---\n${GANTT}`),
  whole("gantt axisFormat text gives one", "Gantt", section("gantt", ["axisFormat: '%Y'"]) + GANTT.replace("section A", "axisFormat %d\n  section A")),
  whole("gantt axisFormat date format D", "Gantt", section("gantt", ["axisFormat: '%Y'"]) + GANTT.replace("YYYY-MM-DD", "D").replace("2024-01-01", "1")),
  whole("gantt tickInterval text gives one", "Gantt", section("gantt", ["tickInterval: 1week"]) + GANTT.replace("section A", "tickInterval 1day\n  section A")),
  whole("gantt weekday text gives one", "Gantt", section("gantt", ["weekday: monday"]) + GANTT.replace("section A", "weekday friday\n  section A")),
  whole("gantt init directive", "Gantt", `%%{init: {"gantt": {"barHeight": 30, "displayMode": "compact", "topAxis": true}}}%%\n${GANTT}`),
  ...reader("Wardley", "wardley-beta", WARDLEY, { showGrid: FLAG }),
  ...reader("GitGraph", "gitGraph", GITGRAPH, {
    mainBranchName: { good: "trunk", empty: "''", "wrong kind": "5" },
    mainBranchOrder: { ...number("2"), negative: "-1", fractional: "1.5" },
    showBranches: FLAG,
    showCommitLabel: FLAG,
    rotateCommitLabel: FLAG,
    parallelCommits: FLAG
  }),
  ...reader("Sankey", "sankey", SANKEY, {
    width: { ...number("600"), "below minimum": "0.99", "at minimum": "1", "at maximum": "10000", "above maximum": "10001" },
    height: { ...number("400"), "below minimum": "0.99", "at minimum": "1", "at maximum": "10000", "above maximum": "10001" },
    nodeWidth: { ...number("20"), "below minimum": "0.99", "at minimum": "1", "at maximum": "200", "above maximum": "201" },
    nodePadding: { ...number("10"), "below minimum": "-0.01", "at minimum": "0", "at maximum": "200", "above maximum": "201" },
    showValues: FLAG,
    prefix: { good: "'$'", number: "5", empty: "''", infinite: ".inf", "not a number": ".nan", "wrong kind": "true", list: "[a]" },
    suffix: { good: "' kg'", number: "5", empty: "''", infinite: ".inf", "not a number": ".nan", "wrong kind": "true", list: "[a]" },
    labelStyle: { good: "outlined", "word outside": "plain", "wrong kind": "5" },
    nodeAlignment: { good: "left", center: "center", default: "justify", "word outside": "middle", "wrong kind": "5" },
    linkColor: { good: "'#ff0000'", gradient: "gradient", source: "source", "wrong kind": "5" },
    nodeColors: { good: "{ A: red, B: 5 }", "wrong kind": "red", list: "[red]" }
  }),
  ...reader("Mindmap", "mindmap", MINDMAP, {
    maxNodeWidth: { ...number("300"), "at minimum": "0", "above minimum": "0.5", negative: "-1", "at maximum": "2000", "above maximum": "2001" }
  }),
  ...reader("Pie", "pie", PIE, {
    donutHole: { ...number("0.5"), "at minimum": "0", "above minimum": "0.01", "at maximum": "0.9", "above maximum": "0.91" },
    textPosition: { ...number("0.5"), "at minimum": "0", "below minimum": "-0.01", "at maximum": "1", "above maximum": "1.01" },
    legendPosition: { good: "top", default: "right", "word outside": "middle", "wrong kind": "5", list: "[top]", null: "null" }
  }),
  ...reader("XyChart", "xyChart", XYCHART, {
    width: { ...number("600"), "at minimum": "0", "above minimum": "0.5", fractional: "600.4", "at maximum": "4000", "above maximum": "4001" },
    height: { ...number("400"), "at minimum": "0", "above minimum": "0.5", fractional: "400.6", "at maximum": "4000", "above maximum": "4001" },
    chartOrientation: { good: "horizontal", "word outside": "vertical", "wrong kind": "5" },
    showDataLabel: FLAG,
    showLegend: FLAG
  }),
  whole("xychart chartOrientation text gives one", "XyChart", section("xyChart", ["chartOrientation: horizontal"]) + XYCHART.replace("xychart", "xychart vertical")),
  ...reader("Quadrant", "quadrantChart", QUADRANT, {
    chartWidth: { ...number("500"), "below minimum": "-0.01", "at minimum": "0", fractional: "500.6", "at maximum": "4000", "above maximum": "4001" },
    chartHeight: { ...number("500"), "below minimum": "-0.01", "at minimum": "0", fractional: "500.4", "at maximum": "4000", "above maximum": "4001" }
  }),
  ...reader("TreeView", "treeView", TREEVIEW, {
    showIcons: { ...FLAG, "wrong kind zero": "0", "wrong kind word": "'no'", "wrong kind empty": "''", "wrong kind record": "{ a: 1 }" },
    defaultIconPack: { good: "mdi", "wrong kind": "5" },
    filenameIcons: { good: "{ README.md: book, index.ts: 5 }", "wrong kind": "book", list: "[book]" },
    extensionIcons: { good: "{ .ts: ts, md: markdown }", "wrong kind": "ts", list: "[ts]" }
  }, { filenameIcons: ["showIcons: true"], extensionIcons: ["showIcons: true"] }),
  whole("treeview icons without showIcons", "TreeView", section("treeView", ["defaultIconPack: mdi", "filenameIcons: { README.md: book }", "extensionIcons: { .ts: ts }"]) + TREEVIEW),
  ...reader("Timeline", "timeline", TIMELINE, { disableMulticolor: FLAG }),
  ...reader("Agentflow", "flowchart", AGENTFLOW, { inheritDir: FLAG }),
  whole("agentflow direction good", "Agentflow", front(["direction: LR", "flowchart:", "  inheritDir: true"]) + AGENTFLOW),
  whole("agentflow direction wrong kind", "Agentflow", front(["direction: 5", "flowchart:", "  inheritDir: true"]) + AGENTFLOW),
  whole("agentflow direction without inheritDir", "Agentflow", front(["direction: LR"]) + AGENTFLOW),
  whole("agentflow direction text gives one", "Agentflow", front(["direction: LR", "flowchart:", "  inheritDir: true"]) + AGENTFLOW.replace("agentflow-beta", "agentflow-beta BT")),
  ...reader("Radar", "radar", RADAR, {
    width: { ...number("600"), "below minimum": "0.99", "at minimum": "1", fractional: "600.5", "at maximum": "4000", "above maximum": "4001" },
    height: { ...number("400"), "below minimum": "0.99", "at minimum": "1", fractional: "400.5", "at maximum": "4000", "above maximum": "4001" }
  }),
  ...reader("Packet", "packet", PACKET, {
    bitsPerRow: { ...number("16"), "below minimum": "0.99", "at minimum": "1", fractional: "16.7", "at maximum": "4096", "above maximum": "4097" },
    bitWidth: { ...number("20"), "below minimum": "0.99", "at minimum": "1", fractional: "20.5", "at maximum": "1024", "above maximum": "1025" },
    showBits: FLAG,
    bitOrder: { good: "descending", ascending: "ascending", "word outside": "reversed", "wrong kind": "5" }
  }),
  ...reader("Treemap", "treemap", TREEMAP, {
    nodeWidth: { ...number("50"), "below minimum": "0.99", "at minimum": "1", fractional: "12.34", "at maximum": "400", "above maximum": "401" },
    nodeHeight: { ...number("40"), "below minimum": "0.99", "at minimum": "1", fractional: "12.36", "at maximum": "400", "above maximum": "401" },
    showValues: FLAG,
    valueFormat: { good: "',.2f'", "wrong kind": "5" }
  }),
  ...reader("Kanban", "kanban", KANBAN, {
    sectionWidth: { ...number("300"), "at minimum": "0", "above minimum": "0.5", negative: "-1", "at maximum": "2000", "above maximum": "2001" },
    ticketBaseUrl: { good: "'https://example.com/#TICKET#'", "wrong kind": "5" }
  }),
  ...reader("Sequence", "sequence", SEQUENCE, {
    mirrorActors: FLAG,
    rightAngles: FLAG,
    messageAlign: { left: "left", right: "right", "word outside": "center", "wrong kind": "5" },
    showSequenceNumbers: FLAG,
    hideUnusedParticipants: FLAG,
    wrap: FLAG
  }),
  whole("sequence wrap top level", "Sequence", front(["wrap: true"]) + SEQUENCE),
  whole("sequence wrap top level false over section", "Sequence", front(["wrap: false", "sequence:", "  wrap: true"]) + SEQUENCE),
  whole("sequence wrap top level wrong kind over section", "Sequence", front(["wrap: 'yes'", "sequence:", "  wrap: true"]) + SEQUENCE),
  whole("sequence wrap top level wrong kind", "Sequence", front(["wrap: 1"]) + SEQUENCE),
  whole("sequence wrap directive", "Sequence", `%%{wrap}%%\n${SEQUENCE}`),
  whole("sequence init directive", "Sequence", `%%{init: {"sequence": {"mirrorActors": false, "messageAlign": "left"}}}%%\n${SEQUENCE}`),
  ...reader("Cynefin", "cynefin", CYNEFIN, {
    seed: { ...number("42"), zero: "0", fractional: "1.5", "at minimum": "-1000000000000000", "below minimum": "-1000000000000001", "at maximum": "1000000000000000", "above maximum": "1000000000000001" },
    showDomainDescriptions: FLAG
  }),
  whole("cynefin init directive", "Cynefin", `%%{init: {"cynefin": {"seed": 7, "showDomainDescriptions": false}}}%%\n${CYNEFIN}`),
  ...reader("Flowchart", "flowchart", FLOWCHART, {
    inheritDir: FLAG,
    curve: { good: "linear", stepBefore: "stepBefore", stepAfter: "stepAfter", step: "step", basis: "basis", "wrong kind": "5" },
    nodeSpacing: { ...number("40"), "at minimum": "0", "below minimum": "-0.01" },
    rankSpacing: { ...number("60"), "at minimum": "0", "below minimum": "-0.01" },
    wrappingWidth: { ...number("200"), "at minimum": "0", "below minimum": "-0.01" }
  }),
  whole("flowchart curve linkStyle default", "Flowchart", section("flowchart", ["curve: linear"]) + `${FLOWCHART}  linkStyle default interpolate basis\n`)
])
