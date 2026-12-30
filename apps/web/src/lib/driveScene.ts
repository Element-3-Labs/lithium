import { BENDS, BLOCK, type Block, CAR, type DriveColors, HILLS, LANE } from '@lithium/core'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { type Car, loadCar } from './driveCar'
import { driveLight } from './driveLight'

/**
 * "Night drive", drawn: the road of core `drive.ts` seen from behind the car. The car stays at the origin
 * and the road comes to it, ahead being -z; the road's waves bend everything in the vertex shader, so that all of it is
 * made straight. What repeats along the road is instanced and put back ahead once passed. The wet road and the sea
 * mirror it all: the scene is drawn once more, upside down. A TV, too slow for that and for the lens
 * (driveLight.ts), has soft pictures for the glow and a plainer road.
 */

/** What's drawn at a frame (core `driveAt`, `driveGlow`). */
export type DriveFrame = { distance: number; speed: number; x: number; across: number; glow: number; blocks: Block[]; dt: number }
export type DriveScene = {
  /** The canvas's size, and the middle and width of the cover's square in it: the road goes away there. */
  place(size: { width: number; height: number; x: number; y: number; square: number }): void
  /** At once, or eased in as it's drawn. */
  color(colors: DriveColors, now: boolean): void
  /** Whether colours or blocks are still changing by themselves. */
  draw(frame: DriveFrame): boolean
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
const HASH = /* glsl */ `
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`

/** Uneven ground, over again without a seam, as a picture: far away it's smooth by itself, where numbers made in the shader would twinkle. Red: large patches; green: grain; blue and alpha: the way it slopes. */
function unevenGround(sharpness: number): THREE.DataTexture {
  const size = 256
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const layer = (cells: number) => {
    const grid = Float32Array.from({ length: cells * cells }, random)
    return (x: number, y: number) => {
      const [u, v] = [(x / size) * cells, (y / size) * cells]
      const [i, j] = [Math.floor(u), Math.floor(v)]
      const ease = (t: number) => t * t * (3 - 2 * t)
      const [a, b] = [ease(u - i), ease(v - j)]
      const at = (p: number, q: number) => grid[(q % cells) * cells + (p % cells)]!
      return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
    }
  }
  const layers = [4, 8, 16, 32, 64].map(layer)
  const patches = Float32Array.from({ length: size * size }, (_, i) => layers.reduce((sum, get, n) => sum + get(i % size, Math.floor(i / size)) * 0.5 ** n, 0) / 1.9375)
  const [fine, finer] = [layer(24), layer(56)]
  const bumps = Float32Array.from({ length: size * size }, (_, i) => fine(i % size, Math.floor(i / size)) * 0.7 + finer(i % size, Math.floor(i / size)) * 0.3)
  const data = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const [x, y] = [i % size, Math.floor(i / size)]
    const slope = (dx: number, dy: number) => bumps[((y + dy + size) % size) * size + ((x + dx + size) % size)]!
    data.set([patches[i]! * 255, random() * 255, 127.5 + (slope(1, 0) - slope(-1, 0)) * 500, 127.5 + (slope(0, 1) - slope(0, -1)) * 500], i * 4)
  }
  return tiled(data, size, sharpness)
}

/** Asphalt, over again without a seam: stones of all sizes packed in black tar. Red: each stone's own shade, none in between; green: how high; blue and alpha: the way it slopes. */
function asphaltGround(size: number, sharpness: number): THREE.DataTexture {
  const cells = size / 7
  const many = Math.floor(cells)
  let seed = 11
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const stones = Array.from({ length: many * many }, () => ({ x: 0.15 + 0.7 * random(), y: 0.15 + 0.7 * random(), wide: 0.42 + 0.3 * random(), flat: 0.7 + 0.6 * random(), shade: random() < 0.09 ? 0.75 + 0.25 * random() : 0.18 + 0.36 * random() }))
  const [height, shade] = [new Float32Array(size * size), new Float32Array(size * size)]
  for (let i = 0; i < size * size; i++) {
    const [u, v] = [((i % size) / size) * many, (Math.floor(i / size) / size) * many]
    const [cx, cy] = [Math.floor(u), Math.floor(v)]
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const stone = stones[((cy + dy + many) % many) * many + ((cx + dx + many) % many)]!
        const [x, y] = [(cx + dx + stone.x - u) * stone.flat, (cy + dy + stone.y - v) / stone.flat]
        const up = 1 - (x * x + y * y) / (stone.wide * stone.wide)
        if (up > height[i]!) (height[i] = up, shade[i] = stone.shade * Math.min(1, up * 3))
      }
  }
  const data = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const [x, y] = [i % size, Math.floor(i / size)]
    const at = (dx: number, dy: number) => Math.sqrt(height[((y + dy + size) % size) * size + ((x + dx + size) % size)]!)
    data.set([shade[i]! * 255, Math.sqrt(height[i]!) * 255, 127.5 + (at(1, 0) - at(-1, 0)) * 110, 127.5 + (at(0, 1) - at(0, -1)) * 110], i * 4)
  }
  return tiled(data, size, sharpness)
}

function tiled(data: Uint8Array<ArrayBuffer>, size: number, sharpness: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = sharpness
  texture.needsUpdate = true
  return texture
}

export function driveScene(canvas: HTMLCanvasElement, tv: boolean, car_: () => Promise<Car> = loadCar): DriveScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: tv, powerPreference: 'high-performance' })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.1
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 900)
  const gone: { dispose(): void }[] = [renderer]
  const keep = <T extends { dispose(): void }>(thing: T): T => (gone.push(thing), thing)

  const lens = tv ? null : keep(driveLight(renderer))
  /** The scene upside down, for the road and the sea to mirror: smaller and smaller, the more blurred. */
  const mirrored = tv ? null : keep(new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }))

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
    thick: { value: 0.0145 },
    /** -1 while the mirror's picture is drawn. */
    flip: { value: 1 },
    mirrored: { value: mirrored?.texture ?? null },
    uneven: { value: keep(unevenGround(tv ? 2 : renderer.capabilities.getMaxAnisotropy())) },
    asphalt: { value: keep(asphaltGround(tv ? 256 : 512, tv ? 4 : renderer.capabilities.getMaxAnisotropy())) },
    screen: { value: new THREE.Vector2(1, 1) },
    /** How far the road goes in a frame: what's finer is blurred by it. */
    swift: { value: 0 },
  }
  const FOG = /* glsl */ `
    uniform vec3 haze; uniform float thick;
    vec3 hazed(vec3 color, float far) { float d = far * thick; return mix(haze, color, exp(-d * d)); }
  `
  /** A material that glows by itself: `body` sets `color` from what it's given, and `shine` for lights, which come through the fog from farther than what they stand on. */
  const paint = (body: string, more: { vertex?: string; add?: boolean } = {}) =>
    keep(
      new THREE.ShaderMaterial({
        uniforms: shared,
        transparent: !!more.add,
        depthWrite: !more.add,
        blending: more.add ? THREE.AdditiveBlending : THREE.NormalBlending,
        // The mirror's picture shows their other side.
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          ${BEND}
          uniform float flip; attribute float seed;
          varying vec2 at; varying vec3 place; varying vec3 facing; varying float far; varying float which; varying vec3 part;
          void main() {
            at = uv; facing = normal; which = seed; part = position;
            vec4 p = vec4(position, 1.0);
            #ifdef USE_INSTANCING
              p = instanceMatrix * p;
              // In metres, on the thing itself: it takes its look along.
              part = position * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
            #endif
            p = modelMatrix * p;
            place = p.xyz;
            ${more.vertex ?? ''}
            p.y *= flip;
            p.xyz = bent(p.xyz);
            vec4 seen = viewMatrix * p;
            far = -seen.z;
            gl_Position = projectionMatrix * seen;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 neon, second, sky, sunTop, sunLow; uniform float glow, along, car, swift; uniform sampler2D mirrored, uneven, asphalt; uniform vec2 screen;
          ${FOG}
          ${HASH}
          varying vec2 at; varying vec3 place; varying vec3 facing; varying float far; varying float which; varying vec3 part;
          void main() {
            vec3 color = vec3(0.0); vec3 shine = vec3(0.0); float alpha = 1.0;
            ${body}
            // One point far too bright would light a whole patch, once blurred.
            color = clamp(color, 0.0, 6.0);
            gl_FragColor = vec4(${more.add ? 'color * exp(-far * thick * far * thick)' : 'hazed(color, far)'} + clamp(shine, 0.0, 6.0) * exp(-far * thick * far * thick * 0.22), alpha);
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
      vertexShader: 'uniform float flip; varying vec3 way; void main() { way = position * vec3(1.0, flip, 1.0); gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform vec3 sky, haze, sunTop, sunLow; uniform vec2 sun;
        ${HASH}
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
          color = mix(color, light * 0.95, disc * cut * low);
          if (d.z < 0.0) color += sunTop * 0.22 * exp(-max(away - r, 0.0) * 5.0) * (1.0 - disc);
          // Stars: round and soft, or they'd twinkle as the camera leans.
          vec2 cell = d.xy / max(-d.z, 0.2) * 46.0;
          vec2 id = floor(cell);
          vec2 spot = fract(cell) - 0.5 - 0.6 * (vec2(hash(id), hash(id + 17.0)) - 0.5);
          color += vec3(0.75) * step(0.93, hash(id + 5.0)) * smoothstep(0.07, 0.0, length(spot)) * smoothstep(0.12, 0.45, up) * (1.0 - disc);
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
      float x = place.x, wrap = mod(along - place.z, 1200.0);
      // What a pixel covers of the road, and what goes by in a frame.
      vec2 fine = vec2(fwidth(x), fwidth(place.z));
      vec2 wide = vec2(fine.x, max(fine.y, swift));
      float side = abs(x);
      float road = 1.0 - smoothstep(${EDGE.toFixed(2)}, ${EDGE.toFixed(2)} + 0.04 + fine.x, side);
      float sea = smoothstep(27.0, 32.0, x + 2.0 * texture2D(uneven, vec2(0.0, wrap / 100.0)).r);

      // Asphalt: its stones, how high each is and which way it slopes. The faster, the more they run into lines.
      vec2 spot = vec2(x, wrap);
      vec4 stone = textureGrad(asphalt, spot / ${tv ? '1.0' : '2.0'}, vec2(fine.x, 0.0) / ${tv ? '1.0' : '2.0'}, vec2(0.0, max(fine.y, swift * 0.06)) / ${tv ? '1.0' : '2.0'});
      vec2 bump = (stone.ba - 0.5) * 2.0;

      // Water lies where the ground is low, with ragged edges: a puddle here and there, the road stays the main thing.
      float low = texture2D(uneven, vec2(x / 26.0, wrap / 60.0)).r * 0.68 + texture2D(uneven, vec2(x / 7.0 + 0.3, wrap / 15.0)).r * 0.32 - (stone.g - 0.55) * 0.03;
      float water = smoothstep(0.64, 0.655 + fine.y * 0.01, low) * road;
      float damp = smoothstep(0.55, 0.65, low);

      // The lower one looks, the more it mirrors (Fresnel).
      float slope = 2.35 / max(length(vec3(x - car * 0.6, 2.35, place.z - 7.9)), 2.35);
      float fresnel = 0.05 + 0.95 * pow(1.0 - slope, 3.2);
      vec3 mirror;
      #ifdef TV
        mirror = mix(haze, sky, 0.35) + neon * exp(-abs(side - 4.4) * 1.5) * 0.4;
      #else
        vec2 look = gl_FragCoord.xy / screen;
        vec2 ripple = (texture2D(uneven, vec2(x / 5.0, wrap / 12.0)).ba - 0.5) * 2.0;
        vec2 waves = (texture2D(uneven, vec2(x / 38.0, wrap / 20.0)).ba + texture2D(uneven, vec2(x / 15.0 + 0.4, wrap / 8.0)).ba - 1.0);
        // Still water: a clear picture, hardly moved.
        vec2 off = mix(ripple * vec2(0.0035, 0.007), waves * vec2(0.012, 0.05), sea);
        vec3 clear = texture2D(mirrored, look + off / (1.0 + far * 0.02)).rgb;
        // Wet tar: the same, smeared up and down by its roughness.
        vec3 rough = vec3(0.0);
        for (int i = -3; i <= 3; i++) rough += textureLod(mirrored, look + vec2(ripple.x * 0.008, float(i) * 0.022 + ripple.y * 0.01), 3.2).rgb * (1.0 - abs(float(i)) * 0.22);
        // Each stone shows a little of it, by the way it slopes.
        rough *= clamp(0.15 + stone.g * 0.9 - bump.y * 1.1, 0.0, 2.2) / 4.36;
        // Far off, a puddle is thinner than a pixel, and all the lights are in it: their mean, or it would blaze and twinkle.
        mirror = min(mix(rough, clear, max(water, sea) * exp(-far * 0.012)), vec3(1.6)) * mix(0.3, 1.0, exp(-far * 0.022));
      #endif

      // Dry, it's rough: worn patches, cracks, and stones lit on the side of each line of light, and dark on the other.
      float worn = texture2D(uneven, vec2(x / 11.0 + 0.6, wrap / 40.0)).r;
      float vein = abs(texture2D(uneven, vec2(x / 9.0 + 0.15, wrap / 20.0)).r - 0.5);
      float crack = (1.0 - smoothstep(0.002, 0.007 + fine.y * 0.05, vein)) * smoothstep(0.45, 0.6, worn) * exp(-far * 0.05);
      // Grey whatever the light, with a little of it.
      vec3 grey = mix(vec3(dot(sky, vec3(0.333))), sky, 0.5) * 0.3 + vec3(0.012);
      vec3 tar = grey * (0.12 + 2.6 * stone.r) * mix(0.7, 1.3, smoothstep(0.35, 0.65, worn)) * mix(1.0, 0.55, damp);
      float fromLeft = exp(-(x + ${EDGE.toFixed(2)}) * 0.42), fromRight = exp((x - ${EDGE.toFixed(2)}) * 0.42);
      tar += neon * (max(0.0, 0.12 + bump.x) * fromLeft + max(0.0, 0.12 - bump.x) * fromRight) * (0.25 + 1.6 * stone.r) * 0.42;
      tar += sunLow * max(0.0, 0.05 - bump.y) * (0.3 + stone.r) * 0.10;
      tar *= 1.0 - 0.75 * crack;
      tar = mix(tar, sky * 0.05, water);
      tar += mirror * mix(fresnel * mix(0.16, 0.42, damp), min(1.0, fresnel * 1.15 + 0.16), water);
      // The car's own red lights, on the road behind it.
      vec2 red = vec2((x - car) / 1.2, (place.z - 3.7) / 1.5);
      tar += vec3(1.0, 0.09, 0.05) * exp(-dot(red, red)) * 0.10;
      // Its headlights, ahead of it: they show the stones.
      vec2 front = vec2((x - car) / (1.0 + max(0.0, -place.z) * 0.09), (place.z + 15.0) / 9.0);
      tar += mix(sunLow, vec3(1.0), 0.6) * exp(-dot(front, front)) * (0.05 + 0.34 * stone.r) * (1.0 - 0.7 * water);
      // Where the car stands.
      vec2 under = vec2((x - car) / 1.05, place.z / 2.75);
      tar *= 1.0 - 0.9 * exp(-pow(dot(under, under), 3.0));
      // Between the lanes, 4 m of paint every 10; worn, and faint under water.
      float lane = (1.0 - smoothstep(0.06, 0.06 + fine.x * 1.5, abs(side - ${(LANE / 2).toFixed(2)}))) * min(1.0, 0.12 / max(fine.x, 0.12) + 0.25);
      float dash = smoothstep(-0.5, 0.5, (2.0 - abs(mod(wrap, 10.0) - 5.0)) / max(wide.y, 0.05));
      tar = mix(tar, sunLow * 0.24 + haze * 0.18, lane * dash * (0.3 + 0.75 * stone.g) * (1.0 - 0.75 * water));

      // Out there, a grid of light.
      float across = abs(fract((side - ${EDGE.toFixed(2)}) / 2.5 + 0.5) - 0.5) * 2.5;
      float over = abs(fract(wrap / 5.0 + 0.5) - 0.5) * 5.0;
      float grid = max((1.0 - smoothstep(0.02, 0.03 + fine.x * 1.4, across)) * min(1.0, 0.07 / max(fine.x, 0.07)), (1.0 - smoothstep(0.02, 0.03 + wide.y * 1.2, over)) * min(1.0, 0.1 / max(wide.y, 0.1)));
      float away = exp(-(side - ${EDGE.toFixed(2)}) * 0.05);
      vec3 ground_ = sky * 0.2 + second * (grid * 0.8 + 0.03) * away;
      #ifndef TV
        ground_ += mirror * fresnel * 0.22;
        ground_ = mix(ground_, sky * 0.12 + mirror * min(1.0, fresnel + 0.12), sea);
      #else
        ground_ = mix(ground_, sky * 0.4 + sunLow * 0.12, sea);
      #endif
      color = mix(ground_, tar, road);
      // The road's two lines of light: white-hot, thin.
      float to = abs(side - ${EDGE.toFixed(2)});
      float line = 1.0 - smoothstep(0.055, 0.075 + fine.x, to);
      shine += mix(neon, vec3(1.0), 0.6) * line * 2.6;
      color += neon * exp(-to * 2.2) * (0.14 + 0.1 * glow);
      #ifdef TV
        color += neon * (exp(-to * 2.6) * 0.3 + exp(-to * 0.8) * 0.08);
      #endif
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
    // Its own number, which stays with it as the row moves up.
    const seeds = new THREE.InstancedBufferAttribute(new Float32Array(count * sides), 1)
    geometry.setAttribute('seed', seeds)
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
            seeds.setX(i * sides + side, Math.floor(997 * roll(start + i, 20 + side)))
          }
        mesh.instanceMatrix.needsUpdate = seeds.needsUpdate = true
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

  const lit = paint('shine = mix(neon, vec3(1.0), 0.45) * 1.9;')
  const litSecond = paint('shine = mix(second, vec3(1.0), 0.35) * 1.25;')
  const dark = paint('color = sky * 0.12 + haze * 0.05 * (0.5 + 0.5 * facing.y);')
  /** A soft light seen from anywhere, as wide as its instance is scaled. */
  const halo = (color: string) =>
    paint(`float r = length(at - 0.5) * 2.0; float soft = max(0.0, 1.0 - r); color = ${color} * soft * soft * 0.32 + mix(${color}, vec3(1.0), 0.4) * pow(soft, 6.0) * 0.6;`, {
      add: true,
      vertex: `
        #ifdef USE_INSTANCING
          vec3 middle = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz * vec3(1.0, flip, 1.0);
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

  // Gates of light over the road. They fade as they come over the camera, rather than cross the whole picture.
  const [wide, high] = [2 * EDGE + 2.6, 7.6]
  const gate = (across: number) => merged([box(across, high, 0.05, -wide / 2, high / 2), box(across, high, 0.05, wide / 2, high / 2), box(wide + across, across, 0.05, 0, high)])
  row(gate(0.07), paint('shine = mix(neon, vec3(1.0), 0.55) * (1.7 + 1.1 * glow) * smoothstep(9.0, 24.0, far);', { add: true }), 48, 1, () => {})
  if (tv) row(gate(1.2), paint(`float off = 1.0 - abs(2.0 * (part.y > ${(high - 0.6).toFixed(2)} ? at.y : at.x) - 1.0); color = neon * 0.3 * off * off * step(0.5, facing.z) * smoothstep(9.0, 24.0, far);`, { add: true }), 48, 1, () => {})

  // The posts under the road's lines.
  row(box(0.05, 0.5, 0.05, 0, 0.25), litSecond, 12, 2, (_, side, to) => to.position.setX((side ? 1 : -1) * (EDGE + 0.9)))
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
  row(box(0.95, 0.1, 0.28, 2.5, 6.8), paint('shine = mix(second, vec3(1.0), 0.6) * 3.2;'), 24, 2, lampAt)
  if (tv) row(card(), halo('second * 0.8'), 24, 2, (n, side, to) => {
    lampAt(n, side, to)
    to.rotation.y = 0
    to.position.x += side ? -2.5 : 2.5
    to.position.y = 6.75
    to.scale.setScalar(4.2)
  })

  // What the fog shows of the lights. Under each lamp, its light falling through the air:
  const mist = 'texture2D(uneven, vec2(place.x / 17.0, place.y / 11.0 + (along - place.z) / 40.0)).r'
  row(new THREE.PlaneGeometry(6, 6.7).translate(2.5, 3.4, 0), paint(`
    float wide = mix(1.0, 0.13, at.y);
    float beam = 1.0 - smoothstep(0.0, 1.0, abs(at.x - 0.5) * 2.0 / wide);
    color = mix(second, vec3(1.0), 0.25) * beam * mix(0.28, 1.25, at.y * at.y) * smoothstep(0.0, 0.2, at.y) * (0.35 + 0.65 * smoothstep(0.3, 0.65, ${mist})) * smoothstep(6.0, 22.0, far);`, { add: true }), 24, 2, lampAt)
  // and low banks of it over the road, lit by its lines, and by the car's headlights.
  const banks = tv ? null : row(new THREE.PlaneGeometry(70, 5).translate(0, 2.5, 0), paint(/* glsl */ `
    float there = smoothstep(0.3, 0.66, texture2D(uneven, vec2(place.x / 34.0 + (along - place.z) / 75.0, place.y / 16.0)).r) * smoothstep(0.0, 0.9, place.y) * (1.0 - smoothstep(1.2, 5.0, place.y));
    float to = abs(abs(place.x) - ${EDGE.toFixed(2)});
    color = haze * 0.17 + neon * (0.42 + 0.2 * glow) * exp(-to * 0.55 - place.y * 0.35);
    float ahead = far - 8.0;
    float spread = 0.9 + ahead * 0.075;
    vec2 beam = vec2((place.x - car) / spread, (place.y - 0.7) / (0.5 * spread));
    color += mix(sunLow, vec3(1.0), 0.6) * 0.26 * exp(-dot(beam, beam)) * exp(-ahead * 0.03);
    color *= there * smoothstep(10.0, 24.0, far) * (1.0 - smoothstep(28.0, 35.0, abs(place.x)));`, { add: true }), 10, 1, () => {})

  // The city, on the left: some of its windows lit.
  const house = box(1, 1, 1, 0, 0.5)
  const walls = paint(/* glsl */ `
    // On the house itself, in metres: its windows are its own, and stay as they are.
    vec2 wall = vec2(abs(facing.x) > 0.5 ? part.z : part.x, part.y) + vec2(50.0, 0.0);
    vec2 size = vec2(1.3, 1.7);
    vec2 pane = floor(wall / size);
    vec2 in_ = fract(wall / size);
    vec2 thin = fwidth(wall / size) + 0.001;
    vec2 cut = smoothstep(vec2(0.16, 0.2) - thin, vec2(0.16, 0.2) + thin, in_) * (1.0 - smoothstep(vec2(0.84, 0.8) - thin, vec2(0.84, 0.8) + thin, in_));
    vec2 of = pane + which * vec2(1.0, 3.0) + (abs(facing.x) > 0.5 ? 0.0 : 400.0);
    float on = step(0.87, hash(of)) * (0.25 + 0.75 * hash(of + 11.0));
    // Too far to tell one from the next: their mean.
    float seen = mix(on * cut.x * cut.y, 0.04, smoothstep(0.35, 0.9, max(thin.x, thin.y))) * step(abs(facing.y), 0.5);
    color = sky * 0.3 + haze * 0.1;
    color += mix(second, vec3(1.0), 0.45) * seen * 0.85;
    // Shops along the street.
    float shop = step(0.5, hash(vec2(floor(wall.x / 6.0), which))) * smoothstep(0.5, 0.6, part.y) * (1.0 - smoothstep(3.1, 3.2, part.y)) * step(abs(facing.y), 0.5);
    color = mix(color, mix(neon, vec3(1.0), 0.5) * 0.7, shop * 0.85);
  `)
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
  row(box(0.035, 0.035, 1), paint('color = mix(sunTop, vec3(1.0), 0.5) * 0.9 * smoothstep(12.0, 45.0, far);', { add: true }), 9, 1, (n, _, to) => {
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
        // At its rim, a picture point's middle may be off the face.
        float edge = max(min(near.x, near.y), 0.0);
        float fine = fwidth(edge);
        float line = 1.0 - smoothstep(0.05, 0.06 + fine, edge);
        // Slanted bands on its face, as on a barrier.
        float band = smoothstep(0.45, 0.55, abs(fract((at.x * ${BLOCK.width} + at.y * ${BLOCK.height.toFixed(1)}) / 0.8) - 0.5) * 2.0);
        color = sky * 0.3 + neon * (0.10 + 0.28 * band * step(0.5, abs(facing.z)) + 0.2 * exp(-edge * 5.0));
        shine += mix(neon, vec3(1.0), 0.55) * line * (1.7 + 0.7 * glow);`),
      MOST,
    ),
  )
  blocks.frustumCulled = false
  const blockGlow = keep(new THREE.InstancedMesh(keep(card()), halo('neon * 0.5 * smoothstep(10.0, 24.0, far)'), MOST))
  blockGlow.frustumCulled = false
  scene.add(blocks)
  if (tv) scene.add(blockGlow)

  // The car, in the album's light: a small room of it to reflect.
  const body = new THREE.Group()
  const lights = [-1, 1].map((side) => {
    const light = new THREE.Mesh(blockGlow.geometry, halo('vec3(1.0, 0.10, 0.06) * 0.8'))
    light.position.set(side * 0.46, 0.78, CAR.length / 2 + 0.05)
    light.scale.setScalar(1.7)
    light.frustumCulled = false
    // Over the road too: it would cut it in a straight line.
    ;(light.material as THREE.ShaderMaterial).depthTest = false
    return light
  })
  const whole = new THREE.Group()
  whole.add(body)
  if (tv) whole.add(...lights)
  scene.add(whole)
  const fromSun = new THREE.DirectionalLight(0xffffff, 1.1)
  fromSun.position.set(6, 5, -7)
  const fromBehind = new THREE.DirectionalLight(0xffffff, 0.6)
  fromBehind.position.set(-3, 6, 8)
  const around = new THREE.HemisphereLight(0xffffff, 0x000000, 0.8)
  scene.environmentIntensity = 0.55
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
  let ended = false
  let loaded: Car | undefined
  void car_().then((car) => {
    if (ended) return car.dispose()
    gone.push(car)
    body.add(car.object)
    loaded = car
    // Drawn again if nothing moves.
    if (last) draw({ ...last, dt: 0 })
  })

  const wanted = new Map<THREE.Color, THREE.Color>()
  const light = () => {
    fromSun.color.copy(shared.sunTop.value)
    fromBehind.color.copy(shared.second.value)
    around.color.copy(shared.haze.value).lerp(new THREE.Color(1, 1, 1), 0.3)
    around.groundColor.copy(shared.sky.value)
  }
  /** What the car's paint reflects. */
  const reflect = () => {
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
  let [lean, turn, sway, eased, braking] = [0, 0, 0, 0, 0]
  /** The blocks there, each as high as it has risen (0 to 1): one that comes near, or goes as the song is sought, does so gently. */
  const standing = new Map<string, { block: Block; up: number; there: boolean }>()
  function draw(frame: DriveFrame): boolean {
    const { distance, speed, x, across, glow, dt } = frame
    if (dt) braking += (Math.min(1, Math.max(0, ((last?.speed ?? speed) - speed) / dt / 8)) - braking) * (1 - Math.exp(-dt / 0.15))
    last = frame
    if (wanted.size) {
      const part = 1 - Math.exp(-dt / 0.8)
      let done = true
      for (const [color, to] of wanted) {
        color.lerp(to, part)
        if (Math.abs(color.r - to.r) + Math.abs(color.g - to.g) + Math.abs(color.b - to.b) > 0.01) done = false
        else color.copy(to)
      }
      light()
      // Now and then on the way, so that the paint doesn't change at once at the end.
      if (done) wanted.clear()
      if (done || (!tv && ++eased % 6 === 0)) reflect()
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
    shared.swift.value = dt ? speed / 60 : 0
    // Far off, the world turns the other way.
    sun.value.x = 0.5 - 0.3 * heading
    for (const move of rows) move(distance)
    for (const each of standing.values()) each.there = false
    for (const block of frame.blocks) {
      const key = `${block.distance} ${block.lane}`
      const known = standing.get(key)
      if (known) known.there = true
      else standing.set(key, { block, up: dt && block.distance - distance < 170 ? 0 : 1, there: true })
    }
    let count = 0
    let changing = wanted.size > 0
    for (const [key, each] of standing) {
      const z = distance - each.block.distance
      each.up = Math.min(1, Math.max(0, each.up + (dt || 1) * (each.there ? 2.2 : -3.5)))
      if ((!each.there && !each.up) || z > 14 || z < -2 * FAR) {
        if (!each.there) standing.delete(key)
        continue
      }
      if (each.up < 1) changing = true
      if (count >= MOST || z < -FAR) continue
      one.position.set(each.block.lane * LANE, 0, z)
      one.scale.set(1, Math.max(0.001, each.up * each.up * (3 - 2 * each.up)), 1)
      one.updateMatrix()
      blocks.setMatrixAt(count, one.matrix)
      one.position.y = 0.6
      one.scale.setScalar(5 * each.up)
      one.updateMatrix()
      blockGlow.setMatrixAt(count++, one.matrix)
    }
    blocks.count = blockGlow.count = count
    blocks.instanceMatrix.needsUpdate = blockGlow.instanceMatrix.needsUpdate = true

    // The car turns in as it goes across, and its body leans the other way, a little late.
    const soft = dt ? 1 - Math.exp(-dt / 0.09) : 1
    turn += (-Math.max(-0.2, Math.min(0.2, across / Math.max(speed, 4))) * 0.9 - turn) * soft
    lean += (across * 0.0085 - lean) * (dt ? 1 - Math.exp(-dt / 0.13) : 1)
    sway += (x - sway) * (dt ? 1 - Math.exp(-dt / 0.28) : 1)
    whole.position.x = x
    whole.rotation.y = turn
    body.rotation.z = lean
    body.position.y = 0.012 * Math.sin(distance * 0.9) * Math.sin(distance * 0.23)
    loaded?.roll(distance)
    if (loaded) loaded.brakes.emissiveIntensity = 2.4 + 0.6 * glow + 3 * braking
    // Behind the car, and it stays nearer to the road's middle than the car goes.
    camera.position.set(sway * 0.62, 2.35, 7.9)
    camera.rotation.set(-0.045, 0, -lean * 0.25)
    if (!lens || !mirrored) {
      renderer.render(scene, camera)
      return changing
    }
    // The world under the ground first, for the ground to show.
    const upside = (way: 1 | -1) => {
      shared.flip.value = way
      whole.scale.y = way
      ground.visible = way === 1
      if (banks) banks.visible = way === 1
      for (const each of [fromSun, fromBehind]) each.position.y = way * Math.abs(each.position.y)
    }
    upside(-1)
    renderer.setRenderTarget(mirrored)
    renderer.render(scene, camera)
    upside(1)
    renderer.setRenderTarget(lens.picture)
    renderer.render(scene, camera)
    lens.show()
    return changing
  }

  return {
    place({ width, height, x, y, square }) {
      renderer.setPixelRatio(tv ? Math.min(1, 1280 / width) : Math.min(devicePixelRatio, 1.5))
      renderer.setSize(width, height, false)
      const [across, down] = [canvas.width, canvas.height]
      shared.screen.value.set(across, down)
      mirrored?.setSize(across >> 1, down >> 1)
      // The car is a little under the square's middle.
      lens?.size(across, down, 1 - (y + square * 0.16) / height)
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
      if (now) (light(), reflect())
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
