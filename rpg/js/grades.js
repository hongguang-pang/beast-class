/* ============================================================
 * 知识大陆 · 多年级进阶系统（v6.6）
 * 通关当前年级知识点 → 毕业解锁下一年级；12 年级长期成长线。
 * 独立命名空间 window.RPG_GRADES。
 * ============================================================ */
'use strict';
(function(){
var D = window.RPG_DATA, E = window.RPG_ENGINE;

var GRADES = (window.GRADES || []);

function gradeInfo(id){
  return GRADES.find(function(g){ return g.id===id; }) || null;
}
function gradeIndex(id){
  for (var i=0;i<GRADES.length;i++) if (GRADES[i].id===id) return i;
  return -1;
}
function nextGrade(id){
  var i=gradeIndex(id);
  return (i>=0 && i<GRADES.length-1) ? GRADES[i+1] : null;
}
function prevGrade(id){
  var i=gradeIndex(id);
  return i>0 ? GRADES[i-1] : null;
}

/* 已毕业年级列表（存档字段 S.graduated = {g1:1,...}） */
function graduatedMap(){
  var S=E && E.S; if (!S) return {};
  if (!S.graduated) S.graduated = {};
  return S.graduated;
}
function isGraduated(id){ return !!graduatedMap()[id]; }
function graduateCount(){ return Object.keys(graduatedMap()).filter(function(k){return graduatedMap()[k];}).length; }

/* 某年级是否「可毕业」：该年级战役关卡全部 cleared（知识点全覆盖）
 * 覆盖率阈值：默认 100%；也允许 90% 通关（避免极个别知识点无题卡死）。 */
function canGraduate(id, coveragePct){
  var S=E && E.S; if (!S) return false;
  if (S.campaign && S.campaign.grade===id){
    var cov = window.RPG_CAMPAIGN && window.RPG_CAMPAIGN.coverage(S);
    if (cov && cov.total>0 && cov.pct >= (coveragePct==null?90:coveragePct)) return true;
  }
  return false;
}

/* 执行毕业：标记当前年级毕业，解锁下一年级，返回下一年级信息 */
function doGraduate(){
  var S=E && E.S; if (!S) return null;
  var cur=S.grade;
  if (!canGraduate(cur)) return null;
  graduatedMap()[cur]=1;
  var ng=nextGrade(cur);
  if (ng) S.unlockedGrade = ng.id;   // 解锁但不强制切换
  E.save();
  return { from:cur, to:ng?ng.id:null, name:gradeInfo(cur)?gradeInfo(cur).name:cur,
           allDone:!ng };
}

/* 是否可切换到某年级：起始年级 / 已毕业年级 / 已解锁年级 都允许 */
function canSwitch(id){
  if (!gradeInfo(id)) return false;
  if (isGraduated(id)) return true;
  var S=E&&E.S;
  if (S && (S.grade===id || S.unlockedGrade===id)) return true;
  var g0=GRADES[0];
  return !!(g0 && g0.id===id);
}

/* 年级难度加成：每毕业一个年级，怪物等级 +6（高年级怪更强，需练级/进化）
 * 以「已毕业年级数」为准，稳定且与当前所处年级无关，避免来回切换刷难度。 */
function gradeLvBonus(){
  return graduateCount()*6;
}

/* v6.6：每个年级独立保存 campaign 进度快照，切换年级来回不丢掌握度 */
function saveCurrentSnapshot(){
  var S=E && E.S; if (!S || !S.campaign) return;
  if (!S.campaigns) S.campaigns = {};
  S.campaigns[S.campaign.grade] = JSON.parse(JSON.stringify(S.campaign));
}
function restoreSnapshot(id){
  var S=E && E.S; if (!S || !S.campaigns || !S.campaigns[id]) return false;
  S.campaign = JSON.parse(JSON.stringify(S.campaigns[id]));
  return true;
}

/* 切换年级：保存当前快照 → 加载题库分片 → 恢复/重建战役 → 保存。 */
function switchGrade(id, cb){
  var S=E && E.S; if (!S || !gradeInfo(id)){ cb&&cb(false); return; }
  if (!canSwitch(id)){ cb&&cb(false,'locked'); return; }
  if (!E.ensureGradeLoaded){ cb&&cb(false); return; }
  var oldGrade=S.grade;
  E.ensureGradeLoaded(id, function(ok){
    if (!ok){ cb&&cb(false,'load'); return; }
    var C=window.RPG_CAMPAIGN;
    if (!C){ cb&&cb(false); return; }
    if (oldGrade && oldGrade!==id) saveCurrentSnapshot();
    if (!restoreSnapshot(id)){
      C.initCampaign(S, id, true);   // 首次进入该年级：按题库重建关卡链
    }
    S.grade=id;
    if (S.unlockedGrade===id) delete S.unlockedGrade;
    E.save();
    cb&&cb(true);
  });
}

window.RPG_GRADES = {
  GRADES:GRADES, gradeInfo:gradeInfo, gradeIndex:gradeIndex,
  nextGrade:nextGrade, prevGrade:prevGrade,
  graduatedMap:graduatedMap, isGraduated:isGraduated, graduateCount:graduateCount,
  canGraduate:canGraduate, doGraduate:doGraduate, canSwitch:canSwitch,
  gradeLvBonus:gradeLvBonus, switchGrade:switchGrade,
  saveCurrentSnapshot:saveCurrentSnapshot, restoreSnapshot:restoreSnapshot
};
})();
