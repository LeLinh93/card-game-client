import "./card.css";
import {Card, imageUrl} from "../api";
import {CardDescription} from "./CardDescription";
import {CardName} from "./CardName";
import {HeroCrown} from "./HeroCrown";
import unit from "../img/frame/unit.png";
import spell from "../img/frame/spell.png";
import structure from "../img/frame/structure.png";
import trap from "../img/frame/trap.png";
import equip from "../img/frame/equip.png";
import ability from "../img/frame/ability.png";

const FRAMES:Record<string, string> = {unit, spell, structure, trap, equip, ability};

export function frameOf(type:string):string{
    return FRAMES[type] || spell;
}

// Card types with attack, defense and health
export const HAS_STATS = ["unit", "structure", "equip"];

// What the template shows; a card from the card list or one in a match
export type CardFace = Pick<Card, "name" | "type" | "resources" | "description" | "header" | "attack" | "defense" | "health" | "imagePath" | "hero">;

// A card drawn on the card-website template. It is 400px wide; shrink it with the "scale" prop.
// lazy: the picture is only loaded when the card is about to come on screen (for long lists)
// negated: a red X over the whole description (a Unique card whose effects are negated)
export function CardView(props:{card:CardFace, scale?:number, negated?:boolean, lazy?:boolean}){
    const card = props.card;
    const stats = HAS_STATS.includes(card.type);
    return(
        <div className="card-scale" style={{zoom:props.scale || 1}}>
            <div className="card-rep-holder">
                <img className="card-rep" src={frameOf(card.type)} alt=""/>
                <img className="card-image" loading={props.lazy ? "lazy" : "eager"} decoding="async" src={imageUrl(card.imagePath)} alt=""/>
                <CardName name={card.name}/>
                <span className="card-header">{card.header}</span>
                {card.type === "unit" && card.hero ? <HeroCrown/> : null}
                <CardDescription text={card.description} stats={stats}/>
                {props.negated ? <span className="card-negated" role="img" aria-label="Effects negated" title="Effects negated: an earlier copy is on the field"/> : null}
                <span className="card-resources">{card.resources}</span>
                {stats ? <span className="card-attack">{card.attack}</span> : null}
                {stats ? <span className="card-defense">{card.defense}</span> : null}
                {stats ? <span className="card-health">{card.health}</span> : null}
            </div>
        </div>
    )
}
