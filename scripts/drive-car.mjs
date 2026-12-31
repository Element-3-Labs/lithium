// Prepares the car of the player's "Night drive" (apps/web/src/visualizers/night-drive/car.glb) from the model
// as Sketchfab gives it (its author and licence: README.md beside it). What isn't seen from behind goes (seats,
// suspension, badges, plate), one wheel is kept for the four, pictures are made small; the car's nose is turned to -z, its wheels on the ground.
// Its tools aren't the project's: in an empty folder, `npm i @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer sharp`,
// then, from there: `node <repo>/scripts/drive-car.mjs <the downloaded .glb> <car.glb>`.
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const from = createRequire(join(process.cwd(), 'x.js'))
const load = (name) => import(pathToFileURL(from.resolve(name)).href)
const { NodeIO, getBounds } = await load('@gltf-transform/core')
const { ALL_EXTENSIONS } = await load('@gltf-transform/extensions')
const { dedup, prune, quantize, simplifyPrimitive, textureCompress, transformMesh, weld } = await load('@gltf-transform/functions')
const { MeshoptSimplifier } = await load('meshoptimizer')
const sharp = (await load('sharp')).default

const [input, output] = process.argv.slice(2)
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const doc = await io.read(input)
const root = doc.getRoot()

// Kept by what they're called there; each gets the name the app knows its material by (lib/driveCar.ts).
const PARTS = [
  [/^Duke69_(Body|Trunkdoor|Hood)_Duke69_bodymat/, 'paint'],
  [/^Duke69_Bottom_UCB/, 'trim'],
  [/^Duke69_Bumper_/, 'chrome'],
  [/Transperent/, 'glass'],
  [/^Duke69_Brakelights_UCB/, 'brake'],
  [/^Duke69_WhellStock_(..)_RB1c/, 'wheel'],
]
const scene = root.listScenes()[0]
const car = doc.createNode('car')
const pictures = { trim: true, wheel: true }
const materials = new Map()
let wheel
for (const node of root.listNodes()) {
  const mesh = node.getMesh()
  const [pattern, part] = mesh ? (PARTS.find(([pattern]) => pattern.test(node.getName())) ?? []) : []
  if (!part) continue
  const old = mesh.listPrimitives()[0].getMaterial()
  if (!materials.has(part)) {
    const material = doc.createMaterial(part)
    if (pictures[part]) material.setBaseColorTexture(old.getBaseColorTexture())
    materials.set(part, material)
  }
  for (const primitive of mesh.listPrimitives()) {
    primitive.setMaterial(materials.get(part))
    primitive.setAttribute('TANGENT', null)
    if (!pictures[part]) primitive.setAttribute('TEXCOORD_0', null)
    for (const name of ['TEXCOORD_1', 'TEXCOORD_2', 'COLOR_0']) primitive.setAttribute(name, null)
  }
  const place = node.getWorldMatrix()
  const one = doc.createNode(part === 'wheel' ? `wheel-${pattern.exec(node.getName())[1]}` : part)
  if (part === 'wheel') {
    // Around its axle, for it to turn.
    const { min, max } = getBounds(node)
    const middle = min.map((x, i) => (x + max[i]) / 2)
    one.setTranslation(middle)
    const left = middle[2] < 0
    if (!wheel) {
      transformMesh(mesh, place)
      transformMesh(mesh, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -middle[0], -middle[1], -middle[2], 1])
      wheel = { mesh, left }
    }
    one.setMesh(wheel.mesh)
    if (left !== wheel.left) one.setRotation([0, 1, 0, 0])
  } else {
    transformMesh(mesh, place)
    one.setMesh(mesh)
  }
  car.addChild(one)
}
for (const child of scene.listChildren()) scene.removeChild(child)
scene.addChild(car)
const { min, max } = getBounds(car)
// Its nose is at +x there.
const turn = Math.SQRT1_2
car.setRotation([0, turn, 0, turn]).setTranslation([(min[2] + max[2]) / -2, -min[1], (min[0] + max[0]) / 2])
await doc.transform(
  prune(),
  // Not the materials: without pictures they look the same here, and the app gives each its own look.
  dedup({ propertyTypes: ['Accessor', 'Mesh', 'Texture'] }),
  weld(),
  // The lights and the windows are few faces, all seen.
  async (doc) => {
    await MeshoptSimplifier.ready
    for (const mesh of doc.getRoot().listMeshes())
      for (const primitive of mesh.listPrimitives())
        if (!['brake', 'glass'].includes(primitive.getMaterial().getName())) simplifyPrimitive(primitive, { simplifier: MeshoptSimplifier, ratio: 0.55, error: 0.0012 })
  },
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [256, 256], quality: 75 }),
  quantize({ quantizePosition: 13, quantizeNormal: 8, quantizeTexcoord: 11 }),
  prune(),
)
await io.write(output, doc)
const bounds = getBounds(root.listScenes()[0])
console.log(root.listNodes().map((node) => node.getName()).join(' '), bounds, root.listMeshes().reduce((sum, mesh) => sum + mesh.listPrimitives().reduce((n, p) => n + p.getIndices().getCount() / 3, 0), 0), 'triangles')
