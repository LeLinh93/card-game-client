import {useEffect, useRef, useState} from "react";
import "./VolumeControl.css";
import {type Channel, setVolume, useVolumes} from "../volume";

const CHANNELS:{channel:Channel, label:string}[] = [{channel:"music", label:"Music"}, {channel:"sound", label:"Sound"}];

// The speaker button and, once it is clicked, how loud the music and the sounds are
export function VolumeControl(){
    const [open, setOpen] = useState(false);
    const volumes = useVolumes();
    const box = useRef<HTMLDivElement>(null);
    const silent = volumes.music === 0 && volumes.sound === 0;

    useEffect(()=>{
        if(!open){
            return;
        }
        const outside = (e:PointerEvent)=>{
            if(!box.current?.contains(e.target as Node)){
                setOpen(false);
            }
        };
        const escape = (e:KeyboardEvent)=>{
            if(e.key === "Escape"){
                setOpen(false);
            }
        };
        window.addEventListener("pointerdown", outside, true);
        window.addEventListener("keydown", escape);
        return ()=>{
            window.removeEventListener("pointerdown", outside, true);
            window.removeEventListener("keydown", escape);
        };
    }, [open]);

    return(
        <div className="volume" ref={box}>
            <button className="volume-button" title="Music and sound" aria-label="Music and sound" aria-expanded={open} onClick={()=>{setOpen(!open)}}>
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2"
                     strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/>
                    {silent ? <path d="M16 9l6 6M22 9l-6 6"/> : <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>}
                </svg>
            </button>
            {open ? (
                <div className="volume-panel panel">
                    {CHANNELS.map(({channel, label})=>(
                        <label key={channel}>
                            <span>{label}</span>
                            <input type="range" min={0} max={100} value={Math.round(volumes[channel] * 100)}
                                   onChange={(e)=>{setVolume(channel, Number(e.target.value) / 100)}}/>
                            <output>{volumes[channel] ? Math.round(volumes[channel] * 100) + "%" : "Off"}</output>
                        </label>
                    ))}
                </div>
            ) : null}
        </div>
    )
}
