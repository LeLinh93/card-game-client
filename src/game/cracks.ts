// The same numbers every time
export function numbers(seed:number){
    return ()=>{
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    };
}

// Cracks of light run out from the middle: each one a jagged line with branches
export function cracks(color:string, bright:string):HTMLCanvasElement{
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1024;
    const g = canvas.getContext("2d");
    const n = numbers(4242);
    const lines:{points:number[][], width:number}[] = [];
    const grow = (x:number, y:number, angle:number, length:number, width:number)=>{
        const points = [[x, y]];
        for(let gone = 0; gone < length;){
            const step = 14 + n() * 30;
            gone += step;
            const bend = angle + (n() - 0.5) * 1.1;
            x += Math.cos(bend) * step;
            y += Math.sin(bend) * step;
            points.push([x, y]);
            if(width > 2.5 && n() < 0.28){
                grow(x, y, angle + (n() < 0.5 ? -1 : 1) * (0.5 + n() * 0.5), (length - gone) * (0.3 + n() * 0.4), width * 0.5);
            }
        }
        lines.push({points, width});
    };
    for(let i = 0; i < 11; i++){
        const angle = (i + n() * 0.7) / 11 * Math.PI * 2;
        grow(512 + Math.cos(angle) * 60, 512 + Math.sin(angle) * 60, angle, 190 + n() * 200, 6 + n() * 4);
    }
    g.lineJoin = g.lineCap = "round";
    const stroke = (style:string, part:number, blur:number)=>{
        g.strokeStyle = style;
        g.shadowColor = color;
        g.shadowBlur = blur;
        // Thinner towards the end
        lines.forEach(({points, width})=>{
            for(let i = 1; i < points.length; i++){
                g.lineWidth = Math.max(0.6, width * part * (1 - i / points.length));
                g.beginPath();
                g.moveTo(points[i - 1][0], points[i - 1][1]);
                g.lineTo(points[i][0], points[i][1]);
                g.stroke();
            }
        });
    };
    stroke(color, 1.5, 26);
    stroke(bright, 0.6, 6);
    return canvas;
}

// The shockwave: a soft bright ring, drawn once and then grown
export function shockwave(deep:string, light:string):HTMLCanvasElement{
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    const g = canvas.getContext("2d");
    const glow = g.createRadialGradient(256, 256, 0, 256, 256, 256);
    [[0, 0], [0.5, 0], [0.66, 0.16], [0.72, 0.1], [0.85, 0.9], [0.9, 0.75], [1, 0]].forEach(([at, alpha])=>{
        glow.addColorStop(at, (alpha > 0.5 ? light : deep) + Math.round(alpha * 255).toString(16).padStart(2, "0"));
    });
    g.fillStyle = glow;
    g.fillRect(0, 0, 512, 512);
    return canvas;
}
