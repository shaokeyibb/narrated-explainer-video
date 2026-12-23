// Fractions describe the editorial safe rectangle, measured from the top-left.
const fs = require('node:fs');
const path = require('node:path');
const profiles = [
  {id:'16x9', w:3840, h:2160, safe:[.14,.06,.86,.94], crop:[4,3]},
  {id:'4x3', w:1600, h:1200, safe:[.05,.14,.95,.86], crop:[16,9]},
  {id:'3x4', w:1080, h:1440, safe:[.07,.14,.93,.86], crop:[1,1]},
  {id:'9x16', w:2160, h:3840, safe:[.07,.235,.86,.765], crop:[1,1]}
];
function safeRect(p) {
  const [l,t,r,b] = p.safe;
  return {x:Math.ceil(l*p.w), y:Math.ceil(t*p.h), w:Math.floor(r*p.w)-Math.ceil(l*p.w), h:Math.floor(b*p.h)-Math.ceil(t*p.h)};
}
function writeCovers(dir,createCanvas,design,paint) {
  const selected=design.profiles??profiles;
  if(!Array.isArray(selected)||!selected.length) throw Error('Choose at least one cover profile');
  const ids=new Set();
  for(const p of selected){
    const safe=p.safe, crop=p.crop;
    if(!/^[a-zA-Z0-9_-]+$/.test(p.id)||ids.has(p.id) ||
      !Number.isInteger(p.w)||!Number.isInteger(p.h)||p.w<=0||p.h<=0 ||
      !Array.isArray(safe)||safe.length!==4||!safe.every(Number.isFinite) ||
      !(0<=safe[0]&&safe[0]<safe[2]&&safe[2]<=1&&0<=safe[1]&&safe[1]<safe[3]&&safe[3]<=1) ||
      !Array.isArray(crop)||crop.length!==2||!crop.every(v=>Number.isFinite(v)&&v>0))
      throw Error('Invalid cover dimensions, crop or safe area: '+p.id);
    ids.add(p.id);
  }
  fs.mkdirSync(dir,{recursive:true});
  const sheet=createCanvas(250*selected.length,600), sc=sheet.getContext('2d');
  sc.fillStyle='#edece6';sc.fillRect(0,0,sheet.width,600);
  sc.font='20px sans-serif';sc.textAlign='center';sc.fillStyle='#292833';
  selected.forEach((p,i)=>{
    const card=createCanvas(p.w,p.h), ctx=card.getContext('2d');
    paint(ctx,p,design);
    const jpeg=design.format==='jpeg';
    fs.writeFileSync(path.join(dir,'cover-'+p.id+(jpeg?'.jpg':'.png')),
      jpeg?card.toBuffer('image/jpeg',93):card.toBuffer('image/png'));
    const cw=Math.min(p.w,p.h*p.crop[0]/p.crop[1]), ch=cw*p.crop[1]/p.crop[0];
    const cx=(p.w-cw)/2, cy=(p.h-ch)/2;
    const column=250*i+125;
    const thumb=Math.min(230/cw,175/ch);
    sc.save();
    sc.translate(column-cw*thumb/2,480-ch*thumb/2);
    sc.scale(thumb,thumb);
    sc.beginPath();sc.rect(0,0,cw,ch);sc.clip();
    sc.translate(-cx,-cy);paint(sc,p,design);sc.restore();
    const r=safeRect(p);
    const zoom=Math.min(230/p.w,300/p.h);
    sc.save();sc.translate(column-p.w*zoom/2,185-p.h*zoom/2);sc.scale(zoom,zoom);
    paint(sc,p,design);
    sc.strokeStyle='#0b8879';sc.lineWidth=1.2/zoom;sc.strokeRect(r.x,r.y,r.w,r.h);
    sc.strokeStyle='#b86620';sc.lineWidth=1/zoom;
    sc.setLineDash([4/zoom,3/zoom]);sc.strokeRect(cx+sc.lineWidth/2,cy+sc.lineWidth/2,cw-sc.lineWidth,ch-sc.lineWidth);
    sc.restore();
    sc.fillText(p.id.replace('x',':'),column,365);
    sc.fillText(p.crop.join(':'),column,592);
  });
  fs.writeFileSync(path.join(dir,'safe-area-preview.png'),sheet.toBuffer('image/png'));
}
// 手机列表对照：各变体配自己的标题，浅色和深色背景各一排。横图约 250、竖图 140、最小 100 px 宽。
function writeListPreview(dir,createCanvas,project,paint) {
  const all=project.coverProfiles??profiles, wide=all.filter(p=>p.w>p.h).sort((a,b)=>a.w/a.h-b.w/b.h), tall=all.filter(p=>p.w<=p.h).sort((a,b)=>b.w/b.h-a.w/a.h);
  const main=wide[0]??tall[0], mini=wide.at(-1)??main, side=wide.length?tall[0]:undefined, z=2;
  const mainH=250*main.h/main.w, sideH=side?140*side.h/side.w:0, miniH=100*mini.h/mini.w, row=mainH+112+Math.max(sideH,miniH);
  const c=createCanvas((30+280*project.covers.length)*z,row*2*z), g=c.getContext('2d');
  g.scale(z,z);g.textAlign='left';g.textBaseline='alphabetic';
  const thumb=(p,x,y,w,variant)=>{g.save();g.translate(x,y);g.scale(w/p.w,w/p.w);paint(g,p,{variant});g.restore();};
  [['#f1f2f3','#18191c','#6b7078'],['#17181a','#e7e9eb','#9aa0a8']].forEach(([bg,ink,muted],k)=>{
    const top=row*k;g.fillStyle=bg;g.fillRect(0,top,c.width,row);
    project.covers.forEach((v,i)=>{
      const x=30+280*i;
      g.font='700 13px "Film Sans", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';g.fillStyle=muted;
      g.fillText(v.id+(v.id===project.cover?' · 主推':''),x,top+24);
      thumb(main,x,top+34,250,v.id);
      g.font='500 15px "Film Sans", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';g.fillStyle=ink;
      const lines=[''];for(const ch of v.title){if(g.measureText(lines.at(-1)+ch).width>250)lines.push('');lines[lines.length-1]+=ch;}
      lines.slice(0,2).forEach((s,n)=>g.fillText(n===1&&lines.length>2?s.slice(0,-1)+'…':s,x,top+mainH+57+n*21));
      const y=top+mainH+96;
      if(side)thumb(side,x,y,140,v.id);
      thumb(mini,x+(side?150:0),y,100,v.id);
    });
  });
  fs.writeFileSync(path.join(dir,'list-preview.png'),c.toBuffer('image/png'));
}
function writeTitles(dir,{covers,cover}) {
  fs.writeFileSync(path.join(dir,'titles.txt'),covers.map(v=>
    v.id+(v.id===cover?'（主推）':'')+'  封面：'+v.lead+' / '+v.big.replace(/\n/g,' ')+'\n标题：'+v.title).join('\n\n')+'\n');
}
function stamp(seconds,precise=false) {
  const ms=Math.round(seconds*1000),s=precise?Math.floor(ms/1000):Math.round(ms/1000);
  const hours=Math.floor(s/3600);
  return (hours?hours+':':'')+String(Math.floor(s/60)%60).padStart(2,'0')+':'+String(s%60).padStart(2,'0')+(precise?'.'+String(ms%1000).padStart(3,'0'):'');
}
function writeCopy(dir,{description,chapters,duration,credits}) {
  if(!description?.trim() || !chapters?.length || chapters[0].start!==0 || !(duration>0)) throw Error('Provide a description and chapters starting at zero.');
  const ranges=[], times=[];
  for(let i=0;i<chapters.length;i++){
    const {start,title,summary}=chapters[i], end=chapters[i+1]?.start??duration;
    if(!title?.trim() || !summary?.trim() || !(end>start) || !Number.isFinite(end)) throw Error('Check title, summary and timing for chapter '+(i+1));
    ranges.push(stamp(start,true)+'–'+stamp(end,true)+'  '+title+'\n'+summary);
    times.push(stamp(start)+' '+title);
  }
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'chapters-detailed.txt'),ranges.join('\n\n')+'\n');
  const sections=[description.trim()];
  if(chapters.length>=3 && chapters.every((c,i)=>Math.round(chapters[i+1]?.start??duration)-Math.round(c.start)>=10 && (chapters[i+1]?.start??duration)-c.start>=10)) sections.push(times.join('\n'));
  if(credits?.trim()) sections.push(credits.trim());
  fs.writeFileSync(path.join(dir,'upload-description.txt'),sections.join('\n\n')+'\n');
}
module.exports={profiles,safeRect,writeCovers,writeListPreview,writeTitles,writeCopy};
