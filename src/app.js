(function(){
"use strict";

/* ================= 工具 ================= */
function clamp(v,a,b){ return v<a?a:(v>b?b:v); }
function easeOut(t){ return 1-Math.pow(1-t,3); }
function roundRect(g,x,y,w,h,r){
  g.beginPath();
  g.moveTo(x+r,y);
  g.arcTo(x+w,y,x+w,y+h,r);
  g.arcTo(x+w,y+h,x,y+h,r);
  g.arcTo(x,y+h,x,y,r);
  g.arcTo(x,y,x+w,y,r);
  g.closePath();
}
function coverDraw(g,img,x,y,w,h){
  var iw=img.width||img.videoWidth, ih=img.height||img.videoHeight;
  if(!iw||!ih) return;
  var s=Math.max(w/iw,h/ih), dw=iw*s, dh=ih*s;
  g.drawImage(img,x+(w-dw)/2,y+(h-dh)/2,dw,dh);
}

/* ================= 文本状态 ================= */
var DEF_WISH='愿这棵小树，替我把祝福送到你身边。';
var st={to:'',msg:DEF_WISH};
var toLine=document.getElementById('toLine');
var wishLine=document.getElementById('wishLine');
var toastEl=document.getElementById('toast');
var toastTimer=0;
function toast(text,ms){
  toastEl.textContent=text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(function(){toastEl.classList.remove('show');},ms||1800);
}
function loadState(){
  var to=null,m=null;
  try{var q=new URLSearchParams(location.search);to=q.get('to');m=q.get('m');}catch(e){}
  try{
    var mt=document.querySelector('meta[name="xmas-to"]');
    var mm=document.querySelector('meta[name="xmas-msg"]');
    var mtv=mt?(mt.getAttribute('content')||''):'';
    var mmv=mm?(mm.getAttribute('content')||''):'';
    if(to===null&&mtv) to=mtv;
    if(m===null&&mmv) m=mmv;
  }catch(e){}
  try{
    if(to===null) to=localStorage.getItem('xmas_to');
    if(m===null) m=localStorage.getItem('xmas_msg');
  }catch(e){}
  st.to=(to||'').slice(0,16);
  st.msg=(m||'').slice(0,60)||DEF_WISH;
}
function renderText(){
  toLine.textContent=st.to?'— to '+st.to+' —':'';
  wishLine.textContent=st.msg;
}
function saveState(){
  try{localStorage.setItem('xmas_to',st.to);localStorage.setItem('xmas_msg',st.msg);}catch(e){}
  var parts=[];
  if(st.to) parts.push('to='+encodeURIComponent(st.to));
  if(st.msg&&st.msg!==DEF_WISH) parts.push('m='+encodeURIComponent(st.msg));
  var base=location.href.split('#')[0].split('?')[0];
  try{history.replaceState(null,'',base+(parts.length?('?'+parts.join('&')):''));}catch(e){}
}

/* ================= 画布 ================= */
var cv=document.getElementById('c');
var ctx=cv.getContext('2d',{alpha:false});
var gc=document.createElement('canvas');
var gctx=gc.getContext('2d');
var GLOW=!!gctx;
var GS=3;
var W=1,H=1,DPR=1,S=1,cx=0,cy=0,groundY=0,bg=null;
var TH=2.7,TR=1.0,F=3.0,CAM=4.0;
var rot=0,vel=0,T=0,prog=0,burstStart=-99;
/* 视角：pitch 仰角 / ZOOM 推拉 / dragUntil 拖拽后暂停自转的时间戳 */
var pitch=0,pitchT=0,cp=1,sp=0,ZOOM=1,zoomT=1,dragUntil=0;

/* ================= 卡片 ================= */
var CARD=256,PAD=9,RAD=13;
var ICON_LIST=[iconStar,iconSnow,iconGift,iconBell,iconTree];

function iconStar(g,R){
  g.beginPath();
  for(var i=0;i<10;i++){
    var a=-Math.PI/2+i*Math.PI/5, rr=(i%2)?R*0.42:R;
    var x=Math.cos(a)*rr,y=Math.sin(a)*rr;
    i?g.lineTo(x,y):g.moveTo(x,y);
  }
  g.closePath();g.fill();
}
function iconSnow(g,R){
  for(var i=0;i<6;i++){
    g.save();g.rotate(i*Math.PI/3);
    g.beginPath();g.moveTo(0,0);g.lineTo(0,-R);g.stroke();
    g.beginPath();g.moveTo(0,-R*0.62);g.lineTo(R*0.24,-R*0.86);g.stroke();
    g.beginPath();g.moveTo(0,-R*0.62);g.lineTo(-R*0.24,-R*0.86);g.stroke();
    g.restore();
  }
}
function iconGift(g,R){
  var w=R*1.55,h=R*1.35;
  g.strokeRect(-w/2,-h/2,w,h);
  g.beginPath();g.moveTo(-w/2,-h*0.12);g.lineTo(w/2,-h*0.12);g.stroke();
  g.beginPath();g.moveTo(0,-h/2);g.lineTo(0,h/2);g.stroke();
  g.beginPath();g.moveTo(-w*0.12,-h/2);g.bezierCurveTo(-w*0.72,-h*1.1,-w*0.06,-h*0.78,0,-h/2);g.stroke();
  g.beginPath();g.moveTo(w*0.12,-h/2);g.bezierCurveTo(w*0.72,-h*1.1,w*0.06,-h*0.78,0,-h/2);g.stroke();
}
function iconBell(g,R){
  g.beginPath();
  g.arc(0,-R*0.12,R*0.6,Math.PI,0);
  g.lineTo(R*0.7,R*0.44);
  g.lineTo(-R*0.7,R*0.44);
  g.closePath();g.stroke();
  g.beginPath();g.arc(0,R*0.6,R*0.15,0,6.283);g.fill();
}
function iconTree(g,R){
  g.beginPath();
  g.moveTo(0,-R);g.lineTo(R*0.72,R*0.28);g.lineTo(R*0.34,R*0.28);
  g.lineTo(R*0.86,R*0.82);g.lineTo(-R*0.86,R*0.82);g.lineTo(-R*0.34,R*0.28);
  g.lineTo(-R*0.72,R*0.28);g.closePath();g.stroke();
  g.beginPath();g.moveTo(0,R*0.82);g.lineTo(0,R*0.98);g.stroke();
}
var PALETTES=[
  ['#1d3b31','#0b2233'],['#3a1c26','#120a1e'],['#1b2a4a','#0a1626'],
  ['#2c2416','#12100c'],['#123334','#071a1f'],['#33203a','#120a18']
];

function makeCard(img,seed){
  /* 照片金属圆环徽章：细环 + 环外暖金光晕 + 5段金属渐变 + 内外描边 + 左上高光弧 */
  var c=document.createElement('canvas');
  c.width=c.height=CARD;
  var g=c.getContext('2d');
  var R=CARD/2;
  var ringW=R*0.14;                 /* 环宽≈外径7%（细环，别挤照片） */
  var photoR=R-ringW;               /* 照片半径，占满圆 86% 以上 */

  /* 环外暖金弥散光晕（半透明柔和高光，不刺眼） */
  var halo=g.createRadialGradient(R,R,R-ringW*0.2,R,R,R*1.12);
  halo.addColorStop(0,'rgba(255,214,140,0.16)');
  halo.addColorStop(0.5,'rgba(255,200,110,0.05)');
  halo.addColorStop(1,'rgba(255,180,70,0)');
  g.fillStyle=halo;
  g.beginPath();g.arc(R,R,R*1.12,0,6.283185307);g.fill();

  /* 金属圆环主体：5 段金属渐变（剪到环带内） */
  g.save();
  g.beginPath();g.arc(R,R,R,0,6.283185307);
  g.arc(R,R,photoR,0,6.283185307,true);
  g.clip();
  var metal=g.createLinearGradient(R-R,R-R,R+R,R+R);
  metal.addColorStop(0,'#f2d9a6');
  metal.addColorStop(0.24,'#d0a257');
  metal.addColorStop(0.5,'#8a5f2c');
  metal.addColorStop(0.76,'#e4bd7e');
  metal.addColorStop(1,'#9c6c31');
  g.fillStyle=metal;
  g.fillRect(0,0,CARD,CARD);
  /* 环中部柔和高光流光带（半透明） */
  var sheen=g.createRadialGradient(R,R,photoR,R,R,R);
  sheen.addColorStop(0,'rgba(255,240,200,0.10)');
  sheen.addColorStop(0.55,'rgba(255,244,215,0.26)');
  sheen.addColorStop(1,'rgba(255,230,185,0.08)');
  g.fillStyle=sheen;
  g.fillRect(0,0,CARD,CARD);
  g.restore();

  /* 内/外描边高光金线 */
  g.lineWidth=1.6;
  g.strokeStyle='rgba(255,236,190,0.60)';
  g.beginPath();g.arc(R,R,R-0.8,0,6.283185307);g.stroke();
  g.lineWidth=1.2;
  g.strokeStyle='rgba(255,228,175,0.40)';
  g.beginPath();g.arc(R,R,photoR+1.5,0,6.283185307);g.stroke();

  /* 左上高光弧 */
  g.lineWidth=2.6;
  g.lineCap='round';
  g.strokeStyle='rgba(255,244,214,0.55)';
  g.beginPath();g.arc(R,R,R-3.5,-2.38,-1.72);g.stroke();

  /* 照片：居中裁方（cover）后圆形裁剪 */
  g.save();
  g.beginPath();g.arc(R,R,photoR,0,6.283185307);g.clip();
  if(img){
    var iw=img.width||img.videoWidth, ih=img.height||img.videoHeight;
    if(iw&&ih){
      var side=Math.min(iw,ih);
      g.drawImage(img,(iw-side)/2,(ih-side)/2,side,side,
        R-photoR,R-photoR,photoR*2,photoR*2);
    }
  }else{
    var pal=PALETTES[seed%PALETTES.length];
    var lg=g.createLinearGradient(R-photoR,R-photoR,R+photoR,R+photoR);
    lg.addColorStop(0,pal[0]);lg.addColorStop(1,pal[1]);
    g.fillStyle=lg;g.fillRect(R-photoR,R-photoR,photoR*2,photoR*2);
    var rg=g.createRadialGradient(R,R,0,R,R,photoR);
    rg.addColorStop(0,'rgba(255,208,126,0.20)');
    rg.addColorStop(1,'rgba(255,208,126,0)');
    g.fillStyle=rg;g.fillRect(R-photoR,R-photoR,photoR*2,photoR*2);
    g.save();
    g.translate(R,R);
    g.strokeStyle='rgba(255,224,172,0.80)';
    g.fillStyle='rgba(255,224,172,0.80)';
    g.lineWidth=photoR*0.05;
    g.lineCap='round';
    g.lineJoin='round';
    ICON_LIST[seed%ICON_LIST.length](g,photoR*0.32);
    g.restore();
  }
  g.restore();

  return c;
}

var cards=[];        /* 当前使用的卡片画布 */
var userPhotos=[];   /* {canvas, url} 用户照片 */
var usingUser=false;

function buildDefaultCards(){
  var arr=[];
  for(var i=0;i<12;i++) arr.push(makeCard(null,i));
  return arr;
}
function applyCards(){
  cards = userPhotos.length ? userPhotos.map(function(p){return p.canvas;}) : buildDefaultCards();
  layoutTree();
}

/* ================= 树布局 ================= */
var photos=[];
function layoutTree(){
  photos.length=0;
  var L=8,idx=0;
  for(var i=0;i<L;i++){
    var t=(i+0.55)/L;
    var y=-TH/2+t*TH;
    var r=TR*(0.10+0.90*Math.pow(t,1.28));
    var n=Math.max(3,Math.round(2.4+t*7.2));
    for(var k=0;k<n;k++){
      var ang=(k/n)*Math.PI*2+i*0.58;
      var w=0.115+0.185*Math.pow(t,0.9);
      photos.push({
        ang:ang,r:r,y:y,w:w,
        tilt:(Math.random()-0.5)*0.10,
        ph:Math.random()*6.283,
        delay:0.15+(1-t)*0.75,
        bx:(Math.random()*2-1),by:(Math.random()*2-1),
        bs:0.7+Math.random()*1.5,br:(Math.random()*2-1)*0.7,
        ci:idx
      });
      idx++;
    }
  }
}

/* ================= 粒子底衬 ================= */
var pts=[];
function buildBackdrop(){
  pts.length=0;
  var i,STRANDS=7,TURNS=6.5,N=3600;
  var HUES=[186,200,258,284,318,44];
  for(i=0;i<N;i++){
    var u=(i+0.5)/N;
    var t=Math.pow(u,0.62);
    var y=-TH/2+t*TH;
    var rMax=TR*Math.pow(t,1.02);
    var strand=i%STRANDS;
    var ang=t*Math.PI*2*TURNS+strand*(6.283/STRANDS)+(Math.random()-0.5)*0.7;
    var rr=rMax*(0.3+0.7*Math.pow(Math.random(),0.42));
    var bright=Math.random()<0.12;
    pts.push({
      x:rr*Math.sin(ang),y:y+(Math.random()-0.5)*0.05,z:rr*Math.cos(ang),
      c:'hsl('+HUES[(Math.random()*6)|0]+','+(78+Math.random()*20)+'%,'+
        (bright?(70+Math.random()*22):(44+Math.random()*26))+'%)',
      s:bright?1.15:(0.45+Math.random()*0.8),light:bright,
      bx:(Math.random()*2-1),by:(Math.random()*2-1),bs:0.5+Math.random()*1.6,
      ph:Math.random()*6.283,sp:1+Math.random()*2.4,
      t:t,d0:(1-t)*0.35
    });
  }
  for(i=0;i<460;i++){
    var t3=Math.pow((i+0.5)/460,0.78);
    var a3=t3*Math.PI*2*9+0.6;
    var r3=TR*Math.pow(t3,1.02)*1.01;
    pts.push({x:r3*Math.sin(a3),y:-TH/2+t3*TH,z:r3*Math.cos(a3),
      c:'hsl('+(44+Math.random()*24)+',100%,'+(66+Math.random()*20)+'%)',
      s:1.05,light:true,ph:Math.random()*6.283,
      bx:(Math.random()*2-1),by:(Math.random()*2-1),bs:0.5+Math.random()*1.6,
      sp:1+Math.random()*2.2,t:t3,d0:(1-t3)*0.35});
  }
}

/* ================= 天空 / 雪 ================= */
var sky=[],snow=[],burst=[];
function buildSky(){
  sky.length=0;
  for(var i=0;i<120;i++){
    sky.push({x:Math.random()*W,y:Math.random()*H*0.74,
      r:Math.random()*1.1+0.2,ph:Math.random()*6.283,sp:0.6+Math.random()*1.6});
  }
}
function newFlake(far){
  return {x:Math.random()*W,y:far?Math.random()*H:-12,
    r:(far?0.5:0.9)+Math.random()*(far?1.4:2.2),
    vy:(far?10:18)+Math.random()*(far?22:34),
    vx:(Math.random()-0.5)*(far?9:16),
    ph:Math.random()*6.283,o:(far?0.18:0.28)+Math.random()*(far?0.3:0.5),far:far};
}
function buildSnow(){
  snow.length=0;
  var n=Math.round(Math.min(150,W*H/10000));
  for(var i=0;i<n;i++) snow.push(newFlake(i%3===0));
}
function splash(x,y){
  for(var i=0;i<24;i++){
    var a=Math.random()*6.283,sp=30+Math.random()*130;
    burst.push({x:x,y:y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp-22,
      life:1,r:0.7+Math.random()*1.9});
  }
}

/* ================= resize ================= */
function resize(){
  DPR=Math.min(window.devicePixelRatio||1,2);
  W=window.innerWidth;H=window.innerHeight;
  cv.width=Math.round(W*DPR);cv.height=Math.round(H*DPR);
  cv.style.width=W+'px';cv.style.height=H+'px';
  ctx.setTransform(DPR,0,0,DPR,0,0);
  if(GLOW){
    gc.width=Math.max(1,Math.round(W/GS));
    gc.height=Math.max(1,Math.round(H/GS));
    gctx.setTransform(1/GS,0,0,1/GS,0,0);
  }
  cx=W/2;cy=H*0.495;
  applyZoom();
  buildSky();buildSnow();
  flyResize();
  if(frostOn) fogResize(true);
}

/* ================= 绘制 ================= */
/* 缩放：S 是整棵树的尺度基准，改它等于推拉镜头 */
function applyZoom(){
  S=Math.min(H*0.2,W*0.34)*ZOOM;
  groundY=cy+(TH/2)*S*0.7;
  bg=ctx.createRadialGradient(W*0.5,H*0.44,0,W*0.5,H*0.44,Math.max(W,H)*0.85);
  bg.addColorStop(0,'#0b1a2b');
  bg.addColorStop(0.52,'#071019');
  bg.addColorStop(1,'#03060a');
}
function drawStarBody(){
  var wy=-TH/2-0.17;
  var k=F/(CAM+wy*sp);
  var x=cx,y=cy+wy*cp*k*S;
  var R=Math.max(6,S*0.068);
  var pulse=0.85+0.15*Math.sin(T*1.6);
  ctx.globalAlpha=1;
  ctx.fillStyle='#fff4cf';
  ctx.beginPath();
  for(var i=0;i<10;i++){
    var ang=-Math.PI/2+i*Math.PI/5;
    var rr=(i%2)?R*0.42:R*(0.94+pulse*0.08);
    var px=x+Math.cos(ang)*rr,py=y+Math.sin(ang)*rr;
    i?ctx.lineTo(px,py):ctx.moveTo(px,py);
  }
  ctx.closePath();ctx.fill();
}

function drawSnow(dt,far){
  for(var i=0;i<snow.length;i++){
    var f=snow[i];
    if(f.far!==far) continue;
    f.x+=(f.vx+Math.sin(T*0.8+f.ph)*(far?9:13))*dt;
    f.y+=(f.vy+(far?0:6))*dt;
    if(f.y>H+12||f.x<-26||f.x>W+26){
      f.x=Math.random()*W;f.y=-12;
      f.r=(far?0.5:0.9)+Math.random()*(far?1.4:2.2);
      f.vy=(far?10:18)+Math.random()*(far?22:34);
      f.o=(far?0.18:0.28)+Math.random()*(far?0.3:0.5);
    }
    ctx.globalAlpha=f.o;
    ctx.fillStyle='#e8f3ff';
    ctx.beginPath();ctx.arc(f.x,f.y,f.r,0,6.283);ctx.fill();
  }
  ctx.globalAlpha=1;
}

function cmpDepth(a,b){ return b._d-a._d; }

function drawOrbit(){
  var R=TR*1.12,N=76;
  var cos=Math.cos(rot),sin=Math.sin(rot);
  var base=-TH/2+TH*0.995;
  for(var i=0;i<N;i++){
    var a=i/N*Math.PI*2;
    var x=R*Math.sin(a),z=R*Math.cos(a);
    var x1=x*cos-z*sin,z1=x*sin+z*cos;
    var k=F/(CAM+z1*cp+base*sp);
    var sx=cx+x1*k*S,sy=cy+(base*cp-z1*sp)*k*S;
    var tw=0.5+0.5*Math.sin(T*2+i*0.55);
    ctx.globalAlpha=(0.16+0.46*tw)*(0.5+0.5*k);
    ctx.fillStyle='#ffd9a0';
    ctx.fillRect(sx-0.8,sy-0.8,1.6,1.6);
  }
  ctx.globalAlpha=1;
  if(ctx.ellipse){
    var rr=S*1.02;
    ctx.strokeStyle='rgba(255,196,120,0.085)';
    ctx.lineWidth=1;
    ctx.beginPath();ctx.ellipse(cx,cy,rr,rr*0.98,0,0,6.283);ctx.stroke();
    ctx.strokeStyle='rgba(255,196,120,0.045)';
    ctx.beginPath();ctx.ellipse(cx,cy,rr*1.09,rr*1.07,0,0,6.283);ctx.stroke();
  }
}

function draw(dt){
  var i,j,p,k,sx,sy,r;

  ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);

  /* 星空 */
  ctx.fillStyle='#ffffff';
  for(i=0;i<sky.length;i++){
    var s=sky[i];
    ctx.globalAlpha=0.16+0.4*(0.5+0.5*Math.sin(T*s.sp+s.ph));
    ctx.fillRect(s.x,s.y,s.r,s.r);
  }
  ctx.globalAlpha=1;

  drawSnow(dt,true);

  /* 地面光 */
  var g2=ctx.createRadialGradient(cx,groundY,0,cx,groundY,S*1.8);
  g2.addColorStop(0,'rgba(255,172,66,0.12)');
  g2.addColorStop(0.45,'rgba(255,150,40,0.045)');
  g2.addColorStop(1,'rgba(255,140,30,0)');
  ctx.fillStyle=g2;
  ctx.beginPath();ctx.arc(cx,groundY,S*1.8,0,6.283);ctx.fill();

  if(GLOW) gctx.clearRect(0,0,W,H);

  var bp=Math.min(1,(T-burstStart)/1.5);
  var amp=(bp<1)?Math.sin(bp*Math.PI):0;
  var amp2=amp*amp;

  var cos=Math.cos(rot),sin=Math.sin(rot);
  var np=pts.length;

  /* 底衬粒子 */
  for(j=0;j<np;j++){
    p=pts[j];
    p._x=p.x*cos-p.z*sin;
    p._z=p.x*sin+p.z*cos;
    p._y=p.y*cp-p._z*sp;
    p._d=CAM+p._z*cp+p.y*sp;
  }
  pts.sort(cmpDepth);
  var baseSize=S*0.0092;
  for(j=0;j<np;j++){
    p=pts[j];
    var gr=clamp((prog-p.d0)/0.45,0,1);
    if(gr<=0) continue;
    var eg=easeOut(gr);
    k=F/p._d;
    sx=cx+p._x*k*S+p.bx*p.bs*amp*S*1.6;
    sy=cy+p._y*k*S+p.by*p.bs*amp*S*1.25;
    if(sx<-30||sx>W+30||sy<-30||sy>H+30) continue;
    r=p.s*k*baseSize;
    if(p.light){
      var blink=0.5+0.5*Math.sin(T*p.sp+p.ph);
      ctx.fillStyle=p.c;
      ctx.globalAlpha=(0.5+0.4*blink)*eg*0.9;
      ctx.beginPath();ctx.arc(sx,sy,Math.max(0.7,r*1.2),0,6.283);ctx.fill();
      if(GLOW){
        gctx.fillStyle=p.c;
        gctx.globalAlpha=(0.08+0.2*blink)*eg;
        gctx.beginPath();gctx.arc(sx,sy,r*5,0,6.283);gctx.fill();
      }
    }else{
      ctx.globalAlpha=eg*0.85;
      ctx.fillStyle=p.c;
      ctx.fillRect(sx-r,sy-r,r*2,r*2);
    }
  }
  ctx.globalAlpha=1;

  /* 照片 */
  var nph=photos.length;
  for(j=0;j<nph;j++){
    p=photos[j];
    var px=p.r*Math.sin(p.ang), pz=p.r*Math.cos(p.ang);
    p._x=px*cos-pz*sin;
    p._z=px*sin+pz*cos;
    p._y=p.y*cp-p._z*sp;
    p._d=CAM+p._z*cp+p.y*sp;
  }
  photos.sort(cmpDepth);

  /* 聚焦中：其它照片淡出到 0.16（fade 0→1） */
  if(focus.p){ focus.fade+=(focus.active?1:0-focus.fade)*(1-Math.exp(-dt*8)); }
  else { focus.fade=0; }

  var cardCount=cards.length;
  for(j=0;j<nph;j++){
    p=photos[j];
    var grow=clamp((prog-p.delay)/0.5,0,1);
    var ea=easeOut(grow);
    var kk=F/p._d;
    var sx2=cx+p._x*kk*S+p.bx*p.bs*amp*S*1.7;
    var sy2=cy+(p._y+Math.sin(T*0.8+p.ph)*0.012)*kk*S+p.by*p.bs*amp*S*1.3;
    var d=p.w*kk*S*ea*(1-amp*0.12);
    p._sx=sx2;p._sy=sy2;p._d2=d;p._vis=(grow>0.02&&d>=1);
    if(!p._vis) continue;
    if(p===focus.p) continue;   /* 聚焦卡片稍后单独画（最上层） */
    if(sx2<-d||sx2>W+d||sy2<-d||sy2>H+d) continue;

    var depthFade=clamp((kk-0.5)/0.45,0.35,1);
    ctx.globalAlpha=(0.55+0.45*depthFade)*ea*(1-0.84*focus.fade);
    ctx.shadowColor='rgba(0,0,0,0.55)';
    ctx.shadowBlur=Math.min(14,d*0.22);
    ctx.shadowOffsetY=2;
    var card=cards[p.ci%cardCount];
    if(card){
      ctx.save();
      ctx.translate(sx2,sy2);
      ctx.rotate(p.tilt+p.br*amp*1.4);
      ctx.drawImage(card,-d/2,-d/2,d,d);
      ctx.restore();
    }
  }
  ctx.globalAlpha=1;
  ctx.shadowBlur=0;
  ctx.shadowColor='transparent';
  ctx.shadowOffsetY=0;

  try{ drawOrbit(); }catch(e){}
  if(!window.__sleighDead){ try{ drawSleigh(); }catch(e){ window.__sleighDead=1; } }

  /* 星 */
  drawStarBody();
  if(GLOW){
    var ks=F/CAM;
    var stx=cx,sty=cy+(-TH/2-0.17)*ks*S;
    var sR=Math.max(6,S*0.068);
    var gp=0.85+0.15*Math.sin(T*1.6);
    var gg=gctx.createRadialGradient(stx,sty,0,stx,sty,sR*9);
    gg.addColorStop(0,'rgba(255,240,190,0.85)');
    gg.addColorStop(0.22,'rgba(255,205,110,0.33)');
    gg.addColorStop(1,'rgba(255,170,40,0)');
    gctx.globalAlpha=gp;
    gctx.fillStyle=gg;
    gctx.beginPath();gctx.arc(stx,sty,sR*9,0,6.283);gctx.fill();
    gctx.globalAlpha=1;

    ctx.globalCompositeOperation='lighter';
    ctx.globalAlpha=0.95;
    ctx.drawImage(gc,0,0,W,H);
    ctx.globalCompositeOperation='source-over';
    ctx.globalAlpha=1;
  }

  drawSnow(dt,false);

  for(var b=burst.length-1;b>=0;b--){
    var q=burst[b];
    q.life-=dt*0.85;
    if(q.life<=0){burst.splice(b,1);continue;}
    q.vy+=70*dt;q.x+=q.vx*dt;q.y+=q.vy*dt;
    ctx.globalAlpha=q.life*0.85;
    ctx.fillStyle='#ffffff';
    ctx.beginPath();ctx.arc(q.x,q.y,q.r,0,6.283);ctx.fill();
  }
  ctx.globalAlpha=1;

  /* 聚焦卡片：永远最上层 */
  if(focus.p){ try{ drawFocusedCard(dt); }catch(e){ focus.p=null; } }

  /* 片尾烟花 + 点阵祝福（叠加在最上层） */
  drawFinale(dt);

  ctx.globalAlpha=1;
}

/* ================= 主循环 ================= */
var last=0;
function frame(now){
  if(!last) last=now;
  var dt=Math.min(0.05,(now-last)/1000);
  last=now;
  T+=dt;
  prog=clamp((T-0.35)/3.4,0,1);
  if(Math.abs(pitchT-pitch)>0.0004) pitch+=(pitchT-pitch)*0.16; else if(pitch!==pitchT) pitch=pitchT;
  cp=Math.cos(pitch);sp=Math.sin(pitch);
  if(ZOOM!==zoomT){
    if(Math.abs(zoomT-ZOOM)>0.0015) ZOOM+=(zoomT-ZOOM)*0.18; else ZOOM=zoomT;
    applyZoom();
  }
  rot+=(T>dragUntil?0.0028:0)+vel;
  vel*=0.94;
  try{ frostTick(); }catch(e){}
  draw(dt);
  try{ drawFlight(); }catch(e){}
  requestAnimationFrame(frame);
}

/* ================= 交互 ================= */
var dragging=false,dragX=0,dragY=0,pressX=0,pressY=0,pressMoved=false,travelled=0;
var pinchD=0,PITCH_MIN=-0.40,PITCH_MAX=0.40;

function zoomBy(f){
  zoomT=clamp(zoomT*f,0.55,2.3);
  dragUntil=T+1.25;
}
function tiltBy(d){
  pitchT=clamp(pitchT+d,PITCH_MIN,PITCH_MAX);
  dragUntil=T+1.25;
}

cv.addEventListener('pointerdown',function(e){
  if(frostOn||flight||pinchD) return;
  if(e.button!==undefined&&e.button!==0) return;
  dragging=true;dragX=e.clientX;dragY=e.clientY;
  pressX=e.clientX;pressY=e.clientY;pressMoved=false;travelled=0;
  try{ if(e.isTrusted&&cv.setPointerCapture) cv.setPointerCapture(e.pointerId); }catch(err){}
});
cv.addEventListener('pointermove',function(e){
  if(frostOn||!dragging) return;
  var dx=e.clientX-dragX,dy=e.clientY-dragY;
  dragX=e.clientX;dragY=e.clientY;
  travelled+=Math.sqrt(dx*dx+dy*dy);
  if(travelled>6) pressMoved=true;
  /* 参考 y-particles.js：拖满一整圈约等于 max(350,min(宽,920)) 像素 */
  rot+=dx*6.283185307179586/Math.max(350,Math.min(W,920));
  vel+=dx*0.0004;
  if(dy) tiltBy(dy*0.0023);
  dragUntil=T+1.25;
});
cv.addEventListener('wheel',function(e){
  if(frostOn||flight) return;
  e.preventDefault();
  zoomBy(Math.exp(-(e.deltaY||0)*0.0016));
},{passive:false});
window.addEventListener('pointerup',function(e){
  if(frostOn) return;
  dragging=false;
  if(pressMoved) return;
  splash(e.clientX,e.clientY);
  if(hitTest(e.clientX,e.clientY)) return;
  var tdx=e.clientX-cx, tdy=e.clientY-cy;
  if(tdx*tdx+tdy*tdy < (S*1.15)*(S*1.15)) burstStart=T;
});
window.addEventListener('pointercancel',function(){dragging=false;});

/* 双指捏合缩放 */
cv.addEventListener('touchstart',function(e){
  if(frostOn||flight||e.touches.length<2) return;
  dragging=false;
  pinchD=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY)||1;
},{passive:true});
cv.addEventListener('touchmove',function(e){
  if(frostOn||flight||e.touches.length<2||!pinchD) return;
  var d=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY);
  if(d>4){ zoomBy(d/pinchD); pinchD=d; }
  e.preventDefault();
},{passive:false});
cv.addEventListener('touchend',function(e){ if(e.touches.length<2) pinchD=0; },{passive:true});
cv.addEventListener('touchcancel',function(){ pinchD=0; },{passive:true});

/* 键盘：← → 转，↑ ↓ 俯仰，空格/回车 爆发，Home 复位 */
window.addEventListener('keydown',function(e){
  if(frostOn||flight) return;
  var ae=document.activeElement;
  if(ae&&/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
  var k=e.key;
  if(!k) return;
  if(k===' '||k==='Enter'||k==='Spacebar'){ burstStart=T; e.preventDefault(); return; }
  if(k==='Home'){
    vel=0;pitchT=0;
    rot+=Math.atan2(Math.sin(0.30-rot),Math.cos(0.30-rot));
    dragUntil=T+1.25;
    e.preventDefault();return;
  }
  if(k==='ArrowLeft'){ rot-=0.25; vel-=0.004; }
  else if(k==='ArrowRight'){ rot+=0.25; vel+=0.004; }
  else if(k==='ArrowUp'){ tiltBy(-0.10); e.preventDefault(); return; }
  else if(k==='ArrowDown'){ tiltBy(0.10); e.preventDefault(); return; }
  else return;
  dragUntil=T+1.25;
  e.preventDefault();
});
window.addEventListener('resize',function(){resize();});

/* ---- 点照片：聚焦翻面 ---- */
var viewer=document.getElementById('viewer');
var viewerImg=document.getElementById('viewerImg');
var focusBar=document.getElementById('focusBar');

/* 聚焦状态：p=照片对象, active=是否居中, t=翻面进度0..1, fade=其它照片淡化0..1,
   cx/cy/cd=当前屏幕中心与直径（指数阻尼跟随目标） */
var focus={p:null,active:false,t:0,fade:0,cx:0,cy:0,cd:0};

function openViewer(p){
  var card=cards[p.ci%cards.length];
  var src='';
  if(userPhotos.length){
    var up=userPhotos[p.ci%userPhotos.length];
    if(up&&up.img&&up.img.src) src=up.img.src;
  }
  if(!src&&card){
    if(!card._url){
      try{ card._url=card.toDataURL('image/png'); }catch(e){}
    }
    src=card._url||'';
  }
  if(!src) return;
  viewerImg.src=src;
  viewer.classList.add('open');
}
function closeViewer(){
  viewer.classList.remove('open');
  viewerImg.removeAttribute('src');
}

function focusPhoto(p){
  focus.p=p; focus.active=true; focus.t=0;
  focus.cx=p._sx; focus.cy=p._sy; focus.cd=p._d2;
  if(focusBar) focusBar.classList.add('open');
  closeViewer();
}
function unfocus(){
  if(!focus.p) return;
  focus.active=false;
  if(focusBar) focusBar.classList.remove('open');
}

/* 聚焦卡片：指数阻尼飞到屏幕中央（约51%高59%宽），带 rotZ 侧倾与水平翻面 */
function drawFocusedCard(dt){
  var p=focus.p;
  var card=cards[p.ci%cards.length];
  if(!card){ focus.p=null; return; }
  if(focus.active){
    if(focus.t<1) focus.t=Math.min(1,focus.t+dt/1.2);
  }else{
    if(focus.t>0) focus.t=Math.max(0,focus.t-dt/1.2);
  }
  var tx,ty,td;
  if(focus.active){ tx=W*0.5; ty=H*0.5; td=Math.min(W*0.59,H*0.51); }
  else { tx=p._sx; ty=p._sy; td=p._d2; }
  var k=1-Math.exp(-dt*6.2);
  focus.cx+=(tx-focus.cx)*k;
  focus.cy+=(ty-focus.cy)*k;
  focus.cd+=(td-focus.cd)*k;
  /* 收回完成：接近树位且翻面结束则交还主循环绘制 */
  if(!focus.active && focus.t<=0.001){
    var ddx=focus.cx-p._sx, ddy=focus.cy-p._sy, ddd=focus.cd-p._d2;
    if(ddx*ddx+ddy*ddy+ddd*ddd<9){ focus.p=null; return; }
  }
  var ss=ease01(focus.t);
  var rotZ=0.12*Math.sin(Math.PI*focus.t);
  var scaleX=Math.abs(Math.cos(Math.PI*ss));
  ctx.save();
  ctx.globalAlpha=1;
  ctx.translate(focus.cx,focus.cy);
  ctx.rotate(rotZ);
  ctx.scale(scaleX,1);
  ctx.drawImage(card,-focus.cd/2,-focus.cd/2,focus.cd,focus.cd);
  ctx.restore();
}

function hitTest(x,y){
  /* 聚焦中：点聚焦卡片或其它任意处都收回 */
  if(focus.active){
    unfocus();
    return true;
  }
  for(var i=photos.length-1;i>=0;i--){
    var p=photos[i];
    if(!p._vis) continue;
    var half=p._d2*0.5*1.05;
    var dx=x-p._sx, dy=y-p._sy;
    if(dx*dx+dy*dy<=half*half){ focusPhoto(p); return true; }
  }
  return false;
}
viewer.addEventListener('click',closeViewer);
var btnFocusClose=document.getElementById('btnFocusClose');
var btnFocusView=document.getElementById('btnFocusView');
if(btnFocusClose) btnFocusClose.addEventListener('click',function(){ unfocus(); });
if(btnFocusView) btnFocusView.addEventListener('click',function(){ if(focus.p) openViewer(focus.p); });

/* ================= 照片 ================= */
var fileInput=document.getElementById('fileInput');
var btnPhoto=document.getElementById('btnPhoto');

function loadPhotoUrls(urls){
  if(!urls||!urls.length) return;
  var arr=urls.slice(0,60);
  var out=[],done=0,total=arr.length,err=false;
  for(var i=0;i<arr.length;i++){
    (function(idx){
      var img=new Image();
      img.onload=function(){
        out[idx]={canvas:makeCard(img,idx),img:img};
        if(++done===total) finish();
      };
      img.onerror=function(){
        if(++done===total) finish();
      };
      img.src=arr[idx];
    })(i);
  }
  function finish(){
    var list=out.filter(Boolean);
    if(!list.length){ toast('照片读取失败，换几张试试'); return; }
    userPhotos=list;
    usingUser=true;
    applyCards();
    toast('已放入 '+list.length+' 张照片');
  }
}

btnPhoto.addEventListener('click',function(){
  fileInput.value='';
  fileInput.click();
});

fileInput.addEventListener('change',function(){
  var files=fileInput.files;
  if(!files||!files.length) return;
  var arr=Array.prototype.slice.call(files,0,60);
  var urls=new Array(arr.length),done=0,total=arr.length;
  for(var i=0;i<arr.length;i++){
    (function(idx){
      var fr=new FileReader();
      fr.onload=function(){
        urls[idx]=fr.result;
        if(++done===total) loadPhotoUrls(urls);
      };
      fr.onerror=function(){
        if(++done===total) loadPhotoUrls(urls);
      };
      fr.readAsDataURL(arr[idx]);
    })(i);
  }
});

/* ================= 音乐 ================= */
var A={ctx:null,master:null,verb:null,playing:false,timer:0,nextTime:0,vol:0.17};
function midi(n){ return 440*Math.pow(2,(n-69)/12); }
function makeIR(c,dur,decay){
  var rate=c.sampleRate,len=Math.floor(rate*dur);
  var buf=c.createBuffer(2,len,rate);
  for(var ch=0;ch<2;ch++){
    var d=buf.getChannelData(ch);
    for(var i=0;i<len;i++) d[i]=(Math.random()*2-1)*Math.pow(1-i/len,decay);
  }
  return buf;
}
function initAudio(){
  if(A.ctx) return true;
  var AC=window.AudioContext||window.webkitAudioContext;
  if(!AC) return false;
  var c=new AC();A.ctx=c;
  var comp=c.createDynamicsCompressor();
  comp.threshold.value=-20;comp.knee.value=20;comp.ratio.value=3;
  comp.connect(c.destination);
  var master=c.createGain();master.gain.value=0;master.connect(comp);A.master=master;
  try{
    var conv=c.createConvolver();
    conv.buffer=makeIR(c,2.6,2.4);
    var wet=c.createGain();wet.gain.value=0.32;
    conv.connect(wet);wet.connect(master);
    A.verb=conv;
  }catch(e){}
  return true;
}
function bell(t,freq,dur,gain){
  var c=A.ctx;
  var out=c.createGain();
  out.gain.setValueAtTime(0.0001,t);
  out.gain.exponentialRampToValueAtTime(gain,t+0.006);
  out.gain.exponentialRampToValueAtTime(0.0001,t+dur);
  out.connect(A.master);
  if(A.verb) out.connect(A.verb);
  var parts=[[1,1],[2.0,0.42],[2.76,0.2]];
  for(var i=0;i<parts.length;i++){
    var o=c.createOscillator();
    o.type=i===0?'triangle':'sine';
    o.frequency.value=freq*parts[i][0];
    var g=c.createGain();g.gain.value=parts[i][1];
    o.connect(g);g.connect(out);
    o.start(t);o.stop(t+dur+0.05);
  }
}
function bassNote(t,freq,dur,gain){
  var c=A.ctx;
  var o=c.createOscillator();o.type='sine';o.frequency.value=freq;
  var o2=c.createOscillator();o2.type='sine';o2.frequency.value=freq*2.01;
  var g=c.createGain();
  g.gain.setValueAtTime(0.0001,t);
  g.gain.exponentialRampToValueAtTime(gain,t+0.02);
  g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
  var g2=c.createGain();g2.gain.value=0.25;
  o.connect(g);o2.connect(g2);g2.connect(g);g.connect(A.master);
  o.start(t);o.stop(t+dur+0.05);
  o2.start(t);o2.stop(t+dur+0.05);
}
var SONG=[
  [[64,.5],[64,.5],[64,1],[64,.5],[64,.5],[64,1]],
  [[64,.5],[67,.5],[72,.5],[74,.5],[64,2]],
  [[65,.5],[65,.5],[65,.5],[65,.5],[65,.5],[64,.5],[64,.5],[64,.5]],
  [[64,.5],[62,.5],[62,.5],[64,.5],[62,1],[67,1]],
  [[64,.5],[64,.5],[64,1],[64,.5],[64,.5],[64,1]],
  [[64,.5],[67,.5],[72,.5],[74,.5],[64,2]],
  [[65,.5],[65,.5],[65,.5],[65,.5],[65,.5],[64,.5],[64,.5],[64,.5]],
  [[67,.5],[67,.5],[65,.5],[62,.5],[60,2]]
];
var BASSES=[48,48,48,48,41,48,43,43,48,48,48,48,41,48,43,48];
var SEQ=(function(){
  var out=[],bar;
  for(bar=0;bar<16;bar++){
    var notes=SONG[bar%8];
    for(var i=0;i<notes.length;i++)
      out.push({n:notes[i][0],d:notes[i][1],b:(i===0?BASSES[bar]:0)});
  }
  return out;
})();
var BEAT=60/108,seqIdx=0;
function scheduler(){
  if(!A.playing||!A.ctx) return;
  var c=A.ctx,now=c.currentTime;
  if(A.nextTime<now-0.6) A.nextTime=now+0.06;
  while(A.nextTime<now+0.28){
    var ev=SEQ[seqIdx%SEQ.length];seqIdx++;
    if(ev.b) bassNote(A.nextTime,midi(ev.b),ev.d*BEAT*3.2,0.075);
    bell(A.nextTime,midi(ev.n),ev.d*BEAT*1.5,0.075);
    A.nextTime+=ev.d*BEAT;
  }
}
function startMusic(){
  if(!initAudio()) return false;
  if(A.ctx.state==='suspended') A.ctx.resume();
  A.playing=true;seqIdx=0;
  A.nextTime=A.ctx.currentTime+0.12;
  var g=A.master.gain;
  g.cancelScheduledValues(A.ctx.currentTime);
  g.setValueAtTime(Math.max(g.value,0.0001),A.ctx.currentTime);
  g.linearRampToValueAtTime(A.vol,A.ctx.currentTime+1.6);
  clearInterval(A.timer);
  A.timer=setInterval(scheduler,25);
  scheduler();
  return true;
}
function stopMusic(){
  if(!A.ctx) return;
  A.playing=false;
  var g=A.master.gain,now=A.ctx.currentTime;
  g.cancelScheduledValues(now);
  g.setValueAtTime(g.value,now);
  g.linearRampToValueAtTime(0.0001,now+0.5);
  clearInterval(A.timer);
}
var btnMusic=document.getElementById('btnMusic');
var musicOn=false;
btnMusic.addEventListener('click',function(){
  if(!A.ctx&&!initAudio()){ toast('这个浏览器不支持 Web Audio'); return; }
  if(A.ctx.state==='suspended') A.ctx.resume();
  musicOn=!musicOn;
  if(musicOn){ startMusic(); btnMusic.classList.remove('muted','pulse'); }
  else { stopMusic(); btnMusic.classList.add('muted'); }
});

/* ================= 编辑 ================= */
var panel=document.getElementById('panel');
var inTo=document.getElementById('inTo');
var inMsg=document.getElementById('inMsg');
function openPanel(){ inTo.value=st.to; inMsg.value=st.msg; panel.classList.add('open'); }
function closePanel(){
  st.to=inTo.value.trim().slice(0,16);
  st.msg=(inMsg.value.trim()||DEF_WISH).slice(0,60);
  renderText();saveState();
  panel.classList.remove('open');
}
document.getElementById('btnEdit').addEventListener('click',function(){
  if(panel.classList.contains('open')) closePanel(); else openPanel();
});
document.getElementById('btnDone').addEventListener('click',closePanel);
document.getElementById('btnReset').addEventListener('click',function(){
  inTo.value='';inMsg.value=DEF_WISH;
  st.to='';st.msg=DEF_WISH;renderText();saveState();
  toast('已恢复默认');
});
inTo.addEventListener('input',function(){
  st.to=inTo.value.trim().slice(0,16);
  toLine.textContent=st.to?'— to '+st.to+' —':'';
});
inMsg.addEventListener('input',function(){
  st.msg=inMsg.value.trim().slice(0,60)||DEF_WISH;
  wishLine.textContent=st.msg;
});

/* ================= 导出 ================= */
function exportPhotoData(){
  /* 关键：重新编码成 JPEG，剥掉 EXIF（GPS/时间/设备），同时压到 360px */
  var out=[];
  for(var i=0;i<userPhotos.length;i++){
    try{
      var S=360;
      var c=document.createElement('canvas');
      c.width=S;c.height=S;
      var g=c.getContext('2d');
      g.fillStyle='#0b1420';g.fillRect(0,0,S,S);
      coverDraw(g,userPhotos[i].img,0,0,S,S);
      out.push(c.toDataURL('image/jpeg',0.72));
    }catch(e){}
  }
  return out;
}
function personalHtml(){
  var doc=document.documentElement.cloneNode(true);
  var mt=doc.querySelector('meta[name="xmas-to"]');
  var mm=doc.querySelector('meta[name="xmas-msg"]');
  if(mt) mt.setAttribute('content',st.to);
  if(mm) mm.setAttribute('content',st.msg);
  var pd=doc.querySelector('#photosData');
  if(pd){
    var data=exportPhotoData();
    while(pd.firstChild) pd.removeChild(pd.firstChild);
    pd.appendChild(doc.createTextNode(JSON.stringify(data)));
  }
  var pn=doc.querySelector('#panel'); if(pn) pn.setAttribute('class','panel');
  var ts=doc.querySelector('#toast'); if(ts){ ts.setAttribute('class','toast'); while(ts.firstChild) ts.removeChild(ts.firstChild); }
  var bm=doc.querySelector('#btnMusic'); if(bm) bm.setAttribute('class','fab');
  var bp=doc.querySelector('#btnPhoto'); if(bp) bp.setAttribute('class','fab');
  var fb=doc.querySelector('#focusBar'); if(fb) fb.setAttribute('class','focusbar');
  return '<!doctype html>\n'+doc.outerHTML;
}
function downloadHtml(str,name){
  var url=null;
  try{
    var blob=new Blob([str],{type:'text/html;charset=utf-8'});
    url=URL.createObjectURL(blob);
  }catch(e){ toast('这个浏览器不支持导出'); return false; }
  var a=document.createElement('a');
  a.href=url;a.download=name;a.style.display='none';
  document.body.appendChild(a);
  var ok=true;
  try{ a.click(); }catch(e){ ok=false; }
  if(!ok){ try{ window.open(url,'_blank'); }catch(e2){} }
  setTimeout(function(){
    try{ document.body.removeChild(a); }catch(e){}
    try{ URL.revokeObjectURL(url); }catch(e){}
  },2500);
  return true;
}
document.getElementById('btnShare').addEventListener('click',function(){
  var safe=st.to.replace(/[\\/:*?"<>|\s]/g,'').slice(0,12);
  var name='圣诞树'+(safe?'-'+safe:'')+'.html';
  if(downloadHtml(personalHtml(),name)){
    toast('已生成「'+name+'」'+(userPhotos.length?'（含 '+userPhotos.length+' 张照片）':'')+'，发给 TA 打开即可',4000);
  }
});


/* ================= 雾玻璃写字 ================= */
function ease01(v){v=clamp(v,0,1);return v*v*(3-2*v);}
function srnd(i){
  var b=Math.imul(i^0x9e3779b9,0x85ebca6b);
  b=Math.imul(b^(b>>>13),0xc2b2ae35);
  return ((b^(b>>>16))>>>0)/4294967296;
}
function frostFern(){
  var c=document.createElement('canvas');c.width=c.height=64;
  var g=c.getContext('2d');
  g.lineCap='round';g.strokeStyle='#b5e5ff';g.shadowColor='#b8edff';
  g.shadowBlur=3.5;g.lineWidth=1.7;
  g.beginPath();g.moveTo(32,57);g.quadraticCurveTo(30,38,33,7);
  for(var side=-1;side<=1;side+=2){
    for(var i=0;i<4;i++){
      var y=46-i*8,end=52-i*2;
      g.moveTo(32,y);
      g.quadraticCurveTo(32+side*(end-32)*.58,y-9,32+side*(end-32),y-14);
      g.moveTo(32+side*(end-32)*.54,y-7);
      g.lineTo(32+side*(end-32)*.66,y-16);
    }
  }
  g.stroke();g.shadowBlur=0;g.fillStyle='#e5faff';
  for(var k=0;k<27;k++){
    var x=17+srnd(k*7+32)*30,yy=15+srnd(k*7+13)*38;
    g.globalAlpha=.26+srnd(k*7+44)*.67;
    var gr=.55+srnd(k*7+42)*1.1;
    g.fillRect(x,yy,gr,gr);
  }
  g.globalAlpha=1;
  return c;
}

var fernSprite=frostFern();
var frostEl=document.getElementById('fog');
var fogCv=document.getElementById('fc');
var fogG=fogCv?fogCv.getContext('2d'):null;
var fogBase=document.createElement('canvas'),fogBg=fogBase.getContext('2d');
var bc1=document.createElement('canvas'),bc1g=bc1.getContext('2d');
var bc2=document.createElement('canvas'),bc2g=bc2.getContext('2d');
var maskCv=document.createElement('canvas'),maskG=maskCv.getContext('2d');
var flyCv=document.getElementById('fly');
var flyG=flyCv?flyCv.getContext('2d'):null;
var frostOn=false,fogCW=0,fogCH=0,fogR=1,fogTrack=null,fogDirty=true;
var strokes=[],rimeBuds=[],fogPtr=null,fogCur=null;
var flyW=0,flyH=0,flyR=1,flight=null;

function frostPath(lines,convert){
  var p=new Path2D();
  for(var l=0;l<lines.length;l++){
    var line=lines[l];
    if(!line.length) continue;
    var f=convert(line[0]);
    p.moveTo(f[0],f[1]);
    if(line.length===1){p.lineTo(f[0]+.03,f[1]);continue;}
    for(var i=1;i<line.length;i++){
      var q=convert(line[i]);
      p.lineTo(q[0],q[1]);
    }
  }
  return p;
}

function fogPaintGlass(){
  var w=fogCW,h=fogCH,i;
  fogBg.setTransform(1,0,0,1,0,0);
  fogBg.clearRect(0,0,fogBase.width,fogBase.height);
  /* 降采样两跳 = 便宜的高斯近似模糊，不依赖 ctx.filter */
  var s1=Math.max(2,Math.round(w/26)),t1=Math.max(2,Math.round(h/26));
  bc1.width=s1;bc1.height=t1;
  bc1g.drawImage(cv,0,0,s1,t1);
  var s2=Math.max(4,Math.round(w/7)),t2=Math.max(4,Math.round(h/7));
  bc2.width=s2;bc2.height=t2;
  bc2g.imageSmoothingEnabled=true;
  bc2g.drawImage(bc1,0,0,s1,t1,0,0,s2,t2);
  fogBg.setTransform(fogR,0,0,fogR,0,0);
  fogBg.imageSmoothingEnabled=true;
  fogBg.globalCompositeOperation='source-over';
  fogBg.globalAlpha=1;
  fogBg.drawImage(bc2,0,0,s2,t2,0,0,w,h);
  /* 冷雾罩 */
  var lg=fogBg.createLinearGradient(0,0,w*.65,h);
  lg.addColorStop(0,'rgba(163,191,203,0.40)');
  lg.addColorStop(.42,'rgba(128,158,174,0.32)');
  lg.addColorStop(1,'rgba(77,115,136,0.44)');
  fogBg.fillStyle=lg;fogBg.fillRect(0,0,w,h);
  /* 云团 */
  for(i=0;i<29;i++){
    var x=srnd(i*9+10)*w,y=srnd(i*9+11)*h;
    var rad=Math.min(w,h)*(.11+srnd(i*9+12)*.36);
    var cg=fogBg.createRadialGradient(x,y,0,x,y,rad);
    cg.addColorStop(0,i%3===0?'rgba(213,231,237,0.16)':'rgba(171,201,212,0.11)');
    cg.addColorStop(.43,'rgba(169,197,211,0.07)');
    cg.addColorStop(1,'rgba(169,197,211,0)');
    fogBg.fillStyle=cg;fogBg.fillRect(x-rad,y-rad,rad*2,rad*2);
  }
  /* 玻璃颗粒 */
  var grain=Math.min(5200,Math.round(w*h/180));
  for(i=0;i<grain;i++){
    var gx=srnd(i*3+230)*w,gy=srnd(i*3+231)*h,gs=.46+srnd(i*3+232)*.8;
    fogBg.fillStyle=i%3===0?'rgba(243,251,255,0.10)':'rgba(24,53,76,0.09)';
    fogBg.fillRect(gx,gy,gs,gs);
  }
}

function fogUpdateWipe(){
  fogDirty=false;
  fogTrack=strokes.length?frostPath(strokes,function(p){return [p.x*fogCW,p.y*fogCH];}):null;
  maskG.setTransform(1,0,0,1,0,0);
  maskG.clearRect(0,0,maskCv.width,maskCv.height);
  if(!fogTrack) return;
  maskG.setTransform(fogR,0,0,fogR,0,0);
  var brush=fogCW<600?22:25;
  maskG.lineCap=maskG.lineJoin='round';
  var ws=[[brush+3,.26],[brush-1,.67],[brush-5,.97]];
  for(var i=0;i<ws.length;i++){
    maskG.lineWidth=ws[i][0];maskG.globalAlpha=ws[i][1];maskG.stroke(fogTrack);
  }
  maskG.globalAlpha=1;
}

function fogRime(now){
  var lip=fogCW<600?10:11.5;
  fogG.save();
  for(var s=0;s<rimeBuds.length;s++){
    var st=rimeBuds[s],age=(now-st.at)/1000;
    for(var b=0;b<st.buds.length;b++){
      var bud=st.buds[b];
      var growth=ease01((age-.13-bud.delay)/.68);
      if(!growth) continue;
      var spread=Math.sin(growth*Math.PI);
      var bx=bud.x*fogCW+Math.cos(bud.angle)*lip;
      var by=bud.y*fogCH+Math.sin(bud.angle)*lip;
      var size=bud.size*(.36+growth*.64);
      fogG.save();
      fogG.translate(bx,by);
      fogG.rotate(bud.angle+Math.PI/2+bud.lean);
      fogG.globalAlpha=(.53+spread*.44)*Math.min(1,growth*2.8);
      fogG.drawImage(fernSprite,-size/2,-size*.87,size,size);
      if(bud.spark&&spread>.08){
        fogG.globalAlpha=spread*.84;
        fogG.strokeStyle='#e5faff';fogG.lineWidth=.7;
        fogG.beginPath();
        fogG.moveTo(-2.15,-size*.52);fogG.lineTo(2.15,-size*.52);
        fogG.moveTo(0,-size*.52-2.7);fogG.lineTo(0,-size*.52+2.7);
        fogG.stroke();
      }
      fogG.restore();
    }
  }
  fogG.restore();
  fogG.globalAlpha=1;
}

function fogRepaint(now){
  if(!frostOn||!fogG) return;
  if(fogDirty) fogUpdateWipe();
  var w=fogCW,h=fogCH;
  fogG.setTransform(1,0,0,1,0,0);
  fogG.globalCompositeOperation='source-over';
  fogG.globalAlpha=1;
  fogG.clearRect(0,0,fogCv.width,fogCv.height);
  fogG.setTransform(fogR,0,0,fogR,0,0);
  fogG.drawImage(fogBase,0,0,w,h);
  if(!fogTrack){fogG.setTransform(1,0,0,1,0,0);return;}
  fogG.lineCap=fogG.lineJoin='round';
  fogG.strokeStyle='rgba(217,241,255,0.30)';
  fogG.lineWidth=w<600?28:31;
  fogG.stroke(fogTrack);
  fogG.globalCompositeOperation='destination-out';
  fogG.setTransform(1,0,0,1,0,0);
  fogG.drawImage(maskCv,0,0);
  fogG.setTransform(fogR,0,0,fogR,0,0);
  fogG.globalCompositeOperation='source-over';
  fogRime(now);
}

function fogStroke(points){
  if(!points||points.length<1) return;
  var segs=[],total=0,i;
  for(i=1;i<points.length;i++){
    var a=points[i-1],b=points[i];
    var dx=(b.x-a.x)*fogCW,dy=(b.y-a.y)*fogCH;
    var l=Math.hypot(dx,dy);
    segs.push({a:a,b:b,l:l,angle:Math.atan2(dy,dx)+Math.PI/2});
    total+=l;
  }
  var buds=[],style=rimeBuds.length*157;
  function add(x,y,angle,pos,side){
    var id=style+buds.length*11;
    buds.push({x:x,y:y,angle:angle+(side<0?Math.PI:0),
      size:9+Math.pow(srnd(id+15),.72)*15,
      delay:pos*.55+srnd(id+19)*.15,
      lean:(srnd(id+40)-.5)*.74,
      spark:srnd(id+2)>.63});
  }
  if(total<4){
    for(i=0;i<6;i++) add(points[0].x,points[0].y,i*Math.PI/3,0,1);
  }else{
    var step=Math.max(8,total/120),walked=0,next=0,side=1;
    for(i=0;i<segs.length;i++){
      var sg=segs[i];
      for(;sg.l&&next<=walked+sg.l;next+=step){
        var t=(next-walked)/sg.l;
        add(sg.a.x+(sg.b.x-sg.a.x)*t,sg.a.y+(sg.b.y-sg.a.y)*t,sg.angle,next/total,side);
        side*=-1;
      }
      walked+=sg.l;
    }
  }
  rimeBuds.push({buds:buds,at:performance.now()});
}

function fogResize(force){
  if(!frostOn||!fogG) return;
  var w=W,h=H;
  if(!force&&w===fogCW&&h===fogCH) return;
  fogCW=w;fogCH=h;
  fogR=Math.min(DPR,1.5);
  fogCv.width=Math.round(w*fogR);fogCv.height=Math.round(h*fogR);
  fogBase.width=fogCv.width;fogBase.height=fogCv.height;
  maskCv.width=fogCv.width;maskCv.height=fogCv.height;
  fogDirty=true;
  fogPaintGlass();
  fogRepaint(performance.now());
}

function updateFrostActions(){
  var b1=document.getElementById('fSend'),b2=document.getElementById('fClear');
  var off=strokes.length===0;
  if(b1) b1.disabled=off;
  if(b2) b2.disabled=off;
}

function openFrost(){
  if(!fogG||frostOn) return;
  frostOn=true;
  frostEl.classList.add('open');
  strokes.length=0;rimeBuds.length=0;fogTrack=null;fogDirty=true;
  flyResize();
  fogResize(true);
  updateFrostActions();
}
function closeFrost(){
  if(!frostOn) return;
  frostOn=false;
  frostEl.classList.remove('open');
  strokes.length=0;rimeBuds.length=0;fogTrack=null;fogDirty=true;
  updateFrostActions();
}
function flyResize(){
  if(!flyCv||!flyG) return;
  flyW=W;flyH=H;flyR=Math.min(DPR,2);
  flyCv.width=Math.round(W*flyR);flyCv.height=Math.round(H*flyR);
  flyCv.style.width=W+'px';flyCv.style.height=H+'px';
}

function freezeInk(){
  var minX=1e9,minY=1e9,maxX=-1e9,maxY=-1e9,s,i;
  for(s=0;s<strokes.length;s++){
    var line=strokes[s];
    for(i=0;i<line.length;i++){
      minX=Math.min(minX,line[i].x*fogCW);maxX=Math.max(maxX,line[i].x*fogCW);
      minY=Math.min(minY,line[i].y*fogCH);maxY=Math.max(maxY,line[i].y*fogCH);
    }
  }
  var mx=(minX+maxX)*.5,my=(minY+maxY)*.5;
  var w=Math.max(24,Math.ceil(maxX-minX+36)),h=Math.max(24,Math.ceil(maxY-minY+36));
  var image=document.createElement('canvas');
  image.width=w*2;image.height=h*2;
  var fr=image.getContext('2d');
  fr.setTransform(2,0,0,2,w,h);
  var conv=function(p){return [p.x*fogCW-mx,p.y*fogCH-my];};
  var curve=frostPath(strokes,conv);
  fr.lineJoin=fr.lineCap='round';
  fr.shadowColor='#8ed8ff';fr.shadowBlur=15;
  fr.strokeStyle='rgba(157,213,255,0.72)';fr.lineWidth=6.2;
  fr.stroke(curve);
  fr.shadowBlur=0;
  fr.strokeStyle='#edfbff';fr.lineWidth=2.8;
  fr.stroke(curve);
  var flakes=[];
  for(s=0;s<strokes.length;s++){
    var ln=strokes[s];
    if(!ln.length) continue;
    var p0=conv(ln[0]);
    flakes.push({x:p0[0],y:p0[1]});
    var until=4;
    for(i=1;i<ln.length;i++){
      var a=conv(ln[i-1]),b=conv(ln[i]);
      var d=Math.hypot(b[0]-a[0],b[1]-a[1])||1;
      for(;until<d;until+=4) flakes.push({x:a[0]+(b[0]-a[0])*until/d,y:a[1]+(b[1]-a[1])*until/d});
      until-=d;
    }
  }
  return {image:image,w:w,h:h,flakes:flakes,x:mx/W,y:my/H,at:performance.now(),arrived:false};
}

function bloomRing(){
  for(var i=0;i<70;i++){
    var a=Math.random()*6.283;
    var r=Math.sqrt(Math.random())*S*0.85;
    burst.push({x:cx+Math.cos(a)*r,y:cy+Math.sin(a)*r*1.1,
      vx:Math.cos(a)*16,vy:Math.sin(a)*16-16,life:1,r:1.1+Math.random()*2.2});
  }
}

function drawFlight(){
  if(!flight){
    if(flyCv&&flyCv.classList.contains('on')) flyCv.classList.remove('on');
    return;
  }
  if(!flyCv||!flyG){flight=null;return;}
  var f=flight,time=(performance.now()-f.at)/1000,w=flyW,h=flyH;
  if(!flyCv.classList.contains('on')) flyCv.classList.add('on');
  flyG.setTransform(1,0,0,1,0,0);
  flyG.clearRect(0,0,flyCv.width,flyCv.height);
  if(time>=5.05){
    flight=null;
    flyCv.classList.remove('on');
    return;
  }
  flyG.setTransform(flyR,0,0,flyR,0,0);
  var ascent=ease01(time/1.6);
  var drift=Math.sin(Math.PI*ascent);
  var x=f.x*w+(w*.5-f.x*w)*ascent+drift*w*.105;
  var y=f.y*h+(h*.17-f.y*h)*ascent-drift*h*.085;
  var scale=1+(Math.min(1.45,w*.73/f.w,h*.24/f.h)-1)*ascent;
  var snowfall=clamp((time-2.5)/1.65,0,1);
  flyG.save();
  flyG.translate(x,y);
  flyG.rotate(drift*.105);
  flyG.globalAlpha=1-ease01(snowfall*2.2);
  flyG.drawImage(f.image,-f.w*scale/2,-f.h*scale/2,f.w*scale,f.h*scale);
  flyG.restore();
  if(snowfall<=0) return;
  for(var i=0;i<f.flakes.length;i++){
    var pt=f.flakes[i];
    var fall=ease01((snowfall-srnd(i)*.26)/.74);
    var px=x+pt.x*scale+(w*.5-x-pt.x*scale)*fall+Math.sin(i*1.9+fall*3)*Math.sin(Math.PI*fall)*(7+srnd(i+3)*35);
    var py=y+pt.y*scale+(h*.42-y-pt.y*scale)*fall+Math.sin(Math.PI*fall)*h*.023;
    var size=1.05+srnd(i+5)*2;
    flyG.globalAlpha=Math.sin(Math.PI*snowfall)*(.44+srnd(i+8)*.55)*(1-fall*.60);
    flyG.fillStyle=i%5===0?'#fff5f9':'#c3eaff';
    flyG.fillRect(px-size/2,py-size/2,size,size);
  }
  flyG.globalAlpha=1;
  if(!f.arrived&&time>=4.34){f.arrived=true;bloomRing();}
}

(function(){
  if(!fogCv) return;
  function box(){return fogCv.getBoundingClientRect();}
  function addPoint(e){
    var b=box();
    var x=clamp((e.clientX-b.left)/(b.width||1),0,1);
    var y=clamp((e.clientY-b.top)/(b.height||1),0,1);
    var last=fogCur[fogCur.length-1];
    if(!last||Math.hypot((x-last.x)*fogCW,(y-last.y)*fogCH)>=1.25){
      fogCur.push({x:x,y:y});
      fogDirty=true;
    }
  }
  fogCv.addEventListener('pointerdown',function(e){
    if(fogPtr!==null) return;
    e.preventDefault();e.stopPropagation();
    fogPtr=e.pointerId;
    fogCur=[];
    strokes.push(fogCur);
    addPoint(e);
    try{ if(e.isTrusted&&fogCv.setPointerCapture) fogCv.setPointerCapture(fogPtr); }catch(err){}
    updateFrostActions();
    fogRepaint(performance.now());
  });
  fogCv.addEventListener('pointermove',function(e){
    if(e.pointerId!==fogPtr) return;
    e.preventDefault();e.stopPropagation();
    var list=e.getCoalescedEvents?e.getCoalescedEvents():null;
    if(list&&list.length){for(var i=0;i<list.length;i++) addPoint(list[i]);}
    else addPoint(e);
    fogRepaint(performance.now());
  });
  function endStroke(e){
    if(e.pointerId!==fogPtr) return;
    addPoint(e);
    fogStroke(fogCur);
    fogPtr=null;fogCur=null;
    updateFrostActions();
    fogRepaint(performance.now());
  }
  fogCv.addEventListener('pointerup',endStroke);
  fogCv.addEventListener('pointercancel',endStroke);
  document.getElementById('fClose').addEventListener('click',function(e){
    e.stopPropagation();closeFrost();
  });
  document.getElementById('fClear').addEventListener('click',function(e){
    e.stopPropagation();
    strokes.length=0;rimeBuds.length=0;fogTrack=null;fogDirty=true;
    updateFrostActions();
    fogRepaint(performance.now());
  });
  document.getElementById('fSend').addEventListener('click',function(e){
    e.stopPropagation();
    if(!strokes.length||flight) return;
    flight=freezeInk();
    flyResize();
    closeFrost();
  });
  document.getElementById('btnFog').addEventListener('click',function(){
    if(flight) return;
    openFrost();
  });
})();

function frostTick(){
  if(!frostOn) return;
  var now=performance.now(),need=fogDirty;
  for(var i=0;i<rimeBuds.length&&!need;i++){
    if(now-rimeBuds[i].at<2400) need=true;
  }
  if(need) fogRepaint(now);
}

/* ================= 圣诞老人雪橇 ================= */
var garlandAt=function(t){
  var a=t*6.283185307*3.15+0.7;
  var r=TR*1.04*(1-0.94*t);
  return [r*Math.sin(a),-TH/2+TH*0.985*t,r*Math.cos(a)];
};
var ROUTE=(function(){
  var N=420,ds=new Float64Array(N+1),p=garlandAt(0),i;
  for(i=1;i<=N;i++){
    var q=garlandAt(i/N);
    ds[i]=ds[i-1]+Math.hypot(q[0]-p[0],q[1]-p[1],q[2]-p[2]);
    p=q;
  }
  return {ds:ds,len:ds[N],n:N};
})();
function routeAt(dist){
  var d=ROUTE.ds,n=ROUTE.n;
  dist=clamp(dist,0,ROUTE.len);
  var lo=0,hi=n;
  while(hi-lo>1){
    var mid=(lo+hi)>>1;
    if(d[mid]>dist) hi=mid; else lo=mid;
  }
  var f=(d[hi]-d[lo])?((dist-d[lo])/(d[hi]-d[lo])):0;
  var t=(lo+f)/n;
  return {t:t,p:garlandAt(t)};
}
var SLEIGH_MODELS=(function(){
  var TAU=6.283185307,GA=2.399963229728653,seed=67121;
  function rnd(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
  var IVORY=[0xfffbef,0xffeed7,0xdff7ff];
  var HONEY=[0xffebbb,0xffcb82,0xee9c52];
  var VELVET=[0xf6878c,0xdc4b67,0xa73653,0x783b55];
  var SKIN=[0xffdfbf,0xffc79e,0xe9a080];
  var COPPER=[0xffd6a8,0xdf9b64,0xba724a];
  function hex(v){var s=v.toString(16);while(s.length<6) s='0'+s;return '#'+s;}
  function pick(p){return hex(p[(rnd()*p.length)|0]);}
  function grain(m,x,y,z,pal,size,alpha){
    m.push({x:x,y:y,z:z,s:size*(0.85+0.3*rnd()),
      c:pick(pal),a:(alpha||0.9)*(0.72+0.28*rnd())});
  }
  function shell(m,c,r,n,pal,size){
    var off=rnd()*TAU;
    for(var i=0;i<n;i++){
      var v=1-2*(i+0.5)/n,turn=off+i*GA;
      var d=Math.sqrt(1-v*v)*(0.83+0.17*rnd());
      grain(m,c[0]+Math.cos(turn)*d*r[0],c[1]+v*r[1],c[2]+Math.sin(turn)*d*r[2],pal,size,0.91);
    }
  }
  function filament(m,pts,pal,size,spacing){
    var walked=0,next=0;
    for(var i=1;i<pts.length;i++){
      var a=pts[i-1],b=pts[i];
      var span=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
      if(span<0.0001) continue;
      while(next<=walked+span){
        var t=(next-walked)/span;
        grain(m,a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t,pal,size);
        next+=spacing;
      }
      walked+=span;
    }
  }
  function tube(m,st,en,rad,tip,rows,around,pal,size){
    var ax=st[0],ay=st[1],az=st[2],bx=en[0],by=en[1],bz=en[2];
    var dx=bx-ax,dy=by-ay,dz=bz-az;
    var len=Math.hypot(dx,dy,dz)||1,hor=Math.hypot(dx,dz);
    var ux=hor>0.0001?dz/hor:1,uz=hor>0.0001?-dx/hor:0;
    var vx=dy*uz/len,vy=(dz*ux-dx*uz)/len,vz=-dy*ux/len;
    for(var row=0;row<rows;row++){
      var t=row/(rows-1),r=rad+(tip-rad)*t;
      for(var i=0;i<around;i++){
        var a=(i+0.5*(row%2))*TAU/around;
        var c=Math.cos(a)*r,s=Math.sin(a)*r;
        grain(m,ax+dx*t+ux*c+vx*s,ay+dy*t+vy*s,az+dz*t+uz*c+vz*s,pal,size,0.9);
      }
    }
  }
  function makeSleigh(){
    var m=[],side;
    for(side=-1;side<=1;side+=2){
      var z=side*0.055;
      filament(m,[[-0.175,0.075,z],[-0.155,0.022,z],[-0.09,0.006,z],
        [0.08,0.006,z],[0.16,0.022,z],[0.172,0.062,z]],HONEY,0.014,0.013);
    }
    shell(m,[0.005,0.108,0],[0.132,0.046,0.07],54,VELVET,0.015);
    filament(m,[[-0.112,0.158,0],[-0.05,0.168,0],[0.05,0.168,0],[0.122,0.158,0]],HONEY,0.013,0.014);
    grain(m,0.06,0.182,0,IVORY,0.02,0.95);
    filament(m,[[0.128,0.158,0],[0.185,0.198,0]],HONEY,0.012,0.013);
    return m;
  }
  function makeDeer(){
    var m=[],side;
    shell(m,[0,0.098,0],[0.086,0.04,0.03],32,COPPER,0.012);
    shell(m,[0.098,0.142,0],[0.029,0.027,0.023],16,SKIN,0.011);
    tube(m,[0.112,0.158,0],[0.14,0.205,0],0.007,0.0045,2,3,HONEY,0.009);
    for(side=-1;side<=1;side+=2){
      tube(m,[0.05,0.075,side*0.022],[0.062,0.0,side*0.026],0.009,0.005,2,3,COPPER,0.009);
      tube(m,[-0.055,0.075,side*0.022],[-0.07,0.0,side*0.026],0.009,0.005,2,3,COPPER,0.009);
    }
    filament(m,[[0.118,0.168,0],[0.126,0.196,0.018],[0.132,0.212,0.03]],IVORY,0.007,0.008);
    filament(m,[[0.118,0.168,0],[0.126,0.196,-0.018],[0.132,0.212,-0.03]],IVORY,0.007,0.008);
    filament(m,[[-0.082,0.105,0],[-0.11,0.075,0]],IVORY,0.007,0.008);
    return m;
  }
  return {sleigh:makeSleigh(),deer:makeDeer()};
})();
var SLEIGH_CLIMB=15,SLEIGH_FLY=5.4,SLEIGH_REST=6;

function drawSleigh(){
  var cyc=SLEIGH_CLIMB+SLEIGH_FLY+SLEIGH_REST;
  var age=(T+4)%cyc;
  if(age>=SLEIGH_CLIMB+SLEIGH_FLY) return;
  var cosY=Math.cos(rot),sinY=Math.sin(rot);
  var team=[[SLEIGH_MODELS.sleigh,0,0],[SLEIGH_MODELS.deer,0.21,-0.05],
    [SLEIGH_MODELS.deer,0.21,0.05],[SLEIGH_MODELS.deer,0.40,0]];
  var climb=age<SLEIGH_CLIMB;
  var prog=climb?age/SLEIGH_CLIMB:1;
  var baseDist=prog*ROUTE.len;
  var crest=garlandAt(1);
  for(var i=0;i<team.length;i++){
    var model=team[i][0],lead=team[i][1],lane=team[i][2];
    var px,py,pz,heading,alpha=1;
    if(climb){
      var dist=baseDist+lead*(1-0.37*prog);
      var r=routeAt(dist);
      px=r.p[0];py=r.p[1];pz=r.p[2];
      var nxt=garlandAt(clamp(r.t+0.012,0,1));
      var prv=garlandAt(clamp(r.t-0.012,0,1));
      heading=Math.atan2(nxt[2]-prv[2],nxt[0]-prv[0]);
      px-=Math.sin(heading)*lane; pz+=Math.cos(heading)*lane;
      alpha=ease01(age/1.05);
    }else{
      var u=(age-SLEIGH_CLIMB)/SLEIGH_FLY;
      px=crest[0]+u*1.7;
      py=crest[1]+u*2.0+Math.sin(u*Math.PI)*0.35;
      pz=crest[2]-u*0.75;
      heading=Math.atan2(-0.75,1.7);
      alpha=1-ease01((u-0.7)/0.3);
    }
    if(alpha<=0.01) continue;
    var ch=Math.cos(heading),sh=Math.sin(heading);
    for(var g=0;g<model.length;g++){
      var gr=model[g];
      var lx=gr.x,ly=gr.y,lz=gr.z;
      var wx=lx*ch-lz*sh+lane*0.4, wz=lx*sh+lz*ch;
      var ax=px+wx, az=pz+wz;
      var x2=ax*cosY-az*sinY, z2=ax*sinY+az*cosY;
      var wy=py+ly,k=F/(CAM+z2*cp+wy*sp);
      var sx=cx+x2*k*S, sy=cy+(wy*cp-z2*sp)*k*S;
      if(sx<-24||sx>W+24||sy<-24||sy>H+24) continue;
      var d=Math.max(0.6,gr.s*k*S*1.15);
      ctx.globalAlpha=alpha*gr.a*clamp((k-0.3)/0.4,0.4,1);
      ctx.fillStyle=gr.c;
      ctx.fillRect(sx-d*0.5,sy-d*0.5,d,d);
    }
  }
  ctx.globalAlpha=1;
}


/* ================= 片尾烟花 + 点阵祝福 ================= */
var FINALE_SECONDS=6.66, TEXT_SECONDS=4.0, TEXT_START=2.66, CENTER_START=2.36;
var finale={playing:false,elapsed:0,bursts:[],center:null,label:null};
var finaleSprites=null;

function finaleUnit(v){ return clamp(v,0,1); }
function sparkSprite(color){
  var s=document.createElement('canvas');s.width=s.height=48;
  var g=s.getContext('2d');
  var rg=g.createRadialGradient(24,24,0,24,24,24);
  rg.addColorStop(0,'#ffffff');
  rg.addColorStop(0.10,'#fff7e2');
  rg.addColorStop(0.23,color);
  rg.addColorStop(0.43,color+'38');
  rg.addColorStop(1,color+'00');
  g.fillStyle=rg;g.fillRect(0,0,48,48);
  return s;
}
function paintSpark(c,sprite,x,y,r){ c.drawImage(sprite,x-r,y-r,r*2,r*2); }
function makeFinaleBurst(x,y,start,color,sprite,scale,outer){
  var inner=Math.round(outer*0.52);
  var sparks=new Array(outer+inner),i;
  for(i=0;i<outer+inner;i++){
    var core=i>=outer, cnt=core?inner:outer;
    var angle=((i%outer)+Math.random())*(6.283185307/cnt);
    var seed=Math.random();
    var speed=core?0.27+seed*0.44:0.75+seed*0.35;
    sparks[i]={vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,
      life:0.80+Math.random()*0.90,
      size:core?2.5+seed*2.5:4+seed*3.5,seed:seed,core:core};
  }
  return {x:x,y:y,start:start,color:color,sprite:sprite,scale:scale,sparks:sparks};
}
function finalLaunch(c,age,x,y,h,color,sprite){
  var travel=easeOut(1+age/0.56);
  var rise=Math.min(h*0.38,285);
  var head=y+(1-travel)*rise;
  c.strokeStyle=color;c.lineWidth=1.35;
  c.globalAlpha=0.8*travel;
  c.beginPath();c.moveTo(x-11*(1-travel),head);c.lineTo(x-14*(1-travel),head+20*travel);c.stroke();
  for(var i=4;i>=0;i--){
    c.globalAlpha=(1-i*0.18)*travel;
    paintSpark(c,sprite,x-11*(1-travel),head+i*5,7-i*0.8);
  }
}
function finalBurst(c,b,t,w,h,radius){
  radius=radius||(Math.min(w*0.46,h*0.34,325)*b.scale);
  var age=t-b.start;
  if(age<-0.56||age>=1.70) return;
  var x=b.x*w,y=b.y*h;
  c.strokeStyle=b.color;c.lineWidth=1.35;
  if(age<0){ finalLaunch(c,age,x,y,h,b.color,b.sprite); return; }
  var travel=(1-Math.exp(-age*3.1))*radius;
  var tail=(1-Math.exp(-Math.max(0,age-0.11)*3.1))*radius;
  var fall=age*age*44;
  var bloom=1-finaleUnit(age/0.21);
  if(bloom>0){ c.globalAlpha=bloom*0.9; paintSpark(c,b.sprite,x,y,20+42*(1-bloom)); }
  for(var i=0;i<b.sparks.length;i++){
    var sp=b.sparks[i];
    if(age>=sp.life) continue;
    var px=x+sp.vx*travel, py=y+sp.vy*travel+fall;
    var bright=finaleUnit((sp.life-age)/0.53)*(0.74+0.26*Math.cos(sp.seed*32+age*24));
    c.globalAlpha=bright*0.53;
    c.beginPath();c.moveTo(x+sp.vx*tail,y+sp.vy*tail+fall-age*9);c.lineTo(px,py);c.stroke();
    c.globalAlpha=bright;
    paintSpark(c,b.sprite,px,py,sp.size);
    if(sp.core&&sp.seed>0.65&&age>0.27){
      c.globalAlpha=bright*0.70;
      paintSpark(c,b.sprite,px+sp.vx*8,py+9+age*10,2.8);
    }
  }
}
function textFontStr(size){
  return '400 '+size+'px "Long Cang","STKaiti","Kaiti SC","KaiTi","Songti SC","Noto Serif SC",Georgia,serif';
}
function wrapBlessing(text,maxWidth,size,widthOf){
  text=(text||'').trim().replace(/\s+/g,' ')||'圣诞快乐';
  if(widthOf(text)<=maxWidth*1.18) return [text];
  var chars=Array.from(text),lines=[text],best=1e9,i;
  for(i=1;i<chars.length;i++){
    var left=chars.slice(0,i).join('').trim(),right=chars.slice(i).join('').trim();
    if(!left||!right) continue;
    var penalty=/^[，、。！？；：,.!?;:]/.test(right)||(/[a-z0-9]$/i.test(chars[i-1])&&/^[a-z0-9]/i.test(chars[i]));
    var score=Math.max(widthOf(left),widthOf(right))+(penalty?size*1.35:0);
    if(score<best){best=score;lines=[left,right];}
  }
  return lines;
}
function sampleBlessing(lines,size){
  var lineH=size*1.18;
  var mask=document.createElement('canvas');
  var m=mask.getContext('2d');
  var width=0,i;
  m.font=textFontStr(size);
  for(i=0;i<lines.length;i++) width=Math.max(width,m.measureText(lines[i]).width);
  mask.width=Math.ceil(width+16);
  mask.height=Math.ceil(lineH*lines.length+size*0.36+16);
  m.font=textFontStr(size);
  m.textAlign='center';m.textBaseline='middle';
  m.lineWidth=Math.max(0.65,size*0.009);
  m.lineJoin='round';
  m.fillStyle='#ffffff';m.strokeStyle='#ffffff';
  for(i=0;i<lines.length;i++){
    var y=mask.height/2+(i-(lines.length-1)/2)*lineH;
    m.fillText(lines[i],mask.width/2,y);
    m.strokeText(lines[i],mask.width/2,y);
  }
  var data=m.getImageData(0,0,mask.width,mask.height).data;
  var points=[],step=Math.max(1,Math.sqrt(mask.width*mask.height/36000)),x,y2;
  for(y2=0;y2<mask.height;y2+=step){
    for(x=0;x<mask.width;x+=step){
      var idx=(Math.floor(y2)*mask.width+Math.floor(x))*4+3;
      if(data[idx]>120){
        points.push([x-mask.width/2+(Math.random()-0.5)*step,
          y2-mask.height/2+(Math.random()-0.5)*step,Math.random()]);
      }
    }
  }
  return {points:points,height:lineH*lines.length};
}
function buildBlessingLabel(msg,w,h){
  var preferred=Math.min(w*0.125,h*0.132,118);
  var maxWidth=w*0.86;
  var probe=document.createElement('canvas');
  var pctx=probe.getContext('2d');
  pctx.font=textFontStr(preferred);
  var widthOf=function(t){return pctx.measureText(t).width;};
  var lines=wrapBlessing(msg,maxWidth,preferred,widthOf);
  var widest=0,i;
  for(i=0;i<lines.length;i++) widest=Math.max(widest,widthOf(lines[i]));
  var size=Math.min(preferred,preferred*maxWidth/Math.max(1,widest),h*0.65/(1.18*lines.length+0.30));
  var label=sampleBlessing(lines,size);
  label.y=h*0.49;
  return label;
}
function finalBlessing(c,label,w,h,age,alpha){
  var release=finaleUnit((age-TEXT_SECONDS+1.05)/1.05);
  var flash=Math.exp(-age*5);
  var expansion=1-0.16*flash;
  var centerY=h*0.49;
  c.fillStyle='#fff7e2';
  for(var i=0;i<label.points.length;i++){
    var pt=label.points[i],x=pt[0],y=pt[1],seed=pt[2];
    var angle=seed*6.283185307;
    var px=w/2+x*expansion+Math.cos(angle)*release*38;
    var py=centerY+y*expansion+(16+Math.sin(angle)*31)*release;
    var size=0.90+seed*0.80;
    var twinkle=0.72+0.27*Math.cos(age*5+seed*31);
    c.globalAlpha=Math.min(1,alpha*twinkle*(1+0.26*flash));
    c.fillRect(px-size*0.5,py-size*0.5,size,size);
  }
}
function playFinale(){
  if(!finaleSprites){
    finaleSprites={amber:sparkSprite('#ffb54b'),rose:sparkSprite('#ff826f'),
      blue:sparkSprite('#a2bbff'),pearl:sparkSprite('#e9a9ff')};
  }
  var S=finaleSprites;
  finale.bursts=[
    makeFinaleBurst(0.17,0.25,0.54,'#ffc877',S.amber,1.03,104),
    makeFinaleBurst(0.80,0.21,0.72,'#b9caff',S.blue,0.94,104),
    makeFinaleBurst(0.31,0.40,0.94,'#ffad92',S.rose,0.85,104),
    makeFinaleBurst(0.71,0.43,1.14,'#ffd082',S.amber,1.06,104),
    makeFinaleBurst(0.105,0.51,1.47,'#b9caff',S.blue,0.69,104),
    makeFinaleBurst(0.89,0.55,1.67,'#f2bdff',S.pearl,0.81,104)
  ];
  finale.center=makeFinaleBurst(0.5,0.49,CENTER_START,'#ffd082',S.amber,1.0,304);
  finale.label=buildBlessingLabel(st.msg||'',W,H);
  finale.elapsed=0;
  finale.playing=true;
}
function drawFinale(dt){
  if(!finale.playing) return;
  finale.elapsed+=dt;
  if(finale.elapsed>=FINALE_SECONDS){ finale.playing=false; return; }
  var w=W,h=H;
  ctx.save();
  ctx.globalCompositeOperation='lighter';
  var i;
  for(i=0;i<finale.bursts.length;i++) finalBurst(ctx,finale.bursts[i],finale.elapsed,w,h);
  finalBurst(ctx,finale.center,finale.elapsed,w,h,Math.min(w*0.47,h*0.59,460));
  var age=finale.elapsed-TEXT_START;
  if(age>=0&&finale.label){
    var ignition=0.48+0.52*finaleUnit(age/0.22);
    var alpha=ignition*finaleUnit((TEXT_SECONDS-age)/1.05);
    finalBlessing(ctx,finale.label,w,h,age,alpha);
  }
  ctx.restore();
  ctx.globalAlpha=1;
}
document.getElementById('btnFire').addEventListener('click',function(){ playFinale(); });

/* ================= 启动 ================= */
loadState();
renderText();
/* 只读测试钩子：视角状态 */
window.__view=function(){
  return {rot:rot,pitch:pitch,pitchT:pitchT,zoom:ZOOM,zoomT:zoomT,spinning:T>dragUntil};
};
buildBackdrop();
applyCards();
resize();
requestAnimationFrame(frame);

/* 若文件里内嵌了照片，直接加载 */
(function(){
  try{
    var el=document.getElementById('photosData');
    var raw=el?el.textContent.trim():'';
    if(raw&&raw!=='[]'){
      var urls=JSON.parse(raw);
      if(urls&&urls.length) loadPhotoUrls(urls);
    }
  }catch(e){}
})();

setTimeout(function(){
  if(!musicOn&&!st.to) toast('点 📷 放照片 · ✎ 写祝福 · ❄ 雾上写字 · ♪ 开音乐',4600);
  else if(!musicOn) toast('点 ♪ 开启背景音乐',3000);
},5200);

})();
