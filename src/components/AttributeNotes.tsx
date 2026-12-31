import "./AttributeNotes.css";
import {useEffect, useRef, useState} from "react";
import type {PointerEvent, ReactNode} from "react";
import {createPortal} from "react-dom";
import {api, Attribute} from "../api";
import type {CardFace} from "./CardView";
import {CardZoom} from "./CardZoom";
import {HOLD} from "../touch";

// The explanations come from the server, as the card admin has them; loaded once for the whole game
let known:Attribute[] = null;
let loading:Promise<Attribute[]> = null;

function loadAttributes():Promise<Attribute[]>{
    if(!loading){
        loading = api.attributes().then(list => known = list);
        // Without them there are no notes; the next card shown tries again
        loading.catch(()=>{loading = null});
    }
    return loading;
}

// A keyword of the card's text, not an attribute of the card
const PROTECTION:Attribute = {name:"protection", des:"Negates the damage of the next hits: the number is how many. Each time a protected card attacks, it loses 1 Protection."};

function useNotes(names:string[], text:string):Attribute[]{
    const [list, setList] = useState(known);
    const missing = !list && (names || []).length > 0;
    useEffect(()=>{
        if(!missing){
            return;
        }
        let left = false;
        loadAttributes().then(l => left || setList(l), ()=>{});
        return ()=>{left = true};
    }, [missing]);
    return (list || []).filter(a => (names || []).includes(a.name)).concat(/\bProtection \d/.test(text || "") ? [PROTECTION] : []);
}

// What each attribute of a card means, shown with a card the player looks at. It takes no mouse
// events: the pointer goes through it to what lies under it.
export function AttributeNotes(props:{attributes:string[], text?:string}){
    const notes = useNotes(props.attributes, props.text);
    if(notes.length === 0){
        return null;
    }
    return(
        <div className="attribute-notes" role="note">
            {notes.map(({name, des}) => (
                <p key={name}><strong>{name.charAt(0).toUpperCase() + name.slice(1)}</strong>{des}</p>
            ))}
        </div>
    )
}

// The width of the notes with their gap to the card (AttributeNotes.css)
const NOTES_SPACE = 252;

// The side of a card with room for its notes
export function notesSide(card:{left:number, right:number}):"left" | "right"{
    return card.right + NOTES_SPACE <= window.innerWidth || card.left < NOTES_SPACE ? "right" : "left";
}

// Around a card in a list: its notes show beside it while the pointer is over it. They are drawn on
// the page itself, so a list that scrolls doesn't cut them off.
// A finger has nowhere to hover: resting it on the card shows the card big ("card"), and the tap it ends
// with does nothing else. Moving it scrolls the list as usual.
export function WithAttributeNotes(props:{attributes:string[], text?:string, card?:CardFace, children:ReactNode}){
    const [zoomed, setZoomed] = useState(false);
    const hold = useRef(0);
    const held = useRef(false);
    const from = useRef({x:0, y:0});
    const letGo = ()=>{window.clearTimeout(hold.current)};
    useEffect(()=>letGo, []);
    const press = (e:PointerEvent<HTMLDivElement>)=>{
        letGo();
        held.current = false;
        if(e.pointerType !== "mouse" && props.card && !zoomed){
            from.current = {x:e.clientX, y:e.clientY};
            hold.current = window.setTimeout(()=>{
                held.current = true;
                setZoomed(true);
            }, HOLD);
        }
    };
    const move = (e:PointerEvent<HTMLDivElement>)=>{
        if(Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > 10){
            letGo();
        }
    };
    const [place, setPlace] = useState<{top:number, left:number, right:number}>(null);
    const enter = (e:PointerEvent<HTMLDivElement>)=>{
        // A finger scrolls the list and has nowhere to hover
        if(e.pointerType === "mouse"){
            const {top, left, right} = e.currentTarget.getBoundingClientRect();
            setPlace({top:Math.max(top, 8), left, right});
        }
    };
    const hide = ()=>{setPlace(null)};
    const side = place && notesSide(place);
    return(
        <div onPointerEnter={enter} onPointerLeave={()=>{hide(); letGo()}} onWheel={hide}
             onPointerDown={press} onPointerMove={move} onPointerUp={letGo} onPointerCancel={letGo}
             onClickCapture={(e)=>{
                 if(held.current){
                     held.current = false;
                     e.stopPropagation();
                     e.preventDefault();
                 }
             }}>
            {props.children}
            {zoomed ? <CardZoom card={{...props.card, attribute:props.attributes}} onClose={()=>{held.current = false; setZoomed(false)}}/> : null}
            {place ? createPortal(
                <div className="attribute-notes-at" style={side === "right" ? {top:place.top, left:place.right} : {top:place.top, right:document.documentElement.clientWidth - place.left}}>
                    <AttributeNotes attributes={props.attributes} text={props.text}/>
                </div>, document.body) : null}
        </div>
    )
}
