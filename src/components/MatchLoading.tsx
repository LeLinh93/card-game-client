import {useEffect, useState} from "react";
import "./MatchLoading.css";

// One picture (public/image/loadingGame), chosen at random for each match. Paths are
// relative to where the game is served (BASE_URL), e.g. robinlinh.com/cardgame/
const PICTURES = ["meria", "aetheria", "blutstein", "stonehelm", "medives", "nythar", "robin_dawn", "dragon_gate", "blood_moon"]
    .map(name => import.meta.env.BASE_URL + "image/loadingGame/" + name + ".jpg");
// A long wait (looking for an opponent) moves on to the next picture
const PICTURE_SECONDS = 9;
// The picture of the last loading screen. A match shows two in a row, one while the 3D engine loads and one while
// the match does; the second goes on with the first one's picture.
let last = {picture:Math.floor(Math.random() * PICTURES.length), at:0};
const SAME_MATCH = 2000;

function firstPicture(){
    if(performance.now() - last.at > SAME_MATCH && last.at > 0){
        // Any picture but the one shown before the last match
        last.picture = (last.picture + 1 + Math.floor(Math.random() * (PICTURES.length - 1))) % PICTURES.length;
    }
    return last.picture;
}

const TIPS = [
    "You can activate your face-down structure card during your turn",
    "Activate effect has the same summoning sickness as attack",
    "Killing a Hero enemy earn you 2 resources instead of 1",
    "Unit with Range won't take counter damage when attack",
];
const TIP_SECONDS = 5;

// How long the screen takes to fade away once the match starts (see Match)
export const LOADING_FADE = 500;

// The screen over a match until it starts: a picture of the world, a
// spinner, what is happening now ("status", e.g. looking for an opponent) and a game tip.
// "leaving" fades it out; with "onCancel", a Cancel button gives up waiting.
export function MatchLoading(props:{status?:string, leaving?:boolean, onCancel?:()=>void}){
    const [picture, setPicture] = useState(firstPicture);
    const [tip, setTip] = useState(()=>Math.floor(Math.random() * TIPS.length));

    useEffect(()=>{
        // Load every picture now so each one is ready when its turn comes
        PICTURES.forEach((src)=>{new Image().src = src});
        const stamp = window.setInterval(()=>{last.at = performance.now()}, 250);
        last.at = performance.now();
        const pictures = window.setInterval(()=>{setPicture(last.picture = (last.picture + 1) % PICTURES.length)}, PICTURE_SECONDS * 1000);
        const tips = window.setInterval(()=>{setTip(t => (t + 1) % TIPS.length)}, TIP_SECONDS * 1000);
        return ()=>{
            window.clearInterval(stamp);
            window.clearInterval(pictures);
            window.clearInterval(tips);
        };
    }, []);

    return(
        <div className={props.leaving ? "match-loading leaving" : "match-loading"} role="status" aria-live="polite"
             style={{transitionDuration:LOADING_FADE + "ms"}}>
            {PICTURES.map((src, i) => (
                <img key={src} className={i === picture ? "match-loading-picture shown" : "match-loading-picture"} src={src} alt=""/>
            ))}
            <div className="match-loading-shade"/>
            {props.onCancel ? <button className="match-loading-cancel" onClick={props.onCancel}>Cancel</button> : null}
            <div className="match-loading-bar">
                <span className="match-loading-spinner" aria-hidden="true"/>
                <div className="match-loading-text">
                    {props.status ? <span className="match-loading-status">{props.status}</span> : null}
                    <span key={tip} className="match-loading-tip"><b>Tip:</b> {TIPS[tip]}</span>
                </div>
            </div>
        </div>
    )
}
