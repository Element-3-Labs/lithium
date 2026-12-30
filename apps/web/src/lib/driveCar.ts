import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import model from '@/assets/night-drive/car.glb?inline'

/** The car of "Night drive": its middle on the ground at the origin, its nose to -z, its tail lights, and its wheels turned as it has gone `distance` m. */
export type Car = { object: THREE.Object3D; brakes: THREE.MeshStandardMaterial; roll(distance: number): void; dispose(): void }

/** Reads the model (made by scripts/drive-car.mjs), kept in the script itself: TV apps can't fetch from their files. */
export async function loadCar(): Promise<Car> {
  const bytes = Uint8Array.from(atob(model.slice(model.indexOf(',') + 1)), (byte) => byte.charCodeAt(0))
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer, '')
  const looks: Record<string, THREE.MeshStandardMaterialParameters> = {
    paint: { color: 0x0c0c10, metalness: 0.35, roughness: 0.3 },
    trim: { metalness: 0.5, roughness: 0.5 },
    chrome: { color: 0xb9bcc8, metalness: 1, roughness: 0.2 },
    glass: { color: 0x050508, metalness: 0.4, roughness: 0.06 },
    wheel: { metalness: 0.5, roughness: 0.5 },
    brake: { color: 0x300404, emissive: 0xff0602, roughness: 0.4 },
  }
  /** Each, and how it's put on: the right ones are the left one turned round. */
  const wheels: { node: THREE.Object3D; on: THREE.Quaternion }[] = []
  const axle = new THREE.Vector3(0, 0, 1)
  const turned = new THREE.Quaternion()
  const materials = new Map<string, THREE.MeshStandardMaterial>()
  const kept = new Set<{ dispose(): void }>()
  scene.traverse((node) => {
    if (node.name.startsWith('wheel-')) wheels.push({ node, on: node.quaternion.clone() })
    if (!(node instanceof THREE.Mesh)) return
    const material = node.material as THREE.MeshStandardMaterial
    material.setValues(looks[material.name] ?? {})
    material.side = THREE.DoubleSide
    materials.set(material.name, material)
    node.frustumCulled = false
    for (const each of [node.geometry, material, material.map]) if (each) kept.add(each)
  })
  return {
    object: scene,
    brakes: materials.get('brake')!,
    roll(distance) {
      turned.setFromAxisAngle(axle, -(distance / 0.35) % (2 * Math.PI))
      for (const { node, on } of wheels) node.quaternion.multiplyQuaternions(turned, on)
    },
    dispose: () => kept.forEach((each) => each.dispose()),
  }
}
