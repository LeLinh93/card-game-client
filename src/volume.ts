import {useSyncExternalStore} from "react";

// How loud the player wants the music and the sounds, 0 to 1, kept in this browser
export type Channel = "music" | "sound";
export type Volumes = Record<Channel, number>;
const KEY = "volumes";
const START:Volumes = {music:1, sound:1};

const between = (value:unknown, otherwise:number)=>typeof value === "number" && value >= 0 && value <= 1 ? value : otherwise;

function read():Volumes{
    try{
        const saved = JSON.parse(localStorage.getItem(KEY)) || {};
        return {music:between(saved.music, START.music), sound:between(saved.sound, START.sound)};
    }catch{
        return START;
    }
}

let volumes = read();
const listeners = new Set<()=>void>();

export function volumeOf(channel:Channel):number{
    return volumes[channel];
}

export function setVolume(channel:Channel, value:number){
    volumes = {...volumes, [channel]:Math.min(1, Math.max(0, value))};
    try{
        localStorage.setItem(KEY, JSON.stringify(volumes));
    }catch{
        // Private windows may not keep it; it still counts until the page is closed
    }
    listeners.forEach(listener => listener());
}

// Calls listener after every change; the answer stops that
export function onVolume(listener:()=>void):()=>void{
    listeners.add(listener);
    return ()=>{listeners.delete(listener)};
}

export function useVolumes():Volumes{
    return useSyncExternalStore(onVolume, ()=>volumes);
}
