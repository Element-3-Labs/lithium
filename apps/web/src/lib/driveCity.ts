import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import model from '@/assets/night-drive/city.glb?inline'

/** The buildings of "Night drive": each standing on the ground at the origin, those of the street and those behind; and their picture (red: how much a point shines, green: how pale it is). */
export type City = { street: THREE.BufferGeometry[]; skyline: THREE.BufferGeometry[]; picture: THREE.Texture | null }

/** Reads them (made by scripts/drive-city.mjs), kept in the script itself, as the car. */
export async function loadCity(): Promise<City> {
  const bytes = Uint8Array.from(atob(model.slice(model.indexOf(',') + 1)), (byte) => byte.charCodeAt(0))
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer, '')
  scene.updateMatrixWorld(true)
  const city: City = { street: [], skyline: [], picture: null }
  scene.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return
    const { geometry } = node as THREE.Mesh<THREE.BufferGeometry>
    // Kept small in the file: in metres again.
    const small = geometry.attributes.position!
    const position = new THREE.BufferAttribute(new Float32Array(small.count * 3), 3)
    for (let i = 0; i < small.count; i++) position.setXYZ(i, small.getX(i), small.getY(i), small.getZ(i))
    geometry.setAttribute('position', position.applyMatrix4(node.matrixWorld))
    geometry.computeBoundingBox()
    city[node.name.startsWith('street') ? 'street' : 'skyline'].push(geometry)
    city.picture ??= (node.material as THREE.MeshStandardMaterial).map
  })
  if (city.picture) city.picture.colorSpace = THREE.NoColorSpace
  return city
}
