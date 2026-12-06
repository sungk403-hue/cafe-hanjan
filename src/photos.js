function canvasBlob(canvas,quality){return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('사진을 변환할 수 없습니다.')),'image/jpeg',quality));}
async function decode(blob){const url=URL.createObjectURL(blob);try{const img=new Image();img.src=url;await img.decode();img._objectURL=url;return img;}catch(e){URL.revokeObjectURL(url);throw e;}}
export async function processPhoto(file){
if(file.size>60*1024*1024)throw new Error('사진은 한 장에 60MB 이하로 선택해 주세요.');
let img;
try{img=await decode(file);}catch(e){
const header=new TextDecoder().decode(await file.slice(0,40).arrayBuffer());
if(!/hei[cf]|heic|heif|mif1|msf1|avif/i.test(file.type+' '+file.name+' '+header))throw new Error('읽을 수 없는 사진입니다. 다른 사진을 선택해 주세요.');
const {heicTo}=await import('heic-to');
try{img=await decode(await heicTo({blob:file,type:'image/jpeg',quality:0.92}));}catch{throw new Error('HEIC 변환에 실패했습니다. 사진 앱에서 JPEG로 내보낸 뒤 다시 선택해 주세요.');}
}
// Modern Safari/Chromium Image decoding applies EXIF orientation before drawing.
async function resize(max,quality){const ratio=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*ratio));c.height=Math.max(1,Math.round(img.naturalHeight*ratio));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);return canvasBlob(c,quality);}
try{return {id:crypto.randomUUID(),image:await resize(1600,0.8),thumbnail:await resize(400,0.72)};}finally{img.removeAttribute('src');URL.revokeObjectURL(img._objectURL);}
}
export async function makeThumbnail(blob){const img=await decode(blob);const ratio=Math.min(1,400/Math.max(img.naturalWidth,img.naturalHeight));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*ratio));c.height=Math.max(1,Math.round(img.naturalHeight*ratio));c.getContext('2d').drawImage(img,0,0,c.width,c.height);try{return await canvasBlob(c,0.72);}finally{img.removeAttribute('src');URL.revokeObjectURL(img._objectURL);}}
