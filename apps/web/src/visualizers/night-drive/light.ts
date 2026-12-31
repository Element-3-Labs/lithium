import * as THREE from 'three'

/**
 * What a camera adds to the night drive's picture: light that bleeds from whatever is bright, and a
 * tilt-shift lens, sharp on the car and soft above and under it. The scene is drawn apart, in full light; what's
 * bright in it goes through ever smaller pictures and back, each blurred on the way: a wide, soft halo for little work.
 */
const SIZES = 5
/** How the pictures are kept: brighter than white, without transparency, in half the room of four such numbers. */
export const LIGHT = { type: THREE.HalfFloatType, format: THREE.RGBFormat, internalFormat: 'R11F_G11F_B10F' } as const

const VERTEX = 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'
const DOWN = /* glsl */ `
  uniform sampler2D from; uniform vec2 dot_; uniform bool first; varying vec2 at;
  vec3 get(vec2 by) {
    vec3 c = min(texture2D(from, at + by * dot_).rgb, vec3(12.0));
    // A lone bright dot counts for less: it would twinkle as it moves.
    return first ? c / (1.0 + max(c.r, max(c.g, c.b)) * 0.35) : c;
  }
  void main() {
    vec3 c = get(vec2(0)) * 0.125;
    c += (get(vec2(-1, -1)) + get(vec2(1, -1)) + get(vec2(-1, 1)) + get(vec2(1, 1))) * 0.125;
    c += (get(vec2(-2, 0)) + get(vec2(2, 0)) + get(vec2(0, -2)) + get(vec2(0, 2))) * 0.0625;
    c += (get(vec2(-2, -2)) + get(vec2(2, -2)) + get(vec2(-2, 2)) + get(vec2(2, 2))) * 0.03125;
    if (first) { float light = max(c.r, max(c.g, c.b)); c *= smoothstep(0.42, 0.95, light); }
    gl_FragColor = vec4(c, 1.0);
  }`
const UP = /* glsl */ `
  uniform sampler2D from; uniform vec2 dot_; uniform float much; varying vec2 at;
  void main() {
    vec3 c = texture2D(from, at).rgb * 4.0;
    for (int x = -1; x <= 1; x += 2) for (int y = -1; y <= 1; y += 2) c += texture2D(from, at + vec2(x, y) * dot_).rgb;
    for (int i = -1; i <= 1; i += 2) c += 2.0 * (texture2D(from, at + vec2(i, 0) * dot_).rgb + texture2D(from, at + vec2(0, i) * dot_).rgb);
    gl_FragColor = vec4(c / 16.0 * much, 1.0);
  }`
/** The picture at half its size: a quarter of the points for the glow and the lens to read. */
const HALF = 'uniform sampler2D from; varying vec2 at; void main() { gl_FragColor = vec4(min(texture2D(from, at).rgb, vec3(12.0)), 1.0); }'
/** How much the lens blurs there, from 0 to 1. */
const BLUR = 'uniform float middle, sharp; float blurAt(float y) { return smoothstep(sharp, sharp + 0.3, abs(y - middle)); }'
/** The blurred picture, at half the size. */
const SOFT = /* glsl */ `
  uniform sampler2D from; uniform vec2 dot_; uniform float soft; varying vec2 at;
  ${BLUR}
  void main() {
    float wide = blurAt(at.y) * soft;
    vec3 c = min(texture2D(from, at).rgb, vec3(4.0));
    if (wide > 0.3) {
      // A disc, its points turned by the golden angle: a lens's blur, not a smear.
      for (int i = 1; i <= 26; i++) {
        float a = float(i) * 2.39996;
        c += min(texture2D(from, at + vec2(cos(a), sin(a)) * sqrt(float(i) / 26.0) * wide * dot_).rgb, vec3(4.0));
      }
      c /= 27.0;
    }
    gl_FragColor = vec4(c, 1.0);
  }`
const LENS = /* glsl */ `
  uniform sampler2D from, softened, light, close; uniform float soft; uniform vec4 area; varying vec2 at;
  ${BLUR}
  void main() {
    vec3 c = mix(texture2D(from, at).rgb, texture2D(softened, at).rgb, smoothstep(0.2, 1.2, blurAt(at.y) * soft));
    // Around the car, the picture drawn as fine as the screen: never blurred. Its edges melt into the other.
    vec2 there = (at - area.xy) / area.zw;
    vec2 off = pow(min(abs(there - 0.5) * 2.0, 1.0), vec2(4.0));
    c = mix(c, texture2D(close, there).rgb, 1.0 - smoothstep(0.3, 1.0, off.x + off.y));
    c += texture2D(light, at).rgb;
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    // Finer steps than the screen has, or the haze shows bands.
    gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 200.0;
    #include <colorspace_fragment>
  }`

export function driveLight(renderer: THREE.WebGLRenderer) {
  const picture = new THREE.WebGLRenderTarget(1, 1, { ...LIGHT, samples: 4 })
  const close = new THREE.WebGLRenderTarget(1, 1, { ...LIGHT, samples: 4 })
  const small = new THREE.WebGLRenderTarget(1, 1, { ...LIGHT, depthBuffer: false })
  const parts = Array.from({ length: SIZES }, () => new THREE.WebGLRenderTarget(1, 1, { ...LIGHT, depthBuffer: false }))
  const pass = (fragmentShader: string, uniforms: Record<string, unknown>, add = false) =>
    new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms: Object.fromEntries(Object.entries({ from: null, dot_: new THREE.Vector2(), ...uniforms }).map(([name, value]) => [name, { value }])), depthTest: false, depthWrite: false, ...(add && { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }) })
  const softened = new THREE.WebGLRenderTarget(1, 1, { ...LIGHT, depthBuffer: false })
  const half = pass(HALF, {})
  const down = pass(DOWN, { first: false })
  const up = pass(UP, { much: 1 }, true)
  let middle = 0.4
  const blur = { middle, sharp: 0.1, soft: 6 }
  const soften = pass(SOFT, blur)
  const lens = pass(LENS, { ...blur, light: parts[0]!.texture, softened: softened.texture, close: close.texture, area: new THREE.Vector4(0, 0, 1, 1) })
  const plane = new THREE.PlaneGeometry(2, 2)
  const mesh = new THREE.Mesh(plane, lens)
  mesh.frustumCulled = false
  const scene = new THREE.Scene().add(mesh)
  const camera = new THREE.Camera()
  const run = (material: THREE.ShaderMaterial, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget | null) => {
    mesh.material = material
    material.uniforms.from!.value = from.texture
    material.uniforms.dot_!.value.set(1 / from.width, 1 / from.height)
    renderer.setRenderTarget(to)
    renderer.render(scene, camera)
  }
  return {
    /** Makes its programs, without holding the page. */
    async compile() {
      const made = [half, down, up, soften, lens].map((material) => {
        mesh.material = material
        renderer.setRenderTarget(material === lens ? null : small)
        return renderer.compileAsync(scene, camera)
      })
      renderer.setRenderTarget(null)
      await Promise.all(made)
    },
    picture,
    /** What's around the car, drawn apart as fine as the screen; and where it goes in the picture (its corner from the bottom left, its size: 0 to 1). */
    close,
    area: lens.uniforms.area!.value as THREE.Vector4,
    /** `car`: where the car is, from the bottom (0 to 1). */
    size(width: number, height: number, car: number) {
      middle = car
      picture.setSize(width, height)
      parts.forEach((part, i) => part.setSize(Math.max(2, width >> (i + 2)), Math.max(2, height >> (i + 2))))
      for (const each of [small, softened]) each.setSize(width >> 1, height >> 1)
      for (const { uniforms } of [soften, lens]) {
        // In points of the half-size picture.
        uniforms.soft!.value = height / 116
      }
    },
    /** The picture on the screen, with all this. `raised`: how much higher than usual the car is in it (a part of its height). */
    show(raised = 0) {
      for (const { uniforms } of [soften, lens]) uniforms.middle!.value = middle + raised
      const clear = renderer.autoClear
      renderer.autoClear = false
      run(half, picture, small)
      parts.forEach((part, i) => {
        down.uniforms.first!.value = !i
        run(down, i ? parts[i - 1]! : small, part)
      })
      for (let i = SIZES - 1; i > 0; i--) {
        up.uniforms.much!.value = 0.92
        run(up, parts[i]!, parts[i - 1]!)
      }
      run(soften, small, softened)
      run(lens, picture, null)
      renderer.autoClear = clear
    },
    dispose() {
      for (const each of [picture, close, small, softened, ...parts, half, soften, down, up, lens, plane]) each.dispose()
    },
  }
}
