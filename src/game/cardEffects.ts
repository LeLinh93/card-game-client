import {
    AddEquation, BufferGeometry, CanvasTexture, Color, CustomBlending, DoubleSide, Float32BufferAttribute, FrontSide, Material, Matrix4, Mesh, Object3D, OneFactor, OneMinusSrcAlphaFactor,
    PerspectiveCamera, PlaneGeometry, Points, Quaternion, Scene, ShaderMaterial, SphereGeometry, Texture, Vector3, ZeroFactor
} from "three";
import {cracks} from "./cracks";
import {EffectSource} from "./protocol";
import {FACET_VERTEX, ICE_SHADER, BAT_SHADER, BAT_VERTEX, QUAD_VERTEX, QUADS, QuadShader, RIFT_SHADER, ROCK_SHADER, SHIELD_SHADER, SHIELD_VERTEX, SPARK_SHADER, SPARK_VERTEX, SWORD_SHADER} from "./effectShaders";

// How a skill of a card looks when it hits, from the card's name or else its class and faction
export type Theme = "fire" | "breath" | "meteor" | "arcane" | "spear" | "storm" | "star" | "blood" | "death" | "lightning" | "greenLightning"
    | "sword" | "arrows" | "lightArrow" | "claws" | "venom" | "shell" | "bullets" | "earthquake" | "ruin";

const BY_NAME:Record<string, Theme> = {
    "Arkhalios the Abomination":"greenLightning",
    "Fireball":"fire", "Wrath of Dragons":"fire", "Dragon's Breath":"breath", "Armageddon":"meteor",
    "Arcane bolt":"arcane", "Arcane Spear":"spear", "Wrath of the Grand Magus":"storm",
    "Earthquake":"earthquake", "Starfire":"star", "Dazzling Arrow":"lightArrow", "Poisoned Blade":"venom",
    "Focused Fire":"bullets", "Stonehelm Thunderer":"bullets", "Bombardment":"shell", "Human Catapul":"shell", "Sapper":"shell", "Aether Ballista":"lightArrow", "Brunnmark Bolt Tower":"arrows",
};

export function damageTheme(kind:string, source:EffectSource):Theme{
    if(!source){
        return kind === "magical" ? "lightning" : "arrows";
    }
    // A knight's blow, or a knight ability's, is a sword of light, whatever the card
    if(kind === "physical" && source.class === "knight"){
        return "sword";
    }
    if(BY_NAME[source.name]){
        return BY_NAME[source.name];
    }
    if(kind === "physical"){
        return ({machine:"shell", artisan:"shell", beast:"claws", druid:"claws", rogue:"venom"} as Record<string, Theme>)[source.class] || "arrows";
    }
    if(source.faction === "blutstein"){
        return "blood";
    }
    if(source.faction === "ossara"){
        return "death";
    }
    if(source.class === "dragon"){
        return "fire";
    }
    return source.class === "mage" || source.class === "priest" ? "arcane" : "lightning";
}

export function destroyTheme(source:EffectSource):Theme{
    if(!source){
        return "ruin";
    }
    if(source.class === "knight"){
        return "sword";
    }
    if(BY_NAME[source.name]){
        return BY_NAME[source.name];
    }
    return source.class === "beast" ? "claws" : source.faction === "blutstein" ? "blood" : source.faction === "ossara" ? "death" : "ruin";
}

// Bright, middle and deep
type Palette = [number, number, number];
const FIRE:Palette = [0xfff1b0, 0xff8a1c, 0x8c1402];
const ARCANE:Palette = [0xf1e6ff, 0x9a5cff, 0x2b0f8a];
const EMERALD:Palette = [0xf2fff0, 0x35d98a, 0x04573a];
const STAR:Palette = [0xffffff, 0x7fc4ff, 0x1d3f9e];
const GOLD:Palette = [0xfffbe6, 0xffc552, 0x8a4c08];
const BLOOD:Palette = [0xff7a66, 0xd00f26, 0x4a0010];
const GHOST:Palette = [0xf8ffd8, 0xa9cf6a, 0x1f3a22];
const VENOM:Palette = [0xf0ffc0, 0x7ddc2a, 0x1d4a08];
const CURSED:Palette = [0xeaffd8, 0x4dff5a, 0x06501c];
const NIGHT:Palette = [0x5a1822, 0x26090f, 0x080306];
const NATURE:Palette = [0xf6ffd2, 0x6fcf3f, 0x1c4d12];
const VIOLET:Palette = [0xe9d2ff, 0x8b3fd6, 0x1d0838];
const SMOKE:Palette = [0xb9b2a6, 0x7c756a, 0x2d2a27];
const DUST:Palette = [0xd8c39a, 0xa08558, 0x4f3f28];
const SAND:Palette = [0xffe9b0, 0xd9a552, 0x6e4a1c];
const ICE:Palette = [0xf4fdff, 0x7fd0f5, 0x1f6fa8];
const ROCK:Palette = [0xb09a7c, 0x6d5a46, 0xff7a1e];

type Shape = "dot" | "star" | "leaf" | "drop" | "plus" | "shard" | "flake";
const SHAPES:Shape[] = ["dot", "star", "leaf", "drop", "plus", "shard", "flake"];

// What the board lends the effects
export interface EffectStage{
    scene:Scene;
    camera:PerspectiveCamera;
    // The height of the picture in real pixels, for the size of the sparks
    pixels:()=>number;
    // A field card's width in m
    size:number;
    order:number;
    tween:(duration:number, update:(t:number)=>void)=>Promise<void>;
    shake:(power:number, duration:number)=>void;
}

// A card an effect happens to: where it lies, and the card itself, which jolts when it is hit
export interface EffectTarget{
    at:Vector3;
    object:Object3D;
}

interface SparkOptions{
    count:number;
    colors:Palette;
    shape?:Shape;
    // How wide they start round the middle and how high, in cards
    spread?:number;
    height?:number;
    // Out from the middle and up, in cards per second
    out?:number;
    up?:number;
    gravity?:number;
    swirl?:number;
    pull?:number;
    // Seconds, and the size in cards
    life?:number;
    delay?:number;
    size?:number;
    // They start on a ring instead of anywhere inside
    ring?:boolean;
}

const wait = (ms:number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const easeIn = (t:number) => t * t * t;
const easeOut = (t:number) => 1 - Math.pow(1 - t, 3);
const random = (from:number, to:number) => from + Math.random() * (to - from);
// Up on the screen: away from the player and high above the board
const SKY = new Vector3(0, 0.55, -0.835).normalize();
const FLAT = new Quaternion().setFromRotationMatrix(new Matrix4().makeRotationX(-Math.PI / 2));

// Flat sides from corners: each face is a ring of points, turning left as seen from outside
function facetGeometry(faces:number[][][], place:(p:number[])=>number[] = p => p):BufferGeometry{
    const position:number[] = [], places:number[] = [];
    faces.forEach((face)=>{
        for(let i = 1; i < face.length - 1; i++){
            [face[0], face[i], face[i + 1]].forEach((p)=>{
                position.push(...p);
                places.push(...place(p));
            });
        }
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
    geometry.setAttribute("place", new Float32BufferAttribute(places, 3));
    geometry.computeVertexNormals();
    return geometry;
}

// The sides between two rings of points, the lower one first (both run from +x to +z)
const between = (low:number[][], high:number[][]) => low.map((p, i)=>{
    const j = (i + 1) % low.length;
    return [p, high[i], high[j], low[j]];
});

// A pillar with a point
function spike(foot:number[], lean:number[], wide:number, high:number, sides:number):number[][][]{
    const turned = random(0, 6);
    const ring = (up:number, r:number) => Array.from({length:sides}, (_, i)=>{
        const a = turned + i / sides * Math.PI * 2, w = r * wide * random(0.85, 1.15);
        return [foot[0] + lean[0] * up + Math.cos(a) * w, foot[1] + up * high, foot[2] + lean[1] * up + Math.sin(a) * w];
    });
    const low = ring(0, 1), middle = ring(random(0.55, 0.7), 0.8), tip = [foot[0] + lean[0], foot[1] + high, foot[2] + lean[1]];
    return [...between(low, middle), ...middle.map((p, i) => [p, tip, middle[(i + 1) % sides]])];
}

// A rough slab just round the card, its edges cut off
function iceGeometry():BufferGeometry{
    const outline = [[1, -0.72], [1.03, 0.1], [0.98, 0.78], [0.76, 1], [0.05, 1.03], [-0.74, 0.99], [-1, 0.74], [-1.04, -0.08], [-0.99, -0.75], [-0.72, -1.01], [0.1, -1.04], [0.77, -0.99]];
    const ring = (y:number, size:number, rough:number) => outline.map(([x, z]) => [x * size * random(1 - rough, 1 + rough), y * random(1 - rough, 1), z * size * random(1 - rough, 1 + rough)]);
    const low = ring(0, 1, 0), middle = ring(0.62, 1, 0.012), high = outline.map(([x, z]) => [x * random(0.91, 0.95), 1, z * random(0.91, 0.95)]);
    const block = [...between(low, middle), ...between(middle, high), high.slice().reverse()];
    return facetGeometry(block, ([x, y, z]) => [x, Math.min(1, y), z]);
}

const rockGeometry = () => facetGeometry(spike([0, 0, 0], [random(-0.3, 0.3), random(-0.3, 0.3)], 1, 1, 5));

// The effects of the cards on the board. Each resolves when it has hit, so the new numbers show at that
// moment; what is left of it burns out by itself.
export class CardEffects{
    private textures:Record<string, Texture> = {};

    constructor(private stage:EffectStage){}

    dispose(){
        Object.values(this.textures).forEach(t => t.dispose());
        this.textures = {};
    }

    // from: where the skill comes from (its card on the field, or its player's side)
    async strike(theme:Theme, targets:EffectTarget[], from:Vector3, source:EffectSource):Promise<void>{
        const each = (effect:(target:EffectTarget, i:number)=>Promise<void>, gap = 0) =>
            Promise.all(targets.map(async (target, i)=>{
                await wait(i * gap);
                await effect(target, i);
            })).then(()=>{});
        const many = targets.length > 1;
        switch(theme){
            case "fire": return each(t => this.fireball(t, from), 90);
            case "breath": return this.breath(targets, from);
            case "meteor": return each(t => this.meteor(t), 110);
            case "arcane": return each(t => this.orb(t, from, source && source.faction === "medives" ? EMERALD : ARCANE), 90);
            case "spear": return each(t => this.spear(t, from), 90);
            case "storm": return each(t => this.storm(t), 80);
            case "star": return each(t => this.star(t), 90);
            case "blood": return each(t => this.blood(t, from), 60);
            case "death": return each(t => this.graspOfDeath(t), 60);
            case "sword": return each(t => this.sword(t, source, many), 110);
            case "lightArrow": return each(t => this.lightArrow(t, from), 90);
            case "claws": return each(t => this.claws(t), 80);
            case "venom": return each(t => this.venom(t), 80);
            case "shell": return each(t => this.shell(t), 130);
            case "bullets": return each(t => this.bullets(t, from), 60);
            case "earthquake": return this.earthquake(targets);
            default: return each(t => this.ruin(t), 60);
        }
    }

    // What a skill does to cards without hurting them
    async touch(kind:string, targets:EffectTarget[], source:EffectSource):Promise<void>{
        const all = (effect:(target:EffectTarget)=>Promise<void>) => Promise.all(targets.map(effect)).then(()=>{});
        const faction = source ? source.faction : "";
        switch(kind){
            case "heal": return all(t => faction === "blutstein" ? this.bloodHeal(t) : this.heal(t));
            case "buff": return all(t => this.buff(t, faction === "ossara" ? GHOST : faction === "nythar" ? NATURE : faction === "aetheria" ? STAR : GOLD));
            case "debuff": return all(t => this.debuff(t));
            case "ready": return all(t => this.ready(t, faction === "nythar" ? NATURE : faction === "aetheria" ? STAR : GOLD));
            case "stun": return all(t => source && source.name === "Hammer Quake" ? this.quake(t) : this.stun(t, faction === "ossara" ? SAND : VIOLET));
            case "freeze": return all(t => this.freeze(t));
            case "negate": return all(t => this.puff(t));
            case "counter": return all(t => this.counter(t, faction === "nythar" ? NATURE : STAR));
            case "banish": return all(t => this.swallow(t));
            case "raise": return all(t => this.raise(t));
        }
    }

    // Green power gathers round the card it comes from, before its lightning strikes
    async gather(from:Vector3){
        const S = this.stage.size;
        this.quad("sigil", {at:from, size:S * 2.6, colors:CURSED, life:900});
        this.sparks(from, {count:60, colors:CURSED, spread:1.5, ring:true, height:0.5, out:-1.6, up:0.8, swirl:4, life:0.5, delay:0.15, size:0.12});
        await wait(380);
        this.quad("flash", {at:from, size:S * 2.6, colors:CURSED, life:260, order:4});
        this.quad("ring", {at:from, size:S * 7, colors:CURSED, life:620});
        this.pillar(from, CURSED, S * 1.3, this.roomAbove(from, S, S * 4), 520, 1);
    }

    // Where a green bolt has struck
    scorch(target:EffectTarget){
        const S = this.stage.size;
        this.jolt(target, 0.09);
        this.quad("blast", {at:target.at, size:S * 1.9, colors:CURSED, life:420, order:3});
        this.crack(target.at, CURSED, S * 2, 1100);
        this.sparks(target.at, {count:26, colors:CURSED, spread:0.3, height:0.2, out:2.4, up:2.2, gravity:-5, life:0.7, size:0.11});
    }

    // A swarm of bats bursts out of the card's square and flies off, up and past the player
    bats(at:Vector3){
        const S = this.stage.size, count = 46, corner:number[] = [], start:number[] = [], way:number[] = [], more:number[] = [], index:number[] = [];
        for(let i = 0; i < count; i++){
            const angle = i / count * Math.PI * 2 + random(-0.3, 0.3), far = random(0.05, 0.42) * S, out = random(0.5, 2.4) * S;
            const first = [Math.cos(angle) * far, 0.05 * S, Math.sin(angle) * far * 0.8];
            const speed = [Math.cos(angle) * out, random(1.3, 2.9) * S, Math.sin(angle) * out * 0.7 - random(0.5, 1.8) * S];
            const own = [Math.pow(Math.random(), 1.4) * 0.55, random(0.95, 1.5), random(0.55, 1.15) * S, random(0, 6.28)];
            [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach((c)=>{
                corner.push(c[0], c[1], 0);
                start.push(...first);
                way.push(...speed);
                more.push(...own);
            });
            index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute(corner, 3));
        geometry.setAttribute("start", new Float32BufferAttribute(start, 3));
        geometry.setAttribute("way", new Float32BufferAttribute(way, 3));
        geometry.setAttribute("own", new Float32BufferAttribute(more, 4));
        geometry.setIndex(index);
        const uniforms = {age:{value:0}, size:{value:S}};
        const material = new ShaderMaterial({uniforms, vertexShader:BAT_VERTEX, fragmentShader:BAT_SHADER, side:DoubleSide, ...this.blending()});
        const mesh = new Mesh(geometry, material);
        mesh.position.copy(at);
        mesh.renderOrder = this.stage.order + 7;
        mesh.frustumCulled = false;
        mesh.raycast = ()=>{};
        this.stage.scene.add(mesh);
        this.quad("smoke", {at, size:S * 2.6, colors:NIGHT, life:1200, order:1});
        this.quad("flash", {at, size:S * 2.2, colors:BLOOD, life:380, order:2});
        this.quad("ring", {at, size:S * 4, colors:BLOOD, life:600});
        this.sparks(at, {count:36, colors:BLOOD, spread:0.45, height:0.2, out:1.2, up:2.2, swirl:2, life:0.9, delay:0.3, size:0.1});
        this.stage.tween(2050, (t)=>{uniforms.age.value = t * 2.05}).then(()=>{
            mesh.removeFromParent();
            geometry.dispose();
            material.dispose();
        });
    }

    //the hits------------------------------------------------------------------------------

    private async fireball(target:EffectTarget, from:Vector3){
        const S = this.stage.size, to = target.at.clone().setY(S * 0.15);
        this.quad("sigil", {at:from, size:S * 1.5, colors:FIRE, life:420});
        const ball = this.quad("ball", {at:from, size:S * 1.25, colors:FIRE, life:0, order:3, facing:true});
        const tail = this.strip("flame", FIRE, 2);
        await this.fly(from, to, 430, S * 1.6, (at, before, t)=>{
            ball.mesh.position.copy(at);
            ball.set(t, t * 0.43);
            this.lay(tail.mesh, at.clone().add(before.clone().sub(at).setLength(S * (0.6 + 1.9 * t))), at, S * 0.95);
            tail.set(t, t * 0.43);
            if(Math.random() < 0.6){
                this.sparks(at, {count:2, colors:FIRE, spread:0.15, out:0.4, up:0.3, life:0.35, size:0.12});
            }
        }, easeIn);
        ball.remove();
        tail.remove();
        this.explode(target, FIRE, 1);
    }

    private explode(target:EffectTarget, colors:Palette, power:number, smoke = 1){
        const S = this.stage.size, at = target.at.clone().setY(S * 0.2);
        this.quad("flash", {at, size:S * 4 * power, colors, life:260, order:5, facing:true});
        this.quad("blast", {at, size:S * 2.7 * power, colors, life:760, order:4, facing:true, k:smoke});
        this.quad("ring", {at:target.at, size:S * 4.2 * power, colors, life:480, order:1});
        this.sparks(at, {count:Math.round(34 * power), colors, spread:0.2, out:3.2 * power, up:2.4, gravity:-6, life:0.75, size:0.13});
        this.stage.shake(0.0035 * power, 300);
        this.jolt(target, 0.12 * power);
    }

    // Stones of fire from the sky
    private async meteor(target:EffectTarget){
        const S = this.stage.size, to = target.at.clone().setY(S * 0.1);
        const from = to.clone().addScaledVector(SKY, S * 6).add(new Vector3(random(1.2, 2.4) * S, 0, 0));
        const ball = this.quad("ball", {at:from, size:S * 1.5, colors:FIRE, life:0, order:3, facing:true});
        const tail = this.strip("flame", FIRE, 2);
        await this.fly(from, to, 420, 0, (at, before, t)=>{
            ball.mesh.position.copy(at);
            ball.set(t, t * 0.42);
            this.lay(tail.mesh, from.clone().lerp(at, 0.35), at, S * 1.25);
            tail.set(t, t * 0.42);
        }, t => t * t);
        ball.remove();
        tail.remove();
        this.explode(target, FIRE, 1.15);
    }

    // A wall of fire rolls over the whole side of the board
    private async breath(targets:EffectTarget[], from:Vector3){
        const S = this.stage.size;
        const middle = targets.reduce((sum, t) => sum.add(t.at), new Vector3()).multiplyScalar(1 / targets.length);
        const away = Math.sign(middle.z - from.z) || -1;
        const wave = this.quad("wave", {at:middle, size:1, colors:FIRE, life:0, order:2, k:1});
        const long = S * 5.2, start = middle.z - away * S * 4.2, end = middle.z + away * S * 1.6;
        wave.mesh.scale.set(S * 7.4, long, 1);
        // Its front is at the top of the picture: turned round when it rolls towards the player
        wave.mesh.quaternion.copy(FLAT);
        if(away > 0){
            wave.mesh.quaternion.premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI));
        }
        const hit = new Set<EffectTarget>();
        this.stage.shake(0.002, 900);
        await this.stage.tween(780, (t)=>{
            const z = start + (end - start) * t;
            wave.mesh.position.set(middle.x, S * 0.25, z - away * long * 0.35);
            wave.set(t, t * 0.9);
            wave.level(Math.min(1, t * 5));
            targets.forEach((target)=>{
                if(!hit.has(target) && (z - target.at.z) * away >= 0){
                    hit.add(target);
                    this.quad("blast", {at:target.at.clone().setY(S * 0.2), size:S * 2.1, colors:FIRE, life:760, order:4, facing:true, k:1});
                    this.sparks(target.at, {count:16, colors:FIRE, spread:0.35, out:1.6, up:2.6, gravity:-3, life:0.8, size:0.12});
                    this.jolt(target, 0.1);
                }
            });
        });
        this.stage.tween(320, (t)=>{
            wave.level(1 - t);
            wave.set(1, 0.9 + t * 0.35);
        }).then(wave.remove);
    }

    private async orb(target:EffectTarget, from:Vector3, colors:Palette){
        const S = this.stage.size, to = target.at.clone().setY(S * 0.15);
        this.quad("sigil", {at:from, size:S * 1.7, colors, life:520});
        const orb = this.quad("orb", {at:from, size:S * 0.95, colors, life:0, order:3, facing:true});
        const tail = this.strip("streak", colors, 2);
        await this.fly(from, to, 400, S * 0.9, (at, before, t)=>{
            orb.mesh.position.copy(at);
            orb.set(t, t * 0.4);
            this.lay(tail.mesh, at.clone().add(before.clone().sub(at).setLength(S * 2.2 * Math.min(1, t * 2.5))), at, S * 0.5);
            tail.set(t, t);
            this.sparks(at, {count:1, colors, shape:"star", spread:0.12, out:0.25, life:0.4, size:0.17});
        }, t => t * t);
        orb.remove();
        tail.remove();
        this.burst(target, colors);
    }

    // Magic bursts: a flash, a circle on the ground and stars
    private burst(target:EffectTarget, colors:Palette, power = 1){
        const S = this.stage.size, at = target.at.clone().setY(S * 0.15);
        this.quad("flash", {at, size:S * 3.6 * power, colors, life:340, order:5, facing:true, k:1});
        this.quad("ring", {at:target.at, size:S * 3.4 * power, colors, life:460, order:2});
        this.quad("sigil", {at:target.at, size:S * 1.9 * power, colors, life:620, order:2});
        this.sparks(at, {count:22, colors, shape:"star", spread:0.15, out:2.6 * power, up:0.7, life:0.6, size:0.22});
        this.stage.shake(0.0028 * power, 240);
        this.jolt(target, 0.09 * power);
    }

    // A lance of light forms over the caster, takes aim and goes through the card
    private async spear(target:EffectTarget, from:Vector3){
        const S = this.stage.size, to = target.at.clone().setY(S * 0.1), start = from.clone().setY(S * 0.8);
        const along = to.clone().sub(start).normalize();
        this.quad("sigil", {at:from, size:S * 2.1, colors:EMERALD, life:620});
        const spear = this.textured(this.spearTexture(), EMERALD, 4), tail = this.strip("streak", EMERALD, 3);
        const long = S * 3.1;
        await this.stage.tween(260, (t)=>{
            const tip = start.clone().addScaledVector(along, long * (0.5 - 0.25 * t));
            this.lay(spear.mesh, tip.clone().addScaledVector(along, -long), tip, S * 0.62);
            spear.set(1 - easeOut(t), t);
        });
        await this.stage.tween(150, (t)=>{
            const tip = start.clone().addScaledVector(along, long * 0.25).lerp(to, t * t);
            this.lay(spear.mesh, tip.clone().addScaledVector(along, -long), tip, S * 0.62);
            this.lay(tail.mesh, tip.clone().addScaledVector(along, -long * (1 + t)), tip, S * 0.7);
            spear.set(0, 1 + t);
            tail.set(t, t);
        });
        this.burst(target, EMERALD, 1.15);
        this.stage.tween(520, (t)=>{
            spear.set(t, 2 + t);
            tail.level(1 - t);
        }).then(()=>{
            spear.remove();
            tail.remove();
        });
    }

    // The wrath of the Grand Magus: a circle in the sky, and a pillar comes down out of it
    private async storm(target:EffectTarget){
        const S = this.stage.size, high = target.at.clone().addScaledVector(SKY, S * 3.4);
        this.quad("sigil", {at:target.at, size:S * 2.1, colors:EMERALD, life:900, order:1});
        this.quad("sigil", {at:high, size:S * 1.5, colors:GOLD, life:640, order:3});
        await wait(260);
        const beam = this.strip("streak", EMERALD, 3);
        await this.stage.tween(130, (t)=>{
            this.lay(beam.mesh, high, high.clone().lerp(target.at, t), S * 1.1);
            beam.set(t, t);
        });
        this.burst(target, EMERALD, 1.1);
        this.stage.tween(380, (t)=>{beam.level(Math.pow(1 - t, 2))}).then(beam.remove);
    }

    // A star falls
    private async star(target:EffectTarget){
        const S = this.stage.size, to = target.at.clone().setY(S * 0.1);
        const from = to.clone().addScaledVector(SKY, S * 7).add(new Vector3(-S * 2.2, 0, 0));
        const star = this.quad("flash", {at:from, size:S * 1.7, colors:STAR, life:0, order:4, facing:true, k:1.4});
        const tail = this.strip("streak", STAR, 3);
        this.quad("sigil", {at:target.at, size:S * 2, colors:STAR, life:760, order:1});
        await this.fly(from, to, 430, 0, (at, before, t)=>{
            star.mesh.position.copy(at);
            star.set(0, t);
            this.lay(tail.mesh, from.clone().lerp(at, 0.25), at, S * 0.75);
            tail.set(t, t);
            this.sparks(at, {count:2, colors:t < 0.5 ? STAR : GOLD, shape:"star", spread:0.15, out:0.3, life:0.5, size:0.2});
        }, t => t * t);
        star.remove();
        this.stage.tween(260, (t)=>{tail.level(1 - t)}).then(tail.remove);
        this.quad("flash", {at:to, size:S * 4.6, colors:STAR, life:420, order:5, facing:true, k:2});
        this.quad("ring", {at:target.at, size:S * 4.4, colors:STAR, life:520, order:2});
        this.sparks(to, {count:36, colors:STAR, shape:"star", spread:0.2, out:3, up:1.4, gravity:-2, life:0.9, size:0.26});
        this.sparks(to, {count:14, colors:GOLD, shape:"star", spread:0.2, out:2, up:1.8, gravity:-2, life:1, size:0.2});
        this.stage.shake(0.004, 320);
        this.jolt(target, 0.13);
    }

    // Threads of blood fly together and burst on the card
    private async blood(target:EffectTarget, from:Vector3){
        const S = this.stage.size, to = target.at.clone().setY(S * 0.1);
        this.quad("mist", {at:from, size:S * 1.6, colors:BLOOD, life:520});
        await Promise.all([-1, 0, 1].map(async (side)=>{
            await wait((side + 1) * 45);
            const orb = this.quad("ball", {at:from, size:S * 0.6, colors:BLOOD, life:0, order:3, facing:true});
            const tail = this.strip("streak", BLOOD, 2);
            const bend = new Vector3(side * S * 1.5, S * 0.8, 0);
            await this.fly(from, to, 400, 0, (at, before, t)=>{
                orb.mesh.position.copy(at);
                orb.set(t, t * 0.4);
                this.lay(tail.mesh, at.clone().add(before.clone().sub(at).setLength(S * 1.4 * Math.min(1, t * 2.5))), at, S * 0.38);
                tail.set(t, t);
            }, t => t * t, bend);
            orb.remove();
            tail.remove();
        }));
        this.quad("flash", {at:to, size:S * 3, colors:BLOOD, life:300, order:5, facing:true, k:0.6});
        this.quad("blast", {at:to, size:S * 2.2, colors:BLOOD, life:560, order:4, facing:true, k:0.5});
        this.quad("ring", {at:target.at, size:S * 3, colors:BLOOD, life:420, order:2});
        this.sparks(to, {count:26, colors:BLOOD, shape:"drop", spread:0.2, out:2.3, up:2.4, gravity:-9, life:0.6, size:0.17});
        this.jolt(target, 0.1);
    }

    // Hands of bone come out of the ground round the card and close on it
    private async graspOfDeath(target:EffectTarget){
        const S = this.stage.size;
        this.quad("mist", {at:target.at, size:S * 2.5, colors:GHOST, life:1150, order:1});
        const hands = [-1, 1, -1, 1].map((side, i)=>{
            const back = i < 2;
            const hand = this.textured(this.handTexture(), GHOST, back ? 2 : 4);
            const foot = target.at.clone().add(new Vector3(side * S * (back ? 0.52 : 0.62), 0, S * (back ? -0.2 : 0.5)));
            return {hand, side, foot, late:i * 0.05};
        });
        const lay = (up:number, close:number, gone:number)=>{
            hands.forEach(({hand, side, foot, late})=>{
                const rise = Math.max(0, Math.min(1, up * 1.25 - late));
                const lean = new Vector3(-side * (0.15 + 0.75 * close), 0, 0).add(SKY.clone().multiplyScalar(1 - close * 0.35)).normalize();
                const base = foot.clone().addScaledVector(SKY, -S * 1.05 * (1 - easeOut(rise)));
                this.lay(hand.mesh, base, base.clone().addScaledVector(lean, S * 1.15), S * 0.72 * side);
                hand.set(gone, 0, easeOut(rise));
            });
        };
        this.sparks(target.at, {count:18, colors:GHOST, spread:0.7, ring:true, up:1.3, life:0.9, size:0.14, delay:0.25});
        await this.stage.tween(330, (t)=>{lay(t, 0, 0)});
        await this.stage.tween(130, (t)=>{lay(1, t * t, 0)});
        this.quad("flash", {at:target.at.clone().setY(S * 0.15), size:S * 2.8, colors:GHOST, life:360, order:5, facing:true, k:0.4});
        this.jolt(target, 0.12);
        this.stage.shake(0.0022, 240);
        this.stage.tween(560, (t)=>{lay(1, 1, t)}).then(()=>{hands.forEach(h => h.hand.remove())});
    }

    // A knight's blow: a giant sword of light comes down from the sky and stands in the card
    private async sword(target:EffectTarget, source:EffectSource, many:boolean){
        const S = this.stage.size;
        const faction = source ? source.faction : "";
        const colors:Palette = faction === "aetheria" ? STAR : faction === "blutstein" ? [0xffe3dc, 0xff3b45, 0x5a0010] : GOLD;
        const size = many ? 0.8 : 1;
        const ground = target.at.clone().setY(S * 0.06), high = ground.clone().addScaledVector(SKY, S * 1.3);
        const deep = 0.12;
        const long = this.roomAbove(ground, S * 2.6, S * 5.4) / (1 - deep) * size, wide = Math.max(S * 1.3, long * 0.33);
        // It gathers over the card, where a circle marks the place
        this.quad("sigil", {at:target.at, size:S * 2.3, colors, life:950, order:1});
        const light = this.strip("pillar", colors, 1);
        light.level(0.2);
        const sword = this.textured(this.swordTexture(), colors, 5), tail = this.strip("streak", colors, 3);
        tail.level(0);
        const lay = (tip:Vector3)=>{this.lay(sword.mesh, tip.clone().addScaledVector(SKY, long), tip, wide)};
        this.lay(light.mesh, ground, ground.clone().addScaledVector(SKY, long * 1.5), S * 1.5);
        await this.stage.tween(360, (t)=>{
            lay(high.clone().addScaledVector(SKY, S * 0.5 * easeOut(t)));
            sword.set(1 - easeOut(t), t * 0.36);
            light.set(t * 0.14, t * 0.36);
        });
        await this.stage.tween(120, (t)=>{
            const tip = high.clone().addScaledVector(SKY, S * 0.5).lerp(ground, easeIn(t));
            lay(tip);
            this.lay(tail.mesh, tip.clone().addScaledVector(SKY, long * 1.6), tip, wide * 0.9);
            tail.level(t);
            tail.set(t, t);
            light.set(0.14 + 0.1 * t, 0.36 + t * 0.12);
        });
        // The point goes into the ground
        this.quad("flash", {at:ground, size:S * 5 * size, colors, life:320, order:6, facing:true, k:1.6});
        this.quad("ring", {at:target.at, size:S * 5.6 * size, colors, life:620, order:2});
        this.quad("ring", {at:target.at, size:S * 3.2 * size, colors, life:420, order:2});
        this.quad("smoke", {at:target.at, size:S * 3.4 * size, colors:DUST, life:900, order:1, k:0.5});
        this.crack(target.at, colors, S * 4.2 * size, 1500);
        this.sparks(ground, {count:40, colors, spread:0.15, out:3.4 * size, up:2.8, gravity:-7, life:0.8, size:0.12});
        this.stage.shake(0.0075 * size, 420);
        this.jolt(target, 0.2);
        const stuck = ground.clone().addScaledVector(SKY, -long * deep);
        this.stage.tween(1050, (t)=>{
            // It trembles, stands, then falls apart into light
            const tremble = Math.max(0, 1 - t * 5) * S * 0.05;
            lay(stuck.clone().add(new Vector3(Math.sin(t * 160) * tremble, 0, 0)));
            const gone = Math.max(0, (t - 0.42) / 0.58);
            sword.set(gone, 0.5 + t, 1 - deep);
            tail.level(Math.max(0, 1 - t * 4));
            light.set(t < 0.5 ? 0.12 : 0.5 + t * 0.5, 0.5 + t);
        }).then(()=>{
            [sword, tail, light].forEach(m => m.remove());
        });
        wait(480).then(()=>{
            for(let i = 1; i < 5; i++){
                this.sparks(ground.clone().addScaledVector(SKY, long * i * 0.17), {count:8, colors, spread:0.35 * size, out:0.3, up:0.9, life:0.9, size:0.15});
            }
        });
    }

    // One great arrow of light
    private async lightArrow(target:EffectTarget, from:Vector3){
        const S = this.stage.size, to = target.at.clone().setY(S * 0.12);
        const arrow = this.textured(this.spearTexture(), STAR, 4), tail = this.strip("streak", STAR, 3);
        const start = from.clone().setY(S * 0.6), along = to.clone().sub(start).normalize(), long = S * 1.9;
        await this.stage.tween(200, (t)=>{
            const tip = start.clone().addScaledVector(along, long * (0.6 - 0.35 * easeOut(t)));
            this.lay(arrow.mesh, tip.clone().addScaledVector(along, -long), tip, S * 0.42);
            arrow.set(1 - easeOut(t), t);
        });
        await this.stage.tween(130, (t)=>{
            const tip = start.clone().addScaledVector(along, long * 0.25).lerp(to, t);
            this.lay(arrow.mesh, tip.clone().addScaledVector(along, -long), tip, S * 0.42);
            this.lay(tail.mesh, tip.clone().addScaledVector(along, -long * (1 + 2 * t)), tip, S * 0.5);
            tail.set(t, t);
        });
        this.quad("flash", {at:to, size:S * 3.6, colors:STAR, life:420, order:5, facing:true, k:2});
        this.sparks(to, {count:30, colors:STAR, shape:"star", spread:0.1, out:2.6, up:0.8, life:0.8, size:0.28});
        this.jolt(target, 0.11);
        this.stage.tween(420, (t)=>{
            arrow.set(t, 1 + t);
            tail.level(1 - t);
        }).then(()=>{
            arrow.remove();
            tail.remove();
        });
    }

    private async claws(target:EffectTarget){
        const S = this.stage.size, colors:Palette = [0xffffff, 0xffb27a, 0x7a1c08];
        this.quad("claws", {at:target.at.clone().setY(S * 0.2), size:S * 2, colors, life:620, order:5, facing:true});
        await wait(170);
        this.jolt(target, 0.13);
        this.stage.shake(0.0025, 200);
        this.sparks(target.at, {count:18, colors, spread:0.4, out:1.8, up:1.4, gravity:-5, life:0.5, size:0.1});
        await wait(90);
    }

    private async venom(target:EffectTarget){
        const S = this.stage.size, at = target.at.clone().setY(S * 0.2);
        this.quad("cut", {at, size:S * 2.3, colors:VENOM, life:480, order:5, facing:true});
        await wait(170);
        this.jolt(target, 0.1);
        this.quad("smoke", {at:target.at, size:S * 2.1, colors:VENOM, life:1200, order:3, k:0.85});
        this.sparks(target.at, {count:14, colors:VENOM, shape:"drop", spread:0.35, out:1, up:1.8, gravity:-7, life:0.6, size:0.15});
        this.sparks(target.at, {count:16, colors:VENOM, spread:0.45, up:0.7, life:1, size:0.13, delay:0.5});
    }

    // A shell falls on a trail of smoke
    private async shell(target:EffectTarget){
        const S = this.stage.size, to = target.at.clone().setY(S * 0.1);
        const from = to.clone().addScaledVector(SKY, S * 6).add(new Vector3(random(-1.6, 1.6) * S, 0, 0));
        const shell = this.quad("ball", {at:from, size:S * 0.5, colors:[0xffd9a0, 0x6b4a2c, 0x1a1512], life:0, order:4, facing:true});
        const tail = this.strip("streak", [0xffe2b8, 0xb98a5a, 0x3a2c20], 3);
        let puffed = 0;
        await this.fly(from, to, 330, 0, (at, before, t)=>{
            shell.mesh.position.copy(at);
            shell.set(t, t * 0.3);
            this.lay(tail.mesh, from.clone().lerp(at, 0.3), at, S * 0.35);
            tail.set(t, t);
            if(t - puffed > 0.16){
                puffed = t;
                this.quad("smoke", {at, size:S * 0.8, colors:SMOKE, life:620, order:2, facing:true, k:0.5});
            }
        }, t => t * t);
        shell.remove();
        tail.remove();
        this.explode(target, FIRE, 1.1);
        this.quad("smoke", {at:target.at.clone().setY(S * 0.2), size:S * 3, colors:SMOKE, life:1300, order:3, facing:true, k:0.6});
        this.sparks(target.at, {count:16, colors:DUST, shape:"shard", spread:0.2, out:2.4, up:3.4, gravity:-11, life:0.7, size:0.14});
    }

    // A volley of shots, one after another
    private async bullets(target:EffectTarget, from:Vector3){
        const S = this.stage.size;
        await Promise.all([0, 1, 2, 3, 4].map(async (i)=>{
            await wait(i * 65);
            const start = from.clone().add(new Vector3((i - 2) * S * 0.55, S * 0.2, 0));
            const to = target.at.clone().add(new Vector3(random(-0.28, 0.28) * S, S * 0.1, random(-0.28, 0.28) * S));
            this.quad("flash", {at:start, size:S * 1.3, colors:FIRE, life:140, order:4, facing:true, k:0.8});
            this.quad("smoke", {at:start, size:S * 0.9, colors:SMOKE, life:700, order:2, facing:true, k:0.35});
            const shot = this.strip("streak", GOLD, 3);
            await this.stage.tween(100, (t)=>{
                const head = start.clone().lerp(to, t);
                this.lay(shot.mesh, start.clone().lerp(to, Math.max(0, t - 0.45)), head, S * 0.2);
                shot.set(t, t);
            });
            shot.remove();
            this.quad("flash", {at:to, size:S * 1.2, colors:GOLD, life:170, order:5, facing:true, k:1});
            this.sparks(to, {count:7, colors:GOLD, spread:0.05, out:1.6, up:1.4, gravity:-6, life:0.35, size:0.09});
            this.jolt(target, 0.06);
        }));
    }

    // Destroyed by a skill of no kind of its own: dark cracks, and it breaks
    private async ruin(target:EffectTarget){
        const S = this.stage.size, at = target.at.clone().setY(S * 0.2);
        this.quad("cut", {at, size:S * 2.2, colors:[0xffffff, 0xff7a4a, 0x5a1206], life:420, order:5, facing:true});
        await wait(170);
        this.jolt(target, 0.14);
        this.stage.shake(0.003, 240);
        this.sparks(at, {count:24, colors:[0xffe0c8, 0xb0583a, 0x401008], shape:"shard", spread:0.35, out:2, up:2.2, gravity:-8, life:0.65, size:0.16});
        this.quad("smoke", {at:target.at, size:S * 2.2, colors:SMOKE, life:700, order:2, k:0.45});
        await wait(120);
    }

    //without harm---------------------------------------------------------------------------

    private async heal(target:EffectTarget){
        const S = this.stage.size, colors:Palette = [0xfbffe0, 0x74e08a, 0x1c6b3a];
        this.quad("sigil", {at:target.at, size:S * 2, colors, life:1000, order:1});
        this.pillar(target.at, colors, S * 1.7, S * 2.6, 950, 0.5);
        this.sparks(target.at, {count:9, colors, shape:"plus", spread:0.45, up:1.3, life:1, size:0.24, delay:0.45});
        this.sparks(target.at, {count:20, colors:GOLD, spread:0.55, up:1.5, swirl:2.5, life:1.1, size:0.12, delay:0.5});
        await wait(420);
    }

    // Blood flows back into the vampire
    private async bloodHeal(target:EffectTarget){
        const S = this.stage.size;
        this.sparks(target.at.clone().setY(S * 0.3), {count:34, colors:BLOOD, shape:"drop", spread:1.7, ring:true, swirl:4, pull:1, life:0.65, size:0.18, delay:0.12});
        this.quad("mist", {at:target.at, size:S * 2, colors:BLOOD, life:950, order:1});
        await wait(480);
        this.quad("flash", {at:target.at.clone().setY(S * 0.15), size:S * 2.6, colors:BLOOD, life:420, order:4, facing:true, k:0.3});
        this.sparks(target.at, {count:7, colors:[0xffe0da, 0xff5a5a, 0x5a0010], shape:"plus", spread:0.4, up:1.2, life:0.9, size:0.22, delay:0.2});
    }

    private async buff(target:EffectTarget, colors:Palette){
        const S = this.stage.size;
        this.quad("ring", {at:target.at, size:S * 2.6, colors, life:520, order:1});
        this.pillar(target.at, colors, S * 1.5, S * 2.3, 780, 1.1);
        this.sparks(target.at, {count:26, colors, spread:0.6, ring:true, up:2.6, life:0.7, size:0.13, delay:0.3});
        this.lift(target, 0.35, 420);
        await wait(340);
    }

    private async debuff(target:EffectTarget){
        const S = this.stage.size;
        this.quad("mist", {at:target.at, size:S * 2, colors:VIOLET, life:900, order:3});
        this.sparks(target.at.clone().setY(S * 1.1), {count:20, colors:VIOLET, shape:"drop", spread:0.5, up:-1.4, life:0.7, size:0.17, delay:0.3});
        this.jolt(target, 0.05);
        await wait(360);
    }

    // It can act again: wind lifts it and it lands ready
    private async ready(target:EffectTarget, colors:Palette){
        const S = this.stage.size;
        this.quad("whirl", {at:target.at.clone().setY(S * 0.12), size:S * 2.4, colors, life:720, order:3});
        this.sparks(target.at, {count:22, colors, shape:colors === NATURE ? "leaf" : "dot", spread:0.8, ring:true, swirl:9, up:0.9, life:0.75, size:colors === NATURE ? 0.22 : 0.13, delay:0.1});
        await this.lift(target, 0.6, 520);
        this.quad("ring", {at:target.at, size:S * 2.8, colors, life:380, order:1});
    }

    private async stun(target:EffectTarget, colors:Palette){
        const S = this.stage.size;
        if(colors === SAND){
            this.quad("smoke", {at:target.at, size:S * 2.6, colors:SAND, life:1000, order:3, k:0.7});
            this.sparks(target.at, {count:34, colors:SAND, spread:0.7, ring:true, swirl:7, up:1.1, pull:0.4, life:0.8, size:0.12, delay:0.2});
        }
        else{
            this.quad("whirl", {at:target.at.clone().setY(S * 0.12), size:S * 2.1, colors, life:620, order:3});
            this.sparks(target.at.clone().setY(S * 0.4), {count:12, colors:GOLD, shape:"star", spread:0.6, ring:true, swirl:7, life:0.7, size:0.26});
        }
        this.jolt(target, 0.1);
        await wait(380);
    }

    // The hammer hits the ground under it
    private async quake(target:EffectTarget){
        const S = this.stage.size, colors:Palette = [0xfff0d0, 0xff9a3c, 0x6b2a06];
        await wait(120);
        this.stage.shake(0.009, 520);
        this.crack(target.at, colors, S * 5, 1500);
        this.quad("flash", {at:target.at.clone().setY(S * 0.1), size:S * 4, colors, life:300, order:4, facing:true, k:0.8});
        [0, 130, 260].forEach((late, i)=>{
            wait(late).then(()=>this.quad("ring", {at:target.at, size:S * (3.4 + i * 1.3), colors, life:560, order:2}));
        });
        this.quad("smoke", {at:target.at, size:S * 4, colors:DUST, life:1100, order:3, k:0.6});
        this.sparks(target.at, {count:30, colors:DUST, shape:"shard", spread:0.6, out:1.8, up:3.4, gravity:-11, life:0.75, size:0.17});
        this.jolt(target, 0.24);
        await wait(360);
    }

    // Cold air rolls in and draws together on the card; the ice itself grows when the card is told to be frozen
    private async freeze(target:EffectTarget){
        const S = this.stage.size;
        this.quad("mist", {at:target.at.clone().setY(S * 0.1), size:S * 3, colors:ICE, life:1100, order:2});
        this.sparks(target.at.clone().setY(S * 0.3), {count:26, colors:ICE, shape:"flake", spread:1.1, ring:true, swirl:4, pull:0.85, life:0.75, size:0.24, delay:0.15});
        this.sparks(target.at.clone().setY(S * 0.2), {count:30, colors:ICE, spread:1.2, ring:true, swirl:5, pull:0.9, life:0.65, size:0.09, delay:0.15});
        await wait(520);
        this.quad("flash", {at:target.at.clone().setY(S * 0.2), size:S * 3, colors:ICE, life:340, order:4, facing:true, k:0.6});
        this.quad("ring", {at:target.at, size:S * 3, colors:ICE, life:480, order:1});
        this.stage.shake(0.0018, 180);
    }

    // The ground rumbles, tears open right across the board under the cards that are hit, and throws up
    // rocks round them. The shaking swells until then and rolls away after it.
    private async earthquake(targets:EffectTarget[]){
        const S = this.stage.size;
        const shaking = [0, 130, 260, 390].map(late => wait(late).then(()=>{
            this.stage.shake(0.0016 + late * 0.000008, 260);
            targets.forEach((t)=>{
                this.jolt(t, 0.05 + late * 0.0002);
                this.sparks(t.at, {count:9, colors:DUST, spread:1.3, out:0.5, up:1.4, gravity:-5, life:0.5, size:0.1});
            });
        }));
        await Promise.all(shaking);
        await wait(110);
        this.stage.shake(0.013, 900);
        // One rift for every row that is hit
        const rows = targets.filter((t, i) => targets.findIndex(o => Math.abs(o.at.z - t.at.z) < S * 0.5) === i);
        rows.forEach(t => this.rift(t.at));
        targets.forEach((target)=>{
            this.quad("flash", {at:target.at.clone().setY(S * 0.1), size:S * 4.5, colors:FIRE, life:320, order:4, facing:true, k:0.7});
            this.quad("ring", {at:target.at, size:S * 6, colors:DUST, life:760, order:1});
            this.rocks(target.at);
            this.sparks(target.at, {count:44, colors:DUST, shape:"shard", spread:0.8, out:2.4, up:5, gravity:-13, life:0.95, size:0.2});
            this.sparks(target.at, {count:20, colors:FIRE, spread:0.7, out:1.4, up:3.4, gravity:-7, life:0.8, size:0.1});
            [[-1.1, 0.3], [1.1, 0.2], [0, 0.7], [-0.5, -0.8], [0.7, -0.7]].forEach(([x, z], i)=>{
                wait(60 + i * 45).then(()=>this.quad("smoke", {at:target.at.clone().add(new Vector3(x * S, S * 0.2, z * S)), size:S * random(2, 2.8), colors:DUST, life:1300, order:3, facing:true, k:0.55}));
            });
            this.stagger(target);
        });
        await wait(420);
        [0, 240].forEach(late => wait(late).then(()=>{this.stage.shake(0.004 - late * 0.00001, 420)}));
    }

    // It opens from the middle to both ends, stays, and shuts again. The cards lie over it.
    private rift(at:Vector3){
        const S = this.stage.size;
        const part = this.part(RIFT_SHADER, ROCK, -20, 1);
        (part.mesh.material as Material).depthTest = true;
        part.mesh.quaternion.copy(FLAT);
        part.mesh.position.copy(at).setY(S * 0.012);
        part.mesh.scale.set(S * 9, S * 2.1, 1);
        this.stage.tween(2300, (t)=>{
            part.level(1 - easeIn(Math.max(0, (t - 0.55) / 0.45)));
            part.set(easeOut(Math.min(1, t * 6)), t * 2.3);
        }).then(part.remove);
    }

    // Jagged rocks break through round a card, leaning away from it, and sink back
    private rocks(at:Vector3){
        const S = this.stage.size, count = 11;
        for(let i = 0; i < count; i++){
            const angle = (i + random(-0.3, 0.3)) / count * Math.PI * 2;
            // Low in front, so the numbers of the card stay free
            const front = Math.max(0, Math.sin(angle));
            const high = S * random(0.55, 1.05) * (1 - 0.6 * front), wide = S * random(0.17, 0.27);
            const {mesh, material} = this.facets(rockGeometry(), ROCK_SHADER, ROCK, 0);
            material.depthTest = material.depthWrite = true;
            mesh.position.set(at.x + Math.cos(angle) * S * random(0.72, 0.9), -high, at.z + Math.sin(angle) * S * random(0.72, 0.86));
            mesh.rotation.set(Math.sin(angle) * 0.45, random(0, 6), -Math.cos(angle) * 0.45, "ZXY");
            mesh.scale.set(wide, high, wide);
            this.stage.scene.add(mesh);
            const late = random(0, 0.05), stays = random(0.55, 0.7);
            material.uniforms.t.value = 1;
            this.stage.tween(1700, (t)=>{
                const up = easeOut(Math.min(1, Math.max(0, (t - late) / 0.09))), down = easeIn(Math.min(1, Math.max(0, (t - stays) / (0.98 - stays))));
                mesh.position.y = high * (up - 1 - down * 1.1) - S * 0.02;
            }).then(()=>{
                mesh.removeFromParent();
                mesh.geometry.dispose();
                material.dispose();
            });
        }
    }

    // Thrown up by the ground, the card tips over to both sides and settles
    private stagger(target:EffectTarget){
        const {object, at} = target, S = this.stage.size, side = Math.random() < 0.5 ? 1 : -1;
        this.stage.tween(900, (t)=>{
            const left = 1 - t;
            object.position.copy(at).setY(at.y + Math.abs(Math.sin(t * Math.PI * 3)) * S * 0.45 * left * left);
            object.rotation.z = Math.sin(t * Math.PI * 5) * 0.2 * left * side;
            object.rotation.x = Math.cos(t * Math.PI * 4) * 0.1 * left * (1 - left * left);
        }).then(()=>{
            object.position.copy(at);
            object.rotation.set(0, 0, 0);
        });
    }

    // An attack comes to nothing
    private async puff(target:EffectTarget){
        const S = this.stage.size;
        [-0.4, 0.4, 0].forEach((x, i)=>{
            this.quad("smoke", {at:target.at.clone().add(new Vector3(x * S, S * 0.2, i === 2 ? -S * 0.2 : S * 0.15)), size:S * 2.1, colors:SMOKE, life:1050 + i * 120, order:4, facing:true, k:1});
        });
        this.sparks(target.at, {count:12, colors:SMOKE, spread:0.4, out:1.2, up:0.8, life:0.8, size:0.12});
        await wait(480);
    }

    private async counter(target:EffectTarget, colors:Palette){
        const S = this.stage.size, at = target.at.clone().setY(S * 0.3);
        this.sparks(at, {count:12, colors, shape:colors === NATURE ? "leaf" : "star", spread:1, ring:true, swirl:5, pull:1, life:0.5, size:colors === NATURE ? 0.2 : 0.24, delay:0.05});
        await wait(380);
        this.quad("flash", {at, size:S * 2.2, colors, life:380, order:4, facing:true, k:1.6});
    }

    // Banished by a skill: a hole opens under the card and takes it
    private async swallow(target:EffectTarget){
        const S = this.stage.size, object = target.object;
        this.quad("hole", {at:target.at.clone().setY(S * 0.03), size:S * 3.4, colors:VIOLET, life:1150, order:-3});
        this.sparks(target.at, {count:30, colors:VIOLET, spread:1.7, ring:true, swirl:6, pull:1, life:0.6, size:0.13, delay:0.4});
        await wait(320);
        const scale = object.scale.x;
        await this.stage.tween(440, (t)=>{
            object.scale.setScalar(Math.max(0.001, scale * (1 - easeIn(t))));
            object.rotation.y = easeIn(t) * 5;
        });
    }

    // Out of the graveyard: ghost fire stands on the zone and the card comes up in it
    private async raise(target:EffectTarget){
        const S = this.stage.size, object = target.object;
        this.quad("mist", {at:target.at, size:S * 2.4, colors:GHOST, life:1200, order:-2});
        this.crack(target.at, GHOST, S * 3, 1200);
        this.pillar(target.at, GHOST, S * 1.9, S * 3.2, 1000, 1.3);
        this.sparks(target.at, {count:28, colors:GHOST, spread:0.6, up:1.8, swirl:2, life:1.1, size:0.14, delay:0.4});
        await this.stage.tween(480, (t)=>{
            object.scale.setScalar(0.55 + 0.45 * easeOut(t));
        });
        object.scale.setScalar(1);
    }

    // The card turns into another: leaves whirl over it; it resolves when they hide it, so that the
    // board can change the card under them
    async shapeshift(target:EffectTarget){
        const S = this.stage.size, at = target.at.clone().setY(S * 0.15);
        this.quad("whirl", {at, size:S * 2.8, colors:NATURE, life:1050, order:3});
        this.sparks(at, {count:46, colors:NATURE, shape:"leaf", spread:0.95, ring:true, swirl:8, up:0.7, life:1, size:0.26, delay:0.25});
        const object = target.object;
        await this.stage.tween(420, (t)=>{
            object.scale.setScalar(1 - 0.25 * easeIn(t));
            object.rotation.y = easeIn(t) * Math.PI;
        });
        object.rotation.y = 0;
        object.scale.setScalar(1);
        this.quad("flash", {at, size:S * 4.4, colors:NATURE, life:620, order:5, facing:true, k:0.8});
        this.quad("ring", {at:target.at, size:S * 3.8, colors:NATURE, life:560, order:1});
        this.stage.shake(0.002, 200);
    }

    //the shield of Protection-----------------------------------------------------------------

    // The dome that stands over a card as long as it has Protection. It is part of the card, so it moves with it.
    shield():{mesh:Mesh, material:ShaderMaterial}{
        const material = new ShaderMaterial({
            uniforms:{time:{value:0}, built:{value:0}, hit:{value:0}, gone:{value:0}, seed:{value:Math.random() * 10}, c1:{value:new Color(0xf2fbff)}, c2:{value:new Color(0x4fa9ff)}},
            vertexShader:SHIELD_VERTEX, fragmentShader:SHIELD_SHADER, ...this.blending(), side:FrontSide,
        });
        const mesh = new Mesh(new SphereGeometry(1, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2), material);
        const S = this.stage.size;
        mesh.scale.set(S * 0.72, S * 0.42, S * 0.72);
        mesh.renderOrder = this.stage.order - 2;
        mesh.userData.mark = true;
        mesh.raycast = ()=>{};
        return {mesh, material};
    }

    // It has taken the hit it was there for: it flares and breaks
    breakShield(at:Vector3, shield:{mesh:Mesh, material:ShaderMaterial}){
        const S = this.stage.size, blue:Palette = [0xf2fbff, 0x4fa9ff, 0x123a8a];
        const {uniforms} = shield.material;
        this.quad("flash", {at:at.clone().setY(S * 0.3), size:S * 3, colors:blue, life:300, order:4, facing:true, k:0.5});
        this.sparks(at.clone().setY(S * 0.25), {count:30, colors:blue, shape:"shard", spread:0.6, ring:true, out:1.8, up:1.6, gravity:-6, life:0.7, size:0.16});
        return this.stage.tween(520, (t)=>{
            uniforms.hit.value = 1 - t;
            uniforms.gone.value = t;
            uniforms.time.value += 0.016;
        });
    }

    //the ice of a frozen card------------------------------------------------------------------

    // A block of ice round a card for as long as it is frozen. It is part of the card and stays clear of its neighbours.
    ice():{mesh:Mesh, material:ShaderMaterial}{
        const S = this.stage.size;
        const {mesh, material} = this.facets(iceGeometry(), ICE_SHADER, ICE, -3, {built:{value:0}});
        mesh.scale.set(S * 0.525, S * 0.13, S * 0.525);
        mesh.userData.mark = true;
        return {mesh, material};
    }

    // It bursts: pieces fly off and cold air is left
    async breakIce(at:Vector3, ice:{mesh:Mesh, material:ShaderMaterial}){
        const S = this.stage.size, {uniforms} = ice.material, {x, y, z} = ice.mesh.scale;
        // It trembles first
        await this.stage.tween(220, (t)=>{
            ice.mesh.position.x = Math.sin(t * 60) * S * 0.02;
            uniforms.time.value += 0.05;
        });
        ice.mesh.visible = false;
        ice.mesh.scale.set(x, y, z);
        this.quad("flash", {at:at.clone().setY(S * 0.3), size:S * 3.2, colors:ICE, life:300, order:4, facing:true, k:0.7});
        this.quad("ring", {at, size:S * 2.8, colors:ICE, life:420, order:1});
        this.quad("mist", {at:at.clone().setY(S * 0.1), size:S * 2.6, colors:ICE, life:900, order:2});
        this.sparks(at.clone().setY(S * 0.15), {count:46, colors:ICE, shape:"shard", spread:0.6, out:2.6, up:3, gravity:-9, life:0.8, size:0.22});
        this.sparks(at.clone().setY(S * 0.2), {count:10, colors:ICE, shape:"flake", spread:0.7, out:0.5, up:0.7, gravity:-0.6, life:1.2, size:0.2});
    }

    // A shape with flat sides
    private facets(geometry:BufferGeometry, fragmentShader:string, colors:Palette, order:number, more = {}){
        const material = new ShaderMaterial({
            uniforms:{t:{value:0}, time:{value:0}, seed:{value:Math.random() * 20}, k:{value:1}, ...this.colors(colors), ...more},
            vertexShader:FACET_VERTEX, fragmentShader, ...this.blending(), side:FrontSide,
        });
        const mesh = new Mesh(geometry, material);
        mesh.renderOrder = this.stage.order + order;
        mesh.frustumCulled = false;
        mesh.raycast = ()=>{};
        return {mesh, material};
    }

    //the parts they are made of--------------------------------------------------------------

    private blending(){
        return {
            transparent:true, depthTest:false, depthWrite:false, toneMapped:false,
            blending:CustomBlending, blendEquation:AddEquation, blendSrc:OneFactor, blendDst:OneMinusSrcAlphaFactor, blendSrcAlpha:ZeroFactor, blendDstAlpha:OneFactor,
        };
    }

    private colors([c1, c2, c3]:Palette){
        return {c1:{value:new Color(c1)}, c2:{value:new Color(c2)}, c3:{value:new Color(c3)}};
    }

    // A picture of one of the shaders, flat on the board or turned to the camera (facing). With a life it
    // plays by itself and goes; with 0 the effect moves it and takes it away.
    private quad(shader:QuadShader, o:{at:Vector3, size:number, colors:Palette, life:number, order?:number, facing?:boolean, k?:number}){
        const part = this.part(QUADS[shader], o.colors, o.order || 0, o.k ?? 1);
        part.mesh.position.copy(o.at);
        if(!o.facing){
            part.mesh.position.y = Math.max(part.mesh.position.y, this.stage.size * 0.06);
        }
        part.mesh.quaternion.copy(o.facing ? this.stage.camera.getWorldQuaternion(new Quaternion()) : FLAT);
        part.mesh.scale.setScalar(o.size);
        if(o.life > 0){
            this.stage.tween(o.life, t => part.set(t, t * o.life / 1000)).then(part.remove);
        }
        return part;
    }

    // A picture that lies between two points and is turned to the camera (see lay)
    private strip(shader:QuadShader, colors:Palette, order:number){
        const part = this.part(QUADS[shader], colors, order, 1);
        part.mesh.matrixAutoUpdate = false;
        // Not seen until it is laid somewhere
        part.mesh.matrix.makeScale(0, 0, 0);
        return part;
    }

    // One with a drawn shape: the sword, the spear, the hand. set(gone, time, how much of it shows)
    private textured(texture:Texture, colors:Palette, order:number){
        const part = this.part(SWORD_SHADER, colors, order, 1, {map:{value:texture}});
        part.mesh.matrixAutoUpdate = false;
        // Not seen until it is laid somewhere
        part.mesh.matrix.makeScale(0, 0, 0);
        return part;
    }

    private part(fragmentShader:string, colors:Palette, order:number, k:number, more = {}){
        const uniforms:{[name:string]:{value:any}} = {t:{value:0}, time:{value:0}, seed:{value:Math.random() * 20}, k:{value:k}, ...this.colors(colors), ...more};
        const material = new ShaderMaterial({uniforms, vertexShader:QUAD_VERTEX, fragmentShader, side:DoubleSide, ...this.blending()});
        const mesh = new Mesh(new PlaneGeometry(1, 1), material);
        mesh.renderOrder = this.stage.order + order;
        mesh.frustumCulled = false;
        mesh.raycast = ()=>{};
        this.stage.scene.add(mesh);
        return {
            mesh,
            set:(t:number, time:number, show?:number)=>{
                uniforms.t.value = t;
                uniforms.time.value = time;
                if(show !== undefined){
                    uniforms.k.value = show;
                }
            },
            level:(value:number)=>{uniforms.k.value = value},
            remove:()=>{
                mesh.removeFromParent();
                mesh.geometry.dispose();
                (mesh.material as Material).dispose();
            },
        };
    }

    // Lays a strip from one point to another, its flat side to the camera
    private lay(mesh:Mesh, from:Vector3, to:Vector3, width:number){
        const x = to.clone().sub(from);
        const middle = from.clone().add(to).multiplyScalar(0.5);
        const eye = this.stage.camera.getWorldPosition(new Vector3()).sub(middle);
        const y = eye.cross(x).normalize().multiplyScalar(width);
        const z = x.clone().cross(y).normalize();
        mesh.matrix.makeBasis(x, y, z).setPosition(middle);
        mesh.matrixWorldNeedsUpdate = true;
    }

    // How far something can stand up from a place before it leaves the top of the screen
    private roomAbove(at:Vector3, least:number, most:number){
        const {camera} = this.stage;
        let high = most;
        while(high > least && at.clone().addScaledVector(SKY, high).project(camera).y > 0.97){
            high -= this.stage.size * 0.1;
        }
        return high;
    }

    private pillar(at:Vector3, colors:Palette, width:number, height:number, life:number, wild:number){
        const part = this.strip("pillar", colors, 3);
        part.level(wild);
        this.lay(part.mesh, at.clone().addScaledVector(SKY, -this.stage.size * 0.35), at.clone().addScaledVector(SKY, height), width);
        this.stage.tween(life, t => part.set(t, t * life / 1000)).then(part.remove);
    }

    private crack(at:Vector3, [bright, middle]:Palette, size:number, life:number){
        const hex = (c:number) => "#" + c.toString(16).padStart(6, "0");
        const name = "crack" + hex(middle);
        const texture = this.textures[name] || (this.textures[name] = new CanvasTexture(cracks(hex(middle), hex(bright))));
        const material = new ShaderMaterial({
            uniforms:{map:{value:texture}, light:{value:1}}, vertexShader:QUAD_VERTEX, ...this.blending(),
            fragmentShader:"uniform sampler2D map; uniform float light; varying vec2 vUv; void main(){ vec4 c = texture2D(map, vUv); gl_FragColor = vec4(c.rgb * c.a * light, 0.0); }",
        });
        const mesh = new Mesh(new PlaneGeometry(1, 1), material);
        mesh.quaternion.copy(FLAT);
        mesh.position.copy(at).setY(this.stage.size * 0.02);
        mesh.renderOrder = this.stage.order - 4;
        mesh.scale.setScalar(size);
        this.stage.scene.add(mesh);
        this.stage.tween(life, (t)=>{material.uniforms.light.value = Math.min(1, t * 20) * (1 - Math.max(0, (t - 0.25) / 0.75))}).then(()=>{
            mesh.removeFromParent();
            mesh.geometry.dispose();
            material.dispose();
        });
    }

    private sparks(at:Vector3, o:SparkOptions){
        const S = this.stage.size, life = o.life || 0.6, delay = o.delay || 0;
        const position:number[] = [], speed:number[] = [], lives:number[] = [];
        for(let i = 0; i < o.count; i++){
            const angle = Math.random() * Math.PI * 2;
            const far = (o.spread || 0) * S * (o.ring ? random(0.85, 1.1) : Math.sqrt(Math.random()));
            position.push(Math.cos(angle) * far, (o.height || 0) * S * Math.random(), Math.sin(angle) * far);
            const out = (o.out || 0) * S * random(0.35, 1);
            speed.push(Math.cos(angle) * out, (o.up || 0) * S * random(0.4, 1), Math.sin(angle) * out);
            lives.push(Math.random() * delay, life * random(0.6, 1), (o.size || 0.1) * S * random(0.6, 1.2), random(0, 6.28));
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
        geometry.setAttribute("speed", new Float32BufferAttribute(speed, 3));
        geometry.setAttribute("life", new Float32BufferAttribute(lives, 4));
        const {c1, c2} = this.colors(o.colors);
        const uniforms = {
            c1, c2, age:{value:0}, gravity:{value:(o.gravity || 0) * S}, swirl:{value:o.swirl || 0}, pull:{value:o.pull || 0},
            shape:{value:SHAPES.indexOf(o.shape || "dot")},
            px:{value:this.stage.pixels() / (2 * Math.tan(Number(this.stage.camera.fov) * Math.PI / 360))},
        };
        const material = new ShaderMaterial({uniforms, vertexShader:SPARK_VERTEX, fragmentShader:SPARK_SHADER, ...this.blending()});
        const points = new Points(geometry, material);
        points.position.copy(at);
        points.renderOrder = this.stage.order + 6;
        points.frustumCulled = false;
        points.raycast = ()=>{};
        this.stage.scene.add(points);
        const all = life + delay;
        this.stage.tween(all * 1000, (t)=>{uniforms.age.value = t * all}).then(()=>{
            points.removeFromParent();
            geometry.dispose();
            material.dispose();
        });
    }

    // Along an arc from one point to another; "before" is a little further back on the way
    private fly(from:Vector3, to:Vector3, time:number, arc:number, move:(at:Vector3, before:Vector3, t:number)=>void, ease:(t:number)=>number, bend = new Vector3()){
        const point = (t:number)=>{
            const p = from.clone().lerp(to, t);
            const swing = Math.sin(Math.PI * t);
            p.y += arc * swing;
            return p.addScaledVector(bend, swing);
        };
        return this.stage.tween(time, (t)=>{
            const e = ease(t);
            move(point(e), e < 0.02 ? from.clone().add(from.clone().sub(to).multiplyScalar(0.02)) : point(e - 0.02), t);
        });
    }

    // The card is knocked down and trembles
    private jolt(target:EffectTarget, power:number){
        const {object, at} = target, S = this.stage.size;
        this.stage.tween(260, (t)=>{
            const p = power * S * (1 - t);
            object.position.set(at.x + (Math.random() - 0.5) * p, at.y, at.z + (Math.random() - 0.5) * p);
        }).then(()=>{object.position.copy(at)});
    }

    private lift(target:EffectTarget, high:number, time:number){
        const {object, at} = target, S = this.stage.size;
        return this.stage.tween(time, (t)=>{
            object.position.copy(at).setY(at.y + Math.sin(Math.PI * t) * high * S);
        }).then(()=>{object.position.copy(at)});
    }

    // A shape for SWORD_SHADER. x runs from its foot (left) to its point (right)
    private shape(name:string, draw:(g:CanvasRenderingContext2D, path:(points:number[][])=>void)=>void, halo = 26):Texture{
        if(this.textures[name]){
            return this.textures[name];
        }
        const solid = document.createElement("canvas");
        solid.width = 1024;
        solid.height = 320;
        const g = solid.getContext("2d");
        // Greys: how bright each part is
        draw(g, (points)=>{
            g.beginPath();
            points.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
            g.closePath();
        });
        const pixels = g.getImageData(0, 0, 1024, 320);
        const soft = document.createElement("canvas");
        soft.width = 1024;
        soft.height = 320;
        const s = soft.getContext("2d");
        s.filter = "blur(" + halo + "px)";
        s.drawImage(solid, 0, 0);
        s.drawImage(solid, 0, 0);
        const glow = s.getImageData(0, 0, 1024, 320);
        for(let i = 0; i < pixels.data.length; i += 4){
            const alpha = pixels.data[i + 3], bright = pixels.data[i];
            pixels.data[i] = glow.data[i + 3];
            pixels.data[i + 1] = alpha;
            pixels.data[i + 2] = bright;
            pixels.data[i + 3] = 255;
        }
        g.putImageData(pixels, 0, 0);
        const texture = new CanvasTexture(solid);
        texture.anisotropy = 8;
        return this.textures[name] = texture;
    }

    // A knight's greatsword: a long blade that is widest before the point, a guard like two wings, a gem
    private swordTexture(){
        return this.shape("sword", (g, path)=>{
            const M = 160;
            const both = (points:number[][]) => points.concat(points.slice().reverse().map(([x, y]) => [x, 2 * M - y]));
            // The blade in two halves, the upper one brighter, with its groove
            const edge = [[262, M - 26], [300, M - 33], [560, M - 27], [830, M - 35], [905, M - 30], [1000, M]];
            path(both(edge));
            g.fillStyle = "#c4c4c4";
            g.fill();
            path([...edge, [262, M]]);
            g.fillStyle = "#ffffff";
            g.fill();
            path([[280, M - 7], [760, M - 5], [800, M], [760, M + 5], [280, M + 7]]);
            g.fillStyle = "#6e6e6e";
            g.fill();
            // The guard: feathers swept towards the blade
            for(const up of [-1, 1]){
                for(let i = 0; i < 4; i++){
                    const reach = 128 - i * 26, start = 236 + i * 7;
                    path([[start, M], [start + 8 + i * 4, M + up * reach * 0.6], [start + 66 - i * 6, M + up * reach], [start + 40, M + up * reach * 0.55], [start + 30, M]]);
                    g.fillStyle = ["#8c8c8c", "#b4b4b4", "#dadada", "#ffffff"][i];
                    g.fill();
                }
            }
            // The grip with its winding, and the pommel
            g.fillStyle = "#7a7a7a";
            g.fillRect(88, M - 13, 156, 26);
            g.strokeStyle = "#dcdcdc";
            g.lineWidth = 5;
            for(let x = 96; x < 236; x += 20){
                g.beginPath();
                g.moveTo(x, M + 13);
                g.lineTo(x + 12, M - 13);
                g.stroke();
            }
            path([[92, M], [70, M - 27], [42, M], [70, M + 27]]);
            g.fillStyle = "#ffffff";
            g.fill();
            g.beginPath();
            g.arc(258, M, 21, 0, Math.PI * 2);
            g.fillStyle = "#ffffff";
            g.fill();
            g.beginPath();
            g.arc(258, M, 11, 0, Math.PI * 2);
            g.fillStyle = "#585858";
            g.fill();
        });
    }

    private spearTexture(){
        return this.shape("spear", (g, path)=>{
            const M = 160;
            g.fillStyle = "#d0d0d0";
            path([[10, M - 3], [720, M - 11], [720, M + 11], [10, M + 3]]);
            g.fill();
            for(const up of [-1, 1]){
                path([[690, M], [650, M + up * 78], [742, M + up * 40], [1010, M]]);
                g.fillStyle = up < 0 ? "#ffffff" : "#c8c8c8";
                g.fill();
                // Fins on the shaft
                path([[250, M], [180, M + up * 44], [330, M + up * 8]]);
                g.fill();
            }
            path([[730, M - 5], [930, M], [730, M + 5]]);
            g.fillStyle = "#707070";
            g.fill();
        }, 22);
    }

    // The bones of an arm and hand that reaches to the right, its thumb up
    private handTexture(){
        return this.shape("hand", (g)=>{
            g.lineCap = g.lineJoin = "round";
            const bone = (x1:number, y1:number, x2:number, y2:number, w:number)=>{
                g.strokeStyle = "#a8a8a8";
                g.lineWidth = w;
                g.beginPath();
                g.moveTo(x1, y1);
                g.lineTo(x2, y2);
                g.stroke();
                g.fillStyle = "#ffffff";
                for(const [x, y] of [[x1, y1], [x2, y2]]){
                    g.beginPath();
                    g.arc(x, y, w * 0.78, 0, Math.PI * 2);
                    g.fill();
                }
            };
            bone(20, 138, 420, 142, 24);
            bone(20, 186, 420, 180, 20);
            [[455, 140], [450, 165], [462, 190]].forEach(([x, y])=>{
                g.beginPath();
                g.arc(x, y, 20, 0, Math.PI * 2);
                g.fillStyle = "#d8d8d8";
                g.fill();
            });
            const fingers = [[-62, 0.9], [-24, 1], [16, 0.98], [54, 0.84]];
            fingers.forEach(([y, long])=>{
                const base = 470, m = 160;
                let x = base, at = m + y * 0.45;
                [[165 * long, y * 0.62], [125 * long, y * 0.22], [90 * long, -y * 0.12], [62 * long, -y * 0.3]].forEach(([dx, dy], i)=>{
                    bone(x, at, x + dx, at + dy, 17 - i * 3);
                    x += dx;
                    at += dy;
                });
            });
            bone(465, 128, 560, 66, 17);
            bone(560, 66, 650, 38, 14);
            bone(650, 38, 712, 44, 10);
        }, 14);
    }
}
