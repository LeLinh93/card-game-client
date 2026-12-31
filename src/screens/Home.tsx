import {useEffect, useRef, useState} from "react";
import "./Home.css";
import {Session} from "../App";
import {Friend} from "../game/lobby";
import {Deck} from "../api";
import {keepPlaying} from "../game/keepPlaying";
import {boxCard, deckProblems} from "../deckRules";
import {DeckBox} from "../components/DeckBox";

export type Mode = "free" | "bot" | "friend";

const MODES:{mode:Mode, label:string, about:string}[] = [
    {mode:"free", label:"Free match", about:"Play against another player"},
    {mode:"bot", label:"Bot match", about:"Play against the computer"},
    {mode:"friend", label:"Friend match", about:"Play against a friend"},
];

// The Home page: the first Play opens the play panel to choose a mode, the second starts the match.
// Matches against people can be draft matches: the decks are drafted first, so no active deck is needed.
// A friend match is with an online friend chosen from the list: Play invites them (onPlay with the friend).
export function Home(props:{session:Session, friends:Friend[], onDecks:()=>void, onFriends:()=>void, onDeck:(deck:Deck)=>Promise<void>, onPlay:(mode:Mode, draft:boolean, friend?:Friend)=>void}){
    const [open, setOpen] = useState(false);
    const [mode, setMode] = useState<Mode>(null);
    const [draftChosen, setDraftChosen] = useState(false);
    const draft = draftChosen && (mode === "free" || mode === "friend");
    const [friendID, setFriendID] = useState<string>(null);
    const active = props.session.decks.find(d => d._id === props.session.activeDeck);
    const online = (props.friends || []).filter(f => f.online);
    // The chosen friend, while they are still online
    const friend = online.find(f => f.id === friendID) || null;
    const ready = !!mode && (draft || !!active) && (mode !== "friend" || !!friend);
    const [changingDeck, setChangingDeck] = useState(false);

    useEffect(()=>{
        if(!open){
            return;
        }
        const onKey = (e:KeyboardEvent)=>{if(e.key === "Escape"){close()}};
        window.addEventListener("keydown", onKey);
        return ()=>{window.removeEventListener("keydown", onKey)};
    }, [open]);

    function close(){
        setOpen(false);
    }

    const [videoReady, setVideoReady] = useState(false);
    const video = useRef<HTMLVideoElement>(null);
    useEffect(()=>keepPlaying(video.current), []);

    function play(){
        if(!open){
            return setOpen(true);
        }
        props.onPlay(mode, draft, mode === "friend" ? friend : undefined);
    }

    return(
        <div className={open ? "home-page panel-open" : "home-page"}>
            {/* The picture shows until the looping video can play, then the video fades in over it */}
            <img className="home-background" src={import.meta.env.BASE_URL + "image/menu.jpg"} alt=""/>
            <video ref={video} className={videoReady ? "home-background home-video ready" : "home-background home-video"}
                   src={import.meta.env.BASE_URL + "image/menu-loop3.mp4"} autoPlay muted loop playsInline aria-hidden="true"
                   onPlaying={()=>{setVideoReady(true)}}/>

            <aside className="play-panel panel" aria-hidden={!open} inert={!open}>
                <div className="play-panel-head">
                    <h2>Play</h2>
                    <button className="play-close" aria-label="Close" title="Close" onClick={close}>✕</button>
                </div>
                <div className="play-modes" role="radiogroup" aria-label="Game mode">
                    {MODES.map(m => (
                        <button key={m.mode} role="radio" aria-checked={mode === m.mode}
                                className={mode === m.mode ? "play-mode selected" : "play-mode"}
                                onClick={()=>{setMode(m.mode)}}>
                            <span className="play-mode-mark" aria-hidden="true"/>
                            <span className="play-mode-text">
                                <span className="play-mode-name">{m.label}</span>
                                <span className="play-mode-about">{m.about}</span>
                            </span>
                        </button>
                    ))}
                </div>
                {mode === "free" || mode === "friend" ? (
                    <div className="play-decks">
                        <h3>Play with</h3>
                        <div className="play-deck-choice" role="radiogroup" aria-label="Play with">
                            <button role="radio" aria-checked={!draft} className={draft ? "" : "selected"} onClick={()=>{setDraftChosen(false)}}>Your deck</button>
                            <button role="radio" aria-checked={draft} className={draft ? "selected" : ""} onClick={()=>{setDraftChosen(true)}}>Draft</button>
                        </div>
                        {draft ? <p>Pick 5 of 10 random cards, 15 times, then 3 wild cards of your choice. Build a deck from them and play.</p> : null}
                    </div>
                ) : null}
                {mode === "friend" ? (
                    <div className="play-friends">
                        <h3>Online friends</h3>
                        {online.length > 0 ? (
                            <div role="radiogroup" aria-label="Friend to play">
                                {online.map(f => (
                                    <button key={f.id} role="radio" aria-checked={friend === f}
                                            className={friend === f ? "play-friend selected" : "play-friend"}
                                            onClick={()=>{setFriendID(f.id)}}>
                                        <span className="play-friend-dot" aria-hidden="true"/>
                                        {f.name}
                                    </button>
                                ))}
                            </div>
                        ) : (
                            <p className="play-friends-none">
                                {props.friends === null ? "Loading…" : "None of your friends is online."}
                                <button onClick={props.onFriends}>Friends</button>
                            </p>
                        )}
                    </div>
                ) : null}
            </aside>

            <div className="play-dock">
                {open ? (
                    <div className="play-deck">
                        {draft ? (
                            <><span className="play-deck-label">Deck</span><span className="play-deck-name">Drafted before the match</span></>
                        ) : props.session.decks.length > 0 ? (
                            <DeckChoice session={props.session} active={active} onDeck={props.onDeck} onBusy={setChangingDeck}/>
                        ) : (
                            <button className="play-deck-missing" onClick={props.onDecks}>No deck yet: build one</button>
                        )}
                    </div>
                ) : null}
                <button className="play-button" disabled={open && (!ready || changingDeck)}
                        title={open && !mode ? "Choose a mode" : open && !draft && !active ? "Choose a deck" : open && !ready ? "Choose an online friend" : undefined}
                        onClick={play}>
                    Play
                </button>
            </div>
        </div>
    )
}

// The deck to play with: a click opens the list of the player's decks, choosing one makes it the active deck
function DeckChoice(props:{session:Session, active:Deck, onDeck:(deck:Deck)=>Promise<void>, onBusy:(busy:boolean)=>void}){
    const {session, active} = props;
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const box = useRef<HTMLDivElement>(null);

    useEffect(()=>{
        if(!open){
            return;
        }
        box.current.querySelector(".selected")?.scrollIntoView({block:"nearest"});
        const onKey = (e:KeyboardEvent)=>{
            // Escape closes only this list, not the play panel under it
            if(e.key === "Escape"){
                e.stopPropagation();
                setOpen(false);
            }
        };
        const onDown = (e:PointerEvent)=>{
            if(!box.current.contains(e.target as Node)){
                setOpen(false);
            }
        };
        window.addEventListener("keydown", onKey, true);
        window.addEventListener("pointerdown", onDown);
        return ()=>{
            window.removeEventListener("keydown", onKey, true);
            window.removeEventListener("pointerdown", onDown);
        };
    }, [open]);

    async function choose(deck:Deck){
        setOpen(false);
        if(deck === active){
            return;
        }
        setError("");
        setBusy(true);
        props.onBusy(true);
        try{
            await props.onDeck(deck);
        }
        catch(e){
            setError(e.message);
        }
        setBusy(false);
        props.onBusy(false);
    }

    return(
        <div className="deck-choice" ref={box}>
            {open ? (
                <div className="deck-choice-list panel" role="listbox" aria-label="Your decks">
                    {session.decks.map((deck)=>{
                        const problems = deckProblems(deck, session.meta, session.cards);
                        return(
                            <button key={deck._id} role="option" aria-selected={deck === active} disabled={problems.length > 0}
                                    className={deck === active ? "selected" : ""} onClick={()=>{choose(deck)}}>
                                <DeckBox card={boxCard(deck, session.cards)} width={34}/>
                                <span className="deck-choice-text">
                                    <span>{deck.name}</span>
                                    {problems.length > 0 ? <small>{problems[0]}</small> : null}
                                </span>
                            </button>
                        )
                    })}
                </div>
            ) : null}
            <button className="deck-choice-open" aria-haspopup="listbox" aria-expanded={open} disabled={busy}
                    title="Choose another deck" onClick={()=>{setOpen(!open)}}>
                {active ? <DeckBox card={boxCard(active, session.cards)} width={62}/> : null}
                <span className="deck-choice-text">
                    <span className="play-deck-label">Deck</span>
                    <span className="play-deck-name">{active ? active.name : "Choose a deck"}</span>
                </span>
                <span className="deck-choice-arrow" aria-hidden="true"/>
            </button>
            {error ? <p className="error" role="alert">{error}</p> : null}
        </div>
    )
}
