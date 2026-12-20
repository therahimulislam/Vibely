import {densities} from '../../src/wallpapers/catalog.js';

export const side = 2048;
const wrap = n => (n+side)%side;
export function copies({x,y,r}) {
    const shifts = v=>[0,...(v<=r?[side]:v+r>=side?[-side]:[])];
    return shifts(x).flatMap(dx=>shifts(y).map(dy=>[x+dx,y+dy]));
}
export function distance(a,b) {
    const delta = n=>Math.min(Math.abs(n),side-Math.abs(n));
    const dx = delta(a.x-b.x), dy = delta(a.y-b.y);
    return dx*dx+dy*dy;
}

// Best-candidate sampling on a torus. The 128px cells include all possible
// collisions in a 3x3 neighbourhood, including across the corners.
export function place(collection,tiers,density) {
    let state = collection.seed;
    const rand = ()=> (state=Math.imul(state,1664525)+1013904223>>>0)/4294967296;
    const sector = n=>Math.floor(wrap(n)/128);
    const buckets = Array.from({length:256},()=>[]);
    const bucket = (x,y)=>buckets[sector(x)+16*sector(y)];
    const result = [];
    const volume = densities[density]*(collection.id==='japanese-zen'?.8:collection.id==='quiet-luxury'?.85:1);
    for (const [level,[count,min,max,width]] of [[223,62,100,2.45],[317,26,50,2],[646,6,19,1.65]].entries()) {
        const library = tiers[level];
        const bag = [];
        for (let i=0;i<Math.round(count*volume);i++) {
            if (!bag.length) {
                bag.push(...library);
                for (let j=bag.length-1;j>0;j--) {
                    const k=Math.floor(rand()*(j+1));
                    [bag[j],bag[k]]=[bag[k],bag[j]];
                }
            }
            const name = bag.pop();
            let r = (min+(max-min)*rand())/2;
            const rotation = /leaf|comet|star|fern|sprig|petal|wave|twist|spark|orbit|map|key|pencil|ring/i.test(name)?80:level===2?45:14;
            const turn = Math.round((rand()*2-1)*rotation);
            let best,score=-Infinity;
            for (let attempt=0;attempt<12 || (!best && attempt<2400);attempt++) {
                // In dense editions fit a smaller motif into the remaining gap.
                if (attempt===200 || attempt===800) r=Math.max(min/2,r*.82);
                const x=Math.floor(rand()*side), y=Math.floor(rand()*side);
                let gap=140;
                for (let u=-128;u<=128;u+=128) for (let v=-128;v<=128;v+=128) {
                    for (const p of bucket(x+u,y+v)) {
                        const d=Math.sqrt(distance({x,y},p));
                        gap=Math.min(gap,d-r-p.r,(name===p.name ? d-2.5*(p.r+r):Infinity));
                    }
                }
                if (gap>score && gap>=[8,6,4][level]) {
                    score=gap;
                    best={name,level,x,y,r,turn,width};
                }
            }
            if (!best) throw Error('Placement failed for '+name);
            bucket(best.x,best.y).push(best);
            result.push(best);
        }
    }
    // Bring the canoe and bike into the phone crop without disturbing neighbours.
    if (collection.id==='vibely-signature' && density==='classic') {
        return result.map(p=>({...p,x:wrap(p.x-1450),y:wrap(p.y-420)}));
    }
    return result;
}

// Source illustrations use a 64-unit drawing space. Normalize each to its
// measured radial extent, allowing 2px for the stroke and antialiasing.
export function svg(points,art,radii,background='none',ink='#ffffff',offset=[0,0]) {
    const names=[...new Set(points.map(p=>p.name))];
    const defs=names.map(n=>'<g id="'+n+'">'+art[n]+'</g>').join('\n');
    const uses=points.map(p=>{
        const scale=(p.r-1.7)/radii[p.name];
        return copies({...p,x:wrap(p.x+offset[0]),y:wrap(p.y+offset[1])}).map(([x,y])=>
            `<use xlink:href="#${p.name}" transform="translate(${x} ${y}) rotate(${p.turn}) scale(${scale.toFixed(5)}) translate(-32 -32)" stroke-width="${(p.width/scale).toFixed(3)}"/>`
        ).join('');
    }).join('\n');
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="2048" height="2048" viewBox="0 0 2048 2048" fill="none" stroke-linecap="round" stroke-linejoin="round">
<defs>${defs}</defs>
<rect width="2048" height="2048" fill="${background}"/>
<g stroke="${ink}">${uses}</g></svg>`;
}
