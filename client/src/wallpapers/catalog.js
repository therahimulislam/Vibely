// Keep the picker metadata independent of the print masters and illustration sources.
export const version = 1;
export const collections = [
    ['vibely-signature','Little Moments','Vibely Originals','Canoes, coffee and days together','morning-mist',718],
    ['cosmic-dreams','Cosmic Dreams','Abstract','An atlas of little orbits','midnight-navy',113],
    ['botanical-journal','Botanical Journal','Nature','Wildflowers and field notes','muted-sage',392],
    ['little-things','Little Things','Lifestyle','Favourite things around the house','vintage-cream',412],
    ['midnight-club','Midnight Club','Dark','A record spinning under the stars','obsidian-black',597],
    ['love-letters','Love Letters','Romantic','Pressed roses and sealed notes','rose-quartz',686],
    ['japanese-zen','Japanese Zen','Minimal','Koi, clouds and cherry blossoms','pearl-white',772],
    ['wanderlust','Wanderlust','Adventure','Maps, sails and open skies','arctic-blue',803],
    ['retro-nostalgia','Retro Nostalgia','Lifestyle','Mixtapes and arcade nights','terracotta',941],
    ['geometric-studio','Geometric Studio','Abstract','Nested arches and playful knots','graphite-grey',1083],
    ['dreamscape','Dreamscape','Abstract','A little magic above the clouds','dusty-lavender',1117],
    ['quiet-luxury','Quiet Luxury','Minimal','Delicate shells and filigree','warm-ivory',1276],
    ['weekend-escape','Weekend Escape','Adventure','Lake days and campfires','forest-emerald',1331],
    ['golden-hour','Golden Hour','Nature','The slow road home at sunset','warm-sandstone',1492],
    ['evergreen','Evergreen','Nature','Old pines and hidden streams','midnight-forest',1582],
    ['after-hours','After Hours','Dark','One more chapter by lamplight','royal-aubergine',1609],
].map(([id,name,category,description,recommended,seed],index)=>({
    id,name,category,description,recommended,seed,original:index===0 || index>=12,
}));

export const palettes = [
    ['Morning Mist','EEF4EC','D2DFD3'], ['Midnight Forest','0D1F1B','1D332C'],
    ['Warm Ivory','FFFCF3','E9E2D2'], ['Obsidian Black','101113','25272B'],
    ['Graphite Grey','23262B','373B42'], ['Midnight Navy','101B2D','24354D'],
    ['Royal Aubergine','24182F','3D2B49'], ['Burgundy Wine','301820','4B2B35'],
    ['Forest Emerald','102A24','234239'], ['Muted Sage','DCE5D8','BBCDB8'],
    ['Dusty Lavender','E8E2EF','D0C5DF'], ['Rose Quartz','F3E2E6','DFC3CB'],
    ['Vintage Cream','F7EEDB','E4D5B9'], ['Warm Sandstone','EBDDCB','D5C0A7'],
    ['Arctic Blue','E0EDF5','C0D8E7'], ['Mocha Brown','382A25','514039'],
    ['Terracotta','EBD1C3','D4AD9B'], ['Pearl White','F8F8F6','E2E3DF'],
].map(([name,bg,line])=>({name,id:name.toLowerCase().replaceAll(' ','-'),background:'#'+bg,
    pattern:'#'+line,theme:parseInt(bg.slice(0,2),16)>128?'light':'dark'}));

export const densities = {airy:.7,classic:1,rich:1.25};
export const ranges = {intensity:[0,150,100],scale:[60,180,100],blur:[0,24,0],dimming:[0,90,20],
    zoom:[100,300,100],x:[0,100,50],y:[0,100,50]};
export const hex = value=>typeof value==='string' && /^#[\da-f]{6}$/i.test(value);
export const asset = (id,variant)=>'/wallpapers/v'+version+'/'+id+'-'+variant+'.webp';
export const palette = id=>palettes.find(p=>p.id===id);
export const collection = id=>collections.find(c=>c.id===id);
export const defaults = mode=>({type:'pattern',collectionId:'vibely-signature',
    paletteId:mode==='dark'?'midnight-forest':'morning-mist',density:'classic',intensity:100,scale:100});
export const empty = ()=>({version,revision:0,global:{},chats:{},favorites:[]});
export function resolve(data,mode,chatId) {
    return data.chats[chatId]?.[mode] || data.global[mode] || defaults(mode);
}
export function colors(item) {
    const base = palette(item.paletteId) || item;
    const mix = [1,3,5].map(i=>{
        const a = parseInt(base.background.slice(i,i+2),16);
        const b = parseInt(base.pattern.slice(i,i+2),16);
        return Math.max(0,Math.min(255,Math.round(a+(b-a)*item.intensity/100)));
    });
    return {background:base.background, ink:'rgb('+mix.join(',')+')'};
}
export function valid(item) {
    if (!item || typeof item!=='object') return false;
    const inRange = key=>Number.isInteger(item[key]) && item[key]>=ranges[key][0] && item[key]<=ranges[key][1];
    if (item.type==='image') return typeof item.imageId==='string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(item.imageId)
        && ['blur','dimming','zoom','x','y'].every(inRange);
    return ['solid','pattern'].includes(item.type) && !!collection(item.collectionId) &&
        typeof item.density==='string' && Object.hasOwn(densities,item.density) && inRange('scale') && inRange('intensity') &&
        (!!palette(item.paletteId) || (item.paletteId==='custom' && hex(item.background) && hex(item.pattern)));
}
export function validBook(book) {
    const record=value=>!!value && typeof value==='object' && !Array.isArray(value);
    return book?.version===version && Number.isSafeInteger(book.revision) && book.revision>=0 &&
        record(book.chats) && Object.keys(book.chats).length<=1000 && Object.keys(book.chats).every(id=>/^[a-f\d]{24}$/.test(id)) &&
        Array.isArray(book.favorites) && book.favorites.length<=32 && book.favorites.every(valid) &&
        [book.global,...Object.values(book.chats)].every(pair=>record(pair) &&
            Object.entries(pair).every(([mode,value])=>['light','dark'].includes(mode) && valid(value)));
}
