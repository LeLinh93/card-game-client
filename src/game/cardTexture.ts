import {createElement} from "react";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import {toCanvas} from "html-to-image";
import {CardFace, CardView} from "../components/CardView";
import {imageUrl} from "../api";
import attackEmblem from "../img/ui/stat_attack.png";
import defenseEmblem from "../img/ui/stat_defense.png";
import healthEmblem from "../img/ui/stat_health.png";

// The card template's size in px (components/card.css)
export const CARD_WIDTH = 400;
export const CARD_HEIGHT = 710;
// The side of the square pictures of the cards on the field
const SQUARE_SIZE = 512;
// The lines below are given for a square of 256 px
const LINE = SQUARE_SIZE / 256;

// The emblems along the bottom of a field card: their height and centre, the middle of their number
// (all as parts of the square) and the number's size
const EMBLEMS = [
    {image:attackEmblem, height:0.255, x:0.16, y:0.85, text:0.855},
    {image:defenseEmblem, height:0.25, x:0.5, y:0.853, text:0.855},
    {image:healthEmblem, height:0.265, x:0.84, y:0.845, text:0.855},
];
const NUMBER_SIZE = 0.185;
// The health of a wounded card
const WOUNDED = "#ffb35c";
let emblems:Promise<HTMLImageElement[]> = null;

// The browser only loads a font when something on the page uses it, so what is drawn asks for it first
const cardFont = () => Promise.all([document.fonts.load("bold 40px GWENT"), document.fonts.load("40px GWENT")]).catch(()=>{});

function loadEmblems():Promise<HTMLImageElement[]>{
    if(!emblems){
        emblems = Promise.all(EMBLEMS.map(async ({image})=>{
            const img = new Image();
            img.src = image;
            await img.decode();
            return img;
        }));
        emblems.catch(()=>{emblems = null});
    }
    return emblems;
}

const cache = new Map<string, Promise<HTMLCanvasElement>>();

// Each picture is drawn once; a failed one (e.g. the picture didn't load) is tried again next time
function cached(key:string, draw:()=>Promise<HTMLCanvasElement>):Promise<HTMLCanvasElement>{
    if(!cache.has(key)){
        const drawing = draw();
        drawing.catch(()=>{cache.delete(key)});
        cache.set(key, drawing);
    }
    return cache.get(key);
}

// The card drawn with the same template as the hand (CardView), as a canvas for a 3D texture.
// The stats are part of the key, so a changed card is drawn again.
// sharp: how many pixels for each of the template's (2 for a card shown big)
export function cardCanvas(card:CardFace, sharp = 1):Promise<HTMLCanvasElement>{
    const key = JSON.stringify([card.name, card.type, card.imagePath, card.resources, card.attack, card.defense, card.health, card.description, card.header, !!card.hero, sharp]);
    return cached(key, ()=>draw(card, sharp));
}

// A card on the field shows only its picture, cut to a square (the SquareCard model)
export function squareCanvas(imagePath:string):Promise<HTMLCanvasElement>{
    return cached("square:" + imagePath, async ()=>{
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = imageUrl(imagePath);
        await img.decode();
        return squareFrom(img);
    });
}

// What the band along the top says; "done" fills it from the left (building progress, 0 to 1)
export interface FieldBand{
    text:string;
    color:string;
    done?:number;
}

// A card on the field: its square picture, for a unit or structure with its attack, defense and health
// in emblems along the bottom, as they are now (health in orange when wounded), a red X in the top left corner when its effects are negated,
// and a band along the top while it is stunned or still being built
// With no picture path only what goes over the picture is drawn (for a hero's moving picture).
export function fieldSquareCanvas(imagePath:string, stats:{attack:number, defense:number, health:number, wounded?:boolean}, negated = false, band:FieldBand = null, counters = 0):Promise<HTMLCanvasElement>{
    return cached("field:" + imagePath + ":" + (stats ? [stats.attack, stats.defense, stats.health, stats.wounded].join("/") : "") + (negated ? ":negated" : "") + (band ? ":" + band.text : "") + (counters ? ":c" + counters : ""), async ()=>{
        const picture = imagePath ? await squareCanvas(imagePath) : null;
        await cardFont();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = SQUARE_SIZE;
        const g = canvas.getContext("2d");
        if(picture){
            g.drawImage(picture, 0, 0);
        }
        if(band){
            drawBand(g, band);
        }
        if(negated){
            drawNegated(g);
        }
        if(counters > 0){
            drawCounters(g, counters);
        }
        if(!stats){
            return canvas;
        }
        const images = await loadEmblems();
        // The picture darkens softly towards the bottom, so the emblems stand out
        const shade = g.createLinearGradient(0, SQUARE_SIZE * 0.7, 0, SQUARE_SIZE);
        shade.addColorStop(0, "rgba(8, 9, 14, 0)");
        shade.addColorStop(1, "rgba(8, 9, 14, 0.7)");
        g.fillStyle = shade;
        g.fillRect(0, SQUARE_SIZE * 0.7, SQUARE_SIZE, SQUARE_SIZE * 0.3);
        [stats.attack, stats.defense, stats.health].forEach((value, i)=>{
            const {height, x, y, text} = EMBLEMS[i];
            const h = height * SQUARE_SIZE;
            const w = h * images[i].width / images[i].height;
            g.save();
            g.shadowColor = "rgba(0, 0, 0, 0.8)";
            g.shadowBlur = 6 * LINE;
            g.shadowOffsetY = 2 * LINE;
            g.drawImage(images[i], x * SQUARE_SIZE - w / 2, y * SQUARE_SIZE - h / 2, w, h);
            g.restore();
            const shown = String(value ?? 0);
            // Three digits get smaller, so they stay inside
            g.font = "bold " + Math.round(SQUARE_SIZE * NUMBER_SIZE * (shown.length > 2 ? 0.75 : 1)) + "px GWENT, Georgia, serif";
            g.textAlign = "center";
            g.textBaseline = "middle";
            g.lineJoin = "round";
            g.lineWidth = 5 * LINE;
            g.strokeStyle = "#0b0a0c";
            g.fillStyle = i === 2 && stats.wounded ? WOUNDED : "#fff";
            g.strokeText(shown, x * SQUARE_SIZE, text * SQUARE_SIZE);
            g.fillText(shown, x * SQUARE_SIZE, text * SQUARE_SIZE);
        });
        return canvas;
    });
}

function drawBand(g:CanvasRenderingContext2D, band:FieldBand){
    const height = Math.round(SQUARE_SIZE * 0.2);
    // Left of the middle: the card type's icon is in the top right corner
    const textX = SQUARE_SIZE * 0.4;
    g.fillStyle = "rgba(10, 12, 16, 0.82)";
    g.fillRect(0, 0, SQUARE_SIZE, height);
    g.fillStyle = band.color;
    g.fillRect(0, 0, SQUARE_SIZE * (band.done ?? 1), height);
    g.font = "bold " + Math.round(height * 0.58) + "px GWENT, Georgia, serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 5 * LINE;
    g.strokeStyle = "#000";
    g.fillStyle = "#fff";
    g.strokeText(band.text, textX, height / 2 + 2);
    g.fillText(band.text, textX, height / 2 + 2);
}

// How many counters lie on the card: a glowing star with the number, at the left edge under the diamond
function drawCounters(g:CanvasRenderingContext2D, counters:number){
    const x = SQUARE_SIZE * 0.18, y = SQUARE_SIZE * 0.48, r = SQUARE_SIZE * 0.175;
    g.save();
    g.beginPath();
    for(let i = 0; i < 16; i++){
        const length = i % 4 === 0 ? r : i % 2 === 0 ? r * 0.82 : r * 0.62;
        const angle = i * Math.PI / 8 - Math.PI / 2;
        g.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
    }
    g.closePath();
    const fill = g.createRadialGradient(x, y, 0, x, y, r);
    fill.addColorStop(0, "#3f63c4");
    fill.addColorStop(0.6, "#2b469c");
    fill.addColorStop(1, "#dbe8ff");
    g.shadowColor = "rgba(150, 195, 255, 1)";
    g.shadowBlur = 26 * LINE;
    g.fillStyle = fill;
    g.fill();
    g.fill();
    g.shadowBlur = 0;
    g.lineWidth = 3 * LINE;
    g.strokeStyle = "#f3f7ff";
    g.stroke();
    g.font = "bold " + Math.round(SQUARE_SIZE * 0.18) + "px GWENT, Georgia, serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 5 * LINE;
    g.strokeStyle = "#0b1330";
    g.fillStyle = "#fff";
    g.strokeText(String(counters), x, y + 2);
    g.fillText(String(counters), x, y + 2);
    g.restore();
}

// A red X with a dark edge in the top left corner
function drawNegated(g:CanvasRenderingContext2D){
    const from = SQUARE_SIZE * 0.06, to = SQUARE_SIZE * 0.2;
    g.lineCap = "round";
    [["rgba(0, 0, 0, 0.85)", 14], ["#e0322b", 8]].forEach(([color, width])=>{
        g.strokeStyle = color as string;
        g.lineWidth = (width as number) * LINE;
        g.beginPath();
        g.moveTo(from, from);
        g.lineTo(to, to);
        g.moveTo(to, from);
        g.lineTo(from, to);
        g.stroke();
    });
}

// Fetches a card's picture into the browser's cache, for when the card is shown
export function preloadPicture(imagePath:string):Promise<void>{
    return new Promise((resolve, reject)=>{
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = ()=>{resolve()};
        img.onerror = ()=>{reject(new Error("no picture " + imagePath))};
        img.src = imageUrl(imagePath);
    });
}

export function loadImage(src:string):Promise<HTMLImageElement>{
    const img = new Image();
    img.src = src;
    return img.decode().then(() => img);
}

// The whole picture on a canvas
export function canvasOf(img:HTMLImageElement):HTMLCanvasElement{
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext("2d").drawImage(img, 0, 0);
    return canvas;
}

// A deck's texture: the card back between top and bottom (parts of the height), and below it the
// cards' paper edges
export function deckCanvas(back:HTMLImageElement, top:number, bottom:number):HTMLCanvasElement{
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 1024;
    const context = canvas.getContext("2d");
    context.fillStyle = "#8d8474";
    context.fillRect(0, 0, 512, 1024);
    for(let x = 0; x < 512; x += 8){
        context.fillStyle = "rgba(30, 24, 18, " + (0.35 + 0.3 * Math.abs(Math.sin(x * 1.7))) + ")";
        context.fillRect(x, 0, 4, 1024);
    }
    context.drawImage(back, 0, top * 1024, 512, (bottom - top) * 1024);
    return canvas;
}

// The middle square of a picture
export function squareFrom(img:CanvasImageSource & {width:number, height:number}):HTMLCanvasElement{
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SQUARE_SIZE;
    const side = Math.min(img.width, img.height);
    canvas.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, SQUARE_SIZE, SQUARE_SIZE);
    return canvas;
}

const SAFARI = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent) || /iPad|iPhone/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));

async function draw(card:CardFace, sharp:number):Promise<HTMLCanvasElement>{
    // Rendered out of sight, at full size, then copied to a canvas
    const holder = document.createElement("div");
    holder.style.cssText = "position:fixed; left:-10000px; top:0; width:" + CARD_WIDTH + "px; height:" + CARD_HEIGHT + "px; pointer-events:none";
    document.body.appendChild(holder);
    const root = createRoot(holder);
    try{
        flushSync(()=>{root.render(createElement(CardView, {card}))});
        await Promise.all(Array.from(holder.querySelectorAll("img")).map(img => img.decode().catch(()=>{})));
        await cardFont();
        const paint = () => toCanvas(holder.firstElementChild as HTMLElement, {width:CARD_WIDTH, height:CARD_HEIGHT, pixelRatio:sharp, cacheBust:false});
        // Safari leaves the pictures and the font out of the first drawings
        for(let i = 0; SAFARI && i < 2; i++){
            await paint();
        }
        return await paint();
    }
    finally{
        root.unmount();
        holder.remove();
    }
}
