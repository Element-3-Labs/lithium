// Prepares the buildings of the player's "Night drive" (apps/web/src/visualizers/night-drive/city.glb) from three
// models as Sketchfab gives them (their authors and licences: README.md beside it). Each city is cut into its towers, and
// those chosen below are kept, The app gives them the album's colours, so only light and dark
// are kept: a picture whose red says how much each point shines and green how pale it is, and the same by corner in
// COLOR_0, whose blue marks the neon. Its tools aren't the project's: see drive-car.mjs, then, from the same folder:
// `node <repo>/scripts/drive-city.mjs <the folder of the three .glb> <city.glb>` (`--all`: every tower found, to choose from).
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const from = createRequire(join(process.cwd(), 'x.js'))
const load = (name) => import(pathToFileURL(from.resolve(name)).href)
const { Document, NodeIO } = await load('@gltf-transform/core')
const { ALL_EXTENSIONS } = await load('@gltf-transform/extensions')
const { prune, quantize, weldPrimitive } = await load('@gltf-transform/functions')
const sharp = (await load('sharp')).default

const [folder, output] = process.argv.slice(2)
const all = process.argv.includes('--all')
/** `tall`: metres for one of the model's units. `cell`: how near two walls are to be of the same tower (units). `floor`: what's lower isn't a tower. */
const CITIES = {
  neon: { file: 'cyberpunk_city_-_1.glb', scale: 24, cell: 0.05, floor: 0.42 },
  asia: { file: 'asian_themed_low_poly_night_city_buildings.glb', scale: 0.3, cell: 2.5, floor: 12, skip: /FLARE/i },
  skyline: { file: 'low_poly_night_city_building_skyline.glb', scale: 0.85, cell: 0.8, floor: 3 },
}
/** The towers kept, by their city and number (`--all` shows them): light ones, with something to see. First those along the road, then the skyline behind. */
const KEPT = {
  street: ['neon-17', 'asia-8', 'neon-32', 'skyline-9', 'neon-30', 'asia-3', 'neon-25', 'asia-7'],
  skyline: ['skyline-7', 'asia-13', 'skyline-2', 'asia-16', 'skyline-4', 'asia-15', 'skyline-1', 'asia-17'],
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
/** The pictures, side by side: two of the first set, one of the skyline; the fourth quarter is empty. */
const tiles = []
const grey = ([r, g, b]) => 0.3 * r + 0.55 * g + 0.15 * b
const towers = []
for (const [city, { file, scale, cell, floor, skip }] of Object.entries(CITIES)) {
  const root = (await io.read(join(folder, file))).getRoot()
  const faces = []
  for (const node of root.listNodes()) {
    const mesh = node.getMesh()
    if (!mesh || skip?.test(node.getName())) continue
    const m = node.getWorldMatrix()
    for (const primitive of mesh.listPrimitives()) {
      const material = primitive.getMaterial()
      if (skip?.test(material.getName())) continue
      const picture = material.getEmissiveTexture()
      let tile = -1
      if (picture) {
        tile = tiles.findIndex(({ emissive }) => emissive === picture)
        if (tile < 0) tile = tiles.push({ emissive: picture, base: material.getBaseColorTexture() }) - 1
      }
      const shines = material.getEmissiveFactor()
      const light = picture ? 0 : Math.min(1, Math.max(...shines))
      const pale = picture ? 0 : grey(material.getBaseColorFactor())
      const neon = !picture && Math.max(...shines) > 0 && Math.min(...shines) < 0.9
      const [position, uv, index] = [primitive.getAttribute('POSITION'), primitive.getAttribute('TEXCOORD_0'), primitive.getIndices()]
      const count = index ? index.getCount() : position.getCount()
      const corner = (i) => {
        const k = index ? index.getScalar(i) : i
        const [x, y, z] = position.getElement(k, [])
        return { p: [0, 1, 2].map((r) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]), uv: uv ? uv.getElement(k, []) : [0, 0] }
      }
      for (let i = 0; i < count; i += 3) faces.push({ at: [corner(i), corner(i + 1), corner(i + 2)], tile, light, pale, neon })
    }
  }
  // Towers: the squares of the ground with something high over them, joined when they touch.
  const spots = new Map()
  const key = (x, z) => `${Math.floor(x / cell)} ${Math.floor(z / cell)}`
  const middle = ({ at }, axis) => (at[0].p[axis] + at[1].p[axis] + at[2].p[axis]) / 3
  for (const face of faces) {
    if (Math.max(...face.at.map(({ p }) => p[1])) < floor) continue
    // Along its sides, and across it.
    const [a, b, c] = face.at.map(({ p }) => p)
    const steps = Math.min(60, Math.ceil(Math.max(Math.hypot(a[0] - b[0], a[2] - b[2]), Math.hypot(a[0] - c[0], a[2] - c[2])) / cell) + 1)
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps - i; j++) spots.set(key(...[0, 2].map((k) => a[k] + ((b[k] - a[k]) * i + (c[k] - a[k]) * j) / steps)), 0)
  }
  let number = 0
  for (const first of spots.keys()) {
    if (spots.get(first)) continue
    spots.set(first, ++number)
    for (const queue = [first]; queue.length; ) {
      const [x, z] = queue.pop().split(' ').map(Number)
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const near = `${x + dx} ${z + dz}`
        if (spots.get(near) === 0) (spots.set(near, number), queue.push(near))
      }
    }
  }
  const found = Array.from({ length: number + 1 }, () => [])
  for (const face of faces) found[spots.get(key(middle(face, 0), middle(face, 2))) ?? 0].push(face)
  found.forEach((faces, n) => {
    if (!n || faces.length < 8) return
    const points = faces.flatMap(({ at }) => at.map(({ p }) => p))
    const [min, max] = [Math.min, Math.max].map((pick) => [0, 1, 2].map((k) => points.reduce((so, p) => pick(so, p[k]), points[0][k])))
    if ((max[1] - min[1]) * scale < 8) return
    towers.push({ name: `${city}-${n}`, faces, scale, middle: [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2], size: max.map((v, k) => (v - min[k]) * scale) })
  })
}

const doc = new Document()
const buffer = doc.createBuffer()
const scene = doc.createScene()
const TILE = 512
const cells = await Promise.all(tiles.map(async ({ emissive, base }, i) => {
  const plane = (texture) => sharp(texture.getImage()).resize(TILE, TILE, { fit: 'fill' }).removeAlpha().greyscale().raw().toBuffer()
  const [light, pale] = [await plane(emissive), await plane(base ?? emissive)]
  const data = Buffer.alloc(TILE * TILE * 3)
  for (let k = 0; k < TILE * TILE; k++) data.set([light[k], pale[k], 0], k * 3)
  return { input: data, raw: { width: TILE, height: TILE, channels: 3 }, left: (i % 2) * TILE, top: (i >> 1) * TILE }
}))
const atlas = await sharp({ create: { width: 2 * TILE, height: 2 * TILE, channels: 3, background: '#000' } }).composite(cells).webp({ quality: 72 }).toBuffer()
const material = doc.createMaterial('city').setBaseColorTexture(doc.createTexture('city').setImage(atlas).setMimeType('image/webp'))
const kept = all ? towers.map((tower) => ({ tower, name: tower.name })) : Object.entries(KEPT).flatMap(([where, names]) => names.map((name) => ({ tower: towers.find((tower) => tower.name === name), name: `${where}-${name}` })))
let along = 0
for (const { tower, name } of kept) {
  const { faces, scale, middle } = tower
  const [position, normal, uv, color] = [[], [], [], []]
  for (const { at, tile, light, pale, neon } of faces) {
    const p = at.map(({ p }) => p.map((v, k) => (v - middle[k]) * scale))
    const [u, v] = [1, 2].map((i) => p[i].map((value, k) => value - p[0][k]))
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const long = Math.hypot(...n)
    if (long < 1e-6) continue
    // A picture used over again is cut to its tile.
    const shift = [0, 1].map((k) => Math.floor(Math.min(...at.map(({ uv }) => uv[k])) + 1e-4))
    at.forEach((corner, i) => {
      position.push(...p[i])
      normal.push(...n.map((value) => value / long))
      const [s, t] = corner.uv.map((value, k) => Math.min(0.998, Math.max(0.002, value - shift[k])))
      uv.push(...(tile < 0 ? [0.99, 0.99] : [((tile % 2) + s) / 2, ((tile >> 1) + t) / 2]))
      color.push(light, pale, neon ? 1 : 0)
    })
  }
  const attribute = (type, list) => doc.createAccessor().setType(type).setArray(new Float32Array(list)).setBuffer(buffer)
  const primitive = doc.createPrimitive().setMaterial(material).setAttribute('POSITION', attribute('VEC3', position)).setAttribute('NORMAL', attribute('VEC3', normal)).setAttribute('TEXCOORD_0', attribute('VEC2', uv)).setAttribute('COLOR_0', attribute('VEC3', color))
  weldPrimitive(primitive)
  const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(primitive))
  if (all) (node.setTranslation([along + tower.size[0] / 2, 0, 0]), (along += tower.size[0] + 6))
  scene.addChild(node)
  console.log(tower.name.padEnd(12), tower.size.map((v) => v.toFixed(0)).join(' x ').padEnd(16), `${primitive.getIndices().getCount() / 3} faces`, faces.some(({ neon }) => neon) ? 'neon' : '')
}
await doc.transform(prune({ keepAttributes: true, keepSolidTextures: true }), quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12, quantizeColor: 8 }))
await io.write(output, doc)
