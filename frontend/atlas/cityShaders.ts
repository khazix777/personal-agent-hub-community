// These unlit shaders specify display colours directly. The sources share a
// clock and scan height, so orbiting never moves the scan plane off the model.
export const structureVertex = /* glsl */ `
  varying vec3 local, world, tint;
  varying vec2 tex;
  varying float facing;
  void main() {
    mat4 model = modelMatrix * instanceMatrix;
    world = (model * vec4(position, 1.)).xyz;
    local = position;
    tint = instanceColor;
    tex = uv;
    facing = abs(dot(normalize(mat3(model) * normal), normalize(cameraPosition - world)));
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
  }
`

export const surface = (body: string) => /* glsl */ `
  uniform float clock, scan;
  varying vec3 local, world, tint;
  varying vec2 tex;
  varying float facing;

  // Antialias thin outlines at both close inspection and map scale.
  float stroke(float d, float width) {
    float aa = max(fwidth(d), .0001);
    return 1. - smoothstep(width - aa * .6, width + aa * .6, abs(d));
  }
  float stripes(float x, float width) {
    float aa = max(fwidth(x), .0001);
    float d = abs(fract(x + .5) - .5);
    return (1. - smoothstep(width - .5 * aa, width + .5 * aa, d))
      * (1. - smoothstep(.25, .72, aa));
  }
  void light(vec3 color, float opacity) {
    float delta = scan - world.y;
    float flash = 1. - smoothstep(.0, .13, abs(delta));
    opacity *= mix(.6, 1., smoothstep(-.12, .0, delta));
    gl_FragColor = vec4(mix(color, vec3(.86, 1., 1.), flash * .9), clamp(opacity + flash * .65, 0., 1.));
  }
  void main() {
    float selected = step(.9, tint.r);
    vec3 white = mix(tint, vec3(1.), .65);
    float rim = pow(1. - facing, 2.);
    ${body}
  }
`

// Street grid, survey marks and two large, faint range rings. Fade subpixel
// grid frequencies before they become distracting at a grazing angle.
export const ground = surface(/* glsl */ `
  vec2 p = world.xz;
  float dist = length(p);
  float lines = max(stripes(p.x, .006), stripes(p.y, .006));
  float major = max(stripes(p.x * .2, .001), stripes(p.y * .2, .001));
  float dots = stripes(p.x, .025) * stripes(p.y, .025);
  float range = stroke(dist - 8., .013) + stroke(dist - 12., .009);
  float fade = 1. - smoothstep(7., 31., dist);
  // The reconstruction plane starts at ground level. Keep it from lighting
  // the entire floor white during the first frame of a new scan.
  gl_FragColor = vec4(tint, (.088 * lines + .075 * major + .38 * dots + .19 * range) * fade);
`)

export const platform = surface(/* glsl */ `
  vec2 p = 2. * local.xz;
  float r = length(p);
  if (r > 1.) discard;
  float a = atan(p.y, p.x) / 6.283185;
  float turn = a + clock * .024;
  float bright = .09 * (1. - r) + .36 * pow(max(0., 1. - r), 2.);
  float rings = .43 * stroke(r - .88, .005)
              + .68 * stroke(r - .68, .009)
              + stroke(r - .6, .018) * step(.08, fract(turn * 6.))
              + .34 * stroke(r - .51, .007);
  float marks = stroke(r - .79, .042) * stripes(a * 48., .13);
  float dial = stroke(r - .945, .023) * step(.72, fract((a - clock * .04) * 3.));
  float radial = stroke(p.x, .005) + stroke(p.y, .005);
  float pattern = rings + .64 * marks + dial + radial * smoothstep(.72, .74, r);
  light(mix(tint, white, .26 * pattern), bright + pattern * mix(.63, 1., selected));
`)

// Light passes through a faceted shell. The floors, windows and illuminated
// corner rails are procedural, independent of the number of triangles.
export const tower = surface(/* glsl */ `
  float height = tex.y;
  float sides = stroke(min(tex.x, 1. - tex.x), .018);
  float crown = stroke(min(height, 1. - height), .016);
  float floorLine = stripes(world.y * 4., .044);
  float pane = stripes(tex.x * 5., .1);
  float lights = step(.64, fract(floor(tex.x * 7.) * .73 + floor(world.y * 4.) * .38));
  float reflection = .5 + .5 * cos(tex.x * 5. + facing * 12.);
  float signal = pow(.5 + .5 * cos(world.y * 2.7 - clock * 1.7), 8.);
  float glow = .3 * pane + .52 * floorLine + .32 * lights
             + .77 * sides + .82 * crown + .46 * signal + .24 * reflection;
  vec3 glass = mix(vec3(.015, .092, .17), tint, .22 + .34 * reflection + .22 * rim);
  light(mix(glass, white, clamp(glow * .65, .0, 1.)), .55 + .42 * glow);
`)

export const sheet = surface(/* glsl */ `
  vec2 p = abs(local.xz);
  float frame = stroke(max(p.x, p.y) - .5, .012);
  float inlay = stroke(max(p.x, p.y) - .425, .004);
  float corners = step(.39, min(p.x, p.y)) * frame;
  float lineEnd = .04 + fract(floor(tex.y * 9.) * .43) * .33;
  float code = stripes(tex.y * 9., .09) * step(tex.x, .52 + lineEnd)
             * step(.16, tex.x) * step(.15, tex.y) * step(tex.y, .85);
  light(mix(tint * .7, white, .88 * frame + .42 * code), .25 + .6 * frame + .23 * inlay + .45 * code + corners);
`)

export const nucleus = surface(/* glsl */ `
  float meridian = stripes(tex.x * 14. + clock * .26, .029) * smoothstep(.0, .36, sin(tex.y * 3.14159));
  float equator = stripes(tex.y * 9., .038);
  float dots = stripes(tex.x * 28. + clock * .52, .055) * stripes(tex.y * 18., .075);
  float glow = .53 * meridian + .52 * equator + dots + 1.2 * rim;
  float polar = pow(facing, 8.);
  float pulse = 1. + .08 * sin(clock * 2.);
  vec3 shade = tint * (.32 + .58 * rim + polar * .6);
  vec3 core = mix(shade, white, min(1., .74 * glow + pow(polar, 2.) * pulse));
  light(core, .54 + .45 * glow + .46 * polar);
`)

export const orbit = surface(/* glsl */ `
  float wave = fract(tex.x - .112 * clock);
  float electron = smoothstep(.78, .995, wave);
  light(mix(tint, white, electron), .64 + .36 * electron);
`)

export const beacon = surface(/* glsl */ `
  float falloff = pow(1. - tex.y, 1.8);
  float ray = stripes(tex.x * 18., .048);
  light(tint, (.09 + .16 * ray + .16 * rim) * falloff);
`)

// Camera-facing feathered light instead of a full-screen bloom pass.
export const glowVertex = (electron = false) => /* glsl */ `
  uniform float clock;
  varying vec2 pos;
  varying vec3 tint;
  varying float y;
  void main() {
    ${electron ? `
      float angle = clock * .704;
      vec4 center = modelMatrix * instanceMatrix * vec4(cos(angle), sin(angle), 0., 1.);
    ` : 'vec4 center = modelMatrix * instanceMatrix[3];'}
    y = center.y;
    tint = instanceColor;
    pos = position.xy * 2.;
    vec4 p = viewMatrix * center;
    p.xy += position.xy * vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz))
          * ${electron ? '.45' : '1.'};
    gl_Position = projectionMatrix * p;
  }
`
export const glowFragment = /* glsl */ `
  uniform float clock, scan;
  varying vec2 pos;
  varying vec3 tint;
  varying float y;
  void main() {
    float intensity = pow(max(0., 1. - length(pos)), 2.3) * (.94 + .06 * sin(clock * 2.));
    gl_FragColor = vec4(tint, intensity * smoothstep(y - .7, y + .3, scan));
  }
`

// Dependency ribbons expand in clip space. Their width and directional
// glyph stay legible at any zoom, without rebuilding curves during orbit.
export const trailVertex = /* glsl */ `
  uniform vec2 viewport;
  uniform bool spaceMode;
  attribute vec3 first, last, hue;
  attribute vec4 style;
  varying vec3 tint;
  varying vec4 flow;
  varying float pathLength, y;
  void main() {
    float t = uv.x;
    vec3 d = last - first;
    vec3 curve = vec3(-d.z * style.x, style.y, d.x * style.x);
    vec3 p = mix(first, last, t) + curve * (4. * t * (1. - t));
    y = spaceMode ? 0. : p.y;
    vec3 tangent = d + 4. * curve * (1. - 2. * t);
    mat4 vp = projectionMatrix * modelViewMatrix;
    vec4 clip = vp * vec4(p, 1.);
    vec4 direction = vp * vec4(tangent, 0.);
    vec2 projected = viewport * (direction.xy * clip.w - clip.xy * direction.w);
    vec2 normal2D = vec2(-projected.y, projected.x) / max(length(projected), .001);
    // Avoid full-width glow overdraw on hundreds of background links.
    float width = abs(style.z) < .5 ? mix(3.2, 9., style.w) : 20.;
    float side = (uv.y - .5) * width;
    clip.xy += 2. * normal2D * side / viewport * clip.w;
    gl_Position = clip;
    tint = hue;
    flow = vec4(t, side, style.z, style.w);
    vec4 a = vp * vec4(first, 1.), b = vp * vec4(last, 1.);
    pathLength = .5 * length(viewport * (a.xy / max(.001, abs(a.w)) - b.xy / max(.001, abs(b.w))));
  }
`
export const trailFragment = /* glsl */ `
  uniform float clock, scan;
  varying vec3 tint;
  varying vec4 flow;
  varying float pathLength, y;
  void main() {
    float t = flow.x, d = abs(flow.y), power = abs(flow.z);
    float arrow = 0.;
    float line = 1. - smoothstep(.0, .9 + power, d);
    if (flow.w > .5) {
      float along = (.62 - t) * max(pathLength, 42.);
      float halfWidth = max(.0, min(along * .48, (13. - along) * 1.8));
      arrow = (1. - smoothstep(halfWidth, halfWidth + .83, d)) * step(.03, halfWidth);
    }
    // Inferred connections stay dashed at both branch and overview scales.
    float dash = flow.z < .0 ? step(.34, fract(t * clamp(pathLength / 11., 4., 96.))) : 1.;
    line *= dash;
    float phase = fract(t - clock * .39);
    float pulse = smoothstep(.84, .998, phase) * flow.w * power;
    float flare = pow(max(.0, 1. - d * .1), 2.) * (.27 * power + pulse) * mix(.18, 1., dash);
    float opacity = max(line, arrow) * power + flare;
    opacity *= smoothstep(.0, .09, t) * smoothstep(.0, .09, 1. - t);
    opacity *= .52 + .48 * smoothstep(y - .4, y + .4, scan);
    gl_FragColor = vec4(mix(tint, vec3(1.), .57 * pulse + .23 * arrow), min(1., opacity));
  }
`

export const starsVertex = /* glsl */ `
  uniform float clock;
  varying float opacity;
  void main() {
    vec3 p = position;
    p.y += .25 * sin(p.z + clock * .43);
    float seed = .5 + .5 * sin(p.x * 96. + p.z * 47.);
    opacity = seed * (.37 + .18 * sin(p.z * 3.7 + clock));
    gl_PointSize = 1. + 1.45 * seed;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
  }
`
export const starsFragment = /* glsl */ `
  varying float opacity;
  void main() {
    float r = length(gl_PointCoord - .5);
    gl_FragColor = vec4(.48, .88, 1., opacity * (1. - smoothstep(.12, .5, r)));
  }
`
