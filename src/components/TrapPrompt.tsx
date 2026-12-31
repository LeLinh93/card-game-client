import {useEffect, useRef} from "react";
import "./CardPicker.css";
import "./TrapPrompt.css";
import {CardView} from "./CardView";
import {WithAttributeNotes} from "./AttributeNotes";
import {GameCard} from "../game/protocol";

// How long the player has to decide, in seconds; after that the trap stays face down
const SECONDS = 15;

// The condition of the player's trap is met: what happened, the trap, and whether to activate it.
// It covers the match, which waits for the answer.
export function TrapPrompt(props:{trap:GameCard, trigger:GameCard, reason:string, onAnswer:(use:boolean)=>void}){
    const answer = useRef(props.onAnswer);
    answer.current = props.onAnswer;
    const box = useRef<HTMLDivElement>(null);
    useEffect(()=>{
        box.current?.focus();
        const timer = window.setTimeout(()=>{answer.current(false)}, SECONDS * 1000);
        return ()=>{clearTimeout(timer)};
    }, []);
    return(
        <div className="picker-backdrop">
            <div className="trap-prompt panel" role="dialog" aria-modal="true" aria-label={"Activate " + props.trap.name + "?"} tabIndex={-1} ref={box}>
                {props.reason ? <p className="trap-reason">{props.reason}</p> : null}
                <div className="trap-cards">
                    {props.trigger ? (
                        <>
                            <WithAttributeNotes card={props.trigger} attributes={props.trigger.attribute} text={props.trigger.description}><CardView card={props.trigger} scale={0.42}/></WithAttributeNotes>
                            <span className="trap-arrow" aria-hidden="true">➜</span>
                        </>
                    ) : null}
                    <div className="trap-own"><WithAttributeNotes card={props.trap} attributes={props.trap.attribute} text={props.trap.description}><CardView card={props.trap} scale={0.6}/></WithAttributeNotes></div>
                </div>
                <h2>Activate {props.trap.name}?</h2>
                <div className="trap-buttons">
                    <button className="primary" onClick={()=>{props.onAnswer(true)}}>Activate</button>
                    <button onClick={()=>{props.onAnswer(false)}}>Not now</button>
                </div>
                <div className="trap-time" title="When the time is up, the trap stays face down"><span style={{animationDuration:SECONDS + "s"}}/></div>
            </div>
        </div>
    )
}
