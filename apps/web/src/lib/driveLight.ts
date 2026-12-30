import * as THREE from 'three'

/**
 * What a camera adds to the night drive's picture: light that bleeds from whatever is bright, and a
 * tilt-shift lens, sharp on the car and soft above and under it. The scene is drawn apart, in full light; what's
 * bright in it goes through ever smaller pictures and back, each blurred on the way: a wide, soft halo for little work.
 */
const SIZES = 6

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
const LENS = /* glsl */ `
  uniform sampler2D from, light; uniform vec2 dot_; uniform float middle, sharp, soft; varying vec2 at;
  void main() {
    float off = abs(at.y - middle);
    float blur = smoothstep(sharp, sharp + 0.42, off) * soft;
    vec3 c = texture2D(from, at).rgb;
    if (blur > 0.4) {
      // A disc, its points turned by the golden angle: a lens's blur, not a smear.
      float all = 1.0;
      for (int i = 1; i <= 28; i++) {
        float r = sqrt(float(i) / 28.0) * blur;
        float a = float(i) * 2.39996;
        vec3 got = min(texture2D(from, at + vec2(cos(a), sin(a)) * r * dot_).rgb, vec3(4.0));
        c += got; all += 1.0;
      }
      c /= all;
    }
    c += texture2D(light, at).rgb;
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    // Finer steps than the screen has, or the haze shows bands.
    gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 200.0;
    #include <colorspace_fragment>
  }`

export function driveLight(renderer: THREE.WebGLRenderer) {
  const picture = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })
  const parts = Array.from({ length: SIZES }, () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }))
  const pass = (fragmentShader: string, uniforms: Record<string, unknown>, add = false) =>
    new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms: Object.fromEntries(Object.entries({ from: null, dot_: new THREE.Vector2(), ...uniforms }).map(([name, value]) => [name, { value }])), depthTest: false, depthWrite: false, ...(add && { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }) })
  const down = pass(DOWN, { first: false })
  const up = pass(UP, { much: 1 }, true)
  const lens = pass(LENS, { light: null, middle: 0.4, sharp: 0.14, soft: 6 })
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
    picture,
    /** `middle`: where the car is, from the bottom (0 to 1). */
    size(width: number, height: number, middle: number) {
      picture.setSize(width, height)
      parts.forEach((part, i) => part.setSize(Math.max(2, width >> (i + 1)), Math.max(2, height >> (i + 1))))
      lens.uniforms.middle!.value = middle
      lens.uniforms.soft!.value = height / 120
    },
    /** The picture on the screen, with all this. */
    show() {
      const clear = renderer.autoClear
      renderer.autoClear = false
      parts.forEach((part, i) => {
        down.uniforms.first!.value = !i
        run(down, i ? parts[i - 1]! : picture, part)
      })
      for (let i = SIZES - 1; i > 0; i--) {
        up.uniforms.much!.value = 0.92
        run(up, parts[i]!, parts[i - 1]!)
      }
      lens.uniforms.light!.value = parts[0]!.texture
      run(lens, picture, null)
      renderer.autoClear = clear
    },
    dispose() {
      for (const each of [picture, ...parts, down, up, lens, plane]) each.dispose()
    },
  }
}
