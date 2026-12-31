import {
    BufferAttribute, BufferGeometry, CanvasTexture, DirectionalLight, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, PointLight, Points, PointsMaterial,
    RepeatWrapping, Scene, Texture, Vector3
} from "three";
import {Engine3D} from "./Engine3D";

// The light of the play area, a hall deep in a dungeon: soft light on the board, brightest in its
// middle and dark in the corners, and below it corridors in a pale, cold mist over a black depth. The project's
// own scene only has the even light of its surroundings.
export const LIGHT = {
    // How much is left of the even light of the surroundings
    surroundings:0.5,
    // Soft light from the upper left, for the shape of the walls and props
    side:{color:0xf2f0ff, power:0.16, position:new Vector3(-0.5, 0.9, -0.55)},
    // Over the middle of the board
    middle:{color:0xfff2e0, power:0.75, distance:0.42, decay:1.6, position:new Vector3(-0.005, 0.2, -0.02)},
    // Below the board
    depth:{color:0x8db4d6, power:1.25, distance:1.1, decay:1.6, position:new Vector3(0, -0.24, -0.35)},
    // A pale veil on the floor, strongest in the middle: it calms the floor's pattern behind the cards
    floor:{color:0xa3b4c0, opacity:0.1},
    // The floor's corners get this much darker
    corners:0.85,
};
// The smoke's layers, from the deepest up: height (m), how thick, how fast it drifts (parts of its
// picture per second) and its colour (in linear light, so it looks brighter than written)
const SMOKE = [
    {y:-0.3, opacity:0.28, drift:[0.0035, 0.0012], size:1.1, color:0x16222e},
    {y:-0.2, opacity:0.42, drift:[-0.0045, 0.002], size:0.9, color:0x2a3d4e},
    {y:-0.1, opacity:0.34, drift:[0.006, -0.0016], size:0.75, color:0x4a6378},
];
// Black layers under the board: height (m) and how much each hides. The corridors lie at -0.2 and -0.34;
// what is under them sinks into black.
const DARK = [[-0.23, 0.08], [-0.26, 0.1], [-0.29, 0.12], [-0.32, 0.12], [-0.352, 0.65], [-0.39, 0.85], [-0.44, 1]];
// The layers below the board are drawn from the deepest up, before the board's own see-through parts
const depthOrder = (y:number) => -20 + y * 10;
const DUST = 45;

// Adds the light to the scene and keeps it moving; returns what takes it away again
export function lightScene(engine:Engine3D):()=>void{
    const render = engine.engine.services.render;
    const scene:Scene = render.scene;
    const group = new Group();
    group.name = "match lighting";
    const side = new DirectionalLight(LIGHT.side.color, LIGHT.side.power);
    side.position.copy(LIGHT.side.position);
    const point = ({color, power, distance, decay, position}:typeof LIGHT.middle)=>{
        const light = new PointLight(color, power, distance, decay);
        light.position.copy(position);
        return light;
    };
    const depth = point(LIGHT.depth);
    group.add(side, side.target, point(LIGHT.middle), depth);

    const floorMap = floorTexture();
    const floor = flat(0.285, 0.185, new MeshBasicMaterial({map:floorMap, color:LIGHT.floor.color, transparent:true, opacity:LIGHT.floor.opacity, depthWrite:false, toneMapped:false}));
    // On the floor, under the zones and cards
    floor.position.set(0, 0.0002, -0.02);
    floor.renderOrder = -2;
    group.add(floor);

    const cornerMap = cornerTexture();
    const corners = flat(0.3, 0.195, new MeshBasicMaterial({map:cornerMap, transparent:true, opacity:LIGHT.corners, depthWrite:false, toneMapped:false}));
    corners.position.set(-0.005, 0.0003, -0.02);
    corners.renderOrder = -1;
    group.add(corners);
    const restore = dimSurroundings(scene, LIGHT.surroundings);

    const smokeMap = smokeCanvas();
    const smoke = SMOKE.map(({y, opacity, size, color})=>{
        const map = new CanvasTexture(smokeMap);
        map.wrapS = map.wrapT = RepeatWrapping;
        map.repeat.set(2.8 / size, 2.6 / size);
        const layer = flat(2.8, 2.6, new MeshBasicMaterial({map, color, transparent:true, opacity, depthWrite:false, toneMapped:false}));
        layer.position.set(0, y, -0.25);
        layer.renderOrder = depthOrder(y);
        group.add(layer);
        return {map, layer};
    });
    const dark = DARK.map(([y, opacity])=>{
        const layer = flat(2.8, 2.6, new MeshBasicMaterial({color:0x000000, transparent:true, opacity, depthWrite:false, toneMapped:false}));
        layer.position.set(0, y, -0.25);
        layer.renderOrder = depthOrder(y);
        group.add(layer);
        return layer;
    });
    const dust = makeDust();
    group.add(dust.points);
    scene.add(group);

    const settings = render.settings;
    // Corners and the ground under objects get darker
    settings.sao.enabled = true;
    // Only what is brighter than white glows: magic and light on metal
    settings.bloom.enabled = true;
    settings.bloom.threshold = 1.15;
    settings.bloom.strength = 0.15;
    settings.bloom.radius = 0.6;

    let frame = 0;
    const move = (now:number)=>{
        const t = now / 1000;
        smoke.forEach(({map}, i)=>{
            map.offset.set(SMOKE[i].drift[0] * t + i * 0.37, SMOKE[i].drift[1] * t + i * 0.61);
        });
        depth.intensity = LIGHT.depth.power * (1 + 0.12 * Math.sin(t * 0.6) + 0.06 * Math.sin(t * 1.7));
        dust.move(t);
        frame = requestAnimationFrame(move);
    };
    if(!window.matchMedia("(prefers-reduced-motion: reduce)").matches){
        frame = requestAnimationFrame(move);
    }
    return ()=>{
        cancelAnimationFrame(frame);
        group.removeFromParent();
        restore();
        [floor, corners, ...dark, ...smoke.map(s => s.layer)].forEach((mesh)=>{
            mesh.geometry.dispose();
            (mesh.material as MeshBasicMaterial).dispose();
        });
        [floorMap, cornerMap, ...smoke.map(s => s.map)].forEach(map => map.dispose());
        dust.dispose();
    };
}

// A sheet lying flat, which the pointer never hits
function flat(width:number, depth:number, material:MeshBasicMaterial):Mesh{
    const geometry = new PlaneGeometry(width, depth);
    geometry.rotateX(-Math.PI / 2);
    material.side = DoubleSide;
    const mesh = new Mesh(geometry, material);
    mesh.raycast = ()=>{};
    return mesh;
}

function canvas2d(size:number){
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    return {canvas, g:canvas.getContext("2d")};
}

function blob(g:CanvasRenderingContext2D, x:number, y:number, r:number, strength:number){
    const soft = g.createRadialGradient(x, y, 0, x, y, r);
    soft.addColorStop(0, "rgba(255,255,255," + strength + ")");
    soft.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = soft;
    g.fillRect(x - r, y - r, r * 2, r * 2);
}

function floorTexture():Texture{
    const {canvas, g} = canvas2d(512);
    blob(g, 256, 256, 256, 1);
    return new CanvasTexture(canvas);
}

// Clear in the middle, black in the corners
function cornerTexture():Texture{
    const {canvas, g} = canvas2d(512);
    const shade = g.createRadialGradient(256, 256, 90, 256, 256, 340);
    shade.addColorStop(0, "rgba(0,0,0,0)");
    shade.addColorStop(0.55, "rgba(0,0,0,0.4)");
    shade.addColorStop(1, "rgba(0,0,0,1)");
    g.fillStyle = shade;
    g.fillRect(0, 0, 512, 512);
    return new CanvasTexture(canvas);
}

// Turns down the even light the project's materials take from their surroundings; returns the undo
export function dimSurroundings(scene:Scene, part:number):()=>void{
    const before = new Map<{value:number}, number>();
    scene.traverse((o)=>{
        const mesh = o as Mesh;
        if(mesh.isMesh){
            [].concat(mesh.material as any).forEach((material:any)=>{
                const light = material.uniforms && material.uniforms.envMapIntensity;
                if(light && !before.has(light)){
                    before.set(light, light.value);
                    light.value *= part;
                }
            });
        }
    });
    return ()=>before.forEach((value, light)=>{light.value = value});
}

// Smoke that repeats without a seam: every puff is also drawn over the opposite edges
export function smokeCanvas():HTMLCanvasElement{
    const size = 1024;
    const {canvas, g} = canvas2d(size);
    // The same smoke every match
    let seed = 7;
    const random = ()=>(seed = seed * 16807 % 2147483647) / 2147483647;
    const puff = (x:number, y:number, r:number, strength:number)=>{
        [-size, 0, size].forEach(dx => [-size, 0, size].forEach((dy)=>{
            if(x + dx + r > 0 && x + dx - r < size && y + dy + r > 0 && y + dy - r < size){
                blob(g, x + dx, y + dy, r, strength);
            }
        }));
    };
    // Wisps: puffs along curving paths, small and thin at the ends
    for(let i = 0; i < 15; i++){
        let x = random() * size, y = random() * size, angle = random() * 6.3;
        const steps = 30 + random() * 30, wide = 18 + random() * 55;
        for(let s = 0; s < steps; s++){
            const bulge = Math.sin(Math.PI * s / steps);
            puff((x + size) % size, (y + size) % size, 12 + wide * bulge * (0.7 + random() * 0.5), 0.05);
            angle += (random() - 0.5) * 0.7;
            x = (x + Math.cos(angle) * 16 + size) % size;
            y = (y + Math.sin(angle) * 16 + size) % size;
        }
    }
    return canvas;
}

// Fine dust floating in the light over the board
export function makeDust(){
    const place = new Float32Array(DUST * 3);
    const seeds = Array.from({length:DUST}, ()=>({x:(Math.random() - 0.5) * 0.4, y:0.01 + Math.random() * 0.12, z:-0.14 + Math.random() * 0.24, phase:Math.random() * 7}));
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(place, 3));
    const {canvas, g} = canvas2d(32);
    blob(g, 16, 16, 16, 1);
    const map = new CanvasTexture(canvas);
    const material = new PointsMaterial({map, size:0.0014, color:0xdfe8f2, transparent:true, opacity:0.4, depthWrite:false, toneMapped:false});
    const points = new Points(geometry, material);
    points.frustumCulled = false;
    points.raycast = ()=>{};
    const move = (t:number)=>{
        seeds.forEach((s, i)=>{
            place[i * 3] = s.x + Math.sin(t * 0.11 + s.phase) * 0.02;
            place[i * 3 + 1] = s.y + Math.sin(t * 0.17 + s.phase * 2) * 0.012;
            place[i * 3 + 2] = s.z + Math.cos(t * 0.09 + s.phase) * 0.02;
        });
        geometry.attributes.position.needsUpdate = true;
    };
    move(0);
    return {points, move, dispose:()=>{geometry.dispose(); material.dispose(); map.dispose()}};
}
