/* v6.6 年级难度加成：已毕业年级越多，野外怪等级越高 */
function gradeLv(){ return (window.RPG_GRADES && window.RPG_GRADES.gradeLvBonus) ? window.RPG_GRADES.gradeLvBonus() : 0; }

/* ============================================================
 * 知识大陆 · 知识远征  —  地图探索
 * Canvas 俯视地图 / 碰撞 / 虚拟摇杆 / 随机遇敌 / 交互触发
 * ============================================================ */
'use strict';
var D = window.RPG_DATA, E = window.RPG_ENGINE;
var MAP = D.MAP_CFG;

var World = {
  canvas:null, ctx:null, tile:MAP.tile,
  px:0, py:0,               // 玩家格坐标（浮点，用于平滑移动）
  camX:0, camY:0,           // 相机左上角（像素）
  viewW:0, viewH:0,
  keys:{}, joy:{x:0,y:0},
  moving:false, moveTimer:0,
  vx:0, vy:0,               // 平滑速度（格/秒），带惯性
  walkPhase:0,              // 行走动画相位
  footDust:[],              // 脚步尘粒
  obstacles:{},             // 'x,y' -> true
  chests:{},                // 剩余宝箱 key -> {x,y}
  encounterCooldown:0,
  running:false, enabled:false,
  onEncounter:null, onTalk:null, onChest:null, onBoss:null,
  toast:null, toastTimer:0,
  playerSprite:'🧑',
  lastDir:'down',
  imgCache:{},            // 图片缓存：路径 -> Image
  mobs:[],                // 地图上可见的野生怪物 [{key,x,y,img,phase}]
  mobRespawn:{},          // 怪物击杀后重生计时 key->时间戳
  combatGraceUntil:0      // v6.7 脱战保护：战后一段时间（毫秒时间戳）内不再触发任何遇敌
};

function key(x,y){ return x+','+y; }

/* 区域是否已探索（迷雾未探索区域不遇敌、不显示怪物）。v6.7 提取为共用方法。 */
World.zoneKnown = function(id){
  if (!E.S || !E.S.explored) return true;
  var cur=this.zoneAt(Math.round(this.px),Math.round(this.py));
  return !!E.S.explored[id] || (cur&&cur.id===id);
};

World.init = function(canvas){
  this.canvas = canvas; this.ctx = canvas.getContext('2d');
  this.buildObstacles();
  /* 烘焙整张地图美术底图（一次绘制，运行时零成本） */
  if (window.RPG_MAPART) window.RPG_MAPART.build(this.obstacles);
  this.resetToSave();
  this.buildMobs();
  this.preloadImages();
  this.bindInput();
  this.resize();
  var self=this;
  window.addEventListener('resize', function(){ self.resize(); });
};
/* 预加载 NPC/怪物图片 */
World.preloadImages = function(){
  var self=this;
  /* v6.4.7：轻量缩略图预加载 + 失败自动重试（最多 3 次），确保 NPC/怪物图能真正加载出来。
   * 地图每帧重绘，图片一旦 load 成功下一帧即显示真实图片，不再依赖 emoji 兜底。 */
  function load(src, retries){
    if(self.imgCache[src] && self.imgCache[src]._ok) return;
    var im=new Image(); im._tries=(retries||0)+1;
    im.onload=function(){ im._ok=true; };
    im.onerror=function(){
      if(im._tries<3){ var again=new Image(); again._tries=im._tries; again.src=src;
        again.onload=function(){again._ok=true;}; again.onerror=im.onerror; self.imgCache[src]=again;
        setTimeout(function(){ again.src=src+'&retry='+im._tries; },400*im._tries);
      }
    };
    self.imgCache[src]=im; im.src=src;
  }
  var hero=D.npcImg({img:'player-hero.png'});
  load(hero);
  this._heroSrc=hero;
  MAP.npcs.forEach(function(n){ load(D.npcImg(n)); });
  D.MONSTERS.concat(D.BOSSES).forEach(function(m){ load(D.monsterImg(m)); });
};
/* 在地图上按区域生成可见怪物（固定点位，确定性）
 * v6.7：怪物密度下调（每区 3 只）+ 最小间距 5 格，避免扎堆导致「卡在两怪中间反复战斗」。
 * 同时更严格避开村庄安全区与 NPC/Boss 站位。 */
World.buildMobs = function(){
  this.mobs=[];
  var self=this;
  function h(x,y,s){ var n=Math.sin(x*127.1+y*311.7+(s||0)*74.7)*43758.5453; return n-Math.floor(n); }
  function farFromOthers(x,y){
    return self.mobs.every(function(m){ return Math.abs(m.x-x)+Math.abs(m.y-y)>=5; });
  }
  function nearSpecial(x,y){
    if (Math.abs(x-20)<=8 && y>=34) return true;                   // 村庄安全区
    if (MAP.npcs.some(function(n){return Math.abs(n.x-x)<=2&&Math.abs(n.y-y)<=2;})) return true;
    if (MAP.bosses.some(function(b){return Math.abs(b.x-x)<=2&&Math.abs(b.y-y)<=2;})) return true;
    return false;
  }
  MAP.zones.forEach(function(z){
    if (!z.monsters.length) return;
    var count = 3;  // v6.7：由 5~6 下调为 3，全图约 24 只，密度更合理
    var attempts=0;
    var placed=0;
    while(placed<count && attempts<40){
      attempts++;
      var i=placed+attempts*0.13;
      var x=z.x0+Math.floor(h(i,1,z.id)*(z.x1-z.x0));
      var y=z.y0+Math.floor(h(i,2,z.id)*(z.y1-z.y0));
      if(self.blocked(x,y) || nearSpecial(x,y) || !farFromOthers(x,y)) continue;
      var mk=z.monsters[Math.floor(h(i,3,z.id)*z.monsters.length)];
      self.mobs.push({ key:mk, x:x, y:y, phase:h(i,4,z.id)*6 });
      placed++;
    }
  });
};
World.resize = function(){
  var stage = document.getElementById('worldStage');
  var w = stage ? stage.clientWidth : 0;
  var h = stage ? stage.clientHeight : 0;
  /* v6.2.1：布局未稳时 clientWidth/Height 可能为 0，回退到窗口尺寸，
   * 避免 canvas 被设成 0×0 导致主画面永久空白（小地图是独立 canvas 不受影响）。 */
  if (!w || !h){ w = window.innerWidth||375; h = window.innerHeight||667; }
  this.viewW = w; this.viewH = h;
  var dpr = Math.min(2, window.devicePixelRatio||1);
  this.canvas.width = w*dpr; this.canvas.height = h*dpr;
  this.canvas.style.width = w+'px'; this.canvas.style.height = h+'px';
  this.ctx.setTransform(dpr,0,0,dpr,0,0);
  /* v6.4.6：测量 HUD 实际高度（按钮可能因小屏换行成两行），写入 CSS 变量，
   * 让任务条与队伍栏始终位于按钮下方，不再遮挡"换宠/天赋/队伍"等按钮。 */
  this.relayoutHUD();
  this.updateCam();
};
World.relayoutHUD = function(){
  var hud=document.getElementById('hud');
  if(!hud) return;
  var hh=hud.offsetHeight||44;
  document.documentElement.style.setProperty('--hud-h', Math.round(hh)+'px');
  /* 首帧字体/布局可能未稳，延迟复测一次确保按钮换行后的高度被捕获 */
  if(!this._hudRelaid){
    this._hudRelaid=true;
    var self=this;
    setTimeout(function(){ var h2=hud.offsetHeight||44; document.documentElement.style.setProperty('--hud-h',Math.round(h2)+'px'); },300);
  }
};
World.buildObstacles = function(){
  this.obstacles = {};
  /* 确定性伪随机障碍：树/石头/水，靠 hash 保证每次一致 */
  function hash(x,y){ var n=x*374761393+y*668265263; n=(n^(n>>13))*1274126177; return ((n^(n>>16))>>>0)/4294967296; }
  var self=this;
  function zoneId(x,y){
    for(var zi=0;zi<MAP.zones.length;zi++){ var zz=MAP.zones[zi];
      if(y>=zz.y0&&y<zz.y1&&x>=zz.x0&&x<zz.x1) return zz.id; }
    return 0;
  }
  function obType(x,y){
    var zid=zoneId(x,y), tc=(zid===0||zid===1)?0.78:(zid===4?0.5:0.28);
    return hash(x+99,y)<tc?'🌳':'🪨';
  }
  function walkable(x,y){ return x>=0&&y>=0&&x<MAP.cols&&y<MAP.rows&&!self.obstacles[key(x,y)]; }
  /* 1) 生成基础障碍（村庄安全区清空） */
  for (var y=0;y<MAP.rows;y++) for (var x=0;x<MAP.cols;x++){
    if (Math.abs(x-20)<=8 && y>=36) continue;
    if (hash(x,y) < 0.062) this.obstacles[key(x,y)] = obType(x,y);
  }
  /* 2) 清出任务目标周围的空地：宝箱要能踩到、NPC/Boss 要能走进 2 格交互半径。
   * v7.2：原来只清目标所在格，周围树石会把目标围死 —— 这是「树卡住任务」的根因。 */
  function clearAround(cx,cy,r){
    for(var dx=-r;dx<=r;dx++) for(var dy=-r;dy<=r;dy++)
      if(Math.abs(dx)+Math.abs(dy)<=r+1) delete self.obstacles[key(cx+dx,cy+dy)];
  }
  MAP.npcs.forEach(function(n){ clearAround(n.x,n.y,2); });
  MAP.bosses.forEach(function(b){ clearAround(b.x,b.y,2); });
  MAP.chests.forEach(function(c){ clearAround(c.x,c.y,2); });
  clearAround(MAP.spawn.x, MAP.spawn.y, 2);

  /* 3) BFS from spawn；若目标仍不可达，挖一条到 spawn 的 L 形通道 */
  function flood(){
    var seen={}, q=[[MAP.spawn.x,MAP.spawn.y]]; seen[key(MAP.spawn.x,MAP.spawn.y)]=1;
    while(q.length){ var cur=q.shift(), x=cur[0], y=cur[1];
      [[1,0],[-1,0],[0,1],[0,-1]].forEach(function(d){ var nx=x+d[0],ny=y+d[1],k=key(nx,ny);
        if(walkable(nx,ny)&&!seen[k]){ seen[k]=1; q.push([nx,ny]); } }); }
    return seen;
  }
  function carveTo(x,y){
    var cx=x,cy=y,guard=0;
    while((cx!==MAP.spawn.x||cy!==MAP.spawn.y)&&guard++<600){
      if(cx!==MAP.spawn.x) cx+=cx<MAP.spawn.x?1:-1;
      else if(cy!==MAP.spawn.y) cy+=cy<MAP.spawn.y?1:-1;
      delete self.obstacles[key(cx,cy)];
    }
  }
  var seen=flood();
  MAP.chests.forEach(function(c){ if(!seen[key(c.x,c.y)]) carveTo(c.x,c.y); });
  MAP.npcs.forEach(function(n){ if(!seen[key(n.x,n.y)]) carveTo(n.x,n.y); });
  MAP.bosses.forEach(function(b){ if(!seen[key(b.x,b.y)]) carveTo(b.x,b.y); });

  /* 4) 填平孤立空地：从 spawn 不可达且非障碍的格子变成障碍，
   *    消除「看得见走不到」的死区，避免宠物流落孤岛或玩家被困。 */
  seen=flood();
  for (var yy=0;yy<MAP.rows;yy++) for (var xx=0;xx<MAP.cols;xx++){
    if(!seen[key(xx,yy)] && !self.obstacles[key(xx,yy)]) self.obstacles[key(xx,yy)]=obType(xx,yy);
  }
};
World.resetToSave = function(){
  var S=E.S||E.load();
  this.px = S ? S.player.x : MAP.spawn.x;
  this.py = S ? S.player.y : MAP.spawn.y;
  this.vx=0; this.vy=0; this.moving=false; this.footDust=[]; this.joy.x=0; this.joy.y=0;
  this.chests = {};
  var self=this;
  MAP.chests.forEach(function(c,i){ if(!(S&&S.chestsOpened[i])) self.chests[i]={x:c.x,y:c.y}; });
  this.updateCam();
};
World.savePos = function(){
  if (!E.S) return;
  E.S.player.x = Math.round(this.px);
  E.S.player.y = Math.round(this.py);
  E.save();
};

World.bindInput = function(){
  var self=this;
  /* 键盘 */
  window.addEventListener('keydown', function(e){
    var k=e.key.toLowerCase();
    if (['arrowup','arrowdown','arrowleft','arroww','w','a','s','d'].indexOf(k)>=0){ self.keys[k]=1; e.preventDefault(); }
  });
  window.addEventListener('keyup', function(e){ self.keys[e.key.toLowerCase()]=0; });
  /* 虚拟摇杆 */
  var base=document.getElementById('joyBase'), knob=document.getElementById('joyKnob');
  if (base){
    var rect, active=false;
    var move=function(cx,cy){
      var r=base.getBoundingClientRect();
      var dx=cx-(r.left+r.width/2), dy=cy-(r.top+r.height/2);
      var max=r.width*0.42, len=Math.sqrt(dx*dx+dy*dy);
      if(len>max){dx=dx/len*max;dy=dy/len*max;}
      self.joy.x=dx/max; self.joy.y=dy/max;
      knob.style.transform='translate('+dx+'px,'+dy+'px)';
    };
    base.addEventListener('touchstart',function(e){active=true;var t=e.touches[0];move(t.clientX,t.clientY);e.preventDefault();},{passive:false});
    base.addEventListener('touchmove',function(e){if(active){var t=e.touches[0];move(t.clientX,t.clientY);e.preventDefault();}},{passive:false});
    var end=function(){active=false;self.joy.x=0;self.joy.y=0;knob.style.transform='translate(0,0)';};
    base.addEventListener('touchend',end); base.addEventListener('touchcancel',end);
    /* 鼠标也支持（桌面调试） */
    base.addEventListener('mousedown',function(e){active=true;move(e.clientX,e.clientY);});
    window.addEventListener('mousemove',function(e){if(active)move(e.clientX,e.clientY);});
    window.addEventListener('mouseup',end);
  }
  /* 交互键 */
  var act=document.getElementById('btnAction');
  if (act) act.addEventListener('click', function(){ self.interact(); });
};

World._camTarget = function(){
  var t=this.tile;
  var targetX = this.px*t - this.viewW/2 + t/2;
  var targetY = this.py*t - this.viewH/2 + t/2;
  targetX = Math.max(0, Math.min(MAP.cols*t - this.viewW, targetX));
  targetY = Math.max(0, Math.min(MAP.rows*t - this.viewH, targetY));
  return {x:targetX, y:targetY};
};
/* 瞬间对齐（读档/传送时用） */
World.updateCam = function(){
  var p=this._camTarget(); this.camX=p.x; this.camY=p.y;
};
/* 平滑跟随：相机以缓动追赶玩家，画面更柔和 */
World.updateCamSmooth = function(dt){
  var p=this._camTarget();
  var k=1-Math.exp(-7*dt);
  this.camX += (p.x-this.camX)*k;
  this.camY += (p.y-this.camY)*k;
};

World.zoneAt = function(x,y){
  for (var i=0;i<MAP.zones.length;i++){
    var z=MAP.zones[i];
    if (y>=z.y0 && y<z.y1 && x>=z.x0 && x<z.x1) return z;
  }
  return MAP.zones[0];
};

World.blocked = function(x,y){
  x=Math.round(x); y=Math.round(y);
  if (x<0||y<0||x>=MAP.cols||y>=MAP.rows) return true;
  return !!this.obstacles[key(x,y)];
};

World.step = function(dt){
  if (!this.enabled) return;
  var dx=0, dy=0;
  if (this.keys['arrowleft']||this.keys['a']) dx-=1;
  if (this.keys['arrowright']||this.keys['d']) dx+=1;
  if (this.keys['arrowup']||this.keys['w']) dy-=1;
  if (this.keys['arrowdown']||this.keys['s']) dy+=1;
  dx += this.joy.x; dy += this.joy.y;
  var MAX = 4.6;  // 最高速度（格/秒）
  var len=Math.sqrt(dx*dx+dy*dy);
  var input = len>0.12;
  if (input){ dx/=len; dy/=len; }
  /* 目标速度：有输入=最高速，松手=0；用指数缓动逼近，起步/刹车都平滑 */
  var tvx = input ? dx*MAX : 0, tvy = input ? dy*MAX : 0;
  var k = 1 - Math.exp(-(input?9:13)*dt);   // 起步稍慢、刹车更快
  this.vx += (tvx-this.vx)*k;
  this.vy += (tvy-this.vy)*k;
  if (Math.abs(this.vx)<0.02) this.vx=0;
  if (Math.abs(this.vy)<0.02) this.vy=0;
  var spd=Math.sqrt(this.vx*this.vx+this.vy*this.vy);
  this.moving = spd>0.25;
  /* 朝向取速度主导方向 */
  if (spd>0.4){
    if (Math.abs(this.vx)>Math.abs(this.vy)) this.lastDir = this.vx>0?'right':'left';
    else this.lastDir = this.vy>0?'down':'up';
  }
  /* 行走相位 & 脚步尘粒 */
  if (this.moving){
    this.walkPhase += dt*spd*3.2;
    if (this.walkPhase - (this._lastDust||0) > 0.9){
      this._lastDust=this.walkPhase;
      this.footDust.push({x:this.px, y:this.py+0.42, life:1});
      if (this.footDust.length>12) this.footDust.shift();
    }
  }
  /* 尘粒衰减 */
  for (var i=this.footDust.length-1;i>=0;i--){
    this.footDust[i].life -= dt*1.8;
    if (this.footDust[i].life<=0) this.footDust.splice(i,1);
  }
  if (!this.moving){ this.updateCamSmooth(dt); return; }
  var nx=this.px+this.vx*dt, ny=this.py+this.vy*dt;
  /* 分轴碰撞：撞墙时该轴速度归零，避免贴墙抖动 */
  if (!this.blocked(nx, this.py)) this.px=nx; else this.vx=0;
  if (!this.blocked(this.px, ny)) this.py=ny; else this.vy=0;
  this.updateCamSmooth(dt);
  if (E.S) E.S.stats.steps++;
  /* v6.5.2：取消随机遇敌——不再凭空触发战斗。
   * 只有踩到/靠近地图上「看得见的怪物」才开战（见 checkTileEvent / interact）。 */
  /* 自动触发脚下事件 */
  this.checkTileEvent();
  this.savePosThrottled();
};
World._posSaveT=0;
World.savePosThrottled=function(){ var now=Date.now(); if(now-this._posSaveT>1500){this._posSaveT=now;this.savePos();} };

World.tryEncounter = function(){
  if (this.encounterCooldown>0){ this.encounterCooldown--; return; }
  var z=this.zoneAt(Math.round(this.px),Math.round(this.py));
  if (!z || !z.monsters.length) return;
  /* 村庄/圣殿安全区不遇敌 */
  if (z.id===0 && Math.abs(this.px-20)<=8 && this.py>=36) return;
  if (z.id===4) return;
  var chance = 0.16 + z.id*0.03;
  if (Math.random()>chance) return;
  var mk = z.monsters[Math.floor(Math.random()*z.monsters.length)];
  var mon = D.MON_BY_KEY[mk];
  /* 按区域给怪物等级加成 */
  var lv = 1 + z.id*4 + Math.floor(Math.random()*3) + gradeLv();
  this.encounterCooldown=2;
  if (this.onEncounter) this.onEncounter(mon, lv, false);
};

World.checkTileEvent = function(){
  var gx=Math.round(this.px), gy=Math.round(this.py);
  var self=this, now=Date.now();
  /* v6.7 脱战保护：战斗结束后短时间内不触发任何遇敌，
   * 避免战后站在怪物格上、或卡在两只怪中间反复开战。宝箱仍可开。 */
  if (now < (this.combatGraceUntil||0)) return;
  /* 宝箱：靠近自动开 */
  Object.keys(this.chests).forEach(function(i){
    var c=self.chests[i];
    if (Math.abs(c.x-gx)<=0 && Math.abs(c.y-gy)<=0){
      delete self.chests[i];
      if (E.S){ E.S.chestsOpened[i]=1; E.S.stats.chests++; E.bumpQuest('chest'); E.bumpSide('chest'); E.save(); }
      if (self.onChest) self.onChest(i);
    }
  });
  /* 踩到可见怪物：自动遇敌 */
  for (var j=0;j<self.mobs.length;j++){
    var m=self.mobs[j];
    var rk='mob_'+m.x+'_'+m.y;
    if (self.mobRespawn[rk] && now-self.mobRespawn[rk]<20000) continue;
    if (m.x===gx && m.y===gy){
      var z=self.zoneAt(m.x,m.y);
      if (z && !self.zoneKnown(z.id)) continue; // 迷雾未探索区：看得见也不偷袭
      var mon=D.MON_BY_KEY[m.key];
      var lv=1+(z?z.id:0)*4+Math.floor(Math.random()*3)+gradeLv();
      self.pendingMob=m;
      if (self.onEncounter) self.onEncounter(mon, lv, false);
      break;
    }
  }
};

/* 主动交互（靠近怪物 / NPC / Boss 时点交互键）；同时踩到怪物也会自动遇敌 */
World.interact = function(){
  var gx=Math.round(this.px), gy=Math.round(this.py);
  /* 脱战保护期内不主动遇敌（NPC/宝箱/Boss 仍可交互） */
  var inGrace = Date.now() < (this.combatGraceUntil||0);
  /* 优先检测附近可见怪物 */
  var self=this, now=Date.now(), nearMob=null;
  if (!inGrace) this.mobs.some(function(m){
    if (self.mobRespawn['mob_'+m.x+'_'+m.y] && now-self.mobRespawn['mob_'+m.x+'_'+m.y]<20000) return false;
    if (Math.abs(m.x-gx)<=1 && Math.abs(m.y-gy)<=1){
      var mz=self.zoneAt(m.x,m.y);
      if (mz && !self.zoneKnown(mz.id)) return false; // 迷雾未探索区不遇敌
      nearMob=m; return true;
    }
    return false;
  });
  if (nearMob){
    var mon=D.MON_BY_KEY[nearMob.key];
    var z=this.zoneAt(nearMob.x,nearMob.y);
    var lv=1+(z?z.id:0)*4+Math.floor(Math.random()*3)+gradeLv();
    this.pendingMob=nearMob;
    if (this.onEncounter) this.onEncounter(mon, lv, false);
    return;
  }
  var npc = MAP.npcs.find(function(n){ return Math.abs(n.x-gx)<=2 && Math.abs(n.y-gy)<=2; });
  if (npc){ if (this.onTalk) this.onTalk(npc); return; }
  var boss = MAP.bosses.find(function(b){ return Math.abs(b.x-gx)<=2 && Math.abs(b.y-gy)<=2; });
  if (boss){
    var m=D.MON_BY_KEY[boss.key];
    if (this.onBoss) this.onBoss(m);
    return;
  }
  if (this.toastFn) this.toastFn('附近没有可交互的对象');
};
/* 战斗胜利后：标记该怪物暂离 + 把玩家推离怪物格 + 开启脱战保护。
 * v6.7：战后站在怪物格上或卡在两怪之间会被立刻再次触发，这里主动推开并给 3 秒保护。 */
World.markMobDefeated = function(){
  var now=Date.now();
  if (this.pendingMob){
    this.mobRespawn['mob_'+this.pendingMob.x+'_'+this.pendingMob.y]=now;
    /* 把玩家推到相邻的安全空格（不在任何怪物格、非障碍），避免原地再触发 */
    var mx=this.pendingMob.x, my=this.pendingMob.y;
    var dirs=[[0,-1],[0,1],[-1,0],[1,0],[-1,-1],[1,-1],[-1,1],[1,1]];
    for (var i=0;i<dirs.length;i++){
      var nx=mx+dirs[i][0], ny=my+dirs[i][1];
      if (this.blocked(nx,ny)) continue;
      if (this.mobs.some(function(m){ return m.x===nx&&m.y===ny; })) continue;
      this.px=nx; this.py=ny; break;
    }
    this.vx=0; this.vy=0;
    this.pendingMob=null;
    this.savePos();
  }
  /* 3 秒脱战保护：期间踩到任何怪物都不会开战 */
  this.combatGraceUntil = now + 3000;
};

/* v6.9 安全撤退：越级挑战劝退后，把玩家送到与当前宠物等级匹配的练级区，
 * 并给 12 秒脱战保护，避免「点先去练级 → 原地又被两只怪反复拦截、只能战斗」。 */
World.retreatToSafeZone = function(bestLv){
  var MAP=D.MAP_CFG;
  var zi = bestLv<=6 ? 0 : bestLv<=14 ? 1 : bestLv<=22 ? 2 : bestLv<=30 ? 3 : 4;
  var z = MAP.zones[zi];
  var self=this, cands=[];
  for(var y=z.y0+2;y<z.y1-2;y++) for(var x=z.x0+2;x<z.x1-2;x++){
    if(this.blocked(x,y)) continue;
    var tooClose=false;
    for(var i=0;i<this.mobs.length;i++){
      var m=this.mobs[i];
      if(Math.abs(m.x-x)<=3 && Math.abs(m.y-y)<=3){ tooClose=true; break; }
    }
    if(tooClose) continue;
    if(MAP.bosses.some(function(b){ return Math.abs(b.x-x)<=3 && Math.abs(b.y-y)<=3; })) continue;
    cands.push([x,y]);
  }
  if(!cands.length){ zi=0; z=MAP.zones[0]; cands=[[MAP.spawn.x,MAP.spawn.y]]; }
  /* 优先选区域中心附近，避免落在边缘又走进下一区的高等级怪 */
  var cx=(z.x0+z.x1)/2, cy=(z.y0+z.y1)/2;
  cands.sort(function(a,b){
    return (Math.abs(a[0]-cx)+Math.abs(a[1]-cy)) - (Math.abs(b[0]-cx)+Math.abs(b[1]-cy));
  });
  var p=cands[0];
  this.px=p[0]; this.py=p[1]; this.vx=0; this.vy=0;
  this.pendingMob=null; this.joy.x=0; this.joy.y=0;
  this.combatGraceUntil=Date.now()+12000;
  this.updateCam();
  if(E.S){ E.S.explored=E.S.explored||{}; E.S.explored[zi]=1; }
  this.savePos();
  return { zone:z, x:p[0], y:p[1] };
};

/* ---------- 渲染 ---------- */
World.draw = function(){
  /* v6.2.1 自愈：画布像素尺寸异常（0 或与视口*dpr 不符）时重算，
   * 修复移动端初始化竞态导致的主画面全黑。 */
  var dpr=Math.min(2,window.devicePixelRatio||1);
  if (!this.canvas.width || !this.canvas.height ||
      Math.abs(this.canvas.width-this.viewW*dpr)>2 ||
      Math.abs(this.canvas.height-this.viewH*dpr)>2){
    this.resize();
  }
  var c=this.ctx, t=this.tile;
  var camX0=this.camX, camY0=this.camY;
  var now=Date.now();
  c.clearRect(0,0,this.viewW,this.viewH);
  /* 烘焙好的美术底图：一次贴图，含地形/道路/水系/村庄/树石/区域名 */
  var blitted = window.RPG_MAPART ? window.RPG_MAPART.blit(c, this.camX, this.camY, this.viewW, this.viewH) : false;
  if (!blitted){
    /* 回退：旧版逐格纯色绘制 */
    var startX=Math.floor(this.camX/t), startY=Math.floor(this.camY/t);
    var endX=Math.ceil((this.camX+this.viewW)/t), endY=Math.ceil((this.camY+this.viewH)/t);
    for (var y=startY;y<=endY;y++) for (var x=startX;x<=endX;x++){
      if (x<0||y<0||x>=MAP.cols||y>=MAP.rows) continue;
      var z=this.zoneAt(x,y);
      var sx=Math.round(x*t-this.camX), sy=Math.round(y*t-this.camY);
      c.fillStyle=z.color; c.fillRect(sx,sy,t+1,t+1);
      if ((x+y)%2===0){ c.fillStyle='rgba(255,255,255,.025)'; c.fillRect(sx,sy,t,t); }
      var ob=this.obstacles[key(x,y)];
      if (ob){ c.font=(t*0.86)+'px serif'; c.textAlign='center'; c.textBaseline='middle'; c.fillText(ob, sx+t/2, sy+t/2+1); }
    }
  }
  /* 动态水面波光（在底图之上，随时间流动） */
  this.drawWaterShimmer(now);
  /* 宝箱：🎁 + 金色呼吸光柱 + 名字牌，远距离也能一眼找到 */
  var self=this;
  Object.keys(this.chests).forEach(function(i){
    var ch=self.chests[i];
    self.sprite('🎁', ch.x, ch.y, true);
    var gx=ch.x*t-self.camX+t/2, gy=ch.y*t-self.camY;
    var pulse=0.6+0.4*Math.sin(now/360+ch.x);
    c.save();
    /* 底部金色光环 + 上升的低透明光柱 */
    c.globalAlpha=pulse; c.fillStyle='rgba(255,211,92,.28)';
    c.beginPath(); c.ellipse(gx,gy+t*0.72,t*0.5,t*0.2,0,0,6.2832); c.fill();
    var grd=c.createLinearGradient(gx,gy-t*1.6,gx,gy+t*0.6);
    grd.addColorStop(0,'rgba(255,211,92,0)'); grd.addColorStop(1,'rgba(255,211,92,'+(0.16*pulse)+')');
    c.fillStyle=grd; c.fillRect(gx-t*0.28,gy-t*1.6,t*0.56,t*2.2);
    /* 名字牌 */
    c.globalAlpha=1; c.font='bold 10px sans-serif'; c.textAlign='center'; c.textBaseline='middle';
    var nm='宝箱', tw=c.measureText(nm).width+10;
    c.fillStyle='rgba(90,60,10,.85)';
    if(c.roundRect){c.roundRect(gx-tw/2,gy-t*0.62-14,tw,14,7);c.fill();}else c.fillRect(gx-tw/2,gy-t*0.62-14,tw,14);
    c.fillStyle='#ffd35c'; c.fillText(nm,gx,gy-t*0.62-7);
    c.restore();
  });
  /* 可见野生怪物（用生成的卡通图，带轻微上下浮动） */
  this.mobs.forEach(function(m){
    var rk='mob_'+m.x+'_'+m.y;
    if (self.mobRespawn[rk] && now-self.mobRespawn[rk]<20000) return; // 击杀后20秒重生
    var mon=D.MON_BY_KEY[m.key]; if(!mon)return;
    var bob=Math.sin(now/500+m.phase)*2;
    var elite=D.isElite(mon);
    /* 精英怪：更大尺寸 + 红色底光 + 头顶 🔶 标记 */
    self.imageSprite(D.monsterImg(mon), m.x, m.y, elite?t*1.4:t*1.15, bob, elite?'rgba(255,90,60,.45)':'rgba(0,0,0,.22)');
    /* v6.5.2：可见怪物头顶标等级 + 名字，走到跟前先看清强弱再决定是否开战 */
    var lx=m.x*t-self.camX+t/2, ly=m.y*t-self.camY-t*(elite?0.95:0.72)+bob;
    var mz=self.zoneAt(m.x,m.y);
    var mlv=1+(mz?mz.id:0)*4+((m.x*7+m.y*13)%3);  // 与触发等级同区间，稳定不跳变
    c.save();
    c.font='bold '+(t*0.30)+'px sans-serif'; c.textAlign='center'; c.textBaseline='middle';
    var mtxt=(elite?'🔶 ':'Lv')+mlv+(elite?(' · '+mon.name):'');
    var tw=c.measureText(mtxt).width+8;
    c.fillStyle=elite?'rgba(120,20,10,.82)':'rgba(20,24,42,.78)';
    c.fillRect(lx-tw/2, ly-t*0.30, tw, t*0.52);
    c.fillStyle=elite?'#ffd35c':'#dfe9ff';
    c.fillText(mtxt, lx, ly-t*0.04);
    c.restore();
  });
  /* NPC（用生成的卡通图，带名字标签；好感度高时头顶显示爱心） */
  MAP.npcs.forEach(function(n){
    self.imageSprite(D.npcImg(n), n.x, n.y, t*1.5, 0, 'rgba(0,0,0,.3)', n.name, n.icon);
    if (window.RPG_NPCFRIEND && window.RPG_NPCFRIEND.level(n.name)>=1){
      var hx=n.x*t-this.camX+t/2, hy=n.y*t-this.camY-t*0.55;
      var pulse=0.85+0.15*Math.sin(now/300+n.x);
      c.save(); c.globalAlpha=pulse; c.font=(t*0.5)+'px serif'; c.textAlign='center'; c.textBaseline='middle';
      c.fillText(window.RPG_NPCFRIEND.level(n.name)>=3?'💗':'💛', hx, hy); c.restore();
    }
  });
  /* Boss（用怪物图）+ 醒目名字标签 + 闪烁王冠指引，方便找到任务目标 */
  var curQ=(E && E.curQuest && E.curQuest()) || null;
  MAP.bosses.forEach(function(b){
    if (E.S && E.S.bossDefeated[b.key]) return;
    var mon=D.MON_BY_KEY[b.key];
    self.imageSprite(mon?D.monsterImg(mon):'', b.x, b.y, t*1.8, 0, '#ff7a7a');
    if(!mon) return;
    var bx=b.x*t-self.camX+t/2, by=b.y*t-self.camY;
    /* 头顶闪烁的 👑 + 名字牌（当前任务 Boss 用更亮的红色呼吸光） */
    var isTarget=curQ && curQ.boss===b.key;
    var pulse=0.7+0.3*Math.sin(now/380+b.x);
    c.save();
    if(isTarget){
      c.globalAlpha=pulse; c.fillStyle='rgba(255,80,80,.28)';
      c.beginPath(); c.arc(bx,by+t*0.25,t*0.95,0,6.2832); c.fill();
    }
    c.globalAlpha=1; c.font=(t*0.62)+'px serif'; c.textAlign='center'; c.textBaseline='middle';
    c.fillText('👑',bx,by-t*0.62);
    /* 名字牌 */
    var nm=mon.name, cfont='bold 11px sans-serif'; c.font=cfont;
    var tw=c.measureText(nm).width+12;
    c.fillStyle='rgba(120,20,30,.85)';
    c.beginPath(); if(c.roundRect){c.roundRect(bx-tw/2,by-t*0.5-15,tw,15,7);c.fill();}else c.fillRect(bx-tw/2,by-t*0.5-15,tw,15);
    c.fillStyle='#fff'; c.fillText(nm,bx,by-t*0.5-7);
    c.restore();
  });
  /* 脚步尘粒 */
  this.footDust.forEach(function(d){
    var dx2=d.x*t-camX0, dy2=d.y*t-camY0;
    c.fillStyle='rgba(220,210,190,'+(d.life*0.35)+')';
    c.beginPath(); c.arc(dx2+t/2, dy2+t/2, t*0.06*(2-d.life), 0, Math.PI*2); c.fill();
  });
  /* 玩家（卡通角色图）：行走时上下起伏 + 左右朝向翻转 */
  var bob=this.moving ? Math.abs(Math.sin(this.walkPhase))*t*0.14 : 0;
  this.drawPlayer(t*1.6, bob);
  /* 环境氛围粒子：萤火虫/星光（轻量，随时间浮动，不占状态） */
  this.drawAmbient(now);
  /* 区域名提示 + 小地图 */
  var pz=this.zoneAt(Math.round(this.px),Math.round(this.py));
  if (this.zoneFn) this.zoneFn(pz ? pz.name : '');
  this.miniMapThrottled();
  /* 跨区域时：首次发现给奖励 + 专属横幅，之后只弹普通区域横幅 */
  if (pz && pz.id!==this._lastZoneId){
    this._lastZoneId=pz.id;
    var zb=document.getElementById('zoneBanner');
    if (zb && this._zoneBannerReady){
      var nm=document.getElementById('zoneBannerName'), sb=document.getElementById('zoneBannerSub');
      var subs=['🌱 冒险的起点','🍄 迷雾与奇遇','🏜️ 玩具与黄沙','⛈️ 风暴试炼','✨ 知识的尽头'];
      var disc = (E && E.discoverZone) ? E.discoverZone(pz.id) : {first:false};
      if(nm) nm.textContent=(disc.first?'🗺️ 发现新区域 · ':'')+pz.name;
      if(sb) sb.textContent=disc.first
        ? ('首次探索 +'+disc.gold+' 金币'+(disc.dust?' · +'+disc.dust+' 知识星尘':'')+' · '+(subs[pz.id]||''))
        : (subs[pz.id]||'');
      zb.classList.toggle('discovered',!!disc.first);
      zb.classList.remove('show'); void zb.offsetWidth; zb.classList.add('show');
      /* 探索进度 HUD */
      if (window.RPG_UI && window.RPG_UI.updateExplore) window.RPG_UI.updateExplore();
      if (disc.first && this.onDiscover) this.onDiscover(pz, disc);
    } else { this._zoneBannerReady=true; }  // 首帧不弹，避免刚进游戏就闪
  }
};
/* 小地图：绘制区域色块 + 玩家/NPC/Boss/宝箱点位（节流调用） */
World.drawMiniMap = function(){
  var mc=document.getElementById('miniMap'); if(!mc) return;
  var mc2=mc.getContext('2d'), W=mc.width, H=mc.height;
  var sx=W/MAP.cols, sy=H/MAP.rows;
  mc2.clearRect(0,0,W,H);
  /* 玩家当前所在区域（永远可见） */
  var curZone=this.zoneAt(Math.round(this.px),Math.round(this.py));
  var known=function(id){ return World.zoneKnown(id); };
  /* 区域底色：未探索区域盖迷雾（暗色 + 斜纹 + 问号） */
  MAP.zones.forEach(function(z){
    var x=z.x0*sx, y=z.y0*sy, w=(z.x1-z.x0)*sx, h=(z.y1-z.y0)*sy;
    mc2.fillStyle=z.color;
    mc2.fillRect(x,y,w,h);
    if (!known(z.id)){
      mc2.fillStyle='rgba(8,10,20,.86)';
      mc2.fillRect(x,y,w,h);
      mc2.fillStyle='rgba(180,190,220,.5)';
      mc2.font='bold 11px sans-serif'; mc2.textAlign='center'; mc2.textBaseline='middle';
      mc2.fillText('?',x+w/2,y+h/2);
    }
  });
  /* 点位：只在已探索区域显示 */
  var self=this;
  /* v6.5.1：宝箱始终显示（不受迷雾限制），金色闪烁大圆点，方便search。
   * 这样玩家能主动朝宝箱走，而不是"找不到"。 */
  var chestPulse=0.55+0.45*Math.sin(Date.now()/320);
  Object.keys(this.chests).forEach(function(i){ var ch=self.chests[i];
    var cx=ch.x*sx, cy=ch.y*sy;
    mc2.fillStyle='rgba(255,211,92,'+(0.35*chestPulse)+')';
    mc2.beginPath(); mc2.arc(cx,cy,4.5,0,6.2832); mc2.fill();
    mc2.fillStyle='#ffd35c';
    mc2.beginPath(); mc2.arc(cx,cy,2.4,0,6.2832); mc2.fill();
  });
  mc2.fillStyle='#8fe3ff';
  MAP.npcs.forEach(function(n){ if(!known(self.zoneAt(n.x,n.y).id))return; mc2.fillRect(n.x*sx-1,n.y*sy-1,2.5,2.5); });
  var curQ=(E&&E.curQuest&&E.curQuest())||null;
  MAP.bosses.forEach(function(b){
    if(E.S&&E.S.bossDefeated[b.key])return;
    var isTarget=curQ&&curQ.boss===b.key;
    /* v6.4.6：当前任务目标的 Boss 始终显示闪烁标记（即便区域未探索），方便定位蘑菇王 */
    if(!isTarget && !known(self.zoneAt(b.x,b.y).id))return;
    var bx2=b.x*sx, by2=b.y*sy;
    if(isTarget){
      var pl=0.55+0.45*Math.sin(Date.now()/300);
      mc2.fillStyle='rgba(255,80,80,'+pl+')';
      mc2.beginPath(); mc2.arc(bx2,by2,5.5,0,6.2832); mc2.fill();
      mc2.fillStyle='#fff'; mc2.font='bold 8px sans-serif'; mc2.textAlign='center'; mc2.textBaseline='middle';
      mc2.fillText('!',bx2,by2+0.5);
    } else {
      mc2.fillStyle='#ff6b6b'; mc2.beginPath(); mc2.arc(bx2,by2,2.4,0,6.2832); mc2.fill();
    }
  });
  /* 玩家（带光晕） */
  var pxx=this.px*sx, pyy=this.py*sy;
  mc2.fillStyle='rgba(255,255,255,.35)'; mc2.beginPath(); mc2.arc(pxx,pyy,4.5,0,6.2832); mc2.fill();
  mc2.fillStyle='#fff'; mc2.beginPath(); mc2.arc(pxx,pyy,2.4,0,6.2832); mc2.fill();
  mc2.strokeStyle='#ffd35c'; mc2.lineWidth=1; mc2.strokeRect(0.5,0.5,W-1,H-1);
};
World._mmT=0;
World.miniMapThrottled=function(){ var now=Date.now(); if(now-this._mmT>180){this._mmT=now;this.drawMiniMap();} };

/* 水面动态波光：在烘焙水系之上叠加随时间流动的白色波纹 */
World.drawWaterShimmer = function(now){
  var c=this.ctx, t=this.tile;
  function wave(cx,cy,phase,scale){
    var x=cx*t-this.camX, y=cy*t-this.camY;
    var off=Math.sin(now/900+phase)*t*0.12;
    c.strokeStyle='rgba(220,245,255,.45)'; c.lineWidth=1.6; c.lineCap='round';
    c.beginPath(); c.moveTo(x-t*scale+off,y); c.quadraticCurveTo(x,y-t*0.12,x+t*scale+off,y); c.stroke();
    c.beginPath(); c.moveTo(x-t*scale*0.7-off,y+t*0.32); c.quadraticCurveTo(x,y+t*0.2,x+t*scale*0.7-off,y+t*0.32); c.stroke();
  }
  wave.call(this,54,26,0,1.3);      // 绿洲池塘
  wave.call(this,52,6,1.8,1.6);     // 圣殿护城河
  wave.call(this,22,28,3.2,0.6);    // 森林小溪
};
/* 地图氛围粒子：漂浮的光点，营造森林萤火虫/魔法大陆氛围 */
World.drawAmbient = function(now){
  var c=this.ctx;
  /* v7.2.1 性能：shadowBlur 在移动端 WebView 是逐帧高斯模糊，极贵。
   * 改为一次性预渲染两张柔光贴图，运行时只 drawImage（无 shadowBlur）。 */
  if (!this._glowTex){
    var mk=function(rgb){
      var cv=document.createElement('canvas'); cv.width=cv.height=24;
      var g=cv.getContext('2d'), grd=g.createRadialGradient(12,12,0,12,12,12);
      grd.addColorStop(0,rgb); grd.addColorStop(0.35,rgb.replace('1)','0.5)')); grd.addColorStop(1,rgb.replace('1)','0)'));
      g.fillStyle=grd; g.fillRect(0,0,24,24); return cv;
    };
    this._glowTex={ warm:mk('rgba(255,232,174,1)'), cool:mk('rgba(216,244,255,1)') };
  }
  if (!this._amb){
    this._amb=[];
    for (var i=0;i<18;i++) this._amb.push({ x:Math.random(), y:Math.random(), p:Math.random()*6.28, s:0.6+Math.random()*1.2, warm:Math.random()<0.5 });
  }
  for (var i=0;i<this._amb.length;i++){
    var a=this._amb[i];
    var ax=((a.x + Math.sin(now/2600+a.p)*0.02)%1+1)%1;
    var ay=((a.y + now/9000*a.s)%1+1)%1;
    var px=ax*this.viewW, py=ay*this.viewH;
    var glow=0.45+0.55*(0.5+0.5*Math.sin(now/380+a.p));
    var sz=11*a.s;
    c.globalAlpha=glow*0.7;
    c.drawImage(a.warm?this._glowTex.warm:this._glowTex.cool, px-sz/2, py-sz/2, sz, sz);
  }
  c.globalAlpha=1;
};
World.sprite = function(emoji, gx, gy, shadow, color){
  var c=this.ctx,t=this.tile;
  var sx=gx*t-this.camX, sy=gy*t-this.camY;
  if (shadow){ c.fillStyle=color||'rgba(0,0,0,.25)'; c.beginPath(); c.ellipse(sx+t/2,sy+t*0.82,t*0.34,t*0.13,0,0,Math.PI*2); c.fill(); }
  c.font=(t*0.95)+'px serif'; c.textAlign='center'; c.textBaseline='middle';
  c.fillText(emoji, sx+t/2, sy+t/2);
};
/* 用图片绘制 sprite（透明底卡通图），失败时回退 emoji */
World.imageSprite = function(src, gx, gy, size, bob, shadowColor, label, emoji){
  var c=this.ctx,t=this.tile;
  var sx=gx*t-this.camX, sy=gy*t-this.camY+(bob||0);
  var sz=size||t*1.2;
  /* 地面阴影 */
  if (shadowColor){ c.fillStyle=shadowColor; c.beginPath(); c.ellipse(sx+t/2,sy+t*0.86,sz*0.32,sz*0.11,0,0,Math.PI*2); c.fill(); }
  var img=this.imgCache[src];
  var cx=sx+t/2, cy=sy+t/2;
  if (img && img.complete && img.naturalWidth>0){
    c.drawImage(img, cx-sz/2, cy-sz/2, sz, sz);
  } else {
    /* v6.4.7：不用 emoji，改为柔和的加载占位（真实缩略图会随重试成功在下一帧自动替换） */
    c.save();
    var grd=c.createRadialGradient(cx,cy-sz*0.04,1,cx,cy-sz*0.04,sz*0.44);
    grd.addColorStop(0,'rgba(255,255,255,.28)'); grd.addColorStop(1,'rgba(160,140,210,.06)');
    c.fillStyle=grd; c.beginPath(); c.arc(cx,cy-sz*0.04,sz*0.42,0,Math.PI*2); c.fill();
    c.restore();
  }
  /* 名字标签 */
  if (label){
    c.font='bold 11px sans-serif'; c.textAlign='center'; c.textBaseline='middle';
    var tw=c.measureText(label).width+10;
    c.fillStyle='rgba(0,0,0,.6)';
    c.beginPath();
    if (c.roundRect) { c.roundRect(sx+t/2-tw/2, sy-sz/2-16, tw, 15, 7); c.fill(); }
    else c.fillRect(sx+t/2-tw/2, sy-sz/2-16, tw, 15);
    c.fillStyle='#fff'; c.fillText(label, sx+t/2, sy-sz/2-8);
  }
};

/* 玩家角色绘制：支持左右朝向翻转与行走起伏 */
World.drawPlayer = function(size, bob){
  var c=this.ctx, t=this.tile;
  var sx=this.px*t-this.camX, sy=this.py*t-this.camY+(bob||0);
  /* 地面阴影（不随起伏浮动，贴地） */
  c.fillStyle='rgba(0,0,0,.35)';
  c.beginPath(); c.ellipse(sx+t/2, sy+t*0.86-(bob||0), size*0.3, size*0.1, 0, 0, Math.PI*2); c.fill();
  var img=this.imgCache[this._heroSrc||'../images/npc/player-hero.png'];
  var cx=sx+t/2, cy=sy+t/2-size*0.06;
  if (img && img.complete && img.naturalWidth>0){
    c.save();
    if (this.lastDir==='left'){ c.translate(cx,0); c.scale(-1,1); c.translate(-cx,0); }
    c.drawImage(img, cx-size/2, cy-size/2, size, size);
    c.restore();
  } else {
    /* v6.4.7：不用 emoji，柔和占位（真实玩家图加载后自动替换） */
    c.save();
    var g=c.createRadialGradient(cx,cy,1,cx,cy,size*0.5);
    g.addColorStop(0,'rgba(255,220,140,.55)'); g.addColorStop(1,'rgba(255,220,140,.05)');
    c.fillStyle=g; c.beginPath(); c.arc(cx,cy,size*0.46,0,Math.PI*2); c.fill();
    c.restore();
  }
};

World.start = function(){
  this.enabled=true;
  if (this.running) return;              // 幂等：已在运行不重复起循环
  this.running=true; this.last=performance.now();
  var self=this;
  function loop(now){
    if(!self.running) return;            // 真正停止：不再排下一帧
    var dt=Math.min(0.05,(now-self.last)/1000); self.last=now;
    self.step(dt); self.draw();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
};
/* v7.1 性能修复：离开地图页时真正停掉 rAF 循环（原来只置 enabled=false，
 * draw 仍每帧全速重绘整张地图+26个阴影粒子，队伍页/图鉴页背后白白跑满帧）。
 * 不调用 savePos 以免覆盖存档位置；回到地图由 UI.show('worldStage') → start() 幂等重启。 */
World.pause = function(){ this.enabled=false; this.running=false; };
World.stop = function(){ this.enabled=false; this.running=false; this.savePos(); };

window.RPG_WORLD = World;
