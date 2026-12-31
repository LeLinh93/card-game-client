import "./CardZoom.css";
import {useEffect, useState} from "react";
import type {ReactNode} from "react";
import {createPortal} from "react-dom";
import {CardFace, CardView} from "./CardView";
import {AttributeNotes} from "./AttributeNotes";

const CARD_WIDTH = 400, CARD_HEIGHT = 710;

// As big as the screen allows, with room for the notes beside the card, or under it on a narrow screen
function fit():number{
    const wide = window.innerWidth >= 700;
    return Math.min(1, (window.innerWidth - (wide ? 330 : 40)) / CARD_WIDTH, (window.innerHeight - (wide ? 60 : 250)) / CARD_HEIGHT);
}

// One card, big, with what its keywords mean and buttons for it (children). A tap beside it, Close or Escape shuts it.
export function CardZoom(props:{card:CardFace & {attribute?:string[]}, onClose:()=>void, children?:ReactNode}){
    const {onClose} = props;
    const [scale, setScale] = useState(fit);
    useEffect(()=>{
        const key = (e:KeyboardEvent)=>{if(e.key === "Escape"){onClose()}};
        const resize = ()=>{setScale(fit())};
        window.addEventListener("keydown", key);
        window.addEventListener("resize", resize);
        return ()=>{
            window.removeEventListener("keydown", key);
            window.removeEventListener("resize", resize);
        };
    }, [onClose]);
    return createPortal(
        <div className="card-zoom" role="dialog" aria-modal="true" aria-label={props.card.name} onClick={(e)=>{
            // Also a tap beside a card inside another box only closes this one
            e.stopPropagation();
            onClose();
        }}>
            <div className="card-zoom-box" onClick={(e)=>{e.stopPropagation()}}>
                <CardView card={props.card} scale={scale}/>
                <div className="card-zoom-side">
                    <AttributeNotes attributes={props.card.attribute} text={props.card.description}/>
                    <div className="card-zoom-buttons">
                        {props.children}
                        <button onClick={onClose}>Close</button>
                    </div>
                </div>
            </div>
        </div>, document.body)
}
