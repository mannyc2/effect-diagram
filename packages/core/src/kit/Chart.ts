/**
 * What a chart is written with, as pie, XY, radar, quadrant, sankey and venn are, beside kit/Sheet:
 *
 * - Words and numbers: a label's widest unbreakable piece (`widest`), and numbers as people write them
 *   (`formatNumber`, `percent`).
 * - Colours by contrast job: a series' colour (`colourOf`, `cssColor`), one that is none (`colours`), slices' colours in order (`SLICES`), and per
 *   look (`paints`, `Paints`) series colours that read as lines, light fills outlined, and label colours that read on
 *   their fill in both schemes.
 * - Arcs as cubics (`arc`, which is `Geometry.arc`), and boxes spread along one axis as near where they want to be as
 *   their order and gap allow (`spread`).
 * - Siblings' scales as one (`resolveDomains`), lint warnings with their fix (`warn`), and a list cut or padded to a
 *   length (`fitted`).
 *
 * @since 1.0.0
 */
export { arc } from "@effect-diagram/scene/Geometry"
export * from "../internal/kits/chart.ts"
export * from "../internal/kits/chartPaints.ts"
