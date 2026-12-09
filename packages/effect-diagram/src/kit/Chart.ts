/**
 * What a chart is written with, as pie, XY, radar, quadrant, sankey and venn are, on top of kit/Draw's marks:
 *
 * - Room and words: the drawing's width and margin (`room`), a label's unbreakable pieces and its widest (`pieces`,
 *   `widest`), and numbers as people write them (`formatNumber`, `percent`).
 * - Colours by contrast job: a series' colour (`colourOf`, `cssColor`), slices' colours in order (`SLICES`), and per
 *   look (`paints`, `Paints`) series colours that read as lines, light fills outlined, and label colours that read on
 *   their fill in both schemes.
 * - Marks that carry their part, morph key and data row (`Tags`): `text` (placed by `At`), `path`, `rect`, `line`,
 *   `circle`, `halo`, and arcs as cubics (`arc`); and boxes spread along one axis as near where they want to be as
 *   their order and gap allow (`spread`).
 * - Legends that wrap rather than drop (`legend`, `legendFlow`, `LegendItem`).
 * - The author's rules a chart honours (`rules`, `Rules`, `Named`), the last `Size` on a target (`sizeRule`), a
 *   `Gap`'s length (`gapOf`), and `Nudge` offsets (`nudges`, `applyNudges`).
 * - Lint warnings with their fix (`warn`), a list cut or padded to a length (`fitted`), and the scene a chart returns
 *   (`finish`).
 *
 * @since 1.0.0
 */
export * from "../internal/kits/chart.ts"
export * from "../internal/kits/chartPaints.ts"
export * from "../internal/kits/chartRules.ts"
