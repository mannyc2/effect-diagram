/**
 * Where each service, junction and group of an architecture diagram goes on a grid. Mermaid hands the sides an
 * edge leaves and enters by to a force-directed solver as relative placement constraints; here they are applied
 * directly. Every service and junction takes a cell, an edge `a:R -- L:b` puts b in the cell to the right of a,
 * and a group is a solid rectangle of cells, so a group never encloses a node that is not in it. Each container
 * (the diagram, then every group) is laid out on its own, innermost first, and a finished group is placed in its
 * parent as one block.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/architecture/layout.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 */

/**
 * A side of a service or junction an edge's end leaves by: left, right, top or bottom.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Side = "L" | "R" | "T" | "B"

export type Place = Readonly<{ id: string; in?: string | undefined }>

export type Link = Readonly<{ from: string; to: string; fromSide: Side; toSide: Side }>

export type Alignment = Readonly<{ direction: "row" | "column"; members: ReadonlyArray<string> }>

export type Grid = Readonly<{
  /** The cell of each node, in the order the nodes were given. */
  col: ReadonlyArray<number>
  row: ReadonlyArray<number>
  /** The cell rectangle and parent of each group. A group with nothing in it takes one cell. */
  groupCol: ReadonlyArray<number>
  groupRow: ReadonlyArray<number>
  groupCols: ReadonlyArray<number>
  groupRows: ReadonlyArray<number>
  groupParent: ReadonlyArray<number>
  groupEmpty: ReadonlyArray<boolean>
  nodeParent: ReadonlyArray<number>
}>

const DX = [-1, 1, 0, 0]
const DY = [0, 0, -1, 1]

export const sideIndex = (side: Side): number => (side === "L" ? 0 : side === "R" ? 1 : side === "T" ? 2 : 3)

export const DIRECTION_X = DX
export const DIRECTION_Y = DY

/** Blocks up to this many cells are found through the cell map; larger ones are compared one by one. */
const SMALL = 64
const OFFSET = 2 ** 25
const SPAN = 2 ** 26

interface Item {
  x: number
  y: number
  w: number
  h: number
  placed: boolean
  parent: number
}

const EMPTY_ITEM: Item = { x: 0, y: 0, w: 1, h: 1, placed: false, parent: 0 }
const num = (list: ReadonlyArray<number>, index: number): number => list[index] ?? 0

class GridPlacer {
  private readonly N: number
  private readonly G: number
  private readonly root: number
  private readonly items: Array<Item>
  private readonly depth: Array<number>
  private readonly kids: Array<Array<number>>
  private readonly linkA: Array<number> = []
  private readonly linkB: Array<number> = []
  private readonly sideA: Array<number> = []
  private readonly sideB: Array<number> = []
  private readonly itemA: Array<number> = []
  private readonly itemB: Array<number> = []
  private readonly hintLinks: Array<Array<number> | undefined>
  private readonly edgeLinks: Array<Array<number> | undefined>
  private readonly order: Array<number> = []
  private readonly cells = new Map<number, number>()
  private readonly large: Array<number> = []
  private readonly reach = new Map<string, number>()
  private first = 0
  private ax = 0
  private ay = 0

  constructor(
    nodes: ReadonlyArray<Place>,
    groups: ReadonlyArray<Place>,
    edges: ReadonlyArray<Link>,
    hints: ReadonlyArray<Alignment>
  ) {
    this.N = nodes.length
    this.G = groups.length
    this.root = this.G
    // Items are nodes (0..N-1) then groups (N..N+G-1). Containers are groups (0..G-1) then the root.
    this.items = Array.from({ length: this.N + this.G }, () => ({ x: 0, y: 0, w: 1, h: 1, placed: false, parent: this.root }))
    this.depth = new Array<number>(this.G + 1).fill(0)
    this.kids = Array.from({ length: this.G + 1 }, () => [])
    this.hintLinks = new Array<Array<number> | undefined>(this.N + this.G)
    this.edgeLinks = new Array<Array<number> | undefined>(this.N + this.G)

    const nodeIndex = new Map<string, number>()
    const groupIndex = new Map<string, number>()
    groups.forEach((group, g) => {
      groupIndex.set(group.id, g)
      const p = group.in === undefined ? undefined : groupIndex.get(group.in)
      if (p !== undefined && p !== g) {
        this.item(this.N + g).parent = p
        this.depth[g] = num(this.depth, p) + 1
      } else this.depth[g] = 1
    })
    nodes.forEach((node, i) => {
      nodeIndex.set(node.id, i)
      const p = node.in === undefined ? undefined : groupIndex.get(node.in)
      if (p !== undefined) this.item(i).parent = p
      this.kids[this.item(i).parent]?.push(i)
    })
    for (let g = 0; g < this.G; g++) this.kids[this.item(this.N + g).parent]?.push(this.N + g)

    for (const hint of hints) {
      const row = hint.direction === "row"
      for (let i = 1; i < hint.members.length; i++) {
        const a = nodeIndex.get(hint.members[i - 1] ?? "")
        const b = nodeIndex.get(hint.members[i] ?? "")
        if (a !== undefined && b !== undefined) this.addLink(a, b, row ? 1 : 3, row ? 0 : 2, this.hintLinks)
      }
    }
    // An edge between two like sides says least about where its ends go, so those come last.
    for (const likeSides of [false, true]) {
      for (const edge of edges) {
        if ((edge.fromSide === edge.toSide) !== likeSides) continue
        const a = nodeIndex.get(edge.from)
        const b = nodeIndex.get(edge.to)
        if (a !== undefined && b !== undefined) this.addLink(a, b, sideIndex(edge.fromSide), sideIndex(edge.toSide), this.edgeLinks)
      }
    }
  }

  private item(index: number): Item {
    return this.items[index] ?? EMPTY_ITEM
  }

  // A link asks for one node to sit beside another. It belongs to the innermost container that holds both ends,
  // and there it relates the two children of that container the ends are in.
  private addLink(a: number, b: number, sa: number, sb: number, lists: Array<Array<number> | undefined>): void {
    if (a === b) return
    let ia = a
    let ib = b
    let ca = this.item(a).parent
    let cb = this.item(b).parent
    while (ca !== cb) {
      if (num(this.depth, ca) >= num(this.depth, cb)) {
        ia = this.N + ca
        ca = this.item(ia).parent
      } else {
        ib = this.N + cb
        cb = this.item(ib).parent
      }
    }
    const k = this.linkA.length
    this.linkA.push(a)
    this.linkB.push(b)
    this.sideA.push(sa)
    this.sideB.push(sb)
    this.itemA.push(ia)
    this.itemB.push(ib)
    ;(lists[ia] ??= []).push(k)
    ;(lists[ib] ??= []).push(k)
  }

  private anchor(node: number, target: number): void {
    this.ax = 0
    this.ay = 0
    for (let cur = node; cur !== target; cur = this.N + this.item(cur).parent) {
      this.ax += this.item(cur).x
      this.ay += this.item(cur).y
    }
  }

  private put(idx: number, px: number, py: number): void {
    const it = this.item(idx)
    it.x = px
    it.y = py
    it.placed = true
    this.order.push(idx)
    if (it.w * it.h > SMALL) {
      this.large.push(idx)
      return
    }
    for (let cy = py; cy < py + it.h; cy++) for (let cx = px; cx < px + it.w; cx++) this.cells.set((cx + OFFSET) * SPAN + cy + OFFSET, idx)
  }

  private overlaps(idx: number, rx: number, ry: number, rw: number, rh: number): boolean {
    const it = this.item(idx)
    return it.x < rx + rw && rx < it.x + it.w && it.y < ry + rh && ry < it.y + it.h
  }

  private collide(rx: number, ry: number, rw: number, rh: number): number {
    if (rw * rh > SMALL) {
      for (let i = this.first; i < this.order.length; i++) if (this.overlaps(num(this.order, i), rx, ry, rw, rh)) return num(this.order, i)
      return -1
    }
    for (let cy = ry; cy < ry + rh; cy++) {
      for (let cx = rx; cx < rx + rw; cx++) {
        const hit = this.cells.get((cx + OFFSET) * SPAN + cy + OFFSET)
        if (hit !== undefined) return hit
      }
    }
    for (const idx of this.large) if (this.overlaps(idx, rx, ry, rw, rh)) return idx
    return -1
  }

  /** How far a block must slide along (sx, sy) to be clear. Each step jumps past what it hit, and the result is kept, because a later block starting from the same place cannot stop sooner. */
  private slide(rx: number, ry: number, rw: number, rh: number, sx: number, sy: number): number {
    const key = `${rx},${ry},${rw},${rh},${sx},${sy}`
    let k = this.reach.get(key) ?? 0
    for (;;) {
      const hit = this.collide(rx + k * sx, ry + k * sy, rw, rh)
      if (hit < 0) break
      const it = this.item(hit)
      k = sx > 0 ? it.x + it.w - rx : sx < 0 ? rx + rw - it.x : sy > 0 ? it.y + it.h - ry : ry + rh - it.y
    }
    this.reach.set(key, k)
    return k
  }

  private follow(from: number, k: number): void {
    const forward = num(this.itemA, k) === from
    const to = forward ? num(this.itemB, k) : num(this.itemA, k)
    if (this.item(to).placed) return
    const sp = forward ? num(this.sideA, k) : num(this.sideB, k)
    const sq = forward ? num(this.sideB, k) : num(this.sideA, k)
    this.anchor(forward ? num(this.linkA, k) : num(this.linkB, k), from)
    const pax = this.ax
    const pay = this.ay
    this.anchor(forward ? num(this.linkB, k) : num(this.linkA, k), to)
    let dx = num(DX, sp)
    let dy = num(DY, sp)
    let shiftX = 0
    let shiftY = 0
    const facing = num(DX, sp) + num(DX, sq) === 0 && num(DY, sp) + num(DY, sq) === 0
    if (sp === sq) {
      // Like sides: the edge loops around, so the nodes stack across the direction it leaves in.
      dx = num(DX, sp) === 0 ? 1 : 0
      dy = 1 - dx
    } else if (!facing) {
      // A bend: one step along the side the edge leaves, one step back from the side it enters.
      shiftX = -num(DX, sq)
      shiftY = -num(DY, sq)
    }
    const f = this.item(from)
    const t = this.item(to)
    let bx: number
    let by: number
    if (dx !== 0) {
      bx = dx > 0 ? f.x + f.w : f.x - t.w
      by = f.y + pay + shiftY - this.ay
    } else {
      by = dy > 0 ? f.y + f.h : f.y - t.h
      bx = f.x + pax + shiftX - this.ax
    }
    if (facing) {
      // When several placed nodes reach this one through the same pair of sides, line it up with the middle one, not with whichever happened to be visited first.
      const list = this.edgeLinks[to]
      if (list !== undefined && list.length > 1) {
        const wanted: Array<number> = []
        for (const j of list) {
          const toIsB = num(this.itemB, j) === to
          const other = toIsB ? num(this.itemA, j) : num(this.itemB, j)
          if (!this.item(other).placed || (toIsB ? num(this.sideA, j) : num(this.sideB, j)) !== sp || (toIsB ? num(this.sideB, j) : num(this.sideA, j)) !== sq) continue
          this.anchor(toIsB ? num(this.linkA, j) : num(this.linkB, j), other)
          const place = dx !== 0 ? this.item(other).y + this.ay : this.item(other).x + this.ax
          this.anchor(toIsB ? num(this.linkB, j) : num(this.linkA, j), to)
          wanted.push(place - (dx !== 0 ? this.ay : this.ax))
        }
        if (wanted.length > 1) {
          wanted.sort((a, b) => a - b)
          if (dx !== 0) by = num(wanted, (wanted.length - 1) >> 1)
          else bx = num(wanted, (wanted.length - 1) >> 1)
        }
      }
      // Taken: move sideways, to whichever side is nearer, so the edge can still leave straight.
      const px = dx === 0 ? 1 : 0
      const py = 1 - px
      const forth = this.slide(bx, by, t.w, t.h, px, py)
      const back = forth === 0 ? 0 : this.slide(bx, by, t.w, t.h, -px, -py)
      const near = forth <= back ? forth : -back
      bx += px * near
      by += py * near
    } else {
      const far = this.slide(bx, by, t.w, t.h, dx, dy)
      bx += dx * far
      by += dy * far
    }
    this.put(to, bx, by)
  }

  private layoutContainer(c: number): void {
    const list = this.kids[c] ?? []
    if (list.length === 0) return
    this.order.length = 0
    const starts: Array<number> = []
    for (const start of list) {
      if (this.item(start).placed) continue
      this.first = this.order.length
      starts.push(this.first)
      this.cells.clear()
      this.large.length = 0
      this.reach.clear()
      this.put(start, 0, 0)
      // Declared alignments are followed as soon as a node is placed, ahead of any edge.
      let hintAt = this.first
      let edgeAt = this.first
      let linkAt = 0
      for (;;) {
        if (hintAt < this.order.length) {
          const from = num(this.order, hintAt++)
          const links = this.hintLinks[from]
          if (links !== undefined) for (const k of links) this.follow(from, k)
          continue
        }
        if (edgeAt >= this.order.length) break
        const links = this.edgeLinks[num(this.order, edgeAt)]
        if (links === undefined || linkAt >= links.length) {
          edgeAt++
          linkAt = 0
          continue
        }
        this.follow(num(this.order, edgeAt), num(links, linkAt++))
      }
    }
    starts.push(this.order.length)

    // Unconnected parts go side by side, wrapping into rows that keep the whole roughly square.
    const count = starts.length - 1
    const minX: Array<number> = []
    const minY: Array<number> = []
    const partW: Array<number> = []
    const partH: Array<number> = []
    let area = 0
    let widest = 0
    for (let p = 0; p < count; p++) {
      let x0 = Infinity
      let y0 = Infinity
      let x1 = -Infinity
      let y1 = -Infinity
      for (let i = num(starts, p); i < num(starts, p + 1); i++) {
        const it = this.item(num(this.order, i))
        x0 = Math.min(x0, it.x)
        y0 = Math.min(y0, it.y)
        x1 = Math.max(x1, it.x + it.w)
        y1 = Math.max(y1, it.y + it.h)
      }
      minX.push(x0)
      minY.push(y0)
      partW.push(x1 - x0)
      partH.push(y1 - y0)
      area += (x1 - x0) * (y1 - y0)
      widest = Math.max(widest, x1 - x0)
    }
    const limit = Math.max(widest, Math.ceil(Math.sqrt(area * 2)))
    let cx = 0
    let cy = 0
    let shelf = 0
    let width = 0
    for (let p = 0; p < count; p++) {
      if (cx > 0 && cx + num(partW, p) > limit) {
        cy += shelf
        cx = 0
        shelf = 0
      }
      for (let i = num(starts, p); i < num(starts, p + 1); i++) {
        const it = this.item(num(this.order, i))
        it.x += cx - num(minX, p)
        it.y += cy - num(minY, p)
      }
      cx += num(partW, p)
      shelf = Math.max(shelf, num(partH, p))
      width = Math.max(width, cx)
    }
    if (c < this.G) {
      this.item(this.N + c).w = width
      this.item(this.N + c).h = cy + shelf
    }
  }

  run(): Grid {
    for (let c = this.G - 1; c >= 0; c--) this.layoutContainer(c)
    this.layoutContainer(this.root)

    const groupCol: Array<number> = []
    const groupRow: Array<number> = []
    const groupParent: Array<number> = []
    const groupEmpty: Array<boolean> = []
    for (let g = 0; g < this.G; g++) {
      const it = this.item(this.N + g)
      const p = it.parent
      groupParent.push(p === this.root ? -1 : p)
      groupCol.push(it.x + (p === this.root ? 0 : num(groupCol, p)))
      groupRow.push(it.y + (p === this.root ? 0 : num(groupRow, p)))
      groupEmpty.push((this.kids[g]?.length ?? 0) === 0)
    }
    const col: Array<number> = []
    const row: Array<number> = []
    const nodeParent: Array<number> = []
    for (let i = 0; i < this.N; i++) {
      const it = this.item(i)
      const p = it.parent
      nodeParent.push(p === this.root ? -1 : p)
      col.push(it.x + (p === this.root ? 0 : num(groupCol, p)))
      row.push(it.y + (p === this.root ? 0 : num(groupRow, p)))
    }
    return {
      col,
      row,
      groupCol,
      groupRow,
      groupCols: this.items.slice(this.N).map((it) => it.w),
      groupRows: this.items.slice(this.N).map((it) => it.h),
      groupParent,
      groupEmpty,
      nodeParent
    }
  }
}

export const placeOnGrid = (nodes: ReadonlyArray<Place>, groups: ReadonlyArray<Place>, edges: ReadonlyArray<Link>, hints: ReadonlyArray<Alignment>): Grid =>
  new GridPlacer(nodes, groups, edges, hints).run()
