import {ChoicePrompt} from "../components/ChoicePrompt";
import {TrapPrompt} from "../components/TrapPrompt";
import {VolumeControl} from "../components/VolumeControl";
import {backImage, DEFAULT_LOOK} from "../looks";
import {PointerEvent, useEffect, useRef, useState} from "react";
import "./Match.css";
import "../game/summonScene.css";
import {Engine3D} from "../game/Engine3D";
import {Board3D, DragKind, DropTarget, Row, Side} from "../game/Board3D";
import {Connection} from "../game/connection";
import {ActionQueue, wait} from "../game/actionQueue";
import {canAttack, canUseActive, countersText, DrawCardMessage, GameCard, isFrozen, isKnown, OFFERING, PlayerState, SelectionMessage, SkillDamageMessage, SkillEffectMessage, StartGameMessage, StateMessage, stunTurns} from "../game/protocol";
import {hasScene, playSummon, prepareSummon, PlayingSummon} from "../game/playSummon";
import {HEROES, heroOf, heroVideo} from "../game/heroes";
import {hushMusic} from "../music";
import {loadSounds, playSound} from "../sounds";
import {DRAG_START} from "../touch";
import {Hand, handCardRect, HandCard} from "../components/Hand";
import {CardView} from "../components/CardView";
import {AttributeNotes} from "../components/AttributeNotes";
import {CardPicker} from "../components/CardPicker";
import {SkillLog, SkillLogEntry} from "../components/SkillLog";
import {GraveyardList} from "../components/GraveyardList";
import {Mode} from "./Home";
import {LOADING_FADE, MatchLoading} from "../components/MatchLoading";
import {cardCanvas, preloadPicture, squareCanvas} from "../game/cardTexture";

// Time between two cards leaving the deck when several are drawn in a row
const DRAW_GAP = 160;
// The longest the loading screen waits for the opening cards' pictures
const OPENING_WAIT_LIMIT = 10000;
// Time between two comets when several cards go to a graveyard at once
const COMET_GAP = 90;
// How long to wait for the server's answer to a sacrifice or summon before taking the card back
const ANSWER_TIMEOUT = 5000;

// A finger that is down: "start" runs once, when it has moved far enough to be a drag and not a tap
function afterMove(e:PointerEvent, start:(x:number, y:number)=>void){
    const stop = ()=>{
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", end);
    };
    const move = (ev:globalThis.PointerEvent)=>{
        if(ev.pointerId === e.pointerId && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > DRAG_START){
            stop();
            start(ev.clientX, ev.clientY);
        }
    };
    const end = (ev:globalThis.PointerEvent)=>{
        if(ev.pointerId === e.pointerId){
            stop();
        }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
}

// The messages whose state replaces what the board and the hands show
const STATE_MESSAGES = ["updateMessage", "attackMessage", "destroyMessage"];

type Hands = Record<Side, HandCard[]>;

// A skill's card pick: on the field (the zones show which cards), in the player's hand, or from a
// list of the cards for other places (deck, graveyard...)
interface Pick{
    cards:GameCard[];
    amount:number;
    // The fewest that must be picked, the ones that stay picked, and whether the player may cancel
    min:number;
    required:string[];
    cancel:boolean;
    message:string;
    mode:"field" | "hand" | "list";
    picked:string[];
    // The card whose skill it is
    source:string;
    // A yes or no question about its only card
    confirm:boolean;
    // Whether to activate a trap (its only card), shown in the middle of the screen
    trap:SelectionMessage["trap"];
    // Choices to pick from instead of cards, shown in the middle too
    choices:SelectionMessage["choices"];
}

// One card on the field: it is targeted with an arrow, and a click on it is the answer
function isAim(pick:Pick):boolean{
    return !!pick && pick.mode === "field" && !pick.confirm && pick.amount === 1 && pick.min === 1 && !pick.cancel && pick.required.length <= 0;
}

function pickMode(msg:SelectionMessage, me:PlayerState, them:PlayerState):Pick["mode"]{
    if(msg.where === "myField" || msg.where === "oppoField" || msg.where === "field"){
        return "field";
    }
    if(msg.where === "hand"){
        return "hand";
    }
    if(msg.where){
        return "list";
    }
    // An older server doesn't say where: look for the cards
    const onField = (c:GameCard) => [me, them].some(state => state && state.frontline.concat(state.backline).some(f => f && f.id === c.id));
    if(msg.selection.length > 0 && msg.selection.every(onField)){
        return "field";
    }
    return me && msg.selection.length > 0 && msg.selection.every(c => me.hand.some(h => h.id === c.id)) ? "hand" : "list";
}

// A card keeps "arriving" while its 3D card is still flying in
function handFrom(cards:GameCard[], before:HandCard[]):HandCard[]{
    return cards.filter(c => c).map(card => ({card, arriving:before.some(h => h.card.id === card.id && h.arriving)}));
}

// Whether the player may put this card from the hand on that zone: units go in the front row (or
// the back row with Take cover), structures and traps in the back row; the zone is free and the
// card paid for. A Blood Offering card can be paid for with units, and can take the place of one of
// them. The server checks again.
function canPlace(state:PlayerState, card:GameCard, row:Row, index:number):boolean{
    const least = card.minResources ?? card.resources;
    if(!state || state.resources < Math.min(least, card.construction ? card.construction.price : least)){
        return false;
    }
    const there = (row === "front" ? state.frontline : state.backline)[index];
    // A building site can go over another of the player's backline cards, which it sends to the graveyard
    if(there && card.construction){
        return row === "back" && state.resources >= card.construction.price && !there.site;
    }
    if(there && !((card.attribute || []).includes(OFFERING) && there.type === "unit" && !there.isHidden)){
        return false;
    }
    if(card.construction && row === "back"){
        return true;
    }
    if(card.type === "unit"){
        return state.resources >= least && (row === "front" || (card.attribute || []).indexOf("takecover") >= 0);
    }
    return (card.type === "structure" || card.type === "trap") && row === "back";
}

// What a field card's band means, under the card shown on the left
function fieldNote(card:GameCard):string{
    const turns = stunTurns(card);
    const stunned = turns > 0 ? (isFrozen(card) ? "Frozen" : "Stunned") + ": it can't attack or use Active skills for " + turns + (turns === 1 ? " turn." : " turns.") : "";
    const counters = countersText(card);
    return [counters ? "It has " + counters + "." : "", stunned].filter(t => t).join(" ");
}

// A face-down structure can be turned face up; a face-up card can use its Active skill
function canActivate(card:GameCard):boolean{
    if(!card){
        return false;
    }
    return card.isHidden ? card.type === "structure" : canUseActive(card);
}

// The opponent can be attacked directly once nothing is left on their field
function fieldEmpty(state:PlayerState):boolean{
    return !!state && state.frontline.concat(state.backline).every(c => !c);
}

// Whether the attacker can strike this card of the opponent's: a backline card behind a frontline
// card can only be hit with Markmanship (face down) or Siege (face up, and not behind a Guard). (Duel, once a turn, is left
// to the server: the client isn't told whether a card was attacked this turn.)
function canTarget(attacker:GameCard, target:GameCard, state:PlayerState):boolean{
    if(!target){
        return false;
    }
    if(!canReach(attacker, target, state)){
        return false;
    }
    // A Challenge card has to be attacked first
    return !!target.mustAttack || !state.frontline.concat(state.backline).some(c => c && c.mustAttack && canReach(attacker, c, state));
}

function canReach(attacker:GameCard, target:GameCard, state:PlayerState):boolean{
    const back = state.backline.findIndex(c => c && c.id === target.id);
    const front = back < 0 ? null : state.frontline[back];
    if(!front){
        return true;
    }
    if(target.isHidden){
        return (attacker.attribute || []).indexOf("markmanship") >= 0;
    }
    return (attacker.attribute || []).indexOf("siege") >= 0 && (front.attribute || []).indexOf("guard") < 0;
}

// The match: the 3D play area fills the window, the hands are drawn over it in HTML.
// Cards are drawn from the decks; the player drags a hand card onto the sphere to sacrifice it
// for a resource, or onto a zone of their field to summon it, drags a field card onto an opponent's
// card to attack it, and activates their face-down structures.
// friend: in a friend match, the friend whose invite was accepted; connection: after a draft, the one that
// already has the match
export function Match(props:{mode:Mode, friend?:{id:string, name:string}, connection?:Connection, token:string, onStart:()=>void, onLeave:()=>void}){
    const mount = useRef<HTMLDivElement>(null);
    const stage = useRef<HTMLDivElement>(null);
    const [loaded, setLoaded] = useState({scene:false, match:false, started:false});
    // The loading screen stays while it fades away after the match starts
    const [loadingShown, setLoadingShown] = useState(true);
    const [error, setError] = useState("");
    const [hands, setHands] = useState<Hands>({player:[], opponent:[]});
    const [backs, setBacks] = useState({player:"", opponent:""});
    const [myTurn, setMyTurn] = useState<boolean>(null);
    // The card being dragged, or played and waiting for the server; it shows on the board
    const [heldID, setHeldID] = useState<string>(null);
    // The field card the pointer is over, shown large on the left so it can be read
    const [inspected, setInspected] = useState<GameCard>(null);
    // A machine dropped on the back row that can be built or played finished
    const [building, setBuilding] = useState<{card:GameCard, index:number}>(null);
    // A Starlit card just played: spend a counter on it?
    const [choosing, setChoosing] = useState<{card:GameCard, data:Record<string, any>}>(null);
    const [spending, setSpending] = useState<{card:GameCard, data:Record<string, any>}>(null);
    // The player's face-down structure under the pointer, with its Activate button
    const [activatable, setActivatable] = useState<{card:GameCard, rect:DOMRect}>(null);
    // The attack line, from the attacker to the pointer, while a field card is dragged
    const [aim, setAim] = useState<{from:{x:number, y:number}, to:{x:number, y:number}, valid:boolean}>(null);
    // The card whose skill just went off, shown on the right
    const [effect, setEffect] = useState<{card:GameCard, key:number}>(null);
    // A skill is making the player pick cards; the game waits until they confirm
    const [pick, setPick] = useState<Pick>(null);
    const [opponentDecides, setOpponentDecides] = useState(false);
    // While a spell or ability is aimed: what to target
    const [aimHint, setAimHint] = useState("");
    // Every skill that went off, from the server's log
    const [skillLog, setSkillLog] = useState<SkillLogEntry[]>([]);
    // The match is over: won or lost
    const [result, setResult] = useState<"won" | "lost">(null);
    // The match ended because a deck ran out
    const [deckOut, setDeckOut] = useState(false);
    // A skill summons a card: the player chooses a free zone for it, on their field or the opponent's
    const [placing, setPlacing] = useState<{card:GameCard, side:Side, zones:{row:Row, index:number}[]}>(null);
    // The graveyard shown, after clicking its tombstone
    const [graveyard, setGraveyard] = useState<Side>(null);
    const placeDone = useRef<()=>void>(null);
    const pickDone = useRef<()=>void>(null);

    const board = useRef<Board3D>(null);
    const connection = useRef<Connection>(null);
    const player = useRef<PlayerState>(null);
    const opponent = useRef<PlayerState>(null);
    const turn = useRef(false);
    const pending = useRef<{action:string, cardID:string, timer:number}>(null);

    useEffect(loadSounds, []);
    useEffect(()=>{
        const engine = new Engine3D();
        const b = new Board3D(engine, (side)=>{
            const el = document.querySelector('[data-hand="' + side + '"]');
            return el ? el.getBoundingClientRect() : null;
        });
        // After a draft the match goes on with the draft's connection
        const c = props.connection || new Connection();
        board.current = b;
        connection.current = c;
        const queue = new ActionQueue();
        const seenHeroes = new Set<string>();
        let summon:PlayingSummon = null;
        let left = false;
        // The opponent's hand as last known, to tell when a card left it
        let opponentHand:GameCard[] = [];
        let effectTimer:number = null;
        const sideOf = (isTurn:boolean):Side => isTurn ? "player" : "opponent";
        const otherSide = (side:Side):Side => side === "player" ? "opponent" : "player";

        // Cards new in a graveyard or banished fly there as comets (to the owner's tombstone, or into the
        // sphere), from where they were: the field, their owner's hand or graveyard, or else the owner's
        // deck. They are only for show: nothing waits for them. A sacrificed card is banished too, but
        // it has already sunk into the sphere.
        const toPiles = (before:Record<Side, PlayerState>, after:Record<Side, PlayerState>, sacrifice:boolean)=>{
            let delay = 0;
            const added = (was:GameCard[], now:GameCard[])=>{
                const known = new Set((was || []).filter(c => c).map(c => c.id));
                return (now || []).filter(c => c && !known.has(c.id));
            };
            (["player", "opponent"] as Side[]).forEach((owner)=>{
                const was = before[owner], now = after[owner];
                if(!was || !now){
                    return;
                }
                const fly = (pile:"graveyard" | "banish", card:GameCard)=>{
                    const onField = [before.player, before.opponent].some(s => s && s.frontline.concat(s.backline).some(f => f && f.id === card.id));
                    const inHand = was.hand.some(h => h && h.id === card.id);
                    const inGraveyard = was.graveyard.some(g => g && g.id === card.id);
                    const from = onField ? "field" : inHand ? "hand" : inGraveyard ? "graveyard" : "deck";
                    b.toPile(pile, owner, card.id, from, inHand ? handCardRect(owner, card.id) : null, delay);
                    delay += COMET_GAP;
                };
                added(was.graveyard, now.graveyard).forEach(card => fly("graveyard", card));
                // An older server sends no banish list: nothing to compare
                if(!sacrifice && was.banish && now.banish){
                    added(was.banish, now.banish).forEach(card => fly("banish", card));
                }
            });
        };

        // The board and the hands take the server's state
        const setState = (me:PlayerState, them:PlayerState, sacrifice = false)=>{
            toPiles({player:player.current, opponent:opponent.current}, {player:me, opponent:them}, sacrifice);
            player.current = me;
            opponent.current = them;
            opponentHand = them.hand;
            setHands(h => ({player:handFrom(me.hand, h.player), opponent:handFrom(them.hand, h.opponent)}));
            b.setResources("player", me.resources);
            b.setResources("opponent", them.resources);
            b.setDeckCount("player", me.deckAmount);
            b.setDeckCount("opponent", them.deckAmount);
            b.setPortalOpen(turn.current && fieldEmpty(them));
            return Promise.all([b.syncField("player", me.frontline, me.backline), b.syncField("opponent", them.frontline, them.backline)]);
        };

        // A hero that comes onto the field has a scene of its own, which both players see: it ends with
        // the card hitting its zone, where the board then shows it. Resolves at that moment.
        // So does one that is turned face up, or whose building is finished.
        const summonHero = async (msg:StateMessage):Promise<PlayingSummon>=>{
            for(const side of ["player", "opponent"] as Side[]){
                const state = msg[side], before = side === "player" ? player.current : opponent.current;
                for(const row of ["front", "back"] as Row[]){
                    const cards = row === "front" ? state.frontline : state.backline;
                    const index = cards.findIndex(card => card && hasScene(card, seenHeroes)
                        && !before.frontline.concat(before.backline).some(f => f && f.id === card.id && heroOf(f)));
                    if(index < 0){
                        continue;
                    }
                    const card = cards[index];
                    b.hideHeld(card.id);
                    summon = await playSummon(stage.current, card, state.look || DEFAULT_LOOK, ()=>b.zoneScreenRect(side, row, index));
                    if(left && summon){
                        summon.stop();
                    }
                    if(!summon){
                        return null;
                    }
                    seenHeroes.add(card.name);
                    await summon.impact;
                    if(!left){
                        if(!before.frontline.concat(before.backline).some(f => f && f.id === card.id)){
                            b.land(card.id);
                        }
                        b.shatter(side, row, index, HEROES[card.name]);
                        const board = mount.current;
                        board.classList.add("summon-hit");
                        window.setTimeout(()=>{board.classList.remove("summon-hit")}, 450);
                    }
                    return summon;
                }
            }
            return null;
        };

        // The answer to the player's sacrifice or summon has come
        const answered = (cardID:string)=>{
            if(pending.current && pending.current.cardID === cardID){
                clearTimeout(pending.current.timer);
                pending.current = null;
                setHeldID(null);
            }
        };

        // Draws the pictures the opening needs ahead: the player's hand (the 3D cards flying in) and
        // the known cards set in the backlines; a picture that takes too long is drawn when it is needed
        const prepareOpening = (msg:StartGameMessage)=>{
            const pictures:Promise<unknown>[] = [];
            msg.player.hand.filter(isKnown).forEach((card)=>{pictures.push(cardCanvas(card))});
            msg.player.backline.concat(msg.opponent.backline).filter(card => card && isKnown(card) && card.imagePath).forEach((card)=>{
                pictures.push(squareCanvas(card.imagePath));
            });
            // The rest of the player's deck, so a drawn card has its picture at once
            (msg.pictures || []).forEach((path)=>{pictures.push(preloadPicture(path))});
            const all = Promise.all(pictures.map(p => p.catch(()=>{})));
            return Promise.race([all, wait(OPENING_WAIT_LIMIT)]);
        };

        // The card takes its place in the hand, hidden, and the 3D card flies there; the next
        // action starts while it is still in the air
        const draw = (side:Side, card:GameCard)=>{
            if(side === "player" && isKnown(card)){
                prepareSummon(card, (player.current && player.current.look) || DEFAULT_LOOK).catch(()=>{});
            }
            queue.add(async ()=>{
                if(side === "opponent" && !opponentHand.some(x => x.id === card.id)){
                    opponentHand = opponentHand.concat([card]);
                }
                setHands(h => h[side].some(x => x.card.id === card.id) ? h : {...h, [side]:h[side].concat([{card, arriving:true}])});
                const face = side === "player" && isKnown(card) ? card : null;
                b.takeFromDeck(side);
                b.drawCard(side, face, ()=>handCardRect(side, card.id)).then(()=>{
                    setHands(h => ({...h, [side]:h[side].map(x => x.card.id === card.id ? {...x, arriving:false} : x)}));
                });
                await wait(DRAW_GAP);
            });
        };

        // The server drew the opening hands before sending them: the back rows are laid out from the
        // decks first, then the hands fly in one by one
        c.on("startGame", (msg:StartGameMessage)=>{
            // The loading screen stays until the opening cards' pictures are drawn, so the hands
            // fly in as soon as it fades
            queue.add(async ()=>{
                const looks = {player:msg.player.look || DEFAULT_LOOK, opponent:msg.opponent.look || DEFAULT_LOOK};
                await Promise.all([prepareOpening(msg), b.setLook("player", looks.player), b.setLook("opponent", looks.opponent)]);
                if(!left){
                    setBacks({player:backImage(looks.player.cardBack), opponent:backImage(looks.opponent.cardBack)});
                }
                if(!left){
                    setLoaded(l => ({...l, started:true}));
                    props.onStart();
                    await wait(LOADING_FADE);
                    // The heroes in the player's hand load at once; the others one after the other, in case the opponent plays one
                    (async ()=>{
                        for(const hero of Object.values(HEROES)){
                            if(left){
                                return;
                            }
                            await heroVideo(hero);
                        }
                    })();
                }
            });
            queue.add(async ()=>{
                setMyTurn(msg.isTurn);
                turn.current = msg.isTurn;
                b.setEndTurnButton(msg.isTurn, true);
                player.current = msg.player;
                opponent.current = msg.opponent;
                setHands({player:[], opponent:[]});
                b.setResources("player", msg.player.resources);
                b.setResources("opponent", msg.opponent.resources);
                // The opening hands were drawn before the counts were taken: they leave the decks as they fly
                b.setDeckCount("player", msg.player.deckAmount + msg.player.hand.length);
                b.setDeckCount("opponent", msg.opponent.deckAmount + msg.opponent.hand.length);
                await Promise.all([
                    b.syncField("player", msg.player.frontline, msg.player.backline, true),
                    b.syncField("opponent", msg.opponent.frontline, msg.opponent.backline, true),
                ]);
            });
            const mine = msg.player.hand, theirs = msg.opponent.hand;
            for(let i = 0; i < Math.max(mine.length, theirs.length); i++){
                if(mine[i]){
                    draw("player", mine[i]);
                }
                if(theirs[i]){
                    draw("opponent", theirs[i]);
                }
            }
        });
        c.on("drawCardMessage", (msg:DrawCardMessage)=>{
            draw(msg.isTurn ? "player" : "opponent", msg.card);
        });
        // The button flipped over when the player ended their turn; it turns back when the opponent ends theirs
        c.on("endTurn", (msg:StartGameMessage)=>{
            queue.add(async ()=>{
                setMyTurn(msg.isTurn);
                turn.current = msg.isTurn;
                b.setEndTurnButton(msg.isTurn);
                b.setPortalOpen(msg.isTurn && fieldEmpty(msg.opponent));
                // A building can be finished by the turn's end
                const scene = await summonHero(msg);
                if(left){
                    return;
                }
                await setState(msg.player, msg.opponent);
                if(scene){
                    await scene.end;
                    summon = null;
                }
            });
        });
        // The player's held card sinks into the sphere; for the opponent, a card from their hand does
        c.on("sacrificeMessage", (msg:StateMessage)=>{
            queue.add(async ()=>{
                const mine = pending.current && pending.current.action === "sacrifice" && !msg.player.hand.some(h => h.id === pending.current.cardID);
                if(mine){
                    const cardID = pending.current.cardID;
                    await b.sacrificeHeld();
                    answered(cardID);
                }
                else if(msg.opponent.hand.length < opponentHand.length){
                    await b.sacrificeFrom("opponent");
                }
                await setState(msg.player, msg.opponent, true);
            });
        });
        // A summoned card moves onto its zone: the player's from where it was dropped
        c.on("summonMessage", (msg:StateMessage)=>{
            queue.add(async ()=>{
                const scene = await summonHero(msg);
                if(left){
                    return;
                }
                const done = setState(msg.player, msg.opponent);
                // Not just gone from the hand: a Blood Offering card leaves it before it is summoned, and
                // what the offering sets off can summon other cards first
                if(pending.current && msg.player.frontline.concat(msg.player.backline).some(f => f && f.id === pending.current.cardID)){
                    answered(pending.current.cardID);
                }
                await done;
                if(scene){
                    await scene.end;
                    summon = null;
                }
            });
        });
        // An attack: the attacker lifts, then strikes; the damage shows once it is back
        c.on("beginAttackMessage", (msg:{attacker:string, isTurn:boolean})=>{
            queue.add(()=>b.liftAttacker(sideOf(msg.isTurn), msg.attacker));
        });
        c.on("attackMessage", (msg:StateMessage & {attacker:string, target:string, isTurn:boolean})=>{
            queue.add(async ()=>{
                const side = sideOf(msg.isTurn);
                await b.slam(side, msg.attacker, {side:otherSide(side), cardID:msg.target});
                answered(msg.attacker);
                await setState(msg.player, msg.opponent);
            });
        });
        c.on("attackFailMessage", (msg:{attacker:string, isTurn:boolean})=>{
            queue.add(async ()=>{
                playSound("attackBlock");
                await b.landAttacker(sideOf(msg.isTurn), msg.attacker);
                answered(msg.attacker);
            });
        });
        c.on("attackPlayerMessage", (msg:{attacker:string, isTurn:boolean})=>{
            queue.add(async ()=>{
                await b.slam(sideOf(msg.isTurn), msg.attacker, "player");
                answered(msg.attacker);
            });
        });
        // A skill went off: a face-down card (a trap) turns face up first, then the card flashes on the
        // field and is shown on the right for a moment. A trap is then taken off the field by the next state.
        c.on("cardEffectMessage", (msg:{card:GameCard, isTurn:boolean, skill?:string})=>{
            queue.add(async ()=>{
                setSkillLog(l => l.concat([{yours:msg.isTurn, card:msg.card.name, skill:msg.skill || ""}]));
                // A finished building with a scene of its own is shown by that, with the state that follows
                const site = [player.current, opponent.current].some(s => s && s.backline.some(f => f && f.id === msg.card.id && f.site));
                if(site && hasScene(msg.card, seenHeroes)){
                    return;
                }
                await b.reveal(sideOf(msg.isTurn), msg.card);
                clearTimeout(effectTimer);
                setEffect({card:msg.card, key:Date.now()});
                effectTimer = window.setTimeout(()=>{setEffect(null)}, 2200);
                await Promise.all([b.flash(sideOf(msg.isTurn), msg.card.id), wait(700)]);
            });
        });
        // A skill's damage: lightning or arrows hit the cards before their new health shows
        c.on("skillDamageMessage", (msg:SkillDamageMessage)=>{
            queue.add(()=>b.skillDamage(msg));
        });
        // What else a skill does: a heal, a shield, a card that changes; it shows before the new state
        c.on("skillEffectMessage", (msg:SkillEffectMessage)=>{
            queue.add(()=>b.skillEffect(msg));
        });
        // A skill summons a card: the queue waits until the player has chosen its zone
        c.on("specialSummonMessage", (msg:{card:GameCard, isTurn:boolean})=>{
            queue.add(()=>new Promise<void>((resolve)=>{
                const side:Side = msg.isTurn ? "player" : "opponent";
                const state = side === "player" ? player.current : opponent.current;
                const zones:{row:Row, index:number}[] = [];
                (["front", "back"] as Row[]).forEach((row)=>{
                    for(let i = 0; i < 5; i++){
                        const free = state && !(row === "front" ? state.frontline : state.backline)[i];
                        // A token takes any free zone; a copy of a normal card summoned as one has no id of its own yet
                        const anywhere = msg.card.id === "token" || (msg.card.attribute || []).some(a => a === "takecover" || a === "token");
                        const fits = msg.card.type === "unit" ? row === "front" || anywhere : row === "back";
                        if(free && fits){
                            zones.push({row, index:i});
                        }
                    }
                });
                setInspected(null);
                setActivatable(null);
                setPlacing({card:msg.card, side, zones});
                placeDone.current = resolve;
            }));
        });
        // The queue waits here until the player confirms their pick
        c.on("selectionMessage", (msg:SelectionMessage)=>{
            // The server is working on the card just played: it isn't taken back while the player picks
            if(pending.current){
                clearTimeout(pending.current.timer);
            }
            queue.add(()=>new Promise<void>((resolve)=>{
                const amount = Math.max(0, Math.min(msg.amount, msg.selection.length));
                // Nothing to pick: the skill goes on without it
                if(amount <= 0){
                    c.send("cardSelect", {selection:""});
                    return resolve();
                }
                setInspected(null);
                setActivatable(null);
                const required = msg.required || [];
                setPick({cards:msg.selection, amount, min:Math.min(msg.min ?? amount, amount), required, cancel:!!msg.cancel, message:msg.message,
                    mode:pickMode(msg, player.current, opponent.current), picked:required, source:msg.source || "", confirm:!!msg.confirm, trap:msg.trap || null, choices:msg.choices || null});
                pickDone.current = resolve;
            }));
        });
        // The game waits for the other player, who may activate a trap
        c.on("opponentDecides", (msg:{on:boolean})=>{
            // The card just played or attacking isn't taken back meanwhile
            if(pending.current){
                clearTimeout(pending.current.timer);
            }
            queue.add(()=>{setOpponentDecides(msg.on)});
        });
        c.on("actionFail", (msg:{action:string, cardID:string})=>{
            queue.add(()=>{
                if(pending.current && pending.current.cardID === msg.cardID){
                    if(pending.current.action === "attackCard" || pending.current.action === "attackPlayer"){
                        b.landAttacker("player", msg.cardID);
                    }
                    else{
                        b.cancelHeld();
                    }
                    answered(msg.cardID);
                }
            });
        });
        STATE_MESSAGES.forEach((name)=>{
            c.on(name, (msg:StateMessage)=>{
                queue.add(async ()=>{
                    // The first state after playing a spell or ability means it was played
                    if(name === "updateMessage" && pending.current && pending.current.action === "playSpell"){
                        const cardID = pending.current.cardID;
                        await b.castHeld();
                        answered(cardID);
                    }
                    const scene = await summonHero(msg);
                    if(left){
                        return;
                    }
                    await setState(msg.player, msg.opponent);
                    if(scene){
                        await scene.end;
                        summon = null;
                    }
                });
            });
        });
        c.on("endGameMessage", (msg:{isTurn:boolean, reason?:string})=>{
            queue.add(()=>{
                hushMusic();
                playSound(msg.isTurn ? "victory" : "defeat", 1.3);
                setResult(msg.isTurn ? "won" : "lost");
                setDeckOut(msg.reason === "deck");
                setPick(null);
                setBuilding(null);
                setSpending(null);
                setChoosing(null);
                setPlacing(null);
            });
        });

        const scene = engine.initialize(mount.current).then(()=>b.prepare()).then(()=>{
            if(!left){
                setLoaded(l => ({...l, scene:true}));
            }
        });
        const found:Promise<any> = props.connection ? Promise.resolve() : c.login(props.token).then(()=>c.findMatch(props.mode, props.friend ? props.friend.id : null));
        const match = found.then(()=>{
            if(!left){
                setLoaded(l => ({...l, match:true}));
            }
        });
        // The server starts once this client is ready, so nothing is missed while the scene loads
        Promise.all([scene, match]).then(()=>{
            if(!left){
                c.send("clientReady");
            }
        }, (e)=>{
            console.log(e);
            if(!left){
                setError(e && e.message ? e.message : "The match couldn't be started.");
            }
        });

        return ()=>{
            left = true;
            clearTimeout(effectTimer);
            pickDone.current = null;
            placeDone.current = null;
            if(pending.current){
                clearTimeout(pending.current.timer);
                pending.current = null;
            }
            queue.stop();
            if(summon){
                summon.stop();
            }
            b.stop();
            engine.stop();
            c.close();
        };
    }, [props.mode, props.friend ? props.friend.id : null, props.token, props.connection]);

    // Dragging a card from the hand, on the player's turn: over the sphere it is sacrificed, over a
    // zone it can go to it is summoned there; let go anywhere else, it goes back to the hand
    function startDrag(card:GameCard, e:PointerEvent){
        if(e.pointerType !== "mouse"){
            setInspected(null);
            setActivatable(null);
        }
        if(e.button !== 0 || !turn.current || pending.current || heldID || !loaded.scene || error || result || pick || placing){
            return;
        }
        e.preventDefault();
        if(e.pointerType !== "mouse"){
            // A tap only shows the card big; the drag starts once the finger moves
            const hand = e.currentTarget as HTMLElement;
            return afterMove(e, (x, y)=>{
                if(turn.current && !pending.current && board.current){
                    dragCard(card, hand, x, y);
                }
            });
        }
        dragCard(card, e.currentTarget as HTMLElement, e.clientX, e.clientY);
    }

    function dragCard(card:GameCard, hand:HTMLElement, x:number, y:number){
        const b = board.current;
        // Spells and abilities with a target are aimed with a line from the hand; without one they are
        // dropped on the board
        const spell = card.type === "spell" || card.type === "ability";
        const kind:DragKind = !spell ? "summon" : card.needsTarget ? "aim" : "cast";
        const rect = hand.getBoundingClientRect();
        b.startDrag(card, x, y, kind, card.targets || [], {x:rect.left + rect.width / 2, y:rect.top + rect.height * 0.3});
        setHeldID(card.id);
        if(kind === "aim"){
            setAimHint(card.targetHint || "Target a card");
        }
        const move = (ev:globalThis.PointerEvent)=>{
            if(!ev.isPrimary){
                return;
            }
            b.moveDrag(ev.clientX, ev.clientY, (row, index)=>canPlace(player.current, card, row, index));
        };
        const up = (ev:globalThis.PointerEvent)=>{
            if(!ev.isPrimary){
                return;
            }
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", up);
            setAimHint("");
            if(ev.type === "pointercancel"){
                // The device took the finger (a swipe to another app): the card goes back to the hand
                b.cancelDrag();
                return setHeldID(null);
            }
            play(card, b.dropDrag());
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
    }

    function play(card:GameCard, target:DropTarget){
        if(!target){
            setHeldID(null);
            return;
        }
        let action:string;
        let data:Record<string, any> = {cardID:card.id};
        if(target.kind === "sphere"){
            action = "sacrifice";
        }
        else if(target.kind === "zone"){
            action = target.row === "front" ? "summonFront" : "summonBack";
            data.index = target.index;
            if(card.construction && target.row === "back" && player.current.resources >= card.construction.price){
                action = "buildMachine";
                // It could be played finished too: the player chooses, with the card lying on its zone
                if((card.type !== "unit" || (card.attribute || []).includes("takecover")) && player.current.resources >= card.resources && !player.current.backline[target.index]){
                    setBuilding({card, index:target.index});
                    return;
                }
            }
        }
        else{
            action = "playSpell";
            if(target.kind === "card"){
                data.target = target.cardID;
            }
            if((card.choices || []).length > 0){
                setChoosing({card, data});
                return;
            }
            if(card.canSpendCounter){
                setSpending({card, data});
                return;
            }
        }
        sendPlay(card, action, data);
    }

    // Which of the card's effects to use; -1 takes the card back
    function chooseEffect(choice:number){
        const {card, data} = choosing;
        setChoosing(null);
        if(choice < 0){
            board.current.cancelHeld();
            setHeldID(null);
            return;
        }
        sendPlay(card, "playSpell", {...data, choice});
    }

    // spend: with a counter or without; null takes the card back
    function chooseSpend(spend:boolean){
        const {card, data} = spending;
        setSpending(null);
        if(spend === null){
            board.current.cancelHeld();
            setHeldID(null);
            return;
        }
        sendPlay(card, "playSpell", {...data, spend});
    }

    function chooseBuild(action:string){
        const {card, index} = building;
        setBuilding(null);
        if(!action){
            board.current.cancelHeld();
            setHeldID(null);
            return;
        }
        sendPlay(card, action, {cardID:card.id, index});
    }

    function sendPlay(card:GameCard, action:string, data:Record<string, any>){
        // No answer at all: take the card back
        const timer = window.setTimeout(()=>{
            if(pending.current && pending.current.cardID === card.id){
                board.current.cancelHeld();
                pending.current = null;
                setHeldID(null);
            }
        }, ANSWER_TIMEOUT);
        pending.current = {action, cardID:card.id, timer};
        connection.current.send(action, data);
    }

    // The zones show which field cards can be picked, and which are
    useEffect(()=>{
        if(!board.current || !loaded.scene){
            return;
        }
        // One card on the field is targeted with an arrow, like a spell
        if(isAim(pick)){
            const b = board.current;
            b.startAim(pick.source, pick.cards.map(c => c.id));
            b.moveAim(pointer.current.x, pointer.current.y);
            return ()=>{b.endAim()};
        }
        board.current.markPick(pick && pick.mode === "field" ? new Set(pick.cards.map(c => c.id)) : null, new Set(pick ? pick.picked : []));
    }, [pick, loaded.scene]);

    useEffect(()=>{
        if(board.current && loaded.scene && !pick){
            board.current.markZones(placing ? placing.side : "player", placing ? placing.zones : null, null);
        }
    }, [placing, loaded.scene]);

    // The summoned card goes on the zone clicked, if it can go there
    function place(x:number, y:number){
        const zone = board.current.zoneAt(placing.side, x, y);
        if(!zone || !placing.zones.some(z => z.row === zone.row && z.index === zone.index)){
            return;
        }
        connection.current.send("specialSummon", {selection:zone.row + "/" + zone.index});
        setPlacing(null);
        const done = placeDone.current;
        placeDone.current = null;
        if(done){
            done();
        }
    }

    // Clicking a card picks it, clicking it again lets it go (not a required one). With all picked, another
    // click swaps
    // the card when only one is picked, and does nothing otherwise.
    function togglePick(card:GameCard){
        setPick((p)=>{
            if(!p || !p.cards.some(c => c.id === card.id) || p.required.includes(card.id)){
                return p;
            }
            if(p.picked.includes(card.id)){
                return {...p, picked:p.picked.filter(id => id !== card.id)};
            }
            if(p.picked.length < p.amount){
                return {...p, picked:p.picked.concat([card.id])};
            }
            return p.amount === 1 && p.required.length <= 0 ? {...p, picked:[card.id]} : p;
        });
    }

    // Where the pointer is, for an arrow that starts before it moves again
    const pointer = useRef({x:window.innerWidth / 2, y:window.innerHeight / 2});
    useEffect(()=>{
        const move = (e:globalThis.PointerEvent)=>{
            pointer.current = {x:e.clientX, y:e.clientY};
            if(board.current){
                board.current.moveAim(e.clientX, e.clientY);
            }
        };
        window.addEventListener("pointermove", move);
        return ()=>{window.removeEventListener("pointermove", move)};
    }, []);

    // Messages about picking sit between the two front rows, where they cover no card (see .match-pick)
    const root = useRef<HTMLDivElement>(null);
    useEffect(()=>{
        if(!loaded.scene){
            return;
        }
        const place = ()=>{
            const strip = board.current?.middleStrip();
            if(strip && root.current){
                root.current.style.setProperty("--pick-y", strip.y - root.current.getBoundingClientRect().top + "px");
                root.current.style.setProperty("--pick-h", strip.height + "px");
            }
        };
        // The board fits itself to the new size first
        let frame = 0;
        const later = ()=>{frame = requestAnimationFrame(place)};
        place();
        window.addEventListener("resize", later);
        return ()=>{
            cancelAnimationFrame(frame);
            window.removeEventListener("resize", later);
        };
    }, [loaded.scene, loaded.started]);

    // Targets the card under the pointer, if the skill can
    function aimPick(x:number, y:number){
        const hit = fieldCardAt(x, y);
        if(hit && pick.cards.some(c => c.id === hit.card.id)){
            answerPick({selection:hit.card.id});
        }
    }

    function confirmPick(){
        if(pick && pick.picked.length >= pick.min){
            answerPick({selection:pick.picked.join("/")});
        }
    }

    function answerPick(answer:{selection:string, cancel?:boolean}){
        connection.current.send("cardSelect", answer);
        setPick(null);
        const done = pickDone.current;
        pickDone.current = null;
        if(done){
            done();
        }
    }

    // Clicking the End Turn button on the player's turn ends it; the button flips over
    function endTurn(){
        if(!turn.current || pending.current || heldID || pick || placing){
            return;
        }
        turn.current = false;
        board.current.setEndTurnButton(false);
        board.current.setPortalOpen(false);
        connection.current.send("endTurn");
    }

    // The field card under a point of the screen, with its side
    function fieldCardAt(x:number, y:number):{side:Side, card:GameCard}{
        const hit = loaded.scene ? board.current.fieldCardAt(x, y) : null;
        const state = hit ? (hit.side === "player" ? player.current : opponent.current) : null;
        const card = state ? state.frontline.concat(state.backline).find(c => c && c.id === hit.cardID) : null;
        return card ? {side:hit.side, card} : null;
    }

    // Over a field card the player may read (face up, or their own face-down card) it shows on the
    // left. On the player's turn an Activate button shows on their face-down structures (to turn them
    // face up) and on their cards whose Active skill can still be used this turn
    function inspect(e:PointerEvent, late = false){
        // A played card still waits for the server while its offering is picked
        if((heldID && !pick && !placing) || aim){
            return;
        }
        if(placing){
            const zone = board.current.zoneAt(placing.side, e.clientX, e.clientY);
            const can = !!zone && placing.zones.some(z => z.row === zone.row && z.index === zone.index);
            board.current.markZones(placing.side, placing.zones, can ? zone : null);
            (e.currentTarget as HTMLElement).style.cursor = can ? "pointer" : "default";
            return;
        }
        if(pick){
            const hit = pick.mode === "field" ? fieldCardAt(e.clientX, e.clientY) : null;
            (e.currentTarget as HTMLElement).style.cursor = hit && pick.cards.some(c => c.id === hit.card.id) ? "pointer" : "default";
            // The big card would lie over the left targets while aiming
            setInspected(!isAim(pick) && hit && isKnown(hit.card) && (!hit.card.isHidden || hit.side === "player") ? hit.card : null);
            return;
        }
        // The End Turn button can be pressed on the player's turn, the tombstones any time
        const button = loaded.scene && turn.current && board.current.endTurnButtonAt(e.clientX, e.clientY);
        const tombstone = loaded.scene && loaded.match && !!board.current.tombstoneAt(e.clientX, e.clientY);
        (e.currentTarget as HTMLElement).style.cursor = button || tombstone ? "pointer" : "";
        const hit = fieldCardAt(e.clientX, e.clientY);
        const readable = hit && isKnown(hit.card) && (!hit.card.isHidden || hit.side === "player") ? hit.card : null;
        setInspected(readable);
        if(hit && hit.side === "player" && canActivate(hit.card) && turn.current && !pending.current){
            // With a finger the button comes once the finger is lifted (late), so the same tap can't press it
            if((!activatable || activatable.card.id !== hit.card.id) && (e.pointerType === "mouse" || late)){
                setActivatable({card:hit.card, rect:board.current.cardScreenRect("player", hit.card.id)});
            }
        }
        else if(activatable){
            setActivatable(null);
        }
    }

    // index: which of its Active skills, when it has several
    function activate(card:GameCard, index:number){
        setActivatable(null);
        if(card.isHidden){
            connection.current.send("flipStructure", {cardID:card.id});
        }
        else{
            connection.current.send("activeSkill", {cardID:card.id, index});
        }
    }

    // Dragging a field card that can attack draws a line to the pointer; let go over a card it can
    // strike (or over the opponent's portal once their field is empty) to attack
    function startAttack(e:PointerEvent){
        if(e.button !== 0 || !loaded.scene){
            return;
        }
        const finger = e.pointerType !== "mouse";
        if(finger){
            // It never hovers: a tap shows the card, and an arrow starts at it
            inspect(e);
            board.current.moveAim(e.clientX, e.clientY);
        }
        // While placing a summoned card, a click on the field only chooses its zone
        if(placing){
            return place(e.clientX, e.clientY);
        }
        // While picking, a click on the field only picks
        if(isAim(pick)){
            // A finger chooses where it is lifted, so it can still slide to another card
            return finger ? undefined : aimPick(e.clientX, e.clientY);
        }
        if(pick){
            const hit = pick.mode === "field" ? fieldCardAt(e.clientX, e.clientY) : null;
            if(hit){
                togglePick(hit.card);
            }
            return;
        }
        // Either tombstone shows its graveyard, on either turn
        const tombstone = loaded.match && !error ? board.current.tombstoneAt(e.clientX, e.clientY) : null;
        if(tombstone){
            return setGraveyard(tombstone);
        }
        if(!turn.current || pending.current || heldID || error || result){
            return;
        }
        if(board.current.endTurnButtonAt(e.clientX, e.clientY)){
            return endTurn();
        }
        const hit = fieldCardAt(e.clientX, e.clientY);
        if(!hit || hit.side !== "player" || !canAttack(hit.card)){
            return;
        }
        e.preventDefault();
        const attacker = hit.card;
        if(finger){
            // A tap reads the card; the attack starts once the finger moves
            return afterMove(e, (x, y)=>{
                if(turn.current && !pending.current && board.current){
                    aimAttack(attacker, x, y);
                }
            });
        }
        aimAttack(attacker, e.clientX, e.clientY);
    }

    function aimAttack(attacker:GameCard, x:number, y:number){
        const b = board.current;
        const from = b.cardScreenPoint("player", attacker.id);
        setInspected(null);
        setActivatable(null);
        let target:{side:Side, cardID:string} | "player" = null;
        const move = (ev:globalThis.PointerEvent)=>{
            if(!ev.isPrimary){
                return;
            }
            const over = fieldCardAt(ev.clientX, ev.clientY);
            if(over && over.side === "opponent" && canTarget(attacker, over.card, opponent.current)){
                target = {side:"opponent", cardID:over.card.id};
            }
            else if(fieldEmpty(opponent.current) && b.overPortal(ev.clientX, ev.clientY)){
                target = "player";
            }
            else{
                target = null;
            }
            b.aimAt(target);
            setAim({from, to:{x:ev.clientX, y:ev.clientY}, valid:!!target});
        };
        const up = (ev:globalThis.PointerEvent)=>{
            if(!ev.isPrimary){
                return;
            }
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", up);
            b.aimAt(null);
            setAim(null);
            if(target && ev.type === "pointerup"){
                attack(attacker, target);
            }
        };
        setAim({from, to:{x, y}, valid:false});
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
    }

    function attack(attacker:GameCard, target:{side:Side, cardID:string} | "player"){
        const action = target === "player" ? "attackPlayer" : "attackCard";
        const timer = window.setTimeout(()=>{
            if(pending.current && pending.current.cardID === attacker.id){
                pending.current = null;
            }
        }, ANSWER_TIMEOUT);
        pending.current = {action, cardID:attacker.id, timer};
        connection.current.send(action, target === "player" ? {attacker:attacker.id} : {attacker:attacker.id, target:target.cardID});
    }

    // Giving up a running match makes the opponent win; before it started (or once it is over) the
    // button just leaves
    function surrender(){
        if(!loaded.match || result || error){
            return props.onLeave();
        }
        if(window.confirm("Surrender this match? Your opponent wins.")){
            connection.current.send("surrender");
        }
    }

    const waiting = !loaded.scene ? "Loading the match…" : !loaded.match ? (props.mode === "free" ? "Looking for an opponent…" : props.friend ? "Waiting for " + props.friend.name + "…" : "Starting the match…") : !loaded.started ? "Shuffling the decks…" : "";
    useEffect(()=>{
        if(waiting){
            return;
        }
        const timer = window.setTimeout(()=>{setLoadingShown(false)}, LOADING_FADE);
        return ()=>{window.clearTimeout(timer)};
    }, [!waiting]);
    // Nothing else of the match shows over the loading screen
    const loading = (!!waiting || loadingShown) && !error && !result;

    return(
        <div className="match-page" data-mode={props.mode} ref={root}>
            <div className="match-scene" ref={mount} onPointerMove={inspect} onPointerDown={startAttack}
                 onTouchEnd={(e)=>{
                     // No click follows a tap on the board: it could land on a button that has just come up there
                     e.preventDefault();
                 }}
                 onPointerUp={(e)=>{
                     if(e.pointerType !== "mouse" && !aim){
                         inspect(e, true);
                     }
                     // The arrow can also be dragged and let go over the target
                     if(isAim(pick) && e.button === 0){
                         aimPick(e.clientX, e.clientY);
                     }
                 }}
                 onPointerLeave={(e)=>{
                     // A lifted finger leaves too: the card stays shown until the next tap
                     if(e.pointerType !== "mouse"){
                         return;
                     }
                     // Moving onto the Activate button keeps it, and the card shown on the left
                     if(!(e.relatedTarget instanceof Element && e.relatedTarget.closest(".match-activate"))){
                         setInspected(null);
                         setActivatable(null);
                     }
                 }}/>
            <div className="summon-stage" ref={stage}/>
            {inspected ? <div className="match-inspect" aria-live="polite"><CardView card={inspected} scale={0.75} negated={!!inspected.negated}/>{fieldNote(inspected) ? <p className="match-inspect-note">{fieldNote(inspected)}</p> : null}<AttributeNotes attributes={inspected.attribute} text={inspected.description}/></div> : null}
            {activatable && activatable.rect ? (
                <div className="match-activate-list" style={{left:activatable.rect.left + activatable.rect.width / 2, top:activatable.rect.top + activatable.rect.height / 2}}
                        onPointerDown={(e)=>{
                            // The button lies on the card: a finger can still drag the attack from there
                            if(e.pointerType !== "mouse" && e.button === 0 && canAttack(activatable.card)){
                                const attacker = activatable.card;
                                afterMove(e, (x, y)=>{
                                    if(turn.current && !pending.current && board.current){
                                        aimAttack(attacker, x, y);
                                    }
                                });
                            }
                        }}
                        onPointerLeave={(e)=>{
                            if(e.pointerType === "mouse" && !(e.relatedTarget instanceof Element && e.relatedTarget.closest(".match-scene, .match-activate-list"))){
                                setActivatable(null);
                                setInspected(null);
                            }
                        }}>
                    {/* With several Active skills, each button says what it does */}
                    {!activatable.card.isHidden && (activatable.card.actives || []).length > 1 ? activatable.card.actives.map((a, i) => (
                        <button key={i} className="match-activate several" disabled={!a.ready} onClick={()=>{activate(activatable.card, i)}}>
                            {a.text.replace(/^Active \([^)]*\): /, "")}
                        </button>
                    )) : <button className="match-activate" onClick={()=>{activate(activatable.card, 0)}}>Activate</button>}
                </div>
            ) : null}
            {aim ? (
                <svg className="match-aim" aria-hidden="true">
                    <defs>
                        <marker id="aim-head" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                            <path d="M 0 0 L 10 5 L 0 10 z" className={aim.valid ? "aim-valid" : ""}/>
                        </marker>
                    </defs>
                    <line x1={aim.from.x} y1={aim.from.y} x2={aim.to.x} y2={aim.to.y} className={aim.valid ? "aim-valid" : ""} markerEnd="url(#aim-head)"/>
                </svg>
            ) : null}
            {aimHint ? <div className="match-pick match-aim-hint" role="status">{aimHint}</div> : null}
            {placing ? (
                <div className="match-pick" role="status">
                    {placing.zones.length > 0
                        ? "Choose a zone " + (placing.side === "player" ? "on your field" : "on your opponent's field") + " for " + placing.card.name
                        : "No free zone for " + placing.card.name}
                    {/* An out of range slot makes the server skip the summon */}
                    {placing.zones.length <= 0 ? <button onClick={()=>{const done = placeDone.current; placeDone.current = null; setPlacing(null); connection.current.send("specialSummon", {selection:"back/99"}); if(done){done()}}}>OK</button> : null}
                </div>
            ) : null}
            {building ? (
                <div className="match-pick match-question" role="dialog" aria-label={"Play " + building.card.name}>
                    <span>{building.card.name}</span>
                    <button className="primary" onClick={()=>{chooseBuild("buildMachine")}}>Start building (pay {building.card.construction.price})</button>
                    <button onClick={()=>{chooseBuild("summonBack")}}>Play finished (pay {building.card.resources})</button>
                    <button onClick={()=>{chooseBuild("")}}>Cancel</button>
                </div>
            ) : null}
            {choosing ? (
                <ChoicePrompt card={choosing.card} question="Which effect?" long
                              choices={choosing.card.choices.map((c, i) => ({id:String(i), text:c.text, note:c.ready ? "" : "Can't be used now", disabled:!c.ready}))}
                              onAnswer={(id)=>{chooseEffect(Number(id))}} onCancel={()=>{chooseEffect(-1)}}/>
            ) : null}
            {spending ? (
                <div className="match-pick match-question" role="dialog" aria-label={"Play " + spending.card.name}>
                    <span>{spending.card.name}</span>
                    <button className="primary" disabled={player.current.resources < spending.card.minResources} onClick={()=>{chooseSpend(true)}}>Spend 1 Starlight counter (pay {spending.card.minResources})</button>
                    <button disabled={player.current.resources < spending.card.resources} onClick={()=>{chooseSpend(false)}}>Keep it (pay {spending.card.resources})</button>
                    <button onClick={()=>{chooseSpend(null)}}>Cancel</button>
                </div>
            ) : null}
            {opponentDecides && !result && !error ? <div className="match-pick match-aim-hint" role="status">Your opponent is deciding…</div> : null}
            {pick && pick.trap ? (
                <TrapPrompt key={pick.source} trap={pick.cards[0]} trigger={pick.trap.trigger} reason={pick.trap.reason}
                            onAnswer={(use)=>{answerPick({selection:use ? pick.cards[0].id : ""})}}/>
            ) : null}
            {pick && pick.confirm && !pick.trap ? (
                <div className="match-pick match-question" role="dialog" aria-label={pick.message}>
                    <span>{pick.message}</span>
                    <button className="primary" onClick={()=>{answerPick({selection:pick.cards[0].id})}}>Yes</button>
                    <button onClick={()=>{answerPick({selection:""})}}>No</button>
                </div>
            ) : null}
            {pick && pick.choices ? (
                <ChoicePrompt card={pick.cards[0]} question={pick.message} choices={pick.choices} onAnswer={(id)=>{answerPick({selection:id})}}/>
            ) : null}
            {pick && !pick.confirm && !pick.choices && pick.mode !== "list" ? (
                <div className={"match-pick" + (isAim(pick) ? " match-pick-aim" : "") + (pick.message.length > 50 ? " match-question" : "") + (pick.message.length > 130 ? " match-long" : "")} role="dialog" aria-label={pick.message}>
                    <span>{pick.message}</span>
                    {isAim(pick) ? null : <button className="primary" disabled={pick.picked.length < pick.min} onClick={confirmPick}>
                        Confirm ({pick.picked.length}/{pick.amount})
                    </button>}
                    {pick.cancel ? <button onClick={()=>{answerPick({selection:"", cancel:true})}}>Cancel</button> : null}
                </div>
            ) : null}
            {pick && !pick.confirm && !pick.choices && pick.mode === "list" ? (
                <CardPicker message={pick.message} cards={pick.cards} picked={pick.picked} amount={pick.amount} min={pick.min} onToggle={togglePick} onConfirm={confirmPick}/>
            ) : null}
            {graveyard ? (
                <GraveyardList title={graveyard === "player" ? "Your graveyard" : "Your opponent's graveyard"}
                               cards={((graveyard === "player" ? player.current : opponent.current) || {graveyard:[]} as PlayerState).graveyard}
                               onClose={()=>{setGraveyard(null)}}/>
            ) : null}
            {effect ? (
                <div key={effect.key} className="match-effect" role="status">
                    <span className="match-effect-label">Skill activated</span>
                    <CardView card={effect.card} scale={0.6}/>
                </div>
            ) : null}
            <Hand side="opponent" cards={hands.opponent} backImage={backs.opponent}/>
            <Hand side="player" cards={hands.player} backImage={backs.player} heldID={heldID} onCardPointerDown={startDrag}
                  pick={pick && pick.mode === "hand" ? {pickable:pick.cards.map(c => c.id), picked:pick.picked, onToggle:togglePick} : undefined}/>
            {/* Until the match is found, the loading screen has its own button to give up waiting */}
            {loading ? <MatchLoading status={waiting} leaving={!waiting} onCancel={loaded.match ? undefined : props.onLeave}/> : null}
            {error || result ? (
                <div className={result ? "match-status match-result" : "match-status"} role="status">
                    {result ? (
                        <div className="match-result-box panel">
                            <span className={"match-result-text " + result}>{result === "won" ? "Victory" : "Defeat"}</span>
                            {deckOut ? <span className="match-result-reason">{result === "won" ? "Your opponent's deck is empty." : "Your deck is empty."}</span> : null}
                            <button className="primary" onClick={props.onLeave}>Back to menu</button>
                        </div>
                    ) : <span className="error">{error}</span>}
                </div>
            ) : null}
            {myTurn !== null && !loading && !error && !result ? <div className="match-turn">{myTurn ? "Your turn" : "Opponent's turn"}</div> : null}
            {loaded.match && !loading ? <SkillLog entries={skillLog}/> : null}
            {!loading ? (
                <div className="match-corner">
                    <VolumeControl/>
                    <button onClick={surrender}>{loaded.match && !result && !error ? "Surrender" : "Leave"}</button>
                </div>
            ) : null}
        </div>
    )
}
