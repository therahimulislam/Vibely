import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {art,tiers} from './plates.mjs';
import {place,svg,distance,side} from './pattern.mjs';
import {collections,palettes,densities,version} from '../../src/wallpapers/catalog.js';
const sharp = createRequire(new URL('../../../server/package.json',import.meta.url))('sharp');
const flags = process.argv.slice(2);
const print = flags.includes('--export');
const check = flags.includes('--check');
const out='client/public/wallpapers/v'+version;
const proofs='build/wallpaper-proofs';
const webp={lossless:true,effort:4};
await mkdir(out,{recursive:true});
await mkdir(proofs,{recursive:true});
const radii={};
for (const [name,content] of Object.entries(art)) {
    const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-16 -16 96 96" width="384" height="384" stroke="white" fill="none" stroke-width=".35">${content}</svg>`;
    const alpha=await sharp(Buffer.from(source)).extractChannel(3).raw().toBuffer();
    let radius = 0;
    alpha.forEach((a,i)=>{ if (a) radius=Math.max(radius,Math.hypot(i%384-192,Math.floor(i/384)-192)/4); });
    assert(radius>0 && radius<47,name);
    radii[name]=radius;
}
console.log(Object.keys(art).length+' drawings including details');
const raster = source=>sharp(Buffer.from(source));
const visual = async (points,bg,stroke)=>raster(svg(points,art,radii,bg,stroke)).png().toBuffer();
const used=new Set();
const studies=[];
for (const collection of collections) {
    const {id,recommended}=collection;
    if (flags.includes('--signature') && id!=='vibely-signature') continue;
    const layers=tiers(id);
    layers.flat().forEach(n=>used.add(n));
    const prefix=proofs+'/'+id;
    for (const density of Object.keys(densities)) {
        const points=place(collection,layers,density);
        const clear=svg(points,art,radii);
        const mask=await raster(clear).webp(webp).toBuffer();
        const file=out+'/'+id+'-'+density+'.webp';
        if (check) {
            const saved=await readFile(file);
            assert((await sharp(saved).extractChannel(3).raw().toBuffer()).equals(await sharp(mask).extractChannel(3).raw().toBuffer()),file+' needs rebuilding');
            for (const [i,a] of points.entries()) for(let j=0;j<i;j++) {
                const b=points[j];
                assert(distance(a,b)>(a.r+b.r)**2,'Collision: '+a.name+' '+b.name);
            }
        } else await writeFile(file,mask);
        if (density!=='classic') continue;
        console.log(id,layers[0].length,'primary drawings,',points.length,'placements,',Math.round(mask.length/1024),'KiB');
        const thumb=await sharp(mask).extract({left:672,top:672,width:704,height:704}).resize(512).webp(webp).toBuffer();
        const thumbFile=out+'/'+id+'-thumb.webp';
        if (check) {
            const saved=await readFile(thumbFile);
            assert((await sharp(saved).extractChannel(3).raw().toBuffer()).equals(await sharp(thumb).extractChannel(3).raw().toBuffer()),thumbFile+' needs rebuilding');
        } else await writeFile(thumbFile,thumb);
        const selected=palettes.find(p=>p.id===recommended);
        const colored=await visual(points,selected.background,selected.pattern);
        if (print) {
            await writeFile(prefix+'.svg',svg(points,art,radii,selected.background,selected.pattern));
            await writeFile(prefix+'-clear.svg',clear);
            await raster(clear).png().toFile(prefix+'-clear.png');
            await writeFile(prefix+'.png',colored);
            await sharp(colored).extract({left:672,top:672,width:704,height:704}).resize(512).webp(webp).toFile(prefix+'-preview.webp');
            for (const width of [1024,2048]) await sharp(colored).resize(width).webp(webp).toFile(prefix+'-'+width+'.webp');
        }
        if (id==='vibely-signature' && !check) for (const preset of palettes.slice(0,6)) {
            const page = await visual(points,preset.background,preset.pattern);
            await sharp(page).extract({left:0,top:0,width:800,height:960}).resize(450).toFile(proofs+'/'+preset.id+'.png');
        }
        if (check) {
            // Render an independently wrapped master and compare to cyclic shifts of the original.
            const original=await sharp(mask).extractChannel(3).raw().toBuffer();
            for (const [x,y] of [[1024,0],[0,1024],[1024,1024]]) {
                const shifted=await raster(svg(points,art,radii,'none','#fff',[x,y])).extractChannel(3).raw().toBuffer();
                let error=0;
                for (let i=0;i<original.length;i++) error+=Math.abs(shifted[i]-original[i^(y*side+x)]);
                assert(error/original.length<.08,id+' offset '+x+','+y+' differs by '+error/original.length);
            }
            for(const n of [3,5]) {
                const tile=await sharp(colored).resize(n===3?512:256).png().toBuffer();
                const size=n*(n===3?512:256);
                await sharp({create:{width:size,height:size,channels:3,background:selected.background}})
                    .composite([{input:tile,tile:true}]).toFile(prefix+'-'+n+'x'+n+'.png');
            }
        }
        const study=await sharp(await visual(points,'#f5f6ed','#39695d')).extract({left:0,top:0,width:690,height:690}).resize(470).png().toBuffer();
        await writeFile(prefix+'-study.png',study);
        const index=studies.length;
        studies.push({input:await sharp(study).resize(340).png().toBuffer(),left:index%4*344,top:Math.floor(index/4)*344});
    }
}
if (studies.length===collections.length) {
    await sharp({create:{width:1372,height:1372,channels:3,background:'#fff'}})
        .composite(studies).toFile(proofs+'/collection-sheet.png');
}
console.log(used.size,'drawings used');
