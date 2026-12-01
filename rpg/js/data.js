/* ============================================================
 * 知识大陆 · 知识远征  —  数据层
 * 宠物 / 怪物 / 技能 / 道具 / 任务 / 地图配置
 * 存档独立：所有 key 以 rpg. 开头，与 battle 完全隔离
 * ============================================================ */
'use strict';

/* ---------- 元素与克制 ---------- */
var ELEMENTS = {
  fire:  { name:'火', icon:'🔥', color:'#ff6b3d' },
  water: { name:'水', icon:'💧', color:'#3aa7ff' },
  wood:  { name:'木', icon:'🌿', color:'#4fbf6a' },
  light: { name:'光', icon:'✨', color:'#ffd34d' },
  dark:  { name:'暗', icon:'🌙', color:'#a377ff' }
};
/* 克制：攻方→守方 倍率表；1.6 克制 / 0.7 被克 */
/* 火克木 → 木克水 → 水克火；光克暗 → 暗克光 */
var ELEM_ADV = { fire:'wood', wood:'water', water:'fire', light:'dark', dark:'light' };
function elemMult(atk, def){
  if (ELEM_ADV[atk] === def) return 1.6;
  if (ELEM_ADV[def] === atk) return 0.7;
  return 1;
}

/* ---------- 属性 ↔ 学科 对应（答题暴击的核心） ----------
 * 每个学科归属一种属性；宠物属性「克制」某学科属性时，答对该学科题目触发暴击。
 * 例如 火系宠物（火克木）答对「科学/生物」(木) 题 → 暴击。
 * 例：水系宠物（水克火）答对「语文/化学」(火) 题 → 暴击。
 */
var SUBJ_ELEM = {
  cn:'fire',   his:'fire',      // 语文 / 历史 → 火
  math:'water',geo:'water',     // 数学 / 地理 → 水
  sci:'wood',  bio:'wood',      // 科学 / 生物 → 木
  en:'light',  phy:'light',     // 英语 / 物理 → 光
  eth:'dark',  chem:'dark'      // 道法 / 化学 → 暗
};
function subjectElement(subj){ return SUBJ_ELEM[subj] || 'light'; }
/* 属性对应的学科列表（用于展示「擅长科目」） */
function elemSubjects(elem){
  var out=[];
  for (var s in SUBJ_ELEM) if (SUBJ_ELEM[s]===elem) out.push(s);
  return out;
}
/* 宠物属性是否克制某学科（答对暴击判定） */
function isCritSubject(petElem, subj){
  var se = subjectElement(subj);
  return ELEM_ADV[petElem] === se;               // 克制（非被克）
}
/* 宠物被某学科属性克制（答对也无暴击，仅提示） */
function isWeakSubject(petElem, subj){
  var se = subjectElement(subj);
  return ELEM_ADV[se] === petElem;
}

var RAR = { N:0, R:2, SR:4, SSR:6 };
var RAR_COLOR = { N:'#9aa3b2', R:'#3b82f6', SR:'#a855f7', SSR:'#f5b301' };

/* ---------- v6.5：成长曲线 ----------
 * 不同「类型」的宠物随等级成长斜率不同，让稀有度更有辨识度：
 *   early  早熟型：低级成长快、高级趋缓（N / R 常见）
 *   balanced 均衡型：近似线性（SR）
 *   late   晚熟型：低级慢、后期大幅加速（SSR）
 * 传入 curve 可覆盖稀有度默认；数值为「相对 1 级的属性倍率」。 */
var CURVE_DEFAULT = { N:'early', R:'early', SR:'balanced', SSR:'late' };
function curveOf(pet){
  if (!pet) return 'balanced';
  if (pet.curve) return pet.curve;
  return CURVE_DEFAULT[pet.rar] || 'balanced';
}
function growthAt(curve, lv){
  var n = Math.max(0, (lv||1)-1);
  if (curve==='early')     return 1 + n*0.125 - n*n*0.0012;   // 早熟：前期猛、后期缓
  if (curve==='late')      return 1 + n*0.042 + n*n*0.0017;   // 晚熟：前期慢、后期强
  return 1 + n*0.088 + n*n*0.00035;                            // 均衡：线性偏超线性
}
/* 进化加成：每阶 +12% 全属性（evo 0~3） */
function evoMult(evo){ return 1 + Math.max(0, Math.min(3, evo||0))*0.12; }
/* 形态：由进化阶数决定（v6.5 起形态靠素材进化，不再只靠等级） */
function stageForEvo(evo){ return STAGES[Math.max(0, Math.min(STAGES.length-1, evo||0))]; }

/* ---------- 怪物分级：普通 / 精英 / Boss ----------
 * tier: normal(普通) / elite(精英) / boss。精英怪血攻更高、掉落更好、地图有特殊标记。 */
var TIER = {
  normal:{ name:'普通', color:'#cfd6e4', hp:1,    atk:1,    exp:1,   gold:1 },
  elite: { name:'精英', color:'#ff7a5c', hp:1.75, atk:1.32, exp:2.2, gold:2.0 },
  boss:  { name:'BOSS', color:'#f5b301', hp:1,    atk:1,    exp:1,   gold:1 }
};

/* ---------- 进化素材（怪物掉落 / 支线奖励） ---------- */
var EVOMATS = {
  mat_fire:  { name:'烈焰精华', emoji:'🔥', elem:'fire',  desc:'火属性宠物进化材料，由火系精英怪掉落。' },
  mat_water: { name:'潮汐精华', emoji:'💧', elem:'water', desc:'水属性宠物进化材料，由水系精英怪掉落。' },
  mat_wood:  { name:'森罗精华', emoji:'🌿', elem:'wood',  desc:'木属性宠物进化材料，由木系精英怪掉落。' },
  mat_light: { name:'圣光精华', emoji:'✨', elem:'light', desc:'光属性宠物进化材料，由光系精英怪掉落。' },
  mat_dark:  { name:'暗影精华', emoji:'🌙', elem:'dark',  desc:'暗属性宠物进化材料，由暗系精英怪掉落。' },
  mat_core:  { name:'进化核心', emoji:'💠', elem:null,    desc:'万能进化材料，Boss 必掉、支线任务奖励，任何宠物进化都需要。' }
};
/* 进化消耗：等级门槛 + 对应属性精华 + 通用核心 */
var EVO_COST = [
  { lv:10, mat:2, core:1, to:'成长' },
  { lv:22, mat:4, core:2, to:'成熟' },
  { lv:36, mat:6, core:4, to:'终极' }
];
/* 集齐碎片可召唤的宠物数量（按稀有度） */
var SHARD_NEED = { N:8, R:12, SR:20, SSR:30 };

/* ---------- 可选宠物（初始队伍从中选 3 只） ----------
 * moves: {normal:普攻, spell:知识技(答题), ult:必杀技(答题)} 个性化炫酷招式名
 */
var PETS = [
  { id:'P001', name:'焰尾狐', emoji:'🔥', elem:'fire',  rar:'R',   skill:'焰爪击', base:{hp:110,atk:26,def:16,spd:18}, moves:{normal:'烈焰扑咬', spell:'赤焰·燎原爪', ult:'炎狱·焚天裂爪' } },
  { id:'P011', name:'潮汐猫', emoji:'💧', elem:'water', rar:'R',   skill:'潮汐弹', base:{hp:118,atk:24,def:18,spd:16}, moves:{normal:'浪花拍击', spell:'涌潮·回旋浪', ult:'深海·万潮归墟' } },
  { id:'P027', name:'森角鹿', emoji:'🦌', elem:'wood',  rar:'SR',  skill:'森光冲', base:{hp:106,atk:28,def:16,spd:20}, moves:{normal:'荆棘突刺', spell:'森罗·万叶斩', ult:'苍翠·世界树之怒' } },
  { id:'P035', name:'钢岩机甲', emoji:'🤖', elem:'wood',  rar:'R',   skill:'岩甲撞', base:{hp:140,atk:20,def:26,spd:10}, moves:{normal:'岩甲撞击', spell:'磐岩·崩山击', ult:'地脉·不动如山崩' } },
  { id:'P042', name:'寒冰晶', emoji:'❄️', elem:'water', rar:'SR',  skill:'冰晶刺', base:{hp:104,atk:29,def:15,spd:22}, moves:{normal:'冰棱弹射', spell:'寒霜·千冰刺', ult:'极寒·冰封万里' } },
  { id:'P051', name:'祥云兽', emoji:'☁️', elem:'light', rar:'R',   skill:'光羽闪', base:{hp:112,atk:25,def:17,spd:19}, moves:{normal:'光羽疾斩', spell:'圣光·羽翼风暴', ult:'曜日·天羽降临' } },
  { id:'D201', name:'星羽兽', emoji:'🦅', elem:'light', rar:'SSR', skill:'星羽坠', base:{hp:132,atk:34,def:20,spd:24}, moves:{normal:'星羽疾刺', spell:'星陨·银河坠', ult:'璀璨·星辰崩裂击' } },
  { id:'D203', name:'焰鳞机甲', emoji:'🐉', elem:'fire',  rar:'SSR', skill:'炎鳞破', base:{hp:128,atk:36,def:20,spd:21}, moves:{normal:'炎鳞冲撞', spell:'熔岩·龙焰吐息', ult:'焚世·炎龙灭世' } },
  { id:'D207', name:'月影兽', emoji:'🌙', elem:'dark',  rar:'SSR', skill:'月影斩', base:{hp:124,atk:35,def:19,spd:25}, moves:{normal:'暗月刃', spell:'月蚀·暗影绞杀', ult:'永夜·月影终结' } },
  { id:'D209', name:'钢影机甲', emoji:'🤖', elem:'dark',  rar:'SR',  skill:'暮影扑', base:{hp:108,atk:30,def:16,spd:23}, moves:{normal:'暗影扑咬', spell:'暮色·狂影袭', ult:'深渊·影狼噬魂' } }
];
/* 追加 24 只 Petdex 动画伙伴（私下娱乐用，作为可出战宠物）。
 * 元数据来自 window.RPG_PETDEX，属性做平衡：按 elem 分配，稀有度多为 R/SR。
 * id 前缀 PD 用于 UI 走精灵动画渲染分支。 */
if (window.RPG_PETDEX){
  var _rarPool=['R','R','R','SR','R','R','R','SR','SR','R','R','R','SR','SSR','R','R','R','R','SR','R','R','R','SR','SSR'];
  var _hp=[100,112,120,104,96,108,116,102,106,114,118,110,108,130,100,122,116,106,112,110,98,108,124,132];
  var _atk=[24,22,20,30,32,26,22,28,29,21,25,24,27,36,30,23,22,26,25,24,31,26,28,34];
  var _def=[16,18,20,14,13,17,19,15,16,19,18,17,16,20,14,20,19,16,17,17,13,16,19,21];
  var _spd=[18,16,12,24,26,20,14,22,23,12,17,18,21,20,26,14,15,20,18,17,24,18,22,25];
  var _cn=['哆啦A梦','奶茶水獭','噜噜水豚','皮卡丘','卡比','吉伊卡哇','龙猫','柯南','初音未来','QQ企鹅','柴犬','奶蛙','月芽狐','蓝龙琪拉','故障猫','肉包','毛团','呆呆鸟','墨团团','奶蛙仔','饼干猫','小蓝鲨','锦鸾','银月byte'];
  window.RPG_PETDEX.PETS.forEach(function(pd,i){
    PETS.push({
      id:pd.id, name:_cn[i]||pd.name, emoji:'🐾', elem:pd.elem, rar:_rarPool[i],
      skill:'伙伴技能',
      base:{hp:_hp[i],atk:_atk[i],def:_def[i],spd:_spd[i]},
      moves:{ normal:'伙伴·扑击', spell:'伙伴·知识波', ult:'伙伴·流星击' },
      _pd:true
    });
  });
}
/* v6.5 新增 10 只「传说宠物」：每属性 1 只 SSR + 1 只 SR，保证五属性 SSR 齐全、分布均匀。
 * 图片复用 P/D 系列静态四阶段图（imgId 指向图源宠物），无需新增素材即可获得新形象。 */
var LEGENDS = [
  { id:'L101', name:'赤焰·炎帝',   imgId:'D203', elem:'fire',  rar:'SSR', skill:'焚天炎帝印', base:{hp:150,atk:40,def:24,spd:24}, moves:{normal:'帝焰爪',spell:'炎帝·焚天契约',ult:'终焰·曜日焚世'}, curve:'late' },
  { id:'L102', name:'烈焰灵狐',   imgId:'P001', elem:'fire',  rar:'SR',  skill:'赤焰灵焰',   base:{hp:126,atk:33,def:18,spd:22}, moves:{normal:'灵焰扑',spell:'烈焰·九尾舞',ult:'狐火·燎原阵'}, curve:'balanced' },
  { id:'L103', name:'沧海·潮汐女神',imgId:'P042', elem:'water', rar:'SSR', skill:'万潮归墟',   base:{hp:148,atk:37,def:24,spd:26}, moves:{normal:'潮刃',spell:'沧海·潮女神谕',ult:'终潮·深海葬歌'}, curve:'late' },
  { id:'L104', name:'潮汐灵猫',   imgId:'P011', elem:'water', rar:'SR',  skill:'涌潮灵波',   base:{hp:132,atk:31,def:21,spd:20}, moves:{normal:'浪拍',spell:'潮汐·回旋浪',ult:'灵潮·万流归宗'}, curve:'balanced' },
  { id:'L105', name:'世界树·森罗神',imgId:'P027', elem:'wood', rar:'SSR', skill:'森罗万象',   base:{hp:156,atk:36,def:28,spd:20}, moves:{normal:'森棘',spell:'森罗·世界树之怒',ult:'终木·万叶归一'}, curve:'late' },
  { id:'L106', name:'岩甲巨灵',   imgId:'P035', elem:'wood', rar:'SR',  skill:'崩山巨岩',   base:{hp:146,atk:30,def:30,spd:11}, moves:{normal:'岩撞',spell:'磐岩·崩山裂',ult:'地脉·不动如山'}, curve:'balanced' },
  { id:'L107', name:'圣辉·光明天使',imgId:'D201', elem:'light', rar:'SSR', skill:'圣辉天罚',   base:{hp:142,atk:39,def:23,spd:28}, moves:{normal:'圣羽',spell:'圣辉·天羽降临',ult:'终光·裁决之日'}, curve:'late' },
  { id:'L108', name:'云端翼兽',   imgId:'P051', elem:'light', rar:'SR',  skill:'云翼疾风',   base:{hp:124,atk:32,def:19,spd:24}, moves:{normal:'羽斩',spell:'云翼·疾风阵',ult:'曜日·天羽风暴'}, curve:'balanced' },
  { id:'L109', name:'永夜·暗影君王',imgId:'D207', elem:'dark', rar:'SSR', skill:'永夜君临',   base:{hp:140,atk:41,def:22,spd:28}, moves:{normal:'暗月刃',spell:'永夜·月影终结',ult:'终夜·暗影君临'}, curve:'late' },
  { id:'L110', name:'暗夜影狼',   imgId:'D209', elem:'dark', rar:'SR',  skill:'暮影噬魂',   base:{hp:122,atk:34,def:18,spd:26}, moves:{normal:'影扑',spell:'暮色·狂影袭',ult:'深渊·影狼噬魂'}, curve:'balanced' }
];
LEGENDS.forEach(function(p){
  p.emoji = ELEMENTS[p.elem] ? ELEMENTS[p.elem].icon : '✨';
  p._legend = true;
  PETS.push(p);
});
var PET_BY_ID = {}; PETS.forEach(function(p){ PET_BY_ID[p.id] = p; });
/* 取某宠物某类招式的炫酷名称（normal/spell/ult），无则回退通用名 */
function moveName(petId, kind){
  var p = PET_BY_ID[petId];
  var d = SKILLS[kind] || SKILLS.normal;
  if (p && p.moves && p.moves[kind]) return p.moves[kind];
  return d.name;
}

/* 进化阶段：等级阈值与图片后缀（P系列在 ../images/gif/，D系列在 ../images/m/） */
var STAGES = [
  { lv:1,  key:'baby',    name:'幼生' },
  { lv:10, key:'growth',  name:'成长' },
  { lv:22, key:'adult',   name:'成熟' },
  { lv:36, key:'ultimate',name:'终极' }
];
function petImg(id, stageKey){
  /* Petdex 动画伙伴：返回精灵图路径，由 UI 走 CSS steps 动画分支 */
  var pd = window.RPG_PETDEX && window.RPG_PETDEX.byId(id);
  if (pd) return window.RPG_PETDEX.BASE + pd.file;
  /* v6.5 传说宠物：imgId 指向图源宠物，复用其静态四阶段图 */
  var pet = PET_BY_ID[id];
  var imgId = (pet && pet.imgId) ? pet.imgId : id;
  /* 统一使用 RPG 独立目录的轻量静态 PNG（128x128），加载快、尺寸一致 */
  var sc='';
  try{ var m=location.search.match(/[?&]sharecode=([^&]+)/); if(m) sc='?sharecode='+encodeURIComponent(m[1]); }catch(e){}
  return 'images/pets/' + imgId + '-' + stageKey + '.png' + sc;
}
function stageForLv(lv){
  var s = STAGES[0];
  for (var i=0;i<STAGES.length;i++) if (lv >= STAGES[i].lv) s = STAGES[i];
  return s;
}

/* ---------- 怪物（野外敌人） ---------- */
/* 图片在 ../images/mon/ ；elem / base 属性 / exp 经验 / gold 金币 */
var MONSTERS = [
  { key:'e01', name:'数据史莱姆', file:'e01-data-slime.png',   elem:'water', base:{hp:70,atk:14,def:8,spd:8},  exp:18, gold:12, zone:0 },
  { key:'e02', name:'噪点蝙蝠',   file:'e02-noisy-bat.png',    elem:'dark',  base:{hp:62,atk:16,def:7,spd:15}, exp:20, gold:14, zone:0 },
  { key:'e03', name:'墨汁章鱼',   file:'e03-ink-octopus.png',  elem:'water', base:{hp:88,atk:15,def:11,spd:9}, exp:24, gold:16, zone:1 },
  { key:'e04', name:'嚎叫野狼',   file:'e04-howling-wolf.png', elem:'wood',  base:{hp:96,atk:20,def:10,spd:16}, exp:30, gold:20, zone:1 },
  { key:'e05', name:'沙蝎',       file:'e05-sand-scorpion.png',elem:'fire',  base:{hp:104,atk:22,def:12,spd:12},exp:34, gold:22, zone:2 },
  { key:'e06', name:'字母蛇',     file:'e06-letter-snake.png', elem:'wood',  base:{hp:98,atk:21,def:11,spd:17}, exp:32, gold:21, zone:2 },
  { key:'e07', name:'算盘甲虫',   file:'e07-abacus-beetle.png',elem:'light', base:{hp:120,atk:19,def:18,spd:6}, exp:38, gold:25, zone:2 },
  { key:'e08', name:'迷雾水母',   file:'e08-mist-jelly.png',   elem:'water', base:{hp:110,atk:24,def:12,spd:13}, exp:42, gold:28, zone:3 },
  { key:'e09', name:'错别字蜘蛛', file:'e09-typo-spider.png',  elem:'dark',  base:{hp:116,atk:26,def:13,spd:15}, exp:46, gold:30, zone:3 },
  { key:'e10', name:'瞌睡幽灵',   file:'e10-doze-ghost.png',   elem:'dark',  base:{hp:132,atk:25,def:15,spd:11}, exp:50, gold:34, zone:3 },
  /* 新增怪物（AI 生成卡通图，地图可见） */
  { key:'e11', name:'火焰精灵',   file:'e11-fire-spirit.png',  elem:'fire',  base:{hp:92, atk:21,def:10,spd:14}, exp:28, gold:18, zone:0 },
  { key:'e12', name:'苔藓守卫',   file:'e12-moss-golem.png',   elem:'wood',  base:{hp:108,atk:18,def:16,spd:8},  exp:32, gold:20, zone:1 },
  { key:'e13', name:'水滴史莱姆', file:'e13-water-slime.png',  elem:'water', base:{hp:100,atk:20,def:12,spd:12}, exp:30, gold:19, zone:1 },
  { key:'e14', name:'暗影蝠',     file:'e14-shadow-bat.png',   elem:'dark',  base:{hp:88, atk:24,def:9, spd:18}, exp:36, gold:23, zone:3 },
  { key:'e15', name:'星光精灵',   file:'e15-star-sprite.png',  elem:'light', base:{hp:96, atk:22,def:11,spd:15}, exp:34, gold:22, zone:2 },
  { key:'e16', name:'晶岩兽',     file:'e16-crystal-golem.png',elem:'light', base:{hp:126,atk:23,def:19,spd:7},  exp:42, gold:27, zone:3 },
  /* v6.9：e17~e40 名称/属性按实际图像逐一校正（此前名称与形象不符） */
  { key:'e17', name:'紫晶史莱姆', file:'e17-pd00.png', elem:'dark',  base:{hp:82,atk:16,def:10,spd:11}, exp:22, gold:15, zone:0 },
  { key:'e18', name:'紫电蝠魔',   file:'e18-pd01.png', elem:'dark',  base:{hp:86,atk:17,def:10,spd:11}, exp:22, gold:15, zone:0 },
  { key:'e19', name:'褐须章鱼',   file:'e19-pd02.png', elem:'water', base:{hp:90,atk:18,def:11,spd:11}, exp:22, gold:15, zone:0 },
  { key:'e20', name:'雷光狼',     file:'e20-pd03.png', elem:'light', base:{hp:94,atk:19,def:11,spd:11}, exp:22, gold:15, zone:0 },
  { key:'e21', name:'赤焰蟹',     file:'e21-pd04.png', elem:'fire',  base:{hp:104,atk:22,def:14,spd:14}, exp:34, gold:23, zone:1 },
  { key:'e22', name:'青鳞字蛇',   file:'e22-pd05.png', elem:'wood',  base:{hp:108,atk:23,def:14,spd:14}, exp:34, gold:23, zone:1 },
  { key:'e23', name:'绿液机兵',   file:'e23-pd06.png', elem:'wood',  base:{hp:112,atk:24,def:15,spd:14}, exp:34, gold:23, zone:1 },
  { key:'e24', name:'粉红水母',   file:'e24-pd07.png', elem:'water', base:{hp:116,atk:25,def:15,spd:14}, exp:34, gold:23, zone:1 },
  { key:'e25', name:'灰网蛛',     file:'e25-pd08.png', elem:'dark',  base:{hp:104,atk:22,def:14,spd:14}, exp:34, gold:23, zone:1 },
  { key:'e26', name:'白雾游魂',   file:'e26-pd09.png', elem:'dark',  base:{hp:108,atk:23,def:14,spd:14}, exp:34, gold:23, zone:1 },
  { key:'e27', name:'金焰狐',     file:'e27-pd10.png', elem:'fire',  base:{hp:136,atk:29,def:19,spd:12}, exp:46, gold:31, zone:2 },
  { key:'e28', name:'蓝刺兽',     file:'e28-pd11.png', elem:'water', base:{hp:140,atk:30,def:19,spd:12}, exp:46, gold:31, zone:2 },
  { key:'e29', name:'奶黄团',     file:'e29-pd12.png', elem:'light', base:{hp:128,atk:27,def:18,spd:12}, exp:46, gold:31, zone:2 },
  { key:'e30', name:'蓝翼蝠',     file:'e30-pd13.png', elem:'water', base:{hp:132,atk:28,def:18,spd:12}, exp:46, gold:31, zone:2 },
  { key:'e31', name:'金星精灵',   file:'e31-pd14.png', elem:'light', base:{hp:136,atk:29,def:19,spd:12}, exp:46, gold:31, zone:2 },
  { key:'e32', name:'书呆黑猫',   file:'e32-pd15.png', elem:'dark',  base:{hp:140,atk:30,def:19,spd:12}, exp:46, gold:31, zone:2 },
  { key:'e33', name:'黄金史莱姆', file:'e33-pd16.png', elem:'light', base:{hp:152,atk:33,def:22,spd:16}, exp:60, gold:42, zone:3 },
  { key:'e34', name:'金鳞雷龙',   file:'e34-pd17.png', elem:'light', base:{hp:156,atk:34,def:22,spd:16}, exp:60, gold:42, zone:3 },
  { key:'e35', name:'墨绿魔龙',   file:'e35-pd18.png', elem:'wood',  base:{hp:160,atk:35,def:23,spd:16}, exp:60, gold:42, zone:3 },
  { key:'e36', name:'灰嚎狼',     file:'e36-pd19.png', elem:'dark',  base:{hp:164,atk:36,def:23,spd:16}, exp:60, gold:42, zone:3 },
  { key:'e37', name:'翠绿蛇',     file:'e37-pd20.png', elem:'wood',  base:{hp:152,atk:33,def:22,spd:16}, exp:60, gold:42, zone:3 },
  { key:'e38', name:'蓝鳞字蛇',   file:'e38-pd21.png', elem:'water', base:{hp:156,atk:34,def:22,spd:16}, exp:60, gold:42, zone:3 },
  { key:'e39', name:'暗影机兵',   file:'e39-pd22.png', elem:'dark',  base:{hp:160,atk:35,def:23,spd:16}, exp:60, gold:42, zone:3 },
  { key:'e40', name:'碧绿水母',   file:'e40-pd23.png', elem:'water', base:{hp:164,atk:36,def:23,spd:16}, exp:60, gold:42, zone:3 },
];
/* Boss */
var BOSSES = [
  { key:'b01', name:'蘑菇王',   file:'b01-mushroom-king.png', elem:'wood',  base:{hp:260,atk:30,def:20,spd:8},  exp:120, gold:150, quest:'q_boss1' },
  { key:'b02', name:'玩具霸王龙',file:'b02-toy-trex.png',     elem:'fire',  base:{hp:300,atk:36,def:22,spd:12}, exp:160, gold:200, quest:'q_boss2' },
  { key:'b03', name:'风暴领主', file:'b03-storm-lord.png',    elem:'light', base:{hp:340,atk:40,def:24,spd:18}, exp:210, gold:260, quest:'q_boss3' },
  { key:'b04', name:'熔岩巨兽', file:'b04-lava-beast.png',    elem:'fire',  base:{hp:380,atk:44,def:26,spd:14}, exp:260, gold:320, quest:'q_boss4' },
  { key:'b05', name:'冰霜女王', file:'b05-frost-queen.png',   elem:'water', base:{hp:420,atk:46,def:28,spd:20}, exp:320, gold:400, quest:'q_boss5' },
  { key:'b06', name:'知识魔王', file:'b06-knowledge-lord.png',elem:'dark',  base:{hp:520,atk:52,def:32,spd:22}, exp:500, gold:666, quest:'q_boss6' },
  /* v6.6 新增 3 位 Boss；v6.9 换成与名称匹配、且与普通怪不重复的专属形象 */
  { key:'b07', name:'糖浆史莱姆王', file:'b07-syrup-king.png', elem:'water', base:{hp:600,atk:58,def:36,spd:18}, exp:620, gold:820, quest:'q_boss7' },
  { key:'b08', name:'迷城机械守望者',file:'e39-pd22.png', elem:'dark',  base:{hp:700,atk:64,def:40,spd:24}, exp:780, gold:980, quest:'q_boss8' },
  { key:'b09', name:'星海雷龙',     file:'e34-pd17.png', elem:'light', base:{hp:820,atk:70,def:44,spd:28}, exp:960, gold:1200, quest:'q_boss9' },
  /* v7.2 新区域守护者 */
  { key:'b10', name:'幽矿晶石巨兽', file:'e16-crystal-golem.png', elem:'light', base:{hp:900,atk:72,def:46,spd:22}, exp:1100, gold:1400, quest:'q_boss10' },
  { key:'b11', name:'天域星舰龙',   file:'b11-star-dragon.png', elem:'light', base:{hp:1000,atk:78,def:50,spd:30}, exp:1300, gold:1600, quest:'q_boss11' }
];
/* 国内节点子资源请求需携带 sharecode：从当前页 URL 提取并追加到图片路径，
 * GitHub Pages 等无 sharecode 的环境 getSharecode 返回空串，行为不变。 */
function getSharecode(){
  try{
    var m=location.search.match(/[?&]sharecode=([^&]+)/);
    return m ? ('?sharecode='+encodeURIComponent(m[1])) : '';
  }catch(e){ return ''; }
}
var _sc=getSharecode();
/* v6.4.7：地图/战斗/玩家统一用 rpg 目录内的轻量 WebP 缩略图（96px，平均 4~6KB），
 * 不再依赖跨目录 ../images 的 sharecode 大图，彻底解决"加载慢/加载不出来"。
 * 缩略图走 SW 的 /images/ 缓存优先路径，首次加载后离线可用；图鉴大图仍走 monsterImgFull。 */
function thumbName(file){ return String(file).replace(/\.png$/i,'.webp'); }
function monsterImg(m){ return 'images/mon/' + thumbName(m.file || m); }
function npcImg(n){ return 'images/npc/' + thumbName(n.img || n); }
/* 图鉴详情用原尺寸大图（在公共 images 目录，带 sharecode 容错） */
function monsterImgFull(m){ return '../images/mon/' + m.file + _sc; }
function npcImgFull(n){ return '../images/npc/' + n.img + _sc; }
/* Boss 也用 monsterImg（文件在 images/mon/） */

/* ---------- 道具 ---------- */
var ITEMS = {
  /* v6.5.2：药水改为「按最大生命/能量百分比」恢复，随宠物成长同步变强，
   * 解决早期固定 50HP 到后期「加血还不够怪打一下」的问题。分 3 档形成区分。 */
  potion:  { name:'活力药水', emoji:'🧪', desc:'恢复 35% 最大生命', price:40, heal:{hp:0.35},
    detail:'给当前出战宠物恢复【35% 最大生命】。按百分比恢复、宠物越强回得越多，前期后期都用得上。每场战斗胜利后全队还会回复约 20% 生命。' },
  potion2: { name:'强效药水', emoji:'💉', desc:'恢复 70% 最大生命', price:130, heal:{hp:0.70},
    detail:'恢复【70% 最大生命】，血线见底时的主力补给。精英怪有较高概率掉落，商店也可购买。百分比机制让它后期依然给力。' },
  potion3: { name:'至尊药水', emoji:'💖', desc:'回满生命 + 20% 能量', price:320, heal:{hp:1, mp:0.20},
    detail:'一键【回满生命】并额外恢复 20% 能量，越级挑战 Boss 的保命底牌。主要由 Boss 掉落，价格较高，关键时刻再用。' },
  revive:  { name:'还魂草', emoji:'🌸', desc:'复活倒下的宠物并恢复 50% HP', price:120,
    detail:'让一只已倒下（HP 为 0）的宠物重新站起，恢复其 50% 最大生命。战斗中可直接使用、会消耗一个回合（怪物会反击）；队伍里没有倒下的宠物时不会浪费。战后全队也会小幅回血，倒下的伙伴在胜利后会自动苏醒。' },
  ether:   { name:'能量水晶', emoji:'💎', desc:'恢复 40% 最大能量', price:60, heal:{mp:0.40},
    detail:'给当前出战宠物恢复【40% 最大能量】，按百分比计算、后期也够用。普攻和答题技能命中各回 2 点，战斗胜利后全队回复 25% MP，一般不用囤太多。' },
  ether2:  { name:'星能水晶', emoji:'🔮', desc:'回满能量', price:180, heal:{mp:1},
    detail:'一键【回满能量】，技能流打 Boss 的续航道具。精英怪与 Boss 有概率掉落，商店也可购买。' },
  antidote:{ name:'清醒草',   emoji:'🌿', desc:'解除异常状态', price:30,
    detail:'用于解除宠物的异常状态（如眩晕、中毒）。当前版本怪物较少施加异常，可以先备着以防万一。' },
  candy:   { name:'经验糖果', emoji:'🍬', desc:'给一只宠物 +60 经验', price:80,
    detail:'给当前出战宠物加 60 点经验，经验够了会当场升级并回满 HP/MP。打 Boss 必掉，开箱也有机会拿到。' }
};

/* ---------- 战斗掉落表 ---------- */
/* v6.5：普通/精英/Boss 三档掉落。核心逻辑在 engine.rollDrops(mon)：
 *  - 补给道具（药水/水晶/糖果）
 *  - 进化素材（按怪物属性掉对应精华 + 通用核心）
 *  - 宠物碎片 / 完整宠物（精英与 Boss 概率更高）
 * rate 为概率(0~1) */
var DROPS = {
  common: [   /* 普通怪：主要掉初级补给 */
    { item:'potion',   rate:0.28, min:1, max:1 },
    { item:'ether',    rate:0.12, min:1, max:1 },
    { item:'antidote', rate:0.10, min:1, max:1 },
    { item:'candy',    rate:0.08, min:1, max:1 }
  ],
  elite: [    /* 精英怪：中档药水 + 少量高档 */
    { item:'potion2',  rate:0.55, min:1, max:2 },
    { item:'potion',   rate:0.35, min:1, max:2 },
    { item:'ether2',   rate:0.18, min:1, max:1 },
    { item:'ether',    rate:0.30, min:1, max:1 },
    { item:'candy',    rate:0.30, min:1, max:1 }
  ],
  boss: [     /* Boss：高档药水必掉，保证越级挑战有续航 */
    { item:'candy',    rate:1,    min:2, max:3 },
    { item:'potion3',  rate:1,    min:1, max:2 },
    { item:'potion2',  rate:1,    min:1, max:2 },
    { item:'ether2',   rate:0.8,  min:1, max:1 },
    { item:'ether',    rate:0.6,  min:1, max:1 }
  ]
};
/* 掉落概率参数（按 tier） */
var DROP_RATE = {
  normal: { mat:0.16, core:0.03, shard:0.10, wholePet:0.005 },
  elite:  { mat:0.85, core:0.35, shard:0.42, wholePet:0.045 },
  boss:   { mat:1,    core:1,    shard:1,    wholePet:0.22 }
};

/* ---------- 支线任务（独立于主线，可同时挂多条） ---------- */
/* 结构同主线；多了 id 前缀 s_ 与 side:true；NPC 对话中接取/交付 */
var SIDE_QUESTS = [
  { id:'s1', title:'支线·贪吃的学者', desc:'累计答对 10 道题，帮学者整理知识笔记', type:'quiz', need:10, reward:{gold:120, exp:80, mats:{mat_core:1}}, npc:'学者' },
  { id:'s2', title:'支线·森林清道夫', desc:'再击败 8 只野外魔物，帮探险家清理道路', type:'kill', need:8, reward:{gold:150, exp:90, mats:{mat_wood:3}}, npc:'探险家' },
  { id:'s3', title:'支线·训练师的考验', desc:'让任意宠物达到 15 级', type:'level', need:15, reward:{gold:200, exp:140, mats:{mat_core:2}}, npc:'训练师' },
  { id:'s4', title:'支线·宝箱猎人', desc:'累计开启 5 个宝箱', type:'chest', need:5, reward:{gold:180, exp:110, mats:{mat_light:3}}, npc:'探险家' },
  { id:'s5', title:'支线·蘑菇再临', desc:'再次击败蘑菇王，收集蘑菇王孢子', type:'boss', boss:'b01', need:1, reward:{gold:260, exp:180, mats:{mat_wood:4, mat_core:1}}, npc:'村长' },
  { id:'s6', title:'支线·百题达人', desc:'累计答对 100 道题，成为知识大陆的答题王者', type:'quiz', need:100, reward:{gold:600, exp:500, mats:{mat_core:5, mat_dark:4}}, npc:'学者' },
  /* v7.2 新增 12 条支线，覆盖答题/击败/宝箱/等级/Boss/进化/探索，服务长期练级 */
  { id:'s7',  title:'支线·题海初探',     desc:'累计答对 25 道题，夯实基础知识', type:'quiz',  need:25,  reward:{gold:220, exp:160, mats:{mat_water:2}}, npc:'训练师' },
  { id:'s8',  title:'支线·两百题王者',   desc:'累计答对 200 道题，称霸知识大陆', type:'quiz',  need:200, reward:{gold:1200, exp:1000, mats:{mat_core:6, mat_light:5}}, npc:'学者' },
  { id:'s9',  title:'支线·清剿百兽',     desc:'累计击败 20 只野外魔物', type:'kill',  need:20,  reward:{gold:300, exp:200, mats:{mat_fire:3}}, npc:'探险家' },
  { id:'s10', title:'支线·魔物终结者',   desc:'累计击败 50 只野外魔物', type:'kill',  need:50,  reward:{gold:800, exp:600, mats:{mat_dark:4, mat_core:2}}, npc:'探险家' },
  { id:'s11', title:'支线·寻宝达人',     desc:'累计开启 10 个宝箱', type:'chest', need:10,  reward:{gold:500, exp:320, mats:{mat_wood:4}}, npc:'村长' },
  { id:'s12', title:'支线·再战霸王龙',   desc:'再次击败玩具谷的玩具霸王龙', type:'boss', boss:'b02', need:1, reward:{gold:400, exp:300, mats:{mat_fire:4, mat_core:1}}, npc:'探险家' },
  { id:'s13', title:'支线·幽矿晶石',     desc:'击败新区域「幽矿洞窟」的晶石巨兽', type:'boss', boss:'b10', need:1, reward:{gold:1600, exp:1200, mats:{mat_light:5, mat_core:3}}, npc:'矿工商人' },
  { id:'s14', title:'支线·天域龙影',     desc:'击败「天空之城」的星舰龙', type:'boss', boss:'b11', need:1, reward:{gold:2000, exp:1500, mats:{mat_light:6, mat_core:4}}, npc:'飞行员' },
  { id:'s15', title:'支线·成长之路',     desc:'让任意宠物达到 25 级', type:'level', need:25, reward:{gold:500, exp:400, mats:{mat_core:2, mat_water:3}}, npc:'训练师' },
  { id:'s16', title:'支线·进化初体验',   desc:'完成 1 次宠物进化', type:'evo', need:1, reward:{gold:300, exp:200, mats:{mat_core:2}}, npc:'训练师' },
  { id:'s17', title:'支线·进化大师',     desc:'累计完成 5 次宠物进化', type:'evo', need:5, reward:{gold:1200, exp:900, mats:{mat_core:6, mat_dark:4}}, npc:'学者' },
  { id:'s18', title:'支线·踏遍大陆',     desc:'在地图上累计行走 800 步，探索每一寸土地', type:'steps', need:800, reward:{gold:700, exp:500, mats:{mat_wood:5, mat_core:2}}, npc:'沼泽向导' }
];

/* ---------- 技能（答题成功释放） ---------- */
/* power 倍率；mp 消耗；extra 附加效果 */
var SKILLS = {
  normal: { name:'普通攻击', mp:0,  power:1.0, desc:'无需答题的稳定一击' },
  spell:  { name:'知识技能', mp:8,  power:1.8, desc:'答对题目释放，伤害更高' },
  ult:    { name:'必杀技',   mp:20, power:2.8, desc:'答对题目释放的强力一击' }
};

/* ---------- 主线任务链 ---------- */
/* 每个任务：id / title / 目标类型 type(kill|boss|talk|chest|level) / 参数 / 奖励 */
var QUESTS = [
  { id:'q1', title:'初入知识大陆', desc:'击败 3 只野外魔物，证明你的实力', hint:'在地图下方的「新手草原」走动就能遇到野生魔物。战斗时点「知识技能」答题，答对伤害更高；打赢 3 只后回村长处交付。', type:'kill', need:3, reward:{gold:80, exp:40}, npc:'村长' },
  { id:'q_boss1', title:'蘑菇王的威胁', desc:'前往蘑菇森林，击败蘑菇王', hint:'往地图中部的「蘑菇森林」走，找到蘑菇王（约 Lv1）。它是 🌿木属性，带 🔥火属性宠物上场（火克木）更容易赢，建议先练到 Lv5。', type:'boss', boss:'b01', need:1, reward:{gold:200, exp:120}, npc:'村长' },
  { id:'q2', title:'失踪的宝箱', desc:'在野外开启 2 个宝箱', hint:'在野外地图寻找发光的 📦 宝箱，走到跟前会自动开启。开满 2 个后回探险家处交付。', type:'chest', need:2, reward:{gold:120, exp:60}, npc:'探险家' },
  { id:'q_boss2', title:'玩具霸王龙', desc:'挑战玩具谷的霸王龙', hint:'前往地图右侧「玩具谷/沙漠」找玩具霸王龙（约 Lv9）。它是 🔥火属性，带 💧水属性宠物克制它，水系宠物答对数学/地理题可打出暴击。建议 Lv10 以上再去。', type:'boss', boss:'b02', need:1, reward:{gold:300, exp:200}, npc:'探险家' },
  { id:'q3', title:'成长的烦恼', desc:'让任意一只宠物达到 12 级', hint:'多打野怪积累经验，或到商店买 🍬 经验糖果喂给宠物。把任意一只练到 Lv12，再找训练师交付。', type:'level', need:12, reward:{gold:150, exp:100}, npc:'训练师' },
  { id:'q_boss3', title:'风暴领主', desc:'击败风暴高地的领主', hint:'前往地图上方的「风暴高地」找风暴领主（约 Lv17）。它是 ✨光属性，带 🌑暗属性宠物（暗克光）克制。建议 Lv18 以上，先备好活力药水。', type:'boss', boss:'b03', need:1, reward:{gold:400, exp:280}, npc:'训练师' },
  { id:'q4', title:'知识宝藏', desc:'累计答对 30 道题', hint:'战斗中点「知识技能」或「必杀技」答题，答对就计入进度。累计答对 30 道后回学者处交付。', type:'quiz', need:30, reward:{gold:250, exp:180}, npc:'学者' },
  { id:'q_boss4', title:'熔岩巨兽', desc:'深入熔岩洞窟击败巨兽', hint:'深入「风暴高地」找熔岩巨兽（约 Lv25）。它是 🔥火属性，带 💧水属性宠物克制。建议 Lv26 以上再来。', type:'boss', boss:'b04', need:1, reward:{gold:500, exp:360}, npc:'学者' },
  { id:'q_boss5', title:'冰霜女王', desc:'挑战冰封之地的女王', hint:'到地图最上方的「知识圣殿」附近找冰霜女王（约 Lv33）。她是 💧水属性，带 🌿木属性宠物（木克水）克制。建议 Lv34 以上。', type:'boss', boss:'b05', need:1, reward:{gold:650, exp:450}, npc:'村长' },
  { id:'q_boss6', title:'终章 · 知识魔王', desc:'击败知识魔王，守护知识大陆', hint:'最终 Boss 在「知识圣殿」深处（约 Lv41）。知识魔王是 🌑暗属性，带 ✨光属性宠物（光克暗），先点满天赋、备足药水再战。建议 Lv42 以上。', type:'boss', boss:'b06', need:1, reward:{gold:1000, exp:800}, npc:'村长' },
  /* v6.6 追加挑战：击败魔王后开启的隐藏区域守护者 */
  { id:'q_boss7', title:'隐藏关 · 糖浆史莱姆王', desc:'深入糖果沼泽，击败黏住道路的糖浆之王', hint:'地图最下方的「糖果沼泽」（Lv29 左右）藏着一只 💧水属性糖浆史莱姆王。带 🌿木属性宠物（木克水）克制它。沼泽向导可以指路。', type:'boss', boss:'b07', need:1, reward:{gold:1200, exp:900}, npc:'沼泽向导' },
  { id:'q_boss8', title:'隐藏关 · 迷城机械守望者', desc:'进入机械迷城，击败远古机械守望者', hint:'地图最右侧「机械迷城」（Lv33 左右）的守望者是 🌑暗属性，带 ✨光属性宠物（光克暗）更易获胜。', type:'boss', boss:'b08', need:1, reward:{gold:1500, exp:1100}, npc:'探险家' },
  { id:'q_boss9', title:'真·终章 · 星海雷龙', desc:'登上星海观测台，挑战 ultimate 守护者', hint:'地图左上角「星海观测台」（Lv37 左右）藏着终极守护者 ✨光属性雷龙。带 🌑暗属性宠物（暗克光）、备足至尊药水，点满天赋再来。星象师知晓它的秘密。', type:'boss', boss:'b09', need:1, reward:{gold:2000, exp:1500}, npc:'星象师' },
  /* v7.2 新版图挑战 */
  { id:'q_boss10', title:'新区域 · 幽矿晶石巨兽', desc:'深入底部「幽矿洞窟」，击败晶石巨兽', hint:'地图最下方「幽矿洞窟」（Lv45 左右）盘踞着 ✨光属性晶石巨兽。带 🌑暗属性宠物（暗克光）克制。矿工商人可以指路。', type:'boss', boss:'b10', need:1, reward:{gold:2400, exp:1800}, npc:'矿工商人' },
  { id:'q_boss11', title:'新区域 · 天域星舰龙', desc:'登上右侧「天空之城」，挑战星舰龙', hint:'地图最右侧「天空之城」（Lv50 左右）是 ✨光属性星舰龙。带 🌑暗属性宠物、备足至尊药水，点满天赋再来。飞行员知晓它的秘密。', type:'boss', boss:'b11', need:1, reward:{gold:2800, exp:2200}, npc:'飞行员' }
];

/* ---------- 地图配置 ---------- */
/* v6.6：世界扩到 80x56 格；每格 30px。五个 inicial 区域 + 三个新区域，越靠上/右越危险。 */
var MAP_CFG = {
  cols:96, rows:72, tile:30,
  zones:[
    { id:0, name:'新手草原', color:'#3c6b3f', y0:30, y1:48, x0:0,  x1:38, monsters:['e01','e02','e11','e17','e18','e19','e20'] },
    { id:1, name:'蘑菇森林', color:'#2f5d3a', y0:20, y1:30, x0:8,  x1:40, monsters:['e03','e04','e12','e13','e21','e22','e23','e24','e25','e26'] },
    { id:2, name:'玩具谷/沙漠', color:'#8a7a3f', y0:16, y1:28, x0:40, x1:64, monsters:['e05','e06','e07','e15','e27','e28','e29','e30','e31','e32'] },
    { id:3, name:'风暴高地', color:'#4a5570', y0:6,  y1:20, x0:20, x1:52, monsters:['e08','e09','e10','e14','e16','e33','e34','e35','e36','e37','e38','e39','e40'] },
    { id:4, name:'知识圣殿', color:'#5b4a72', y0:0,  y1:10, x0:40, x1:64, monsters:[] },
    /* v6.6 新区域 */
    { id:5, name:'糖果沼泽', color:'#7a4a6b', y0:48, y1:56, x0:20, x1:64, monsters:['e13','e22','e24','e30','e31','e38'] },
    { id:6, name:'机械迷城', color:'#4a5a7a', y0:16, y1:48, x0:64, x1:80, monsters:['e16','e25','e33','e36','e39','e40'] },
    { id:7, name:'星海观测台', color:'#3a3a6b', y0:0,  y1:10, x0:0,  x1:40, monsters:['e15','e34','e37','e40'] },
    /* v7.2 新区域：底部幽矿洞窟（高等级）/ 右侧天空之城（最高级），支撑长期练级 */
    { id:8, name:'幽矿洞窟', color:'#4a3b52', y0:56, y1:72, x0:0,  x1:96, monsters:['e14','e16','e31','e35','e39','e40'] },
    { id:9, name:'天空之城', color:'#5a4f8a', y0:0,  y1:56, x0:80, x1:96, monsters:['e16','e34','e35','e40','e39','e33'] }
  ],
  /* NPC 位置（格坐标）：村长/探险家/训练师/学者 + 商店 + 新增 2 位 */
  npcs:[
    { name:'村长',   x:20, y:40, color:'#ffd777', icon:'👴', img:'npc-chief.png',      role:'quest' },
    { name:'探险家', x:30, y:42, color:'#8fe3a8', icon:'🧭', img:'npc-explorer.png',   role:'quest' },
    { name:'训练师', x:14, y:36, color:'#7ad0ff', icon:'🥋', img:'npc-trainer.png',    role:'quest' },
    { name:'学者',   x:34, y:38, color:'#d7b3ff', icon:'📖', img:'npc-scholar.png',    role:'quest' },
    { name:'药剂师', x:24, y:42, color:'#ff9db1', icon:'🧑‍⚕️', img:'npc-pharmacist.png', role:'shop' },
    { name:'沼泽向导', x:44, y:51, color:'#ff9ed8', icon:'🧙', img:'npc-scholar.png',   role:'quest' },
    { name:'星象师', x:18, y:5,  color:'#b0a4ff', icon:'🔭', img:'npc-trainer.png',    role:'quest' },
    /* v7.2 新区域 NPC */
    { name:'矿工商人', x:28, y:65, color:'#c9a0ff', icon:'⛏️', img:'npc-explorer.png',  role:'quest' },
    { name:'飞行员',   x:88, y:44, color:'#b0d4ff', icon:'🛩️', img:'npc-trainer.png',   role:'quest' }
  ],
  /* Boss 站位 */
  bosses:[
    { key:'b01', x:22, y:24 }, { key:'b02', x:50, y:22 },
    { key:'b03', x:36, y:12 }, { key:'b04', x:54, y:24 },
    { key:'b05', x:46, y:6  }, { key:'b06', x:56, y:4  },
    { key:'b07', x:34, y:52 }, { key:'b08', x:72, y:32 }, { key:'b09', x:20, y:4 },
    { key:'b10', x:48, y:66 }, { key:'b11', x:88, y:20 }
  ],
  /* 宝箱位置 */
  chests:[
    { x:16,y:44 },{ x:28,y:34 },{ x:44,y:26 },{ x:50,y:14 },
    { x:30,y:22 },{ x:58,y:20 },{ x:40,y:8 },{ x:12,y:26 },
    { x:52,y:52 },{ x:70,y:44 },{ x:74,y:20 },{ x:10,y:6 },
    { x:20,y:62 },{ x:60,y:68 },{ x:86,y:32 },{ x:86,y:10 }
  ],
  spawn:{ x:20, y:43 }
};

/* v6.5 怪物分级：普通(normal) / 精英(elite) / Boss(boss)。
 * 精英怪：更强的血攻成长、更高经验金币、掉落进化精华与宠物碎片、地图上有 🔶 标记。
 * 挑选各区域中后段的怪作为精英，保证每个区域都有精英怪。 */
var ELITE_KEYS = { e04:1,e07:1,e10:1,e12:1,e16:1,e21:1,e24:1,e27:1,e30:1,e33:1,e36:1,e39:1 };
MONSTERS.forEach(function(m){ m.tier = ELITE_KEYS[m.key] ? 'elite' : 'normal'; });
BOSSES.forEach(function(b){ b.tier = 'boss'; });
function monsterTier(m){ return (m && m.tier) || 'normal'; }
function isElite(m){ return monsterTier(m)==='elite'; }
/* 怪物按 key 索引 */
var MON_BY_KEY = {}; MONSTERS.concat(BOSSES).forEach(function(m){ MON_BY_KEY[m.key] = m; });

/* 导出到全局 */
window.RPG_DATA = {
  ELEMENTS:ELEMENTS, ELEM_ADV:ELEM_ADV, elemMult:elemMult, SUBJ_ELEM:SUBJ_ELEM, subjectElement:subjectElement,
  elemSubjects:elemSubjects, isCritSubject:isCritSubject, isWeakSubject:isWeakSubject,
  RAR:RAR, RAR_COLOR:RAR_COLOR, CURVE_DEFAULT:CURVE_DEFAULT, curveOf:curveOf, growthAt:growthAt, evoMult:evoMult, stageForEvo:stageForEvo,
  PETS:PETS, PET_BY_ID:PET_BY_ID, STAGES:STAGES, petImg:petImg, stageForLv:stageForLv, moveName:moveName,
  MONSTERS:MONSTERS, BOSSES:BOSSES, MON_BY_KEY:MON_BY_KEY, monsterImg:monsterImg, npcImg:npcImg,
  monsterImgFull:monsterImgFull, npcImgFull:npcImgFull, TIER:TIER, monsterTier:monsterTier, isElite:isElite,
  ITEMS:ITEMS, SKILLS:SKILLS, QUESTS:QUESTS, SIDE_QUESTS:SIDE_QUESTS, DROPS:DROPS, DROP_RATE:DROP_RATE,
  EVOMATS:EVOMATS, EVO_COST:EVO_COST, SHARD_NEED:SHARD_NEED, MAP_CFG:MAP_CFG
};
