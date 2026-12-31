import "./DeckBox.css";
import {Card, imageUrl} from "../api";

// A deck's box, standing a little turned: the picture of one of its cards on the front, a lid with a clasp on
// top. "width" is the front's, in px. An empty deck's box is plain.
export function DeckBox(props:{card:Card, width:number, active?:boolean}){
    const art = props.card ? {backgroundImage:"url(" + JSON.stringify(imageUrl(props.card.imagePath)) + ")"} : undefined;
    return(
        <span className={props.active ? "deck-box is-active" : "deck-box"} style={{"--box":props.width + "px"} as React.CSSProperties} aria-hidden="true">
            <span className="deck-box-shadow"/>
            <span className="deck-box-body">
                <span className="deck-box-top"/>
                <span className="deck-box-side"><span className="deck-box-side-art" style={art}/></span>
                <span className="deck-box-front">
                    <span className="deck-box-art" style={art}/>
                    <span className="deck-box-lid"/>
                    <span className="deck-box-clasp"/>
                </span>
            </span>
        </span>
    )
}
