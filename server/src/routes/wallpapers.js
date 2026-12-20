const router = require('express').Router();
const multer = require('multer');
const sharp = require('sharp');
const rateLimit = require('express-rate-limit');
const Wallpaper = require('../models/Wallpaper');
const Chat = require('../models/Chat');

const collections = new Set(('vibely-signature cosmic-dreams botanical-journal little-things midnight-club love-letters '+
    'japanese-zen wanderlust retro-nostalgia geometric-studio dreamscape quiet-luxury weekend-escape golden-hour evergreen after-hours').split(' '));
const palettes = new Set(('morning-mist midnight-forest warm-ivory obsidian-black graphite-grey midnight-navy royal-aubergine '+
    'burgundy-wine forest-emerald muted-sage dusty-lavender rose-quartz vintage-cream warm-sandstone arctic-blue mocha-brown terracotta pearl-white').split(' '));
const uuid = value=>typeof value==='string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(value);
const hex = value=>typeof value==='string' && /^#[a-f\d]{6}$/i.test(value);
const between = (n,min,max)=>Number.isInteger(n) && n>=min && n<=max;
const invalid = ()=>{ throw Object.assign(Error('Invalid wallpaper'),{status:400}); };

function clean(value) {
    const {type,imageId,blur,dimming,zoom,x,y,collectionId,paletteId,background,pattern,intensity,scale,density} = value || {};
    if (type==='image') {
        if (!uuid(imageId) || !between(blur,0,24) || !between(dimming,0,90) || !between(zoom,100,300)
            || !between(x,0,100) || !between(y,0,100)) invalid();
        return {type,imageId,blur,dimming,zoom,x,y};
    }
    if (!['pattern','solid'].includes(type) || !collections.has(collectionId) ||
        !['airy','classic','rich'].includes(density) || !between(intensity,0,150) || !between(scale,60,180)) invalid();
    const item = {type,collectionId,paletteId,density,intensity,scale};
    if (paletteId==='custom' && hex(background) && hex(pattern)) return {...item,background,pattern};
    if (!palettes.has(paletteId)) invalid();
    return item;
}

function summary(row) {
    return {version:1,revision:row?.revision || 0,global:row?.global || {},chats:row?.chats || {},favorites:row?.favorites || []};
}

function imageIds(book) {
    return new Set([...book.favorites,...Object.values(book.global),...Object.values(book.chats).flatMap(Object.values)]
        .filter(item=>item.type==='image').map(item=>item.imageId));
}
router.use((req,res,next)=>{res.set('Cache-Control','private, no-store');next();});
router.get('/',async (req,res,next)=>{
    try { res.json(summary(await Wallpaper.findById(req.userId).lean())); }
    catch(error) { next(error); }
});
router.get('/photo/:id',async (req,res,next)=>{
    try {
        if (!uuid(req.params.id)) return res.sendStatus(404);
        const row = await Wallpaper.findOne({_id:req.userId,'photos.id':req.params.id},{'photos.$':1});
        if (!row?.photos?.[0]) return res.sendStatus(404);
        res.type('image/webp').send(row.photos[0].data);
    } catch(error) { next(error); }
});

const MiB = 1024*1024;
const upload = multer({storage:multer.memoryStorage(),limits:{fileSize:8*MiB,files:2,fields:1,fieldSize:32768}});
async function photo(file) {
    try {
        const input = sharp(file.buffer,{limitInputPixels:32000000,failOn:'warning'});
        const {width,height,format,pages} = await input.metadata();
        if (!['jpeg','png','webp'].includes(format) || file.mimetype!=='image/'+format || pages>1 ||
            width<64 || height<64 || width>10000 || height>10000) invalid();
        // Decode and re-encode only pixels. Strip EXIF (including GPS) and trailing data.
        const data = await input.rotate().resize(2400,2400,{fit:'inside',withoutEnlargement:true}).webp({quality:87}).toBuffer();
        return {id:file.fieldname,data};
    } catch { invalid(); }
}

router.put('/',rateLimit({windowMs:60000,max:30,keyGenerator:req=>String(req.userId)}),upload.any(),async (req,res,next)=>{
    const stale = ()=>res.status(409).json({error:'Wallpaper settings changed on another device. Reload before applying.'});
    try {
        let input;
        try { input=JSON.parse(req.body.settings); } catch { invalid(); }
        if (input?.version!==1 || !Number.isSafeInteger(input.revision) || !input.changes ||
            typeof input.changes!=='object' || Array.isArray(input.changes)) invalid();
        const {chatId,changes,revision}=input;
        if (chatId!=null && (typeof chatId!=='string' || !/^[a-f\d]{24}$/.test(chatId) ||
            !await Chat.exists({_id:chatId,participants:req.userId}))) return res.sendStatus(403);
        const current=await Wallpaper.findById(req.userId).lean();
        if ((current?.revision || 0)!==revision) return stale();
        const book=summary(current);
        const previous=imageIds(book);
        if (input.favorites!==undefined) {
            if (!Array.isArray(input.favorites) || input.favorites.length>32) invalid();
            book.favorites=input.favorites.map(clean);
        }
        const pair = chatId ? (book.chats[chatId] ||= {}) : book.global;
        for (const [mode,value] of Object.entries(changes)) {
            if (!['light','dark'].includes(mode)) invalid();
            if (value===null) delete pair[mode];
            else pair[mode]=clean(value);
        }
        if (chatId && !Object.keys(pair).length) delete book.chats[chatId];
        if (Object.keys(book.chats).length>1000) return res.status(400).json({error:'Reset a chat wallpaper before adding another.'});
        const needed=imageIds(book);
        const edits={global:book.global,chats:book.chats,favorites:book.favorites,revision:revision+1};
        // Pure style edits don't load or rewrite any stored image bytes.
        if (needed.size!==previous.size || [...needed].some(id=>!previous.has(id))) {
            const stored=previous.size && needed.size ?
                await Wallpaper.findOne({_id:req.userId,revision}).select('+photos') : null;
            if (previous.size && needed.size && !stored) return stale();
            const photos=(stored?.photos || []).filter(p=>needed.delete(p.id));
            for (const file of req.files || []) {
                if (!needed.delete(file.fieldname)) invalid();
                photos.push(await photo(file));
            }
            if (needed.size) invalid();
            if (photos.reduce((n,p)=>n+p.data.length,0)>10*MiB)
                return res.status(413).json({error:'Your wallpaper photos exceed 10 MB. Remove a photo or choose a smaller file.'});
            edits.photos=photos;
        } else if (req.files?.length) {
            invalid();
        }
        const result=await Wallpaper.findOneAndUpdate({_id:req.userId,revision},
            {$set:edits},
            {new:true,upsert:revision===0}).lean();
        if (!result) return stale();
        res.json(summary(result));
    } catch(error) {
        if (error.code===11000) return stale();
        if (error.status===400) return res.status(400).json({error:'Check your colors or choose a valid JPEG, PNG or WebP image.'});
        next(error);
    }
});
module.exports=router;
