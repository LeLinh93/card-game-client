import "./TurnDevice.css";

// The game is made for a wide screen, and a web page can't turn a phone or tablet itself: held upright, it asks for it
export function TurnDevice(){
    return(
        <div className="turn-device" role="alert">
            <span className="turn-device-icon" aria-hidden="true"/>
            <p>Turn your device sideways to play</p>
        </div>
    )
}
