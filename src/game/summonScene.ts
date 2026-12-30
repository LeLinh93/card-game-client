import {volumeOf} from "../volume";
import {
    AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, Group, LinearFilter, Mesh, MeshBasicMaterial, NormalBlending,
    PerspectiveCamera, PlaneGeometry, Points, Scene, ShaderMaterial, Texture, VideoTexture, WebGLRenderer
} from "three";
import {Hero, SUMMON_SOUND} from "./heroes";
import {numbers} from "./cracks";

// The scene in seconds: light gathers, the card turns up in a flash, the hero steps out of it while
// they speak, goes back in, the card rises and slams onto its zone
const GATHER = 0.95;
const FACING = 1.75;
const OUT = 2.2;
const BACK_IN = 3.85;
const RISE = 4.05;
const DIVE = 4.32;
const IMPACT = 4.55;
const END = 5.6;
const VOICE = 1.3;
// The music and the hits are one sound, made to these times
const SOUND_VOLUME = 0.8;

// The card in the scene's units: 100 px of the template each; the view is VIEW units high
const CARD = {width:4, height:7.1};
const VIEW = 10.4;
// The picture on the card template (components/card.css): 370 px wide from the 60th px down
const ART_WIDTH = 3.7;
const ART_TOP = CARD.height / 2 - 0.6;

const clamp = (v:number) => Math.min(1, Math.max(0, v));
const ramp = (t:number, from:number, to:number) => clamp((t - from) / (to - from));
const smooth = (v:number) => v * v * (3 - 2 * v);
const easeOut = (v:number) => 1 - Math.pow(1 - v, 3);
const easeIn = (v:number) => v * v * v;
// Goes a little too far, then settles
const overshoot = (v:number) => 1 + 2.4 * Math.pow(v - 1, 3) + 1.4 * Math.pow(v - 1, 2);
const mix = (a:number, b:number, v:number) => a + (b - a) * v;

const PLAIN_VERTEX = `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

// The board darkens, and rays turn slowly behind the card
const DARK_FRAGMENT = `
varying vec2 vUv;
uniform float dark, rays, time, aspect, flash;
uniform vec3 light, deep;
float hash(float n){ return fract(sin(n * 91.7) * 4375.5); }
float ring(float a){ float i = floor(a), f = fract(a); return mix(hash(mod(i, 48.0)), hash(mod(i + 1.0, 48.0)), f * f * (3.0 - 2.0 * f)); }
void main(){
    vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
    float r = length(p), a = atan(p.y, p.x) / 6.28318 + 0.5;
    float beams = pow(ring(a * 48.0 + time * 0.8), 2.0) * 0.65 + pow(ring(a * 48.0 - time * 1.1 + 13.0), 3.0) * 0.6;
    float glow = exp(-r * 4.6) * 0.75 + beams * exp(-r * 2.9) * 0.95;
    vec3 color = mix(vec3(0.012, 0.012, 0.028), deep * 0.09, exp(-r * 2.4) * rays);
    color += (deep * 0.8 * glow + light * glow * glow * 0.55) * rays;
    color += light * flash * exp(-r * 2.2) * 1.6 + vec3(flash * 0.45);
    gl_FragColor = vec4(color, clamp(dark * (0.84 + r * 0.22) + flash * 0.4, 0.0, 1.0));
}`;

// The moving picture, where the card's frame leaves a window
const ART_FRAGMENT = `
varying vec2 vUv;
uniform sampler2D video, frame;
uniform vec4 window;
uniform float dim;
void main(){
    float hole = 1.0 - texture2D(frame, window.xy + vUv * window.zw).a;
    vec3 color = texture2D(video, vec2(vUv.x, 0.5 + clamp(vUv.y, 0.004, 0.996) * 0.5)).rgb;
    gl_FragColor = vec4(color * dim, hole);
}`;

// Only the hero, with a rim of light around them; they fade out at the bottom, where the picture ends
const HERO_FRAGMENT = `
varying vec2 vUv;
uniform sampler2D video;
uniform float show, rim;
uniform vec3 light;
float matte(vec2 p){
    vec2 edge = smoothstep(vec2(0.0), vec2(0.03), p) * smoothstep(vec2(0.0), vec2(0.03), 1.0 - p);
    return smoothstep(0.12, 0.88, texture2D(video, vec2(p.x, clamp(p.y, 0.004, 0.996) * 0.5)).r) * edge.x * edge.y;
}
void main(){
    float m = matte(vUv), around = 0.0;
    for(int i = 0; i < 12; i++){
        float a = float(i) * 0.5236;
        around += matte(vUv + vec2(cos(a), sin(a)) * 0.012) + matte(vUv + vec2(cos(a), sin(a)) * 0.026) * 0.6;
    }
    around = clamp(around / 19.2 * 1.7, 0.0, 1.0);
    vec3 color = texture2D(video, vec2(vUv.x, 0.5 + clamp(vUv.y, 0.004, 0.996) * 0.5)).rgb;
    float foot = smoothstep(0.02, 0.2, vUv.y);
    float glow = around * (1.0 - m) * rim;
    gl_FragColor = vec4(mix(light, color * 1.06, m / max(m + glow, 0.001)), (m + glow) * show * foot);
}`;

// A band of light runs over the card
const SHINE_FRAGMENT = `
varying vec2 vUv;
uniform float at, white;
uniform vec3 light;
void main(){
    float d = vUv.x * 0.6 + vUv.y - at;
    float band = exp(-d * d * 90.0) * 0.55 + exp(-d * d * 900.0) * 0.4;
    gl_FragColor = vec4(mix(light, vec3(1.0), white), clamp(band + white, 0.0, 1.0));
}`;

const SPARK_VERTEX = `
attribute float size;
attribute vec4 tint;
varying vec4 vTint;
uniform float pixels;
void main(){
    vTint = tint;
    vec4 at = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * pixels / -at.z;
    gl_Position = projectionMatrix * at;
}`;
const SPARK_FRAGMENT = `
varying vec4 vTint;
void main(){
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float glow = pow(max(0.0, 1.0 - r), 2.2) + smoothstep(0.35, 0.0, r) * 0.8;
    gl_FragColor = vec4(vTint.rgb, clamp(glow, 0.0, 1.0) * vTint.a);
}`;

interface Spark{
    kind:"gather" | "burst" | "ember" | "hit";
    angle:number;
    far:number;
    start:number;
    life:number;
    size:number;
    rise:number;
    warm:number;
}

function sparks():Spark[]{
    const n = numbers(77);
    const list:Spark[] = [];
    const add = (kind:Spark["kind"], count:number, start:()=>number, life:()=>number, size:()=>number)=>{
        for(let i = 0; i < count; i++){
            list.push({kind, angle:n() * Math.PI * 2, far:n(), start:start(), life:life(), size:size(), rise:n(), warm:n()});
        }
    };
    add("gather", 620, ()=>n() * 0.52, ()=>0.38 + n() * 0.16, ()=>0.12 + Math.pow(n(), 3) * 0.5);
    add("burst", 260, ()=>GATHER + n() * 0.05, ()=>0.5 + n() * 0.9, ()=>0.1 + Math.pow(n(), 3) * 0.6);
    add("ember", 110, ()=>GATHER + n() * 2.2, ()=>1 + n() * 1.2, ()=>0.06 + n() * 0.12);
    add("hit", 190, ()=>IMPACT + n() * 0.05, ()=>0.35 + n() * 0.7, ()=>0.08 + n() * 0.2);
    return list;
}

export interface SummonParts{
    hero:Hero;
    video:HTMLVideoElement;
    // The card's front as in the hand, its frame (with the window for the picture) and its back
    front:HTMLCanvasElement;
    frame:HTMLImageElement | HTMLCanvasElement;
    back:HTMLImageElement | HTMLCanvasElement;
    // Where its zone is on the page
    zone:()=>DOMRect;
}

// The full-screen summon of a hero, drawn over the match in its own canvas. It is a function of the
// time, so any moment can be shown (draw).
export class SummonScene{
    private renderer:WebGLRenderer;
    private scene = new Scene();
    private camera = new PerspectiveCamera(30, 1, 0.1, 100);
    private card = new Group();
    private textures:Texture[] = [];
    private dark:ShaderMaterial;
    private art:ShaderMaterial;
    private figure:ShaderMaterial;
    private figureMesh:Mesh;
    private shine:ShaderMaterial;
    private darkMesh:Mesh;
    private points:Points;
    private list = sparks();
    private name:HTMLDivElement;
    private moving:VideoTexture;
    private shown = -1;
    private frameRequest:number = null;
    private audio:HTMLAudioElement[] = [];
    private timers:number[] = [];
    private resize = ()=>{this.fit()};

    constructor(private holder:HTMLElement, private parts:SummonParts){
        const {hero, video} = parts;
        this.renderer = new WebGLRenderer({alpha:true, antialias:true, powerPreference:"high-performance"});
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.domElement.className = "summon-canvas";
        holder.appendChild(this.renderer.domElement);
        this.name = document.createElement("div");
        this.name.className = "summon-name";
        holder.appendChild(this.name);

        const light = new Color(hero.light), deep = new Color(hero.deep);
        const shader = (fragmentShader:string, uniforms:Record<string, any>, add = false)=>new ShaderMaterial({
            vertexShader:PLAIN_VERTEX, fragmentShader, transparent:true, depthTest:false, depthWrite:false,
            blending:add ? AdditiveBlending : NormalBlending,
            uniforms:Object.fromEntries(Object.entries({light, deep, ...uniforms}).map(([k, value]) => [k, {value}])),
        });
        const put = (into:Group | Scene, width:number, height:number, material:any, order:number, z = 0)=>{
            const mesh = new Mesh(new PlaneGeometry(width, height), material);
            mesh.renderOrder = order;
            mesh.position.z = z;
            mesh.frustumCulled = false;
            into.add(mesh);
            return mesh;
        };
        const picture = (source:any)=>{
            const texture = new CanvasTexture(source);
            texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
            this.textures.push(texture);
            return texture;
        };

        this.dark = shader(DARK_FRAGMENT, {dark:0, rays:0, time:0, aspect:1, flash:0});
        this.darkMesh = put(this.scene, 1, 1, this.dark, 0);

        // The card: its back, its front with the moving picture in the window, and the shine
        const back = put(this.card, CARD.width, CARD.height, new MeshBasicMaterial({map:picture(parts.back), transparent:true, depthTest:false}), 2);
        back.rotation.y = Math.PI;
        put(this.card, CARD.width, CARD.height, new MeshBasicMaterial({map:picture(parts.front), transparent:true, depthTest:false}), 2);
        const moving = new VideoTexture(video);
        moving.minFilter = moving.magFilter = LinearFilter;
        moving.generateMipmaps = false;
        this.textures.push(moving);
        this.moving = moving;
        const height = ART_WIDTH * (video.videoHeight / 2) / video.videoWidth;
        const y = ART_TOP - height / 2;
        const window4 = {x:(CARD.width - ART_WIDTH) / 2 / CARD.width, y:(ART_TOP - height + CARD.height / 2) / CARD.height, z:ART_WIDTH / CARD.width, w:height / CARD.height};
        this.art = shader(ART_FRAGMENT, {video:moving, frame:picture(parts.frame), window:window4, dim:1});
        put(this.card, ART_WIDTH, height, this.art, 3, 0.002).position.y = y;
        this.shine = shader(SHINE_FRAGMENT, {at:-1, white:0}, true);
        put(this.card, CARD.width, CARD.height, this.shine, 4, 0.004);
        // The hero grows out of the card from the bottom of the picture
        this.figure = shader(HERO_FRAGMENT, {video:moving, show:0, rim:0});
        const geometry = new PlaneGeometry(ART_WIDTH, height);
        geometry.translate(0, height / 2, 0);
        this.figureMesh = new Mesh(geometry, this.figure);
        this.figureMesh.renderOrder = 6;
        this.figureMesh.position.y = y - height / 2;
        this.card.add(this.figureMesh);
        this.scene.add(this.card);

        const geometry2 = new BufferGeometry();
        geometry2.setAttribute("position", new BufferAttribute(new Float32Array(this.list.length * 3), 3));
        geometry2.setAttribute("size", new BufferAttribute(new Float32Array(this.list.length), 1));
        geometry2.setAttribute("tint", new BufferAttribute(new Float32Array(this.list.length * 4), 4));
        this.points = new Points(geometry2, new ShaderMaterial({vertexShader:SPARK_VERTEX, fragmentShader:SPARK_FRAGMENT, transparent:true, depthTest:false, depthWrite:false, blending:AdditiveBlending, uniforms:{pixels:{value:1}}}));
        this.points.renderOrder = 5;
        this.points.frustumCulled = false;
        this.scene.add(this.points);
        this.fit();
        window.addEventListener("resize", this.resize);
    }

    // The words on the name bar
    setName(name:string){
        const title = document.createElement("span"), big = document.createElement("strong");
        title.textContent = this.parts.hero.title;
        big.textContent = name;
        this.name.replaceChildren(title, big);
        if(this.parts.hero.line){
            const line = document.createElement("q");
            line.textContent = this.parts.hero.line;
            this.name.appendChild(line);
        }
    }

    private fit(){
        const {clientWidth:width, clientHeight:height} = this.holder;
        this.renderer.setSize(width, height, false);
        this.camera.aspect = width / Math.max(1, height);
        // On a narrow screen the card still fits across
        const high = Math.max(VIEW, 6 / this.camera.aspect);
        this.camera.position.z = high / 2 / Math.tan(this.camera.fov / 2 * Math.PI / 180);
        this.camera.updateProjectionMatrix();
        this.darkMesh.scale.set(high * this.camera.aspect * 1.02, high * 1.02, 1);
        this.dark.uniforms.aspect.value = this.camera.aspect;
        (this.points.material as ShaderMaterial).uniforms.pixels.value = height * this.renderer.getPixelRatio() / 2 / Math.tan(this.camera.fov / 2 * Math.PI / 180);
        this.high = high;
    }
    private high = VIEW;

    // The zone in the scene's units
    private zone(){
        const view = this.holder.getBoundingClientRect();
        const rect = this.parts.zone() || new DOMRect(view.left + view.width / 2, view.top + view.height / 2, 80, 60);
        const unit = this.high / view.height;
        return {
            x:(rect.left + rect.width / 2 - view.left - view.width / 2) * unit,
            y:-(rect.top + rect.height / 2 - view.top - view.height / 2) * unit,
            width:rect.width * unit,
            // How flat the board looks from here
            flat:rect.height / rect.width,
        };
    }

    // Shows the scene at a moment
    draw(t:number){
        const zone = this.zone();
        // Each new picture of the video, without waiting for the browser to report it: it can be late with the first
        const video = this.parts.video, picture = Math.floor(video.currentTime * 24);
        if(video.readyState >= 2 && picture !== this.shown){
            this.shown = picture;
            this.moving.needsUpdate = true;
        }
        const u = this.dark.uniforms;
        u.time.value = t;
        u.dark.value = smooth(ramp(t, 0, 0.45)) * (1 - smooth(ramp(t, DIVE, IMPACT + 0.25)));
        u.rays.value = smooth(ramp(t, 0.1, GATHER + 0.25)) * (1 - smooth(ramp(t, RISE, IMPACT)));
        u.flash.value = Math.exp(-Math.pow((t - GATHER) * (t < GATHER ? 9 : 5), 2)) + 0.5 * Math.exp(-Math.pow((t - IMPACT) * (t < IMPACT ? 30 : 8), 2));

        // The card
        const up = ramp(t, GATHER, FACING);
        const lift = easeOut(ramp(t, RISE, DIVE));
        const dive = easeIn(ramp(t, DIVE, IMPACT));
        const out = smooth(ramp(t, FACING - 0.05, OUT)) * (1 - smooth(ramp(t, BACK_IN, RISE)));
        const still = Math.sin((t - FACING) * 1.5) * ramp(t, FACING, OUT) * (1 - lift);
        this.card.visible = t > GATHER && t < IMPACT;
        this.card.position.set(
            mix(0, zone.x, dive),
            mix(mix(-3.4, -0.15, easeOut(up)) + lift * 0.9 - out * 0.85, zone.y, dive),
            mix(lift * 2.2, 0, dive),
        );
        this.card.rotation.set(mix(-0.06 * still - lift * 0.3, -1.05, dive), (1 - easeOut(up)) * -Math.PI * 3 + still * 0.13, (1 - easeOut(up)) * 0.35);
        this.card.scale.setScalar(mix(mix(0.12, 1, clamp(up * 1.6) < 1 ? overshoot(clamp(up * 1.6)) : 1), zone.width / CARD.width, dive));
        this.shine.uniforms.at.value = mix(-0.2, 1.8, ramp(t, FACING - 0.1, FACING + 0.75));
        this.shine.uniforms.white.value = (1 - easeOut(ramp(t, GATHER, GATHER + 0.4))) * 0.9 + Math.pow(dive, 2) * 0.55;
        // The picture behind the hero goes darker while they stand in front of it
        this.art.uniforms.dim.value = 1 - out * 0.5;
        this.figure.uniforms.show.value = ramp(out, 0, 0.12);
        this.figure.uniforms.rim.value = out * 0.9;
        this.figureMesh.visible = out > 0;
        this.figureMesh.position.z = 0.01 + out * 1.1;
        this.figureMesh.scale.setScalar(1 + out * 0.6 + ramp(t, OUT, BACK_IN) * 0.05 * out);

        this.moveSparks(t, zone);
        const named = easeOut(ramp(t, FACING + 0.05, OUT)) * (1 - ramp(t, BACK_IN, BACK_IN + 0.18));
        this.name.style.opacity = String(named);
        this.name.style.setProperty("--in", String(named));
        this.renderer.render(this.scene, this.camera);
    }

    private moveSparks(t:number, zone:{x:number, y:number, width:number, flat:number}){
        const geometry = this.points.geometry;
        const at = geometry.getAttribute("position") as BufferAttribute;
        const size = geometry.getAttribute("size") as BufferAttribute;
        const tint = geometry.getAttribute("tint") as BufferAttribute;
        const light = this.dark.uniforms.light.value as Color, deep = this.dark.uniforms.deep.value as Color;
        this.list.forEach((s, i)=>{
            const p = (t - s.start) / s.life;
            if(p <= 0 || p >= 1){
                size.setX(i, 0);
                return;
            }
            let x = 0, y = 0, z = 0, shown = 1;
            if(s.kind === "gather"){
                // A spiral into the middle, faster and faster
                const r = (3 + s.far * 6) * (1 - easeIn(p) * 0.98);
                const a = s.angle + easeIn(p) * 4.5 + p * 1.2;
                x = Math.cos(a) * r;
                y = Math.sin(a) * r * 0.62 - 0.6;
                shown = smooth(clamp(p * 4)) * (0.35 + p * 0.65);
            }
            else if(s.kind === "burst"){
                const r = easeOut(p) * (2 + s.far * 6.5);
                x = Math.cos(s.angle) * r;
                y = Math.sin(s.angle) * r * 0.8 - 0.4 - p * p * 0.8;
                z = s.rise * 3 * p;
                shown = 1 - p;
            }
            else if(s.kind === "ember"){
                // Rise around the card
                x = Math.cos(s.angle) * (2.4 + s.far * 3.6) + Math.sin(p * 5 + s.warm * 6) * 0.25;
                y = -4.6 + s.rise * 3 + p * 5;
                z = Math.sin(s.angle) * 1.5;
                shown = Math.sin(Math.PI * p) * 0.8 * (1 - ramp(t, DIVE, IMPACT));
            }
            else{
                const r = easeOut(p) * zone.width * (0.5 + s.far * 1.9);
                x = zone.x + Math.cos(s.angle) * r;
                y = zone.y + Math.sin(s.angle) * r * zone.flat + Math.sin(Math.PI * p) * s.rise * zone.width * 0.7;
                shown = 1 - p * p;
            }
            at.setXYZ(i, x, y, z);
            size.setX(i, s.size * (s.kind === "hit" ? Math.max(0.35, zone.width / 1.7) : 1));
            const w = s.warm * 0.8;
            tint.setXYZW(i, mix(light.r, deep.r, w), mix(light.g, deep.g, w), mix(light.b, deep.b, w), shown);
        });
        at.needsUpdate = size.needsUpdate = tint.needsUpdate = true;
    }

    private sound(url:string, volume:number):HTMLAudioElement{
        const audio = new Audio(url);
        audio.volume = volume * volumeOf("sound");
        this.audio.push(audio);
        return audio;
    }

    // Plays it. onImpact: the card has hit its zone; the promise is done once the scene is over.
    // A click or Escape goes straight to the card's fall.
    play(onImpact:()=>void):Promise<void>{
        // So that the hero moves at the right moment, e.g. looks up as they start to speak
        this.parts.video.currentTime = this.parts.hero.from;
        this.parts.video.play().catch(()=>{});
        this.sound(SUMMON_SOUND, SOUND_VOLUME).play().catch(()=>{});
        if(this.parts.hero.voice){
            const voice = this.sound(this.parts.hero.voice, 1);
            this.timers.push(window.setTimeout(()=>{voice.play().catch(()=>{})}, VOICE * 1000));
        }
        let start = performance.now(), hit = false;
        return new Promise((resolve)=>{
            const skip = (e:Event)=>{
                if(e instanceof KeyboardEvent && e.key !== "Escape"){
                    return;
                }
                const t = (performance.now() - start) / 1000;
                if(t > 0.25 && t < RISE){
                    start -= (RISE - t) * 1000;
                    this.quiet();
                }
            };
            const finish = ()=>{
                cancelAnimationFrame(this.frameRequest);
                clearTimeout(limit);
                this.holder.removeEventListener("pointerdown", skip);
                window.removeEventListener("keydown", skip);
                if(!hit){
                    hit = true;
                    onImpact();
                }
                resolve();
            };
            this.holder.addEventListener("pointerdown", skip);
            window.addEventListener("keydown", skip);
            // In a background tab no frames are drawn: the match goes on all the same
            const limit = window.setTimeout(finish, END * 1000 + 1500);
            const step = ()=>{
                const t = (performance.now() - start) / 1000;
                if(!hit && t >= IMPACT){
                    hit = true;
                    onImpact();
                }
                if(t >= END){
                    finish();
                    return;
                }
                this.draw(t);
                this.frameRequest = requestAnimationFrame(step);
            };
            step();
        });
    }

    private quiet(){
        this.timers.forEach(timer => clearTimeout(timer));
        this.audio.forEach(audio => audio.pause());
    }

    // stopSound: leaving the match; otherwise the voice may finish its line
    dispose(stopSound = false){
        cancelAnimationFrame(this.frameRequest);
        if(stopSound){
            this.quiet();
        }
        window.removeEventListener("resize", this.resize);
        this.scene.traverse((o)=>{
            const mesh = o as Mesh;
            if(mesh.geometry){
                mesh.geometry.dispose();
                (mesh.material as MeshBasicMaterial).dispose();
            }
        });
        this.textures.forEach(texture => texture.dispose());
        this.renderer.dispose();
        this.renderer.forceContextLoss();
        this.renderer.domElement.remove();
        this.name.remove();
    }
}
