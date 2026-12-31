import {backImage, Look} from "../looks";
import {GameCard} from "./protocol";
import {cardCanvas, loadImage} from "./cardTexture";
import {heroOf, HEROES, heroVideo, SUMMON_SOUND, summonScenes} from "./heroes";
import {loadFile} from "../sounds";
import {SummonScene} from "./summonScene";
import {frameOf} from "../components/CardView";

// The longest the match waits for the scene's pictures; without them the card is just placed
const WAIT_LIMIT = 4000;

export interface PlayingSummon{
    // Done once the card has hit its zone, and once the scene is over
    impact:Promise<void>;
    end:Promise<void>;
    stop:()=>void;
}

// Whether this card gets a scene now. seen: the heroes that had one in this match.
export function hasScene(card:GameCard, seen:Set<string>):boolean{
    const when = summonScenes();
    return !!heroOf(card) && when !== "never" && !(when === "first" && seen.has(card.name));
}

// Draws the hero's big card and loads the rest ahead, so the scene starts right when the card is played
export function prepareSummon(card:GameCard, look:Look):Promise<unknown>{
    // Not heroOf: the cards in the player's own hand count as hidden
    return HEROES[card.name] && summonScenes() !== "never" ? sceneParts(card, look) : Promise.resolve();
}

function sceneParts(card:GameCard, look:Look){
    // Ready in time or not, the scene doesn't wait for its sounds
    [SUMMON_SOUND, HEROES[card.name].voice].filter(Boolean).forEach(url => loadFile(url).catch(()=>{}));
    return Promise.all([heroVideo(HEROES[card.name]), cardCanvas(card, 2), loadImage(frameOf(card.type)), loadImage(backImage(look.cardBack))]);
}

// Gets the scene ready and starts it in the stage; null when its pictures can't be had
export async function playSummon(stage:HTMLElement, card:GameCard, look:Look, zone:()=>DOMRect):Promise<PlayingSummon>{
    const hero = heroOf(card);
    const parts = sceneParts(card, look);
    parts.catch(()=>{});
    let limit = 0;
    const late = new Promise<null>((resolve)=>{limit = window.setTimeout(()=>{resolve(null)}, WAIT_LIMIT)});
    let scene:SummonScene = null;
    try{
        const got = await Promise.race([parts, late]);
        if(!got || !got[0]){
            return null;
        }
        const [video, front, frame, back] = got;
        stage.classList.add("playing");
        scene = new SummonScene(stage, {hero, video, front, frame, back, zone});
        scene.setName(card.name);
    }
    catch(e){
        console.log("summon scene failed", e);
        stage.classList.remove("playing");
        return null;
    }
    finally{
        clearTimeout(limit);
    }
    let hit:()=>void;
    const impact = new Promise<void>((resolve)=>{hit = resolve});
    let over = false;
    const close = (stopSound:boolean)=>{
        if(!over){
            over = true;
            stage.classList.remove("playing");
            scene.dispose(stopSound);
        }
    };
    const end = scene.play(()=>{hit()}).then(()=>{close(false)});
    return {impact, end, stop:()=>{hit(); close(true)}};
}
