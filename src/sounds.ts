import {onVolume, volumeOf} from "./volume";

// The game's sound effects (public/sfx, made with tools/sfx.py).

// How loud all the effects are, next to the music (0 to 1)
const VOLUME = 0.6;
// The same sound asked for again within this time (ms) plays once
const REPEAT_GAP = 45;

// Each sound with its files: one is picked at random, so repeated sounds don't all sound alike
const SOUNDS = {
    attackLift:["attack_lift"],
    attackHit:["attack_hit_1", "attack_hit_2", "attack_hit_3"],
    attackPlayer:["attack_player"],
    attackBlock:["attack_block"],
    victory:["victory"],
    defeat:["defeat"],
};
export type Sound = keyof typeof SOUNDS;

let context:AudioContext = null;
let output:GainNode = null;
const files = new Map<string, AudioBuffer>();
const lastPlayed = new Map<Sound, number>();

// Loads every sound ahead, so they play the moment something happens
export function loadSounds(){
    if(context){
        return;
    }
    context = new AudioContext();
    output = context.createGain();
    const setLoudness = ()=>{output.gain.value = VOLUME * volumeOf("sound")};
    setLoudness();
    onVolume(setLoudness);
    output.connect(context.destination);
    Object.values(SOUNDS).flat().forEach((name)=>{
        fetch(import.meta.env.BASE_URL + "sfx/" + name + ".mp3")
            .then((answer)=>{
                if(!answer.ok){
                    throw new Error(String(answer.status));
                }
                return answer.arrayBuffer();
            })
            .then(data => context.decodeAudioData(data))
            .then((buffer)=>{files.set(name, buffer)})
            .catch(e => console.warn("The sound " + name + " couldn't load", e));
    });
    wakeAudio(context);
}

// Browsers keep the page silent until the player clicks or presses a key. Safari on an iPad only counts a tap
// once the finger is lifted, and stops the sound ("interrupted") while another app is open.
export function wakeAudio(audio:AudioContext, wanted:()=>boolean = ()=>true){
    const wake = ()=>{
        if(audio.state !== "running" && !document.hidden && wanted()){
            audio.resume().catch(()=>{});
        }
    };
    wake();
    ["pointerdown", "pointerup", "touchend", "click", "keydown"].forEach(name => window.addEventListener(name, wake, true));
    document.addEventListener("visibilitychange", wake);
}

// A longer sound of its own (a hero's voice), by its address
const long = new Map<string, Promise<AudioBuffer>>();

export function loadFile(url:string):Promise<AudioBuffer>{
    loadSounds();
    if(!long.has(url)){
        const loading = fetch(url).then(answer => answer.arrayBuffer()).then(data => context.decodeAudioData(data));
        // Tried again the next time it is wanted
        loading.catch(()=>{long.delete(url)});
        long.set(url, loading);
    }
    return long.get(url);
}

// Plays it "delay" seconds from now; what it returns stops it. Safari doesn't play an <audio> that no tap
// started, so it goes through the same output as the other sounds. Loaded late, it joins at the right moment.
export function playFile(url:string, volume:number, delay = 0):()=>void{
    loadSounds();
    const at = context.currentTime + delay;
    let source:AudioBufferSourceNode = null, stopped = false;
    loadFile(url).then((buffer)=>{
        const late = Math.max(0, context.currentTime - at);
        if(stopped || context.state !== "running" || late >= buffer.duration){
            return;
        }
        source = context.createBufferSource();
        source.buffer = buffer;
        const gain = context.createGain();
        gain.gain.value = volume * volumeOf("sound");
        source.connect(gain).connect(context.destination);
        source.start(Math.max(at, context.currentTime), late);
    }).catch(e => console.warn("The sound " + url + " couldn't play", e));
    return ()=>{
        stopped = true;
        if(source){
            source.stop();
        }
    };
}

// volume: next to the other effects (1 is full)
export function playSound(sound:Sound, volume = 1){
    // Before the first click nothing can play, and waiting sounds would all burst out at once
    if(!context || context.state !== "running"){
        return;
    }
    const at = performance.now();
    if(at - (lastPlayed.get(sound) ?? -Infinity) < REPEAT_GAP){
        return;
    }
    const names = SOUNDS[sound];
    const buffer = files.get(names[Math.floor(Math.random() * names.length)]);
    if(!buffer){
        return;
    }
    lastPlayed.set(sound, at);
    const source = context.createBufferSource();
    source.buffer = buffer;
    // A little higher or lower each time; the melody always as it is
    if(sound !== "victory" && sound !== "defeat"){
        source.playbackRate.value = 0.96 + Math.random() * 0.08;
    }
    const gain = context.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(output);
    source.start();
}
