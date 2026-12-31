import {Look} from "../looks";
// What card-server sends during a match (src/core/game/card.ts, player.ts and socketConenction.ts)

// A card in play. The opponent's face-down cards (their hand, their face-down backline) come with
// only the id and isHidden set.
export interface GameCard{
    id:string;
    name:string;
    type:string;
    resources:number;
    // The least it can cost now: less than "resources" for a Blood Offering card with units to offer.
    // An older server doesn't send it.
    minResources?:number;
    // A Starlit card: one Starlight counter can be spent on it now, to pay minResources
    canSpendCounter?:boolean;
    description:string;
    header:string;
    attack:number;
    defense:number;
    health:number;
    maxHealth:number;
    attribute:string[];
    imagePath:string;
    isHidden:boolean;
    isAttack:boolean;
    activeLeft:number[];
    // Each Active skill's text, and whether it can be used now, and the counters on the card by name.
    // An older server doesn't send them.
    actives?:{text:string, ready:boolean}[];
    counters?:{[name:string]:number};
    summonSick:boolean;
    hero?:boolean;
    buffs:{name:string, source:string, [key:string]:any}[];
    // A Unique card whose effects are negated by an earlier copy on its field
    negated?:boolean;
    // A machine in the player's hand: its price as a building site, and the progress it then needs
    construction?:{price:number, need:number};
    // A building site on the field: how far it is
    site?:{progress:number, need:number};
    // A Challenge card that has to be attacked first this turn
    mustAttack?:boolean;
    // Spell and ability cards in the player's hand: whether playing it needs a target, the ids of the
    // field cards it can target now, and what to target ("Target an enemy Unit card")
    needsTarget?:boolean;
    targets?:string[];
    targetHint?:string;
    // The effects the player chooses from when playing it, and whether each can be used now
    choices?:{text:string, ready:boolean}[];
}

export interface PlayerState{
    deckAmount:number;
    resources:number;
    hand:GameCard[];
    frontline:GameCard[];
    backline:GameCard[];
    graveyard:GameCard[];
    // Banished cards, sacrificed ones too (the opponent's hidden). An older server doesn't send it.
    banish?:GameCard[];
    // The avatar and card back the player chose. An older server doesn't send it.
    look?:Look;
}

// Every game message carries "order", the server's count of actions; they arrive in that order
export interface StateMessage{
    player:PlayerState;
    opponent:PlayerState;
    order:number;
}

export interface StartGameMessage extends StateMessage{
    isTurn:boolean;
    // The pictures of the player's own cards, to load before the match shows
    pictures?:string[];
}

// isTurn: the card was drawn by this player (it is shown), or by the opponent (hidden)
export interface DrawCardMessage{
    card:GameCard;
    isTurn:boolean;
    order:number;
}

// Whether a card of the player's field can attack now: face up, a unit or structure with attack,
// that hasn't attacked (and isn't summon sick) this turn
export function canAttack(card:GameCard):boolean{
    return !!card && !card.isHidden && (card.type === "unit" || card.type === "structure") && !card.isAttack && card.attack > 0;
}

// A face-up card can use its Active skill while it has uses left this turn and wasn't just summoned
// and its cost can be paid (an older server doesn't tell that)
export function canUseActive(card:GameCard):boolean{
    return !!card && !card.isHidden && !card.summonSick && (card.actives ? card.actives.some(a => a.ready) : (card.activeLeft || [])[0] > 0);
}

// "2 Starlight counters", or "" without any
export function countersText(card:GameCard):string{
    return Object.entries((card && card.counters) || {}).map(([name, n]) => n + " " + name + (n === 1 ? " counter" : " counters")).join(", ");
}

// The turns a stunned card still can't attack or use Active skills (0: it isn't stunned)
export function stunTurns(card:GameCard):number{
    const stun = card && (card.buffs || []).find(b => b.name === "stun");
    return stun ? stun.turns : 0;
}

// Frozen: stunned in a block of ice
export function isFrozen(card:GameCard):boolean{
    return !!card && (card.buffs || []).some(b => b.name === "stun" && b.frozen);
}

// Blood Offering: playing the card, its owner may destroy some of their units to make it cost less
export const OFFERING = "blood offering";

// A card the opponent can see: their hidden cards have no name
export function isKnown(card:GameCard):boolean{
    return !!card && !!card.name;
}

// A skill asks the player to pick "amount" of these cards. "where" says where they are: myField,
// oppoField, field (both), hand, deck or graveyard. The answer is a cardSelect message.
// min: the fewest they must pick (all of "amount" when it isn't sent); required: ids of cards that
// stay picked; cancel: they may take back the card they played instead (cardSelect with cancel).
export interface SelectionMessage{
    selection:GameCard[];
    amount:number;
    message:string;
    min?:number;
    required?:string[];
    cancel?:boolean;
    where?:string;
    // The card whose skill it is. Older servers don't send it.
    source?:string;
    // A yes or no question: yes is picking its only card
    confirm?:boolean;
    // The question whether to activate a trap: the card that set it off, and what it did
    trap?:{trigger:GameCard, reason:string};
    // Choices for the skill of its only card, like how many cards to send: the answer is a choice's id
    choices?:{id:string, text:string, note:string}[];
    order:number;
}

// A skill dealt damage ("physical" or "magical") to these cards, each with the damage it took. The
// new health comes with the updateMessage after it.
export interface SkillDamageMessage{
    kind:string;
    // blocked: its Protection took the damage
    targets:{id:string, damage:number, blocked?:boolean}[];
    order:number;
    source?:EffectSource;
}

// The card whose skill it is; "mine": the player's
export interface EffectSource{
    id:string;
    name:string;
    type:string;
    class:string;
    faction:string;
    mine:boolean;
}

// A skill does something else to these cards, only for show: "heal", "protect", "buff", "debuff", "ready",
// "stun", "freeze", "negate", "counter", "destroy", "banish", "shapeshift" (into the card "to") or "raise" (it has
// just been summoned from the graveyard)
export interface SkillEffectMessage{
    kind:string;
    targets:string[];
    order:number;
    source?:EffectSource;
    to?:string;
}
