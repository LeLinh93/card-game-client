import {useState} from "react";
import "./Appearance.css";
import {keepSummonScenes, SummonScenes, summonScenes} from "../game/heroes";
import {AVATARS, avatarImage, backImage, CARD_BACKS, Look, squareBackImage} from "../looks";

const SCENE_CHOICES:{id:SummonScenes, name:string}[] = [
    {id:"always", name:"Every time"},
    {id:"first", name:"First time each match"},
    {id:"never", name:"Never"},
];

// The Appearance page: the player's avatar and card back. A click saves right away.
export function Appearance(props:{look:Look, onSave:(look:Look)=>Promise<void>}){
    const [error, setError] = useState("");
    // Shown at once; goes back when the server couldn't save it
    const [look, setLook] = useState(props.look);
    const [scenes, setScenes] = useState(summonScenes);
    const [saving, setSaving] = useState(false);

    async function choose(change:Partial<Look>){
        const next = {...look, ...change};
        if(saving || (next.avatar === look.avatar && next.cardBack === look.cardBack)){
            return;
        }
        setLook(next);
        setError("");
        setSaving(true);
        try{
            await props.onSave(next);
        }
        catch(e){
            setLook(look);
            setError("Your choice couldn't be saved. Please try again.");
        }
        setSaving(false);
    }

    return(
        <div className="appearance-page">
            <section className="appearance-box panel">
                <h2>Avatar</h2>
                <div className="appearance-avatars" role="radiogroup" aria-label="Avatar">
                    {AVATARS.map(a => (
                        <button key={a.id} role="radio" aria-checked={look.avatar === a.id} className={look.avatar === a.id ? "look-choice selected" : "look-choice"}
                                onClick={()=>{choose({avatar:a.id})}}>
                            <img className="look-avatar" src={avatarImage(a.id)} alt=""/>
                            <span>{a.name}</span>
                        </button>
                    ))}
                </div>
            </section>
            <section className="appearance-box panel">
                <h2>Card back</h2>
                <p className="appearance-about">Your opponent sees it too: on your deck, in your hand and on your face-down cards.</p>
                <div className="appearance-backs" role="radiogroup" aria-label="Card back">
                    {CARD_BACKS.map(b => (
                        <button key={b.id} role="radio" aria-checked={look.cardBack === b.id} className={look.cardBack === b.id ? "look-choice selected" : "look-choice"}
                                onClick={()=>{choose({cardBack:b.id})}}>
                            <span className="look-backs">
                                <img className="look-back" src={backImage(b.id)} alt=""/>
                                <img className="look-back-square" src={squareBackImage(b.id)} alt=""/>
                            </span>
                            <span>{b.name}</span>
                        </button>
                    ))}
                </div>
            </section>
            <section className="appearance-box panel">
                <h2>Summon scenes</h2>
                <p className="appearance-about">For both players' heroes and the Flying Fortress, on this device. A click skips a scene.</p>
                <div className="appearance-scenes" role="radiogroup" aria-label="Summon scenes">
                    {SCENE_CHOICES.map(c => (
                        <button key={c.id} role="radio" aria-checked={scenes === c.id} className={scenes === c.id ? "look-choice selected" : "look-choice"}
                                onClick={()=>{keepSummonScenes(c.id); setScenes(c.id)}}>
                            <span>{c.name}</span>
                        </button>
                    ))}
                </div>
            </section>
            {/* Always there, so a screen reader hears the message when it comes */}
            <p className="appearance-error" role="alert">{error}</p>
        </div>
    )
}
