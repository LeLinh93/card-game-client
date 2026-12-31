// A silent looping video goes on when the player comes back from another app (Safari stops it then), and starts
// with the first tap where the browser wouldn't start it alone (an iPad saving battery). Returns what ends that.
export function keepPlaying(video:HTMLVideoElement):()=>void{
    const go = ()=>{
        if(video.paused && !document.hidden){
            video.play().catch(()=>{});
        }
    };
    document.addEventListener("visibilitychange", go);
    window.addEventListener("pointerup", go, true);
    return ()=>{
        document.removeEventListener("visibilitychange", go);
        window.removeEventListener("pointerup", go, true);
    };
}
