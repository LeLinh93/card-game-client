// The gold crown of a hero, on the card's top banner beside the cost: the same shape as on the board
export function HeroCrown(){
    return(
        <svg className="card-crown" viewBox="12 14 104 96" role="img" aria-label="Hero">
            <g fill="#f5c94f" stroke="#1a1208" strokeWidth="5" strokeLinejoin="round">
                <path d="M26 86 L22 42 L44 64 L64 32 L84 64 L106 42 L102 86 Z"/>
                <rect x="26" y="92" width="76" height="14"/>
                <circle cx="22" cy="38" r="8"/>
                <circle cx="64" cy="26" r="8"/>
                <circle cx="106" cy="38" r="8"/>
            </g>
        </svg>
    )
}
