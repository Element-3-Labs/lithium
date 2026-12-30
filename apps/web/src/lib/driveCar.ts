import { CAR } from '@lithium/core'
import * as THREE from 'three'

/** A car for "Night drive": its middle on the ground at the origin, its nose to -z, and the wheels to turn. */
export type Car = { object: THREE.Object3D; wheels: THREE.Object3D[]; dispose(): void }

/** A box with wheels, until the car is there. */
export function boxCar(): Car {
  const object = new THREE.Group()
  const kept: { dispose(): void }[] = []
  const part = (width: number, height: number, deep: number, y: number, z: number, material: THREE.Material) => {
    const geometry = new THREE.BoxGeometry(width, height, deep)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(0, y, z)
    object.add(mesh)
    kept.push(geometry, material)
    return mesh
  }
  const paint = () => new THREE.MeshStandardMaterial({ color: 0x15151a, metalness: 0.6, roughness: 0.25 })
  part(CAR.width, 0.55, CAR.length, 0.62, 0, paint())
  part(CAR.width * 0.78, 0.5, 2.3, 1.12, 0.35, paint())
  part(CAR.width * 0.9, 0.16, 0.04, 0.74, CAR.length / 2, new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.35, 0.2) }))
  const wheels = [-1, 1].flatMap((side) =>
    [-1.55, 1.5].map((z) => {
      const geometry = new THREE.CylinderGeometry(0.35, 0.35, 0.26, 20).rotateZ(Math.PI / 2)
      const material = new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.8 })
      const wheel = new THREE.Mesh(geometry, material)
      wheel.position.set(side * (CAR.width / 2 - 0.12), 0.35, z)
      object.add(wheel)
      kept.push(geometry, material)
      return wheel
    }),
  )
  return { object, wheels, dispose: () => kept.forEach((each) => each.dispose()) }
}
