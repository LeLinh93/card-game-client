// The heroes (and great machines) with a summon scene and a moving picture on the field, by card name.
// The video holds two pictures one above the other: the moving card art on top, and below it the same
// frames with only the hero in white (the matte), so the hero can step out of the card.
export interface Hero{
    title:string;
    // Shown under the name while the voice says it; a machine has none
    line?:string;
    video:string;
    // What it says, or a machine's own noise. Not every hero has one yet.
    voice?:string;
    // The second of the video the scene starts at
    from:number;
    // The light of the scene: bright and deep
    light:string;
    deep:string;
}

const file = (name:string) => import.meta.env.BASE_URL + "heroes/" + name;

export const HEROES:Record<string, Hero> = {
    "Robin the Great": {
        title: "Hero of Meria",
        line: "Follow me, and we will not fall!",
        video: file("robin.mp4?v=2"),
        voice: file("robin.mp3"),
        from: 2.8,
        light: "#ffd97a",
        deep: "#c4761c",
    },
    "Sauran the Magnificent": {
        title: "King of Aetheria",
        line: "Kneel. You stand before your king!",
        video: file("sauran.mp4"),
        voice: file("sauran.mp3"),
        from: 1.2,
        light: "#ffc9a8",
        deep: "#b3202c",
    },
    "Reinhardt von Blutstein": {
        title: "Lord of Blutstein",
        line: "Blood moon tonight? How fitting.",
        video: file("reinhardt.mp4?v=2"),
        voice: file("reinhardt.mp3"),
        from: 0,
        light: "#ff8a78",
        deep: "#a30d18",
    },
    "Arkhalios the Abomination": {
        title: "The Fallen Demigod",
        line: "Your prayers... end with me.",
        video: file("arkhalios.mp4"),
        voice: file("arkhalios.mp3"),
        from: 0,
        light: "#c8ff6a",
        deep: "#3f8f1c",
    },
    "Nefra, the Pale Queen": {
        title: "Queen of Ossara",
        line: "We will be together for eternity.",
        video: file("nefra.mp4"),
        voice: file("nefra.mp3"),
        from: 2.5,
        light: "#f6e3a0",
        deep: "#2f8f86",
    },
    "Aedrion - Grand Magus": {
        title: "Head of the Medives Council",
        line: "Magic has no boundary.",
        video: file("aedrion.mp4"),
        voice: file("aedrion.mp3"),
        from: 2.5,
        light: "#fff3c4",
        deep: "#1f8a5a",
    },
    "Moonhorn, Beast of Elaris": {
        title: "Guardian of Nythar",
        video: file("moonhorn.mp4"),
        voice: file("moonhorn.mp3"),
        from: 2.9,
        light: "#f4ecc0",
        deep: "#3f7f78",
    },
    "Karrug, the Walking Forest": {
        title: "The Forest Awake",
        video: file("karrug.mp4"),
        voice: file("karrug.mp3"),
        from: 2.5,
        light: "#ffd2a0",
        deep: "#a8321c",
    },
    "Eis - Grand Magus": {
        title: "The Winter Sorceress",
        line: "Anything can be frozen, even time.",
        video: file("eis.mp4"),
        voice: file("eis.mp3"),
        from: 2.5,
        light: "#d6f1ff",
        deep: "#2f6fb8",
    },
    "Elmo the Inquisitor": {
        title: "The Lucky Inquisitor",
        line: "Today is my lucky day!",
        video: file("elmo.mp4"),
        voice: file("elmo.mp3"),
        from: 2.4,
        light: "#ffe08a",
        deep: "#c4821c",
    },
    "Erzsebet, the Blood Countess": {
        title: "Countess of Blutstein",
        line: "My my, what an exquisite blood.",
        video: file("erzsebet.mp4"),
        voice: file("erzsebet.mp3"),
        from: 2.5,
        light: "#ff8a8a",
        deep: "#a00d22",
    },
    "Grand Magus Elkisa of the High Spire": {
        title: "Archmage of Aetheria",
        line: "Only the stars are above us.",
        video: file("elkisa.mp4"),
        voice: file("elkisa.mp3"),
        from: 2.5,
        light: "#cfe6ff",
        deep: "#3558c8",
    },
    "Flying Fortress": {
        title: "Pride of Stonehelm",
        video: file("fortress.mp4"),
        voice: file("fortress.mp3"),
        from: 3.07,
        light: "#ffcf8a",
        deep: "#d0561a",
    },
};

export const SUMMON_SOUND = file("summon.mp3");

// Face down, or still being built, it is not there yet
export function heroOf(card:{name:string, isHidden?:boolean, site?:unknown}):Hero{
    return card && !card.isHidden && !card.site ? HEROES[card.name] || null : null;
}

// When the scenes play: every time, only the first time in a match, or never. Kept in the browser.
export type SummonScenes = "always" | "first" | "never";
const SETTING = "summonScenes";

export function summonScenes():SummonScenes{
    const kept = localStorage.getItem(SETTING);
    return kept === "first" || kept === "never" ? kept : "always";
}

export function keepSummonScenes(value:SummonScenes){
    localStorage.setItem(SETTING, value);
}

const videos = new Map<string, Promise<HTMLVideoElement>>();

// The hero's looping video, loaded once and then kept; null when it can't be loaded, so a match never waits on it
export function heroVideo(hero:Hero):Promise<HTMLVideoElement>{
    if(!videos.has(hero.video)){
        videos.set(hero.video, new Promise((resolve)=>{
            const video = document.createElement("video");
            video.muted = true;
            video.loop = true;
            video.playsInline = true;
            video.preload = "auto";
            const give = (answer:HTMLVideoElement)=>{
                clearTimeout(limit);
                if(answer && !answer.paused){
                    answer.pause();
                }
                if(!answer){
                    videos.delete(hero.video);
                }
                resolve(answer);
            };
            const limit = window.setTimeout(()=>{give(null)}, 8000);
            video.oncanplaythrough = ()=>{
                video.oncanplaythrough = null;
                give(video);
            };
            video.onerror = ()=>{give(null)};
            video.src = hero.video;
            video.load();
            // Safari on an iPad only loads a whole video once it plays
            video.play().catch(()=>{});
        }));
    }
    return videos.get(hero.video);
}
