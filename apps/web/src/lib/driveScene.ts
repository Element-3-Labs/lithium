import { BENDS, BLOCK, type Block, blockAt, CAR, DOORS, doorsAt, type DriveCar, type DriveColors, HILLS, LANE, RAMP, TRAFFIC } from '@lithium/core'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { type Car, loadCar } from './driveCar'
import { loadCity } from './driveCity'
import { driveLight, LIGHT } from './driveLight'

/**
 * "Night drive", drawn: the road of core `drive.ts` seen from behind the car. The car stays at the origin
 * and the road comes to it, ahead being -z; the road's waves bend everything in the vertex shader, so that all of it is
 * made straight. What repeats along the road is instanced and put back ahead once passed. The wet road and the sea
 * mirror it all: the scene is drawn once more, upside down. A TV, too slow for that and for the lens
 * (driveLight.ts), has soft pictures for the glow and a plainer road.
 */

/** What's drawn at a frame (core `driveAt`, `driveGlow`). */
export type DriveFrame = DriveCar & { glow: number; /** How many drums came before: a tunnel's rings light up in turn. */ step: number; blocks: Block[]; dt: number }
export type DriveScene = {
  /** The canvas's size, and the middle and width of the cover's square in it: the road goes away there. */
  place(size: { width: number; height: number; x: number; y: number; square: number }): void
  /** At once, or eased in as it's drawn. */
  color(colors: DriveColors, now: boolean): void
  /** Whether colours, blocks or sparks are still changing by themselves. */
  draw(frame: DriveFrame): boolean
  end(): void
}

/** How far one sees, and where the haze has nearly all of it. */
const FAR = 300
/** How many points the picture has at most, whatever the screen: the lens softens most of it anyway. What's around the car is drawn once more, as fine as the canvas, which has this many (`FINEST`) at most. */
const MOST_POINTS = 1.3e6
const FINEST = 3.4e6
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

/** The camera: how high, and how far behind the car's middle (m). */
const EYE = { up: 1.95, behind: 6.3 }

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
  const mirrored = tv ? null : keep(new THREE.WebGLRenderTarget(1, 1, { ...LIGHT, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }))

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
    /** How high the car is over the road, and the light of its sparks on it. */
    lift: { value: 0 },
    scrape: { value: 0 },
    /** How much the car is sped up (0 to 1); how many drums came; and how long ago it drove into the water (s), and where it is across the road. */
    boost: { value: 0 },
    step_: { value: 0 },
    splash: { value: 9 },
    wet: { value: 0 },
    /** Deep water ahead: where (x, z), how large (0: none). */
    pools: { value: [0, 1].map(() => new THREE.Vector3()) },
    thick: { value: 0.0145 },
    /** -1 while the mirror's picture is drawn. */
    flip: { value: 1 },
    mirrored: { value: mirrored?.texture ?? null },
    uneven: { value: keep(unevenGround(tv ? 2 : renderer.capabilities.getMaxAnisotropy())) },
    asphalt: { value: keep(asphaltGround(tv ? 256 : 512, tv ? 4 : renderer.capabilities.getMaxAnisotropy())) },
    city: { value: null as THREE.Texture | null },
    /** From a point of what's drawn to its place in the mirror's picture: times `xy`, plus `zw`. */
    screen: { value: new THREE.Vector4(1, 1, 0, 0) },
    /** How far the road goes in a frame: what's finer is blurred by it. */
    swift: { value: 0 },
  }
  const FOG = /* glsl */ `
    uniform vec3 haze; uniform float thick;
    vec3 hazed(vec3 color, float far) { float d = far * thick; return mix(haze, color, exp(-d * d)); }
  `
  /** A material that glows by itself: `body` sets `color` from what it's given, and `shine` for lights, which come through the fog from farther than what they stand on. They're low, and flare on the drums, from their colour to nearly white (`beat`: how much, `hot`: how white) unless they're `steady`. */
  const paint = (body: string, more: { vertex?: string; add?: boolean; fades?: boolean; tinted?: boolean; steady?: boolean } = {}) =>
    keep(
      new THREE.ShaderMaterial({
        uniforms: shared,
        transparent: !!(more.add || more.fades),
        depthWrite: !more.add,
        blending: more.add ? THREE.AdditiveBlending : THREE.NormalBlending,
        // The mirror's picture shows their other side.
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          ${BEND}
          uniform float flip, boost, splash, wet; ${more.tinted ? 'attribute vec3 color; varying vec3 tint;' : ''}
          varying vec2 at; varying vec3 place; varying vec3 facing; varying float far; varying vec3 part;
          void main() {
            at = uv; facing = normal; part = position; ${more.tinted ? 'tint = color;' : ''}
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
          uniform vec3 neon, second, sky, sunTop, sunLow; uniform float glow, along, car, swift, lift, scrape, boost, step_, splash, wet; uniform vec3 pools[2]; uniform sampler2D mirrored, uneven, asphalt; uniform vec4 screen;
          ${FOG}
          ${more.tinted ? 'uniform sampler2D city; varying vec3 tint;' : ''}
          varying vec2 at; varying vec3 place; varying vec3 facing; varying float far; varying vec3 part;
          void main() {
            vec3 color = vec3(0.0); vec3 shine = vec3(0.0); float alpha = 1.0; float beat = 0.24 + 2.2 * glow; float hot = 0.08 + 0.62 * min(1.0, glow * 1.7);
            ${body}
            // One point far too bright would light a whole patch, once blurred.
            color = clamp(color, 0.0, 6.0);
            gl_FragColor = vec4(${more.add ? 'color * exp(-far * thick * far * thick)' : 'hazed(color, far)'} + clamp(shine${more.steady ? '' : ' * beat'}, 0.0, 6.0) * exp(-far * thick * far * thick * 0.22), alpha);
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
      // The deep ones the car drives through on a drum.
      for (int i = 0; i < 2; i++) {
        vec2 off = vec2(x - pools[i].x, (place.z - pools[i].y) * 0.42) / max(pools[i].z, 0.001);
        low = max(low, 0.76 - 0.15 * dot(off, off) + (low - 0.5) * 0.35);
      }
      float water = smoothstep(0.605, 0.62 + fine.y * 0.01, low) * road;
      float damp = smoothstep(0.52, 0.62, low);

      // The lower one looks, the more it mirrors (Fresnel).
      float slope = ${EYE.up.toFixed(2)} / max(length(vec3(x - car * 0.6, ${EYE.up.toFixed(2)}, place.z - ${EYE.behind.toFixed(2)})), ${EYE.up.toFixed(2)});
      float fresnel = 0.05 + 0.95 * pow(1.0 - slope, 3.2);
      vec3 mirror;
      #ifdef TV
        mirror = mix(haze, sky, 0.35) + neon * exp(-abs(side - 4.4) * 1.5) * 0.4;
      #else
        vec2 look = gl_FragCoord.xy * screen.xy + screen.zw;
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
      tar += neon * (max(0.0, 0.12 + bump.x) * fromLeft + max(0.0, 0.12 - bump.x) * fromRight) * (0.25 + 1.6 * stone.r) * 0.42 * beat;
      tar += sunLow * max(0.0, 0.05 - bump.y) * (0.3 + stone.r) * 0.10;
      tar *= 1.0 - 0.75 * crack;
      tar = mix(tar, sky * 0.05, water);
      tar += mirror * mix(fresnel * mix(0.16, 0.42, damp), min(1.0, fresnel * 1.15 + 0.16), water);
      // The car's own red lights, on the road behind it.
      vec2 red = vec2((x - car) / 1.2, (place.z - 3.7) / 1.5);
      tar += vec3(1.0, 0.09, 0.05) * exp(-dot(red, red) - lift * 0.6) * 0.15;
      // The sparks', as it hits the road.
      vec2 struck = vec2((x - car) / 1.5, (place.z - 2.4) / 1.9);
      tar += vec3(1.0, 0.45, 0.12) * exp(-dot(struck, struck)) * scrape * (0.06 + 0.75 * stone.r);
      // Its headlights, ahead of it: they show the stones.
      vec2 front = vec2((x - car) / (1.0 + max(0.0, -place.z) * 0.09), (place.z + 15.0) / 9.0);
      tar += mix(sunLow, vec3(1.0), 0.6) * exp(-dot(front, front)) * (0.05 + 0.34 * stone.r) * (1.0 - 0.7 * water);
      // Where the car stands.
      vec2 under = vec2((x - car) / 1.05, place.z / 2.75);
      tar *= 1.0 - 0.9 / (1.0 + lift * 0.8) * exp(-pow(dot(under, under), 3.0 / (1.0 + lift)));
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
      // (Only there: at the horizon a point covers so much ground that the line would be in it.)
      float line = (1.0 - smoothstep(0.055, 0.075 + min(fine.x, 0.6), to)) * step(to, 1.0);
      shine += mix(neon, vec3(1.0), hot) * line * 2.8;
      color += neon * exp(-to * 2.2) * 0.2 * beat;
      #ifdef TV
        color += neon * (exp(-to * 2.6) * 0.3 + exp(-to * 0.8) * 0.08) * beat;
      #endif
    `),
  )
  if (tv) (ground.material as THREE.ShaderMaterial).defines = { TV: 1 }
  ground.frustumCulled = false
  scene.add(ground)

  /** Things every `every` metres along the road, from `shift` on, `each` telling where the one there is (`n`, always the same for the same place); put back ahead once passed. */
  const rows: ((distance: number) => void)[] = []
  const row = (geometry: THREE.BufferGeometry, material: THREE.Material, every: number, sides: number, each: (n: number, side: number, to: THREE.Object3D) => void, behind = 12, shift = 0) => {
    const count = Math.ceil((FAR + behind) / every)
    const mesh = keep(new THREE.InstancedMesh(keep(geometry), material, count * sides))
    mesh.frustumCulled = false
    scene.add(mesh)
    const one = new THREE.Object3D()
    let first = NaN
    rows.push((distance) => {
      const start = Math.ceil((distance - shift - behind) / every)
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
      mesh.position.z = distance - shift - start * every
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

  const litSecond = paint('shine = mix(second, vec3(1.0), hot * 0.7) * 1.6;')
  const dark = paint('color = sky * 0.12 + haze * 0.05 * (0.5 + 0.5 * facing.y);')
  /** A soft light seen from anywhere, as wide as its instance is scaled. */
  const halo = (color: string, light = `${color} * soft * soft * 0.32 + mix(${color}, vec3(1.0), 0.4) * pow(soft, 6.0) * 0.6`) =>
    paint(`float r = length(at - 0.5) * 2.0; float soft = max(0.0, 1.0 - r); color = ${color}; color = ${light};`, {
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
  row(gate(0.07), paint('shine = mix(neon, vec3(1.0), hot) * 2.0 * smoothstep(9.0, 24.0, far);', { add: true }), 48, 1, () => {})
  if (tv) row(gate(1.2), paint(`float off = 1.0 - abs(2.0 * (part.y > ${(high - 0.6).toFixed(2)} ? at.y : at.x) - 1.0); color = neon * 0.3 * beat * off * off * step(0.5, facing.z) * smoothstep(9.0, 24.0, far);`, { add: true }), 48, 1, () => {})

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
  if (tv) row(card(), halo('second * 0.8 * beat'), 24, 2, (n, side, to) => {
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
    color = mix(second, vec3(1.0), 0.25) * beam * mix(0.28, 1.25, at.y * at.y) * smoothstep(0.0, 0.2, at.y) * (0.35 + 0.65 * smoothstep(0.3, 0.65, ${mist})) * smoothstep(6.0, 22.0, far) * beat;`, { add: true }), 24, 2, lampAt)
  // and low banks of it over the road, lit by its lines, and by the car's headlights.
  const banks = tv ? null : row(new THREE.PlaneGeometry(70, 5).translate(0, 2.5, 0), paint(/* glsl */ `
    float there = smoothstep(0.3, 0.66, texture2D(uneven, vec2(place.x / 34.0 + (along - place.z) / 75.0, place.y / 16.0)).r) * smoothstep(0.0, 0.9, place.y) * (1.0 - smoothstep(1.2, 5.0, place.y));
    float to = abs(abs(place.x) - ${EDGE.toFixed(2)});
    color = haze * 0.17 + neon * 0.45 * beat * exp(-to * 0.55 - place.y * 0.35);
    float ahead = far - 8.0;
    float spread = 0.9 + ahead * 0.075;
    vec2 beam = vec2((place.x - car) / spread, (place.y - 0.7) / (0.5 * spread));
    color += mix(sunLow, vec3(1.0), 0.6) * 0.26 * exp(-dot(beam, beam)) * exp(-ahead * 0.03);
    color *= there * smoothstep(10.0, 24.0, far) * (1.0 - smoothstep(28.0, 35.0, abs(place.x)));`, { add: true }), 10, 1, () => {})

  // The city, on the left: towers side by side along the road, others behind. Light and dark are theirs, the colours the album's.
  const walls = paint(/* glsl */ `
    vec3 seen = texture2D(city, at).rgb;
    float shines = max(tint.r, seen.r), pale = max(tint.g, seen.g);
    color = (sky * 0.34 + haze * 0.10) * (0.45 + 1.7 * pale) * (0.75 + 0.25 * facing.x);
    // The road's light, on what faces it.
    color += neon * 0.16 * max(0.0, facing.x) * exp(-part.y * 0.14);
    color += mix(second, vec3(1.0), 0.45) * shines * shines * 1.5 * (1.0 - tint.b);
    shine = mix(neon, vec3(1.0), 0.4) * 2.1 * tint.b * tint.r;`, { tinted: true })
  const line = (towers: THREE.BufferGeometry[], gap: number, edge: number) => {
    const deep = towers.map(({ boundingBox }) => boundingBox!.max.z - boundingBox!.min.z + gap)
    const every = deep.reduce((sum, each) => sum + each, 0)
    let from = 0
    towers.forEach((tower, i) => {
      const wide = tower.boundingBox!.max.x - tower.boundingBox!.min.x
      row(tower, walls, every, 1, (n, _, to) => to.position.setX(-(EDGE + edge + wide / 2 + 3 * roll(n, i))), 26, from + deep[i]! / 2)
      from += deep[i]!
    })
  }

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
  row(box(0.035, 0.035, 1), paint('color = mix(sunTop, vec3(1.0), 0.5) * (0.9 + 1.6 * boost) * smoothstep(12.0, 45.0, far);', { add: true, vertex: 'p.z += position.z * 16.0 * boost; place = p.xyz;' }), 9, 1, (n, _, to) => {
    const turn = 2 * Math.PI * roll(n, 13)
    const out = 10 + 16 * roll(n, 14)
    to.position.set(Math.cos(turn) * out * 1.4, 2 + Math.abs(Math.sin(turn)) * out, 0)
    to.scale.z = 5
  })

  const one = new THREE.Object3D()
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
        color = sky * 0.3 + neon * (0.08 + 0.2 * band * step(0.5, abs(facing.z)) + 0.22 * beat * exp(-edge * 5.0));
        shine += mix(neon, vec3(1.0), hot) * line * 2.8;
        // Passed, it's gone before it comes over the camera, where it would be one great flash.
        alpha = 1.0 - smoothstep(-0.5, 3.2, place.z);
        shine *= alpha;`, { fades: true }),
      MOST,
    ),
  )
  blocks.frustumCulled = false
  // The ramps: a wedge, with edges of light and arrows up it.
  const wedge = box(RAMP.width, RAMP.height, RAMP.length, 0, RAMP.height / 2)
  const corners = wedge.attributes.position!
  for (let i = 0; i < corners.count; i++) if (corners.getZ(i) > 0 && corners.getY(i) > 0) corners.setY(i, 0.03)
  wedge.computeVertexNormals()
  const ramps = keep(
    new THREE.InstancedMesh(
      keep(wedge),
      paint(/* glsl */ `
        float top = step(0.5, facing.y);
        vec2 on = vec2(part.x, ${(RAMP.length / 2).toFixed(2)} - part.z);
        float edge = max(min(${(RAMP.width / 2).toFixed(2)} - abs(on.x), min(on.y, ${RAMP.length.toFixed(2)} - on.y)), 0.0);
        float rim = 1.0 - smoothstep(0.07, 0.08 + fwidth(edge), edge);
        float bands = (on.y - (1.0 - abs(on.x)) * 0.7) / 1.3;
        float arrow = smoothstep(0.5, 0.5 + max(fwidth(bands), 0.04), abs(fract(bands) - 0.5) * 2.0) * step(abs(on.x), 0.95);
        color = sky * 0.3 + neon * 0.12;
        shine = (mix(neon, vec3(1.0), hot) * rim * 2.8 + mix(second, vec3(1.0), 0.3) * arrow * (0.45 + 0.8 * at.y) * 1.3 * (1.0 - rim)) * top;
        alpha = 1.0 - smoothstep(0.5, 4.2, place.z);
        shine *= alpha;`, { fades: true }),
      4,
    ),
  )
  ramps.frustumCulled = false
  scene.add(ramps)
  /** Things seldom there, a few at once at most. */
  const few = (geometry: THREE.BufferGeometry, material: THREE.Material, most: number) => {
    const mesh = keep(new THREE.InstancedMesh(keep(geometry), material, most))
    mesh.frustumCulled = false
    scene.add(mesh)
    return mesh
  }
  const passed = 'alpha *= 1.0 - smoothstep(-0.5, 3.2, place.z); shine *= alpha;'
  // Slower cars, dark, with red lights: a body, its cabin (narrower to its roof), wheels.
  const part = (geometry: THREE.BufferGeometry, light: number, glass = 0) => {
    const count = geometry.attributes.position!.count
    return geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).map((_, i) => (i % 3 === 0 ? light : i % 3 === 1 ? glass : 0)), 3))
  }
  const cabin = box(1.6, 0.52, 2.5, 0, 1.18, 0.15)
  const roof = cabin.attributes.position!
  for (let i = 0; i < roof.count; i++) if (roof.getY(i) > 1.2) roof.setXYZ(i, roof.getX(i) * 0.8, roof.getY(i), 0.25 + (roof.getZ(i) - 0.15) * 0.58)
  cabin.computeVertexNormals()
  const end = TRAFFIC.length / 2
  const others = few(
    merged([
      part(box(TRAFFIC.width, 0.56, TRAFFIC.length, 0, 0.64), 0),
      part(cabin, 0, 1),
      ...[-1, 1].flatMap((side) => [part(box(0.52, 0.13, 0.06, side * 0.6, 0.74, end + 0.02), 1), ...[-1, 1].map((way) => part(box(0.24, 0.62, 0.62, side * 0.82, 0.31, way * 1.4), 0))]),
      part(box(0.9, 0.035, 0.05, 0, 0.74, end + 0.02), 0.6),
    ]),
    paint(/* glsl */ `
      color = mix(sky * 0.16 + haze * 0.05 * max(0.0, facing.y), vec3(0.008), tint.g * 0.8);
      color += neon * 0.16 * abs(facing.x) * smoothstep(0.35, 0.95, part.y) * (0.4 + beat * 0.5) * (1.0 - tint.g) + sunLow * 0.05 * max(0.0, facing.y) + vec3(0.3, 0.01, 0.01) * max(0.0, facing.z) * exp(-abs(part.y - 0.74) * 5.0);
      shine = vec3(1.0, 0.05, 0.03) * 3.2 * tint.r;
      alpha = 1.0 - smoothstep(0.8, 3.8, place.z); shine *= alpha;`, { fades: true, tinted: true, steady: true }),
    12,
  )
  // Doors of light from both sides, each as wide as it's drawn out.
  const slabs = few(
    box(1, DOORS.height, 0.5, 0, DOORS.height / 2),
    paint(/* glsl */ `
      float top = ${DOORS.height.toFixed(2)} - part.y;
      float side_ = min(at.x, 1.0 - at.x) * length(dFdx(part.xy) + dFdy(part.xy)) / max(fwidth(at.x), 1e-5);
      float edge = max(min(min(top, part.y), side_), 0.0);
      float line = 1.0 - smoothstep(0.06, 0.07 + fwidth(top), edge);
      float band = smoothstep(0.45, 0.55, abs(fract((place.x * sign(place.x + 0.001) + part.y) / 1.3) - 0.5) * 2.0);
      color = sky * 0.3 + neon * (0.06 + 0.24 * band * abs(facing.z));
      shine = mix(neon, vec3(1.0), hot) * line * 2.8;
      ${passed}`, { fades: true }),
    4,
  )
  // A pane of glass over the whole road, and its pieces.
  const PANE = 4.4
  const pane = paint(/* glsl */ `
    float edge = min(min(at.x, 1.0 - at.x) * ${(2 * EDGE).toFixed(2)}, min(at.y, 1.0 - at.y) * ${PANE.toFixed(1)});
    vec2 cell = abs(fract(vec2(at.x * 6.0, at.y * 2.0) + 0.5) - 0.5) / fwidth(vec2(at.x * 6.0, at.y * 2.0));
    float line = max(1.0 - smoothstep(0.07, 0.09 + fwidth(edge), edge), (1.0 - smoothstep(0.6, 1.6, min(cell.x, cell.y))) * 0.45);
    float sheen = smoothstep(0.35, 0.5, fract(at.x * 1.6 + at.y * 0.7)) * (1.0 - smoothstep(0.5, 0.75, fract(at.x * 1.6 + at.y * 0.7)));
    color = mix(second, vec3(1.0), 0.3) * (0.35 + 0.65 * sheen);
    shine = mix(neon, vec3(1.0), hot) * line * 2.8;
    alpha = max(line, 0.22 + 0.3 * sheen); shine *= alpha;`, { fades: true })
  pane.depthWrite = false
  const panes = few(new THREE.PlaneGeometry(2 * EDGE, PANE).translate(0, PANE / 2, 0), pane, 2)
  const triangle = new THREE.BufferGeometry()
  triangle.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.4, 0, 0.6, -0.2, 0, -0.1, 0.6, 0], 3))
  triangle.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  triangle.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2))
  const shards = few(triangle, paint('float edge = min(min(at.x, at.y), 1.0 - at.x - at.y); color = mix(neon, vec3(1.0), 0.4) * (0.28 + 1.5 * (1.0 - smoothstep(0.03, 0.09, edge)));', { add: true }), tv ? 60 : 150)
  // Arrows on the road, in each lane, which run ahead.
  const arrows = few(new THREE.PlaneGeometry(2 * EDGE - 1.2, 16, 1, 8).rotateX(-Math.PI / 2).translate(0, 0.04, 0), paint(/* glsl */ `
    float side_ = abs(fract(part.x / ${LANE.toFixed(1)} + 0.5) - 0.5) * ${LANE.toFixed(1)};
    float bands = (part.z + side_ * 1.1) / 2.6 + along / 9.0;
    float arrow = smoothstep(0.42, 0.42 + max(0.06, fwidth(bands)), abs(fract(bands) - 0.5)) * 2.0 + smoothstep(0.55, 0.6, abs(fract(bands) - 0.5) * 2.0);
    color = mix(second, vec3(1.0), 0.35) * min(arrow, 1.0) * (1.0 - smoothstep(1.05, 1.15, side_)) * 1.3 * (0.5 + 0.5 * beat) * smoothstep(0.0, 0.15, at.y) * smoothstep(0.0, 0.1, 1.0 - at.y);`, { add: true }), 2)
  // A tunnel's rings: at each drum, others light up.
  const rings = few(new THREE.TorusGeometry(EDGE + 4.4, 0.07, 5, 30, Math.PI), paint(/* glsl */ `
    float turn = mod(tint_ + step_, 4.0);
    float on = 1.0 - min(1.0, min(turn, 4.0 - turn));
    color = mix(mix(neon, second, step(0.5, mod(tint_, 2.0))), vec3(1.0), 0.2 + 0.4 * on) * (0.35 + 2.2 * on + glow) * smoothstep(3.0, 14.0, far);`.replaceAll('tint_', 'floor(part.z + 0.5)'), { add: true, vertex: 'part.z = instanceMatrix[2].x;' }), 40)
  /** What's put among them at a frame. */
  const all = [blocks, ramps, others, slabs, panes, shards, arrows, rings]
  const tally = new Map<THREE.InstancedMesh, number>()
  const put = (mesh: THREE.InstancedMesh) => {
    const n = tally.get(mesh) ?? 0
    if (n >= mesh.instanceMatrix.count) return
    one.updateMatrix()
    mesh.setMatrixAt(n, one.matrix)
    tally.set(mesh, n + 1)
  }
  // Water thrown up from the wheels: a sheet on each side, and drops.
  const sheet = new THREE.PlaneGeometry(1, 1, 12, 5)
  const both = merged([-1, 1].map((side) => {
    const one = sheet.clone()
    const points = one.attributes.position!
    for (let i = 0; i < points.count; i++) points.setXYZ(i, side, points.getY(i) + 0.5, points.getX(i) + 0.5)
    return one
  }))
  sheet.dispose()
  const water = new THREE.Mesh(keep(both), paint(/* glsl */ `
    // Torn into threads which fly up and back; thick by the wheel, thin at its rim.
    float torn = texture2D(uneven, vec2(at.x * 0.9 - splash * 0.5, at.y * 0.22 + splash * 0.2)).r * 0.65 + texture2D(uneven, vec2(at.x * 2.7 - splash, at.y * 0.5 + splash * 0.5)).r * 0.35;
    float thin = 0.28 + 0.26 * at.y + splash * 0.35;
    float body_ = smoothstep(thin, thin + 0.22, torn + 0.1 * (1.0 - at.y)) * (0.5 + 0.5 * (1.0 - at.y)) * smoothstep(1.0, 0.7, at.y) * smoothstep(0.0, 0.25, at.y) * 2.2;
    color = (mix(neon, vec3(1.0), 0.45) * 0.9 + second * 0.5) * body_ * (1.0 - smoothstep(0.35, 0.85, splash)) * smoothstep(0.0, 0.3, at.x) * (1.0 - smoothstep(0.55, 1.0, at.x)) * smoothstep(1.5, 4.0, far);`, {
    add: true,
    vertex: `
      float reach = (1.0 - exp(-splash * 9.0));
      p = vec4(wet + position.x * (0.9 + reach * (0.3 + 2.2 * position.y * position.y + 0.8 * position.z)), position.y * 2.5 * reach * exp(-splash * 1.8) * (0.35 + 0.65 * sin(3.1416 * (0.1 + position.z * 0.85))), -2.2 + position.z * (3.4 + 9.0 * min(splash, 0.4)), 1.0);
      place = p.xyz;`,
  }))
  water.frustumCulled = false
  scene.add(water)
  // The sparks from under the car as it hits the road, each a streak along its way.
  const sparks = keep(new THREE.InstancedMesh(keep(new THREE.BoxGeometry(1, 1, 1)), paint('shine = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.85, 0.6), at.x) * 3.4;', { steady: true }), tv ? 50 : 130))
  sparks.frustumCulled = false
  scene.add(sparks)
  const drops = few(new THREE.BoxGeometry(1, 1, 1), paint('shine = mix(neon, vec3(1.0), 0.55) * 1.1;', { steady: true }), tv ? 40 : 120)
  const blockGlow = keep(new THREE.InstancedMesh(keep(card()), halo('neon * 0.5 * smoothstep(10.0, 24.0, far)'), MOST))
  blockGlow.frustumCulled = false
  scene.add(blocks)
  if (tv) scene.add(blockGlow)

  // The car, in the album's light: a small room of it to reflect.
  const body = new THREE.Group()
  /** The tail lights' glow in the fog, red to its middle. */
  const redLight = halo('vec3(1.0, 0.03, 0.02)', 'color * soft * soft * 0.16 + vec3(1.0, 0.05, 0.03) * pow(soft, 5.0) * 0.4')
  const lights = [-1, 1].map((side) => {
    const light = new THREE.Mesh(blockGlow.geometry, redLight)
    light.position.set(side * 0.46, 0.78, CAR.length / 2 + 0.05)
    light.scale.set(2.6, 2.6, 1)
    light.frustumCulled = false
    // Over the road too: it would cut it in a straight line.
    ;(light.material as THREE.ShaderMaterial).depthTest = false
    return light
  })
  const whole = new THREE.Group()
  // Flames from the exhausts as it's sped up.
  const flame = keep(new THREE.ConeGeometry(0.1, 1, 10, 4, true).rotateX(Math.PI / 2).translate(0, 0, 0.5))
  const fire = paint('color = mix(vec3(0.35, 0.5, 1.0), vec3(1.0, 0.42, 0.08), smoothstep(0.1, 0.45, at.y)) * (1.0 - at.y) * (2.6 - 1.4 * at.y) + vec3(1.0) * pow(1.0 - at.y, 6.0);', { add: true })
  const flames = [-1, 1].map((side) => {
    const one = new THREE.Mesh(flame, fire)
    one.position.set(side * 0.44, 0.43, CAR.length / 2 - 0.12)
    one.frustumCulled = false
    return one
  })
  /** What leaves the road with it. */
  const flying = new THREE.Group()
  flying.add(body, ...lights, ...flames)
  whole.add(flying)
  scene.add(whole)
  const fromSun = new THREE.DirectionalLight(0xffffff, 1.1)
  fromSun.position.set(6, 5, -7)
  const fromBehind = new THREE.DirectionalLight(0xffffff, 0.6)
  fromBehind.position.set(-3, 6, 8)
  // The road's lines of light.
  const [fromLeft, fromRight] = [-1, 1].map((side) => {
    const line = new THREE.DirectionalLight(0xffffff, 1)
    line.position.set(side * 8, 1.6, 2)
    return line
  }) as [THREE.DirectionalLight, THREE.DirectionalLight]
  const around = new THREE.HemisphereLight(0xffffff, 0x000000, 0.8)
  scene.environmentIntensity = 0.22
  scene.add(fromSun, fromBehind, fromLeft, fromRight, around)
  const reflections = keep(new THREE.PMREMGenerator(renderer))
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

  void loadCity().then(({ street, skyline, picture }) => {
    if (ended) return [...street, ...skyline, picture].forEach((each) => each?.dispose())
    if (picture) shared.city.value = keep(picture)
    line(street, 2, 6)
    line(skyline, 9, 40)
    if (last) draw({ ...last, dt: 0 })
  })

  const wanted = new Map<THREE.Color, THREE.Color>()
  const light = () => {
    fromSun.color.copy(shared.sunTop.value)
    fromBehind.color.copy(shared.second.value)
    fromLeft.color.copy(shared.neon.value)
    fromRight.color.copy(shared.neon.value)
    around.color.copy(shared.haze.value).lerp(new THREE.Color(1, 1, 1), 0.3)
    around.groundColor.copy(shared.sky.value)
  }
  // What the car's paint reflects: white light, made once; the lamps above give it the album's colours, which can then change at every frame.
  room.background = new THREE.Color(0.02, 0.02, 0.025)
  ahead.setScalar(1)
  left.setScalar(2)
  right.setScalar(2)
  over.setScalar(1)
  behind.setScalar(0.8)
  const reflected = keep(reflections.fromScene(room, 0.03))
  scene.environment = reflected.texture

  let last: DriveFrame | null = null
  let [lean, turn, turning, sway, braking, rise] = [0, 0, 0, 0, 0, 0]
  /** How long the car has been scraping the road, ago it broke a glass, and drove into water (s): what flies goes on after the song has stopped. */
  let [scraped, broke, splashed] = [Infinity, Infinity, Infinity]
  const [SMASH, SPLASH] = [1.2, 0.9]
  /** Where the car broke the glass. */
  let hole = 0
  let boosting = 0
  const SCRAPE = 1.15
  /** The sparks `since` seconds after the car hit the road (or, `wide`, the drops after it drove into water): they fly off under it for half a second, slow down in the air, fall and bounce. */
  const spray = (mesh: THREE.InstancedMesh, since: number, x: number, across: number, wide = 0) => {
    let count = 0
    for (let i = 0; since < SCRAPE && i < mesh.instanceMatrix.count; i++) {
      const born = (wide ? 0.12 : 0.5) * roll(i, 30) ** 2.4
      const [age, life] = [since - born, 0.22 + 0.42 * roll(i, 31)]
      if (age < 0 || age > life) continue
      // From one of the two beams under it.
      const beam = i % 2 ? 1 : -1
      const [vx, vy, vz] = [beam * (0.4 + wide + (3.6 + wide) * roll(i, 32) ** 2), 0.8 + wide + 4.6 * roll(i, 33) ** 2, 4 + 11 * roll(i, 34)]
      const slowed = Math.exp(-3 * age)
      const fall = vy * age - 8 * age * age
      const z = (wide ? -1.6 : 0.6) + 1.9 * roll(i, 35) + (vz * (1 - slowed)) / 3
      one.position.set(x - across * age + beam * (wide ? 0.95 : 0.55) + vx * age, 0.05 + (fall > 0 ? fall : 0.3 * Math.abs(Math.sin(9 * fall)) * (1 - age / life)), z)
      const speed = Math.hypot(vx, vz * slowed, vy - 16 * age)
      one.lookAt(one.position.x + vx, one.position.y + (fall > 0 ? vy - 16 * age : 0), z + vz * slowed)
      const left = (1 - age / life) * Math.min(1, Math.max(0, (EYE.behind - 0.9 - z) / 1.2))
      one.scale.set(0.022 * left + 0.004, 0.022 * left + 0.004, (wide ? 0.022 : 0.045) * speed * left)
      one.updateMatrix()
      mesh.setMatrixAt(count++, one.matrix)
    }
    one.rotation.set(0, 0, 0)
    // As for the blocks.
    if (!count) {
      one.position.set(0, 0, 0)
      one.scale.setScalar(0)
      one.updateMatrix()
      mesh.setMatrixAt(count++, one.matrix)
    }
    mesh.count = count
    mesh.instanceMatrix.needsUpdate = true
  }
  /** The glass's pieces `since` seconds after the car went through it: out from the hole, past the camera. */
  const smash = (since: number) => {
    for (let i = 0; since < SMASH && i < shards.instanceMatrix.count; i++) {
      const [x, y] = [(2 * roll(i, 40) - 1) * EDGE, PANE * roll(i, 41)]
      const [dx, dy] = [x - hole, y - 0.9]
      const from = Math.hypot(dx, dy)
      // Those by the hole go first, and the fastest.
      const age = since - from * 0.012
      const push = 7 / (0.8 + from * 0.5)
      const z = -CAR.length / 2 + (5 + 16 * roll(i, 42)) * Math.max(0, age) * (0.5 + since)
      if (z > EYE.behind) continue
      const thrown = Math.max(0, age)
      const height = y + (dy / from) * push * 0.6 * thrown + 1.2 * thrown - 5 * thrown * thrown
      if (height < 0) continue
      one.position.set(x + (dx / from) * push * thrown, height, z)
      one.rotation.set(9 * thrown * roll(i, 43), 9 * thrown * roll(i, 44), 6.3 * roll(i, 45) + 5 * thrown)
      one.scale.setScalar((0.25 + 0.75 * roll(i, 46) ** 2) * Math.min(1, 2.5 * (1 - since / SMASH)) * Math.min(1, Math.max(0, (EYE.behind - 1.4 - z) / 1.5)))
      put(shards)
    }
    one.rotation.set(0, 0, 0)
  }
  /** The blocks there, each as high as it has risen (0 to 1): one that comes near, or goes as the song is sought, does so gently. */
  const standing = new Map<string, { block: Block; up: number; there: boolean; where: number; open: number }>()
  /** The picture's points against the screen's: fewer where most frames come late. */
  let quality = 1
  const late = { frames: 0, count: 0 }
  let spot: Parameters<DriveScene['place']>[0] | undefined
  const keepUp = (dt: number) => {
    late.frames++
    if (late.frames > 0 && dt > (tv ? 0.045 : 0.021)) late.count++
    if (late.frames < 120) return
    const slow = late.count > 70
    late.frames = late.count = 0
    // Twice at most, and well apart: each change is a hitch of its own.
    if (!slow || quality < 0.6) return
    quality *= 0.75
    late.frames = -180
    if (spot) size(spot)
  }
  function draw(frame: DriveFrame): boolean {
    if (frame.dt) keepUp(frame.dt)

    const { distance, speed, x, across, up, nose, glow, dt, time } = frame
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
      if (done) wanted.clear()
    }
    let heading = 0
    for (const [list, waves] of [[shared.waves.value, BENDS], [shared.hills.value, HILLS]] as const)
      waves.forEach(({ by, of }, i) => {
        list[i]!.z = (distance * of) % (2 * Math.PI)
        if (waves === BENDS) heading += by * of * Math.cos(distance * of)
      })
    shared.along.value = distance % 1200
    shared.glow.value = glow
    fromLeft.intensity = fromRight.intensity = 0.5 + 1.6 * glow
    shared.car.value = x
    shared.swift.value = dt ? speed / 60 : 0
    // Far off, the world turns the other way.
    sun.value.x = 0.5 - 0.3 * heading
    for (const move of rows) move(distance)
    for (const each of standing.values()) each.there = false
    for (const block of frame.blocks) {
      const key = `${block.distance} ${block.lane} ${block.kind}`
      const known = standing.get(key) ?? { block, up: dt && block.distance - distance < 170 ? 0 : 1, there: true, where: 0, open: 0 }
      standing.set(key, known)
      known.there = true
      // Kept for when it's no longer on the road: the song may be elsewhere.
      known.where = blockAt(block, time)
      if (block.kind === 'doors') known.open = doorsAt(block, time)
    }
    tally.clear()
    /** One of the clocks: its own, set again when the song says so. */
    const going = (since: number, said: number, long: number) => {
      const now = Math.min(since + dt, said)
      return now < long ? now : Infinity
    }
    scraped = going(scraped, frame.landed, SCRAPE)
    if (frame.broke <= broke) hole = x
    broke = going(broke, frame.broke, SMASH)
    shared.wet.value = x
    splashed = going(splashed, frame.splashed, SPLASH)
    shared.splash.value = Math.min(splashed, 9)
    water.scale.setScalar(splashed < SPLASH ? 1 : 0)
    smash(broke)
    let changing = wanted.size > 0 || Math.min(scraped, broke, splashed) < Infinity
    let deep = 0
    for (const pool of shared.pools.value) pool.z = 0
    for (const [key, each] of standing) {
      const { block } = each
      const z = distance - each.where
      each.up = Math.min(1, Math.max(0, each.up + (dt || 1) * (each.there ? 2.2 : -3.5)))
      if ((!each.there && !each.up) || z > 26 || z < -2 * FAR) {
        if (!each.there) standing.delete(key)
        continue
      }
      if (each.up < 1) changing = true
      if (z < -FAR) continue
      const risen = Math.max(0.001, each.up * each.up * (3 - 2 * each.up))
      if (block.kind === 'pool') {
        if (z < -90) continue
        const pool = shared.pools.value[deep++ % 2]!
        pool.set(block.x!, z, 1.7 * risen)
        continue
      }
      one.position.set(block.lane * LANE, 0, z)
      one.scale.set(1, risen, 1)
      if (!block.kind) {
        put(blocks)
        one.position.y = 0.6
        one.scale.setScalar(5 * each.up)
        one.updateMatrix()
        if (tally.get(blocks)! <= MOST) blockGlow.setMatrixAt(tally.get(blocks)! - 1, one.matrix)
      } else if (block.kind === 'glass') {
        if (!each.there || time < block.at!) put(panes)
      } else if (block.kind === 'ring') {
        // Which one it is goes with it, where the shader can read it: a turn that changes nothing to a ring.
        one.scale.setScalar(risen)
        one.updateMatrix()
        one.matrix.elements[8] = block.n!
        const n = tally.get(rings) ?? 0
        if (n < rings.instanceMatrix.count) {
          rings.setMatrixAt(n, one.matrix)
          tally.set(rings, n + 1)
        }
      } else if (block.kind === 'doors')
        for (const side of [-1, 1]) {
          const [from, to] = [block.x! + (side * each.open) / 2, side * (EDGE + 0.5)]
          if ((to - from) * side < 0.05) continue
          one.position.x = (from + to) / 2
          one.scale.x = Math.abs(to - from)
          put(slabs)
        }
      else put(block.kind === 'ramp' ? ramps : block.kind === 'car' ? others : arrows)
    }
    for (const mesh of all) {
      // One of no size: its drawing is made ready with the rest, not in the middle of the song.
      if (!tally.get(mesh)) {
        one.position.set(0, 0, 0)
        one.scale.setScalar(0)
        put(mesh)
      }
      mesh.count = tally.get(mesh)!
      mesh.instanceMatrix.needsUpdate = true
    }
    blockGlow.count = blocks.count
    blockGlow.instanceMatrix.needsUpdate = true
    one.scale.setScalar(1)

    spray(sparks, scraped, x, across)
    spray(drops, splashed, x, across, 2.2)
    shared.scrape.value = scraped < SCRAPE ? Math.min(1, scraped / 0.04) * Math.exp(-scraped / 0.28) : 0
    shared.lift.value = up
    shared.step_.value += (frame.step - shared.step_.value) * (dt && Math.abs(frame.step - shared.step_.value) < 3 ? 1 - Math.exp(-dt / 0.05) : 1)
    boosting += (frame.boost - boosting) * (dt ? 1 - Math.exp(-dt / 0.08) : 1)
    shared.boost.value = boosting
    flames.forEach((each, i) => each.scale.set(Math.min(1, boosting * 2), Math.min(1, boosting * 2), Math.max(0.001, boosting * (0.75 + 0.35 * roll(Math.floor(distance / 1.7), 50 + i)))))

    // The car turns in as it goes across, and its body leans the other way, a little late. Quick, it drifts: its tail slides out, and swings back past the middle as it ends.
    const quick = Math.min(1, Math.max(0, (speed - 34) / 30))
    const slide = -Math.max(-0.2, Math.min(0.2, across / Math.max(speed, 4))) * 0.9 - across * 0.03 * quick
    // In small steps: a spring as stiff as this one would throw it about after a late frame.
    if (!dt) [turn, turning] = [slide, 0]
    for (let left = dt; left > 0; left -= 0.008) {
      const step = Math.min(left, 0.008)
      turning += ((slide - turn) * 260 - turning * (32 - 16 * quick)) * step
      turn += turning * step
    }
    lean += (across * (0.0085 + 0.004 * quick) - lean) * (dt ? 1 - Math.exp(-dt / 0.13) : 1)
    sway += (x - sway) * (dt ? 1 - Math.exp(-dt / 0.28) : 1)
    whole.position.x = x
    whole.rotation.y = turn
    flying.position.y = up
    flying.rotation.x = nose
    body.rotation.z = lean
    // Its springs give as it strikes the road: it scrapes it.
    body.position.y = -0.1 * (scraped < SCRAPE ? Math.exp(-scraped / 0.2) : 0) + 0.012 * Math.sin(distance * 0.9) * Math.sin(distance * 0.23)
    loaded?.roll(distance)
    if (loaded) loaded.brakes.emissiveIntensity = 4 + 1 * glow + 4 * braking
    // Behind the car, and it stays nearer to the road's middle than the car goes.
    // It goes up with it too, less and later: its underside shows.
    const since = Math.min(scraped, SCRAPE)
    const jolt = 0.2 * Math.exp(-since / 0.13) + (broke < SMASH ? 0.1 * Math.exp(-broke / 0.12) : 0)
    rise += (up * 0.4 - rise) * (dt ? 1 - Math.exp(-dt / 0.16) : 1)
    camera.position.set(sway * 0.62, EYE.up + rise - jolt * Math.cos(30 * since), EYE.behind)
    camera.rotation.set(-0.045, 0, -lean * 0.25 + jolt * 0.06 * Math.sin(41 * since))
    // Sped up, everything seems to be drawn out.
    if (camera.fov !== wide_ * (1 + 0.14 * boosting)) {
      camera.fov = wide_ * (1 + 0.14 * boosting)
      camera.updateProjectionMatrix()
    }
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
      for (const each of [fromSun, fromBehind, fromLeft, fromRight]) each.position.y = way * Math.abs(each.position.y)
    }
    upside(-1)
    renderer.setRenderTarget(mirrored)
    renderer.render(scene, camera)
    upside(1)
    renderer.setRenderTarget(lens.picture)
    renderer.render(scene, camera)
    closeUp()
    // Sharp on the car, up there too.
    lens.show((up - rise) / (2 * Math.tan((camera.fov * Math.PI) / 360) * EYE.behind))
    return changing
  }

  /** Draws what's around the car as fine as the screen. */
  let wide_ = 50
  const middle = new THREE.Vector3()
  function closeUp() {
    if (!lens || !camera.view) return
    const [wide, high] = [canvas.width, canvas.height]
    const { width, height } = lens.close
    middle.set(0, 0.62, 0.9).applyMatrix4(flying.matrixWorld).project(camera)
    // On whole points of the screen: it would shimmer.
    const [left, low] = [Math.round(((middle.x + 1) / 2) * wide - width / 2), Math.round(((middle.y + 1) / 2) * high - height / 2)]
    lens.area.set(left / wide, low / high, width / wide, height / high)
    const { offsetX, offsetY, fullWidth, fullHeight } = camera.view
    const point = fullWidth / wide
    const whole_ = shared.screen.value.clone()
    shared.screen.value.set(1 / wide, 1 / high, left / wide, low / high)
    camera.setViewOffset(fullWidth, fullHeight, offsetX + left * point, offsetY + (high - low - height) * point, width * point, height * point)
    renderer.setRenderTarget(lens.close)
    renderer.render(scene, camera)
    camera.setViewOffset(fullWidth, fullHeight, offsetX, offsetY, fullWidth, fullHeight)
    shared.screen.value.copy(whole_)
  }

  function size({ width, height, x, y, square }: Parameters<DriveScene['place']>[0]) {
    // The canvas finer than what's drawn for it. A TV draws straight on it.
    const points = Math.min(tv ? 1280 / width : 1.5, devicePixelRatio, Math.sqrt(MOST_POINTS / (width * height))) * quality
    const ratio = lens ? Math.min(devicePixelRatio, 2, Math.sqrt(FINEST / (width * height))) : points
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio)
    renderer.setSize(width, height, false)
    const [across, down] = [Math.round(width * points), Math.round(height * points)]
    shared.screen.value.set(1 / across, 1 / down, 0, 0)
    lens?.close.setSize(Math.round(square * 1.1 * ratio), Math.round(square * 0.66 * ratio))
    mirrored?.setSize(Math.round(across / 2.5), Math.round(down / 2.5))
    // The car is a little under the square's middle.
    lens?.size(across, down, 1 - (y + square * 0.16) / height)
    camera.aspect = width / height
    // The road is as large in the square whatever the screen's shape, and goes away a little over its middle.
    wide_ = camera.fov = (2 * Math.atan(height / 2 / (square * 1.12)) * 180) / Math.PI
    camera.setViewOffset(width, height, width / 2 - x, height / 2 - (y - square * 0.06), width, height)
  }

  return {
    place(to) {
      spot = to
      size(to)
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
      for (const thing of gone.reverse()) thing.dispose()
      renderer.forceContextLoss()
    },
  }
}
