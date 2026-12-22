import { layout, type Design } from './models'
type Point = [number, number, number]
const stone = 0xb9afa0,
  wood = 0xa4673c,
  steel = 0x333c3d,
  white = 0xf3efe3,
  glass = 0x48616a,
  brick = 0xb7684d,
  tile = 0xb76342,
  lawn = 0x819361,
  zinc = 0x586366,
  concrete = 0x908d86,
  block = 0xb6b5ae,
  paving = 0xd8d3c8

// Identifiants des matériaux utilisés par le fragment shader.
const materials = new Map(
  [glass, wood, brick, zinc, tile, lawn, concrete, stone, paving, steel, block].map((color, i) => [
    color,
    i + 1,
  ]),
)
export function mesh(o: Design) {
  const vertices: number[] = []
  function face(c: number, a: Point, b: Point, d: Point, e?: Point) {
    const u = b.map((v, i) => v - (a[i] ?? 0)) as Point,
      v = d.map((v, i) => v - (a[i] ?? 0)) as Point
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const length = Math.hypot(...normal) || 1
    const attrs = [
      ...normal.map((n) => n / length),
      (c >> 16) / 255,
      ((c >> 8) & 255) / 255,
      (c & 255) / 255,
      materials.get(c) ?? 0,
    ]
    for (const p of e ? [a, b, d, a, d, e] : [a, b, d]) vertices.push(...p, ...attrs)
  }
  function box(c: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    const l = x - w / 2,
      r = x + w / 2,
      f = z + d / 2,
      b = z - d / 2,
      t = y + h
    face(c, [l, y, f], [r, y, f], [r, t, f], [l, t, f])
    face(c, [r, y, b], [l, y, b], [l, t, b], [r, t, b])
    face(c, [r, y, f], [r, y, b], [r, t, b], [r, t, f])
    face(c, [l, y, b], [l, y, f], [l, t, f], [l, t, b])
    face(c, [l, t, f], [r, t, f], [r, t, b], [l, t, b])
    face(c, [l, y, b], [r, y, b], [r, y, f], [l, y, f])
  }
  const { plan, form, height: H } = o
  const wings = layout(plan, form.surface, form.levels, o.ratio)
  const wall = { bois: wood, beton_arme: block, mixte: 0xd8cbbb, maconnerie_briques: brick }[
    form.construction_type
  ]
  const size = Math.max(...wings.map((a) => Math.max(Math.abs(a.x) * 2 + a.w, Math.abs(a.z) * 2 + a.d)))
  const yard = Math.max(size + (o.garage ? 11 : 7), Math.sqrt(o.land))
  if (!o.useAsset) box(lawn, 0, -0.08, 0, yard, 0.08, yard)
  let top = 0
  wings.forEach(({ x, z, w, d, n, pitch }, i) => {
    const f = z + d / 2,
      b = z - d / 2,
      l = x - w / 2,
      r = x + w / 2,
      h = 0.36 + n * H
    const gallery = plan.feature === 'gallery',
      veranda = plan.feature === 'veranda'
    const depth = i === 0 && o.deck ? Math.min(2.2, w * 0.34) : 0.16
    box(stone, x, 0, z, w + 0.18, 0.36, d + 0.18)
    box(i && form.construction_type === 'mixte' ? brick : wall, x, 0.36, z, w, h - 0.36, d)
    for (let k = 0; k < n; k++) {
      const y = 0.36 + k * H
      const balcony = k > 0 && !i && o.balcony
      const ext = balcony ? Math.min(1.3, depth) : depth
      const bays = Math.min(
        Math.max(1, Math.floor(w / 1.8)),
        Math.max(2, Math.ceil((form.rooms + o.beds) / n / 2)),
      )
      const span = w / bays
      for (let j = 0; j < bays; j++) {
        const cx = l + span * (j + 0.5),
          door = !i && j === 0 && (!k || balcony)
        const wide = form.finish_level !== 'economique' && !gallery
        const sill = door ? 0.01 : wide ? 0.17 : 0.88
        const width = Math.min(span * 0.78, door ? 1.15 : wide ? 3 : 1.38)
        for (const side of [1, -1]) {
          const front = side === 1
          const Z = front ? f : b
          box(steel, cx, y + sill, Z + side * 0.05, width, 2.36 - sill, 0.12)
          box(
            door && front ? wood : glass,
            cx,
            y + sill + 0.065,
            Z + side * 0.115,
            width - 0.12,
            2.23 - sill,
            0.022,
          )
          if (door && front) box(steel, cx + width * 0.33, y + 0.85, Z + 0.15, 0.04, 0.46, 0.06)
          else box(steel, cx, y + sill, Z + side * 0.14, 0.05, 2.36 - sill, 0.05)
          if (!door || !front) {
            box(stone, cx, y + sill - 0.055, Z + side * 0.1, width + 0.1, 0.065, 0.24)
            for (const edge of [-1, 1])
              box(steel, cx + edge * (width / 2 - 0.035), y + sill, Z + side * 0.13, 0.07, 2.36 - sill, 0.07)
          }
          box(white, cx, y + 2.36, Z + side * 0.12, width + 0.14, 0.09, 0.32)
        }
        if (plan.feature === 'screen' && !i && j === bays - 1)
          for (let a = 0; a < 9; a++) box(wood, cx - width / 2 + (a * width) / 9, y, f + 0.32, 0.068, H, 0.19)
      }
      for (const s of [-1, 1]) {
        const count = Math.min(Math.ceil(d / 2.8), o.baths + 1)
        for (let q = 0; q < count; q++) {
          const cz = b + (d * (q + 0.5)) / count,
            sy = y + (q < o.baths ? 1.57 : 0.78)
          box(steel, x + s * (w / 2 + 0.03), sy, cz, 0.09, y + 2.31 - sy, Math.min(1.52, (d / count) * 0.75))
          box(stone, x + s * (w / 2 + 0.07), sy - 0.045, cz, 0.18, 0.06, Math.min(1.6, (d / count) * 0.8))
          box(
            glass,
            x + s * (w / 2 + 0.09),
            sy + 0.05,
            cz,
            0.04,
            y + 2.2 - sy,
            Math.min(1.4, (d / count) * 0.68),
          )
        }
      }
      if (!i && (balcony || (!k && o.deck))) {
        box(k ? white : wood, x, k ? y - 0.18 : 0, f + ext / 2, w, k ? 0.18 : y, ext)
        if (balcony) {
          for (let j = 0; j <= Math.ceil(w / 0.16); j++)
            box(steel, l + (j * w) / Math.ceil(w / 0.16), y, f + ext - 0.04, 0.028, 1, 0.03)
          box(wood, x, y + 1, f + ext - 0.04, w, 0.065, 0.08)
          for (const s of [-1, 1]) box(steel, x + s * (w / 2 - 0.04), y + 1, f + ext / 2, 0.06, 0.065, ext)
        }
      }
      if (
        !i &&
        (gallery || veranda || plan.feature === 'patio' || plan.feature === 'porch') &&
        (k === 0 || gallery)
      ) {
        const reach = Math.max(1.45, depth)
        for (let j = 0; j <= bays; j++)
          box(wood, l + 0.1 + ((w - 0.2) * j) / bays, y - 0.36, f + reach - 0.14, 0.15, H + 0.27, 0.15)
        box(steel, x, y + H - 0.18, f + reach / 2, w + 0.2, 0.15, reach)
        if (plan.feature === 'patio')
          for (let j = 0; j < w / 0.32; j++)
            box(wood, l + j * 0.32, y + H - 0.03, f + reach / 2, 0.09, 0.12, reach + 0.32)
      }
    }
    if (form.finish_level === 'haut_standing') {
      for (let floor = 1; floor <= n; floor++)
        box(white, x, 0.36 + floor * H - 0.14, z, w + 0.42, 0.14, d + 0.42)
    }
    if (!i) {
      const entry =
        l +
        w /
          (2 *
            Math.min(Math.max(1, Math.floor(w / 1.8)), Math.max(2, Math.ceil((form.rooms + o.beds) / n / 2))))
      box(stone, entry, 0, f + depth + 0.2, 1.6, 0.18, 0.4)
      for (let a = f + depth + 0.75; a < yard / 2; a += 0.74) box(paving, entry, 0, a, 1.48, 0.045, 0.67)
    }
    const flat = form.roof_type === 'dalle',
      p = flat ? 0 : (pitch || 0.34) * (form.roof_type === 'tuiles' ? 1 : o.galvanized ? 0.68 : 0.82)
    const rise = Math.min(3.8, (Math.abs(p) * w) / (p < 0 ? 1 : 2))
    top = Math.max(top, h + rise + 0.24)
    const over = wings.length === 1 ? 0.55 : 0.12
    const roof = flat ? white : form.roof_type === 'tuiles' ? tile : o.galvanized ? 0xaab7be : zinc
    if (o.useAsset && gallery && form.roof_type === 'tuiles') {
      // Le faîtage du GLB des Hautes Terres est parallèle à la façade.
      for (const X of [l, r]) face(wall, [X, h, b], [X, h, f], [X, h + rise, z])
    } else if (flat) {
      box(white, x, h, z, w + over * 2, 0.24, d + 1.1)
      box(concrete, x, h + 0.24, z, w, 0.045, d)
      for (const side of [-1, 1]) {
        box(white, x, h + 0.24, z + side * (d / 2 + 0.04), w + 0.18, 0.17, 0.1)
        box(white, x + side * (w / 2 + 0.04), h + 0.24, z, 0.1, 0.17, d)
      }
    } else {
      if (p < 0) box(roof, r, h + rise, z, 0.1, 0.14, d + 1.24)
      const peak = p < 0 ? r : x
      if (p > 0) box(roof, peak, h + rise + 0.105, z, 0.19, 0.105, d + 1.26)
      for (const Z of [f, b])
        face(
          i && form.construction_type === 'mixte' ? brick : wall,
          [l, h, Z],
          [r, h, Z],
          [peak, h + rise, Z],
        )
      if (p < 0) box(wall, r - 0.05, h, z, 0.1, rise, d)
      for (const edge of p < 0 ? [l] : [l, r]) {
        const end = edge + (edge === l ? -over : over)
        const Y = h + rise,
          low = h - (over * rise) / Math.abs(peak - edge)
        const a: Point = [end, low, f + 0.62],
          c: Point = [peak, Y, f + 0.62],
          e: Point = [peak, Y, b - 0.62],
          g: Point = [end, low, b - 0.62]
        face(roof, a, c, e, g)
        for (const Z of [f + 0.62, b - 0.62])
          face(roof, [end, low, Z], [peak, Y, Z], [peak, Y + 0.14, Z], [end, low + 0.14, Z])
        face(
          roof,
          [end, low + 0.14, f + 0.62],
          [peak, Y + 0.14, f + 0.62],
          [peak, Y + 0.14, b - 0.62],
          [end, low + 0.14, b - 0.62],
        )
        box(steel, end, low - 0.07, z, 0.14, 0.21, d + 1.28)
      }
    }
    box(steel, r + 0.055, 0, b + 0.09, 0.09, h, 0.09)
    if (flat) box(steel, r + 0.04, h, b + 0.09, 0.14, 0.28, 0.15)
  })
  const left = Math.min(...wings.map((a) => a.x - a.w / 2))
  if (o.garage) {
    box(stone, left - 1.76, 0, 0, 3.5, 2.84, 5.7)
    box(steel, left - 1.76, 0.04, 2.87, 3, 2.36, 0.08)
    box(white, left - 1.76, 2.84, 0, 3.74, 0.21, 6.1)
    box(stone, left - 1.76, 0, 2.85 + (yard / 2 - 2.85) / 2, 3, 0.03, yard / 2 - 2.85)
  }
  const footprints = wings.map(({ x, z, w, d }) => [x, z, w / 2, d / 2])
  if (o.garage) footprints.push([left - 1.76, 0, 1.75, 2.85])
  return {
    footprints,
    yard,
    data: new Float32Array(vertices),
    size: Math.max(size + (o.garage ? 5 : 0), top * 1.4),
    top,
  }
}
