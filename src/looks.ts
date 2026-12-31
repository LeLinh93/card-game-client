// The avatars and card backs a player can choose, by the names the server saves (card-server's
// game/look.ts). A card back comes in two shapes: the card's own, for hands and decks, and a square
// one for the cards on the board.
export interface Look{
    avatar:string;
    cardBack:string;
}

export const AVATARS:{id:string, name:string}[] = [
    {id:"robin", name:"Robin"},
    {id:"sauran", name:"Sauran"},
    {id:"reinhardt", name:"Reinhardt"},
];

export const CARD_BACKS:{id:string, name:string}[] = [
    {id:"dragon", name:"Dungeon Dragon"},
    {id:"meria", name:"Sun of Meria"},
    {id:"aetheria", name:"Eagle of Aetheria"},
    {id:"blutstein", name:"Blutstein Ruby"},
    {id:"stonehelm", name:"Stonehelm Forge"},
    {id:"medives", name:"Medives Star"},
    {id:"nythar", name:"Nythar Antlers"},
];

// What a player without a choice gets (an older server doesn't send any)
export const DEFAULT_LOOK:Look = {avatar:"robin", cardBack:"dragon"};

const PICTURES = import.meta.glob("./img/looks/*.webp", {eager:true, query:"?url", import:"default"}) as Record<string, string>;
const picture = (name:string, other:string) => PICTURES["./img/looks/" + name + ".webp"] || PICTURES["./img/looks/" + other + ".webp"];

export const avatarImage = (id:string) => picture("avatar_" + id, "avatar_" + DEFAULT_LOOK.avatar);
// The avatar without its background, for a ring it stands out of
export const avatarCutout = (id:string) => picture("cutout_" + id, "cutout_" + DEFAULT_LOOK.avatar);
export const backImage = (id:string) => picture("back_" + id, "back_" + DEFAULT_LOOK.cardBack);
export const squareBackImage = (id:string) => picture("backsq_" + id, "backsq_" + DEFAULT_LOOK.cardBack);
