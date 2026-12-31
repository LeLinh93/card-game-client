import {useEffect} from "react";
import {onVolume, volumeOf} from "./volume";

// The music (public/music): "menu" on the menus after login, "battle" in a match.
// A file plays from its beginning; when it reaches from + seconds it goes back to "from", where it sounds
// the same, so there is no gap (an mp3 always has a bit of silence at its ends).
export type Track = "menu" | "battle";
const TRACKS:{[track in Track]:{file:string, from:number, seconds:number, volume:number}} = {
    menu:{file:"menu.mp3", from:1, seconds:111.99, volume:0.8},
    battle:{file:"battle.mp3", from:4.494, seconds:114.74, volume:0.5},
};
// How long one track takes to fade into the other, in seconds
const FADE = 1.5;

// The songs are decoded into memory and looped there: the plain <audio> loop stalls on big files.
// Kept on window so a dev-server reload of this file reuses it instead of starting a second copy.
interface Music{
    context:AudioContext;
    // The volume of each track that has been started
    playing:{[track in Track]?:GainNode};
    // What stops a track, so that it can start from its beginning again
    sources:{[track in Track]?:AudioBufferSourceNode};
    songs:{[track in Track]?:AudioBuffer};
    current:Track;
}
const page = window as unknown as {gameMusic?:Music};

function gameMusic():Music{
    if(!page.gameMusic){
        page.gameMusic = {context:new AudioContext(), playing:{}, sources:{}, songs:{}, current:null};
    }
    return page.gameMusic;
}

function fade(music:Music, track:Track, to:number){
    const gain = music.playing[track].gain, now = music.context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(to, now, FADE / 4);
}

// How loud a track is while it is the one that plays
const loudness = (track:Track)=>TRACKS[track].volume * volumeOf("music");

// Loads a track the first time it is wanted and starts it, silent, on its loop
function load(music:Music, track:Track){
    if(music.playing[track]){
        return;
    }
    const {file, from, seconds} = TRACKS[track], {context} = music;
    const volume = context.createGain();
    volume.gain.value = 0;
    volume.connect(context.destination);
    music.playing[track] = volume;
    const ready = music.songs[track] ? Promise.resolve(music.songs[track]) : fetch(import.meta.env.BASE_URL + "music/" + file)
        .then(answer => answer.arrayBuffer())
        .then(data => context.decodeAudioData(data));
    ready
        .then((song)=>{
            music.songs[track] = song;
            // Left again before it was loaded, and started anew since
            if(music.playing[track] !== volume){
                return;
            }
            const source = context.createBufferSource();
            source.buffer = song;
            source.loop = true;
            source.loopStart = from;
            source.loopEnd = Math.min(from + seconds, song.duration);
            source.connect(volume);
            source.start();
            music.sources[track] = source;
        })
        .catch((e)=>{
            // Tried again the next time the track is wanted
            if(music.playing[track] === volume){
                delete music.playing[track];
            }
            console.warn("The " + track + " music couldn't load", e);
        });
}

// Fades the playing track out until another one starts, so that the end of a match can be heard
export function hushMusic(){
    const music = gameMusic();
    if(music.current && music.playing[music.current]){
        fade(music, music.current, 0);
    }
}

// Plays the track and fades the other one out; null pauses the music.
// If the browser blocks playing before the player has clicked anything, it starts on the next click or key.
export function useMusic(track:Track){
    useEffect(()=>{
        const music = gameMusic();
        music.current = track;
        if(!track){
            music.context.suspend().catch(()=>{});
            return;
        }
        // Each match starts with the beginning of its song; the menu song goes on where it was
        if(track === "battle" && music.playing.battle){
            music.sources.battle?.stop();
            music.playing.battle.disconnect();
            delete music.sources.battle;
            delete music.playing.battle;
        }
        load(music, track);
        (Object.keys(music.playing) as Track[]).forEach((t)=>{fade(music, t, t === track ? loudness(t) : 0)});
        const turned = onVolume(()=>{fade(music, track, loudness(track))});
        const start = ()=>{
            if(music.current){
                music.context.resume().catch(()=>{});
            }
        };
        start();
        window.addEventListener("pointerdown", start, {once:true});
        window.addEventListener("keydown", start, {once:true});
        return ()=>{
            turned();
            window.removeEventListener("pointerdown", start);
            window.removeEventListener("keydown", start);
        };
    }, [track]);
}
