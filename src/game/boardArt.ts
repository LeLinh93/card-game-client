import {BufferAttribute, BufferGeometry, Color, Mesh, MirroredRepeatWrapping, Scene, sRGBEncoding, Texture, TextureLoader, Vector3} from "three";
import floorImage from "../img/board/floor.webp";
import stoneImage from "../img/board/stone.webp";
import brickImage from "../img/board/brick.webp";
import bronzeImage from "../img/board/bronze.webp";
import flagRedImage from "../img/board/flag_red.webp";
import flagBlueImage from "../img/board/flag_blue.webp";
import endTurnImage from "../img/board/end_turn.webp";

// Our own paintings on the play area's models, instead of the project's textures.
interface Paint{
    // An object with the material to paint; everything that shares the material is painted too
    object:string;
    image?:string;
    // How a painting lies on the models: "own" by the model's own layout, "above" once over the whole
    // object seen from above, a number for a pattern that repeats every so many metres
    lie?:"own" | "above" | number;
    // What the painting is multiplied with (or the plain colour), in linear light
    color?:[number, number, number];
    roughness?:number;
    metalness?:number;
}
export const PAINT:Paint[] = [
    {object:"Floor_Out", image:floorImage, lie:"above", color:[0.46, 0.46, 0.46]},
    // The rail, pillars and tombstones
    {object:"R_polySurface12", image:stoneImage, lie:0.1, color:[0.14, 0.14, 0.14]},
    // The outer wall and the bridge
    {object:"polySurface9", image:brickImage, lie:0.2, color:[0.2, 0.2, 0.2]},
    // The corridors below
    {object:"group6_pCube28", image:brickImage, lie:0.3, color:[0.05, 0.05, 0.05]},
    // The horns, rings and the line around the floor
    {object:"Floor_Out002", image:bronzeImage, lie:0.05, color:[0.5, 0.54, 0.6], roughness:0.42, metalness:1},
    // The bowl and the avatars' frames, with their engraved circles
    {object:"Sphere", image:bronzeImage, lie:"own", color:[0.5, 0.54, 0.6], roughness:0.36, metalness:1},
    {object:"pPlane1", image:flagRedImage, lie:"own", color:[0.75, 0.75, 0.75]},
    {object:"pPlane2", image:flagBlueImage, lie:"own", color:[0.75, 0.75, 0.75]},
    {object:"BUTTON", image:endTurnImage, lie:"own", color:[0.55, 0.57, 0.6], roughness:0.55, metalness:0.6},
    // The chains: dark iron
    {object:"pTorus37", color:[0.055, 0.05, 0.045], roughness:0.45},
];

// Paints the play area; returns what takes the paint off again
export async function paintBoard(scene:Scene):Promise<()=>void>{
    const loader = new TextureLoader();
    const pictures = new Map<string, Promise<Texture>>();
    PAINT.forEach(({image})=>{
        if(image && !pictures.has(image)){
            pictures.set(image, loader.loadAsync(image).then((map)=>{
                map.encoding = sRGBEncoding;
                map.flipY = false;
                map.anisotropy = 8;
                // A pattern's repeats are mirrored, so they join without a seam
                map.wrapS = map.wrapT = MirroredRepeatWrapping;
                return map;
            }));
        }
    });
    await Promise.all(pictures.values());

    const undo:(()=>void)[] = [];
    for(const paint of PAINT){
        const model = scene.getObjectByName(paint.object) as Mesh;
        const material = model && model.material as any;
        const uniforms = material && material.uniforms;
        if(!uniforms || !uniforms.diffuse){
            continue;
        }
        const map = paint.image ? await pictures.get(paint.image) : null;
        const before = {map:material.map, mapValue:uniforms.map && uniforms.map.value, color:(uniforms.diffuse.value as Color).clone(),
                        roughness:uniforms.roughness?.value, metalness:uniforms.metalness?.value};
        if(map){
            uniforms.map.value = map;
            // Tells three.js to build the material with a picture where it had none
            material.map = map;
            material.needsUpdate = true;
        }
        if(paint.color){
            uniforms.diffuse.value.setRGB(...paint.color);
        }
        if(paint.roughness !== undefined){
            uniforms.roughness.value = paint.roughness;
        }
        if(paint.metalness !== undefined){
            uniforms.metalness.value = paint.metalness;
        }
        undo.push(()=>{
            if(map){
                uniforms.map.value = before.mapValue;
                material.map = before.map;
                material.needsUpdate = true;
            }
            uniforms.diffuse.value.copy(before.color);
            uniforms.roughness.value = before.roughness;
            uniforms.metalness.value = before.metalness;
        });
        if(map && paint.lie !== "own"){
            const sharing:Mesh[] = [];
            scene.traverse((o)=>{
                if((o as Mesh).isMesh && (o as Mesh).material === material){
                    sharing.push(o as Mesh);
                }
            });
            sharing.forEach((mesh)=>{
                const geometry = mesh.geometry;
                mesh.geometry = paint.lie === "above" ? laidFromAbove(mesh) : wrapped(mesh, paint.lie as number);
                undo.push(()=>{
                    mesh.geometry.dispose();
                    mesh.geometry = geometry;
                });
            });
        }
    }
    return ()=>{
        undo.reverse().forEach(u => u());
        pictures.forEach(p => p.then(map => map.dispose()));
    };
}

// The corners of a mesh in the scene
function corners(mesh:Mesh, geometry:BufferGeometry):Vector3[]{
    const position = geometry.attributes.position as BufferAttribute;
    return Array.from({length:position.count}, (_, i) => new Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld));
}

// The picture once over the whole mesh, seen from above
function laidFromAbove(mesh:Mesh):BufferGeometry{
    const geometry = mesh.geometry.clone();
    const points = corners(mesh, geometry);
    const xs = points.map(p => p.x), zs = points.map(p => p.z);
    const left = Math.min(...xs), top = Math.min(...zs);
    const width = Math.max(...xs) - left, depth = Math.max(...zs) - top;
    geometry.setAttribute("uv", new BufferAttribute(new Float32Array(points.flatMap(p => [(p.x - left) / width, (p.z - top) / depth])), 2));
    return geometry;
}

// The picture as a pattern of the same size everywhere: every face takes it from the side it faces
function wrapped(mesh:Mesh, size:number):BufferGeometry{
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const points = corners(mesh, geometry);
    const uv = new Float32Array(points.length * 2);
    const side = new Vector3(), other = new Vector3();
    for(let i = 0; i + 2 < points.length; i += 3){
        const [a, b, c] = [points[i], points[i + 1], points[i + 2]];
        side.subVectors(b, a).cross(other.subVectors(c, a));
        const x = Math.abs(side.x), y = Math.abs(side.y), z = Math.abs(side.z);
        [a, b, c].forEach((p, k)=>{
            // The picture's top is up on walls, and away from the player on level faces
            uv[(i + k) * 2] = (x > y && x > z ? p.z : p.x) / size;
            uv[(i + k) * 2 + 1] = (y >= x && y >= z ? p.z : -p.y) / size;
        });
    }
    geometry.setAttribute("uv", new BufferAttribute(uv, 2));
    return geometry;
}
