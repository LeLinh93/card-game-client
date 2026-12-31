import {useEffect, useRef} from "react";
import "./CardPicker.css";
import "./TrapPrompt.css";
import {CardView} from "./CardView";
import {WithAttributeNotes} from "./AttributeNotes";
import {GameCard} from "../game/protocol";

// A card's skill lets the player choose, like how many cards go to the graveyard: the card, the question and one
// button for each choice, with what it gives. It covers the match, which waits for the answer.
export function ChoicePrompt(props:{card:GameCard, question:string, choices:{id:string, text:string, note:string, disabled?:boolean}[], long?:boolean, onCancel?:()=>void, onAnswer:(id:string)=>void}){
    const box = useRef<HTMLDivElement>(null);
    useEffect(()=>{
        box.current?.focus();
    }, []);
    return(
        <div className="picker-backdrop">
            <div className={"trap-prompt choice-prompt panel" + (props.long ? " choice-long" : "")} role="dialog" aria-modal="true" aria-label={props.question} tabIndex={-1} ref={box}>
                <div className="trap-cards"><WithAttributeNotes card={props.card} attributes={props.card.attribute} text={props.card.description}><CardView card={props.card} scale={0.6}/></WithAttributeNotes></div>
                <h2>{props.question}</h2>
                <div className="trap-buttons">
                    {props.choices.map(c => (
                        <button key={c.id} className="choice" disabled={c.disabled} onClick={()=>{props.onAnswer(c.id)}}>
                            <span>{c.text}</span>
                            <span className="choice-note">{c.note}</span>
                        </button>
                    ))}
                </div>
                {props.onCancel ? <button onClick={props.onCancel}>Cancel</button> : null}
            </div>
        </div>
    )
}
