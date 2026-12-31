import {AdditiveBlending, Box3, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, DirectionalLight, DoubleSide, Group, IUniform, LatheGeometry, LinearEncoding, Mesh, Object3D, PerspectiveCamera, PlaneGeometry, Quaternion, Raycaster, RepeatWrapping, ShaderMaterial, Texture, TextureLoader, Vector2, Vector3, Vector4, VideoTexture, sRGBEncoding} from "three";
import {Engine3D} from "./Engine3D";
import {dimSurroundings, makeDust, smokeCanvas} from "./lighting";
import plateImage from "../img/vampire/plate.webp";
import plateNormalImage from "../img/vampire/plate_n.webp";
import clothImage from "../img/vampire/cloth.webp";
import clothNormalImage from "../img/vampire/cloth_n.webp";
import clothFrontImage from "../img/vampire/cloth_front.webp";
import skyImage from "../img/vampire/sky.webp";
import towersImage from "../img/vampire/towers.webp";
import loopVideo from "../img/vampire/sky_loop.mp4";
import loopFirstImage from "../img/vampire/sky_first.webp";
import endTurnImage from "../img/board/end_turn.webp";

import {keepPlaying} from "./keepPlaying";

// A play area made of paintings, for a camera that always looks from the same side. Light, shadow and mood
// are in the paint. What stands on the board keeps its 3D model, with one big painting laid over all of
// them from where the camera is; cloth, towers and sky are flat pictures behind and before them.

// Where the painting was made from (tools/_card_art/vboard/guide.png), and its shape
const VIEW = {
    position:new Vector3(-0.008852856304410763, 0.4775760221444959, 0.316785923897309),
    turn:new Quaternion(-0.46174768974796576, 0.0017740110223364353, 0.0009234916855439661, 0.8870090591760692),
    fov:25,
    aspect:2,
};
const FLOOR = ["Floor_Out", "Floor_Out001", "Floor_Out002"];
const PAINTED = [...FLOOR, "R_polySurface12", "polySurface9", "Stair", "polySurface26", "Sphere", "Sphere001", "polySurface20", "polySurface20001"];
const PAINTED_GROUPS = ["Graveyard", "Graveyard001"];
// The corridors below, the glass over the avatars and the old holders
const GONE = ["detail", "pCube2", "pCube53", "Av", "Av1", "pTorus37", "Flag1", "Flag2", "Flag1001", "Flag2001"];
// Fires that flicker over the paint: place in the painting (0 to 1, from the lower left) and strength
const FIRES = [new Vector4(0.1, 0.8, 1, 0), new Vector4(0.9, 0.8, 1, 2.1), new Vector4(0.08, 0.2, 0.8, 4.4), new Vector4(0.92, 0.2, 0.8, 5.7)];
// How far the camera is from each flat picture, in m
const FAR = {sky:1.5, towers:1.05, mist:0.8, frontMist:0.42};

// A looping video moves the clouds and candles behind the board.
// How it differs from its first frame, added to the sharp paintings; it was made from the frame below their top 5%
const MOVED = `
uniform sampler2D film, first; uniform float playing;
vec3 moved(vec2 at){
    float down = (((1.0 - at.y) * 986.0 - 48.0) / 938.0 - 0.0053) / 0.9894;
    vec2 p = vec2(at.x, 1.0 - down);
    vec3 now = texture2D(film, p).rgb;
    now = mix(now / 12.92, pow((now + 0.055) / 1.055, vec3(2.4)), step(0.04045, now));
    return (now - texture2D(first, p).rgb) * smoothstep(0.0, 0.02, down) * playing;
}`;

const NOISE = `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`;
// The moonlight dims a little where a cloud passes, and the fires warm the sides that face them
const LIT = NOISE + `
uniform sampler2D normals; uniform float time; uniform vec4 fires[4];
vec3 lit(vec3 paint, vec2 at){
    vec3 n = normalize(texture2D(normals, at).xyz * 2.0 - 1.0);
    float cloud = noise(at * vec2(3.0, 1.6) + vec2(time * 0.045, time * 0.012));
    vec3 color = paint * (0.86 + 0.24 * cloud);
    for(int i = 0; i < 4; i++){
        vec2 to = (fires[i].xy - at) * vec2(2.0, 1.0);
        float flicker = 0.75 + 0.25 * noise(vec2(time * 5.0 + fires[i].w * 9.0, fires[i].w)) + 0.12 * sin(time * 1.3 + fires[i].w);
        color += paint * vec3(1.0, 0.52, 0.2) * fires[i].z * flicker * max(0.0, dot(n, normalize(vec3(to, 0.16)))) * exp(-dot(to, to) * 14.0);
    }
    return color;
}`;

export interface PaintedBoard{
    // Puts a cut-out avatar (transparent around it) into a side's ring
    setAvatar(side:"player" | "opponent", picture:HTMLImageElement):void;
    // How strongly the outline of a side's avatar glows red, 0 to 1
    setGlow(side:"player" | "opponent", level:number):void;
    stop():void;
}

export async function paintedBoard(engine:Engine3D):Promise<PaintedBoard>{
    const render = engine.engine.services.render;
    const scene = render.scene;
    const loader = new TextureLoader();
    const load = async(url:string, color = true)=>{
        const map = await loader.loadAsync(url);
        map.encoding = color ? sRGBEncoding : LinearEncoding;
        map.anisotropy = 4;
        return map;
    };
    const [plate, plateNormals, cloth, clothNormals, clothFront, sky, towers, endTurn] = await Promise.all([
        load(plateImage), load(plateNormalImage, false), load(clothImage), load(clothNormalImage, false), load(clothFrontImage, false), load(skyImage), load(towersImage), load(endTurnImage)]);
    endTurn.flipY = false;
    endTurn.needsUpdate = true;
    const undo:(()=>void)[] = [plate, plateNormals, cloth, clothNormals, clothFront, sky, towers, endTurn].map(map => ()=>map.dispose());
    const time = {value:0};
    const film = async()=>{
        // The still paintings until the video plays, or when the browser can't play it
        const playing = {value:0};
        const video = document.createElement("video");
        Object.assign(video, {src:loopVideo, muted:true, loop:true, playsInline:true});
        const first = await load(loopFirstImage), map = new VideoTexture(video);
        video.addEventListener("timeupdate", ()=>{playing.value = 1}, {once:true});
        video.play().catch(e => console.warn("The background video couldn't play", e));
        const leave = keepPlaying(video);
        undo.push(()=>{
            leave();
            video.pause();
            video.removeAttribute("src");
            map.dispose();
            first.dispose();
        });
        return {film:{value:map}, first:{value:first}, playing};
    };

    const eye = new PerspectiveCamera(VIEW.fov, VIEW.aspect, 0.05, 50);
    eye.position.copy(VIEW.position);
    eye.quaternion.copy(VIEW.turn);
    eye.updateMatrixWorld(true);
    const ahead = new Vector3(0, 0, -1).applyQuaternion(VIEW.turn);
    const depthOf = (p:Vector3) => p.clone().sub(VIEW.position).dot(ahead);
    const heightAt = (distance:number) => 2 * distance * Math.tan(VIEW.fov * Math.PI / 360);

    // The models under the painting
    const paint = new ShaderMaterial({
        uniforms:{map:{value:plate}, normals:{value:plateNormals}, time, fires:{value:FIRES}},
        vertexShader:"attribute vec4 seen; varying vec4 vSeen; void main(){ vSeen = seen; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader:LIT + "uniform sampler2D map; varying vec4 vSeen; void main(){ vec2 at = vSeen.xy / vSeen.w * 0.5 + 0.5; gl_FragColor = vec4(lit(texture2D(map, at).rgb, at), 1.0); }",
        side:DoubleSide, toneMapped:false,
    });
    undo.push(()=>paint.dispose());
    scene.updateMatrixWorld(true);
    const named = (names:string[]) => names.map(n => scene.getObjectByName(n)).filter(Boolean) as Object3D[];
    const models:Mesh[] = named(PAINTED).filter(o => (o as Mesh).isMesh) as Mesh[];
    scene.traverse((o)=>{
        if((o as Mesh).isMesh && /^pCube8/.test(o.name)){
            models.push(o as Mesh);
        }
    });
    named(PAINTED_GROUPS).forEach(g => g.traverse((o)=>{
        if((o as Mesh).isMesh){
            models.push(o as Mesh);
        }
    }));
    models.forEach((mesh)=>{
        const {geometry, material} = mesh;
        mesh.geometry = seenFrom(mesh, eye);
        mesh.material = paint;
        undo.push(()=>{
            mesh.geometry.dispose();
            mesh.geometry = geometry;
            mesh.material = material;
        });
    });
    const corridors:Object3D[] = [];
    scene.traverse((o)=>{
        if(/^pCube(3|4|5|5\d|60|61)$/.test(o.name)){
            corridors.push(o);
        }
    });
    [...named(GONE), ...corridors].forEach((o)=>{
        const {visible} = o;
        o.visible = false;
        undo.push(()=>{o.visible = visible});
    });

    const group = new Group();
    group.name = "painted board";
    scene.add(group);
    undo.push(()=>group.removeFromParent());

    // A flat picture that fills the painting's frame at this distance. part: the piece of its height it shows
    const picture = (distance:number, uniforms:Record<string, IUniform>, fragment:string, {order, wide = VIEW.aspect, size = 1, part = [0, 1], solid = false, front = false}:
        {order:number, wide?:number, size?:number, part?:[number, number], solid?:boolean, front?:boolean})=>{
        const height = heightAt(distance) * size;
        const geometry = new PlaneGeometry(height * wide, height * (part[1] - part[0]));
        const uv = geometry.attributes.uv as BufferAttribute;
        for(let i = 0; i < uv.count; i++){
            uv.setY(i, part[0] + uv.getY(i) * (part[1] - part[0]));
        }
        const material = new ShaderMaterial({
            uniforms:{time, ...uniforms}, transparent:!solid, depthWrite:false, depthTest:!front, toneMapped:false,
            vertexShader:"varying vec2 at; void main(){ at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
            fragmentShader:fragment,
        });
        const mesh = new Mesh(geometry, material);
        mesh.position.copy(VIEW.position).addScaledVector(ahead, distance).add(new Vector3(0, height * ((part[0] + part[1]) / 2 - 0.5), 0).applyQuaternion(VIEW.turn));
        mesh.quaternion.copy(VIEW.turn);
        mesh.renderOrder = order;
        mesh.raycast = ()=>{};
        group.add(mesh);
        undo.push(()=>{
            geometry.dispose();
            material.dispose();
        });
        return mesh;
    };

    const filmed = await film();
    picture(FAR.sky, {map:{value:sky}, ...filmed}, MOVED + `uniform sampler2D map; varying vec2 at; void main(){ gl_FragColor = vec4(texture2D(map, at).rgb + moved(at), 1.0); }`, {order:-30, wide:2.4, size:1.1, solid:true});
    const smoke = new CanvasTexture(smokeCanvas());
    smoke.wrapS = smoke.wrapT = RepeatWrapping;
    undo.push(()=>smoke.dispose());
    // Mist: two sheets of smoke sliding over each other; "where" keeps it off the board
    const mist = (distance:number, order:number, color:number, strength:number, speed:number, scale:number, where = "1.0")=>picture(distance,
        {map:{value:smoke}, color:{value:new Color(color)}, strength:{value:strength}},
        `uniform sampler2D map; uniform vec3 color; uniform float strength, time; varying vec2 at; void main(){
            vec2 p = at * vec2(2.4, 1.0) * ${scale.toFixed(2)};
            float a = texture2D(map, p + vec2(time * ${speed.toFixed(4)}, time * 0.0012)).a, b = texture2D(map, p * 0.63 + vec2(-time * ${(speed * 0.6).toFixed(4)}, 0.37)).a;
            gl_FragColor = vec4(color, clamp((a * 0.6 + b * 0.8) * strength * (${where}), 0.0, 1.0)); }`, {order, wide:2.4, size:1.1});
    picture(FAR.towers, {map:{value:towers}, ...filmed}, NOISE + MOVED + `uniform sampler2D map; uniform float time; varying vec2 at; void main(){
        vec4 c = texture2D(map, at); c.rgb = max(c.rgb + moved(at), 0.0); float warm = smoothstep(0.08, 0.4, c.r - c.b);
        gl_FragColor = vec4(c.rgb * (1.0 + warm * (0.9 + 0.7 * noise(vec2(time * 4.0, floor(at.x * 24.0) * 7.0)))), c.a); }`, {order:-28, wide:2.4, size:1.1});
    mist(FAR.mist, -27, 0x7d90a3, 0.36, -0.009, 0.42, "0.35 + 0.65 * smoothstep(0.75, 0.1, at.y)");

    // The cloth hangs over the corners: the far ones and the near ones each at their own distance
    // Before the stone only where the cloth reaches past it (front); the whole cloth lies behind the stone, so no gap between the posts shows the mist
    const clothPaint = (front:boolean) => LIT + `uniform sampler2D map, over; varying vec2 at; void main(){
        float sway = sin(time * 0.9 + at.y * 9.0 + at.x * 5.0) * 0.0009 + sin(time * 0.37 + at.y * 4.0) * 0.0007;
        vec2 p = at${front ? " + vec2(sway, sway * 0.4)" : ""}; vec4 c = texture2D(map, p); gl_FragColor = vec4(lit(c.rgb, p), c.a${front ? " * texture2D(over, p).r" : ""}); }`;
    const clothUniforms = {map:{value:cloth}, over:{value:clothFront}, normals:{value:clothNormals}, fires:{value:FIRES}};
    picture(FAR.mist, clothUniforms, clothPaint(false), {order:-20});
    picture(depthOf(new Vector3(0, 0.014, -0.12)), clothUniforms, clothPaint(true), {order:-6, part:[0.5, 1], front:true});
    picture(depthOf(new Vector3(0, 0.014, 0.09)), clothUniforms, clothPaint(true), {order:-6, part:[0, 0.5], front:true});
    // Wisps before the board's outer edges only
    mist(FAR.frontMist, -5, 0x8c9fb0, 0.45, 0.012, 0.35, "smoothstep(0.30, 0.52, max(abs(at.x - 0.5) * 1.12, 0.62 * smoothstep(0.2, 0.0, at.y)))");

    // The End Turn button is the same aged gold; its picture gives the relief and the letters
    const button = scene.getObjectByName("BUTTON") as Mesh;
    if(button?.isMesh){
        const {material} = button;
        const gold = new ShaderMaterial({
            uniforms:{map:{value:endTurn}}, side:DoubleSide, toneMapped:false,
            vertexShader:"varying vec3 n, w; varying vec2 at; void main(){ at = uv; n = mat3(modelMatrix) * normal; vec4 p = modelMatrix * vec4(position, 1.0); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }",
            fragmentShader:BUTTON,
        });
        button.material = gold;
        undo.push(()=>{
            button.material = material;
            gold.dispose();
        });
    }

    // The avatars' rings, with the head standing out over the upper rim
    const none = new Texture();
    // Both are as wide as the player's old holder
    const holder = new Box3().setFromObject(avatarMesh(scene.getObjectByName("Av1")) || scene.getObjectByName("Av1"));
    const radius = (holder.max.x - holder.min.x) / 2 * RING_WIDTH;
    const rings = {} as Record<"player" | "opponent", ShaderMaterial>;
    const outlines = {} as Record<"player" | "opponent", Mesh>;
    (["player", "opponent"] as const).forEach((side)=>{
        const old = scene.getObjectByName(side === "player" ? "Av1" : "Av");
        // The new ring lies where the old holder does and is as wide
        const box = new Box3().setFromObject(avatarMesh(old) || old);
        const middle = box.getCenter(new Vector3());
        if(side === "player"){
            // Clear of the front rail, which would hide its lower edge
            middle.z -= radius * 0.28;
        }
        const seat = new Group();
        const below = new Raycaster(new Vector3(middle.x, box.max.y + 0.05, middle.z), new Vector3(0, -1, 0)).intersectObjects(named(FLOOR), false);
        seat.position.set(middle.x, Math.max(...below.map(hit => hit.point.y), below.length ? -Infinity : box.min.y) + 0.0004, middle.z);
        group.add(seat);
        const part = (geometry:BufferGeometry, order:number, material:ShaderMaterial)=>{
            const mesh = new Mesh(geometry, material);
            mesh.renderOrder = order;
            mesh.raycast = ()=>{};
            seat.add(mesh);
            undo.push(()=>{
                geometry.dispose();
                material.dispose();
            });
            return mesh;
        };
        const floor = part(new PlaneGeometry(radius * 3.4, radius * 3.4).rotateX(-Math.PI / 2), -4.4, new ShaderMaterial({
            vertexShader:AT, fragmentShader:"varying vec2 at; void main(){ gl_FragColor = vec4(0.0, 0.0, 0.0, 0.75 * smoothstep(1.0, 0.5, length(at) )); }",
            transparent:true, depthWrite:false, toneMapped:false,
        }));
        floor.position.set(radius * 0.12, 0, radius * 0.1);
        part(new CircleGeometry(radius * 0.8, 48).rotateX(-Math.PI / 2), -4.3, new ShaderMaterial({
            vertexShader:AT, fragmentShader:"varying vec2 at; void main(){ gl_FragColor = vec4(vec3(0.010, 0.011, 0.014) * (1.0 + 1.5 * smoothstep(0.6, -0.9, at.y)), 1.0); }",
            transparent:true, depthWrite:false, toneMapped:false,
        }));
        part(new LatheGeometry(PROFILE.map(([r, y]) => new Vector2(r * radius, y * radius)), 96), -4.2, new ShaderMaterial({
            vertexShader:"varying vec3 n, w, o; void main(){ o = position; n = mat3(modelMatrix) * normal; vec4 p = modelMatrix * vec4(position, 1.0); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }",
            fragmentShader:GOLD, uniforms:{radius:{value:radius}}, side:DoubleSide, transparent:true, toneMapped:false,
        }));
        const material = new ShaderMaterial({
            uniforms:{face:{value:none}, there:{value:0}, middle:{value:new Vector3(middle.x, seat.position.y + radius * TOP, middle.z)}, radius:{value:radius}},
            transparent:true, depthWrite:false, depthTest:false, toneMapped:false,
            vertexShader:"varying vec2 at; varying vec3 w; void main(){ at = uv; vec4 p = modelMatrix * vec4(position, 1.0); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }",
            fragmentShader:HEAD,
        });
        const head = part(new PlaneGeometry(radius * HEAD_SIZE, radius * HEAD_SIZE), -4.1, material);
        head.quaternion.copy(VIEW.turn);
        head.position.y = radius * TOP;
        // Its lower edge lies hidden behind the front rim
        head.translateY(radius * (HEAD_SIZE / 2 - 0.7));
        rings[side] = material;
        // The glow along its outline, on a bigger plane so that nothing cuts it off
        const outline = part(new PlaneGeometry(radius * HEAD_SIZE * GLOW_ROOM, radius * HEAD_SIZE * GLOW_ROOM), -4.05, new ShaderMaterial({
            uniforms:{...material.uniforms, level:{value:0}, size:{value:radius * HEAD_SIZE}}, transparent:true, blending:AdditiveBlending, depthWrite:false, depthTest:false, toneMapped:false,
            vertexShader:"varying vec2 at; void main(){ at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
            fragmentShader:OUTLINE,
        }));
        outline.quaternion.copy(head.quaternion);
        outline.position.copy(head.position);
        outline.visible = false;
        outlines[side] = outline;
        undo.push(()=>material.uniforms.face.value.dispose());
    });

    // What keeps its own material (the button) stands in cold moonlight
    const moon = new DirectionalLight(0xbcd0ea, 0.5);
    moon.position.set(-0.5, 0.9, -0.55);
    group.add(moon, moon.target);
    undo.push(dimSurroundings(scene, 0.55));
    const dust = makeDust();
    group.add(dust.points);
    undo.push(()=>dust.dispose());

    const settings = render.settings;
    // The corners' shadows are in the paint
    settings.sao.enabled = false;
    settings.bloom.enabled = true;
    settings.bloom.threshold = 1.15;
    settings.bloom.strength = 0.15;
    settings.bloom.radius = 0.6;

    let frame = 0;
    const move = (now:number)=>{
        time.value = now / 1000;
        dust.move(time.value);
        frame = requestAnimationFrame(move);
    };
    if(!window.matchMedia("(prefers-reduced-motion: reduce)").matches){
        frame = requestAnimationFrame(move);
    }
    return {
        setAvatar(side, image){
            const face = new Texture(image);
            face.encoding = sRGBEncoding;
            face.needsUpdate = true;
            rings[side].uniforms.face.value = face;
            rings[side].uniforms.there.value = 1;
        },
        setGlow(side, level){
            outlines[side].visible = level > 0;
            (outlines[side].material as ShaderMaterial).uniforms.level.value = level;
        },
        stop(){
            cancelAnimationFrame(frame);
            undo.reverse().forEach(u => u());
        },
    };
}

// How wide the ring is against the old holder's picture, and its shape from the hollow outwards: how far from the middle, how high
const RING_WIDTH = 1.12;
const PROFILE = [[0.76, 0], [0.77, 0.2], [0.79, 0.23], [0.815, 0.235], [0.825, 0.215], [0.84, 0.215], [0.85, 0.24], [0.9, 0.24], [0.96, 0.17], [1, 0.1], [1, 0]];
const TOP = 0.23;
// The avatar's cut-out, against the ring's radius
const HEAD_SIZE = 1.84;
const AT = "varying vec2 at; void main(){ at = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }";
// Aged gold, its light painted on: moon from the upper left, brush strokes along the ring, dark in the groove
const METAL = NOISE + `
vec3 gold(vec3 m, vec3 v, float brush){
    vec3 moon = normalize(vec3(-0.6, 0.62, -0.5));
    float light = dot(m, moon) + (brush - 0.5) * 0.34;
    vec3 color = mix(vec3(0.040, 0.022, 0.009), vec3(0.29, 0.165, 0.055), smoothstep(-0.15, 0.6, light));
    color = mix(color, vec3(0.80, 0.57, 0.26), smoothstep(0.62, 1.02, light) * 0.85);
    return color + vec3(0.80, 0.70, 0.50) * pow(max(0.0, dot(m, normalize(moon + v))), 26.0) * (0.25 + 0.5 * brush);
}`;
const BUTTON = METAL + `
uniform sampler2D map; varying vec3 n, w; varying vec2 at;
void main(){
    vec3 v = normalize(cameraPosition - w), m = normalize(n); if(dot(m, v) < 0.0) m = -m;
    float tone = sqrt(dot(texture2D(map, at).rgb, vec3(0.3, 0.6, 0.1)));
    // Bright rims catch the moon, the plate between them stays darker so that the letters stand out
    vec3 color = gold(m, v, 0.2 + tone * 0.8) * (0.30 + 1.05 * smoothstep(0.45, 0.95, tone));
    gl_FragColor = vec4(mix(vec3(0.006, 0.005, 0.004), color, smoothstep(0.16, 0.34, tone)), 1.0);
}`;
const GOLD = METAL + `
uniform float radius; varying vec3 n, w, o;
void main(){
    vec3 v = normalize(cameraPosition - w), m = normalize(n); if(dot(m, v) < 0.0) m = -m;
    float turn = atan(o.z, o.x), r = length(o.xz) / radius;
    float brush = noise(vec2(turn * 5.0 + 20.0, r * 38.0)) * 0.6 + noise(vec2(turn * 17.0 + 60.0, r * 70.0)) * 0.4;
    vec3 color = gold(m, v, brush);
    color *= 1.0 - 0.7 * smoothstep(0.022, 0.006, abs(r - 0.832));
    color *= 0.45 + 0.55 * smoothstep(0.0, 0.16, o.y / radius);
    gl_FragColor = vec4(color, 1.0);
}`;
// As seen through the ring's top, the body stays inside the hollow; only the head, towards the far side, rises over the rim
const SHAPE = `
uniform sampler2D face; uniform float there, radius; uniform vec3 middle;
// The part of the picture that shows at this place; away: how far towards the far side of the ring it is
vec4 shape(vec2 at, vec3 w, out float away){
    vec4 c = texture2D(face, at);
    vec3 way = w - cameraPosition;
    vec2 q = (cameraPosition + way * (middle.y - cameraPosition.y) / way.y - middle).xz / radius;
    vec2 back = normalize(middle.xz - cameraPosition.xz);
    away = dot(q, back);
    float aside = abs(dot(q, vec2(-back.y, back.x)));
    float wide = away < 0.36 ? sqrt(max(0.0, 0.585 - away * away)) : mix(0.675, 0.8, smoothstep(0.36, 0.62, away));
    float inside = 1.0 - smoothstep(wide - 0.012, wide + 0.008, aside);
    vec2 edge = step(vec2(0.0), at) * step(at, vec2(1.0));
    return vec4(c.rgb, c.a * there * inside * edge.x * edge.y);
}`;
const HEAD = SHAPE + `
varying vec2 at; varying vec3 w;
void main(){
    float away; vec4 c = shape(at, w, away);
    gl_FragColor = vec4(c.rgb * mix(0.45, 1.0, smoothstep(-0.75, -0.2, away)), c.a);
}`;
// How much bigger the outline's plane is than the picture
const GLOW_ROOM = 1.4;
// How much of the figure lies around each place tells how near its outline is. The glow fades out where the body sinks into the ring.
const OUTLINE = SHAPE + `
uniform mat4 modelMatrix; uniform float level, size; varying vec2 at;
float there_(vec2 p, out float away){ return shape(p, (modelMatrix * vec4((p - 0.5) * size, 0.0, 1.0)).xyz, away).a; }
void main(){
    vec2 p = (at - 0.5) * ${GLOW_ROOM.toFixed(1)} + 0.5;
    float away, other, near = 0.0, wide = 0.0;
    float self = there_(p, away);
    for(int i = 0; i < 16; i++){
        float turn = float(i) * 0.3927;
        vec2 way = vec2(cos(turn), sin(turn));
        near += there_(p + way * 0.016, other) / 16.0;
        wide += (there_(p + way * 0.035, other) + there_(p + way * 0.065, other) + there_(p + way * 0.1, other)) / 48.0;
    }
    float line = smoothstep(0.0, 0.45, near) * smoothstep(1.0, 0.6, near);
    float halo = smoothstep(0.0, 0.5, wide) * (1.0 - self) + 0.45 * self * smoothstep(1.0, 0.55, wide);
    vec3 color = vec3(1.0, 0.03, 0.015) * halo * 1.1 + vec3(1.0, 0.16, 0.08) * line * 1.2;
    gl_FragColor = vec4(color * level * smoothstep(-0.5, 0.0, away), 1.0);
}`;

function avatarMesh(holder:Object3D):Mesh{
    let found:Mesh = null;
    holder.traverse((o)=>{
        if((o as Mesh).isMesh && /^Avatar/.test(o.name)){
            found = o as Mesh;
        }
    });
    return found;
}

// Remembers where each corner of the mesh is in the painting. It stays with the mesh when that moves.
function seenFrom(mesh:Mesh, eye:PerspectiveCamera){
    const geometry = mesh.geometry.clone();
    const position = geometry.attributes.position as BufferAttribute;
    const seen = new Float32Array(position.count * 4);
    const p = new Vector4();
    for(let i = 0; i < position.count; i++){
        p.set(position.getX(i), position.getY(i), position.getZ(i), 1).applyMatrix4(mesh.matrixWorld).applyMatrix4(eye.matrixWorldInverse).applyMatrix4(eye.projectionMatrix);
        p.toArray(seen, i * 4);
    }
    geometry.setAttribute("seen", new BufferAttribute(seen, 4));
    return geometry;
}
