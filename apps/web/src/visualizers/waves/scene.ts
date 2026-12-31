import { FLIGHT, flightAt, TRAIL, TRAIL_STEP, type WaveColors, type Waves } from '@lithium/core'

/** Where the plane is and how it's held, for the sea and the sky alike. */
const CAMERA = `uniform vec4 eye; // aside, up, turned, leaning
uniform float pitch;
const float LENS = 1.55, BACK = 22.0;`
/** The sea is this many nets of dots, each twice as wide, as long and as loose as the one before it: about as dense on the screen near and far. */
const NETS = 5
const SEA = `#version 300 es
precision highp float;
uniform vec2 net; // its columns and rows
uniform float first, loose, flown; // the net's first row's distance, how far apart its dots are, how far we are
uniform float order, aspect, high, sharp, time, part, level, middle, treble;
uniform float trail[${TRAIL}], light[${TRAIL}];
uniform vec3 near, crest, far;
${CAMERA}
out vec4 color;
out float blur;
float ridge(float ago) {
  float at = clamp(ago, 0.0, ${(TRAIL - 2).toFixed(1)});
  int i = int(at);
  float t = at - float(i);
  return mix(trail[i], trail[i + 1], t * t * (3.0 - 2.0 * t));
}
float chance(vec2 of) { return fract(sin(dot(of, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  // Every dot has its place on the water, by its column and row in the whole sea: we pass over it.
  float row = floor((flown + first) / loose) + float(gl_VertexID / int(net.x)) + 1.0;
  float there = row * loose, z = there - flown;
  float column = floor((eye.x + eye.z * z) / loose) + float(gl_VertexID % int(net.x)) - floor(net.x * 0.5);
  float x = column * loose;

  // The swell, as high as the voices and instruments; long hills far away, so that the horizon is never a straight line.
  float swell = 0.17 * sin(0.8 * x + 0.55 * time) * sin(0.62 * there - 0.5 * time) + 0.13 * sin(0.45 * x - 0.9 * there + 0.8 * time) + 0.06 * sin(1.7 * x + 1.1 * there - 0.9 * time);
  swell *= 0.75 + 0.9 * middle + 0.3 * level;
  swell += 0.02 * z * (sin(0.21 * x + 0.16 * time) + 0.6 * sin(0.47 * x - 0.12 * there - 0.21 * time));
  // The treble: ripples.
  swell += 0.11 * treble * sin(5.3 * x + 2.1 * there + 3.1 * time) * sin(4.7 * there - 1.9 * x - 2.3 * time) * smoothstep(12.0, 3.0, z);
  // The bass: ridges from under us to the horizon, bent so that they are never straight bars.
  float bend = 1.1 * sin(0.42 * x + 0.21 * time) + 0.5 * sin(0.93 * x - 0.33 * time);
  float ago = (z + bend + 0.6) / 7.2 / ${TRAIL_STEP.toFixed(3)} - part;
  float drum = (0.2 * ridge(ago - 1.2) + 0.6 * ridge(ago) + 0.2 * ridge(ago + 1.2)) * (0.72 + 0.28 * sin(0.7 * x + 0.4 * time + 1.0)) * smoothstep(${TRAIL}.0, ${TRAIL - 14}.0, ago);
  // Lower right under us, or it would pass over the plane.
  float y = swell + drum * mix(0.4, 1.0, smoothstep(1.0, 4.0, z));

  // The snare: a thin wave of light, faster than the ridges and bent the other way, so that it runs across them.
  float since = clamp((z - 0.8 * bend + 0.4) / 11.0 / ${TRAIL_STEP.toFixed(3)} - part, 0.0, ${(TRAIL - 2).toFixed(1)});
  float shine = mix(light[int(since)], light[int(since) + 1], smoothstep(0.0, 1.0, fract(since))) * smoothstep(20.0, 11.0, z);
  shine *= shine;
  y += 0.16 * shine;

  vec2 seen = vec2((x - eye.x - eye.z * z) * LENS / z, pitch + (y - eye.y) * LENS / z);
  float c = cos(eye.w), s = sin(eye.w);
  seen = vec2(c * seen.x - s * seen.y, s * seen.x + c * seen.y);
  gl_Position = vec4(seen.x / aspect, seen.y, 0.0, 1.0);
  // Blurred by distance, as through a lens: sharp a little ahead, ever softer to the horizon, and right under us.
  float close = smoothstep(3.6, 1.3, z), soft = max(smoothstep(7.0, 22.0, z), close);
  blur = min(1.0, 2.0 * soft);
  // The snare's wave is of bigger dots.
  float grain = (1.35 + 1.6 / z) * (1.0 + 1.9 * shine), size = grain + (0.02 + 0.022 * close) * high * soft;
  // Going away, or blurred, one dot in four stays and the others fade, before the next, looser net begins.
  vec2 fourth = mod(vec2(column, row), 4.0);
  float lasts = fourth == vec2(0.0) ? 2.0 : mod(fourth, 2.0) == vec2(0.0) ? 1.0 : 0.0;
  float share = clamp(lasts + 1.0 - log2(z / first) - soft, 0.0, 1.0);
  if (share <= 0.0 || z < first || z >= 2.0 * first) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  // Some catch the light, more with the treble: what shows best how fast we go.
  float glint = step(0.985, chance(vec2(column, row) * exp2(order))) * (1.2 + 5.0 * treble) * smoothstep(14.0, 5.0, z) * (1.0 - 0.5 * close);
  gl_PointSize = size * sharp;
  vec3 tint = z < 8.5 ? mix(near, crest, smoothstep(1.2, 8.0, z)) : mix(crest, far, smoothstep(9.0, 18.0, z));
  float bright = (0.5 + 0.5 * level + 0.9 * max(y, 0.0) + 1.1 * drum * drum + 1.3 * shine * mix(1.0, 0.45, smoothstep(3.0, 9.0, z))) * (1.0 + glint) * smoothstep(0.7, 1.2, z) * (1.0 - smoothstep(15.0, BACK, z)) * mix(1.0, 0.62, smoothstep(4.0, 12.0, z));
  color = vec4(tint, bright * share * exp2(2.0 * soft) / pow(size / grain, 1.5));
}`
const DOT = `#version 300 es
precision mediump float;
in vec4 color;
in float blur;
out vec4 paint;
void main() {
  float away = length(gl_PointCoord - 0.5) * 2.0;
  paint = vec4(color.rgb * color.a * mix(smoothstep(1.0, 0.25, away), pow(max(0.0, 1.0 - away * away), 2.5), blur), 1.0);
}`
const CORNERS = `#version 300 es
out vec2 at;
void main() {
  at = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(at, 0.0, 1.0);
}`
/** Nearly black, with the horizon's glow. A little noise: so dark, bands would show. */
const SKY = `#version 300 es
precision highp float;
in vec2 at;
uniform vec3 sky, near;
uniform float aspect;
${CAMERA}
uniform float level;
out vec4 paint;
void main() {
  float up = cos(eye.w) * at.y - sin(eye.w) * at.x * aspect - pitch + eye.y * LENS / BACK;
  vec3 light = up > 0.0 ? sky * exp(-up * 3.2) : mix(near * 0.08, sky, exp(up * 5.0));
  float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  paint = vec4(vec3(0.012, 0.012, 0.02) + light * (0.45 + 0.6 * level) + (noise - 0.5) / 255.0, 1.0);
}`

/** Darker behind the words, over the finished picture: however many dots pile up there, white is read at 4.5:1 or more. */
const VEIL = `#version 300 es
precision highp float;
in vec2 at;
uniform vec4 words; // where the names and controls are: their middle, and half their size
uniform float shade; // how much of the shade there is: none once they're hidden
out vec4 paint;
void main() {
  vec2 beside = max(abs(at - words.xy) - words.zw, 0.0) / vec2(0.45, 0.4);
  paint = vec4(vec3(mix(1.0 - 0.64 * shade, 1.0, smoothstep(0.0, 1.0, length(beside)))), 1.0);
}`

const rgb = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255)
const PARTS = ['near', 'crest', 'far', 'sky'] as const
/** Seconds the colours take to turn into the next song's. */
const TURN = 2

/** The sea of dots of "Waves" (core `waves.ts`) on `canvas`; it throws where it can't be drawn. `tv`: fewer dots, one point a pixel. */
export function wavesScene(canvas: HTMLCanvasElement, tv: boolean) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' })
  if (!gl) throw new Error('no WebGL 2')
  const program = (vertex: string, fragment: string) => {
    const made = gl.createProgram()
    for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(kind)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(made, shader)
    }
    gl.linkProgram(made)
    if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new Error(`waves: ${gl.getProgramInfoLog(made)}`)
    const places = new Map<string, WebGLUniformLocation | null>()
    return { use: () => gl.useProgram(made), at: (name: string) => (places.has(name) || places.set(name, gl.getUniformLocation(made, name)), places.get(name)!) }
  }
  const [sea, sky, veil] = [program(SEA, DOT), program(CORNERS, SKY), program(CORNERS, VEIL)]
  // Nothing comes from buffers, but a vertex array has to be there.
  gl.bindVertexArray(gl.createVertexArray())
  let sharp = 1
  let words: number[] | null = null
  let [shade, shaded] = [1, 1]
  let columns = 0
  const rows = tv ? 32 : 64
  /** How far apart the first net's dots are: a whole number of the last one's fit in `FLIGHT`. */
  const tight = FLIGHT / (896 * rows)
  let shown: number[][] | null = null
  let wanted: number[][] = []
  return {
    /** Where the names and controls are, in the canvas's own pixels: the sea is darker behind them. */
    behind(box: { left: number; top: number; width: number; height: number }) {
      const [width, height] = [canvas.width / sharp, canvas.height / sharp]
      words = [((box.left + box.width / 2) / width) * 2 - 1, 1 - ((box.top + box.height / 2) / height) * 2, box.width / width, box.height / height]
    },
    /** The names and controls are hidden, or back: the shade behind them goes, or returns, gradually unless `now`. */
    bare(on: boolean, now: boolean) {
      shaded = on ? 0 : 1
      if (now) shade = shaded
    },
    size(width: number, height: number) {
      sharp = tv ? 1 : Math.min(devicePixelRatio, 2)
      canvas.width = Math.round(width * sharp)
      canvas.height = Math.round(height * sharp)
      // As wide as is seen at the far end of a net, leaning, and a little more.
      columns = 2 * Math.ceil((1.25 * (width / height) + 0.4) / 1.55 * 2 * rows)
      gl.viewport(0, 0, canvas.width, canvas.height)
    },
    color(colors: WaveColors, now: boolean) {
      wanted = PARTS.map((part) => rgb(colors[part]))
      if (now || !shown) shown = wanted
    },
    /** Draws it, `dt` seconds after the last; whether its colours or its shade still turn. */
    draw(waves: Waves, dt: number): boolean {
      const step = 1 - Math.exp((-4 * dt) / TURN)
      shown = shown!.map((color, i) => color.map((value, c) => value + (wanted[i]![c]! - value) * step))
      shade += (shaded - shade) * (1 - Math.exp(-dt / 0.1))
      const [near, crest, far, above] = shown as [number[], number[], number[], number[]]
      const { x, y, turned, lean, nose } = flightAt(waves.flown)
      for (const each of [sky, sea]) {
        each.use()
        gl.uniform4f(each.at('eye'), x, y + 0.04 * waves.trail[1]!, turned, lean)
        gl.uniform1f(each.at('pitch'), -0.03 - nose)
        gl.uniform1f(each.at('aspect'), canvas.width / canvas.height)
      }
      gl.disable(gl.BLEND)
      sky.use()
      gl.uniform3fv(sky.at('sky'), above)
      gl.uniform3fv(sky.at('near'), near)
      gl.uniform1f(sky.at('level'), waves.level)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE)
      sea.use()
      gl.uniform2f(sea.at('net'), columns, rows + 1)
      gl.uniform1f(sea.at('flown'), waves.flown)
      gl.uniform1f(sea.at('middle'), waves.middle)
      gl.uniform1f(sea.at('treble'), waves.treble)
      gl.uniform1f(sea.at('high'), canvas.height / sharp)
      gl.uniform1f(sea.at('sharp'), sharp)
      gl.uniform1f(sea.at('time'), waves.time)
      gl.uniform1f(sea.at('part'), waves.part)
      gl.uniform1f(sea.at('level'), waves.level)
      gl.uniform1fv(sea.at('trail'), waves.trail)
      gl.uniform1fv(sea.at('light'), waves.light)
      gl.uniform3fv(sea.at('near'), near)
      gl.uniform3fv(sea.at('crest'), crest)
      gl.uniform3fv(sea.at('far'), far)
      for (let order = 0; order < NETS; order++) {
        gl.uniform1f(sea.at('order'), order)
        gl.uniform1f(sea.at('loose'), tight * 2 ** order)
        gl.uniform1f(sea.at('first'), tight * rows * 2 ** order)
        gl.drawArrays(gl.POINTS, 0, columns * (rows + 1))
      }
      if (words) {
        gl.blendFunc(gl.ZERO, gl.SRC_COLOR)
        veil.use()
        gl.uniform4fv(veil.at('words'), words)
        gl.uniform1f(veil.at('shade'), shade)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      }
      return Math.abs(shaded - shade) > 0.004 || shown.some((color, i) => color.some((value, c) => Math.abs(value - wanted[i]![c]!) > 0.004))
    },
    end: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  }
}
