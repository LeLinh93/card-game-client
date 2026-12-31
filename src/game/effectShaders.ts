// The shaders of the card effects (see cardEffects.ts). Every quad shader gets: t (0 to 1 over its life),
// time (seconds), seed, k (a number of its own) and three colours from bright to deep.
// They write premultiplied colour: "cover" is how much they hide what is behind, so 0 is pure light.
// The colours are as they should look on the screen: "screen" undoes the brightening at the end of the picture.

export const QUAD_VERTEX = `
varying vec2 vUv;
void main(){
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SCREEN = `
vec4 screen(vec3 color, float cover){ return vec4(pow(max(color, vec3(0.0)), vec3(2.0)), clamp(cover, 0.0, 1.0)); }
`;

const HEAD = SCREEN + `
uniform float t, time, seed, k;
uniform vec3 c1, c2, c3;
varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p){
    float v = 0.0, a = 0.5;
    for(int i = 0; i < 4; i++){ v += a * noise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; }
    return v / 0.9375;
}
vec3 ramp(float x){ return x < 0.5 ? mix(c3, c2, clamp(x * 2.0, 0.0, 1.0)) : mix(c2, c1, clamp(x * 2.0 - 1.0, 0.0, 1.0)); }
mat2 turn(float a){ return mat2(cos(a), -sin(a), sin(a), cos(a)); }
float line(float d, float w){ return exp(-d * d / (w * w)); }
void put(vec3 color, float light, float cover){ gl_FragColor = screen(color * light, cover); }
`;

const shader = (main:string) => HEAD + "void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p); float a = atan(p.y, p.x);\n" + main + "\n}";

export const QUADS = {
    // A burning ball
    ball:shader(`
        float n = fbm(p * 2.6 + vec2(seed, -time * 4.5));
        float d = r * 1.2 + (n - 0.5) * 0.9;
        float b = smoothstep(1.0, 0.1, d) * smoothstep(1.0, 0.75, r);
        put(ramp(b * 1.15), b * 1.5, b * 0.85);`),
    // A ball of magic with a ring that turns round it
    orb:shader(`
        float core = exp(-r * r * 38.0), glow = exp(-r * r * 6.0) * smoothstep(1.0, 0.7, r);
        float wave = r - 0.5 - 0.07 * sin(a * 3.0 + time * 14.0);
        float ring = line(wave, 0.045) * (0.55 + 0.45 * sin(a * 2.0 - time * 18.0));
        put(mix(c2, c1, min(1.0, core * 1.6 + ring * 0.5)), core * 1.8 + glow * 0.75 + ring, core * 0.6 + glow * 0.35);`),
    // Fire behind something that flies: x runs from the tail to the head
    flame:shader(`
        float w = vUv.x;
        float n = fbm(vec2(w * 5.0 - time * 7.0, p.y * 2.2 + seed));
        float d = abs(p.y) / (0.12 + 0.75 * w) + (n - 0.5) * 1.5;
        float b = smoothstep(1.0, 0.15, d) * smoothstep(0.0, 0.4, w) * smoothstep(1.0, 0.75, abs(p.y));
        put(ramp(b * w * 1.15), b * 1.3 * k, b * 0.55 * k);`),
    // Light behind something that flies
    streak:shader(`
        float w = vUv.x;
        float wide = 0.08 + 0.5 * w;
        float b = line(p.y, wide * 0.5) * w * w;
        float core = line(p.y, 0.07) * w;
        put(mix(c2, c1, core), (b * 0.8 + core) * k, b * 0.25 * k);`),
    // An explosion that opens, burns out from the edge and leaves smoke
    blast:shader(`
        float R = 0.25 + 0.65 * (1.0 - pow(1.0 - t, 3.5));
        float n = fbm(p * (3.4 - t) + seed + time * 0.8);
        float d = r / R + (n - 0.5) * 1.1;
        float b = smoothstep(1.05, 0.45, d) * smoothstep(1.0, 0.85, r);
        float heat = clamp(b * 1.35 - t * 1.5 * (0.45 + n), 0.0, 1.0);
        float left = b * pow(1.0 - t, 1.2);
        put(ramp(heat * 0.92), heat * 1.35 + left * 0.1, max(heat * 0.7, left * 0.6 * k));`),
    // A round flash with rays
    flash:shader(`
        float rays = pow(abs(cos(a * 3.0 + seed)), 20.0) + 0.7 * pow(abs(cos(a * 5.0 - seed * 2.0)), 34.0);
        float fade = smoothstep(1.0, 0.2, r);
        float light = exp(-r * r * 9.0) * 1.6 + rays * fade * fade * 0.8 * k + exp(-r * r * 2.8) * 0.45 * fade;
        put(mix(c2, c1, exp(-r * r * 12.0)), light * (1.0 - t) * (1.0 - t), 0.0);`),
    // A shockwave on the ground
    ring:shader(`
        float R = 0.15 + 0.78 * (1.0 - pow(1.0 - t, 3.0));
        float n = fbm(vec2(a * 2.5 + seed, t * 2.0));
        float edge = line(r - R, 0.045) + smoothstep(R, R * 0.4, r) * step(r, R) * 0.0;
        float wake = smoothstep(R - 0.45, R, r) * step(r, R) * 0.35;
        put(mix(c2, c1, edge * 0.7), (edge * 1.4 + wake * n * 1.3) * (1.0 - t), edge * 0.2 * (1.0 - t));`),
    // A magic circle that draws itself, turns, and fades
    sigil:shader(`
        float drawn = smoothstep(0.0, 0.35, t), fade = 1.0 - smoothstep(0.7, 1.0, t);
        float shown = step(fract(a / 6.28318 + 0.25 + seed), drawn);
        float l = line(r - 0.9, 0.016) + line(r - 0.72, 0.012);
        l += line(r - 0.81, 0.045) * smoothstep(0.75, 0.95, sin(a * 18.0 + time * 1.5)) * 0.9;
        for(int i = 0; i < 3; i++){
            vec2 q = turn(float(i) * 0.5236 + time * 0.8) * p;
            float sq = max(abs(q.x), abs(q.y));
            l += line(sq - 0.505, 0.012) * 0.8;
        }
        l += line(r - 0.3, 0.012) + exp(-r * r * 5.0) * 0.25;
        put(mix(c2, c1, min(1.0, l * 0.5)), l * shown * fade * 1.25, l * shown * fade * 0.25);`),
    // Smoke or dust: hides what is behind it
    smoke:shader(`
        float R = 0.45 + 0.5 * (1.0 - pow(1.0 - t, 2.0));
        float n = fbm(p * 2.4 + seed + vec2(time * 0.35, -time * 0.5));
        float b = smoothstep(1.0, 0.35, r / R + (n - 0.5) * 0.95) * smoothstep(1.0, 0.8, r);
        float hide = b * smoothstep(0.0, 0.12, t) * pow(1.0 - t, 0.7) * k;
        put(mix(c3, c1, n), sqrt(hide), hide);`),
    // A hole in the world that turns and pulls
    hole:shader(`
        float open = smoothstep(0.0, 0.25, t) * (1.0 - smoothstep(0.8, 1.0, t));
        float R = 0.5 * open + 0.001;
        float arms = fbm(vec2(a * 1.9099 + 1.6 / (r + 0.12) + time * 5.0, r * 2.5 - time * 1.5));
        float disc = smoothstep(R * 1.95, R * 0.95, r) * open;
        float dark = smoothstep(R * 1.02, R * 0.88, r);
        float rim = line(r - R, 0.035) * open;
        float light = (disc * smoothstep(0.35, 0.8, arms) * 1.1 + rim * 1.6) * (1.0 - dark * 0.92);
        put(mix(c2, c1, rim), light, max(dark * open, disc * 0.5));`),
    // Three claws tear from top to bottom
    claws:shader(`
        float light = 0.0, core = 0.0;
        for(int i = 0; i < 3; i++){
            vec2 q = turn(-0.42) * p;
            float f = float(i);
            q.x -= (f - 1.0) * 0.44 + 0.16 * (1.0 - q.y * q.y) - 0.08;
            float reach = 0.88 - 0.1 * abs(f - 1.0);
            float len = clamp(1.0 - q.y * q.y / (reach * reach), 0.0, 1.0);
            float gone = smoothstep(0.0, 0.08, t * 2.6 - f * 0.12 - (1.0 - q.y) * 0.32);
            light += line(q.x, 0.03 + 0.10 * len) * len * gone;
            core += line(q.x, 0.004 + 0.045 * len) * len * gone;
        }
        float fade = 1.0 - smoothstep(0.45, 1.0, t);
        put(mix(c2, c1, clamp(core, 0.0, 1.0)), (light * 0.8 + core * 1.6) * fade, clamp(core + light * 0.4, 0.0, 1.0) * fade * 0.8);`),
    // One long curved cut
    cut:shader(`
        vec2 q = turn(0.8) * p;
        q.x += 0.32 * q.y * q.y - 0.12;
        float len = clamp(1.0 - q.y * q.y / 0.85, 0.0, 1.0);
        float gone = smoothstep(0.0, 0.1, t * 3.0 - (1.0 - q.y) * 0.45);
        float light = line(q.x, 0.03 + 0.13 * len) * len * gone, core = line(q.x, 0.004 + 0.045 * len) * len * gone;
        float fade = 1.0 - smoothstep(0.35, 1.0, t);
        put(mix(c2, c1, core), (light + core * 1.6) * fade, (core + light * 0.4) * fade * 0.8);`),
    // Wind that whirls round a card
    whirl:shader(`
        float s = sin(a * 2.0 + r * 8.0 - time * 15.0) + 0.5 * sin(a * 3.0 + r * 5.0 - time * 21.0);
        float ringed = smoothstep(0.3, 0.6, r) * smoothstep(1.0, 0.8, r);
        float light = smoothstep(0.55, 1.4, s) * ringed;
        float fade = smoothstep(0.0, 0.2, t) * (1.0 - smoothstep(0.6, 1.0, t));
        put(mix(c2, c1, light), light * 1.5 * fade, light * 0.4 * fade);`),
    // A pillar of light or ghost fire standing on a card: x runs from its foot to its top
    pillar:shader(`
        float up = vUv.x;
        float n = fbm(vec2(up * 3.5 - time * 3.2, p.y * 2.0 + seed));
        float wide = 0.75 - 0.25 * up + (n - 0.5) * k;
        float b = smoothstep(wide, wide * 0.25, abs(p.y)) * pow(1.0 - up, 1.3) * smoothstep(0.0, 0.06, up);
        float fade = smoothstep(0.0, 0.2, t) * (1.0 - smoothstep(0.55, 1.0, t));
        put(ramp(b * (0.5 + n)), b * 1.35 * fade, b * 0.2 * fade);`),
    // Mist that lies over a card
    mist:shader(`
        float n = fbm(turn(time * 0.5 + r) * p * 2.2 + seed);
        float b = smoothstep(1.0, 0.3, r + (n - 0.5) * 0.7);
        float fade = smoothstep(0.0, 0.25, t) * (1.0 - smoothstep(0.65, 1.0, t));
        put(ramp(n * b), b * n * 1.3 * fade, b * 0.55 * fade);`),
    // A wall of fire that rolls forward over the board: y runs from its back to its front
    wave:shader(`
        float n = fbm(vec2(vUv.x * 9.0 + seed, vUv.y * 2.2 - time * 3.6));
        float m = fbm(vec2(vUv.x * 21.0 - seed, vUv.y * 5.0 - time * 5.5));
        float front = 0.86 + (n - 0.5) * 0.25;
        float b = smoothstep(front, front - 0.2, vUv.y) * smoothstep(0.0, 0.7, vUv.y + (n - 0.5) * 0.5);
        b *= smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
        float heat = clamp(b * (0.45 + n * 0.75) + (m - 0.5) * 0.55 * b, 0.0, 1.0);
        put(ramp(heat * 0.85), heat * 1.45 * k, b * 0.6 * k);`),
};
export type QuadShader = keyof typeof QUADS;

// The sword of light. Its texture holds in red the light round it, in green its shape and in blue how
// bright each part of it is; x runs from the pommel to the point.
// t: how far it has dissolved. k: how much of it shows (the rest is in the ground).
export const SWORD_SHADER = HEAD + `
uniform sampler2D map;
void main(){
    vec4 s = texture2D(map, vUv);
    float n = fbm(vUv * vec2(26.0, 7.0) + seed);
    float left = smoothstep(t * 1.25 - 0.12, t * 1.25, n + 0.001);
    float burn = line(n - t * 1.25 + 0.03, 0.05) * step(0.02, t);
    float shine = line(fract(vUv.x * 0.8 - time * 1.3) - 0.5, 0.05) * s.g;
    float shown = 1.0 - smoothstep(k - 0.02, k, vUv.x);
    vec3 color = mix(c2, c1, clamp(s.b + shine, 0.0, 1.0));
    float solid = s.g * left;
    float light = solid * (0.55 + 0.75 * s.b + shine) + s.r * (1.0 - s.g) * 0.9 * (1.0 - t) + burn * s.g * 1.3;
    gl_FragColor = screen(color * light, solid * 0.92) * shown;
}`;

// The shield of Protection: a dome of light cells, bright at its rim so the card stays readable.
// built: how far up it has grown. hit: how strong the last hit still lights it. gone: how far it has broken.
export const SHIELD_VERTEX = `
varying vec3 vPos, vNormalV, vView;
uniform float gone;
void main(){
    vPos = position;
    vec3 pos = position * (1.0 + gone * 0.45);
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    vNormalV = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
}`;
export const SHIELD_SHADER = SCREEN + `
uniform float time, built, hit, gone, seed;
uniform vec3 c1, c2;
varying vec3 vPos, vNormalV, vView;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec4 cell(vec2 p){
    vec2 s = vec2(1.0, 1.7320508);
    vec2 a = mod(p, s) - s * 0.5, b = mod(p - s * 0.5, s) - s * 0.5;
    vec2 g = dot(a, a) < dot(b, b) ? a : b;
    vec2 q = abs(g);
    return vec4(0.5 - max(dot(q, normalize(s)), q.x), p - g, 0.0);
}
void main(){
    float rim = pow(1.0 - abs(dot(normalize(vNormalV), normalize(vView))), 1.8);
    vec4 c = cell(vPos.xz * 5.2);
    float edge = smoothstep(0.075, 0.01, c.x);
    float id = hash(floor(c.yz * 3.0 + 0.5) + seed);
    float wave = exp(-pow((length(vPos.xz) - fract(time * 0.45) * 1.5) * 6.0, 2.0));
    float grow = smoothstep(built * 1.25, built * 1.25 - 0.12, vPos.y);
    float edgeOfGrowth = exp(-pow((vPos.y - built * 1.2) * 14.0, 2.0)) * step(built, 0.99);
    float stays = step(gone * 1.1, id + 0.001);
    float light = rim * 0.75 + edge * (0.07 + 0.5 * rim + 0.35 * wave * (0.3 + rim) + hit * 0.9) + hit * (0.2 + 0.4 * rim) + id * 0.04;
    light = light * grow * stays * (1.0 - gone * 0.6) + edgeOfGrowth * 1.4;
    gl_FragColor = screen(mix(c2, c1, clamp(rim * 0.4 + edge * 0.4 + hit * 0.5 + edgeOfGrowth, 0.0, 1.0)) * light, light * 0.12);
}`;

// Sparks, stars, leaves, drops: points that each fly their own way. They circle the effect's middle with
// "swirl" and are drawn in or pushed out by "pull"; "drag" slows them.
export const SPARK_VERTEX = `
attribute vec3 speed;
attribute vec4 life;
uniform float age, gravity, swirl, pull, px;
varying float vAge, vSpin;
void main(){
    float s = max(0.0, age - life.x);
    float a = (age - life.x) / life.y;
    vAge = a;
    vSpin = life.w * (1.0 + s * 4.0);
    vec3 pos = position + speed * s * (1.0 - 0.4 * clamp(a, 0.0, 1.0));
    pos.y += 0.5 * gravity * s * s;
    float angle = swirl * s;
    pos.xz = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * pos.xz * max(0.0, 1.0 - pull * clamp(a, 0.0, 1.0));
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = a < 0.0 || a > 1.0 ? 0.0 : life.z * px / -mv.z * (1.0 - 0.5 * a);
}`;
export const SPARK_SHADER = SCREEN + `
uniform vec3 c1, c2;
uniform int shape;
varying float vAge, vSpin;
void main(){
    if(vAge < 0.0 || vAge > 1.0) discard;
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float s = sin(vSpin), c = cos(vSpin);
    vec2 q = mat2(c, -s, s, c) * p;
    float r = length(p), light = 0.0, cover = 0.0, core = 0.0;
    if(shape == 0){
        core = exp(-r * r * 22.0);
        light = core * 1.5 + exp(-r * r * 5.0) * 0.6 * smoothstep(1.0, 0.6, r);
    }
    else if(shape == 1){
        core = exp(-r * r * 40.0);
        light = core * 1.5 + 0.035 / (abs(q.x * q.y) * 22.0 + 0.035) * smoothstep(1.0, 0.1, r);
    }
    else if(shape == 2){
        float leaf = smoothstep(0.06, 0.0, abs(q.y) - 0.42 * (1.0 - q.x * q.x) * (0.75 - 0.25 * q.x)) * step(abs(q.x), 0.95);
        core = leaf * smoothstep(0.07, 0.0, abs(q.y));
        light = leaf * 0.95;
        cover = leaf;
    }
    else if(shape == 3){
        float drop = smoothstep(0.55, 0.42, length(vec2(p.x * (1.3 + max(0.0, -p.y) * 2.2), p.y - 0.2)));
        core = smoothstep(0.25, 0.0, length(p - vec2(-0.12, 0.1)));
        light = drop;
        cover = drop * 0.9;
    }
    else if(shape == 4){
        float plus = max(step(abs(p.x), 0.17) * step(abs(p.y), 0.6), step(abs(p.y), 0.17) * step(abs(p.x), 0.6));
        core = plus;
        light = plus * 1.1 + exp(-r * r * 5.0) * 0.4;
    }
    else if(shape == 6){
        // A snowflake: six arms, each with two pairs of twigs
        float arm = mod(atan(q.y, q.x) + 0.5236, 1.0472) - 0.5236;
        vec2 f = vec2(cos(arm), abs(sin(arm))) * r;
        float twig = min(abs(f.y - (f.x - 0.34) * 1.2) + step(f.x, 0.34) + step(0.58, f.x), abs(f.y - (f.x - 0.6) * 1.2) + step(f.x, 0.6) + step(0.76, f.x));
        core = smoothstep(0.075, 0.03, min(f.y, twig)) * step(r, 0.88);
        light = core * 1.2 + exp(-r * r * 5.0) * 0.3;
        cover = core * 0.5;
    }
    else{
        float shard = smoothstep(0.04, 0.0, abs(q.x) * 1.9 + abs(q.y) - 0.85);
        core = shard * step(0.0, q.x) * 0.6;
        light = shard * 0.9;
        cover = shard * 0.7;
    }
    float fade = smoothstep(0.0, 0.08, vAge) * (1.0 - smoothstep(0.55, 1.0, vAge));
    gl_FragColor = screen(mix(c2, c1, clamp(core, 0.0, 1.0)) * light, cover) * fade;
}`;

// Things with flat sides standing on the board: the block of ice round a frozen card, and the rocks the
// earthquake throws up. "place" is where a point lies on the block (across and deep -1 to 1, up 0 to 1).
export const FACET_VERTEX = `
attribute vec3 place;
varying vec3 vPlace, vSide, vView;
void main(){
    vPlace = place;
    vSide = normalize(mat3(modelMatrix) * normal);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vView = normalize(cameraPosition - world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FACET_HEAD = HEAD.replace("varying vec2 vUv;", "varying vec3 vPlace, vSide, vView;") + `
// The light comes from the upper left
float lit(){ return clamp(dot(normalize(vSide), normalize(vec3(-0.55, 0.75, -0.35))), 0.0, 1.0); }
`;

// Clear in the middle and over the numbers at the front, white with frost towards the edges.
// built: how far it has grown in from the edges
export const ICE_SHADER = FACET_HEAD + `
uniform float built;
void main(){
    vec2 p = vPlace.xz;
    float top = smoothstep(0.75, 0.95, vSide.y);
    float edge = max(abs(p.x), abs(p.y));
    float n = fbm(p * 3.2 + seed), fine = noise(p * 26.0 + seed);
    // Frost grows in from the edges like ferns
    float frost = smoothstep(0.6, 1.12, edge + (n - 0.5) * 0.75);
    float fern = pow(1.0 - abs(2.0 * fbm(p * 5.5 + vec2(seed, n * 2.0)) - 1.0), 9.0);
    // Two cracks deep inside, shifted by where one looks from
    vec2 q = p + vView.xz * 0.25;
    float crack = line(q.x * 0.75 + q.y * 0.5 - 0.22 + (noise(q * 4.0 + seed) - 0.5) * 0.45, 0.018) + line(q.x * 0.5 - q.y * 0.9 - 0.3 + (noise(q * 5.0 - seed) - 0.5) * 0.4, 0.014);
    // The strip with the numbers stays clear
    float strip = top * smoothstep(0.3, 0.5, p.y) * (1.0 - smoothstep(0.86, 0.98, p.y)) * (1.0 - smoothstep(0.88, 1.0, abs(p.x)));
    crack *= 1.0 - strip;
    fern *= 1.0 - strip;
    frost *= 1.0 - 0.75 * strip;
    // A gleam runs over it now and then
    float gleam = line(fract((p.x * 0.35 - p.y * 0.25) - time * 0.16) - 0.5, 0.055) * (0.6 + 0.4 * fine);
    float glint = pow(max(0.0, sin(time * 2.3 + hash(floor(p * 13.0) + seed) * 40.0)), 30.0) * step(0.93, hash(floor(p * 13.0) + 3.7)) * smoothstep(0.5, 0.1, length(fract(p * 13.0) - 0.5));
    float light = lit(), rim = pow(1.0 - clamp(dot(normalize(vSide), normalize(vView)), 0.0, 1.0), 2.0);
    float white = top * (frost * 0.75 + fern * 0.6 * (0.5 + frost) + crack * 0.5) + (1.0 - top) * (0.22 + 0.55 * light + 0.35 * n * vPlace.y + 0.3 * rim);
    float cover = top * (0.2 + 0.55 * frost + 0.3 * fern + 0.35 * clamp(crack, 0.0, 1.0)) * (1.0 - 0.5 * strip) + (1.0 - top) * (0.5 + 0.25 * light);
    vec3 color = mix(c3, c2, clamp(white * 1.5, 0.0, 1.0));
    color = mix(color, c1, clamp(white * 1.2 - 0.35 + gleam * 0.7 + glint, 0.0, 1.0));
    // It shuts from the edges to the middle, with a bright border while it grows
    float shut = 1.0 - edge * 0.85 + (n - 0.5) * 0.35 + (1.0 - top) * (vPlace.y - 0.6) * 0.4;
    float there = smoothstep(0.0, 0.06, built * 1.35 - shut);
    float border = line(built * 1.35 - shut, 0.07) * (1.0 - smoothstep(0.85, 1.0, built));
    float glow = gleam * 0.55 * (0.4 + 0.6 * top) + glint * 1.3 + border * 1.2;
    gl_FragColor = screen(color * cover * (0.75 + white * 0.6) + c1 * glow, cover) * vec4(vec3(there), there);
}`;

// Bare rock with layers: each side its own brightness
export const ROCK_SHADER = FACET_HEAD + `
void main(){
    float n = fbm(vPlace.xy * 5.0 + seed), layer = smoothstep(0.35, 0.65, noise(vec2(vPlace.y * 9.0 + n * 1.5, seed)));
    float light = 0.28 + 0.85 * lit();
    vec3 color = mix(c2, c1, layer * 0.45 + n * 0.35) * light;
    // Lit by the glow in the ground at its foot
    color = mix(c3, color, smoothstep(0.0, 0.45, vPlace.y + 0.15));
    gl_FragColor = screen(color, 1.0) * t;
}`;

// The ground tears open: x runs along the rift. t: how far it is open. k: how much of it is left
export const RIFT_SHADER = HEAD + `
void main(){
    float x = vUv.x * 2.0 - 1.0, y = vUv.y * 2.0 - 1.0;
    float way = (noise(vec2(vUv.x * 9.0, seed)) - 0.5) * 0.75 + (noise(vec2(vUv.x * 27.0, seed + 4.0)) - 0.5) * 0.3;
    float rough = (noise(vec2(vUv.x * 60.0, y * 5.0 + seed)) - 0.5) * 0.07;
    float reach = smoothstep(0.0, 0.18, t * 1.2 - abs(x));
    float wide = (0.05 + 0.27 * pow(1.0 - abs(x), 0.7)) * reach * k;
    float d = y - way + rough;
    float open = smoothstep(0.02, -0.02, abs(d) - wide) * step(0.004, wide);
    // Broken earth along both sides; the far wall of the rift is seen, glowing deep down
    float lip = smoothstep(wide + 0.16 * reach * k, wide, abs(d) + (noise(vec2(vUv.x * 40.0, y * 9.0)) - 0.5) * 0.1) * step(0.004, wide) * (1.0 - open);
    float depth = clamp((d + wide) / max(0.001, 2.0 * wide), 0.0, 1.0);
    vec3 inside = mix(c2 * (0.6 + 0.5 * noise(vec2(vUv.x * 50.0, y * 14.0))), vec3(0.015, 0.008, 0.005), smoothstep(1.0, 0.72, depth));
    inside += c3 * line(depth - 0.3, 0.3) * (0.5 + 0.7 * fbm(vec2(vUv.x * 14.0 - time, y * 3.0))) * 0.9;
    vec3 earth = mix(c2 * 0.7, c1 * 0.85, smoothstep(0.35, 0.7, noise(vec2(vUv.x * 70.0, y * 16.0))));
    float cover = max(open, lip * 0.9);
    gl_FragColor = screen(mix(earth * lip * 0.9, inside, open), cover);
}`;

// A swarm of bats in one mesh. own: when it starts (s), how long it flies (s), its size (m), its own rhythm
export const BAT_VERTEX = `
attribute vec3 start, way; attribute vec4 own;
uniform float age, size;
varying vec2 at; varying float beat, there;
void main(){
    float t = (age - own.x) / own.y;
    float go = clamp(t, 0.0, 1.0), seconds = go * own.y;
    vec3 p = start + way * (go * 0.55 + go * go * 0.75) * own.y;
    p.x += sin(seconds * 6.0 + own.w) * size * 0.16;
    p.y += sin(seconds * 9.0 + own.w * 2.0) * size * 0.07;
    there = step(0.0, t) * smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.72, t);
    beat = sin(seconds * 24.0 + own.w);
    at = position.xy;
    vec4 seen = modelViewMatrix * vec4(p, 1.0);
    float lean = sin(seconds * 5.0 + own.w) * 0.3 + clamp(way.x / size, -1.5, 1.5) * -0.22;
    seen.xy += mat2(cos(lean), sin(lean), -sin(lean), cos(lean)) * position.xy * own.z * 0.5 * (0.5 + 0.7 * go);
    gl_Position = projectionMatrix * seen;
}`;

// Black, with a red light along the edges of its wings; "beat" folds the wings up and down
export const BAT_SHADER = SCREEN + `
varying vec2 at; varying float beat, there;
void main(){
    float x = abs(at.x) / (0.72 + 0.28 * abs(beat)), y = at.y - x * beat * 0.42;
    // The wing: a high bend near the body and a pointed tip, scallops below
    float top = 0.20 + 0.30 * sin(min(x, 1.0) * 2.6) - 0.34 * x * x;
    float low = -0.06 - 0.10 * abs(sin(x * 9.4)) + 0.18 * x * x;
    float wing = min(min(top - y, y - low), 0.98 - x);
    float body = 0.17 - length(vec2(at.x * 1.15, (at.y - 0.02) * 0.55));
    float head = 0.115 - length(at - vec2(0.0, 0.2));
    float ears = min(0.4 - at.y - abs(abs(at.x) - 0.075) * 3.2, at.y - 0.2);
    float d = max(max(wing, body), max(head, ears));
    float inside = smoothstep(-0.012, 0.012, d), rim = exp(-d * d * 900.0) + 0.35 * exp(-max(0.0, -d) * 14.0) * (1.0 - inside);
    float eyes = smoothstep(0.03, 0.012, length(vec2(abs(at.x) - 0.045, at.y - 0.21)));
    vec3 color = vec3(0.03, 0.005, 0.012) * inside + vec3(0.95, 0.10, 0.10) * rim * 0.75 + vec3(1.0, 0.35, 0.2) * eyes;
    vec4 c = screen(color, inside * 0.96);
    gl_FragColor = c * there;
}`;
