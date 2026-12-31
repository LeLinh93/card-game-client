import {useEffect, useMemo, useState} from "react";
import "./DeckEditor.css";
import {api, Card, Deck, imageUrl} from "../api";
import {Session} from "../App";
import {CardBrowser} from "../components/CardBrowser";
import {CardView} from "../components/CardView";
import {DeckBox} from "../components/DeckBox";
import {CardZoom} from "../components/CardZoom";
import {byFinger, FINGER_DEVICE} from "../touch";
import {AttributeNotes} from "../components/AttributeNotes";
import {addToBacklineProblem, addToDeckProblem, BACKLINE_SIZE, boxCard, byCostThenName, copies, deckProblems, fitsBackline, isToken, MAX_COPIES} from "../deckRules";
import addIcon from "../img/ui/add.png";
import unitBar from "../img/deck/unit.png";
import spellBar from "../img/deck/spell.png";
import structureBar from "../img/deck/structure.png";
import trapBar from "../img/deck/trap.png";
import equipBar from "../img/deck/equip.png";
import abilityBar from "../img/deck/ability.png";

const BARS:Record<string, string> = {unit:unitBar, spell:spellBar, structure:structureBar, trap:trapBar, equip:equipBar, ability:abilityBar};

interface Props{
    session:Session;
    onChange:(session:Session)=>void;
    withToken:<T>(call:(token:string)=>Promise<T>)=>Promise<T>;
    // Told whether the deck being edited has unsaved changes, so the header can ask before leaving
    onUnsaved:(unsaved:boolean)=>void;
}

// The Unity deck editor: first the list of the player's decks, then one deck being edited
export function DeckEditor(props:Props){
    const [editing, setEditing] = useState<Deck>(null);
    if(editing){
        return <EditDeck {...props} deck={editing} onClose={()=>{setEditing(null)}}/>;
    }
    return <DeckList {...props} onOpen={setEditing}/>;
}

//deck list-----------------------------------------------------------------------------------

function DeckList(props:Props & {onOpen:(deck:Deck)=>void}){
    const {session} = props;
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function run(call:()=>Promise<void>){
        setBusy(true);
        setError("");
        try{
            await call();
        }
        catch(e){
            setError(e.message);
        }
        setBusy(false);
    }

    function create(){
        return run(async ()=>{
            let deck = await props.withToken(token => api.createDeck(token));
            props.onChange({...session, decks:session.decks.concat([deck])});
            props.onOpen(deck);
        });
    }

    function activate(deck:Deck){
        return run(async ()=>{
            let answer = await props.withToken(token => api.activeDeck(token, deck._id));
            props.onChange({...session, activeDeck:answer.activeDeck});
        });
    }

    return(
        <div className="decks-page menu-backdrop">
            <header className="decks-header">
                <h1>Decks</h1>
            </header>
            {error ? <p className="error decks-error" role="alert">{error}</p> : null}
            <div className="deck-grid">
                {session.decks.map((deck)=>{
                    let active = deck._id === session.activeDeck;
                    let problems = deckProblems(deck, session.meta, session.cards);
                    return(
                        <div key={deck._id} className={active ? "deck-tile is-active" : "deck-tile"}>
                            <button className="deck-open" onClick={()=>{props.onOpen(deck)}}>
                                <DeckBox card={boxCard(deck, session.cards)} width={118} active={active}/>
                                <span className="deck-name">{deck.name}</span>
                                <span className={problems.length > 0 ? "deck-size not-ready" : "deck-size"} title={problems.join(" ")}>
                                    {deck.deck.length} cards · {deck.backline.length}/{BACKLINE_SIZE} backline
                                </span>
                                {FINGER_DEVICE && problems.length > 0 ? <span className="deck-problem">{problems[0]}</span> : null}
                            </button>
                            {active ? <span className="deck-active">Active</span> : (
                                <button className="deck-activate" disabled={busy || problems.length > 0}
                                        title={problems.join(" ") || "Play with this deck"} onClick={()=>{activate(deck)}}>
                                    Set active
                                </button>
                            )}
                        </div>
                    )
                })}
                <button className="deck-tile deck-add" disabled={busy} onClick={create} aria-label="New deck">
                    <img src={addIcon} alt=""/>
                    <span>New deck</span>
                </button>
            </div>
        </div>
    )
}

//one deck------------------------------------------------------------------------------------

function EditDeck(props:Props & {deck:Deck, onClose:()=>void}){
    const {session} = props;
    const meta = session.meta;
    const [draft, setDraft] = useState<Deck>(props.deck);
    const [showBackline, setShowBackline] = useState(true);
    const [preview, setPreview] = useState<Card>(null);
    const [message, setMessage] = useState({text:"", error:false});
    const [busy, setBusy] = useState(false);
    const [choosingBox, setChoosingBox] = useState(false);
    // The card opened with a finger
    const [zoomed, setZoomed] = useState<Card>(null);

    const cardsByID = useMemo(()=>new Map(session.cards.map(c => [c._id, c])), [session.cards]);
    const saved = session.decks.find(d => d._id === draft._id) || props.deck;
    const changed = JSON.stringify(saved) !== JSON.stringify(draft);
    const {onUnsaved} = props;
    useEffect(()=>{
        onUnsaved(changed);
        return ()=>{onUnsaved(false)};
    }, [changed, onUnsaved]);

    const say = (text:string, error = false)=>{setMessage({text, error})};

    // Unity: left click puts the card in the deck, right click in the backline
    function add(card:Card, where:"deck" | "backline"){
        let problem = where === "deck" ? addToDeckProblem(draft, card, meta) : addToBacklineProblem(draft, card);
        if(problem){
            return say(problem, true);
        }
        setDraft({...draft, [where]:draft[where].concat([card._id])});
        say("");
    }

    function remove(cardID:string, where:"deck" | "backline"){
        let list = draft[where].slice();
        list.splice(list.indexOf(cardID), 1);
        setDraft({...draft, [where]:list});
        say("");
    }

    function open(card:Card){
        say("");
        setZoomed(card);
    }

    async function save(){
        setBusy(true);
        try{
            let deck = await props.withToken(token => api.editDeck(token, {...draft, name:draft.name.trim() || "new deck"}));
            setDraft(deck);
            props.onChange({...session, decks:session.decks.map(d => d._id === deck._id ? deck : d)});
            say("Saved.");
        }
        catch(e){
            say("Couldn't save: " + e.message, true);
        }
        setBusy(false);
    }

    function close(){
        if(changed && !window.confirm("Leave without saving the changes to this deck?")){
            return;
        }
        props.onClose();
    }

    // The deck as rows of "cost, name, copies", sorted by cost then name; the backline one row per card
    const deckRows = groupRows(draft.deck, cardsByID);
    const backlineRows = draft.backline.map(id => ({id, card:cardsByID.get(id), amount:1}));
    const problems = deckProblems(draft, meta, session.cards);
    const box = boxCard(draft, session.cards);

    return(
        <div className="editor-page">
            <CardBrowser cards={session.cards} meta={meta} hint="Click: add to deck · Right click: add to backline"
                         badge={(card)=>{const count = copies(draft, card._id); return count > 0 ? count + "/" + MAX_COPIES : ""}}
                         blocked={(card)=>isToken(card) ? "Tokens can't be put in a deck" : ""}
                         onClick={(card)=>{add(card, "deck")}} onRightClick={(card)=>{add(card, "backline")}} onTap={open}/>

            <aside className="editor-panel panel">
                <div className="editor-head">
                    <button className="editor-box" aria-label="Change the picture on the box" title="Change the picture on the box"
                            disabled={!box} onClick={()=>{setChoosingBox(true)}}>
                        <DeckBox card={box} width={64}/>
                    </button>
                    <input className="deck-name-input" type="text" aria-label="Deck name" maxLength={40}
                           value={draft.name} onChange={(e)=>{setDraft({...draft, name:e.target.value})}}/>
                </div>

                <div className="deck-section-title">
                    <span>Deck</span>
                    <span className={draft.deck.length < meta.minDeckSize ? "count low" : "count"}>{draft.deck.length}/{meta.maxDeckSize}</span>
                </div>
                <div className="deck-rows">
                    {deckRows.map(row => <DeckRow key={row.id} row={row} onRemove={()=>{remove(row.id, "deck")}} onPreview={setPreview} onTap={open}/>)}
                    {deckRows.length === 0 ? <p className="rows-empty">{FINGER_DEVICE ? "Tap" : "Click"} cards to add them.</p> : null}
                </div>

                <button className="deck-section-title backline-toggle" aria-expanded={showBackline} onClick={()=>{setShowBackline(!showBackline)}}>
                    <span>{showBackline ? "▾" : "▸"} Backline</span>
                    <span className={draft.backline.length !== BACKLINE_SIZE ? "count low" : "count"}>{draft.backline.length}/{BACKLINE_SIZE}</span>
                </button>
                {showBackline ? (
                    <div className="deck-rows backline-rows">
                        {backlineRows.map((row, i) => <DeckRow key={i} row={row} onRemove={()=>{remove(row.id, "backline")}} onPreview={setPreview} onTap={open}/>)}
                        {backlineRows.length === 0 ? <p className="rows-empty">{FINGER_DEVICE ? "Tap" : "Right click"} traps or structures to add them.</p> : null}
                    </div>
                ) : null}

                <div className="editor-footer">
                    {problems.length > 0 ? <p className="deck-problems">{problems.join(" ")}</p> : null}
                    {message.text ? <p className={message.error ? "error" : "saved"} role="status">{message.text}</p> : null}
                    <div className="editor-buttons">
                        <button onClick={close}>Back</button>
                        <button className="primary" disabled={busy || !changed} onClick={save}>{busy ? "Saving…" : "Save"}</button>
                    </div>
                </div>
            </aside>

            {choosingBox ? (
                <BoxPicker deck={draft} cards={session.cards} onClose={()=>{setChoosingBox(false)}}
                           onPick={(id)=>{setDraft({...draft, box:id}); setChoosingBox(false); say("")}}/>
            ) : null}
            {zoomed ? (
                <CardZoom card={zoomed} onClose={()=>{setZoomed(null)}}>
                    <AddButtons card={zoomed} inDeck={draft.deck.filter(id => id === zoomed._id).length} inBackline={draft.backline.filter(id => id === zoomed._id).length}
                                deckProblem={addToDeckProblem(draft, zoomed, meta)} backlineProblem={addToBacklineProblem(draft, zoomed)}
                                onAdd={(where)=>{add(zoomed, where)}} onRemove={(where)=>{remove(zoomed._id, where)}}/>
                </CardZoom>
            ) : null}
            {preview ? <div className="row-preview"><CardView card={preview} scale={0.6}/><AttributeNotes attributes={preview.attribute} text={preview.description}/></div> : null}
        </div>
    )
}

// Under a card opened with a finger: put a copy in the deck or the backline, or take one out
export function AddButtons(props:{card:Card, inDeck:number, inBackline:number, deckProblem:string, backlineProblem:string,
                                  onAdd:(where:"deck" | "backline")=>void, onRemove:(where:"deck" | "backline")=>void}){
    const backline = fitsBackline(props.card);
    // Why nothing more can be added
    const problem = props.deckProblem && (!backline || props.backlineProblem) ? props.deckProblem : "";
    return(
        <>
            <p>{props.inDeck} in the deck{backline ? " · " + props.inBackline + " in the backline" : ""}</p>
            {problem ? <p className="error">{problem}</p> : null}
            <button className="primary" disabled={!!props.deckProblem} onClick={()=>{props.onAdd("deck")}}>Add to deck</button>
            {backline ? <button className="primary" disabled={!!props.backlineProblem} onClick={()=>{props.onAdd("backline")}}>Add to backline</button> : null}
            {/* Always there, so no button moves under the finger while adding several copies */}
            <button disabled={props.inDeck <= 0} onClick={()=>{props.onRemove("deck")}}>Take out of deck</button>
            {backline || props.inBackline > 0 ? <button disabled={props.inBackline <= 0} onClick={()=>{props.onRemove("backline")}}>Take out of backline</button> : null}
        </>
    )
}

// Which card's picture is on the box: one of the deck's cards, or always the most expensive one
function BoxPicker(props:{deck:Deck, cards:Card[], onPick:(cardID:string)=>void, onClose:()=>void}){
    const ids = new Set(props.deck.deck.concat(props.deck.backline));
    const own = props.cards.filter(c => ids.has(c._id)).sort((a, b) => byCostThenName(b, a));
    const shown = boxCard(props.deck, props.cards);
    const chosen = shown && shown._id === props.deck.box;
    const {onClose} = props;
    useEffect(()=>{
        const onKey = (e:KeyboardEvent)=>{if(e.key === "Escape"){onClose()}};
        window.addEventListener("keydown", onKey);
        return ()=>{window.removeEventListener("keydown", onKey)};
    }, [onClose]);
    return(
        <div className="box-backdrop" onClick={onClose}>
            <div className="box-picker panel" role="dialog" aria-modal="true" aria-label="Picture on the box" onClick={(e)=>{e.stopPropagation()}}>
                <h2>Picture on the box</h2>
                <div className="box-arts">
                    {own.map(c => (
                        <button key={c._id} className={c === shown ? "box-art selected" : "box-art"} aria-pressed={c === shown} onClick={()=>{props.onPick(c._id)}}>
                            <img src={imageUrl(c.imagePath)} alt="" loading="lazy" decoding="async"/>
                            <span>{c.name}</span>
                        </button>
                    ))}
                </div>
                <div className="box-buttons">
                    <button disabled={!chosen} onClick={()=>{props.onPick("")}}>Use the most expensive card</button>
                    <button onClick={onClose}>Close</button>
                </div>
            </div>
        </div>
    )
}

interface Row{
    id:string;
    card:Card;
    amount:number;
}

export function groupRows(ids:string[], cardsByID:Map<string, Card>):Row[]{
    let rows:Row[] = [];
    ids.forEach((id)=>{
        let row = rows.find(r => r.id === id);
        if(row){
            row.amount++;
        }
        else{
            rows.push({id, card:cardsByID.get(id), amount:1});
        }
    })
    // Cards that no longer exist on the server go last
    return rows.sort((a, b) => !a.card ? 1 : !b.card ? -1 : byCostThenName(a.card, b.card));
}

// One line of the deck list (the Unity deckcard prefab): cost on the flag, name, copies in the circle.
// A click takes one out; a tap with a finger opens the card, which has a button for that.
export function DeckRow(props:{row:Row, title?:string, onRemove:()=>void, onPreview:(card:Card)=>void, onTap:(card:Card)=>void}){
    const card = props.row.card;
    const show = ()=>{
        if(!byFinger()){
            props.onPreview(card || null);
        }
    };
    return(
        <button className="deck-row" style={{backgroundImage:"url(" + (card ? BARS[card.type] || spellBar : spellBar) + ")"}}
                title={props.title === undefined ? "Click to take one out" : props.title} onClick={()=>{props.onPreview(null); byFinger() && card ? props.onTap(card) : props.onRemove()}}
                onPointerEnter={(e)=>{e.pointerType === "mouse" && props.onPreview(card || null)}} onPointerLeave={()=>{props.onPreview(null)}}
                onFocus={show} onBlur={()=>{props.onPreview(null)}}>
            <span className="row-cost">{card ? card.resources : "?"}</span>
            <span className="row-name">{card ? card.name : "Unknown card"}</span>
            <span className="row-amount">{props.row.amount}</span>
        </button>
    )
}
