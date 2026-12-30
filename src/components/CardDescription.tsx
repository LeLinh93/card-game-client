import {useLayoutEffect, useRef} from "react";

// The smallest the text gets, in px of the 400px wide template
const MIN_SIZE = 11;

// The server puts the attribute line and each skill on its own line. Each one becomes a block,
// so CSS can space them apart while a skill that wraps keeps its lines together.
// A text too long for its room (less with "stats", the box under it) gets a smaller font, just enough to fit.
// It is measured again once the card font has loaded.
export function CardDescription(props:{text:string, stats?:boolean}){
    const ref = useRef<HTMLSpanElement>(null);
    const lines = (props.text || "").split("\n").filter(l => l.trim() !== "");
    useLayoutEffect(()=>{
        const el = ref.current;
        if(!el){
            return;
        }
        const fits = () => el.scrollHeight <= el.clientHeight + 1;
        const fit = ()=>{
            el.style.fontSize = "";
            if(el.clientHeight <= 0 || fits()){
                return;
            }
            // The biggest size that fits, in half pixels
            let low = MIN_SIZE * 2, high = Math.floor(parseFloat(getComputedStyle(el).fontSize) * 2);
            while(low < high){
                const middle = Math.ceil((low + high) / 2);
                el.style.fontSize = middle / 2 + "px";
                if(fits()){
                    low = middle;
                }
                else{
                    high = middle - 1;
                }
            }
            el.style.fontSize = low / 2 + "px";
        };
        fit();
        let current = true;
        document.fonts.ready.then(()=>{
            if(current){
                fit();
            }
        });
        return ()=>{current = false};
    }, [props.text, props.stats]);
    return(
        <span ref={ref} className={"card-description" + (props.stats ? " with-stats" : "")}>
            {lines.map((l, i) => <span key={i} className="card-description-line">{l}</span>)}
        </span>
    )
}
