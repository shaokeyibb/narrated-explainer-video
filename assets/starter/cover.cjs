// 封面：每个变体一个钩子 = 一个大主体 + 一句短文案 + 可选主题标签，按画幅各自重排。
// 文案、配色和标题写在 project.js 的 covers。主体默认是代码画的闹钟；hero 填透明 PNG 路径即可换成人物或物品，
// focus 用原图像素框出头部（含发型、耳朵）。排版按 focus 放大，肩膀、翅膀、道具可以出画。
const fs=require('node:fs'), path=require('node:path');
const {createCanvas,loadImage}=require('@napi-rs/canvas');
const project=require('./project.js'), {profiles,safeRect}=require('./publishing.cjs');
const INK='#1d1430', RED='#e3172e', WHITE='#ffffff', PAPER='#fffdf8', YELLOW='#ffd23f';
const face='"Film Sans", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
const EDGE=40, stickers={}; // 贴纸描边的留白；合成好的主体
let marks=null; // 检查时收集关键文字的四角

function rect(g,x,y,w,h,r,fill,stroke,line) {
  g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=fill;g.fill();
  if(stroke){g.strokeStyle=stroke;g.lineWidth=line;g.stroke();}
}
function em(g,s) {g.font='900 200px '+face;return g.measureText(s).width/200;}
function text(g,s,x,y,size,fill,stroke,line) {
  g.font='900 '+size+'px '+face;g.textAlign='left';g.textBaseline='alphabetic';g.lineJoin='round';
  if(stroke){g.strokeStyle=stroke;g.lineWidth=line;g.strokeText(s,x,y);}
  g.fillStyle=fill;g.fillText(s,x,y);
  if(!marks)return;
  const m=g.measureText(s),t=g.getTransform();
  const at=(u,v)=>{
    const px=x-m.actualBoundingBoxLeft+u*(m.actualBoundingBoxLeft+m.actualBoundingBoxRight);
    const py=y-m.actualBoundingBoxAscent+v*(m.actualBoundingBoxAscent+m.actualBoundingBoxDescent);
    return [t.a*px+t.c*py+t.e,t.b*px+t.d*py+t.f];
  };
  marks.push({s,at});
}
// 手绘笔触：沿曲线铺圆，由粗到细
function stroke(g,x0,y0,x1,y1,w,color) {
  g.fillStyle=color;
  for(let i=0;i<=400;i++){
    const u=i/400;g.beginPath();
    g.arc(x0+(x1-x0)*u,y0+(y1-y0)*u-Math.sin(u*Math.PI)*w*.3,w*(1-.45*u)/2,0,7);g.fill();
  }
}
function rays(g,W,H,cx,cy,color) {
  g.fillStyle=color;const R=Math.hypot(W,H),n=13;
  for(let i=0;i<n;i++){
    const a=i/n*2*Math.PI+.12,b=a+Math.PI/n;
    g.beginPath();g.moveTo(cx,cy);g.lineTo(cx+R*Math.cos(a),cy+R*Math.sin(a));g.lineTo(cx+R*Math.cos(b),cy+R*Math.sin(b));g.fill();
  }
}
// 示例主体。mood 只改眼睛和嘴：shock 惊讶、blank 放空、puzzle 疑惑。视线朝左看向文案。
function clock(mood) {
  const c=createCanvas(1500,1500),g=c.getContext('2d'),R=590;
  const oval=(x,y,rx,ry,color,rot=0)=>{g.beginPath();g.ellipse(x,y,rx,ry,rot,0,2*Math.PI);g.fillStyle=color;g.fill();};
  const path=(points,w,color)=>{g.beginPath();points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.lineWidth=w;g.lineCap=g.lineJoin='round';g.strokeStyle=color;g.stroke();};
  g.translate(750,840);
  for(const s of [-1,1]){path([[s*330,470],[s*440,620]],78,INK);oval(s*390,-520,215,160,'#4a2f63',s*.68);oval(s*372,-545,150,92,'#8d63ad',s*.68);}
  oval(0,0,R,R,INK);oval(0,0,R-26,R-26,'#775293');oval(0,0,R-104,R-104,INK);oval(0,0,R-124,R-124,PAPER);
  g.beginPath();g.moveTo(0,0);g.arc(0,0,R-124,-Math.PI/2,Math.PI*.36);g.fillStyle='#ffb3ac';g.fill();
  for(let i=0;i<12;i++){g.save();g.rotate(i*Math.PI/6);rect(g,-9,-(R-148),18,i%3?34:62,9,INK);g.restore();}
  const blank=mood==='blank',puzzle=mood==='puzzle';
  for(const s of [-1,1]){
    const x=s*178,y=-62,ry=blank?92:puzzle&&s>0?98:138;
    oval(x,y,122,ry+16,INK);oval(x,y,104,ry,WHITE);
    oval(x-(blank?0:36),y+(blank?8:4),blank?46:puzzle?50:40,blank?46:puzzle?56:48,INK);
    if(!blank)oval(x-52,y-16,13,15,WHITE);
    path(blank?[[x-122,y-92],[x+122,y-92]]:puzzle?[[x-100,y-(s<0?200:150)],[x+90,y-(s<0?224:128)]]:[[x-84,y-202-s*8],[x+84,y-202+s*8]],30,INK);
  }
  for(const s of [-1,1])oval(s*330,96,62,34,'rgba(227,23,46,.26)');
  if(blank)path([[-86,196],[86,196]],28,INK);
  else if(puzzle)path([[-92,206],[-44,176],[4,206],[52,176],[92,198]],26,INK);
  else {oval(-10,216,86,118,INK);oval(-10,250,56,66,RED);}
  return c;
}
// 描边一次合成并存成位图。逐次重画几十层大图会占用大量内存。
async function sticker(source,focus) {
  const probe=source.getContext('2d').getImageData(0,0,source.width,source.height).data;
  let l=source.width,t=source.height,r=0,b=0;
  for(let y=0;y<source.height;y++)for(let x=0;x<source.width;x++)if(probe[(y*source.width+x)*4+3]>8){
    if(x<l)l=x;if(x>r)r=x;if(y<t)t=y;if(y>b)b=y;
  }
  if(r<=l||b<=t)throw Error('Cover hero is empty');
  const w=r-l+1,h=b-t+1,trim=createCanvas(w,h),out=createCanvas(w+EDGE*2,h+EDGE*2),g=out.getContext('2d');
  trim.getContext('2d').drawImage(source,-l,-t);
  const k=w/1200;
  for(const [color,radius] of [[INK,25*k],[WHITE,18*k]]){
    const flat=createCanvas(w,h),q=flat.getContext('2d');
    q.drawImage(trim,0,0);q.globalCompositeOperation='source-in';q.fillStyle=color;q.fillRect(0,0,w,h);
    const image=await loadImage(flat.toBuffer('image/png'));
    for(let i=0;i<96;i++)g.drawImage(image,EDGE+radius*Math.cos(i*Math.PI/48),EDGE+radius*Math.sin(i*Math.PI/48));
  }
  g.drawImage(trim,EDGE,EDGE);
  const [fx,fy,fw,fh]=focus??[l,t,w,h];
  return {image:await loadImage(out.toBuffer('image/png')),x:fx-l+EDGE,y:fy-t+EDGE,w:fw,h:fh};
}
async function load() {
  for(const v of project.covers){
    if(stickers[v.id])continue;
    let source=clock(v.mood);
    if(v.hero){
      const image=await loadImage(fs.readFileSync(path.resolve(__dirname,v.hero)));
      source=createCanvas(image.width,image.height);source.getContext('2d').drawImage(image,0,0);
    }
    stickers[v.id]=await sticker(source,v.focus);
  }
}
// 横图左文右图，竖图上文下图
function regions(p) {
  const s=safeRect(p),wide=p.w>p.h*1.1,heroW=wide?Math.min(p.w*.5,p.h*.82):p.w*.8;
  return wide?{s,wide,heroW,copy:{x:s.x,y:s.y,w:p.w-heroW-p.w*.015-s.x,h:s.h},area:{x:p.w-heroW,y:p.h*.05,h:p.h*.95}}
    :{s,wide,heroW,copy:{x:s.x,y:s.y,w:s.w,h:s.h*.55},area:{x:p.w*.1,y:s.y+s.h*.55+p.h*.03,h:p.h*.97-s.y-s.h*.55}};
}
function drawHero(g,p,v) {
  const {heroW,area}=regions(p),art=stickers[v.id];
  // 有 focus 时头部完整露出、身体出画；没有时按整幅主体排，底部最多裁掉约一成
  const z=Math.min(heroW*.99/art.w,area.h*(v.focus?.94:1.15)/art.h),h=art.image.height*z;
  let y=area.y+(v.focus?0:Math.max(0,(area.h-art.h*z)/2))-art.y*z;
  if(v.hero)y=Math.max(y,p.h-h+EDGE*z*2); // 裁平的底边不能悬空
  g.drawImage(art.image,area.x+heroW/2-(art.x+art.w/2)*z,y,art.image.width*z,h);
  return art.w*z/p.w;
}
const chosen=design=>project.covers.find(v=>v.id===(design.variant??project.cover));
function paint(g,p,design={}) {
  const v=chosen(design),{s,wide,heroW,copy,area}=regions(p);
  g.save();g.beginPath();g.rect(0,0,p.w,p.h);g.clip();
  g.fillStyle=v.bg;g.fillRect(0,0,p.w,p.h);
  rays(g,p.w,p.h,area.x+heroW/2,wide?p.h*.5:p.h*.72,v.ray);
  const tag=wide&&project.coverTag?Math.min(p.h*.074,copy.w*.8/(em(g,project.coverTag)+.9)):0;
  if(tag)copy.h-=tag*1.9;
  // 文案按最宽一行撑满，字越少越大
  const tilt=-.045,big=v.big.split('\n'),fit=copy.w*.93;
  let leadSize=Math.min(fit*(v.layout==='badge'?.88:.96)/em(g,v.lead),copy.h*.34);
  let bigSize=Math.min(fit/Math.max(...big.map(x=>em(g,x))),copy.h*.58/big.length);
  const height=()=>leadSize*(v.layout==='badge'?1.36:1)+bigSize*(.2+1.06*big.length+(v.layout==='badge'?0:.36));
  const shrink=Math.min(1,copy.h*.93/height());leadSize*=shrink;bigSize*=shrink;
  const gap=bigSize*.2,lineH=bigSize*1.06,leadH=leadSize*(v.layout==='badge'?1.36:1),total=height();
  g.save();g.translate(copy.x+copy.w/2,copy.y+copy.h/2);g.rotate(tilt);
  const x0=-fit/2,y0=-total/2,unit=p.h*(wide?1:.75)/1080;
  if(v.layout==='badge'){
    const w=em(g,v.lead)*leadSize+leadSize*.56;
    rect(g,x0+12*unit,y0+14*unit,w,leadH,leadSize*.14,'rgba(29,20,48,.3)');
    rect(g,x0,y0,w,leadH,leadSize*.14,YELLOW,INK,10*unit);
    text(g,v.lead,x0+leadSize*.28,y0+leadSize*1.05,leadSize,INK);
  } else {
    const pad=copy.w*.05,h=wide?p.h:total+pad*2+area.h*.24;
    rect(g,x0-pad+20*unit,y0-pad+24*unit,fit+pad*2,h,22*unit,'rgba(29,20,48,.28)');
    rect(g,x0-pad,y0-pad,fit+pad*2,h,22*unit,PAPER,INK,9*unit);
    text(g,v.lead,-em(g,v.lead)*leadSize/2,y0+leadSize*.9,leadSize,INK);
  }
  big.forEach((line,i)=>{
    const w=em(g,line)*bigSize,x=v.layout==='badge'?x0:-w/2,y=y0+leadH+gap+lineH*i+bigSize*.88;
    if(v.layout==='badge')text(g,line,x,y,bigSize,WHITE,INK,bigSize*.18);
    else text(g,line,x,y,bigSize,RED);
  });
  if(v.layout!=='badge'){
    const y=y0+leadH+gap+lineH*big.length+bigSize*.1;
    stroke(g,-fit*.42,y+bigSize*.06,fit*.42,y,bigSize*.12,RED);stroke(g,-fit*.32,y+bigSize*.22,fit*.36,y+bigSize*.17,bigSize*.1,RED);
  }
  g.restore();
  drawHero(g,p,v);
  if(tag){
    const w=(em(g,project.coverTag)+.9)*tag;
    g.save();g.translate(copy.x,s.y+s.h-tag*1.62);g.rotate(-.02);
    rect(g,0,0,w,tag*1.56,tag*.3,INK,WHITE,8*unit);text(g,project.coverTag,tag*.45,tag*1.15,tag,YELLOW);g.restore();
  }
  g.restore();
}
// 返回需要人工处理的问题：文案太长、文字出安全框、主体盖住文字、脸太小
function check() {
  const found=[],ids=new Set();
  for(const v of project.covers){
    if(!/^[a-zA-Z0-9_-]+$/.test(v.id)||ids.has(v.id)||!v.lead?.trim()||!v.big?.trim()||!v.title?.trim())throw Error('Each cover needs a unique id, lead, big and title: '+v.id);
    ids.add(v.id);
    const length=[...(v.lead+v.big).replace(/\s/g,'')].reduce((n,c)=>n+(c.charCodeAt(0)<256?.5:1),0);
    if(length>10)found.push(v.id+': 主文案约 '+length+' 个字宽，超过 10 个，缩到列表里会偏小');
    if(v.hero&&!v.focus)found.push(v.id+': hero 没有 focus，按整幅图缩放，脸可能偏小');
    for(const p of project.coverProfiles??profiles){
      const box=safeRect(p),k=480/Math.max(p.w,p.h),mask=createCanvas(Math.ceil(p.w*k),Math.ceil(p.h*k)),m=mask.getContext('2d');
      m.scale(k,k);const share=drawHero(m,p,v),alpha=m.getImageData(0,0,mask.width,mask.height).data;
      marks=[];paint(createCanvas(8,8).getContext('2d'),p,{variant:v.id});const words=marks;marks=null;
      for(const {s,at} of words){
        if([[0,0],[1,0],[0,1],[1,1]].map(c=>at(...c)).some(([x,y])=>x<box.x-1||y<box.y-1||x>box.x+box.w+1||y>box.y+box.h+1))
          found.push(v.id+' '+p.id+': 文字超出安全框 → '+s);
        let covered=0;
        for(let i=0;i<=40;i++)for(let j=0;j<=12;j++){
          const [x,y]=at(i/40,j/12).map(n=>Math.floor(n*k));
          if(x>=0&&y>=0&&x<mask.width&&y<mask.height&&alpha[(y*mask.width+x)*4+3]>128)covered++;
        }
        // 主题标签画在主体上层，不会被盖住
        if(s!==project.coverTag&&covered>5)found.push(v.id+' '+p.id+': 主体盖住文字 → '+s);
      }
      if(share<.3)found.push(v.id+' '+p.id+': 主体只占画宽 '+Math.round(share*100)+'%，低于三分之一左右');
    }
  }
  if(!ids.has(project.cover))throw Error('project.cover does not match any cover id: '+project.cover);
  return found;
}
module.exports={load,paint,check};
