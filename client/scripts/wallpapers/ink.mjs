// Original 64-unit pen drawings. All colour and optical weights are inherited
// from the print plate. Use absolute coordinates for the first move of each path.
export const path = d=>'<path d="'+d+'"/>';
export const circle = (x,y,r)=>`<circle cx="${x}" cy="${y}" r="${r}"/>`;
export const oval = (x,y,rx,ry)=>`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`;
export const box = (x,y,w,h,r=3)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;
export const repeat = (n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
export const radial = (n,part,x=32,y=32)=>repeat(n,i=>`<g transform="rotate(${i*360/n} ${x} ${y})">${part}</g>`);
export const at = (x,y,s,content,turn=0)=>`<g transform="translate(${x} ${y}) scale(${s}) rotate(${turn} 32 32)">${content}</g>`;
export const mirror = part=>part+'<g transform="translate(64 0) scale(-1 1)">'+part+'</g>';
export const light = {
    spark:path('M29 4Q33 27 54 32Q33 33 30 58Q26 35 7 33Q27 29 29 4Z')+circle(52,12,2)+circle(9,47,1),
    whisper:path('M12 26Q24 32 12 38M25 18Q44 32 25 46M38 9Q64 32 38 55'),
    pair:circle(8,37,4)+path('M12 36C28 36 31 8 51 26')+circle(55,29,4),
    heart:path('M31 55C26 49-6 27 10 13Q21 4 31 20C43-5 77 17 46 43Z'),
    sprout:path('M32 57Q33 31 14 20M30 39Q4 36 5 11Q33 11 30 39ZM32 45Q29 16 58 15Q56 40 32 45Z'),
    star:path('M33 4L40 24L59 25L44 38L48 56L31 46L14 55L19 36L5 23L25 23Z'),
    wave:path('M3 31Q12 19 22 31T41 31T60 31M13 42Q22 49 32 40T52 42'),
    twigs:path('M8 52Q34 44 52 8M24 45L12 28M37 32L32 14M38 32L55 33M25 45L44 50'),
    flight:path('M6 26Q20 20 30 39Q36 18 57 21M41 43Q47 42 49 48Q52 41 59 42'),
    bud:oval(32,23,12,16)+path('M32 39Q33 52 20 57M32 37L17 28M35 36L47 28'),
    loop:'<path stroke-dasharray="3 7" d="M3 46C43 63 46 4 25 23S45 51 61 12"/>',
    petal:path('M12 53Q0 21 51 10Q54 47 12 53ZM12 53L37 27'),
    note:path('M19 46V16L51 9V40M20 24L51 17')+oval(12,48,7,5)+oval(44,42,7,5),
    flare:path('M31 6V57M11 14L52 50M53 15L10 49M5 32H59'),
    pebble:oval(32,39,25,11)+oval(31,21,16,7),
};
export const dust = {
    fleck:circle(32,32,19), dot:path('M31 32h2'),
    dash:path('M10 45L54 19'), arc:path('M7 42Q32 13 57 37'),
    cross:path('M32 5V59M7 31H57'), dew:path('M32 5Q2 49 31 54Q60 54 32 5Z'),
    twins:circle(13,36,3)+circle(49,26,4), glint:path('M31 4Q35 30 59 32Q34 34 31 60Q29 33 5 32Q29 29 31 4Z'),
};
