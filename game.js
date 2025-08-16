(() => {
  const TAU = Math.PI*2;
  const rand=(a,b)=>a+Math.random()*(b-a);
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const dist2=(x1,y1,x2,y2)=>{let dx=x2-x1,dy=y2-y1;return dx*dx+dy*dy};
  const COLORS = { bg1:"#0b1020", bg2:"#151a2f", player:"#7dd3fc", enemy:"#f472b6", enemy2:"#fb7185",
                   projectile:"#fbbf24", gem:"#34d399", hp:"#22d3ee", text:"#e5e7eb", star:"#a78bfa" };

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  let actx, muted=false;
  function ensureAudio(){ if(!actx){ actx = new AudioCtx(); } }
  function env(duration=0.15, attack=0.005, decay=0.12){
    ensureAudio();
    const now = actx.currentTime;
    const g = actx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(0.9, now + attack);
    g.gain.exponentialRampToValueAtTime(0.001, now + attack + decay);
    setTimeout(()=>g.disconnect(), (duration+0.2)*1000);
    return g;
  }
  function b(freq=600, type='square', dur=0.15){
    if(muted) return;
    ensureAudio();
    const o = actx.createOscillator();
    o.type = type; o.frequency.value = freq;
    const g = env(dur);
    o.connect(g).connect(actx.destination);
    o.start(); o.stop(actx.currentTime + dur);
  }
  const sfx = {
    pew(){ b(900,'square',0.08); },
    hit(){ b(180,'sawtooth',0.12); },
    lvl(){ b(600,'triangle',0.12); setTimeout(()=>b(900,'triangle',0.12),120); },
    gem(){ b(1200,'sine',0.05); },
    dash(){ b(400,'square',0.05); setTimeout(()=>b(700,'square',0.05),50); },
    toast(){ b(1000,'triangle',0.06); }
  };
  window.addEventListener('touchstart', ensureAudio, {once:true, passive:true});
  window.addEventListener('mousedown', ensureAudio, {once:true});

  const DEFAULT_UPGRADES = [
    { key: "firerate", name: "Haste", desc: "-12% fire cooldown", apply: (p)=> p.fireCooldown*=0.88 },
    { key: "projSpeed", name: "Ballistics", desc: "+15% projectile speed", apply: (p)=> p.projectileSpeed*=1.15 },
    { key: "damage", name: "Sharpshot", desc: "+1 projectile damage", apply: (p)=> p.damage+=1 },
    { key: "multishot", name: "Forked Shot", desc: "+1 projectile per volley", apply: (p)=> p.multishot+=1 },
    { key: "movespeed", name: "Zoomies", desc: "+12% move speed", apply: (p)=> p.moveSpeed*=1.12 },
    { key: "regen", name: "Vital Spark", desc: "+0.5 HP/sec regen", apply: (p)=> p.regen+=0.5 },
    { key: "pierce", name: "Piercing", desc: "+1 projectile pierce", apply: (p)=> p.pierce+=1 },
    { key: "spread", name: "Wider Arc", desc: "+10° firing spread", apply: (p)=> p.spread += 10 * Math.PI/180 },
    { key: "star", name: "Starlings", desc: "+1 orbiting star (melee)", apply: (p)=> p.stars=Math.min(6,(p.stars||1)+1) },
    { key: "dash", name: "Shorter Dash CD", desc: "-15% dash cooldown", apply: (p)=> p.dashCd*=0.85 },
  ];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d', { alpha: false });
  let dpr = Math.min(2, window.devicePixelRatio || 1);
  function resize(){ const r=canvas.getBoundingClientRect(); canvas.width=Math.floor(r.width*dpr); canvas.height=Math.floor(r.height*dpr); }
  new ResizeObserver(resize).observe(canvas); resize();

  let keys={}; document.addEventListener('keydown',e=>keys[e.key.toLowerCase()]=true);
  document.addEventListener('keyup',e=>keys[e.key.toLowerCase()]=false);

  const stickZone=document.getElementById('stickZone'); const stickNub=document.getElementById('stickNub');
  let stickActive=false, stickVec={x:0,y:0}, lastTap=0;
  function setNub(x,y){ stickNub.style.transform=`translate(${x}px,${y}px)`;}
  function resetStickUI(){ stickNub.style.left='50%'; stickNub.style.top='50%'; stickNub.style.transform='translate(-50%,-50%)';}
  function handleTouchStart(e){ e.preventDefault(); const now=performance.now(); if(now-lastTap<260) doDash(); lastTap=now; stickActive=true; }
  function handleTouchMove(e){ if(!stickActive) return; e.preventDefault(); const r=stickZone.getBoundingClientRect(); const t=(e.touches?e.touches[0]:e);
    let x=t.clientX-r.left-r.width/2, y=t.clientY-r.top-r.height/2; const m=Math.hypot(x,y)||1; const max=r.width*0.35; x=x/m*Math.min(m,max); y=y/m*Math.min(m,max);
    setNub(x+r.width/2, y+r.height/2); stickVec={x:x/max, y:y/max}; }
  function handleTouchEnd(e){ e.preventDefault(); stickActive=false; stickVec={x:0,y:0}; resetStickUI(); }
  ['touchstart','mousedown'].forEach(ev=>stickZone.addEventListener(ev,handleTouchStart,{passive:false}));
  ['touchmove','mousemove'].forEach(ev=>stickZone.addEventListener(ev,handleTouchMove,{passive:false}));
  ['touchend','mouseup','mouseleave','touchcancel'].forEach(ev=>stickZone.addEventListener(ev,handleTouchEnd,{passive:false}));

  const S={ w:960,h:540,time:0,
    player:{x:480,y:270,r:12,speed:180,hp:100,maxHp:100,invuln:0},
    params:{moveSpeed:1,fireCooldown:0.6,fireTimer:0,projectileSpeed:420,projectileLife:2.2,damage:2,multishot:1,spread:8*Math.PI/180,regen:0.2,pierce:0,
            stars:1, dashCd:3.0, dashPow:320, dashInv:0.4},
    xp:0,level:1,nextLevel:20,enemies:[],projectiles:[],gems:[],spawnTimer:0,
    stars:[], dashTimer:0, combo:1, comboFill:0, score:0,
    toastsCb:null, uiCb:null
  };
  let paused=false, dead=false;

  function ui(){ S.uiCb && S.uiCb({ combo:S.combo, comboFill:S.comboFill, dashReady:S.dashTimer<=0 }); }
  function toast(msg){ S.toastsCb && S.toastsCb(msg); sfx.toast(); }

  // API + ready event
  const listeners={levelup:null};
  function reset(){ Object.assign(S.player,{x:480,y:270,hp:100,maxHp:100,invuln:0});
    Object.assign(S.params,{moveSpeed:1,fireCooldown:0.6,fireTimer:0,projectileSpeed:420,projectileLife:2.2,damage:2,multishot:1,spread:8*Math.PI/180,regen:0.2,pierce:0,stars:1,dashCd:3.0,dashPow:320,dashInv:0.4});
    S.xp=0;S.level=1;S.nextLevel=20;S.enemies=[];S.projectiles=[];S.gems=[];S.spawnTimer=0;S.time=0;S.stars=[];S.dashTimer=0;S.combo=1;S.comboFill=0;S.score=0; paused=false; dead=false;
    toast('Good luck!'); ui();
  }
  function doDash(){ if(S.dashTimer>0) return; S.dashTimer=S.params.dashCd; S.player.invuln=Math.max(S.player.invuln,S.params.dashInv);
    const dir = (Math.abs(stickVec.x)+Math.abs(stickVec.y)>0.01)? stickVec :
                { x:(keys['arrowright']||keys['d'])?1:(keys['arrowleft']||keys['a'])?-1:0, y:(keys['arrowdown']||keys['s'])?1:(keys['arrowup']||keys['w'])?-1:0 };
    const mag = Math.hypot(dir.x,dir.y)||1; const nx=dir.x/mag, ny=dir.y/mag;
    S.player.x = clamp(S.player.x + nx*S.params.dashPow, 20, S.w-20);
    S.player.y = clamp(S.player.y + ny*S.params.dashPow, 20, S.h-20);
    sfx.dash(); toast('Dash!'); ui();
  }
  const API = { togglePause:()=>{paused=!paused;}, reset, onLevelUp:(cb)=>{listeners.levelup=cb;}, dash:doDash,
                onUIUpdate:(cb)=>{ S.uiCb = cb; }, onToast:(cb)=>{ S.toastsCb = cb; } };
  window.nightfallAPI = API;
  window.dispatchEvent(new Event('nightfall-ready'));
  reset();

  function presentLevelUp(){ const options=DEFAULT_UPGRADES.slice().sort(()=>Math.random()-0.5).slice(0,3); paused=true; sfx.lvl();
    listeners.levelup && listeners.levelup(options,(key)=>{ const f=DEFAULT_UPGRADES.find(u=>u.key===key); if(f){ f.apply(S.params,S); sfx.lvl(); } paused=false; ui(); }); }

  function step(dt){ if(paused||dead) return; S.time+=dt; const P=S.player, par=S.params;
    if(par.regen>0) P.hp=Math.min(P.maxHp,P.hp+par.regen*dt); if(P.invuln>0) P.invuln-=dt;
    if(S.dashTimer>0){ S.dashTimer-=dt; if(S.dashTimer<0) S.dashTimer=0; }
    // combo decay
    S.comboFill = Math.max(0, S.comboFill - dt*0.35);
    if(S.comboFill<=0.001) S.combo = Math.max(1, S.combo - 0.1*dt);
    // Input
    let vx=0,vy=0; if(keys['w']||keys['arrowup']) vy-=1; if(keys['s']||keys['arrowdown']) vy+=1; if(keys['a']||keys['arrowleft']) vx-=1; if(keys['d']||keys['arrowright']) vx+=1;
    if(Math.abs(stickVec.x)+Math.abs(stickVec.y)>0.01){ vx=stickVec.x; vy=stickVec.y; }
    const m=Math.hypot(vx,vy)||1; vx/=m; vy/=m; P.x=clamp(P.x+vx*P.speed*par.moveSpeed*dt,20,S.w-20); P.y=clamp(P.y+vy*P.speed*par.moveSpeed*dt,20,S.h-20);
    // Orbiting stars
    const need = par.stars||0;
    while(S.stars.length<need) S.stars.push({a:Math.random()*TAU, r:22, dmg:2, speed:2.4});
    while(S.stars.length>need) S.stars.pop();
    for(let i=0;i<S.stars.length;i++){ const st=S.stars[i]; st.a += st.speed*dt + i*0.001; }
    // Firing
    par.fireTimer-=dt; if(par.fireTimer<=0){ par.fireTimer=par.fireCooldown;
      let target=null,best=Infinity; for(const e of S.enemies){ const d=dist2(P.x,P.y,e.x,e.y); if(d<best){best=d;target=e;} }
      const ang= target?Math.atan2(target.y-P.y,target.x-P.x):Math.random()*Math.PI*2;
      const shots=par.multishot, spread=par.spread*(shots-1);
      for(let i=0;i<shots;i++){ const a=ang-spread/2+par.spread*i+(Math.random()*0.04-0.02);
        S.projectiles.push({x:P.x,y:P.y,vx:Math.cos(a)*par.projectileSpeed,vy:Math.sin(a)*par.projectileSpeed,life:par.projectileLife,dmg:par.damage,r:3.5,pierce:par.pierce});
        sfx.pew();
      }
    }
    // Spawn enemies
    S.spawnTimer-=dt; if(S.spawnTimer<=0){ S.spawnTimer=Math.max(0.2,1.1-S.time*0.01);
      const count=1+Math.floor(S.time/14); for(let i=0;i<count;i++){ const edge=Math.floor(Math.random()*4); let x=0,y=0;
        if(edge===0){x=-20;y=Math.random()*S.h;} if(edge===1){x=S.w+20;y=Math.random()*S.h;}
        if(edge===2){x=Math.random()*S.w;y=-20;} if(edge===3){x=Math.random()*S.w;y=S.h+20;}
        const fast=Math.random()<Math.min(0.45,0.1+S.time*0.0025); const r=fast?10:14, speed=(fast?90:60)+S.time*1.2, hp=fast?(6+S.time*0.22):(12+S.time*0.32);
        S.enemies.push({x,y,r,speed,hp,maxHp:hp,type:fast?2:1,knock:0}); }
    }
    for(const e of S.enemies){ const dx=P.x-e.x,dy=P.y-e.y,d=Math.hypot(dx,dy)||1; e.x+=dx/d*e.speed*dt*(e.knock>0?0.35:1); e.y+=dy/d*e.speed*dt*(e.knock>0?0.35:1); if(e.knock>0) e.knock-=dt; }
    for(const pr of S.projectiles){ pr.x+=pr.vx*dt; pr.y+=pr.vy*dt; pr.life-=dt; }
    // Projectile collisions
    for(const pr of S.projectiles){ if(pr.life<=0) continue; for(const e of S.enemies){ if(e.hp<=0) continue; const rsum=e.r+pr.r;
        if(dist2(pr.x,pr.y,e.x,e.y)<=rsum*rsum){ e.hp-=pr.dmg; e.knock=0.1; pr.pierce-=1; sfx.hit(); if(pr.pierce<0){ pr.life=0; break; } } } }
    // Stars collisions
    for(const st of S.stars){ const sx=P.x+Math.cos(st.a)*st.r*2.2, sy=P.y+Math.sin(st.a)*st.r*2.2;
      for(const e of S.enemies){ if(e.hp<=0) continue; const rsum=e.r+6;
        if(dist2(sx,sy,e.x,e.y)<=rsum*rsum){ e.hp-=st.dmg*dt*10; } } }
    S.projectiles=S.projectiles.filter(p=>p.life>0 && p.x>-50 && p.x<S.w+50 && p.y>-50 && p.y<S.h+50);
    const left=[]; let kills=0;
    for(const e of S.enemies){ if(e.hp>0){ left.push(e); continue; } S.gems.push({x:e.x,y:e.y,v:(e.type===2?3:5),size:8}); S.score += Math.ceil((e.type===2?5:10)*S.combo);
      kills++; S.combo = Math.min(5, S.combo + 0.15); S.comboFill = Math.min(1, S.comboFill + 0.35);
    }
    if(kills>0){ if(S.score>=1000) toast('Score 1,000!'); }
    S.enemies=left;
    // Gems
    for(const g of S.gems){ const d2v=dist2(P.x,P.y,g.x,g.y);
      if(d2v<25*25){ S.xp+=g.v; g.v=0; sfx.gem(); }
      else if(d2v<140*140){ const dx=P.x-g.x,dy=P.y-g.y,d=Math.hypot(dx,dy)||1; g.x+=dx/d*160*dt; g.y+=dy/d*160*dt; } }
    S.gems=S.gems.filter(g=>g.v>0);
    // Contact damage
    for(const e of S.enemies){ const rsum=e.r+S.player.r+2; if(dist2(P.x,P.y,e.x,e.y)<=rsum*rsum){ if(P.invuln<=0){ P.hp-=10; P.invuln=0.5; sfx.hit(); if(P.hp<=0){ dead=true; paused=true; toast('You Died'); } } } }
    // Level up
    if(S.xp>=S.nextLevel){ S.level+=1; S.xp-=S.nextLevel; S.nextLevel=Math.floor(S.nextLevel*1.25+5); presentLevelUp(); if(S.level===2) toast('Level 2!'); }
    // Render
    const dpr=Math.min(2,window.devicePixelRatio||1); const vw=canvas.width/dpr, vh=canvas.height/dpr;
    const sx=x=>x*(vw/960), sy=y=>y*(vh/540), sr=r=>r*(vw/960);
    ctx.save(); ctx.clearRect(0,0,canvas.width,canvas.height); ctx.scale(dpr,dpr);
    const g=ctx.createLinearGradient(0,0,0,canvas.height); g.addColorStop(0,'#0b1020'); g.addColorStop(1,'#151a2f'); ctx.fillStyle=g; ctx.fillRect(0,0,vw,vh);
    ctx.save(); ctx.globalAlpha=0.25; ctx.fillStyle='white'; for(let i=0;i<90;i++){ const x=(i*97.7+(S.time*10))%vw; const y=(i*53.1+(S.time*22))%vh; ctx.fillRect(x,y,1,1);} ctx.restore();
    function glow(x,y,r,fill){ ctx.save(); ctx.beginPath(); ctx.shadowColor=fill; ctx.shadowBlur=20; ctx.fillStyle=fill; ctx.arc(x,y,r,0,Math.PI*2); ctx.fill(); ctx.restore(); }
    for(const g2 of S.gems){ ctx.save(); ctx.translate(sx(g2.x), sy(g2.y)); ctx.rotate(Math.PI/4); ctx.shadowColor=COLORS.gem; ctx.shadowBlur=12; ctx.fillStyle=COLORS.gem; const s=sr(g2.size); ctx.fillRect(-s/2,-s/2,s,s); ctx.restore(); }
    for(const pr2 of S.projectiles){ glow(sx(pr2.x),sy(pr2.y),Math.max(2,sr(pr2.r)),COLORS.projectile); }
    for(const e2 of S.enemies){ glow(sx(e2.x),sy(e2.y),Math.max(3,sr(e2.r)), e2.type===2?COLORS.enemy2:COLORS.enemy); }
    for(let i=0;i<S.stars.length;i++){ const st=S.stars[i]; const px=sx(P.x)+Math.cos(st.a)*sr(28), py=sy(P.y)+Math.sin(st.a)*sr(28); glow(px,py,sr(5),COLORS.star); }
    glow(sx(S.player.x),sy(S.player.y),Math.max(4,sr(S.player.r)),COLORS.player);
    function bar(x,y,w,h,t,color,bg='rgba(255,255,255,0.12)'){ ctx.save(); ctx.fillStyle=bg; ctx.fillRect(x,y,w,h); ctx.fillStyle=color; ctx.fillRect(x,y,Math.max(0,Math.min(w*t,w)),h); ctx.restore(); }
    bar(16,12,vw-32,10,S.player.hp/S.player.maxHp,COLORS.hp); bar(16,vh-22,vw-32,8,S.xp/Math.max(1,S.nextLevel),COLORS.gem);
    ctx.fillStyle=COLORS.text; ctx.font='600 14px ui-sans-serif, system-ui, -apple-system'; ctx.fillText(`LV ${S.level}  •  Score ${Math.floor(S.score)}  •  Combo x${S.combo.toFixed(1)}`, 20, vh-30);
    ctx.restore();
    ui();
  }

  let last = performance.now();
  function loop(now){ const dt=Math.min(0.033,(now-last)/1000); last=now; step(dt); requestAnimationFrame(loop); }
  requestAnimationFrame(loop);
})();