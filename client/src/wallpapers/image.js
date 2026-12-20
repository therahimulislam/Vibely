// The server independently decodes and re-encodes every saved image.
export async function checkPhoto(file) {
    if (!file || !file.size || file.size>8*1024*1024) throw Error('Choose an image up to 8 MB.');
    const head=new Uint8Array(await file.slice(0,16).arrayBuffer());
    const magic=(bytes,start=0)=>bytes.every((n,i)=>head[i+start]===n);
    const type=magic([255,216,255])?'image/jpeg':magic([137,80,78,71,13,10,26,10])?'image/png':
        magic([82,73,70,70]) && magic([87,69,66,80],8)?'image/webp':'';
    if (!type || type!==file.type) throw Error('Choose a JPEG, PNG or WebP photo.');
    const img=new Image();
    const url=URL.createObjectURL(file);
    try {
        img.src=url;
        await img.decode();
        const {naturalWidth:w,naturalHeight:h}=img;
        if (Math.min(w,h)<64 || Math.max(w,h)>10000 || w*h>32000000)
            throw Error('Choose an image with sides of 64–10,000 pixels, up to 32 megapixels.');
    } catch(error) {
        throw error.name==='EncodingError'?Error('This photo couldn’t be read. Choose another one.'):error;
    } finally { URL.revokeObjectURL(url); }
}
