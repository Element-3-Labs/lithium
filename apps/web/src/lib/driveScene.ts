import { BENDS, BLOCK, type Block, CAR, type DriveColors, HILLS, LANE, SLOWEST } from '@lithium/core'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { type Car, boxCar } from './driveCar'

/**
 * "Night drive", drawn: the road of core `drive.ts` seen from behind the car. The car stays at the origin
 * and the road comes to it, ahead being -z; the road's waves bend everything in the vertex shader, so that all of it is
 * made straight. What repeats along the road is instanced and put back ahead once passed. The glow is
 * soft pictures added on top, with no blur pass: a TV couldn't draw one at each frame.
 */

/** What's drawn at a frame (core `driveAt`, `driveGlow`). */
export type DriveFrame = { distance: number; speed: number; x: number; across: number; glow: number; blocks: Block[]; dt: number }
export type DriveScene = {
  /** The canvas's size, and the middle and width of the cover's square in it: the road goes away there. */
  place(size: { width: number; height: number; x: number; y: number; square: number }): void
  /** At once, or eased in as it's drawn. */
  color(colors: DriveColors, now: boolean): void
  draw(frame: DriveFrame): void
  end(): void
}

/** How far one sees, and where the haze has nearly all of it. */
const FAR = 300
/** Half the road, to its lines of light. */
const EDGE = 1.5 * LANE + 0.7

/** The road's waves, for every shader: each one's height, frequency and where it is at the car. */
const BEND = /* glsl */ `
  uniform vec3 waves[${BENDS.length}];
  uniform vec3 hills[${HILLS.length}];
  vec3 bent(vec3 p) {
    float ahead = -p.z;
    for (int i = 0; i < ${BENDS.length}; i++) p.x += waves[i].x * (sin(waves[i].z + waves[i].y * ahead) - sin(waves[i].z) - waves[i].y * ahead * cos(waves[i].z));
    for (int i = 0; i < ${HILLS.length}; i++) p.y += hills[i].x * (sin(hills[i].z + hills[i].y * ahead) - sin(hills[i].z) - hills[i].y * ahead * cos(hills[i].z));
    return p;
  }
`
const NOISE = /* glsl */ `
  float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y * 3.7); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
`

export function driveScene(canvas: HTMLCanvasElement, tv: boolean, loadCar: () => Promise<Car> = async () => boxCar()): DriveScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !tv, powerPreference: 'high-performance' })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.15
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 900)
  const gone: { dispose(): void }[] = [renderer]
  const keep = <T extends { dispose(): void }>(thing: T): T => (gone.push(thing), thing)

  // Shared by all the shaders: one object each, so that setting its value is enough.
  const shared = {
    waves: { value: BENDS.map(({ by, of }) => new THREE.Vector3(by, of, 0)) },
    hills: { value: HILLS.map(({ by, of }) => new THREE.Vector3(by, of, 0)) },
    neon: { value: new THREE.Color() },
    second: { value: new THREE.Color() },
    sky: { value: new THREE.Color() },
    haze: { value: new THREE.Color() },
    sunTop: { value: new THREE.Color() },
    sunLow: { value: new THREE.Color() },
    glow: { value: 0 },
    /** Along the road, over again every 1200 m: a float is exact enough there. */
    along: { value: 0 },
    car: { value: 0 },
    thick: { value: 0.0105 },
  }
  const FOG = /* glsl */ `
    uniform vec3 haze; uniform float thick;
    vec3 hazed(vec3 color, float far) { float d = far * thick; return mix(haze, color, exp(-d * d)); }
  `
  /** A material that glows by itself: `body` sets `color` from what it's given. */
  const paint = (body: string, more: { vertex?: string; add?: boolean; both?: boolean; uniforms?: string } = {}) =>
    keep(
      new THREE.ShaderMaterial({
        uniforms: shared,
        transparent: !!more.add,
        depthWrite: !more.add,
        blending: more.add ? THREE.AdditiveBlending : THREE.NormalBlending,
        side: more.both ? THREE.DoubleSide : THREE.FrontSide,
        vertexShader: /* glsl */ `
          ${BEND}
          varying vec2 at; varying vec3 place; varying vec3 facing; varying float far; varying float which;
          void main() {
            at = uv; facing = normal; which = 0.0;
            vec4 p = vec4(position, 1.0);
            #ifdef USE_INSTANCING
              p = instanceMatrix * p;
              which = instanceMatrix[3].x + instanceMatrix[3].z * 0.37;
            #endif
            p = modelMatrix * p;
            place = p.xyz;
            ${more.vertex ?? ''}
            p.xyz = bent(p.xyz);
            vec4 seen = viewMatrix * p;
            far = -seen.z;
            gl_Position = projectionMatrix * seen;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 neon, second, sky, sunTop, sunLow; uniform float glow, along, car;
          ${FOG}
          ${NOISE}
          varying vec2 at; varying vec3 place; varying vec3 facing; varying float far; varying float which;
          void main() {
            vec3 color = vec3(0.0); float alpha = 1.0;
            ${body}
            gl_FragColor = vec4(${more.add ? 'color * exp(-far * thick * far * thick)' : 'hazed(color, far)'}, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    )

  // The sky: haze at the horizon, night above, and the sun, which the road's turns swing slowly.
  const sun = { value: new THREE.Vector2(0.5, 0.13) }
  const skyMaterial = keep(
    new THREE.ShaderMaterial({
      uniforms: { ...shared, sun },
      depthWrite: false,
      depthTest: false,
      side: THREE.BackSide,
      vertexShader: 'varying vec3 way; void main() { way = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform vec3 sky, haze, sunTop, sunLow; uniform vec2 sun;
        ${NOISE}
        varying vec3 way;
        void main() {
          vec3 d = normalize(way);
          float up = max(d.y, 0.0);
          vec3 color = mix(haze, sky, smoothstep(-0.05, 0.75, up));
          // Seen flat, straight ahead: a round sun wherever it is.
          vec2 p = d.xy / max(-d.z, 0.001) - sun;
          float r = 0.235;
          float away = length(p);
          float edge = fwidth(away);
          float disc = d.z < 0.0 ? 1.0 - smoothstep(r - edge, r + edge, away) : 0.0;
          float high = p.y / r;
          // Its lower half is cut by bands, wider and wider.
          float band = fract((0.12 - high) * 4.2);
          float wide = clamp((0.12 - high) * 0.42, 0.0, 0.5);
          float soft = fwidth(high) * 4.2;
          float cut = high < 0.12 ? smoothstep(wide - soft, wide + soft, band) : 1.0;
          vec3 light = mix(sunLow, sunTop, smoothstep(-0.5, 0.75, high));
          float low = smoothstep(-0.02, 0.06, d.y);
          color = mix(color, light * 1.15, disc * cut * low);
          if (d.z < 0.0) color += sunTop * 0.22 * exp(-max(away - r, 0.0) * 5.0) * (1.0 - disc);
          float star = hash(floor(d.xy / max(-d.z, 0.2) * 420.0));
          color += vec3(0.5) * step(0.9988, star) * smoothstep(0.15, 0.5, up) * (1.0 - disc);
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  )
  const dome = new THREE.Mesh(keep(new THREE.SphereGeometry(10, 32, 24)), skyMaterial)
  dome.frustumCulled = false
  dome.renderOrder = -10
  scene.add(dome)

  // The ground: the wet road, its lines, a grid of light on both sides, the sea under the sun.
  const flat = keep(new THREE.PlaneGeometry(1, 1, 160, tv ? 110 : 220))
  {
    // More of it where one looks: near the road, and near the car.
    const p = flat.attributes.position!
    for (let i = 0; i < p.count; i++) {
      const [x, y] = [p.getX(i) * 2, p.getY(i) + 0.5]
      p.setXYZ(i, Math.sign(x) * (Math.abs(x) * 30 + 190 * Math.abs(x) ** 3), 0, 14 - (FAR + 14) * y ** 1.7)
    }
  }
  const ground = new THREE.Mesh(
    flat,
    paint(/* glsl */ `
      float x = place.x, z = along - place.z;
      vec2 fine = vec2(fwidth(x), fwidth(z));
      float side = abs(x);
      float wrap = mod(z, 1200.0);
      float puddle = smoothstep(0.52, 0.72, noise(vec2(x * 0.32, wrap * 0.09)) * 0.75 + noise(vec2(x * 1.1, wrap * 0.31)) * 0.25);
      // Looking low over it, a wet road is a mirror.
      float shine = pow(clamp(far / 70.0, 0.0, 1.0), 0.7);
      float road = 1.0 - smoothstep(${EDGE.toFixed(2)}, ${(EDGE + 0.05).toFixed(2)}, side);
      vec3 tar = sky * 0.16 + vec3(0.012);
      tar *= 0.9 + 0.2 * noise(vec2(x * 21.0, wrap * 13.0));
      tar += haze * (0.05 + 0.75 * puddle) * (0.3 + 0.7 * shine);
      #ifndef TV
        // The lights at the road's sides, in it.
        float streak = exp(-abs(side - 4.4) * 1.5) * (0.35 + 0.65 * puddle);
        tar += neon * streak * 0.2 * (0.6 + 0.8 * glow);
      #endif
      // The car's own red lights, on the road behind it.
      vec2 red = vec2((x - car) / 1.15, (place.z - 3.9) / 1.7);
      tar += vec3(1.0, 0.09, 0.05) * exp(-dot(red, red)) * (0.13 + 0.2 * puddle);
      // Where the car stands.
      vec2 under = vec2((x - car) / 1.35, place.z / 3.1);
      tar *= 1.0 - 0.85 * exp(-pow(dot(under, under), 2.0));
      // Between the lanes, 4 m of paint every 10.
      float lane = 1.0 - smoothstep(0.07, 0.07 + fine.x * 1.5, abs(side - ${(LANE / 2).toFixed(2)}));
      float dash = smoothstep(0.0, max(fine.y, 0.05), 2.0 - abs(mod(wrap, 10.0) - 5.0));
      tar += (sunLow * 0.4 + vec3(0.25)) * lane * dash * 0.55 * min(1.0, 0.1 / max(fine.x, 0.1) + 0.3);
      // Out there, a grid; far on the right, the sea.
      vec2 cell = abs(fract(vec2(side - ${EDGE.toFixed(2)}, wrap) / 2.5 + 0.5) - 0.5) * 2.5;
      vec2 line = 1.0 - smoothstep(vec2(0.02), vec2(0.03) + fine * 1.3, cell);
      vec2 faint = min(vec2(1.0), 0.07 / max(fine, vec2(0.07)));
      float grid = max(line.x * faint.x, line.y * faint.y);
      float away = exp(-(side - ${EDGE.toFixed(2)}) * 0.045);
      vec3 out_ = sky * 0.22 + second * (grid * 0.9 + 0.06) * away * (0.75 + 0.6 * glow);
      float sea = smoothstep(26.0, 34.0, x);
      float ripple = noise(vec2(x * 0.15, wrap * 0.9)) * noise(vec2(x * 0.4, wrap * 2.1 + 9.0));
      out_ = mix(out_, sky * 0.5 + mix(sunLow, sunTop, 0.4) * smoothstep(0.22, 0.6, ripple) * 0.55, sea);
      color = mix(out_, tar, road);
      // The road's two lines of light, and their halo.
      float to = abs(side - ${EDGE.toFixed(2)});
      color += mix(neon, vec3(1.0), 0.55) * (1.0 - smoothstep(0.07, 0.09 + fine.x, to)) * 1.7;
      color += neon * (exp(-to * 2.6) * 0.42 + exp(-to * 0.8) * 0.09) * (0.8 + 1.1 * glow);
    `),
  )
  if (tv) (ground.material as THREE.ShaderMaterial).defines = { TV: 1 }
  ground.frustumCulled = false
  scene.add(ground)

  /** Things every `every` metres along the road, `each` telling where the one there is (`n`, always the same for the same place); put back ahead once passed. */
  const rows: ((distance: number) => void)[] = []
  const row = (geometry: THREE.BufferGeometry, material: THREE.Material, every: number, sides: number, each: (n: number, side: number, to: THREE.Object3D) => void, behind = 12) => {
    const count = Math.ceil((FAR + behind) / every)
    const mesh = keep(new THREE.InstancedMesh(keep(geometry), material, count * sides))
    mesh.frustumCulled = false
    scene.add(mesh)
    const one = new THREE.Object3D()
    let first = NaN
    rows.push((distance) => {
      const start = Math.ceil((distance - behind) / every)
      if (start !== first) {
        first = start
        for (let i = 0; i < count; i++)
          for (let side = 0; side < sides; side++) {
            one.position.set(0, 0, 0)
            one.rotation.set(0, 0, 0)
            one.scale.set(1, 1, 1)
            each(start + i, side, one)
            one.position.z -= i * every
            one.updateMatrix()
            mesh.setMatrixAt(i * sides + side, one.matrix)
          }
        mesh.instanceMatrix.needsUpdate = true
      }
      mesh.position.z = distance - start * every
    })
    return mesh
  }
  const roll = (n: number, which: number) => {
    const x = Math.sin(n * 127.1 + which * 311.7) * 43758.5453
    return x - Math.floor(x)
  }
  const box = (width: number, height: number, deep: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(width, height, deep).translate(x, y, z)
  const merged = (parts: THREE.BufferGeometry[]) => {
    const all = mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part)))
    parts.forEach((part) => part.dispose())
    return all
  }

  const lit = paint('color = mix(neon, vec3(1.0), 0.45) * (1.05 + 0.9 * glow);')
  const litSecond = paint('color = mix(second, vec3(1.0), 0.4) * (1.1 + 0.7 * glow);')
  const dark = paint('color = sky * 0.12 + haze * 0.05 * (0.5 + 0.5 * facing.y);', { both: true })
  /** A soft light seen from anywhere, as wide as its instance is scaled. */
  const halo = (color: string) =>
    paint(`float r = length(at - 0.5) * 2.0; float soft = max(0.0, 1.0 - r); color = ${color} * soft * soft * 0.32 + mix(${color}, vec3(1.0), 0.4) * pow(soft, 6.0) * 0.6;`, {
      add: true,
      vertex: `
        #ifdef USE_INSTANCING
          vec3 middle = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float size = length(instanceMatrix[0].xyz);
        #else
          vec3 middle = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float size = length(modelMatrix[0].xyz);
        #endif
        place = middle;
        vec4 at_ = viewMatrix * vec4(bent(middle), 1.0);
        at_.xy += position.xy * size;
        far = -at_.z;
        gl_Position = projectionMatrix * at_;
        return;`,
    })
  const card = () => new THREE.PlaneGeometry(1, 1)

  // Gates of light over the road.
  const [wide, high] = [2 * EDGE + 2.6, 7.6]
  row(merged([box(0.09, high, 0.09, -wide / 2, high / 2), box(0.09, high, 0.09, wide / 2, high / 2), box(wide, 0.09, 0.09, 0, high)]), lit, 48, 1, () => {}, 0)
  row(merged([box(1.3, high, 0.02, -wide / 2, high / 2), box(1.3, high, 0.02, wide / 2, high / 2), box(wide, 1.3, 0.02, 0, high)]), paint(`float off = 1.0 - abs(2.0 * (place.y > ${(high - 0.66).toFixed(2)} ? at.y : at.x) - 1.0); color = neon * 0.3 * off * off * step(0.5, facing.z) * (0.6 + 1.3 * glow);`, { add: true }), 48, 1, () => {}, 0)

  // The posts under the road's lines.
  row(box(0.05, 0.5, 0.05, 0, 0.25), litSecond, 6, 2, (_, side, to) => to.position.setX((side ? 1 : -1) * (EDGE + 0.9)))
  // Their rail.
  row(box(0.05, 0.05, 6), litSecond, 6, 2, (_, side, to) => to.position.set((side ? 1 : -1) * (EDGE + 0.9), 0.5, 0))

  // Street lamps, over both sides.
  const lampAt = (n: number, side: number, to: THREE.Object3D) => {
    to.position.x = (side ? 1 : -1) * (EDGE + 2.4)
    to.rotation.y = side ? Math.PI : 0
    to.position.z = -((n * 7) % 3)
  }
  const arm = new THREE.BoxGeometry(2.6, 0.09, 0.09).rotateZ(0.09).translate(1.25, 6.75, 0)
  row(merged([box(0.16, 6.7, 0.16, 0, 3.35), arm]), dark, 24, 2, lampAt)
  row(box(0.95, 0.1, 0.28, 2.5, 6.8), paint('color = mix(second, vec3(1.0), 0.6) * 1.9;'), 24, 2, lampAt)
  row(card(), halo('second * (0.75 + 0.25 * glow)'), 24, 2, (n, side, to) => {
    lampAt(n, side, to)
    to.rotation.y = 0
    to.position.x += side ? -2.5 : 2.5
    to.position.y = 6.75
    to.scale.setScalar(4.2)
  })

  // The city, on the left: some of its windows lit.
  const house = box(1, 1, 1, 0, 0.5)
  const walls = paint(/* glsl */ `
    vec2 wall = abs(facing.x) > 0.5 ? vec2(place.z - along, place.y) : place.xy;
    vec2 pane = floor(wall / vec2(1.3, 1.7));
    vec2 in_ = fract(wall / vec2(1.3, 1.7));
    float seed = floor(which * 3.0);
    float on = step(0.87, hash(mod(pane, 997.0) + seed)) * step(abs(facing.y), 0.5);
    float glass = step(0.14, in_.x) * step(in_.x, 0.86) * step(0.2, in_.y) * step(in_.y, 0.8);
    color = sky * 0.3 + haze * 0.12;
    color += mix(second, vec3(1.0), 0.45) * on * glass * (0.35 + 0.6 * hash(pane + 3.0));
    // Shops along the street.
    if (place.y < 3.4 && abs(facing.y) < 0.5) color += mix(neon, vec3(1.0), 0.5) * 0.55 * step(0.45, hash(vec2(floor(wall.x / 6.0), seed))) * step(0.5, place.y);
  `)
  // Where they stand on the walls is told by the road's length: its instances move with it.
  row(house, walls, 15, 2, (n, back, to) => {
    const [across, tall] = [11 + 8 * roll(n, 1), back ? 34 + 46 * roll(n, 2) : 11 + 26 * roll(n, 3) ** 1.5]
    to.position.x = -(EDGE + 7 + across / 2 + (back ? 21 + 10 * roll(n, 4) : 3 * roll(n, 5)))
    to.scale.set(across, tall, back ? 13 : 10 + 4 * roll(n, 6))
  }, 30)
  // Signs of light on it.
  row(box(0.25, 1, 1.3), lit, 45, 1, (n, _, to) => {
    to.position.set(-(EDGE + 5.4), 6 + 5 * roll(n, 7), -6)
    to.scale.y = 3 + 3.5 * roll(n, 8)
  }, 20)

  // Palms, on the right, with rings of light.
  const trunk = new THREE.CylinderGeometry(0.13, 0.24, 7, 7, 6).translate(0, 3.5, 0)
  const curve = (geometry: THREE.BufferGeometry) => {
    const p = geometry.attributes.position!
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + 0.02 * p.getY(i) ** 2)
    return geometry
  }
  const leaves = Array.from({ length: 11 }, (_, i) => {
    const leaf = new THREE.PlaneGeometry(3.1, 0.75, 7, 2)
    const p = leaf.attributes.position!
    for (let k = 0; k < p.count; k++) {
      const [out, off] = [p.getX(k) + 1.55, p.getY(k)]
      const thin = Math.sin(Math.min(1, out / 3.1 + 0.12) * Math.PI) ** 0.7
      p.setXYZ(k, out, 0.62 * out - 0.33 * out * out - Math.abs(off) * 0.55, off * thin)
    }
    return leaf.rotateY((i / 11) * 2 * Math.PI + (i % 2) * 0.2).translate(0.98, 7 + (i % 3) * 0.12, 0)
  })
  const palmAt = (n: number, _: number, to: THREE.Object3D) => {
    to.position.x = EDGE + 6.2 + 5 * roll(n, 9)
    to.rotation.y = 6.3 * roll(n, 10)
    to.scale.setScalar(0.85 + 0.5 * roll(n, 11))
    to.position.z = -5 * roll(n, 12)
  }
  row(merged([curve(trunk), ...leaves]), dark, 16, 1, palmAt)
  row(merged(Array.from({ length: 9 }, (_, i) => curve(new THREE.CylinderGeometry(0.26, 0.26, 0.09, 8, 1).translate(0, 0.9 + i * 0.6, 0)))), litSecond, 16, 1, palmAt)

  // Streaks of light in the air: the faster, the longer.
  const streaks = row(box(0.035, 0.035, 1), paint('color = mix(sunTop, vec3(1.0), 0.5) * 0.5 * smoothstep(8.0, 30.0, far);', { add: true }), 9, 1, (n, _, to) => {
    const turn = 2 * Math.PI * roll(n, 13)
    const out = 10 + 16 * roll(n, 14)
    to.position.set(Math.cos(turn) * out * 1.4, 2 + Math.abs(Math.sin(turn)) * out, 0)
    to.scale.z = 5
  })

  // The blocks: dark, with edges of light.
  const MOST = 48
  const blocks = keep(
    new THREE.InstancedMesh(
      keep(box(BLOCK.width, BLOCK.height, BLOCK.length, 0, BLOCK.height / 2)),
      paint(/* glsl */ `
        vec2 near = min(at, 1.0 - at) * (abs(facing.x) > 0.5 ? vec2(${BLOCK.length}, ${BLOCK.height.toFixed(1)}) : abs(facing.y) > 0.5 ? vec2(${BLOCK.width}, ${BLOCK.length}) : vec2(${BLOCK.width}, ${BLOCK.height.toFixed(1)}));
        float edge = min(near.x, near.y);
        float fine = fwidth(edge);
        float line = 1.0 - smoothstep(0.05, 0.06 + fine, edge);
        // Slanted bands on its face, as on a barrier.
        float band = smoothstep(0.45, 0.55, abs(fract((at.x * ${BLOCK.width} + at.y * ${BLOCK.height.toFixed(1)}) / 0.8) - 0.5) * 2.0);
        color = sky * 0.3 + neon * (0.10 + 0.28 * band * step(0.5, abs(facing.z)) + 0.35 * exp(-edge * 5.0));
        color += mix(neon, vec3(1.0), 0.6) * line * (1.5 + 0.8 * glow);`),
      MOST,
    ),
  )
  blocks.frustumCulled = false
  const blockGlow = keep(new THREE.InstancedMesh(keep(card()), halo('neon * 0.5'), MOST))
  blockGlow.frustumCulled = false
  scene.add(blocks, blockGlow)

  // The car, in the album's light: a small room of it to reflect.
  const body = new THREE.Group()
  const lights = [-1, 1].map((side) => {
    const light = new THREE.Mesh(blockGlow.geometry, halo('vec3(1.0, 0.10, 0.06) * 0.85'))
    light.position.set(side * 0.62, 0.78, CAR.length / 2 + 0.12)
    light.scale.setScalar(2)
    light.frustumCulled = false
    // Over the road too: it would cut it in a straight line.
    ;(light.material as THREE.ShaderMaterial).depthTest = false
    return light
  })
  const whole = new THREE.Group()
  whole.add(body, ...lights)
  scene.add(whole)
  const fromSun = new THREE.DirectionalLight(0xffffff, 2.4)
  fromSun.position.set(6, 5, -7)
  const fromBehind = new THREE.DirectionalLight(0xffffff, 0.9)
  fromBehind.position.set(-3, 6, 8)
  const around = new THREE.HemisphereLight(0xffffff, 0x000000, 1.1)
  scene.add(fromSun, fromBehind, around)
  const reflections = keep(new THREE.PMREMGenerator(renderer))
  let reflected: THREE.WebGLRenderTarget | undefined
  const room = new THREE.Scene()
  const panel = (width: number, height: number, x: number, y: number, z: number) => {
    const material = keep(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
    const mesh = new THREE.Mesh(keep(new THREE.PlaneGeometry(width, height)), material)
    mesh.position.set(x, y, z)
    mesh.lookAt(0, 0, 0)
    room.add(mesh)
    return material.color
  }
  const [ahead, left, right, over, behind] = [panel(22, 6, 0, 3, -12), panel(20, 1.4, -10, 4, 0), panel(20, 1.4, 10, 4, 0), panel(3, 16, 0, 11, 2), panel(14, 2.4, 0, 4.5, 12)]
  const wheels: THREE.Object3D[] = []
  let ended = false
  void loadCar().then((car) => {
    if (ended) return car.dispose()
    gone.push(car)
    body.add(car.object)
    wheels.push(...car.wheels)
    // Drawn again if nothing moves.
    if (last) draw({ ...last, dt: 0 })
  })

  const wanted = new Map<THREE.Color, THREE.Color>()
  const light = () => {
    fromSun.color.copy(shared.sunTop.value)
    fromBehind.color.copy(shared.second.value)
    around.color.copy(shared.haze.value).lerp(new THREE.Color(1, 1, 1), 0.3)
    around.groundColor.copy(shared.sky.value)
    room.background = shared.sky.value.clone().multiplyScalar(0.6)
    ahead.copy(shared.sunTop.value).multiplyScalar(1.6)
    left.copy(shared.neon.value).multiplyScalar(4)
    right.copy(shared.second.value).multiplyScalar(4)
    over.copy(shared.haze.value).multiplyScalar(2.5)
    behind.copy(shared.second.value).multiplyScalar(1.6)
    const next = reflections.fromScene(room, 0.03)
    scene.environment = next.texture
    reflected?.dispose()
    reflected = next
  }

  const one = new THREE.Object3D()
  let last: DriveFrame | null = null
  let [lean, turn, sway] = [0, 0, 0]
  function draw(frame: DriveFrame) {
    last = frame
    const { distance, speed, x, across, glow, dt } = frame
    if (wanted.size) {
      const part = 1 - Math.exp(-dt / 0.25)
      let done = true
      for (const [color, to] of wanted) {
        color.lerp(to, part)
        if (Math.abs(color.r - to.r) + Math.abs(color.g - to.g) + Math.abs(color.b - to.b) > 0.01) done = false
        else color.copy(to)
      }
      if (done) (wanted.clear(), light())
    }
    let heading = 0
    for (const [list, waves] of [[shared.waves.value, BENDS], [shared.hills.value, HILLS]] as const)
      waves.forEach(({ by, of }, i) => {
        list[i]!.z = (distance * of) % (2 * Math.PI)
        if (waves === BENDS) heading += by * of * Math.cos(distance * of)
      })
    shared.along.value = distance % 1200
    shared.glow.value = glow
    shared.car.value = x
    // Far off, the world turns the other way.
    sun.value.x = 0.5 - 0.3 * heading
    for (const move of rows) move(distance)
    streaks.visible = speed > SLOWEST
    let count = 0
    for (const block of frame.blocks) {
      const z = distance - block.distance
      if (count >= MOST || z < -FAR || z > 14) continue
      one.position.set(block.lane * LANE, 0, z)
      one.scale.setScalar(1)
      one.updateMatrix()
      blocks.setMatrixAt(count, one.matrix)
      one.position.y = 0.6
      one.scale.setScalar(5)
      one.updateMatrix()
      blockGlow.setMatrixAt(count++, one.matrix)
    }
    blocks.count = blockGlow.count = count
    blocks.instanceMatrix.needsUpdate = blockGlow.instanceMatrix.needsUpdate = true

    // The car turns in as it goes across, and its body leans the other way, a little late.
    const soft = dt ? 1 - Math.exp(-dt / 0.09) : 1
    turn += (-Math.atan2(across, speed) * 0.8 - turn) * soft
    lean += (across * 0.0085 - lean) * (dt ? 1 - Math.exp(-dt / 0.13) : 1)
    sway += (x - sway) * (dt ? 1 - Math.exp(-dt / 0.28) : 1)
    whole.position.x = x
    whole.rotation.y = turn
    body.rotation.z = lean
    body.position.y = 0.012 * Math.sin(distance * 0.9) * Math.sin(distance * 0.23)
    for (const wheel of wheels) wheel.rotation.x = -((distance / 0.35) % (2 * Math.PI))
    for (const each of lights) each.scale.setScalar(1.9 + 0.7 * glow)
    // Behind the car, and it stays nearer to the road's middle than the car goes.
    camera.position.set(sway * 0.62, 2.35, 7.9)
    camera.rotation.set(-0.045, 0, -lean * 0.25)
    renderer.render(scene, camera)
  }

  return {
    place({ width, height, x, y, square }) {
      renderer.setPixelRatio(tv ? Math.min(1, 1280 / width) : Math.min(devicePixelRatio, 1.75))
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      // The road is as large in the square whatever the screen's shape, and goes away a little over its middle.
      camera.fov = (2 * Math.atan(height / 2 / (square * 1.12)) * 180) / Math.PI
      camera.setViewOffset(width, height, width / 2 - x, height / 2 - (y - square * 0.06), width, height)
      if (last) draw({ ...last, dt: 0 })
    },
    color(colors, now) {
      wanted.clear()
      for (const name of ['neon', 'second', 'sky', 'haze', 'sunTop', 'sunLow'] as const) {
        const to = new THREE.Color(colors[name])
        if (now) shared[name].value.copy(to)
        else wanted.set(shared[name].value, to)
      }
      if (now) light()
      if (now && last) draw({ ...last, dt: 0 })
    },
    draw,
    end() {
      ended = true
      reflected?.dispose()
      for (const thing of gone.reverse()) thing.dispose()
      renderer.forceContextLoss()
    },
  }
}
