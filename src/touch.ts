// Whether the player last used a finger (or a pencil) rather than a mouse. An iPad can have both, so it is
// asked at each tap instead of once for the device.
let finger = false;
if(typeof window !== "undefined"){
    window.addEventListener("pointerdown", (e)=>{finger = e.pointerType !== "mouse"}, true);
}

export function byFinger():boolean{
    return finger;
}

// The device's main pointer is a finger: for the hints on screen
export const FINGER_DEVICE:boolean = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

// How far a finger moves, in px, before it drags a card instead of tapping it
export const DRAG_START = 10;

// How long a finger rests on a card, in ms, to see it big
export const HOLD = 400;
