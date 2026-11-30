/* ============================================================
 * 知识大陆 · 知识远征  —  战斗系统
 * 回合制：普攻 / 知识技能(答题) / 必杀(答题) / 道具 / 逃跑
 * 属性克制、队伍切换、答题判定、经验掉落、Boss 剧情
 * ============================================================ */
'use strict';
var D = window.RPG_DATA, E = window.RPG_ENGINE, FX = window.RPG_FX;

var Battle = {
  active:false, mon:null, monLv:1, monHp:0, monMaxHp:0, isBoss:false,
  turn:'player', busy:false, logLines:[],
  pendingSkill:null,          // 等待答题的技能 kind
  usedTexts:{},
  onEnd:null, onQuiz:null, onLog:null, onTurn:null,
  playerGuard:false,
  enraged:false,        // 弱点被针对（答对解除）
  stunNext:false,       // 下回合眩晕跳过
  currentQuiz:null,     // 当前正在作答的题（含 kid）
  critNext:false        // 答对且属性克制学科 → 本次技能暴击
};

function log(s){ Battle.logLines.push(s); if(Battle.onLog) Battle.onLog(s); }
function subjName(s){ return (window.SUBJ_META && window.SUBJ_META[s] && window.SUBJ_META[s].name) || s; }

/* Petdex 战斗伙伴动画：切换状态行，默认 700ms 后回到 idle */
function pdAni(state, backMs){
  var PD=window.RPG_PETDEX; if(!PD) return;
  var pet=E.activePet(); if(!pet || !PD.isPD(pet.id)) return;
  var holder=document.getElementById('bMyPdAni'); if(!holder) return;
  PD.setSpriteState(holder,pet.id,state);
  if(state!=='idle'){
    setTimeout(function(){
      if(holder && holder.parentNode) PD.setSpriteState(holder,pet.id,'idle');
    }, backMs||750);
  }
}

Battle.start = function(mon, lv, isBoss){
  this.active=true; this.mon=mon; this.monLv=lv; this.isBoss=!!isBoss;
  /* v6.4.9：确保上场存活宠物后再算难度（等级差压制依赖宠物等级） */
  var ai=E.firstAlive();
  if (ai>=0) E.S.active=ai;
  var pet=E.activePet();
  var sc = E.monScale(lv, pet?pet.lv:1, mon);
  this.monMaxHp = Math.round(mon.base.hp*sc.hp);
  this.monHp = this.monMaxHp;
  this.scaleInfo=sc;
  this.turn='player'; this.busy=false; this.logLines=[]; this.usedTexts={};
  this.playerGuard=false; this.enraged=false; this.stunNext=false; this.currentQuiz=null; this.critNext=false;
  /* 清空上一场战斗残留的日志与特效 */
  var box=document.getElementById('bLog'); if(box) box.innerHTML='';
  if (FX) FX.clear();
  var el=D.ELEMENTS[mon.elem];
  var tierTag = D.isElite(mon) ? '🔶 精英' : '';
  log((isBoss?'👹 BOSS 登场':(tierTag?'⚔️ '+tierTag+'怪':'⚔️ 遭遇野怪'))+'：'+mon.name+'（'+el.icon+el.name+' Lv'+lv+'）');
  /* Pixelfx 移植：Boss/精英登场先来一次大爆炸震慑 */
  if ((isBoss || D.isElite(mon)) && FX && FX.bigExplosion) setTimeout(function(){ FX.bigExplosion('bEnemyImg', mon.elem); }, 120);
  /* 越级压制提示：怪物等级明显高于出战宠物时，明确警告难度 */
  if (sc.gapUp>0 && !isBoss){
    log('⚠️ 越级压制！怪物 Lv'+lv+' 高出你 '+sc.gap+' 级，攻防大幅增强（×'+(1+sc.gapUp).toFixed(1)+'），建议先练级或换克制属性。');
  }
};

/* 玩家选择动作：normal / spell / ult / item / run / switch */
Battle.act = function(action, arg){
  if (!this.active || this.busy || this.turn!=='player') return;
  var pet=E.activePet();
  if (!pet || pet.hp<=0){ this.petFaint(); return; }
  if (action==='normal'){
    this.busy=true;
    this.playerAttack(1.0, false, 'normal');
  } else if (action==='spell' || action==='ult'){
    var skill = action==='ult' ? D.SKILLS.ult : D.SKILLS.spell;
    if (pet.mp < skill.mp){ log('💧 MP 不足，无法使用'+D.moveName(pet.id, action)); return; }
    this.pendingSkill = action;
    this.busy=true;
    if (this.onQuiz) this.onQuiz(action, skill);
    else this.resolveQuiz(true);   // 无 UI 时默认答对（测试用）
  } else if (action==='run'){
    if (this.isBoss){ log('👹 BOSS 战无法逃跑！'); this.busy=false; return; }
    if (Math.random()<0.6){ log('🏃 成功逃脱！'); this.end('run'); }
    else { log('😰 逃跑失败！'); this.enemyTurn(); }
  } else if (action==='item'){
    this.useItem(arg);
  } else if (action==='switch'){
    var idx=arg|0;
    if (idx<0||idx>=E.S.team.length){ this.busy=false; return; }
    if (E.S.team[idx].hp<=0){ log('这只宠物已经无法战斗'); this.busy=false; return; }
    if (idx===E.S.active){ this.busy=false; return; }
    E.S.active=idx; E.save();
    this.busy=true;   /* 换宠动画期间锁住，防止连点 */
    log('🔄 换上 '+D.PET_BY_ID[E.S.team[idx].id].name);
    this.enemyTurn();
  }
};

/* 答题结果回调：correct? */
Battle.resolveQuiz = function(correct){
  if (!this.pendingSkill){ this.busy=false; return; }
  var kind=this.pendingSkill; this.pendingSkill=null;
  var skill = kind==='ult'?D.SKILLS.ult:D.SKILLS.spell;
  var pet=E.activePet();
  pet.mp = Math.max(0, pet.mp - skill.mp);
  E.save();
  var ca = null;
  if (window.RPG_CAMPAIGN && this.currentQuiz && this.currentQuiz.kid){
    ca = window.RPG_CAMPAIGN.recordAnswer(E.S, this.currentQuiz.kid, correct);
  }
  if (correct){
    E.S.stats.quizzes++; E.S.stats.quizOk++;
    /* 首次覆盖知识点 → 知识星尘（天赋树资源） */
    if (ca && ca.newlyCovered && window.RPG_TALENTS){
      var dust=window.RPG_TALENTS.earnFromCoverage(1);
      if (dust>0) log('✨ 掌握新知识点，获得 '+dust+' 知识星尘（可用于解锁天赋）');
    }
    E.save(); /* 立即检查答题类成就 */
    E.bumpSide('quiz');
    var moveN = D.moveName(pet.id, kind);
    log('✅ 答对了！'+moveN+' 发动！');
    /* 属性克制学科 → 暴击 */
    var petElem = D.PET_BY_ID[pet.id].elem;
    var subj = null;
    /* v6.1：优先用题目真实学科（混合出题后关卡学科不再是题目学科） */
    if (this.currentQuiz && this.currentQuiz.subj) subj = this.currentQuiz.subj;
    if (!subj && this.currentQuiz && this.currentQuiz.level) subj = this.currentQuiz.level.subj;
    this.critNext = subj ? D.isCritSubject(petElem, subj) : false;
    if (this.critNext){
      var se = D.subjectElement(subj), pe = D.ELEMENTS[petElem];
      log('💥 属性克制！'+pe.icon+pe.name+' 克 '+D.ELEMENTS[se].icon+subjName(subj)+' → 暴击！');
      if (this.onLog) this.onLog('暴击！属性克制，本次技能伤害翻倍');
    }
    /* 答对解除针对性 */
    if (this.enraged){ this.enraged=false; log('✨ 答对知识点，怪物失去了针对机会！'); }
    if (ca && ca.cleared && this.onLog) this.onLog('🎉 本单元知识点已全部覆盖，关卡完成！');
    this.playerAttack(skill.power, true, kind);
    this.critNext=false;
  } else {
    E.S.stats.quizzes++;
    if (FX){ FX.shake(4,0.2); FX.flash('rgba(120,40,160,.22)'); }
    log('❌ 答错了，技能被打断！');
    if (ca && ca.weak){
      /* 连错2次：怪物针对弱点 + 概率眩晕 */
      this.enraged=true;
      var kn = (window.KG_NAMES && window.KG_NAMES[this.currentQuiz.kid]) || (this.currentQuiz.q && this.currentQuiz.q.kn) || '这个知识点';
      log('🎯 '+this.mon.name+' 抓住了你的薄弱点「'+kn+'」，开始针对性攻击！');
      if (this.onLog) this.onLog('薄弱点：'+kn+'（连错'+ca.weakLevel+'次）· 怪物已针对，答对即可解除');
      /* 连错3次以上眩晕概率提升 */
      var stunChance = ca.weakLevel>=3 ? 0.5 : 0.3;
      if (Math.random()<stunChance){ this.stunNext=true; log('💫 你的宠物被弱点冲击眩晕，下回合将无法行动！'); }
    } else if (ca && ca.weakLevel===1){
      if (this.onLog) this.onLog('注意：这个知识点答错了，再错一次怪物会针对弱点');
    } else if (!ca){
      if (this.onLog) this.onLog('答错了，先准确回答才能放出技能哦');
    }
    this.enemyTurn();
  }
  this.currentQuiz=null;
};

Battle.playerAttack = function(power, isSkill, kind){
  var pet=E.activePet();
  pdAni(isSkill?'jump':'runR', 600);   /* Petdex 伙伴攻击动作 */
  var pdef=D.PET_BY_ID[pet.id];
  var elem=pdef?pdef.elem:'light';
  var subjectCrit = isSkill && this.critNext;   /* 答题暴击：伤害翻倍 */
  if (subjectCrit){
    var cb = (window.RPG_TALENTS && window.RPG_TALENTS.critBonus) ? window.RPG_TALENTS.critBonus() : 0;
    power = power * E.critBoost(cb);             /* 暴击 ×2，天赋提升但受软上限(×3.2)约束 */
  }
  /* 特效：技能先魔法阵蓄力，再属性爆发；普攻为属性斩击 */
  if (FX){
    if (isSkill){
      FX.circle('bMyImg', elem);
      (function(el,big){ setTimeout(function(){ FX.burst('bEnemyImg', el, big); }, 220); })(elem, kind==='ult'||subjectCrit);
      /* Pixelfx 移植：必杀=星落群降，答题暴击=漫画 POW 冲击 */
      if (kind==='ult' && FX.starFall) setTimeout(function(){ FX.starFall('bEnemyImg', elem, true); }, 180);
      if (subjectCrit && FX.pow) setTimeout(function(){ FX.pow('bEnemyImg', '暴击!'); }, 210);
      if (subjectCrit) setTimeout(function(){ FX.flash('rgba(255,211,92,.32)'); FX.shake(8,0.35); }, 210);
    } else {
      FX.slash('bEnemyImg', FX.palette[elem]||FX.palette.hit);
    }
  }
  var r=E.damage(pet, 'atk', this.mon, power, isSkill, this.monLv);
  var crit = subjectCrit || power>1.2 || r.mult>1;   // 答题暴击 / 高倍技能 / 属性克制 → 暴击视觉
  this.monHp -= r.value;
  var eff = r.mult>1 ? ' 克制！×'+r.mult : (r.mult<1 ? ' 效果不佳…' : '');
  var moveN = D.moveName(pet.id, kind || (isSkill?'spell':'normal'));
  var armored = r.armorCut ? '（护甲吸收，普攻收效甚微·用知识技能破防！）' : '';
  /* 命中特效：冲击环 + 震屏 + 伤害飘字（延迟到爆发帧对齐） */
  if (FX){
    (function(val,cr){ setTimeout(function(){ FX.hit('bEnemyImg',cr); FX.damage('bEnemyImg',val,cr); }, isSkill?250:90); })(r.value, crit||r.mult>1);
  }
  log((subjectCrit?'💥 暴击！':'')+(isSkill?'✨':'⚔️')+moveN+' 造成 '+r.value+' 伤害'+eff+armored);
  if (this.monHp<=0){ this.monHp=0; this.win(); return; }
  /* 知识技能答对额外回一点 MP；普攻也能回少量 MP 供继续放技能 */
  if (isSkill){ pet.mp=Math.min(E.curMaxMp(pet), pet.mp+2); }
  else { pet.mp=Math.min(E.curMaxMp(pet), pet.mp+2); }
  E.save();
  setTimeout(function(){ Battle.enemyTurn(); }, 350);
};

Battle.enemyTurn = function(){
  if (!this.active || this.monHp<=0) return;
  var mon=this.mon;
  /* v6.4.1：保留玩家手动换宠的选择——当前出战宠物还活着就由它承受攻击，
   * 只有当前出战宠物已倒下（或不存在）时才回退到 firstAlive。
   * 旧逻辑无条件 E.S.active=firstAlive()，会把 switch 刚设置的 active 覆盖掉，
   * 导致"换宠日志显示成功、实际立刻打回第一只"的 bug。 */
  var cur=E.S.active;
  if (cur==null || cur<0 || !E.S.team[cur] || E.S.team[cur].hp<=0){
    var idx=E.firstAlive();
    if (idx<0){ this.lose(); return; }
    E.S.active=idx;
  }
  var pet=E.activePet();
  var r=E.monsterDamage(mon, pet, this.monLv);
  /* 🎯 针对性攻击：抓住薄弱点，锁定宠物属性弱点，伤害×1.6 且无视防御减伤 */
  var enrageTxt='';
  var rawDmg = r.value;
  if (this.enraged){
    rawDmg = Math.round(rawDmg * 1.6);
    enrageTxt = ' 🎯针对弱点！';
  }
  if (this.playerGuard) rawDmg = Math.round(rawDmg * 0.4);
  /* 致命保护：把所有增伤算完后统一封顶，避免越级怪一击秒杀玩家 */
  var dmg = E.hitCap(pet, rawDmg, this.isBoss);
  pet.hp = Math.max(0, pet.hp - dmg);
  E.save();
  pdAni('failed', 700);   /* Petdex 伙伴受击动作 */
  /* 玩家受击特效：红闪 + 震屏 + 伤害飘字 */
  if (FX){ FX.slash('bMyImg', FX.palette.hit); FX.hurt('bMyImg'); FX.damage('bMyImg', dmg, this.enraged); }
  var eff = r.mult>1 ? ' 克制！×'+r.mult : (r.mult<1 ? ' 被抵抗…' : '');
  log(mon.name+' 攻击 '+D.PET_BY_ID[pet.id].name+'，造成 '+dmg+' 伤害'+eff+(this.playerGuard?'（防御中）':'')+enrageTxt);
  this.playerGuard=false;
  if (pet.hp<=0){
    log(D.PET_BY_ID[pet.id].name+' 倒下了！');
    var next=E.firstAlive();
    if (next<0){ setTimeout(function(){Battle.lose();},400); return; }
    E.S.active=next; E.save();
    log('换上 '+D.PET_BY_ID[E.S.team[next].id].name+' 继续战斗！');
  }
  var self=this;
  setTimeout(function(){
    if (self.stunNext){
      /* 💫 眩晕：跳过玩家这一回合，怪物再攻一次 */
      self.stunNext=false;
      log('💫 '+D.PET_BY_ID[E.activePet().id].name+' 处于眩晕，无法行动！');
      if (self.onLog) self.onLog('眩晕中，跳过本回合（答对薄弱知识点可解除针对）');
      self.turn='enemy'; self.busy=true;
      setTimeout(function(){ if(self.active) self.enemyTurn(); }, 500);
      return;
    }
    self.turn='player'; self.busy=false; if(Battle.onTurn) Battle.onTurn();
  }, 400);
};

Battle.defend = function(){
  if(!this.active||this.busy) return;
  this.playerGuard=true; this.busy=true;
  log('🛡️ '+D.PET_BY_ID[E.activePet().id].name+' 进入防御姿态');
  this.enemyTurn();
};

Battle.useItem = function(k){
  if (!E.S.bag[k] || E.S.bag[k]<=0){ log('没有这个道具了'); this.busy=false; return; }
  var pet=E.activePet();
  var it=D.ITEMS[k]||{};
  /* v6.5.2：按 ITEMS.heal 的百分比恢复（随宠物最大生命/能量成长），
   * 兼容旧档：没有 heal 字段时回退到固定值。 */
  if (it.heal){
    var gotH=0, gotM=0, detail=[];
    if (it.heal.hp){
      var mx=E.curMaxHp(pet);
      gotH=Math.min(mx-pet.hp, Math.round(mx*it.heal.hp));
      if (gotH<0) gotH=0;
      pet.hp+=gotH; detail.push('恢复 '+gotH+' HP');
    }
    if (it.heal.mp){
      var mm=E.curMaxMp(pet);
      gotM=Math.min(mm-pet.mp, Math.round(mm*it.heal.mp));
      if (gotM<0) gotM=0;
      pet.mp+=gotM; detail.push('恢复 '+gotM+' MP');
    }
    log(it.emoji+' '+it.name+'：'+detail.join('、'));
    if(FX && (gotH||gotM)) FX.healText('bMyImg', gotH||gotM);
  }
  else if (k==='potion'){ pet.hp=Math.min(E.curMaxHp(pet),pet.hp+50); log('🧪 恢复 50 HP'); if(FX)FX.healText('bMyImg',50); }
  else if (k==='ether'){ pet.mp=Math.min(E.curMaxMp(pet),pet.mp+20); log('💎 恢复 20 MP'); if(FX)FX.healText('bMyImg',20); }
  else if (k==='antidote'){ log('🌿 使用了清醒草'); }
  else if (k==='candy'){ E.addExp(pet,60); log('🍬 获得 60 经验'); }
  else if (k==='revive'){
    /* 复活第一个倒下的宠物（HP<=0），没有则提示且不消耗道具 */
    var down=-1;
    for (var i=0;i<E.S.team.length;i++){ if (E.S.team[i].hp<=0){ down=i; break; } }
    if (down<0){ log('🌸 队伍里没有倒下的宠物，先留着吧'); this.busy=false; return; }
    var rp=E.S.team[down];
    rp.hp=Math.round(E.curMaxHp(rp)*0.5);
    E.S.active=down;   /* 复活的宠物接替出战 */
    log('🌸 还魂草：'+D.PET_BY_ID[rp.id].name+' 复活！恢复 50% HP');
    if(FX)FX.healText('bMyImg',rp.hp);
    E.S.bag[k]--;   /* 消耗一个还魂草 */
    E.save(); this.busy=true; this.enemyTurn();
    return;
  }
  E.S.bag[k]--; E.save(); this.busy=true; this.enemyTurn();
};

Battle.petFaint = function(){
  var next=E.firstAlive();
  if (next<0){ this.lose(); return; }
  E.S.active=next; this.busy=false;
};

Battle.win = function(){
  this.active=false;
  pdAni('wave', 2000);   /* Petdex 伙伴胜利挥手 */
  var exp=this.mon.exp + this.monLv*3, gold=this.mon.gold;
  if (this.isBoss){ exp=this.mon.exp; gold=this.mon.gold; E.S.stats.bosses++; E.S.bossDefeated[this.mon.key]=1; }
  else E.S.stats.kills++;
  /* 怪兽图鉴：记录每种怪兽/Boss 的击败次数 */
  if (window.RPG_CODEX) window.RPG_CODEX.recordMon(this.mon.key);
  if (window.RPG_TALENTS && window.RPG_TALENTS.goldMult) gold=Math.round(gold*window.RPG_TALENTS.goldMult());
  E.S.gold+=gold;
  var ups=[];
  E.alivePets().forEach(function(p){ E.addExp(p, exp, ups); });
  /* v6.4.1：战斗胜利后全队小幅回血 + 回蓝，倒下的宠物也会苏醒。
   * HP/MP 各按最大值的 20%/25% 回复，超过上限截断到 100%。
   * 这样战后不用频繁嗑药，倒下宠物也能自动复活（还魂草仍可战斗中救急）。 */
  var revived=[];
  E.S.team.forEach(function(p){
    var mh=E.curMaxHp(p);
    var wasDown=p.hp<=0;
    p.hp=Math.min(mh, p.hp + Math.round(mh*0.20));
    if (wasDown && p.hp>0) revived.push(D.PET_BY_ID[p.id].name);
    var mm=E.curMaxMp(p);
    p.mp=Math.min(mm, p.mp + Math.round(mm*0.25));
  });
  if (revived.length) log('🌸 战斗结束，'+revived.join('、')+' 苏醒了！');
  var qp = E.bumpQuest('kill', this.mon.key);
  if (this.isBoss) E.bumpQuest('boss', this.mon.key);
  /* 支线进度：击杀 / Boss / 等级 */
  E.bumpSide('kill', this.mon.key);
  if (this.isBoss) E.bumpSide('boss', this.mon.key);
  E.bumpSide('level');
  /* 战斗掉落（v6.5：补给 + 进化素材 + 碎片/整宠） */
  var drops = E.rollDrops(this.mon, this.isBoss);
  var dropTxt = drops.map(function(d){ return (d.emoji||'🎁')+d.name+'×'+d.n; }).join('、');
  E.save();
  log('🎉 胜利！获得 '+exp+' 经验、'+gold+' 金币'+(dropTxt?'；掉落 '+dropTxt:''));
  /* 胜利特效：礼花 + 掉落光柱 + 升级光柱 */
  if (FX){
    /* Pixelfx 移植：Boss 胜利追加二次大爆炸 */
    if (this.isBoss && FX.bigExplosion) setTimeout(function(){ FX.bigExplosion('bEnemyImg', 'fire'); }, 260);
    FX.victory(this.isBoss);
    FX.lootBeam();
    if (ups && ups.length) (function(){ setTimeout(function(){ FX.levelUp('bMyImg'); }, 500); })();
  }
  if (this.onEnd) this.onEnd({ win:true, exp:exp, gold:gold, ups:ups, quest:qp, drops:drops, isBoss:this.isBoss, mon:this.mon, revived:revived });
};

Battle.lose = function(){
  this.active=false;
  E.healAll();
  /* 失败损失少量金币 */
  var lost=Math.min(E.S.gold, Math.round(E.S.gold*0.1));
  E.S.gold-=lost; E.save();
  log('💤 队伍体力不支，被送回村庄休整（损失 '+lost+' 金币）');
  if (this.onEnd) this.onEnd({ win:false, lost:lost });
};

Battle.end = function(reason){
  this.active=false;
  if (this.onEnd) this.onEnd({ win:false, reason:reason });
};

window.RPG_BATTLE = Battle;
