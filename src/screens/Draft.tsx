import {useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import "./DeckEditor.css";
import "./Draft.css";
import {Session} from "../App";
import {Card, Deck} from "../api";
import {BACKLINE_SIZE, copies, deckProblems, fitsBackline, isToken, MAX_COPIES} from "../deckRules";
import {AttributeNotes, WithAttributeNotes} from "../components/AttributeNotes";
import {CardBrowser} from "../components/CardBrowser";
import {CardView} from "../components/CardView";
import {CardZoom} from "../components/CardZoom";
import {FINGER_DEVICE} from "../touch";
import {MatchLoading} from "../components/MatchLoading";
import {Connection, DraftState} from "../game/connection";
import {AddButtons, DeckRow, groupRows} from "./DeckEditor";

const CARD_WIDTH = 400;
const CARD_HEIGHT = 710;
const GAP = 14;
// Smaller than this a card can't be read: the cards scroll instead
const MIN_SCALE = 0.34;

// A draft match before the match itself: pick cards in turns, then the wild cards, then build a deck
// from them. The server keeps the time and the picked cards (card-server's draft.ts). Once both decks are ready,
// the match goes on with the same connection (onMatch).
export function Draft(props:{session:Session, friend?:{id:string, name:string}, onMatch:(connection:Connection)=>void, onLeave:()=>void}){
    const {session} = props;
    const connection = useRef<Connection>(null);
    const [state, setState] = useState<DraftState>(null);
    const [error, setError] = useState("");
    const [refused, setRefused] = useState("");
    const [away, setAway] = useState(false);
    // The step whose answer was sent, until the server shows the next one
    const [sent, setSent] = useState("");
    // When the time of this step runs out, on this computer's clock
    const [deadline, setDeadline] = useState(0);
    const [marked, setMarked] = useState<string[]>([]);
    const [deck, setDeck] = useState<{deck:string[], backline:string[]}>({deck:[], backline:[]});
    const [preview, setPreview] = useState<Card>(null);
    // The card opened with a finger
    const [zoomed, setZoomed] = useState<Card>(null);
    const cardsByID = useMemo(()=>new Map(session.cards.map(c => [c._id, c])), [session.cards]);

    useEffect(()=>{
        const c = new Connection();
        connection.current = c;
        let left = false, matched = false, shown = "";
        c.on("draftError", (msg)=>{
            setRefused(msg.message);
            setSent("");
        });
        c.draft(session.token, props.friend ? props.friend.id : null, (s)=>{
            setState(s);
            setDeadline(performance.now() + s.secondsLeft * 1000);
            // A new step starts with what the server kept; news about the opponent changes nothing here
            const step = s.phase + s.turn;
            if(step !== shown){
                shown = step;
                setMarked(s.marked);
                setDeck({deck:s.deck, backline:s.backline});
                setRefused("");
                setPreview(null);
            }
        }, setAway).then(()=>{
            if(!left){
                matched = true;
                props.onMatch(c);
            }
        }, (e)=>{
            if(!left){
                setError(e && e.message ? e.message : "The draft couldn't be started.");
            }
        });
        return ()=>{
            left = true;
            // The match goes on with the connection
            if(!matched){
                c.draftLeave();
                c.close();
            }
        };
    }, []);

    if(error){
        return(
            <div className="draft-page draft-over">
                <div className="draft-message panel" role="alertdialog" aria-label="The draft ended">
                    <p>{error}</p>
                    <button className="primary" onClick={props.onLeave}>Back to menu</button>
                </div>
            </div>
        )
    }
    if(!state){
        return(
            <div className="draft-page">
                <MatchLoading status={props.friend ? "Waiting for " + props.friend.name + "…" : "Looking for an opponent to draft with…"} onCancel={props.onLeave}/>
            </div>
        )
    }
    if(state.phase === "ready"){
        return(
            <div className="draft-page">
                <MatchLoading status={"Your deck is ready. " + opponentText(state) + "…"} onCancel={leave}/>
            </div>
        )
    }

    const step = state.phase + state.turn;
    const waiting = sent === step || away;
    const pool:Deck = {_id:"", name:"", deck:state.pool, backline:[]};

    function leave(){
        if(window.confirm("Leave the draft? There won't be a match.")){
            props.onLeave();
        }
    }

    function mark(cards:string[]){
        setMarked(cards);
        setRefused("");
        connection.current.draftMark({turn:state.turn, cards});
    }

    function toggle(id:string){
        if(waiting){
            return;
        }
        if(marked.includes(id)){
            mark(marked.filter(e => e !== id));
        }
        else if(marked.length < state.picks){
            mark(marked.concat([id]));
        }
        else{
            setRefused("You have already picked " + state.picks + ". Click a picked card to let it go.");
        }
    }

    function confirmPick(){
        setSent(step);
        connection.current.draftPick(state.turn, marked);
    }

    // Wild cards: any card, up to 3 copies with the ones picked before
    function wildProblem(card:Card):string{
        if(isToken(card)){
            return "Tokens can't be put in a deck.";
        }
        const owned = copies(pool, card._id) + marked.filter(e => e === card._id).length;
        return owned >= MAX_COPIES ? "At most " + MAX_COPIES + " copies of " + card.name + "." : "";
    }

    function addWild(card:Card){
        const problem = marked.length >= state.picks ? "You have already picked " + state.picks + ". Take one out on the right to change it." : wildProblem(card);
        if(problem){
            return setRefused(problem);
        }
        if(!waiting){
            mark(marked.concat([card._id]));
        }
    }

    const cardsLeft = (card:Card) => copies(pool, card._id) - copies(asDeck(deck), card._id);

    function build(next:{deck:string[], backline:string[]}){
        setDeck(next);
        setRefused("");
        connection.current.draftMark(next);
    }

    function addTo(card:Card, where:"deck" | "backline"){
        const problem = addProblem(card, where);
        if(problem){
            return setRefused(problem);
        }
        if(!waiting){
            build({...deck, [where]:deck[where].concat([card._id])});
        }
    }

    function takeOut(id:string, where:"deck" | "backline"){
        if(!waiting){
            const list = deck[where].slice();
            list.splice(list.indexOf(id), 1);
            build({...deck, [where]:list});
        }
    }

    // The card's problem in the deck being built, or "" when a copy can be added
    function addProblem(card:Card, where:"deck" | "backline"):string{
        return cardsLeft(card) <= 0 ? "You picked no more copies of " + card.name + "."
            : where === "deck" ? (deck.deck.length >= session.meta.maxDeckSize ? "The deck is full (" + session.meta.maxDeckSize + " cards)." : "")
            : !fitsBackline(card) ? "Only traps and structures go in the backline."
            : deck.backline.length >= BACKLINE_SIZE ? "The backline is full (" + BACKLINE_SIZE + " cards)." : "";
    }

    function open(card:Card){
        setRefused("");
        setZoomed(card);
    }

    function takeOutWild(id:string){
        const list = marked.slice();
        list.splice(list.indexOf(id), 1);
        mark(list);
    }

    const rows = (ids:string[], onRemove?:(id:string)=>void) => groupRows(ids, cardsByID).map(row => (
        <DeckRow key={row.id} row={row} title={onRemove ? undefined : ""} onRemove={()=>{onRemove && onRemove(row.id)}} onPreview={setPreview} onTap={open}/>
    ));
    const backs = state.pool.filter(id => cardsByID.has(id) && fitsBackline(cardsByID.get(id))).length;
    const problems = state.phase === "build" ? deckProblems(asDeck(deck), session.meta, session.cards) : [];

    return(
        <div className="draft-page">
            <header className="draft-head">
                <div>
                    <h1>{state.phase === "pick" ? "Turn " + state.turn + " of " + state.turns : state.phase === "wild" ? "Wild cards" : "Build your deck"}</h1>
                    <p>{state.phase === "pick" ? "Pick " + state.picks + " cards to keep" + (FINGER_DEVICE ? ". Hold a card to see it big" : "")
                        : state.phase === "wild" ? "Pick any " + state.picks + " cards of the whole game"
                        : session.meta.minDeckSize + " to " + session.meta.maxDeckSize + " cards, and " + BACKLINE_SIZE + " in the backline"}</p>
                </div>
                <Clock deadline={deadline}/>
                <div className="draft-opponent">
                    <span className={state.opponent.away ? "draft-away" : ""}>{opponentText(state)}</span>
                    <button onClick={leave}>Leave</button>
                </div>
            </header>
            <div className="editor-page draft-body">
                {state.phase === "pick" ? (
                    <Offer key={state.turn} cards={state.offer.map(id => cardsByID.get(id)).filter(c => c)} marked={marked} onToggle={toggle}/>
                ) : state.phase === "wild" ? (
                    <CardBrowser key="wild" cards={session.cards} meta={session.meta} hint="Click: add as a wild card"
                                 badge={(card)=>{const n = copies(pool, card._id) + marked.filter(e => e === card._id).length; return n > 0 ? n + "/" + MAX_COPIES : ""}}
                                 blocked={wildProblem} onClick={addWild} onTap={open}/>
                ) : (
                    <CardBrowser key="build" cards={groupRows(state.pool, cardsByID).map(r => r.card).filter(c => c)} meta={session.meta}
                                 hint="Click: add to deck · Right click: add to backline"
                                 badge={(card)=>cardsLeft(card) + " left"} blocked={(card)=>cardsLeft(card) <= 0 ? "All your copies are in the deck" : ""}
                                 onClick={(card)=>{addTo(card, "deck")}} onRightClick={(card)=>{addTo(card, "backline")}} onTap={open}/>
                )}

                <aside className="editor-panel panel">
                    {state.phase === "wild" ? (
                        <>
                            <div className="deck-section-title"><span>Wild cards</span><span className="count">{marked.length}/{state.picks}</span></div>
                            <div className="deck-rows draft-wild">
                                {rows(marked, takeOutWild)}
                                {marked.length === 0 ? <p className="rows-empty">{FINGER_DEVICE ? "Tap" : "Click"} cards to add them.</p> : null}
                            </div>
                        </>
                    ) : null}
                    {state.phase === "build" ? (
                        <>
                            <div className="deck-section-title">
                                <span>Deck</span>
                                <span className={deck.deck.length < session.meta.minDeckSize ? "count low" : "count"}>{deck.deck.length}/{session.meta.maxDeckSize}</span>
                            </div>
                            <div className="deck-rows">
                                {rows(deck.deck, (id)=>{takeOut(id, "deck")})}
                                {deck.deck.length === 0 ? <p className="rows-empty">{FINGER_DEVICE ? "Tap" : "Click"} cards to add them.</p> : null}
                            </div>
                            <div className="deck-section-title">
                                <span>Backline</span>
                                <span className={deck.backline.length !== BACKLINE_SIZE ? "count low" : "count"}>{deck.backline.length}/{BACKLINE_SIZE}</span>
                            </div>
                            <div className="deck-rows backline-rows">
                                {rows(deck.backline, (id)=>{takeOut(id, "backline")})}
                                {deck.backline.length === 0 ? <p className="rows-empty">{FINGER_DEVICE ? "Tap" : "Right click"} traps or structures to add them.</p> : null}
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="deck-section-title"><span>Your cards</span><span className="count">{state.pool.length}</span></div>
                            <div className="deck-section-title draft-backs">
                                <span>Traps and structures</span>
                                <span className={backs < BACKLINE_SIZE ? "count low" : "count"}>{backs < BACKLINE_SIZE ? backs + "/" + BACKLINE_SIZE : backs}</span>
                            </div>
                            <div className="deck-rows">
                                {rows(state.pool)}
                                {state.pool.length === 0 ? <p className="rows-empty">The cards you pick are listed here. You need {BACKLINE_SIZE} traps or structures for the backline.</p> : null}
                            </div>
                        </>
                    )}
                    <div className="editor-footer">
                        {problems.length > 0 ? <p className="deck-problems">{problems.join(" ")}</p> : null}
                        {away ? <p className="error" role="status">Connection lost. Trying to come back…</p> : refused ? <p className="error" role="status">{refused}</p> : null}
                        <div className="editor-buttons">
                            {state.phase === "build" ? (
                                <button className="primary" disabled={waiting || problems.length > 0}
                                        onClick={()=>{setSent(step); connection.current.draftDeck(deck.deck, deck.backline)}}>Play this deck</button>
                            ) : (
                                <button className="primary" disabled={waiting || marked.length !== state.picks} onClick={confirmPick}>Confirm ({marked.length}/{state.picks})</button>
                            )}
                        </div>
                    </div>
                </aside>
            </div>
            {zoomed ? (
                <CardZoom card={zoomed} onClose={()=>{setZoomed(null)}}>
                    {state.phase === "wild" ? (
                        <>
                            <p>{marked.length} of {state.picks} wild cards picked</p>
                            {wildProblem(zoomed) ? <p className="error">{wildProblem(zoomed)}</p> : null}
                            <button className="primary" disabled={waiting || marked.length >= state.picks || !!wildProblem(zoomed)} onClick={()=>{addWild(zoomed)}}>Add as a wild card</button>
                            <button disabled={waiting || !marked.includes(zoomed._id)} onClick={()=>{takeOutWild(zoomed._id)}}>Take out</button>
                        </>
                    ) : state.phase === "build" ? (
                        <AddButtons card={zoomed} inDeck={deck.deck.filter(id => id === zoomed._id).length} inBackline={deck.backline.filter(id => id === zoomed._id).length}
                                    deckProblem={addProblem(zoomed, "deck")} backlineProblem={addProblem(zoomed, "backline")}
                                    onAdd={(where)=>{addTo(zoomed, where)}} onRemove={(where)=>{takeOut(zoomed._id, where)}}/>
                    ) : null}
                </CardZoom>
            ) : null}
            {preview ? <div className="row-preview"><CardView card={preview} scale={0.6}/><AttributeNotes attributes={preview.attribute} text={preview.description}/></div> : null}
        </div>
    )
}

function asDeck(d:{deck:string[], backline:string[]}):Deck{
    return {_id:"", name:"", ...d};
}

function opponentText(state:DraftState):string{
    const o = state.opponent;
    return o.away ? o.name + " lost the connection"
        : o.phase === "pick" ? o.name + " is on turn " + o.turn
        : o.phase === "wild" ? o.name + " is picking wild cards"
        : o.phase === "build" ? o.name + " is building a deck"
        : o.name + " is ready";
}

// The time left of this step; the server ends the step
function Clock(props:{deadline:number}){
    const [, tick] = useState(0);
    useEffect(()=>{
        const timer = window.setInterval(()=>{tick(n => n + 1)}, 250);
        return ()=>{window.clearInterval(timer)};
    }, []);
    const seconds = Math.max(0, Math.ceil((props.deadline - performance.now()) / 1000));
    return(
        <span className={seconds <= 20 ? "draft-clock low" : "draft-clock"} role="timer" aria-label="Time left"
              title="When the time runs out, the rest is chosen at random">
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </span>
    )
}

// The cards of a turn, as big as fits on the screen
function Offer(props:{cards:Card[], marked:string[], onToggle:(id:string)=>void}){
    const box = useRef<HTMLDivElement>(null);
    const [scale, setScale] = useState(MIN_SCALE);
    const amount = props.cards.length;
    useLayoutEffect(()=>{
        const fit = ()=>{
            const width = box.current.clientWidth, height = box.current.clientHeight;
            let best = MIN_SCALE;
            for(let columns = 1; columns <= amount; columns++){
                const lines = Math.ceil(amount / columns);
                best = Math.max(best, Math.min((width - GAP * (columns + 1)) / columns / CARD_WIDTH, (height - GAP * (lines + 1)) / lines / CARD_HEIGHT));
            }
            setScale(Math.min(1, Math.floor(best * 200) / 200));
        };
        fit();
        const watch = new ResizeObserver(fit);
        watch.observe(box.current);
        return ()=>{watch.disconnect()};
    }, [amount]);
    return(
        <section className="draft-offer" ref={box} aria-label="Cards to pick from">
            <div className="draft-cards" style={{gap:GAP, padding:GAP}}>
                {props.cards.map((card, i)=>{
                    const picked = props.marked.includes(card._id);
                    return(
                        <button key={card._id} className={picked ? "draft-card picked" : "draft-card"} aria-pressed={picked} aria-label={card.name}
                                style={{animationDelay:i * 40 + "ms"}} onClick={()=>{props.onToggle(card._id)}}>
                            <WithAttributeNotes card={card} attributes={card.attribute} text={card.description}><CardView card={card} scale={scale}/></WithAttributeNotes>
                        </button>
                    )
                })}
            </div>
        </section>
    )
}
