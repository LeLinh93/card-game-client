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
    // Browsers keep the page silent until the player clicks or presses a key
    const wake = ()=>{
        if(context.state === "suspended"){
            context.resume().catch(()=>{});
        }
    };
    wake();
    window.addEventListener("pointerdown", wake, true);
    window.addEventListener("keydown", wake, true);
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
    if(sound !== "victory"){
        source.playbackRate.value = 0.96 + Math.random() * 0.08;
    }
    const gain = context.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(output);
    source.start();
}
