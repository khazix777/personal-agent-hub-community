// Display-space colours, matching the original city pipeline. The sky is fixed
// to world axes. It never intersects the graph or clips on a long flight.
export const skyVertex = /* glsl */ `
  varying vec2 coord;
  void main() {
    coord = uv;
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
    gl_Position = clip.xyww;
  }
`
export const skyFragment = /* glsl */ `
  uniform sampler2D haze;
  varying vec2 coord;
  void main() {
    gl_FragColor = texture2D(haze, coord);
  }
`

// A distant spherical shell and a much sparser local volume. Particles in
// the latter provide translation parallax. Fade boundaries before wrapping.
export const dustVertex = /* glsl */ `
  uniform float clock;
  attribute float seed;
  varying vec4 color;
  void main() {
    vec3 delta = position;
    float light = 1.;
    float size = 1.;
    if (seed < 0.) {
      delta = mod(position - cameraPosition + 28., 56.) - 28.;
      float d = length(delta);
      light = smoothstep(1., 6., d) * (1. - smoothstep(20., 28., d));
      size = min(4., 28. / max(d, 1.));
    }
    float a = abs(seed);
    vec4 view = vec4(mat3(viewMatrix) * delta, 1.);
    gl_Position = projectionMatrix * view;
    if (seed >= 0.) gl_Position.z = gl_Position.w;
    gl_PointSize = (1.25 + 2.6 * pow(a, 10.)) * size;
    color = vec4(mix(vec3(.33,.69,1.), vec3(.91,.95,1.), a),
      (.27 + .57*a + .12*sin(clock * .62 + a * 58.)) * light);
  }
`
export const dustFragment = /* glsl */ `
  varying vec4 color;
  void main() {
    float d = distance(gl_PointCoord, vec2(.5));
    gl_FragColor = color * vec4(1., 1., 1., 1. - smoothstep(.04, .49, d));
  }
`

export const bodyVertex = /* glsl */ `
  uniform vec2 viewport;
  varying vec3 tint, local, normalV, sight;
  varying vec2 tex;
  varying float pixels, fade;
  void main() {
    mat4 m = modelViewMatrix * instanceMatrix;
    vec4 p = m * vec4(position, 1.);
    local = position;
    // Inverse-transpose for rotation + nonuniform scale (no shear).
    mat3 axes = mat3(m);
    vec3 scale2 = vec3(dot(axes[0],axes[0]), dot(axes[1],axes[1]), dot(axes[2],axes[2]));
    normalV = axes * (normal / scale2);
    sight = -p.xyz;
    tint = instanceColor;
    tex = uv;
    float r = sqrt(scale2.x);
    float d = -m[3].z;
    pixels = .5 * viewport.y * projectionMatrix[1].y * r / max(.001, d);
    fade = smoothstep(.78*r, 1.56*r, d);
    gl_Position = projectionMatrix * p;
    if (fade <= .001) gl_Position = vec4(0.,0.,2.,1.);
  }
`

const fragment = (body: string) => /* glsl */ `
  uniform float clock, scan;
  varying vec3 tint, local, normalV, sight;
  varying vec2 tex;
  varying float pixels, fade;
  float line(float d, float width) {
    float aa = max(fwidth(d), .0001);
    return (1.-smoothstep(width - .5*aa, width + .5*aa, abs(d)));
  }
  float marks(float value, float width) {
    return line(fract(value+.5) - .5, width) * (1. - smoothstep(.25,.65,fwidth(value)));
  }
  void main() {
    vec3 n = normalize(normalV);
    vec3 v = normalize(sight);
    float facing = clamp(abs(dot(n, v)),0.,1.);
    float rim = pow(1.-facing, 2.);
    float sun = clamp(.18 + dot(n, vec3(-.56, .77, .29)), 0.,1.);
    float lod = smoothstep(9.,32.,pixels);
    vec3 bright = mix(tint, vec3(1.), .72);
    float pulse = .5+.5*sin(clock*1.3 + local.x*2.);
    vec3 hue;
    float alpha = 1.;
    ${body}
    float sweep = 1.-smoothstep(0.,.18, abs(scan - 1.3 - local.y));
    gl_FragColor = vec4(mix(hue, bright, sweep*.8), alpha * fade);
  }
`

// The nucleus combines a dark terminator, polar cap, luminous terminus and
// rotating longitude markings. This reads as a volume even without motion.
export const planet = fragment(/* glsl */ `
    float longitude = tex.x * 16. + .16 * clock;
    float column = marks(longitude,.026) * smoothstep(.05,.4, sin(tex.y*3.14159));
    float row = marks(tex.y*11.,.035);
    float grid = .34 * column + .31 * row + column * row;
    float swirl = .5 + .5*sin(9.*local.y + sin(5.*local.x+clock*.32) + 3.*local.z);
    float caustic = .5 + .5*sin(14.*swirl + 16.*local.y);
    float fresnel = pow(1.-facing,.45);
    float reflection = pow(max(0.,dot(n, normalize(v+vec3(-.6,.66,.16)))), 22.);
    float energy = .19 + .55*sun + fresnel*.21 + swirl*.12 + caustic*.08 + grid*lod;
    hue = tint * energy + bright*(.9*rim + .42*reflection + .05*pulse);
    hue += bright * (.25 + .4*lod) * line(facing-.24,.028);
`)

// Three dimensional suspended wafers with inscribed rails and data traces.
export const wafer = fragment(/* glsl */ `
    vec3 p = abs(local);
    float edge = min(min(max(.5-p.x,.5-p.y),max(.5-p.z,.5-p.y)), max(.5-p.x,.5-p.z));
    float etch = line(edge,.032) + .5*line(edge-.095,.009);
    float data = marks(tex.y*9.,.075)*step(.17,tex.x)*step(tex.x,.48+fract(floor(tex.y*9.)*.36)*.32);
    float gleam = pow(.5+.5*cos(8.*tex.y-4.*tex.x+6.*facing), 4.);
    hue = tint*(.35+.42*sun+.16*gleam+.26*data*lod+.22*rim) + bright*(.7*etch+.11*gleam);
    alpha = .81+.19*etch;
`)
export const prism = fragment(/* glsl */ `
    vec3 p = abs(local);
    float edge = line(min(min(p.x,p.y),p.z),.02);
    float veins = marks(local.y*7. - clock*.28,.035);
    hue = tint*(.24+.57*sun+.33*rim+.14*pulse) + bright*(.82*edge+.26*veins*lod+.32*pow(facing,9.));
`)

// Rings intersect the opaque core, so near and far halves are correctly
// occluded from either hemisphere. Suppress angular ticks when subpixel.
export const orbit = fragment(/* glsl */ `
    float r = length(local.xy);
    float a = atan(local.y,local.x)/6.283185;
    float turn = a - .031*clock;
    float track = line(r-.925,.007);
    float band = line(r-.765,.024) * smoothstep(.23,.27,fract(turn*5.));
    float notch = marks(a*64.,.13)*line(r-.86,.034);
    float electron = pow(.5+.5*cos(6.283185*(a - .091*clock)),55.);
    hue = mix(tint, bright, electron);
    alpha = (track*(.54+.42*electron) + lod*(.18*line(r-.67,.009)+.55*band+.81*notch)) *
      smoothstep(.01,.16,facing) * smoothstep(5.,13.,pixels);
`)

export const glowVertex = /* glsl */ `
  varying vec3 tint;
  varying vec2 local;
  varying float power;
  void main() {
    vec4 p = modelViewMatrix * instanceMatrix[3];
    float radius = length(instanceMatrix[0].xyz);
    tint = instanceColor;
    local = position.xy*2.;
    p.xy += position.xy * radius;
    power = smoothstep(.18, .45, -p.z/radius);
    gl_Position = power > .001 ? projectionMatrix*p : vec4(0.,0.,2.,1.);
  }
`
export const glowFragment = /* glsl */ `
  varying vec3 tint;
  varying vec2 local;
  varying float power;
  void main() {
    float d = length(local);
    float halo = .38 * pow(max(0.,1.-d),2.);
    float arc = .29 * exp(-11.*abs(d-.24));
    float streak = .4*exp(-abs(local.y)*95.)*max(0.,1.-abs(local.x));
    gl_FragColor = vec4(tint, (halo+arc+streak)*power);
  }
`
