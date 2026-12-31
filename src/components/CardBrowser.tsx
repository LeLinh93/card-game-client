import {useMemo, useState} from "react";
import {Card, Metadata} from "../api";
import {CardView} from "./CardView";
import {byFinger, FINGER_DEVICE} from "../touch";
import {WithAttributeNotes} from "./AttributeNotes";

interface Filters{
    type:string;
    faction:string;
    class:string;
    race:string;
    name:string;
    min:string;
    max:string;
}

const NO_FILTER:Filters = {type:"", faction:"", class:"", race:"", name:"", min:"", max:""};

function matches(card:Card, f:Filters):boolean{
    return (!f.type || card.type === f.type)
        && (!f.faction || card.faction === f.faction)
        && (!f.class || card.class === f.class || (card.type === "ability" && card.class === "all"))
        && (!f.race || card.race === f.race)
        && (!f.name || card.name.toLowerCase().includes(f.name.toLowerCase()))
        && (f.min === "" || card.resources >= parseInt(f.min, 10))
        && (f.max === "" || card.resources <= parseInt(f.max, 10));
}

// Cards to choose from, with the filters over them: the deck editor's, and the draft's wild cards and deck.
// With a finger there is no right click and no hovering: a tap opens the card instead ("onTap").
// "badge" is the text on a card's corner; "blocked" says why a card can't be chosen, which also dims it.
export function CardBrowser(props:{cards:Card[], meta:Metadata, hint:string, badge:(card:Card)=>string, blocked:(card:Card)=>string,
                                   onClick:(card:Card)=>void, onRightClick?:(card:Card)=>void, onTap:(card:Card)=>void}){
    const [filters, setFilters] = useState<Filters>(NO_FILTER);
    const shown = useMemo(()=>props.cards.filter(c => matches(c, filters)), [props.cards, filters]);
    const setFilter = (key:keyof Filters, value:string)=>{setFilters({...filters, [key]:value})};
    const meta = props.meta;
    return(
        <section className="editor-cards">
            <div className="filter-bar">
                <input type="text" placeholder="Search..." aria-label="Search by name" value={filters.name}
                       onChange={(e)=>{setFilter("name", e.target.value)}}/>
                <FilterSelect label="types" value={filters.type} options={meta.types} onChange={(v)=>{setFilter("type", v)}}/>
                <FilterSelect label="factions" value={filters.faction} options={meta.factions} onChange={(v)=>{setFilter("faction", v)}}/>
                <FilterSelect label="classes" value={filters.class} options={meta.classes} onChange={(v)=>{setFilter("class", v)}}/>
                {meta.races ? <FilterSelect label="races" value={filters.race} options={meta.races} onChange={(v)=>{setFilter("race", v)}}/> : null}
                <span className="cost-range">
                    Cost
                    <input type="number" min={0} placeholder="min" aria-label="Cost min" value={filters.min} onChange={(e)=>{setFilter("min", e.target.value)}}/>
                    –
                    <input type="number" min={0} placeholder="max" aria-label="Cost max" value={filters.max} onChange={(e)=>{setFilter("max", e.target.value)}}/>
                </span>
                {JSON.stringify(filters) !== JSON.stringify(NO_FILTER) ? <button onClick={()=>{setFilters(NO_FILTER)}}>Reset</button> : null}
                <span className="filter-hint">{FINGER_DEVICE ? "Tap a card to see it and add it" : props.hint}</span>
            </div>
            <div className="card-grid">
                {shown.map((card)=>{
                    const badge = props.badge(card), blocked = props.blocked(card);
                    return(
                        <div key={card._id} className={blocked ? "card-tile is-token" : "card-tile"} title={blocked || undefined}
                             onClick={()=>{byFinger() ? props.onTap(card) : props.onClick(card)}}
                             onContextMenu={(e)=>{
                                 e.preventDefault();
                                 if(props.onRightClick && !byFinger()){
                                     props.onRightClick(card);
                                 }
                             }}>
                            <WithAttributeNotes attributes={card.attribute} text={card.description}><CardView card={card} scale={0.5} lazy/></WithAttributeNotes>
                            {badge ? <span className="card-count">{badge}</span> : null}
                        </div>
                    )
                })}
                {shown.length === 0 ? <p className="card-empty">No cards match the filter.</p> : null}
            </div>
        </section>
    )
}

function FilterSelect(props:{label:string, value:string, options:string[], onChange:(v:string)=>void}){
    return(
        <select className={props.value ? "filter-select on" : "filter-select"} aria-label={props.label}
                value={props.value} onChange={(e)=>{props.onChange(e.target.value)}}>
            <option value="">{"All " + props.label}</option>
            {(props.options || []).map(o => <option key={o} value={o}>{o}</option>)}
        </select>
    )
}
