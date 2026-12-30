import {io, Socket} from "socket.io-client";
import {endpoint} from "../api";
import type {Mode} from "../screens/Home";

// The state of a draft, from card-server's draft.ts: the cards are ids of the card list
export interface DraftState{
    phase:"pick" | "wild" | "build" | "ready";
    turn:number;
    turns:number;
    // How many cards to pick now
    picks:number;
    offer:string[];
    marked:string[];
    // Every card picked so far
    pool:string[];
    deck:string[];
    backline:string[];
    secondsLeft:number;
    opponent:{name:string, phase:string, turn:number, away:boolean};
}

// The match's socket.io connection to card-server: log in with the token, ask for a match, then send
// and receive the game messages. One connection per match; closing it ends a bot match on the server.
export class Connection{
    private socket:Socket;
    private gameID:string = null;

    constructor(){
        this.socket = io(endpoint, {autoConnect:false, transports:["websocket", "polling"]});
    }

    on(event:string, listener:(data:any)=>void){
        this.socket.on(event, listener);
    }

    // Connects and logs in; resolves once the server accepted the token
    login(token:string):Promise<void>{
        return new Promise((resolve, reject)=>{
            this.socket.once("login", (msg)=>{
                msg && msg.status === "success" ? resolve() : reject(new Error("Your login has run out. Please log in again."));
            });
            this.socket.once("connect_error", ()=>{reject(new Error("Couldn't reach the game server."))});
            this.socket.once("connect", ()=>{this.socket.emit("login", {token})});
            this.socket.connect();
        });
    }

    // Asks for a match; resolves with the game id once the server made one (gameReady). A friend
    // match is with the friend whose invite was accepted (friendID); it starts once they ask too.
    findMatch(mode:Mode, friendID:string = null):Promise<string>{
        return new Promise((resolve, reject)=>{
            this.socket.once("gameReady", (msg)=>{
                this.gameID = msg.status;
                resolve(this.gameID);
            });
            this.socket.once("queueInvalid", (msg)=>{reject(new Error(msg.status))});
            if(mode === "bot"){
                this.socket.emit("botMatch", {});
            }
            else if(mode === "free"){
                this.socket.emit("rankQueue", {});
            }
            else{
                this.socket.emit("friendMatch", {friend:friendID});
            }
        });
    }

    // Drafts a deck first, against anyone or the friend whose invite was accepted. "onState" gets every
    // change; resolves once both decks are ready and the server made the match. After a lost connection it
    // logs in again and goes back to the draft.
    draft(token:string, friendID:string, onState:(state:DraftState)=>void, onAway:(away:boolean)=>void):Promise<void>{
        return new Promise((resolve, reject)=>{
            let drafting = false, first = true;
            const ask = ()=>{
                if(drafting){
                    this.socket.emit("draftRejoin");
                }
                else if(friendID){
                    this.socket.emit("friendMatch", {friend:friendID});
                }
                else{
                    this.socket.emit("draftQueue");
                }
            };
            this.socket.on("draftState", (state:DraftState)=>{
                drafting = true;
                onState(state);
            });
            this.socket.once("draftEnded", (msg)=>{reject(new Error(msg.message))});
            this.socket.once("queueInvalid", (msg)=>{reject(new Error(msg.status))});
            this.socket.once("gameReady", (msg)=>{
                this.gameID = msg.status;
                ["connect", "disconnect", "login", "connect_error", "draftState"].forEach(e => this.socket.off(e));
                resolve();
            });
            this.socket.on("disconnect", ()=>{onAway(true)});
            this.socket.on("connect_error", ()=>{
                if(first){
                    reject(new Error("Couldn't reach the game server."));
                }
            });
            this.socket.on("connect", ()=>{this.socket.emit("login", {token})});
            this.socket.on("login", (msg)=>{
                if(!msg || msg.status !== "success"){
                    return reject(new Error("Your login has run out. Please log in again."));
                }
                first = false;
                onAway(false);
                ask();
            });
            this.socket.connect();
        });
    }

    // The cards marked so far (or the deck as built so far): the server keeps them if the time runs out
    draftMark(answer:{turn:number, cards:string[]} | {deck:string[], backline:string[]}){
        this.socket.emit("draftMark", answer);
    }

    draftPick(turn:number, cards:string[]){
        this.socket.emit("draftPick", {turn, cards});
    }

    draftDeck(deck:string[], backline:string[]){
        this.socket.emit("draftDeck", {deck, backline});
    }

    draftLeave(){
        this.socket.emit("draftLeave");
    }

    // A game action, e.g. {type:"clientReady"} or {type:"endTurn"}
    send(type:string, data:Record<string, any> = {}){
        this.socket.emit("gameMesssage", {gameid:this.gameID, type, ...data});
    }

    close(){
        this.socket.removeAllListeners();
        this.socket.disconnect();
    }
}
