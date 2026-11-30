/* ============================================================
 * 知识大陆 · 知识远征  —  核心引擎
 * 存档 / 队伍状态 / 等级经验 / 伤害公式 / 题库出题桥接
 * 独立 localStorage 命名空间：rpg.*
 * ============================================================ */
'use strict';
var D = window.RPG_DATA;

var SAVE_KEY = 'rpg.save.v1';
var mem = {};
function lsGet(k){ try { var v=localStorage.getItem(k); return v===null?(k in mem?mem[k]:null):v; } catch(e){ return k in mem?mem[k]:null; } }
function lsSet(k,v){ mem[k]=v; try{ localStorage.setItem(k,v); }catch(e){} }

/* ---------- 存档结构 ---------- */
function newSave(teamIds, grade){
  var team = teamIds.map(function(id){
    var p = D.PET_BY_ID[id];
    return {
      id:id, lv:1, exp:0, evo:0,
      hp:maxHp(p), mp:maxMp(p)
    };
  });
  return {
    v:1, grade:grade||'g3',
    team:team, active:0,
    roster:{},   /* 已拥有但未上阵的宠物状态：id -> {id,lv,exp,hp,mp,evo} */
    bag:{ potion:3, potion2:0, potion3:0, ether:1, ether2:0, antidote:1, candy:0 },
    evoMats:{},  /* 进化素材：mat_fire/mat_water/.../mat_core -> 数量 */
    shards:{},   /* 宠物碎片：petId -> 数量（集齐可召唤） */
    gold:120,
    player:{ x:D.MAP_CFG.spawn.x, y:D.MAP_CFG.spawn.y },
    quests:{ active:'q1', done:{}, prog:{} },
    side:{ accepted:{}, done:{}, prog:{} },
    stats:{ kills:0, quizzes:0, quizOk:0, bosses:0, chests:0, steps:0, evolutions:0 },
    chestsOpened:{},
    bossDefeated:{},
    explored:{ 0:1 },   /* 探索地图：已发现区域 id -> 1（起点草原默认已探索） */
    codex:{ pets:{}, mons:{}, ach:{} },
    npcFriend:{},   /* NPC 好感度：name -> 数值 */
    talents:{ cloud:0, spent:0, nodes:{} },  /* 天赋树：星尘/已投入/已解锁节点 */
    seenIntro:false
  };
}
function maxHp(p){ return p.base.hp + D.RAR[p.rar]*4; }
function maxMp(p){ return 30 + D.RAR[p.rar]*2; }
function petStat(pet, key){
  var base = D.PET_BY_ID[pet.id];
  /* v6.5：按宠物类型的成长曲线（早熟/均衡/晚熟），不再一刀切线性 */
  var growth = D.growthAt(D.curveOf(base), pet.lv);
  /* 进化加成：每阶 +12% 全属性 */
  var evoM = D.evoMult(pet.evo);
  var val = base.base[key] * growth * evoM;
  /* 天赋加成：atk/def/hp/spd 对应分支倍率 */
  if (window.RPG_TALENTS && window.RPG_TALENTS.statMult) val *= window.RPG_TALENTS.statMult(key);
  return Math.round(val) + (key==='hp' ? D.RAR[base.rar]*4 : 0);
}
function curMaxHp(pet){ return petStat(pet,'hp'); }
function curMaxMp(pet){ return D.PET_BY_ID[pet.id] ? maxMp(D.PET_BY_ID[pet.id]) : 30; }

/* ---------- 经验与升级 ---------- */
function expNeed(lv){ return Math.round(30 * Math.pow(lv, 1.45)); }
function addExp(pet, amount, log){
  if (window.RPG_TALENTS && window.RPG_TALENTS.expMult) amount=Math.round(amount*window.RPG_TALENTS.expMult());
  pet.exp += amount;
  var lvUp = 0;
  while (pet.lv < 60 && pet.exp >= expNeed(pet.lv)) {
    pet.exp -= expNeed(pet.lv);
    pet.lv++;
    lvUp++;
    var beforeStage = D.stageForLv(pet.lv-1).key;
    var afterStage = D.stageForLv(pet.lv).key;
    /* 升级回满并提升上限 */
    pet.hp = curMaxHp(pet); pet.mp = curMaxMp(pet);
    var petName = (D.PET_BY_ID[pet.id] && D.PET_BY_ID[pet.id].name) || pet.id;
    if (log) log.push(petName + ' 升到 Lv' + pet.lv + (beforeStage!==afterStage ? ' · 进化为'+D.stageForLv(pet.lv).name+'形态！' : ''));
  }
  return lvUp;
}

/* ---------- 存档读写 ---------- */
var S = null;
function load(){
  try { S = JSON.parse(lsGet(SAVE_KEY) || 'null'); } catch(e){ S=null; }
  if (S) migrate(S);
  /* 旧档图鉴迁移：从已有战绩/队伍反推，避免升级后图鉴空白 */
  if (S && window.RPG_CODEX) window.RPG_CODEX.migrateFromStats();
  return S;
}
/* 旧存档迁移：给老版本存档补齐新增字段，保证升级不丢档 */
function migrate(s){
  if (!s.side) s.side = { accepted:{}, done:{}, prog:{} };
  if (!s.side.accepted) s.side.accepted = {};
  if (!s.side.done) s.side.done = {};
  if (!s.side.prog) s.side.prog = {};
  /* v6.6：老档补齐支线统计基线。已接支线用「当前累计-现有进度」反推，保留原有进度。 */
  if (!s.side.base) s.side.base = {};
  if (!s.stats) s.stats = {};
  var _st = s.stats;
  /* v7.2：老档补齐 evolutions 统计字段 */
  if (typeof _st.evolutions!=='number') _st.evolutions = 0;
  (D.SIDE_QUESTS||[]).forEach(function(q){
    if (s.side.base[q.id] || !s.side.accepted[q.id]) return;
    var cur = q.type==='kill'?(_st.kills||0):q.type==='chest'?(_st.chests||0):q.type==='quiz'?(_st.quizOk||0)
            :q.type==='steps'?(_st.steps||0):q.type==='evo'?(_st.evolutions||0):0;
    var kept = s.side.prog[q.id]||0;
    s.side.base[q.id] = Math.max(0, cur-kept);
  });
  if (!s.chestsOpened) s.chestsOpened = {};
  if (!s.bossDefeated) s.bossDefeated = {};
  if (!s.explored) s.explored = { 0:1 };   /* 老档：默认把当前所在区域视为已探索 */
  if (typeof s.player==='object' && s.player && typeof s.player.x==='number'){
    var _z=D.MAP_CFG.zones.find(function(z){ return s.player.y>=z.y0&&s.player.y<z.y1&&s.player.x>=z.x0&&s.player.x<z.x1; });
    if (_z) s.explored[_z.id]=1;
  }
  if (!s.roster) s.roster = {};
  /* v6.5.2 新道具：老档补齐字段（值保持 0，不凭空送高级药水） */
  if (!s.bag) s.bag = {};
  ['potion','potion2','potion3','ether','ether2','antidote','candy','revive'].forEach(function(k){
    if (typeof s.bag[k] !== 'number') s.bag[k] = 0;
  });
  /* v6.5 新增字段迁移 */
  if (!s.evoMats) s.evoMats = {};
  if (!s.shards) s.shards = {};
  [].concat(s.team||[], Object.keys(s.roster).map(function(k){return s.roster[k];})).forEach(function(p){
    if (p && typeof p.evo!=='number') p.evo = 0;
  });
  if (!s.codex) s.codex = { pets:{}, mons:{}, ach:{} };
  if (!s.codex.pets) s.codex.pets = {};
  if (!s.codex.mons) s.codex.mons = {};
  if (!s.codex.ach) s.codex.ach = {};
  if (!s.npcFriend) s.npcFriend = {};
  if (!s.talents) s.talents = { cloud:0, spent:0, nodes:{} };
  if (typeof s.talents.cloud !== 'number') s.talents.cloud = 0;
  if (typeof s.talents.spent !== 'number') s.talents.spent = 0;
  if (!s.talents.nodes) s.talents.nodes = {};
  /* 老档初始化引导标记：已有队伍视为已引导过，避免突然弹教程 */
  if (typeof s.tutorialDone !== 'boolean') s.tutorialDone = false;
}
function save(){
  if (S) lsSet(SAVE_KEY, JSON.stringify(S));
  /* 每次存档后自动检查成就（codex.js 内部防递归，成就奖励直接落盘） */
  if (S && window.RPG_CODEX) window.RPG_CODEX.autoCheck();
}
function hasSave(){ return !!load(); }
function init(teamIds, grade){
  S = newSave(teamIds, grade);
  /* 初始队伍同时写入仓库 */
  S.team.forEach(function(p){ S.roster[p.id] = p; });
  save();
  if (window.RPG_CODEX) window.RPG_CODEX.syncTeam();
  return S;
}
function reset(){ S=null; try{ localStorage.removeItem(SAVE_KEY);}catch(e){} delete mem[SAVE_KEY]; }

/* ---------- 队伍操作 ---------- */
function activePet(){ return S && S.team[S.active]; }
function alivePets(){ return S ? S.team.filter(function(p){ return p.hp>0; }) : []; }
function firstAlive(){ for (var i=0;i<S.team.length;i++) if (S.team[i].hp>0) return i; return -1; }
function healAll(){ S.team.forEach(function(p){ p.hp=curMaxHp(p); p.mp=curMaxMp(p); }); save(); }

/* ---------- 探索系统（借鉴 Veloren 等开放世界的“发现未知”） ----------
 * 每个区域首次踏入时点亮并给探索奖励（金币 + 知识星尘），已探索则不再重复给。
 * 返回 { first, zone, gold, dust }；first=false 时其余字段为 0/null。 */
function discoverZone(id){
  if (!S || id==null) return { first:false, gold:0, dust:0 };
  if (!S.explored) S.explored = {};
  if (S.explored[id]) return { first:false, gold:0, dust:0 };
  S.explored[id] = 1;
  var z = D.MAP_CFG.zones[id];
  var gold = 30 + id*25;                    // 越危险的区域奖励越多
  var dust = 0;
  if (window.RPG_TALENTS && window.RPG_TALENTS.earnFromCoverage){
    dust = window.RPG_TALENTS.earnFromCoverage(2);  // 探索也算一种“掌握”，给星尘
  }
  S.gold += gold;
  save();
  return { first:true, zone:z, gold:gold, dust:dust };
}
function exploreCount(){
  if (!S || !S.explored) return 0;
  return D.MAP_CFG.zones.filter(function(z){ return S.explored[z.id]; }).length;
}

/* ---------- 宠物仓库 / 出战编队 ----------
 * roster 保存所有「已拥有」宠物的养成状态；team 是其中 3 只的出战顺序。
 * 换宠只改 team 组成，宠物等级/经验/HP 都留在 roster，切换不丢进度。 */
function makePetState(id){
  var p = D.PET_BY_ID[id];
  return { id:id, lv:1, exp:0, evo:0, hp:maxHp(p), mp:maxMp(p) };
}
/* 把当前 team 的状态同步回 roster（换宠前调用，保证不丢状态） */
function syncRoster(){
  if (!S) return;
  S.team.forEach(function(p){
    var st = p.lv ? p : makePetState(p.id);
    S.roster[st.id] = st;
  });
}
/* 已拥有的全部宠物 id（图鉴解锁的 + 队伍里的） */
function ownedIds(){
  if (!S) return [];
  var ids = [], seen = {};
  (S.team||[]).forEach(function(p){ if(!seen[p.id]){seen[p.id]=1;ids.push(p.id);} });
  var c = S.codex && S.codex.pets || {};
  Object.keys(c).forEach(function(id){ if(c[id] && D.PET_BY_ID[id] && !seen[id]){seen[id]=1;ids.push(id);} });
  if (S.roster) Object.keys(S.roster).forEach(function(id){ if(D.PET_BY_ID[id] && !seen[id]){seen[id]=1;ids.push(id);} });
  return ids;
}
/* 取某只已拥有宠物的养成状态（优先 roster，否则新建） */
function rosterState(id){
  if (!S) return null;
  if (S.team) { var t=S.team.find(function(p){return p.id===id;}); if (t) return t; }
  if (S.roster && S.roster[id]) return S.roster[id];
  var st = makePetState(id);
  S.roster[id] = st;
  return st;
}
/* 设置出战队伍：ids 为宠物 id 数组（最多 3 只，至少 1 只） */
function setTeam(ids){
  if (!S || !ids || !ids.length) return false;
  syncRoster();
  var team = [];
  ids.slice(0,3).forEach(function(id){
    if (!D.PET_BY_ID[id]) return;
    if (team.some(function(p){return p.id===id;})) return;   // 去重
    var st = S.roster[id] || makePetState(id);
    S.roster[id] = st;                                        // 确保仓库保留
    team.push(st);
  });
  if (!team.length) return false;
  S.team = team;
  if (S.active >= team.length) S.active = 0;
  save();
  if (window.RPG_CODEX) window.RPG_CODEX.syncTeam();
  return true;
}
/* 将一只新宠物加入仓库并解锁图鉴（召唤/奖励时用） */
function gainPet(id){
  if (!S || !D.PET_BY_ID[id]) return false;
  if (!S.roster) S.roster = {};
  if (!S.roster[id]) S.roster[id] = makePetState(id);
  if (window.RPG_CODEX) window.RPG_CODEX.unlockPet(id, true);
  save();
  return true;
}

/* ---------- v6.4.9 动态难度 ----------
 * 问题：玩家伤害是乘性叠加（攻击天赋×暴击×技能×克制 ≈ 十几倍），
 *       而怪物的血量/伤害只线性增长，导致满天赋后越级也能秒杀，预警形同虚设。
 * 方案：怪物强度 = 超线性等级成长 × 天赋自适应(部分抵消) × 等级差压制。
 *   - 天赋自适应：抵消约 45% 天赋增幅，保留「变强爽感」但不碾压；
 *   - 等级差压制：怪物高于宠物越多，攻防血越强，让「越级预警」名副其实；
 *   - 宠物高于怪物时怪物略弱，保证低级区练级流畅。
 * damage / monsterDamage / forecast / Battle.start 共用同一套系数，保证预判准确。 */
function talentPower(){
  var t=window.RPG_TALENTS; if(!t||!t.statMult) return 1;
  var atkM=t.statMult('atk')||1;       // 1.0 ~ 1.5+（火/暗攻击节点 + 精通）
  var cb=t.critBonus()||0;             // 0 ~ 1.6+（暴击伤害节点 + 精通）
  return 1 + (atkM-1)*0.9 + cb*0.45;   // 满配≈2.17
}
/* 怪物成长系数：hp 用于血量，atk 用于攻击，def 用于防御/护甲。
 * 血量是主要难度杠杆（打得久），攻击/防御温和成长，避免一击秒杀或伤害打不动。 */
function monScale(monLv, petLv, mon){
  var lv=monLv||1, n=Math.max(0,lv-1);
  var gradeHp=1 + n*0.17 + n*n*0.016;  // 血量超线性（Lv10≈3.83，原线性2.44）
  var gradeAtk=1 + n*0.09 + n*n*0.005; // 攻击温和成长（Lv10≈2.36）
  var tp=talentPower();
  var adapt=1 + (tp-1)*0.45;           // 天赋自适应：抵消 45%
  var gap=lv-(petLv||1);
  var gapUp=gap>2 ? Math.min(0.9,(gap-2)*0.11) : 0;   // 越级压制：每高1级+11%，最多+90%
  var gapDn=gap<-3 ? Math.min(0.4,(-gap-3)*0.07) : 0; // 反压：宠物高很多时怪物变弱，练级友好
  /* v6.5 精英怪强度加成：血 ×1.75、攻 ×1.32（Boss 自身 base 已很高，不再叠加） */
  var tier = (mon && D.monsterTier(mon)) || 'normal';
  var tHp = tier==='elite' ? D.TIER.elite.hp : 1;
  var tAtk = tier==='elite' ? D.TIER.elite.atk : 1;
  var tDef = tier==='elite' ? 1.25 : 1;
  return {
    hp:  gradeHp*adapt*(1+gapUp*0.75)*(1-gapDn)*tHp,
    atk: gradeAtk*(1+(tp-1)*0.2)*(1+gapUp*0.3)*(1-gapDn*0.7)*tAtk,
    def: (1 + n*0.05 + n*n*0.003)*(1+gapUp*0.3)*(1-gapDn*0.5)*tDef,
    gap:gap, gapUp:gapUp, tp:tp, grade:gradeHp, tier:tier
  };
}
/* 暴击倍率软上限：防止精通无限堆叠后倍率爆炸（保留早期成长，后期收敛） */
function critBoost(cb){ return Math.min(2.8, 2 + (cb||0)); }
/* 致命保护：单次伤害不超过玩家最大HP的 68%（Boss 85%），
 * 让越级战斗「很疼但能扛 2 下」，保留答题/换宠/用药的操作空间，杜绝一击秒杀。 */
function hitCap(pet, raw, isBoss){
  var maxHp=curMaxHp(pet);
  return Math.max(1, Math.min(raw, Math.round(maxHp*(isBoss?0.85:0.68))));
}

/* ---------- 伤害公式 ---------- */
/* 护甲：怪物等级越高护甲越厚。普攻被护甲大幅削减，答题技能可破防无视护甲。
 * 这样中后期怪物「不答题放技能就几乎打不动」，逼用户持续答题。 */
function monsterArmor(defMon, monLv){
  var lv = monLv || 1;
  if (lv <= 2) return 0;                       // 前两级无护甲，新手友好
  return Math.round((lv-2) * (3.2 + defMon.base.def*0.25));
}
function damage(atkPet, atkStat, defMon, power, isSkill, monLv){
  var a = petStat(atkPet,'atk');
  var sc = monScale(monLv, atkPet.lv, defMon);
  var d = defMon.base.def * sc.def;
  var mult = D.elemMult(D.PET_BY_ID[atkPet.id].elem, defMon.elem);
  var armor = isSkill ? 0 : monsterArmor(defMon, monLv);  // 技能破防，无视护甲
  var raw = a*power - d*0.5 - armor;
  /* 普攻被护甲压到极低时，保底仅 1~2 点（体现「必须答题」） */
  var base = Math.max(isSkill ? 1 : 1, Math.round(raw * (0.9 + Math.random()*0.2)));
  var value = Math.max(1, Math.round(base*mult));
  return { value: value, mult:mult, armorCut: (!isSkill && armor>0 && raw <= a*power*0.35) };
}
function monsterDamage(mon, targetPet, monLv){
  var lv = monLv || 1;
  var sc = monScale(lv, targetPet.lv, mon);
  var a = mon.base.atk * sc.atk;
  var d = petStat(targetPet,'def');
  var mult = D.elemMult(mon.elem, D.PET_BY_ID[targetPet.id].elem);
  var base = Math.max(1, Math.round((a - d*0.4) * (0.9+Math.random()*0.2)));
  return { value: Math.max(1, Math.round(base*mult)), mult:mult };
}

/* ---------- 攻击预判（借鉴 Wesnoth / Unciv 的伤害预览） ----------
 * 与 damage/monsterDamage 用同一套公式，但把随机波动固定成中位系数 1.0，
 * 得到稳定的“预计伤害”数字。只读、不消耗随机数、不改存档。
 * 返回 { me:普攻/技能/必杀对怪物的预估, back:怪物反击预估值, ... }
 */
function forecast(atkPet, defMon, monLv, crit){
  var lv = monLv || 1;
  var a = petStat(atkPet,'atk');
  var sc = monScale(lv, atkPet.lv, defMon);
  var d = defMon.base.def * sc.def;
  var pe = D.PET_BY_ID[atkPet.id] ? D.PET_BY_ID[atkPet.id].elem : 'light';
  var mult = D.elemMult(pe, defMon.elem);       // 属性克制倍率 1.6 / 1 / 0.7
  var armor = monsterArmor(defMon, lv);         // 普攻会被护甲削减，技能破防
  function hit(power, isSkill, crit){
    var raw = a*power - d*0.5 - (isSkill?0:armor);
    var val = Math.max(isSkill?1:1, Math.round(raw*1.0));   // 中位：随机系数取 1.0
    val = Math.max(1, Math.round(val*mult));
    /* 天赋暴击加成（与 playerAttack 一致，含软上限） */
    var boost = 1;
    if (crit && isSkill){
      var cb = (window.RPG_TALENTS && window.RPG_TALENTS.critBonus) ? window.RPG_TALENTS.critBonus() : 0;
      boost = critBoost(cb);
    }
    return Math.max(1, Math.round(val*boost));
  }
  var ma = defMon.base.atk * sc.atk;
  var md = petStat(atkPet,'def');
  var mm = D.elemMult(defMon.elem, pe);
  var isBoss = (D.BOSSES||[]).some(function(b){ return b.key===defMon.key; });
  var backRaw = Math.max(1, Math.round(Math.max(1, Math.round(ma - md*0.4))*mm));
  var back = hitCap(atkPet, backRaw, isBoss);   // 与实际 enemyTurn 一致
  return {
    normal: hit(1.0, false),
    spell:  hit(D.SKILLS.spell.power, true),
    ult:    hit(D.SKILLS.ult.power, true),
    spellCrit: hit(D.SKILLS.spell.power, true, true),
    ultCrit:   hit(D.SKILLS.ult.power,  true, true),
    back: back,
    mult: mult, backMult: mm,
    armor: armor, gap:sc.gap, gapUp:sc.gapUp,
    relation: mult>1?'adv':(mult<1?'dis':'even')   // 克制 / 被克 / 平势
  };
}

/* ---------- 题库出题桥接 ----------
 * 复用 battle 的知识分片数据（data/knowledge.js + data/kg/gN.js）。
 * 按当前年级随机抽一道有题库的知识点，软化为选择题副本。
 */
function ensureGradeLoaded(grade, cb){
  if (window.KG_LOADED && window.KG_LOADED[grade]) { cb && cb(true); return; }
  if (!window.KG_API) { cb && cb(false); return; }
  window.KG_API.load(grade, function(ok){ cb && cb(ok); });
}
function pickQuestion(grade, usedTexts){
  var bank = window.KG_BANK && window.KG_BANK[grade];
  if (!bank) return null;
  var subs = Object.keys(bank);
  if (!subs.length) return null;
  /* KG_BANK[grade][subj] = [题目...]，每题带 kid/q/tp/o/a */
  var all = [];
  subs.forEach(function(s){
    (bank[s]||[]).forEach(function(q){ if (!usedTexts || !usedTexts[q.q]) all.push(q); });
  });
  if (!all.length) {
    subs.forEach(function(s){ all = all.concat(bank[s]||[]); });
  }
  if (!all.length) return null;
  var q = all[Math.floor(Math.random()*all.length)];
  var fq = formatBankQ(q);
  /* 标注题目所属学科，供战斗暴击判定 */
  for (var sb in bank){ if ((bank[sb]||[]).indexOf(q)>=0){ fq.subj = sb; break; } }
  return fq;
}
/* v6.1.1：题库 a 索引系统性错误（约74%的题被错写成 0），正确答案在 ans 字段。
 * 统一校正：ans 为 A/B/C 字母 → 用字母定位；ans 为文本 → 去选项里匹配；都失败才回退 a。 */
function correctChoiceIndex(q){
  var opts=q.o||[];
  var raw=String(q.ans==null?'':q.ans).trim();
  /* 单个字母 A~J */
  if (/^[A-Ja-j]$/.test(raw)){
    var idx=raw.toUpperCase().charCodeAt(0)-65;
    if (idx<opts.length) return idx;
  }
  /* 文本答案：去选项里找一致项（忽略空白/大小写） */
  var norm=function(s){ return String(s==null?'':s).replace(/\s+/g,'').toLowerCase(); };
  var na=norm(raw);
  if (na) for (var i=0;i<opts.length;i++) if (norm(opts[i])===na) return i;
  /* 回退：a 字段（部分老题 ans 缺失时仍可用） */
  return q.a|0;
}

/* 把题库原始题格式化为可作答结构（选项打散/填空转选择）；供 pickQuestion 与关卡战役复用 */
function formatBankQ(q){
  var out = { q:q.q, tp:q.tp, kid:q.kid, kn:q.kn, exp:q.exp, f:q.f, unit:q.unit, uidx:q.uidx };
  if (q.tp==='choice' && q.o && q.o.length){
    var right = correctChoiceIndex(q);
    var opts = q.o.map(function(t,i){ return {t:t, right:i===right}; });
    for (var i=opts.length-1;i>0;i--){ var j=Math.floor(Math.random()*(i+1)); var t=opts[i];opts[i]=opts[j];opts[j]=t; }
    out.o = opts.map(function(x){return x.t;}); out.a = opts.findIndex(function(x){return x.right;});
    out.tp='choice';
  } else {
    /* fill/short：尝试用数字选项转成 choice，否则保留填空由玩家输入 */
    var num = numericOpts(q.ans);
    if (num){ out.tp='choice'; out.o=num.o; out.a=num.a; }
    else { out.tp='fill'; out.ans=q.ans; out.ac=q.ac||[]; }
  }
  return out;
}
function numericOpts(ans){
  var s = String(ans==null?'':ans).trim(); if(!s) return null;
  if (!/^-?\d+(?:\.\d+)?$/.test(s)) return null;
  var v=Number(s), dec=(s.split('.')[1]||'').length;
  var step = Math.abs(v)>=100?10:(Math.abs(v)>=10?2:1);
  var opts=[], cands=[step,-step,step*2,-step*2,1,-1];
  for (var k=0;k<cands.length && opts.length<3;k++){
    var nv=v+cands[k]; if(nv<0) continue;
    var txt=dec?nv.toFixed(dec):String(Math.round(nv));
    if(txt!==s && opts.indexOf(txt)<0) opts.push(txt);
  }
  if (opts.length<3) return null;
  var all=opts.slice(0,3).concat([s]);
  for (var i=all.length-1;i>0;i--){ var j=Math.floor(Math.random()*(i+1)); var t=all[i];all[i]=all[j];all[j]=t; }
  return { o:all, a:all.indexOf(s) };
}
function judge(q, input){
  if (q.tp==='choice') return Number(input)===q.a;
  var norm=function(s){return String(s==null?'':s).replace(/\s+/g,'').toLowerCase();};
  var ans=norm(q.ans), inp=norm(input);
  if (inp===ans) return true;
  if ((q.ac||[]).some(function(a){return norm(a)===inp;})) return true;
  var an=parseFloat(ans), inn=parseFloat(inp);
  if (!isNaN(an)&&!isNaN(inn)&&Math.abs(an-inn)<1e-6) return true;
  return false;
}

/* ---------- 任务进度 ---------- */
function quest(id){ return D.QUESTS.find(function(q){return q.id===id;}); }
function curQuest(){ return S ? quest(S.quests.active) : null; }

/* v6.6：任务进度统一从「全局累计状态」回填计算。
 * 修复：玩家提前打死 Boss/提前答题开箱后再接任务，进度应被正确认可，
 * 而不是只认「接任务之后」的增量事件。全局来源是唯一可信进度。 */
function questProgressFromStats(q){
  if (!S || !q) return 0;
  var st = S.stats || {};
  if (q.type==='boss') return S.bossDefeated && S.bossDefeated[q.boss] ? q.need : 0;
  if (q.type==='level') return Math.max.apply(null, (S.team||[{lv:1}]).map(function(p){return p.lv||1;}));
  if (q.type==='kill')  return st.kills||0;
  if (q.type==='chest') return st.chests||0;
  if (q.type==='quiz')  return st.quizOk||0;
  return 0;
}
/* 刷新某条主线任务的进度（从全局回填），返回是否刚好本次达成 */
function syncQuestProgress(q){
  if (!S || !q) return false;
  var was = (S.quests.prog[q.id]||0) >= q.need;
  S.quests.prog[q.id] = questProgressFromStats(q);
  var now = (S.quests.prog[q.id]||0) >= q.need;
  return (!was && now);  // 本次新达成
}
function bumpQuest(type, param){
  if (!S) return null;
  var q = curQuest(); if (!q) return null;
  /* 只处理与当前任务类型匹配的事件（其他类型无需刷新） */
  if (type && q.type!=='boss' && q.type!=='level' && q.type!==type) return null;
  if (q.type==='boss' && param && param!==q.boss) return null;
  var justDone = syncQuestProgress(q);
  save();
  return { quest:q, done:(S.quests.prog[q.id]||0)>=q.need, prog:S.quests.prog[q.id], justDone:justDone };
}
function completeQuest(){
  if (!S) return null;
  var q = curQuest(); if (!q) return null;
  S.quests.done[q.id]=1;
  S.gold += q.reward.gold;
  var first = S.team[0];
  var ups=[]; addExp(first, q.reward.exp, ups);
  /* 找下一个未完成主线 */
  var idx = D.QUESTS.findIndex(function(x){return x.id===q.id;});
  var next = D.QUESTS[idx+1];
  S.quests.active = next ? next.id : '';
  save();
  return { q:q, next:next, ups:ups };
}
function turnInAvailable(){
  if (!S) return false;
  var q=curQuest(); if(!q) return false;
  /* v6.6：实时从全局状态回填，保证「提前打死 Boss / 提前答题」后交付被认可 */
  var p = questProgressFromStats(q);
  if (p > (S.quests.prog[q.id]||0)){ S.quests.prog[q.id]=p; save(); }
  return (S.quests.prog[q.id]||0) >= q.need;
}

/* ---------- 支线任务 ---------- */
function sideQuest(id){ return D.SIDE_QUESTS.find(function(q){return q.id===id;}); }
/* v6.6：支线累计类任务记录「接取时的全局基线」，进度=当前累计-基线，
 * 避免提前完成的战绩被重复计数；boss 类直接读 bossDefeated。 */
function sideStatBase(q){
  if (!S) return 0;
  var st=S.stats||{};
  if (q.type==='kill')  return st.kills||0;
  if (q.type==='chest') return st.chests||0;
  if (q.type==='quiz')  return st.quizOk||0;
  if (q.type==='steps') return st.steps||0;
  if (q.type==='evo')   return st.evolutions||0;
  if (q.type==='level') return 0;
  return 0;
}
function sideProgressFromStats(q){
  if (!S || !q) return 0;
  if (q.type==='boss') return S.bossDefeated && S.bossDefeated[q.boss] ? q.need : 0;
  if (q.type==='level') return Math.max.apply(null,(S.team||[{lv:1}]).map(function(p){return p.lv||1;}));
  var base=(S.side.base&&S.side.base[q.id])||0;
  var cur=sideStatBase(q);
  return Math.max(0, cur-base);
}
function acceptSide(id){
  if (!S) return null;
  var q=sideQuest(id); if(!q) return null;
  if (S.side.done[id]) return { q:q, status:'done' };
  if (S.side.accepted[id]) return { q:q, status:'accepted' };
  if (!S.side.base) S.side.base={};
  S.side.base[q.id]=sideStatBase(q);
  S.side.accepted[id]=1; S.side.prog[id]=sideProgressFromStats(q); save();
  return { q:q, status:'new' };
}
/* 支线进度推进：v6.6 统一从全局状态回填（含提前击杀 Boss） */
function bumpSide(type, param){
  if (!S) return [];
  var changed=[];
  D.SIDE_QUESTS.forEach(function(q){
    if (!S.side.accepted[q.id] || S.side.done[q.id]) return;
    if (type && q.type!=='boss' && q.type!=='level' && q.type!==type) return;
    if (q.type==='boss' && param && param!==q.boss) return;
    var was=S.side.prog[q.id]||0;
    var prog=sideProgressFromStats(q);
    if (prog<=was) return;
    S.side.prog[q.id]=prog;
    changed.push({ q:q, prog:prog, done:prog>=q.need, gained:prog-was });
  });
  if (changed.length) save();
  return changed;
}
function sideTurnInAvailable(id){
  if (!S) return false;
  var q=sideQuest(id); if(!q||!S.side.accepted[id]||S.side.done[id]) return false;
  /* 实时回填 */
  var p=sideProgressFromStats(q);
  if (p>(S.side.prog[id]||0)){ S.side.prog[id]=p; save(); }
  return (S.side.prog[id]||0) >= q.need;
}
function completeSide(id){
  if (!S) return null;
  var q=sideQuest(id); if(!q||!sideTurnInAvailable(id)) return null;
  S.side.done[id]=1;
  S.gold+=q.reward.gold;
  /* v6.5：发放专属进化素材奖励 */
  var gainedMats={};
  if (q.reward.mats){
    if (!S.evoMats) S.evoMats={};
    Object.keys(q.reward.mats).forEach(function(mk){
      var n=q.reward.mats[mk]; S.evoMats[mk]=(S.evoMats[mk]||0)+n; gainedMats[mk]=n;
    });
  }
  var ups=[]; addExp(S.team[0], q.reward.exp, ups);
  save();
  return { q:q, ups:ups, mats:gainedMats };
}
/* 某 NPC 可交付的支线（已接且完成） */
function readySideForNPC(name){
  if (!S) return [];
  return D.SIDE_QUESTS.filter(function(q){ return q.npc===name && sideTurnInAvailable(q.id); });
}
/* 某 NPC 可接取的支线（未接未完成） */
function openSideForNPC(name){
  if (!S) return [];
  return D.SIDE_QUESTS.filter(function(q){ return q.npc===name && !S.side.accepted[q.id] && !S.side.done[q.id]; });
}

/* ---------- v6.5 战斗掉落：补给 + 进化素材 + 宠物碎片/整宠 ---------- */
/* 返回条目结构：{kind:'item'|'mat'|'shard'|'pet', key, n, name, emoji} */
function rollDrops(mon, isBoss){
  if (!S) return [];
  var tier = isBoss ? 'boss' : D.monsterTier(mon);
  var table = D.DROPS[tier] || D.DROPS.common;
  var rate = D.DROP_RATE[tier] || D.DROP_RATE.normal;
  var got=[];
  /* 1) 补给道具 */
  table.forEach(function(d){
    if (Math.random() < d.rate){
      var n = d.min + Math.floor(Math.random()*(d.max-d.min+1));
      if (n>0){ S.bag[d.item]=(S.bag[d.item]||0)+n; got.push({ kind:'item', key:d.item, n:n, name:D.ITEMS[d.item]?D.ITEMS[d.item].name:d.item, emoji:D.ITEMS[d.item]?D.ITEMS[d.item].emoji:'🎁' }); }
    }
  });
  /* 2) 进化素材：按怪物属性掉对应精华；通用核心按概率掉 */
  if (mon && mon.elem && D.EVOMATS['mat_'+mon.elem] && Math.random() < rate.mat){
    var mk='mat_'+mon.elem, mn = tier==='boss'?3:(tier==='elite'?2:1);
    S.evoMats[mk]=(S.evoMats[mk]||0)+mn;
    got.push({ kind:'mat', key:mk, n:mn, name:D.EVOMATS[mk].name, emoji:D.EVOMATS[mk].emoji });
  }
  if (Math.random() < rate.core){
    var cn = tier==='boss'?2:1;
    S.evoMats.mat_core=(S.evoMats.mat_core||0)+cn;
    got.push({ kind:'mat', key:'mat_core', n:cn, name:D.EVOMATS.mat_core.name, emoji:D.EVOMATS.mat_core.emoji });
  }
  /* 3) 宠物碎片 / 完整宠物：从未拥有的宠物池中抽，Boss 概率更高 */
  if (Math.random() < rate.shard){
    var pool = D.PETS.filter(function(p){ return !isOwned(p.id); });
    if (pool.length){
      var target = pool[Math.floor(Math.random()*pool.length)];
      var sn = tier==='boss'?8:(tier==='elite'?4:2);
      S.shards[target.id]=(S.shards[target.id]||0)+sn;
      got.push({ kind:'shard', key:target.id, n:sn, name:target.name+'碎片', emoji:'🧩' });
    }
  }
  if (Math.random() < rate.wholePet){
    var pool2 = D.PETS.filter(function(p){ return !isOwned(p.id); });
    if (pool2.length){
      /* 整宠偏向稀有：精英/Boss 才给，普通怪极少 */
      var rares = pool2.filter(function(p){ return p.rar==='SR'||p.rar==='SSR'; });
      var pickFrom = (rares.length && Math.random()<0.5) ? rares : pool2;
      var whole = pickFrom[Math.floor(Math.random()*pickFrom.length)];
      gainPet(whole.id);
      got.push({ kind:'pet', key:whole.id, n:1, name:whole.name, emoji:'🐾' });
    }
  }
  if (got.length) save();
  return got;
}
/* 是否已拥有某宠物（图鉴解锁/仓库/队伍任一处） */
function isOwned(id){
  if (!S) return false;
  if ((S.team||[]).some(function(p){return p.id===id;})) return true;
  if (S.roster && S.roster[id]) return true;
  if (S.codex && S.codex.pets && S.codex.pets[id]) return true;
  return false;
}
/* ---------- v6.5 进化系统 ---------- */
/* 返回 {can, reason, cost:{mat,core}, next:{lv,name}} */
function evoInfo(pet){
  if (!pet) return { can:false, reason:'无效宠物' };
  var p = D.PET_BY_ID[pet.id];
  var evo = pet.evo||0;
  if (evo >= D.EVO_COST.length) return { can:false, reason:'已达最终形态' };
  var cfg = D.EVO_COST[evo];
  var matKey = 'mat_'+(p?p.elem:'light');
  var haveMat = (S.evoMats[matKey]||0), haveCore=(S.evoMats.mat_core||0);
  var reason = '';
  if (pet.lv < cfg.lv) reason = '需要 Lv'+cfg.lv+'（当前 Lv'+pet.lv+'）';
  else if (haveMat < cfg.mat) reason = D.EVOMATS[matKey].name+'不足（'+haveMat+'/'+cfg.mat+'）';
  else if (haveCore < cfg.core) reason = '进化核心不足（'+haveCore+'/'+cfg.core+'）';
  /* v6.8：进化前后属性预览。实际倍率 = D.evoMult(evo)（每阶 +12%，线性叠加）。
   * 注意 petStat 里 HP 有固定 +稀有度*4，进化不影响该常数，故用比率推算：
   * 后代属性 ≈ 当前属性 × evoMult(new)/evoMult(old)，再对 HP 的常数项做还原。 */
  var preview = null;
  if (p){
    var oldM = D.evoMult(pet.evo);
    var newM = D.evoMult((pet.evo||0)+1);
    var ratio = newM/oldM;
    var from = { hp:curMaxHp(pet), atk:petStat(pet,'atk'), def:petStat(pet,'def'), spd:petStat(pet,'spd') };
    var hpConst = D.RAR[p.rar]*4;  /* petStat 中 HP 的固定加成，不随进化变化 */
    preview = {
      hp:  Math.round((from.hp-hpConst)*ratio)+hpConst,
      atk: Math.round(from.atk*ratio),
      def: Math.round(from.def*ratio),
      spd: Math.round(from.spd*ratio),
      from:from
    };
  }
  return {
    can: !reason, reason:reason, matKey:matKey,
    cost:{ mat:cfg.mat, core:cfg.core, lv:cfg.lv },
    have:{ mat:haveMat, core:haveCore },
    nextName:cfg.to, nextEvo:(pet.evo||0)+1,
    preview:preview
  };
}
/* 执行进化：扣除素材、evo+1、回满属性 */
function evolvePet(teamIndex){
  if (!S) return { ok:false, msg:'尚未开始冒险' };
  var pet = S.team[teamIndex||0];
  if (!pet) return { ok:false, msg:'宠物不存在' };
  var info = evoInfo(pet);
  if (!info.can) return { ok:false, msg:info.reason };
  var cfg = D.EVO_COST[pet.evo||0];
  S.evoMats[info.matKey]-=cfg.mat;
  S.evoMats.mat_core-=cfg.core;
  pet.evo=(pet.evo||0)+1;
  /* v7.2：累计进化次数 + 推进进化类支线 */
  if (!S.stats) S.stats={};
  S.stats.evolutions=(S.stats.evolutions||0)+1;
  bumpSide('evo');
  /* 同步到仓库 */
  S.roster[pet.id]=pet;
  pet.hp=curMaxHp(pet); pet.mp=curMaxMp(pet);
  save();
  var p=D.PET_BY_ID[pet.id];
  return { ok:true, msg:'✨ '+p.name+' 进化为「'+cfg.to+'」形态！全属性 +12%', evo:pet.evo };
}
/* ---------- v6.8 战斗外通用道具使用 ----------
 * 对队伍中指定宠物使用一个道具；战斗内外共用同一套百分比/复活/经验逻辑。
 * 返回 {ok, msg, used, ups}。used=是否实际消耗了道具。
 * teamIndex 省略时用当前出战宠物；revive 会自动寻找第一个倒下的宠物。 */
function useItemOnPet(k, teamIndex){
  if (!S) return { ok:false, msg:'尚未开始冒险', used:false };
  var it = D.ITEMS[k];
  if (!it) return { ok:false, msg:'未知道具', used:false };
  if ((S.bag[k]||0) <= 0) return { ok:false, msg:'没有这个道具了', used:false };

  /* 复活：找第一个倒下的宠物（若未指定或指定者未倒下） */
  if (k==='revive'){
    var down = -1;
    for (var i=0;i<S.team.length;i++){ if (S.team[i].hp<=0){ down=i; break; } }
    if (down<0) return { ok:false, msg:'队伍里没有倒下的宠物，先留着吧', used:false };
    var rp = S.team[down];
    rp.hp = Math.round(curMaxHp(rp)*0.5);
    S.bag[k]--;
    save();
    return { ok:true, used:true, msg:'🌸 '+((D.PET_BY_ID[rp.id]||{}).name||'宠物')+' 复活，恢复 50% HP' };
  }

  /* 其它道具：必须有明确的目标宠物 */
  var idx = (typeof teamIndex==='number') ? teamIndex : S.active;
  var pet = S.team[idx];
  if (!pet) return { ok:false, msg:'没有可选宠物', used:false };
  var pname = (D.PET_BY_ID[pet.id]||{}).name || pet.id;
  var detail = [];

  if (it.heal){
    var gotH=0, gotM=0;
    if (it.heal.hp){
      var mx=curMaxHp(pet);
      gotH=Math.min(mx-pet.hp, Math.round(mx*it.heal.hp));
      if (gotH<0) gotH=0;
      pet.hp+=gotH; if(gotH) detail.push('恢复 '+gotH+' HP');
    }
    if (it.heal.mp){
      var mm=curMaxMp(pet);
      gotM=Math.min(mm-pet.mp, Math.round(mm*it.heal.mp));
      if (gotM<0) gotM=0;
      pet.mp+=gotM; if(gotM) detail.push('恢复 '+gotM+' MP');
    }
    if (!gotH && !gotM) return { ok:false, msg:pname+' 的生命和能量都已满，先不用药', used:false };
    S.bag[k]--; save();
    return { ok:true, used:true, msg:it.emoji+' '+pname+' '+detail.join('、') };
  }
  else if (k==='candy'){
    var ups=addExp(pet, 60);
    S.bag[k]--; save();
    return { ok:true, used:true, ups:ups, msg:'🍬 '+pname+' 获得 60 经验'+(ups?(' · 升了 '+ups+' 级！'):'') };
  }
  else if (k==='antidote'){
    S.bag[k]--; save();
    return { ok:true, used:true, msg:'🌿 已给 '+pname+' 使用清醒草' };
  }
  return { ok:false, msg:'这个道具只能在战斗中使用', used:false };
}

/* 用碎片召唤宠物 */
function summonFromShards(id){
  if (!S || !D.PET_BY_ID[id]) return { ok:false, msg:'宠物不存在' };
  if (isOwned(id)) return { ok:false, msg:'已拥有该宠物' };
  var need = D.SHARD_NEED[D.PET_BY_ID[id].rar]||12;
  if ((S.shards[id]||0) < need) return { ok:false, msg:'碎片不足（'+(S.shards[id]||0)+'/'+need+'）' };
  S.shards[id]-=need;
  gainPet(id);
  return { ok:true, msg:'🧩 集齐碎片，召唤成功：'+D.PET_BY_ID[id].name+'！' };
}

/* v6.6：渲染任务界面前，统一从全局状态回填所有主线/支线进度 */
function syncAllProgress(){
  if (!S) return;
  var q=curQuest(); if(q) syncQuestProgress(q);
  (D.SIDE_QUESTS||[]).forEach(function(sq){
    if (S.side.accepted[sq.id] && !S.side.done[sq.id]){
      var p=sideProgressFromStats(sq);
      if (p>(S.side.prog[sq.id]||0)) S.side.prog[sq.id]=p;
    }
  });
  save();
}

window.RPG_ENGINE = {
  SAVE_KEY:SAVE_KEY, lsGet:lsGet, lsSet:lsSet,
  load:load, save:save, hasSave:hasSave, init:init, reset:reset,
  get S(){ return S; },
  maxHp:maxHp, maxMp:maxMp, petStat:petStat, curMaxHp:curMaxHp, curMaxMp:curMaxMp,
  expNeed:expNeed, addExp:addExp,
  activePet:activePet, alivePets:alivePets, firstAlive:firstAlive, healAll:healAll,
  syncRoster:syncRoster, ownedIds:ownedIds, rosterState:rosterState, setTeam:setTeam, gainPet:gainPet, isOwned:isOwned,
  discoverZone:discoverZone, exploreCount:exploreCount,
  damage:damage, monsterDamage:monsterDamage, monsterArmor:monsterArmor, forecast:forecast,
  monScale:monScale, critBoost:critBoost, talentPower:talentPower, hitCap:hitCap,
  ensureGradeLoaded:ensureGradeLoaded, pickQuestion:pickQuestion, formatBankQ:formatBankQ, judge:judge,
  quest:quest, curQuest:curQuest, bumpQuest:bumpQuest, completeQuest:completeQuest, turnInAvailable:turnInAvailable,
  questProgressFromStats:questProgressFromStats, syncAllProgress:syncAllProgress,
  sideQuest:sideQuest, acceptSide:acceptSide, bumpSide:bumpSide, sideTurnInAvailable:sideTurnInAvailable,
  completeSide:completeSide, readySideForNPC:readySideForNPC, openSideForNPC:openSideForNPC,
  rollDrops:rollDrops, evoInfo:evoInfo, evolvePet:evolvePet, summonFromShards:summonFromShards,
  useItemOnPet:useItemOnPet
};
