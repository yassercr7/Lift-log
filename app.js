'use strict';
/* Lift log — standalone strength-training log. All data lives on this device (IndexedDB).
   See README.md for the data model, progression rules and how to release a new version. */
{
const VERSION='2.1.3';

/* ================= library ================= */
// [name, muscle, type (c = compound, i = isolation), barbell]
const B=[["Bench press (barbell)","Chest","c",1],["Incline bench press (barbell)","Chest","c",1],["Dumbbell bench press","Chest","c"],["Incline dumbbell press","Chest","c"],["Machine chest press","Chest","c"],["Cable fly","Chest","i"],["Pec deck","Chest","i"],["Dips","Chest","c"],["Push-up","Chest","c"],
["Deadlift","Back","c",1],["Pull-up","Back","c"],["Chin-up","Back","c"],["Lat pulldown","Back","c"],["Barbell row","Back","c",1],["Dumbbell row","Back","c"],["Seated cable row","Back","c"],["Chest-supported row","Back","c"],["Face pull","Rear delts","i"],["Straight-arm pulldown","Back","i"],
["Back squat","Quads","c",1],["Front squat","Quads","c",1],["Leg press","Quads","c"],["Hack squat","Quads","c"],["Romanian deadlift","Hamstrings","c",1],["Bulgarian split squat","Quads","c"],["Walking lunge","Quads","c"],["Hip thrust","Glutes","c",1],["Leg extension","Quads","i"],["Lying leg curl","Hamstrings","i"],["Seated leg curl","Hamstrings","i"],["Standing calf raise","Calves","i"],["Seated calf raise","Calves","i"],
["Overhead press","Front delts","c",1],["Seated dumbbell press","Front delts","c"],["Lateral raise","Side delts","i"],["Cable lateral raise","Side delts","i"],["Rear delt fly","Rear delts","i"],["Shrug","Back","i"],
["Barbell curl","Biceps","i",1],["Dumbbell curl","Biceps","i"],["Hammer curl","Biceps","i"],["Preacher curl","Biceps","i"],["Cable curl","Biceps","i"],["Triceps pushdown","Triceps","i"],["Overhead triceps extension","Triceps","i"],["Skull crusher","Triceps","i"],["Close-grip bench press","Triceps","c",1],
["Cable crunch","Core","i"],["Hanging leg raise","Core","i"],["Ab wheel rollout","Core","i"]];
function slug(n){return n.toLowerCase().replace(/[^a-z0-9]+/g,'-')}
const LIB=B.map(([n,m,t,bb])=>({id:'b_'+slug(n),name:n,muscle:m,type:t,bb:!!bb}));
const MUS=['Chest','Back','Front delts','Side delts','Rear delts','Biceps','Triceps','Quads','Hamstrings','Glutes','Calves','Core','Other'];
const PRESETS=[[3,5],[5,8],[6,10],[8,12],[10,15],[12,20]];
const TAGS=['Pain','Sick','Poor sleep','Low energy','Felt strong','Rushed'];
const LB=0.45359237,DAY=864e5;

/* ================= tiny helpers ================= */
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const clone=o=>JSON.parse(JSON.stringify(o));

/* ================= storage ================= */
const IDB={db:null,
 open(){return new Promise((res,rej)=>{const r=indexedDB.open('liftlog',1);r.onupgradeneeded=()=>r.result.createObjectStore('docs',{keyPath:'id'});r.onsuccess=()=>{this.db=r.result;res(true)};r.onerror=()=>rej(r.error)})},
 all(){return new Promise((res,rej)=>{const q=this.db.transaction('docs').objectStore('docs').getAll();q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})},
 tx(fn){return new Promise((res,rej)=>{const t=this.db.transaction('docs','readwrite');fn(t.objectStore('docs'));t.oncomplete=()=>res();t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error)})},
 put(o){return this.tx(s=>s.put(o))},del(id){return this.tx(s=>s.delete(id))},
 putMany(l){return this.tx(s=>l.forEach(o=>s.put(o)))},delMany(l){return this.tx(s=>l.forEach(id=>s.delete(id)))},clear(){return this.tx(s=>s.clear())}};
const LS={k:'liftlog.v2',
 read(){try{return JSON.parse(localStorage.getItem(this.k)||'{}')}catch(e){return{}}},
 write(a){localStorage.setItem(this.k,JSON.stringify(a))},
 async open(){return true},async all(){return Object.values(this.read())},
 async put(o){const a=this.read();a[o.id]=o;this.write(a)},async del(id){const a=this.read();delete a[id];this.write(a)},
 async putMany(l){const a=this.read();l.forEach(o=>a[o.id]=o);this.write(a)},async delMany(l){const a=this.read();l.forEach(id=>delete a[id]);this.write(a)},async clear(){this.write({})}};
let store=IDB,chain=Promise.resolve();
function save(id,o){
 if(o){o.id=id;docs[id]=o}else delete docs[id];
 const snap=o?clone(o):null;
 chain=chain.then(()=>snap?store.put(snap):store.del(id)).catch(()=>toast('Couldn’t save — storage error'));
 return chain}
async function bulkPut(list){list.forEach(o=>docs[o.id]=o);chain=chain.then(()=>store.putMany(list.map(clone)));return chain}
async function bulkDel(ids){ids.forEach(id=>delete docs[id]);chain=chain.then(()=>store.delMany(ids));return chain}

/* ================= state ================= */
let docs={},active=null;
let settings={unit:'lb',rest:120,prog:'reps',trir:2,lastBackup:0,days:4,dayNames:{1:'Push A',2:'Pull A',3:'Push B',4:'Pull B'},rotateWeeks:10};
let view='workout',progEx=null,progMetric='e1rm',pkM='All',pk={mode:'add',i:-1},chartPts=[],calMonth=null,sheetCtx=null,pending=null,persisted=false,draft=null,draftDay=1;

/* ================= units & formatting ================= */
const isLb=()=>settings.unit==='lb';
const toKg=v=>isLb()?v*LB:v;
const fromKg=k=>isLb()?k/LB:k;
const num=v=>String(+(+v).toFixed(2));
const fmtW=k=>k==null?'':String(+fromKg(k).toFixed(1));
const rirTxt=r=>r==null?'':(r>=6?'6+':String(r));
const e1=s=>s.w*(1+(s.r+(s.rir??0))/30);
const est=(s,t)=>s.w*(1+(s.r+(s.rir??t))/30);
const wFor=(E,reps,t)=>E/(1+(reps+t)/30);
const repsFor=(E,w,t)=>Math.floor(30*(E/w-1)-t+1e-6);
const setTxt=s=>`${s.w?fmtW(s.w):'BW'}×${s.r}${s.rir!=null?' @'+rirTxt(s.rir):''}`;
const fmtVol=k=>Math.round(fromKg(k)).toLocaleString()+' '+settings.unit;
const dateStr=t=>new Date(t).toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});
const shortDate=t=>new Date(t).toLocaleDateString(undefined,{month:'short',day:'numeric'});
const dur=ms=>{const m=Math.max(1,Math.round(ms/60000));return m<60?m+' min':Math.floor(m/60)+'h '+String(m%60).padStart(2,'0')+'m'};
const mmss=sec=>{sec=Math.max(0,Math.ceil(sec));return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')};
const pad=n=>String(n).padStart(2,'0');
const dtLocal=t=>{const d=new Date(t);return`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`};
const tagLine=o=>[...(o.tags||[]),o.note].filter(Boolean).join(' · ');

/* ================= data access ================= */
const all=k=>Object.values(docs).filter(d=>d&&d.kind===k);
const sessions=()=>all('session').sort((a,b)=>b.start-a.start);
const routines=()=>all('routine').sort((a,b)=>(a.name||'').localeCompare(b.name||''));
const allEx=()=>LIB.concat(all('exercise'));
const exById=id=>allEx().find(x=>x.id===id);
const nameOf=e=>exById(e.exId)?.name||e.name||'Exercise';
const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const exByName=n=>allEx().find(x=>norm(x.name)===norm(n));
const exSet=id=>docs['es_'+id]||{};
function setExSet(id,patch){save('es_'+id,{...exSet(id),kind:'exset',exId:id,...patch})}
const isDone=s=>s.done!==false;
const work=e=>e.sets.filter(s=>!s.warm&&s.w!=null&&s.r!=null&&isDone(s));
const progSets=e=>e.skip||e.deload?[]:work(e).filter(s=>!s.skip);
const defStep=id=>{const t=exById(id)?.type;return isLb()?(t==='i'?2.5:5):(t==='i'?1.25:2.5)};
const incKg=id=>exSet(id).stepKg??toKg(defStep(id));
const platesOn=id=>exSet(id).plates??!!exById(id)?.bb;
const barKg=id=>exSet(id).barKg??toKg(isLb()?45:20);
const restFor=id=>exSet(id).rest||settings.rest;
const uniOf=id=>!!exSet(id).uni;
const unitLbl=id=>settings.unit+(uniOf(id)?' ea':'');
function roundStep(k,id,dir){const st=fromKg(incKg(id)),d=fromKg(k)/st;return toKg((dir==='down'?Math.floor(d+1e-6):Math.round(d))*st)}
function lastFor(exId){
 for(const s of sessions()){if(s.skip||s.id===active?.editing)continue;
  const e=s.exercises.find(x=>x.exId===exId&&!x.skip&&!x.deload);if(!e)continue;
  const w=progSets(e);if(w.length)return{s,e,work:w}}
 return null}
function stalled(exId){
 const b=[];
 for(const s of sessions()){if(s.skip)continue;
  const e=s.exercises.find(x=>x.exId===exId&&!x.skip);if(!e)continue;
  if(e.deload)break;
  const w=progSets(e);if(!w.length)continue;
  const bw=w.every(x=>x.w===0);b.push(Math.max(...w.map(x=>bw?x.r:e1(x))));
  if(b.length===4)break}
 return b.length===4&&Math.max(b[0],b[1],b[2])<=b[3]*1.005}
function painFor(exId){
 const lim=Date.now()-60*DAY;
 for(const s of sessions()){if(s.start<lim)break;
  const e=s.exercises.find(x=>x.exId===exId);if(!e)continue;
  const hit=(e.tags||[]).includes('Pain')?e:e.sets.find(x=>(x.tags||[]).includes('Pain'));
  if(hit)return{t:s.start,note:hit.note||''}}
 return null}

/* ================= progression ================= */
const LOADABLE=new Set(['Pull-up','Chin-up','Dips','Push-up','Back extension','Glute-ham raise']);
const modeOf=e=>e.mode||settings.prog;
const trirOf=e=>{if(e.trir!=null)return e.trir;const ms=mesoState();return ms&&ms.running?ms.rir:settings.trir};
// Between sessions. Reps first = double progression; weight first = hold reps at the bottom of the range and add load.
function suggest(e){
 const exId=e.exId,[lo,hi]=e.range,mode=modeOf(e),t=trirOf(e),L=lastFor(exId),u=settings.unit;
 if(!L)return{note:`First time — pick a weight you could do for ${lo}–${hi} reps with about ${t} left in the tank.`,ws:[],reps:[],n:3};
 const R=s=>s.rir??t;
 const W=Math.max(...L.work.map(s=>s.w)),top=L.work.filter(s=>s.w===W),n=L.work.length;
 if(W===0){
  if(L.work.every(s=>s.r>=hi&&s.r+R(s)>=hi+t)){const add=toKg(isLb()?5:2.5);
   if(!LOADABLE.has(nameOf(e)))return{note:`You hit ${hi}+ on every set — slow the lowering to 3–4 seconds, or raise the rep range.`,ws:L.work.map(()=>0),reps:L.work.map(()=>hi),n};
   return{note:`You hit ${hi}+ on every set — add ${fmtW(add)} ${u} (belt or a dumbbell between the feet) and start back at ${lo}.`,ws:L.work.map(()=>add),reps:L.work.map(()=>lo),n}}
  return{note:`Bodyweight — one more rep per set until every set reaches ${hi}, then add weight.`,ws:L.work.map(()=>0),reps:L.work.map(s=>Math.min(hi,s.r+(R(s)>=t?1:0))),n}}
 const inc=incKg(exId),E=Math.max(...top.map(s=>est(s,t)));
 if(mode==='weight'){
  if(top.every(s=>s.r>=lo&&s.r+R(s)>=lo+t)){
   const m=roundStep(wFor(E,lo,t),exId,'down'),cap=Math.max(W+inc,roundStep(W*1.1,exId,'down'));
   const nw=Math.min(Math.max(W+inc,m),cap);
   return{note:`Weight first: go to ${fmtW(nw)} ${u} for ${lo} reps — your top sets had room last time.`,ws:L.work.map(s=>s.w===W?nw:s.w),reps:L.work.map(()=>lo),n};
  }
  if(top.some(s=>s.r+R(s)<lo+t-1)){const m=roundStep(wFor(E,lo,t),exId,'down');
   if(m>0&&m<W)return{note:`Weight first: drop to ${fmtW(m)} ${u} so you can land ${lo} reps at ${t} RIR.`,ws:L.work.map(s=>s.w===W?m:s.w),reps:L.work.map(()=>lo),n}}
  return{note:`Weight first: stay at ${fmtW(W)} ${u} until every set gets ${lo} reps at ${t} RIR.`,ws:L.work.map(s=>s.w),reps:L.work.map(()=>lo),n};
 }
 if(top.every(s=>s.r>=hi&&s.r+R(s)>=hi+t)){const nw=W+inc;
  return{note:`Reps first: you hit ${hi} on every top set — go up to ${fmtW(nw)} ${u} and start back at ${lo}.`,ws:L.work.map(s=>s.w===W?nw:s.w),reps:L.work.map(s=>s.w===W?lo:Math.min(hi,s.r+1)),n};
 }
 return{note:`Reps first: same ${fmtW(W)} ${u} — one more rep on each set (two if it felt easy).`,ws:L.work.map(s=>s.w),reps:L.work.map(s=>Math.min(hi,s.r+Math.max(0,Math.min(2,R(s)-t+1)))),n};
}
// Within a session: re-aim the untouched sets after one lands off the RIR target.
function adjustAfter(e,j){
 const st=e.sets[j],t=trirOf(e);
 if(st.warm||st.skip||e.deload||st.rir==null||st.w==null||st.r==null||st.w===0)return;
 if(st.rir===t){e.adj=null;return}
 const[lo,hi]=e.range,E=est(st,t),mode=modeOf(e);let changed=0,n=0;
 e.sets.forEach((s,k)=>{if(!s.warm&&k<=j)n++;
  if(k<=j||s.warm||s.done||s.w!=null||s.r!=null)return;
  let w,r;
  if(mode==='weight'){r=Math.min(hi,Math.max(lo,s.sr??lo));w=roundStep(wFor(E,r,t),e.exId,'down')}
  else{w=s.sw??st.w;r=repsFor(E,w,t);
   if(r<lo){r=lo;w=roundStep(wFor(E,lo,t),e.exId,'down')}else if(r>hi){r=hi;w=roundStep(wFor(E,hi,t),e.exId,'down')}}
  if(w<=0)return;
  if(w!==s.sw||r!==s.sr){s.sw=w;s.sr=r;changed++}});
 e.adj=changed?`Set ${n} (${setTxt(st)}) was ${st.rir>t?'easier':'harder'} than your ${t} RIR target, so the next sets moved.`:null}
function applySugg(e){
 const s=suggest(e);let k=0;e.adj=null;
 e.sets.forEach(st=>{if(st.warm)return;
  st.sw=s.ws[k]??s.ws[s.ws.length-1]??null;st.sr=s.reps[k]??s.reps[s.reps.length-1]??e.range[0];k++});
 if(e.deload)lighten(e)}
function lighten(e){e.sets.forEach(st=>{if(!st.warm&&!st.done&&st.sw)st.sw=roundStep(st.sw*0.9,e.exId,'down')})}
const newSet=o=>({w:null,r:null,rir:null,warm:false,done:false,note:'',tags:[],skip:false,...o});
function makeEx(exId,n,src){
 const ex=exById(exId),es=exSet(exId);
 const range=es.range||src?.range||(ex?.type==='i'?[10,15]:[6,10]);
 const e={exId,name:ex?.name||src?.name||'Exercise',range:[...range],mode:es.mode??src?.mode??null,trir:mesoState()?.running?null:(es.trir??src?.trir??null),note:'',tags:[],skip:false,deload:false,ss:null,sets:[]};
 const k=n||suggest(e).n||3;
 for(let i=0;i<k;i++)e.sets.push(newSet());
 applySugg(e);return e}
function addWarmups(e){
 const first=e.sets.find(s=>!s.warm),W=first?(first.w??first.sw):null;
 if(!W){toast('Set a working weight first');return false}
 e.sets=e.sets.filter(s=>!s.warm||s.done);
 const bb=platesOn(e.exId),bar=barKg(e.exId);
 const plan=bb?[[0,10],[.5,5],[.7,3],[.85,1]]:[[.5,8],[.75,3]];
 const seen=new Set(),ws=[];
 plan.forEach(([p,r])=>{const w=p===0?bar:roundStep(W*p,e.exId,'round');const key=fmtW(w);
  if(w<W-1e-6&&(!bb||w>=bar-1e-6)&&!seen.has(key)){seen.add(key);ws.push(newSet({warm:true,sw:w,sr:r}))}});
 e.sets=ws.concat(e.sets);return true}
function platesLine(e){
 if(!platesOn(e.exId))return'';
 const st=e.sets.find(s=>!s.done&&!s.warm)||e.sets.find(s=>!s.done);if(!st)return'';
 const k=st.w??st.sw;if(!k)return'';
 const total=fromKg(k),bar=fromKg(barKg(e.exId));let side=(total-bar)/2;
 if(side<-0.01)return`${num(total)} ${settings.unit} is under the bar (${num(bar)})`;
 if(side<0.01)return`${num(total)}: empty bar`;
 const list=isLb()?[45,35,25,10,5,2.5]:[25,20,15,10,5,2.5,1.25],out=[];
 for(const p of list){while(side>=p-1e-6){out.push(p);side-=p}}
 return`Plates for ${num(total)}: ${out.map(num).join(' + ')} per side${side>0.05?` (+${num(side)} short)`:''}`}
function ssNext(i){
 const e=active.exercises[i];if(!e.ss)return-1;
 const g=active.exercises.map((x,k)=>x.ss===e.ss?k:-1).filter(k=>k>=0),p=g.indexOf(i);
 return p<g.length-1?g[p+1]:-1}
function ssLabel(i){
 const e=active.exercises[i];if(!e.ss)return'';
 const groups=[...new Set(active.exercises.map(x=>x.ss).filter(Boolean))];
 return'Superset '+String.fromCharCode(65+groups.indexOf(e.ss))}
function setNum(e,j){if(e.sets[j].warm)return'W';let n=0;for(let k=0;k<=j;k++)if(!e.sets[k].warm)n++;return n}


/* ================= split days, mesocycles, rotation ================= */
const dayLbl=d=>d?`Day ${d}${settings.dayNames?.[d]?' · '+settings.dayNames[d]:''}`:'';
const WK=7*DAY;
function mesoState(){
 const m=docs.meso;if(!m||m.ended)return null;
 const w=Math.floor((Date.now()-m.start)/WK)+1,deloadWk=m.deload?m.weeks:0;
 const running=w>=1&&w<=m.weeks,deload=running&&w===deloadWk;
 return{m,w,running,deload,over:w>m.weeks,pending:w<1,rir:running?(deload?3:(m.rir?.[w-1]??settings.trir)):null}}
const nextMonday=()=>{const d=new Date();d.setHours(0,0,0,0);const add=((8-d.getDay())%7)||7;d.setDate(d.getDate()+add);return d.getTime()};
const rirRamp=n=>Array.from({length:n},(_,i)=>i<Math.ceil(n/2)?2:1);
function lastOfDay(d){return sessions().find(s=>s.day===d)}
function nextDay(){const s=sessions().find(x=>x.day>=1&&x.day<=settings.days);return s?s.day%settings.days+1:1}
const fromSession=s=>s.exercises.map(x=>{const n=x.sets.filter(y=>!y.warm).length||3,o=x.tempFrom;
 return o?{exId:o.exId,name:o.name,range:o.range,mode:o.mode,trir:o.trir,ss:x.ss,n}:{exId:x.exId,name:x.name,range:x.range,mode:x.mode,trir:x.trir,ss:x.ss,n}});
function dayTemplate(d){
 const ms=mesoState(),plan=ms&&!ms.over?ms.m.plan?.[d]:null,last=lastOfDay(d);
 if(plan?.length&&ms.running&&!(last&&last.start>=ms.m.start))return{src:'plan',list:plan};
 if(last)return{src:'last',date:last.start,list:fromSession(last)};
 if(plan?.length)return{src:'plan',list:plan};
 return{src:'none',list:[]}}
function streakWeeks(exId,d){
 const ss=sessions().filter(s=>s.day===d);let first=null;
 for(const s of ss){if(s.exercises.some(e=>e.exId===exId||e.tempFrom?.exId===exId))first=s;else break}
 return first?Math.round((ss[0].start-first.start)/WK)+1:0}
function staleList(d){const t=dayTemplate(d);return t.src==='last'?t.list.filter(x=>streakWeeks(x.exId,d)>=settings.rotateWeeks):[]}
function startDay(d){
 const t=dayTemplate(d),ms=mesoState();
 if(!t.list.length){if(newActive(dayLbl(d),[],d))openPicker('add');return}
 if(newActive(dayLbl(d),t.list,d)&&ms?.deload){
  active.exercises.forEach(e=>{e.deload=true;e.sets=e.sets.slice(0,Math.max(1,Math.ceil(e.sets.filter(s=>!s.warm).length/2)));applySugg(e)});touch();renderWorkout()}}
const ssLetter=(l,g)=>String.fromCharCode(65+[...new Set(l.map(x=>x.ss).filter(Boolean))].indexOf(g));
function cleanPairs(l){const c={};l.forEach(x=>{if(x.ss)c[x.ss]=(c[x.ss]||0)+1});l.forEach(x=>{if(x.ss&&c[x.ss]<2)x.ss=null})}
function mesoHTML(){
 const ms=mesoState(),m=ms?.m;
 if(!ms)return`<div class="meso"><div><b>No mesocycle running</b><small>Plan 5–8 weeks, rotate stalled exercises between blocks.</small></div><button class="sm" data-act="mesoOpen">Plan one</button></div>`;
 const pct=ms.running?Math.round(100*(ms.w-1)/m.weeks):ms.over?100:0;
 const line=ms.pending?`Starts ${dateStr(m.start)} · ${m.weeks} weeks`:ms.over?'Finished — rotate stalled exercises and plan the next one':ms.deload?`Week ${ms.w} of ${m.weeks} · deload: half the sets, about 10% lighter`:`Week ${ms.w} of ${m.weeks} · target ${ms.rir} RIR`;
 return`<div class="meso"><div><b>${esc(m.name||'Mesocycle')}</b><small>${line}</small><i style="--p:${pct}%"></i></div><button class="sm" data-act="mesoOpen">${ms.over?'Plan next':'Plan'}</button></div>`}
function daysHTML(){
 const nd=nextDay(),t=dayTemplate(nd),ms=mesoState();
 const stale=staleList(nd);
 const src=t.src==='plan'?'From your mesocycle plan':t.src==='last'?`Same as last time (${shortDate(t.date)}), with today’s targets`:'No history yet — add exercises as you go';
 const others=Array.from({length:settings.days},(_,k)=>k+1).filter(d=>d!==nd).map(d=>{const l=lastOfDay(d),s=staleList(d).length;
  return`<button class="dayb" data-act="startDay" data-id="${d}"><b>Day ${d}</b><small>${esc(settings.dayNames?.[d]||'')}</small><small>${l?shortDate(l.start):'—'}${s?` · ${s} at ${settings.rotateWeeks}+ wks`:''}</small></button>`}).join('');
 return`<div class="hero"><svg class="scale" viewBox="0 0 120 60" aria-hidden="true">${Array.from({length:13},(_,i)=>`<rect x="${i*9+4}" y="${i%4?30:18}" width="2" height="${i%4?16:28}" fill="${i===8?'#ff4f00':'currentColor'}" opacity="${i===8?1:.35}"/>`).join('')}</svg>
<small class="up">Next up</small><h2>${esc(dayLbl(nd))}</h2><p>${esc(src)}${ms?.deload?' · deload week':''}</p>
${t.list.length?`<ol class="tl">${t.list.map(x=>`<li>${esc(nameOf(x))} <span>${x.n}×${x.ss?' · superset '+ssLetter(t.list,x.ss):''}</span></li>`).join('')}</ol>`:''}
${stale.length?`<p class="rot">${stale.length} of these ${stale.length>1?'have':'has'} been on Day ${nd} for ${settings.rotateWeeks}+ weeks: ${esc(stale.map(x=>nameOf(x)).join(', '))}. Consider swapping ${stale.length>1?'them':'it'} in your next mesocycle.</p>`:''}
<button class="pri big" data-act="startDay" data-id="${nd}">Start Day ${nd}</button>${ms?.pending&&ms.m.plan?.[nd]?.length?`<button class="big" style="margin-top:8px" data-act="tryPlan" data-id="${nd}">Try the new plan instead</button>`:''}</div>
<div class="days">${others}</div>`}
/* mesocycle planner */
function newDraft(){
 const n=all('mesoArchive').length+(docs.meso?1:0)+1;
 const plan={};for(let d=1;d<=settings.days;d++){const l=lastOfDay(d);plan[d]=l?fromSession(l):[]}
 return{kind:'meso',name:'Mesocycle '+n,start:nextMonday(),weeks:6,deload:true,rir:rirRamp(5),plan}}
function openMeso(keep){
 if(!draft)draft=docs.meso&&!docs.meso.ended&&!mesoState()?.over?clone(docs.meso):newDraft();
 const d=draftDay,list=draft.plan[d]||(draft.plan[d]=[]),isCur=docs.meso&&!docs.meso.ended&&draft.id==='meso';
 const sched=draft.rir.map((r,i)=>`W${i+1}: ${r} RIR`).join(' · ')+(draft.deload?` · W${draft.weeks}: deload`:'');
 sheet(`<h2>${isCur?'Mesocycle plan':'Plan a mesocycle'}</h2>
<p class="lab">Name</p><input data-f="mname" value="${esc(draft.name)}" aria-label="Mesocycle name">
<p class="lab">Starts</p><input type="date" data-f="mstart" value="${dtLocal(draft.start).slice(0,10)}" aria-label="Start date">
<p class="lab">Length</p><div class="opt">${optBtns('mWeeks',[4,5,6,7,8].map(v=>[v,v+' wks']),draft.weeks)}<button data-act="mDeload" class="${draft.deload?'on':''}">Deload in last week</button></div>
<p><small>${sched}. Lower RIR = closer to failure; the app uses the week’s target unless you change it on an exercise.</small></p>
<p class="lab">Exercises by day</p><div class="opt">${Array.from({length:settings.days},(_,k)=>k+1).map(x=>`<button data-act="mDay" data-v="${x}" class="${x===d?'on':''}">Day ${x}</button>`).join('')}</div>
<p><small>${esc(settings.dayNames?.[d]||'')} — the first Day ${d} of the block uses this list; after that each week starts from the week before.</small></p>
<ul class="plan">${list.map((x,i)=>{const w=streakWeeks(x.exId,d);return`<li><div><b>${esc(nameOf(x))}</b><small>${x.n} sets · <button class="lnk" data-act="mRange" data-v="${i}">${(x.range||[8,12]).join('–')} reps</button>${x.ss?` · <button class="lnk" data-act="mPair" data-v="${i}">Superset ${ssLetter(list,x.ss)} (unpair)</button>`:i<list.length-1?` · <button class="lnk" data-act="mPair" data-v="${i}">Pair with next</button>`:''}${w>=settings.rotateWeeks?` · <span class="old">${w} wks running</span>`:''}</small></div>
<button class="x" data-act="mN" data-v="${i}" data-id="-1" aria-label="One set fewer">−</button><button class="x" data-act="mN" data-v="${i}" data-id="1" aria-label="One set more">+</button><button class="x" data-act="mMove" data-v="${i}" aria-label="Move up">↑</button><button class="x" data-act="mSwap" data-v="${i}" aria-label="Swap exercise">⇄</button><button class="x" data-act="mDel" data-v="${i}" aria-label="Remove">✕</button></li>`}).join('')||'<li><small>No exercises yet.</small></li>'}</ul>
<button class="add" data-act="mAdd">+ Add exercise to Day ${d}</button>
<div class="row-btns"><button class="pri" data-act="mSave">${isCur?'Save plan':'Save mesocycle'}</button><button data-act="mClose">Cancel</button></div>
${isCur?'<div class="row-btns" style="margin-top:8px"><button data-act="mEnd">End this mesocycle</button></div>':''}`,{t:'meso'},keep)}
function saveMeso(){
 const cur=docs.meso;
 if(cur&&!cur.ended&&draft.id!=='meso'){save('mesoArchive_'+(cur.start||Date.now()),{...cur,kind:'mesoArchive',ended:Date.now()})}
 draft.rir=draft.rir.slice(0,draft.weeks-(draft.deload?1:0));while(draft.rir.length<draft.weeks-(draft.deload?1:0))draft.rir.push(1);
 save('meso',{...draft,kind:'meso'});draft=null;closeSheet();toast('Mesocycle saved');if(!active)renderWorkout()}

/* ================= active workout persistence ================= */
let at;
function touch(){clearTimeout(at);at=setTimeout(()=>save('active',active?{...active,kind:'active'}:null),400)}
function flushActive(){clearTimeout(at);save('active',active?{...active,kind:'active'}:null);return chain}
addEventListener('pagehide',flushActive);
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushActive();else{tick();if(view==='workout'&&active)updElapsed()}});

/* ================= workout view ================= */
function startHTML(){
 const rs=routines(),ss=sessions().slice(0,3);
 const due=ss.length&&Date.now()-(settings.lastBackup||0)>14*DAY;
 return`${due?`<div class="banner"><span>${settings.lastBackup?`Last backup ${Math.floor((Date.now()-settings.lastBackup)/DAY)} days ago.`:'You haven’t backed up yet.'} Your log only lives on this phone.</span><button class="sm pri" data-act="backup">Back up</button></div>`:''}
${sessions().length?'':`<div class="meso load"><div><b>Load your history</b><small>Paste the code Claude gave you. It unlocks your imported workouts on this phone only.</small><input id="seedKey" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="43-character code" aria-label="History code"><div class="row-btns" style="margin-top:8px"><button data-act="pasteKey">Paste</button><button class="pri" data-act="loadKey">Load history</button></div></div></div>`}${mesoHTML()}${daysHTML()}
<div class="row-btns" style="margin:14px 0 4px"><button data-act="startEmpty">Start an empty workout</button></div>
<h3 class="sec">Routines</h3>${rs.length?rs.map(r=>`<div class="item"><div><b>${esc(r.name)}</b><small>${r.exercises.map(e=>esc(nameOf(e))).join(' · ')}</small></div><button class="pri sm" data-act="startR" data-id="${esc(r.id)}">Start</button><button class="x" data-act="delR" data-id="${esc(r.id)}" aria-label="Delete routine">✕</button></div>`).join(''):'<p class="empty">After you finish a workout, save it as a routine to start it in one tap next time.</p>'}
${ss.length&&!ss.some(s=>s.day)?'<h3 class="sec">Repeat a recent workout</h3>'+ss.map(s=>`<div class="item"><div><b>${esc(s.name)}</b><small>${dateStr(s.start)} · ${s.exercises.map(e=>esc(nameOf(e))).join(' · ')}</small></div><button class="sm" data-act="repeat" data-id="${esc(s.id)}">Repeat</button></div>`).join(''):''}`}
function prevStr(L,idx){if(!L||idx==null)return'–';const s=L.work[idx];return s?setTxt(s):'–'}
function setRow(e,st,j,label,pv){
 const has=st.note||(st.tags||[]).length||st.skip;
 return`<div class="set${st.done?' done':''}${st.warm?' warm':''}${st.skip?' skip':''}" data-j="${j}">
<button class="lbl${has?' has':''}" data-act="setSheet" aria-label="Set options, notes and tags">${label}</button>
<span class="pv">${esc(pv)}</span>
<input inputmode="decimal" data-f="w" value="${st.w==null?'':fmtW(st.w)}" placeholder="${st.sw==null?'':fmtW(st.sw)}" aria-label="Weight">
<input inputmode="numeric" data-f="r" value="${st.r??''}" placeholder="${st.sr??''}" aria-label="Reps">
<select data-f="rir" aria-label="Reps in reserve"><option value="">–</option>${[0,1,2,3,4,5,6].map(v=>`<option value="${v}"${st.rir===v?' selected':''}>${v===6?'6+':v}</option>`).join('')}</select>
<button class="ok" data-act="done" aria-label="Mark set done">✓</button>
${has?`<span class="snote">${esc([st.skip?'not counted':'',tagLine(st)].filter(Boolean).join(' · '))}</span>`:''}</div>`}
function cardHTML(e,i){
 const L=lastFor(e.exId),s=suggest(e),pain=painFor(e.exId),stall=!e.deload&&stalled(e.exId),lab=ssLabel(i);let n=0;
 const rows=e.sets.map((st,j)=>{if(st.warm)return setRow(e,st,j,'W','–');n++;return setRow(e,st,j,n,prevStr(L,n-1))}).join('');
 return`<article class="card${e.ss?' ss':''}" data-i="${i}">${lab?`<p class="sslab">${lab}</p>`:''}
<div class="c-top"><h3>${esc(nameOf(e))}</h3><button class="more" data-act="swap" aria-label="Swap exercise">⇄</button><button class="more" data-act="exSheet" aria-label="Exercise options, notes and settings">•••</button></div>
<div class="c-meta"><button class="chip" data-act="range" aria-label="Change rep range">${e.range[0]}–${e.range[1]} reps</button><button class="chip" data-act="mode" aria-label="Switch progression style">${modeOf(e)==='weight'?'Weight first':'Reps first'}</button><button class="chip" data-act="trir" aria-label="Change target RIR">Target ${trirOf(e)} RIR</button>${e.deload?'<span class="tag on">Deload</span>':''}${e.skip?'<span class="tag">Not counted</span>':''}${e.tempFrom?`<span class="tag">Instead of ${esc(e.tempFrom.name)} · today</span>`:''}${(()=>{const w=active?.day?streakWeeks(e.exId,active.day):0;return w>=settings.rotateWeeks?`<span class="tag old">${w} wks on Day ${active.day}</span>`:''})()}</div>
${pain?`<p class="warn">Pain flagged ${shortDate(pain.t)}${pain.note?': '+esc(pain.note):''}</p>`:''}
<p class="hint">${esc(e.deload?'Deload: 10% lighter than your usual target. Next time picks up from before the deload.':(e.adj||s.note))}${stall?' No progress in 3 sessions — a deload (••• → Deload) usually helps.':''}</p>
<p class="plates">${esc(platesLine(e))}</p>
<div class="sh"><span>Set</span><span>Previous</span><span>${unitLbl(e.exId)}</span><span>Reps</span><span>RIR</span><span></span></div>${rows}
<div class="c-foot"><button data-act="addSet">+ Set</button><button data-act="rmSet">− Set</button><button data-act="exSheet">Note</button>${tagLine(e)?`<span class="enote">${esc(tagLine(e))}</span>`:''}</div></article>`}
function updElapsed(){const el=$('#elapsed');if(el&&active)el.textContent=Date.now()-active.start<12*3600e3?mmss((Date.now()-active.start)/1000):''}
function renderWorkout(){
 const el=$('#v-workout');
 if(!active){el.innerHTML=startHTML();return}
 el.innerHTML=`<div class="wk-head"><button class="wk-name" data-act="wkSheet"><b>${esc(active.name)}</b><small>${active.editing?'Editing · '+dateStr(active.start):'Tap for notes, tags or date'}</small></button>${active.editing?'':'<span id="elapsed"></span>'}</div>
${tagLine(active)||active.skip?`<p class="wnote">${esc([active.skip?'Not counted for progression':'',tagLine(active)].filter(Boolean).join(' · '))}</p>`:''}
<div id="cards">${active.exercises.map(cardHTML).join('')}</div>
<button class="add" data-act="pick">+ Add exercise</button>
<div class="row-btns"><button class="pri" data-act="finish">${active.editing?'Save changes':'Finish workout'}</button><button data-act="discard">${active.editing?'Cancel edit':'Discard'}</button></div>`;
 updElapsed()}
function replaceCard(i){const c=document.querySelector(`.card[data-i="${i}"]`);if(c&&active?.exercises[i])c.outerHTML=cardHTML(active.exercises[i],i)}
const dayName=()=>new Date().toLocaleDateString(undefined,{weekday:'long'});
function newActive(name,list,day){
 if(active){toast('Finish or discard the current workout first');show('workout');return false}
 const now=Date.now();
 active={name,start:now,began:now,day:day||null,note:'',tags:[],skip:false,exercises:list.map(x=>{const e=makeEx(x.exId,x.n,x);e.ss=x.ss||null;return e})};
 touch();show('workout');return true}
function editSession(id){
 const s=docs[id];if(!s)return;
 if(active){toast('Finish or discard the current workout first');show('workout');return}
 active={...clone(s),editing:id,began:Date.now()};delete active.kind;delete active.id;
 active.exercises.forEach(e=>{e.tags=e.tags||[];e.sets.forEach(st=>{st.done=true;st.note=st.note||'';st.tags=st.tags||[]})});
 touch();show('workout')}

/* ================= picker ================= */
const PAT=[[/straight-arm|pullover/i,'pullover'],[/pulldown|pull-up|chin-up/i,'vpull'],[/row/i,'row'],[/rear delt|face pull/i,'rear'],
 [/lateral|y raise|shoulder trainer/i,'lat'],[/shoulder press|overhead press|seated dumbbell press/i,'ohp'],[/leg curl|glute-ham/i,'legcurl'],
 [/leg extension/i,'legext'],[/calf/i,'calf'],[/hip thrust|glute drive|glute kickback/i,'thrust'],[/abduction|adduction/i,'abd'],
 [/deadlift|back extension/i,'hinge'],[/squat|leg press|lunge/i,'squat'],[/pushdown|kickback/i,'pushdown'],
 [/skull|triceps extension|overhead triceps/i,'triext'],[/close-grip|triceps press/i,'tripress'],[/curl/i,'curl'],
 [/fly|pec deck/i,'fly'],[/incline/i,'incpress'],[/press|bench|push-up|dips/i,'press'],[/crunch|leg raise|dragon|ab wheel|rotary/i,'core']];
const patOf=x=>{const n=x?.name||'';for(const[r,k]of PAT)if(r.test(n))return k;return null};
const NEAR={incpress:'press',press:'incpress',vpull:'row',row:'vpull',triext:'pushdown',pushdown:'triext',legext:'squat',thrust:'hinge',hinge:'legcurl',legcurl:'hinge',ohp:'lat',fly:'press'};
function alternatives(exId,exclude){
 const src=exById(exId);if(!src)return[];
 const p=patOf(src),last=new Map();sessions().forEach(s=>s.exercises.forEach(e=>{if(!last.has(e.exId)&&e.sets?.some(x=>!x.warm))last.set(e.exId,s.start)}));
 return allEx().filter(x=>x.id!==exId&&!exclude.has(x.id)&&x.muscle===src.muscle).map(x=>{
  const q=patOf(x),same=p&&q===p,near=p&&NEAR[p]===q,t=last.get(x.id);
  const score=(same?4:near?1.5:0)+(x.type===src.type?1:0)+(t?(Date.now()-t<120*DAY?2:1):0);
  return{x,score,why:[same?'Same movement':near?'Similar movement':'Same muscle',t?'last done '+(Date.now()-t>300*DAY?new Date(t).toLocaleDateString(undefined,{month:'short',year:'numeric'}):shortDate(t)):'new to you'].join(' · ')}})
  .sort((a,b)=>b.score-a.score).slice(0,3)}
function openPicker(mode,i){
 pk={mode:mode||'add',i:i??-1,keep:false};
 pkM=pk.mode==='swap'?(exById(active.exercises[i].exId)?.muscle||'All'):pk.mode==='planSwap'?(exById(draft.plan[draftDay][i].exId)?.muscle||'All'):'All';
 sheet(`<h2>${/swap/i.test(pk.mode)?'Swap exercise':'Add exercise'}</h2><input id="pk-q" type="search" placeholder="Search or create your own" autocomplete="off" aria-label="Search exercises">
${altHTML()}<div class="chips" id="pk-m">${['All',...MUS].map(m=>`<button class="chip${m===pkM?' on':''}" data-m="${m}">${m}</button>`).join('')}</div><div id="pk-list"></div>`,{t:'pick'});
 drawPk()}
function altHTML(){
 if(!/swap/i.test(pk.mode))return'';
 const cur=pk.mode==='swap'?active.exercises[pk.i]:draft.plan[draftDay][pk.i];
 const ex=new Set((pk.mode==='swap'?active.exercises:draft.plan[draftDay]).map(x=>x.exId));
 const al=alternatives(cur.exId,ex);
 return`${pk.mode==='swap'?`<div class="opt" id="pk-keep"><button data-act="pkKeep" data-v="0" class="${pk.keep?'':'on'}">Just today</button><button data-act="pkKeep" data-v="1" class="${pk.keep?'on':''}">From now on</button></div>`:''}
${al.length?`<p class="lab">Best matches for ${esc(nameOf(cur))}</p>${al.map(a=>{const L=lastFor(a.x.id),top=L?L.work.reduce((m,y)=>e1(y)>e1(m)?y:m):null;
 return`<button class="pk alt" data-ex="${esc(a.x.id)}"><b>${esc(a.x.name)}</b><small>${esc(a.why)}${top?' · '+esc(setTxt(top)):''}</small></button>`}).join('')}<p class="lab">Or pick any</p>`:''}`}
function drawPk(){
 const raw=$('#pk-q').value.trim(),q=raw.toLowerCase();
 const used=new Map();sessions().forEach((s,k)=>s.exercises.forEach(e=>{if(!used.has(e.exId))used.set(e.exId,k)}));
 const list=allEx().filter(x=>(pkM==='All'||x.muscle===pkM)&&x.name.toLowerCase().includes(q))
  .sort((a,b)=>(used.has(a.id)?used.get(a.id):1e9)-(used.has(b.id)?used.get(b.id):1e9));
 let h=list.map(x=>`<button class="pk" data-ex="${esc(x.id)}"><b>${esc(x.name)}</b><small>${esc(x.muscle)}${used.has(x.id)?' · logged before':''}</small></button>`).join('');
 if(q&&!allEx().some(x=>x.name.toLowerCase()===q))
  h=`<div class="create"><b>Create “${esc(raw)}”</b><select id="pk-mus" aria-label="Muscle group">${MUS.map(m=>`<option${m===pkM?' selected':''}>${m}</option>`).join('')}</select><select id="pk-type" aria-label="Exercise type"><option value="c">Compound</option><option value="i">Isolation</option></select><button class="pri" data-act="create">Create and ${pk.mode==='swap'?'swap':'add'}</button></div>`+h;
 $('#pk-list').innerHTML=h||'<p class="empty">No match.</p>'}
function pickEx(id){
 if(pk.mode==='plan'||pk.mode==='planSwap'){
  const ex=exById(id),es=exSet(id),item={exId:id,name:ex.name,range:es.range||(ex.type==='i'?[10,15]:[6,10]),n:3};
  const l=draft.plan[draftDay];if(pk.mode==='planSwap')l[pk.i]={...item,n:l[pk.i].n};else l.push(item);
  openMeso();return}
 if(!active)return;
 if(pk.mode==='swap'){
  const e=active.exercises[pk.i],ex=exById(id),es=exSet(id);
  const orig=e.tempFrom||{exId:e.exId,name:nameOf(e),range:e.range,mode:e.mode??null,trir:e.trir??null};
  e.tempFrom=pk.keep||orig.exId===id?null:orig;
  Object.assign(e,{exId:id,name:ex.name,range:es.range||(ex.type==='i'?[10,15]:[6,10]),mode:es.mode??null,trir:es.trir??null,deload:false,adj:null});
  e.sets=e.sets.filter(s=>!s.warm||s.done);applySugg(e);closeSheet();replaceCard(pk.i);touch();
  toast(e.tempFrom?`Just today — next time is back to ${e.tempFrom.name}`:'Swapped from now on');return}
 const e=makeEx(id);active.exercises.push(e);const i=active.exercises.length-1;
 $('#cards').insertAdjacentHTML('beforeend',cardHTML(e,i));closeSheet();touch();
 document.querySelector(`.card[data-i="${i}"]`)?.scrollIntoView({block:'start',behavior:'smooth'})}

/* ================= sheets: exercise, set, workout ================= */
const optBtns=(act,items,cur)=>items.map(([v,l])=>`<button data-act="${act}" data-v="${esc(v)}" class="${String(v)===String(cur)?'on':''}">${l}</button>`).join('');
const tagBtns=(act,tags)=>TAGS.map(t=>`<button data-act="${act}" data-v="${t}" class="${(tags||[]).includes(t)?'on':''}">${t}</button>`).join('');
function openExSheet(i,keep){
 const e=active.exercises[i],es=exSet(e.exId),u=settings.unit;
 const steps=isLb()?[1,2.5,5,10]:[0.5,1,1.25,2.5,5],cur=+fromKg(incKg(e.exId)).toFixed(2);
 const bars=isLb()?[45,35,25,15]:[20,15,10],curBar=+fromKg(barKg(e.exId)).toFixed(1),pOn=platesOn(e.exId);
 const nxt=i<active.exercises.length-1;
 sheet(`<h2>${esc(nameOf(e))}</h2>
<div class="opt"><button data-act="exUp" ${i?'':'disabled'}>↑ Move up</button><button data-act="exDown" ${nxt?'':'disabled'}>↓ Move down</button><button data-act="swap">⇄ Swap</button></div>
<p class="lab">Note</p><textarea data-f="enote" rows="2" placeholder="e.g. left shoulder twinge, switched to neutral grip">${esc(e.note)}</textarea>
<p class="lab">Tags</p><div class="opt">${tagBtns('etag',e.tags)}</div>
<div class="opt"><button data-act="eskip" class="${e.skip?'on':''}">Don’t count for progression</button><button data-act="deload" class="${e.deload?'on':''}">Deload today (10% lighter)</button></div>
${docs[e.exId]?.kind==='exercise'?`<p class="lab">Muscle group</p><div class="opt">${optBtns('eMus',MUS.map(m=>[m,m]),exById(e.exId)?.muscle)}</div>`:''}
<p class="lab">Rep range</p><div class="opt">${optBtns('eRange',PRESETS.map(p=>[p.join('-'),p[0]+'–'+p[1]]),e.range.join('-'))}</div>
<p class="lab">Progression</p><div class="opt">${optBtns('eMode',[['reps','Reps first'],['weight','Weight first']],modeOf(e))}</div>
<p class="lab">Target RIR</p><div class="opt">${optBtns('eTrir',[0,1,2,3].map(v=>[v,v]),trirOf(e))}</div>
<p class="lab">Weight step (${u})</p><div class="opt">${optBtns('eStep',steps.map(v=>[v,v]),cur)}</div>
<p class="lab">Rest for this exercise</p><div class="opt">${optBtns('eRest',[[0,'Default ('+mmss(settings.rest)+')'],[60,'1:00'],[90,'1:30'],[120,'2:00'],[180,'3:00'],[240,'4:00']],es.rest||0)}</div>
<p class="lab">Plate calculator</p><div class="opt"><button data-act="ePlates" class="${pOn?'on':''}">${pOn?'On':'Off'}</button>${pOn?optBtns('eBar',bars.map(b=>[b,'Bar '+b]),curBar):''}</div>
<p class="lab">More</p><div class="opt"><button data-act="warmups">Add warm-up sets</button>${e.ss?'<button data-act="unss">Remove from superset</button>':nxt?'<button data-act="ss">Superset with next</button>':''}<button data-act="swap">Swap exercise</button><button data-act="rmEx">Remove</button></div>
<div class="row-btns" style="margin-top:12px"><button class="pri" data-act="closeEx">Done</button></div>`,{t:'ex',i},keep)}
function openSetSheet(i,j,keep){
 const e=active.exercises[i],st=e.sets[j];
 sheet(`<h2>Set ${setNum(e,j)} · ${esc(nameOf(e))}</h2>
<div class="opt"><button data-act="sWarm" class="${st.warm?'on':''}">Warm-up set</button><button data-act="sSkip" class="${st.skip?'on':''}">Don’t count for progression</button></div>
<p class="lab">Note</p><textarea data-f="snote" rows="2" placeholder="e.g. grip slipped, spotter helped on last rep">${esc(st.note)}</textarea>
<p class="lab">Tags</p><div class="opt">${tagBtns('stag',st.tags)}</div>
<div class="row-btns" style="margin-top:12px"><button class="pri" data-act="closeSet">Done</button><button data-act="sDel">Delete set</button></div>`,{t:'set',i,j},keep)}
function openWkSheet(keep){
 sheet(`<h2>Workout details</h2><p class="lab">Name</p><input data-f="wname" value="${esc(active.name)}" aria-label="Workout name">
<p class="lab">Split day</p><div class="opt">${optBtns('wDay',[[0,'None'],...Array.from({length:settings.days},(_,k)=>[k+1,'Day '+(k+1)])],active.day||0)}</div>
<p class="lab">Date and start time</p><input type="datetime-local" data-f="wdate" value="${dtLocal(active.start)}" aria-label="Date and start time">
<p class="lab">Note</p><textarea data-f="wnote" rows="3" placeholder="How you felt, sleep, anything worth remembering">${esc(active.note||'')}</textarea>
<p class="lab">Tags</p><div class="opt">${tagBtns('wtag',active.tags)}</div>
<div class="opt"><button data-act="wSkip" class="${active.skip?'on':''}">Don’t count this workout for progression</button></div>
<div class="row-btns" style="margin-top:12px"><button class="pri" data-act="closeWk">Done</button></div>`,{t:'wk'},keep)}
const toggle=(arr,v)=>arr.includes(v)?arr.filter(x=>x!==v):[...arr,v];

/* ================= finishing ================= */
function findPRs(s){
 const out=[],prev=sessions();
 s.exercises.forEach(e=>{const w=work(e);if(!w.length)return;
  const old=prev.flatMap(p=>p.exercises.filter(x=>x.exId===e.exId).flatMap(work));if(!old.length)return;
  const bw=w.every(x=>x.w===0);
  if(bw){const b=Math.max(...w.map(x=>x.r)),ob=Math.max(...old.filter(x=>x.w===0).map(x=>x.r),0);if(b>ob)out.push(`<li><b>${esc(nameOf(e))}</b> — ${b} reps, your most</li>`);return}
  const best=w.reduce((a,x)=>e1(x)>e1(a)?x:a),ob=Math.max(...old.map(e1));
  if(e1(best)>ob){out.push(`<li><b>${esc(nameOf(e))}</b> — ${esc(setTxt(best))} · est. 1RM ${fmtW(e1(best))} ${settings.unit}</li>`);return}
  let rp=null;
  w.forEach(x=>{if(!x.w)return;const prior=old.filter(o=>o.r>=x.r).map(o=>o.w);const pb=prior.length?Math.max(...prior):0;if(pb&&x.w>pb+1e-6&&(!rp||x.w>rp.w))rp=x});
  if(rp)out.push(`<li><b>${esc(nameOf(e))}</b> — ${esc(fmtW(rp.w))} ${settings.unit} × ${rp.r}, heaviest ever for ${rp.r}+ reps</li>`)});
 return out}
function packExercises(){
 return active.exercises.map(e=>({exId:e.exId,name:nameOf(e),range:e.range,mode:e.mode??null,trir:e.trir??null,note:e.note||'',tags:e.tags||[],skip:!!e.skip,deload:!!e.deload,ss:e.ss||null,...(e.tempFrom?{tempFrom:e.tempFrom}:{}),
  sets:e.sets.filter(s=>s.done&&s.r!=null).map(s=>({w:s.w??0,r:s.r,rir:s.rir??null,warm:!!s.warm,note:s.note||'',tags:s.tags||[],skip:!!s.skip}))})).filter(e=>e.sets.length)}
function endActive(){clearTimeout(at);active=null;save('active',null);stopRest();renderWorkout()}
function finish(){
 const ex=packExercises();
 if(!ex.length){sheet(`<h2>No sets ticked yet</h2><p>Tick ✓ on each set you finish. ${active.editing?'Cancel this edit instead?':'Discard this workout instead?'}</p><div class="row-btns"><button class="danger" data-act="yesDiscard">${active.editing?'Cancel edit':'Discard'}</button><button data-act="close">Keep going</button></div>`);return}
 const base={name:active.name||'Workout',day:active.day||null,start:active.start,note:active.note||'',tags:active.tags||[],skip:!!active.skip,exercises:ex};
 if(active.editing){const old=docs[active.editing]||{};
  save(active.editing,{...old,kind:'session',...base,end:active.start+Math.max(0,(old.end??old.start??active.start)-(old.start??active.start))});
  endActive();toast('Workout updated');show('history');return}
 const s={kind:'session',id:uid('s_'),...base,end:active.start+(Date.now()-(active.began||active.start))};
 const prs=findPRs(s);save(s.id,s);endActive();
 const sets=ex.reduce((a,e)=>a+e.sets.filter(x=>!x.warm).length,0);
 sheet(`<h2>Workout saved</h2><div class="tiles"><div class="tile"><small>Time</small><b>${dur(s.end-s.start)}</b></div><div class="tile"><small>Working sets</small><b>${sets}</b></div><div class="tile"><small>Volume</small><b>${fmtVol(vol(s))}</b></div><div class="tile"><small>Records</small><b>${prs.length}</b></div></div>
${prs.length?'<p class="lab">New records</p><ul class="prs">'+prs.join('')+'</ul>':''}
<div class="row-btns"><button data-act="toRoutine" data-id="${esc(s.id)}">Save as routine</button><button class="pri" data-act="close">Done</button></div>`)}
const vol=s=>s.exercises.reduce((a,e)=>a+work(e).reduce((b,x)=>b+x.w*x.r,0),0);
function toRoutine(id){
 const s=docs[id];if(!s)return;
 const r={kind:'routine',id:uid('r_'),name:s.name,exercises:s.exercises.map(e=>({exId:e.exId,name:nameOf(e),range:e.range,mode:e.mode??null,trir:e.trir??null,ss:e.ss||null,n:e.sets.filter(x=>!x.warm).length||3}))};
 save(r.id,r);closeSheet();toast('Saved as routine “'+s.name+'”');if(!active)renderWorkout()}

/* ================= history ================= */
function renderHistory(){
 const ss=sessions();
 if(!calMonth){const d=new Date();calMonth=new Date(d.getFullYear(),d.getMonth(),1)}
 const y=calMonth.getFullYear(),m=calMonth.getMonth(),days=new Date(y,m+1,0).getDate(),off=(new Date(y,m,1).getDay()+6)%7,now=new Date();
 const byDay={};ss.forEach(s=>{const d=new Date(s.start);if(d.getFullYear()===y&&d.getMonth()===m)(byDay[d.getDate()]=byDay[d.getDate()]||[]).push(s)});
 const count=Object.values(byDay).reduce((a,l)=>a+l.length,0);
 const cells=Array(off).fill('<span></span>').concat(Array.from({length:days},(_,k)=>{const d=k+1,l=byDay[d],today=now.getFullYear()===y&&now.getMonth()===m&&now.getDate()===d;
  return l?`<button class="day on${today?' today':''}" data-act="goDay" data-id="${esc(l[l.length-1].id)}" aria-label="${d}: ${l.length} workout${l.length>1?'s':''}">${d}</button>`:`<span class="day${today?' today':''}">${d}</span>`})).join('');
 $('#v-history').innerHTML=`<div class="hh"><h2>History</h2></div>
<div class="cal"><div class="cal-top"><button data-act="calPrev" aria-label="Previous month">‹</button><b>${calMonth.toLocaleDateString(undefined,{month:'long',year:'numeric'})} · ${count} workout${count===1?'':'s'}</b><button data-act="calNext" aria-label="Next month">›</button></div>
<div class="grid7">${['Mo','Tu','We','Th','Fr','Sa','Su'].map(d=>`<i>${d}</i>`).join('')}${cells}</div></div>`+
 (ss.length?ss.map(s=>`<article class="card hist" id="h-${esc(s.id)}"><h3>${esc(s.day&&!/^Day /.test(s.name)?dayLbl(s.day)+' — '+s.name:s.name)}</h3><small>${dateStr(s.start)} · ${s.imported?'imported':dur(s.end-s.start)} · ${fmtVol(vol(s))}</small>
${tagLine(s)||s.skip?`<p class="meta">${esc([s.skip?'Not counted for progression':'',tagLine(s)].filter(Boolean).join(' · '))}</p>`:''}
<ul>${s.exercises.map(e=>`<li><b>${esc(nameOf(e))}${e.deload?' · deload':''}</b><span>${esc(e.sets.map(x=>(x.warm?'W ':'')+setTxt(x)+(x.note||x.tags?.length?' ('+tagLine(x)+')':'')).join(', '))}</span>${tagLine(e)?`<small>${esc(tagLine(e))}</small>`:''}</li>`).join('')}</ul>
<div class="c-foot"><button data-act="edit" data-id="${esc(s.id)}">Edit</button><button data-act="repeat" data-id="${esc(s.id)}">Repeat</button><button data-act="toRoutine" data-id="${esc(s.id)}">Save as routine</button><button data-act="delS" data-id="${esc(s.id)}">Delete</button></div></article>`).join('')
 :'<p class="empty">Workouts you finish show up here.</p>')}

/* ================= progress ================= */
const METRICS={e1rm:'Est. 1RM',top:'Top weight',vol:'Volume',reps:'Best reps'};
function weeklyHTML(){
 const now=new Date(),ws=new Date(now.getFullYear(),now.getMonth(),now.getDate()-((now.getDay()+6)%7)).getTime();
 const cnt=(a,b)=>{const c={};sessions().forEach(s=>{if(s.start<a||s.start>=b)return;s.exercises.forEach(e=>{const m=exById(e.exId)?.muscle||'Other';c[m]=(c[m]||0)+work(e).length})});return c};
 const cur=cnt(ws,ws+7*DAY),prev=cnt(ws-7*DAY,ws);
 const rows=MUS.concat(Object.keys({...cur,...prev}).filter(m=>!MUS.includes(m))).filter(m=>cur[m]||prev[m]);
 if(!rows.length)return'';
 return`<div class="box"><h3>Sets per muscle this week</h3><small>Shaded zone: 10–20 sets, a common range for building muscle.</small>
${rows.map(m=>`<div class="mrow"><span>${m}</span><div class="track"><div class="band"></div><div class="fill" style="width:${Math.min(100,(cur[m]||0)/24*100)}%"></div></div><small>${cur[m]||0} <span title="last week">(${prev[m]||0})</span></small></div>`).join('')}
<small>Number in brackets: last week.</small></div>`}
function renderProgress(){
 const el=$('#v-progress'),ss=sessions();
 const ids=[...new Set(ss.flatMap(s=>s.exercises.filter(e=>work(e).length).map(e=>e.exId)))];
 if(!ids.length){el.innerHTML='<div class="hh"><h2>Progress</h2></div><p class="empty">Log a few workouts and your lifts will chart here: estimated 1RM, top weight, volume, rep records and weekly sets per muscle.</p>';return}
 if(!ids.includes(progEx))progEx=ids[0];
 chartPts=ss.slice().reverse().map(s=>{const e=s.exercises.find(x=>x.exId===progEx);if(!e)return null;const w=work(e);if(!w.length)return null;
  return{t:s.start,e1rm:Math.max(...w.map(e1)),top:Math.max(...w.map(x=>x.w)),vol:w.reduce((a,x)=>a+x.w*x.r,0),reps:Math.max(...w.map(x=>x.r)),txt:w.map(setTxt).join(', '),flag:s.skip||e.skip||e.deload}}).filter(Boolean);
 const bw=chartPts.every(p=>p.top===0),opts=bw?['reps']:['e1rm','top','vol'];
 if(!opts.includes(progMetric))progMetric=opts[0];
 const f=chartPts[0],l=chartPts[chartPts.length-1],key=bw?'reps':'e1rm',d=l[key]-f[key];
 const dTxt=bw?`${d>=0?'+':''}${d} reps`:`${d>=0?'+':'−'}${fmtW(Math.abs(d))} ${settings.unit}`;
 const finding=chartPts.length<2?`First session logged — <em>${bw?l.reps+' reps':fmtW(l.e1rm)+' '+settings.unit+' est. 1RM'}</em>`:`${bw?'Best reps':'Est. 1RM'} <em>${dTxt}</em> since ${shortDate(f.t)}`;
 const best=Math.max(...chartPts.map(p=>p[key]));
 const rec={};ss.forEach(s=>s.exercises.filter(e=>e.exId===progEx).forEach(e=>work(e).forEach(x=>{if(x.w>0&&x.r<=20&&(!rec[x.r]||x.w>rec[x.r].w))rec[x.r]={w:x.w,t:s.start}})));
 const recRows=Object.keys(rec).map(Number).sort((a,b)=>a-b);
 el.innerHTML=`<div class="hh"><h2>Progress</h2></div>${weeklyHTML()}
<select id="prog-ex" aria-label="Exercise" style="margin-bottom:12px">${ids.map(id=>`<option value="${esc(id)}"${id===progEx?' selected':''}>${esc(nameOf({exId:id}))}</option>`).join('')}</select>
<p class="find">${finding}</p>${stalled(progEx)?'<p class="warn" style="margin:-6px 0 14px">No progress across the last 3 sessions. A deload, or switching between reps first and weight first, usually restarts it.</p>':''}
<div class="tiles"><div class="tile"><small>${bw?'Best reps':'Best est. 1RM'}</small><b>${bw?best:fmtW(best)+' '+settings.unit}</b></div>
<div class="tile"><small>Heaviest set</small><b>${bw?'BW':fmtW(Math.max(...chartPts.map(p=>p.top)))+' '+settings.unit}</b></div>
<div class="tile"><small>Sessions</small><b>${chartPts.length}</b></div><div class="tile"><small>Last done</small><b>${shortDate(l.t)}</b></div></div>
<div class="seg">${opts.map(m=>`<button class="chip${m===progMetric?' on':''}" data-act="metric" data-id="${m}">${METRICS[m]}</button>`).join('')}</div>
<svg id="chart" role="img" aria-label="${esc(nameOf({exId:progEx}))} ${METRICS[progMetric]} over time"></svg>
${recRows.length?`<h3 class="sec">Rep records</h3><table class="ptable"><thead><tr><th>Reps</th><th>Heaviest</th><th>When</th></tr></thead><tbody>${recRows.map(r=>`<tr><td>${r}</td><td>${fmtW(rec[r].w)} ${settings.unit}</td><td>${shortDate(rec[r].t)}</td></tr>`).join('')}</tbody></table>`:''}
<h3 class="sec">Recent sessions</h3><table class="ptable"><thead><tr><th>Date</th><th>Working sets</th></tr></thead><tbody>${chartPts.slice().reverse().slice(0,10).map(p=>`<tr><td>${shortDate(p.t)}</td><td>${esc(p.txt)}${p.flag?' <small>(not counted)</small>':''}</td></tr>`).join('')}</tbody></table>`;
 $('#prog-ex').addEventListener('change',e=>{progEx=e.target.value;renderProgress()});
 chartRO.disconnect();chartRO.observe($('#chart'));drawChart()}
function drawChart(){
 const svg=$('#chart');if(!svg||!chartPts.length||view!=='progress')return;
 const W=svg.clientWidth||320,H=210,P={l:44,r:14,t:16,b:26};
 const val=p=>progMetric==='reps'?p.reps:fromKg(p[progMetric]);
 const vs=chartPts.map(val);let lo=Math.min(...vs),hi=Math.max(...vs);
 if(hi===lo){hi+=1;lo=Math.max(0,lo-1)}const padv=(hi-lo)*.15;lo-=padv;hi+=padv;
 const t0=chartPts[0].t,t1=chartPts[chartPts.length-1].t;
 const X=t=>t1===t0?(P.l+W-P.r)/2:P.l+(t-t0)/(t1-t0)*(W-P.l-P.r);
 const Y=v=>P.t+(1-(v-lo)/(hi-lo))*(H-P.t-P.b);
 const pts=chartPts.map((p,k)=>[X(p.t),Y(vs[k])]);
 svg.setAttribute('viewBox',`0 0 ${W} ${H}`);
 svg.innerHTML=[0,.5,1].map(k=>lo+(hi-lo)*k).map(v=>`<line x1="${P.l}" x2="${W-P.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="currentColor" opacity=".12"/><text x="${P.l-6}" y="${Y(v)+4}" text-anchor="end">${Math.round(v).toLocaleString()}</text>`).join('')+
 `<polyline points="${pts.map(p=>p.join(',')).join(' ')}" fill="none" stroke="#ff4f00" stroke-width="2.5" stroke-linejoin="round"/>`+
 pts.map((p,k)=>`<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="${chartPts[k].flag?'none':'#ff4f00'}" stroke="#ff4f00" stroke-width="1.5"/>`).join('')+
 `<text x="${P.l}" y="${H-8}">${shortDate(t0)}</text>`+(t1!==t0?`<text x="${W-P.r}" y="${H-8}" text-anchor="end">${shortDate(t1)}</text>`:'')}
const chartRO=new ResizeObserver(()=>drawChart());

/* ================= rest timer ================= */
let restEnd=0,restIv=null,restLen=120,actx=null;
function unlock(){try{actx=actx||new(window.AudioContext||window.webkitAudioContext)();actx.resume()}catch(e){}}
function beep(){try{navigator.vibrate?.([200,100,200])}catch(e){}
 if(!actx)return;try{[0,.25].forEach(d=>{const o=actx.createOscillator(),g=actx.createGain();o.frequency.value=880;g.gain.value=.15;o.connect(g).connect(actx.destination);o.start(actx.currentTime+d);o.stop(actx.currentTime+d+.15)})}catch(e){}}
function startRest(sec){restLen=sec||settings.rest;restEnd=Date.now()+restLen*1000;unlock();$('#rest').hidden=false;$('#rest').classList.remove('up');clearInterval(restIv);restIv=setInterval(tick,250);tick()}
function stopRest(){clearInterval(restIv);restEnd=0;$('#rest').hidden=true;$('#rest').classList.remove('up')}
function tick(){if(!restEnd)return;const ms=restEnd-Date.now();
 if(ms<=0){$('#rest-t').textContent='Go';$('#rest-bar').style.width='0%';clearInterval(restIv);if(!$('#rest').classList.contains('up')){beep();$('#rest').classList.add('up')}setTimeout(()=>{if(restEnd&&restEnd<=Date.now())stopRest()},5000);return}
 $('#rest-t').textContent=mmss(ms/1000);$('#rest-bar').style.width=Math.min(100,100*ms/(restLen*1000))+'%'}

/* ================= sheet & toast ================= */
function sheet(h,ctx,keep){const box=$('#sh-box'),y=keep?box.scrollTop:0;box.innerHTML=h;sheetCtx=ctx||null;$('#sheet').hidden=false;box.scrollTop=y}
function closeSheet(){$('#sheet').hidden=true;$('#sh-box').innerHTML='';sheetCtx=null}
let tt;function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('on'),2400)}

/* ================= settings, backup, import ================= */
function openSettings(keep){
 const imported=all('session').filter(s=>s.imported).length;
 sheet(`<h2>Settings</h2>
<p class="lab">Weight unit</p><div class="opt">${optBtns('unit',[['lb','lb'],['kg','kg']],settings.unit)}</div>
<p class="lab">Default rest</p><div class="opt">${optBtns('restLen',[60,90,120,150,180,240].map(s=>[s,mmss(s)]),settings.rest)}</div>
<p class="lab">Default progression</p><div class="opt">${optBtns('prog',[['reps','Reps first'],['weight','Weight first']],settings.prog)}</div>
<p><small>${settings.prog==='weight'?'Weight first: reps stay at the bottom of your range and the weight goes up as soon as every set gets there with reps to spare.':'Reps first: same weight, one more rep each time until every set hits the top of your range — then the weight goes up.'} Change any single exercise from its ••• menu.</small></p>
<p class="lab">Default target RIR</p><div class="opt">${optBtns('trirDef',[0,1,2,3].map(v=>[v,v]),settings.trir)}</div>
<p class="lab">Split day names</p><div class="dn">${Array.from({length:settings.days},(_,k)=>k+1).map(d=>`<label>Day ${d}<input data-f="dname" data-d="${d}" value="${esc(settings.dayNames?.[d]||'')}"></label>`).join('')}</div>
<p class="lab">Remind me to rotate an exercise after</p><div class="opt">${optBtns('rotW',[6,8,10,12].map(v=>[v,v+' weeks']),settings.rotateWeeks)}</div>
<p class="lab">Mesocycle</p><div class="opt"><button data-act="mesoOpen">${docs.meso&&!docs.meso.ended?'View or edit the plan':'Plan a mesocycle'}</button></div>
<p class="lab">Your data</p>
<p><small>Everything is saved on this phone as you go. ${settings.lastBackup?'Last backup: '+dateStr(settings.lastBackup)+'.':'No backup yet.'} ${persisted?'Storage is protected from automatic clean-up.':''}</small></p>
<div class="opt"><button class="pri" data-act="backup">Back up now</button><button data-act="openFile">Import or restore a file</button><button data-act="csv">Export CSV</button>${imported?`<button data-act="rmImports">Remove ${imported} imported</button>`:''}</div>
<p><small>Backups are a file you can save to iCloud Drive or Files. Import takes a Lift log backup, a file Claude made from your notes, or a CSV export from apps like Strong or Hevy.</small></p>
<p class="lab">Danger zone</p><div class="opt"><button data-act="erase">Erase everything</button></div>
<p><small>Lift log ${VERSION}. RIR = reps in reserve: how many more clean reps you could have done.</small></p>
<div class="row-btns"><button class="pri" data-act="close">Done</button></div>`,{t:'settings'},keep)}
function setSettings(p){
 settings={...settings,...p};save('settings',{kind:'settings',...settings});
 if(active&&('prog' in p||'trir' in p||'unit' in p)){active.exercises.forEach(e=>applySugg(e));touch()}
 if(view==='workout')renderWorkout();else show(view)}
async function shareFile(name,text,type){
 const file=new File([text],name,{type});
 try{if(navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file],title:name});return true}}
 catch(e){if(e&&e.name==='AbortError')return false}
 const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=name;document.body.appendChild(a);a.click();
 setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},2000);return true}
const stamp=()=>new Date().toLocaleDateString('en-CA');
async function backup(){
 await flushActive();
 const data={app:'lift-log',format:2,version:VERSION,exported:Date.now(),docs:Object.values(docs).filter(d=>d.id!=='active')};
 if(await shareFile(`lift-log-backup-${stamp()}.json`,JSON.stringify(data),'application/json')){settings.lastBackup=Date.now();save('settings',{kind:'settings',...settings});toast('Backup saved');if(!active&&view==='workout')renderWorkout()}}
function csv(){
 const q=v=>/[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v;
 const rows=[['date','workout','exercise','set','warmup','weight_'+settings.unit,'reps','rir','set_note','exercise_note','workout_note']];
 sessions().slice().reverse().forEach(s=>s.exercises.forEach(e=>{let n=0;e.sets.forEach(x=>{if(!x.warm)n++;
  rows.push([new Date(s.start).toLocaleDateString('en-CA'),s.name,nameOf(e),x.warm?'W':String(n),x.warm?'yes':'no',fmtW(x.w),String(x.r),rirTxt(x.rir),tagLine(x),tagLine(e),tagLine(s)])})}));
 return rows.map(r=>r.map(c=>q(String(c??''))).join(',')).join('\n')}
function parseCSV(t){
 const first=t.split(/\r?\n/)[0]||'',cnt=c=>first.split(c).length,d=cnt(';')>cnt(',')?';':(cnt('\t')>cnt(',')?'\t':',');
 const rows=[];let row=[],f='',q=false;
 for(let i=0;i<t.length;i++){const c=t[i];
  if(q){if(c==='"'){if(t[i+1]==='"'){f+='"';i++}else q=false}else f+=c}
  else if(c==='"')q=true;else if(c===d){row.push(f);f=''}
  else if(c==='\n'||c==='\r'){if(c==='\r'&&t[i+1]==='\n')i++;row.push(f);rows.push(row);row=[];f=''}else f+=c}
 if(f||row.length){row.push(f);rows.push(row)}
 return rows.filter(r=>r.some(x=>x.trim()))}
function parseDate(s){
 s=String(s||'').trim();if(!s)return null;
 const m=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
 if(m)return new Date(+m[1],m[2]-1,+m[3],m[4]?+m[4]:12,m[5]?+m[5]:0).getTime();
 const t=Date.parse(s.replace(/,/g,''));return isNaN(t)?null:t}
// Exports from apps like Strong or Hevy, or Lift log's own CSV.
function fromTable(text){
 const rows=parseCSV(text);if(rows.length<2)return null;
 const h=rows[0].map(x=>x.trim().toLowerCase());
 const find=(...re)=>{for(const r of re){const k=h.findIndex(x=>r.test(x));if(k>=0)return k}return-1};
 const iE=find(/^exercise$/,/exercise[ _]?(name|title)/,/exercise/),iR=find(/^reps$/,/reps/);
 if(iE<0||iR<0)return null;
 const iD=find(/^date$/,/start[ _]?time/,/date/),iN=find(/workout[ _]name/,/^title$/,/^workout$/,/routine/),iW=find(/^weight/,/weight/),
  iRir=find(/^rir$/),iRpe=find(/rpe/),iT=find(/set[ _]type/,/^warm/),iO=find(/set[ _]order/),iSN=find(/^set_note$/,/^notes$/),iEN=find(/^exercise_note$/,/exercise[ _]notes/),iWN=find(/^workout_note$/,/workout[ _]notes/,/^description$/);
 let unit=settings.unit;if(iW>=0){if(/kg/.test(h[iW]))unit='kg';else if(/lb/.test(h[iW]))unit='lb'}
 const out=[],byKey=new Map();
 rows.slice(1).forEach(r=>{
  const reps=parseInt(r[iR],10);if(!(reps>0))return;
  const ds=iD>=0?r[iD]:'',nm=iN>=0?r[iN]:'',key=ds+'|'+nm;
  let w=byKey.get(key);if(!w){w={start:parseDate(ds),name:nm.trim()||null,note:iWN>=0?(r[iWN]||'').trim():'',x:[]};byKey.set(key,w);out.push(w)}
  const en=String(r[iE]).trim();let x=w.x.find(y=>y.e===en);if(!x){x={e:en,note:iEN>=0?(r[iEN]||'').trim():'',s:[]};w.x.push(x)}
  const wt=iW>=0?parseFloat(String(r[iW]).replace(',','.'))||0:0;
  let rir=iRir>=0&&String(r[iRir]).trim()!==''?parseInt(r[iRir],10):null;
  if(rir==null&&iRpe>=0&&String(r[iRpe]).trim()!==''){const p=parseFloat(r[iRpe]);if(!isNaN(p))rir=Math.max(0,Math.round(10-p))}
  const tv=iT>=0?String(r[iT]).trim():'',ov=iO>=0?String(r[iO]).trim():'';
  const warm=/^(w|warm.*|warmup|yes|true)$/i.test(tv)||/^w$/i.test(ov);
  x.s.push({w:unit==='lb'?wt*LB:wt,r:reps,rir:rir==null||isNaN(rir)?null:Math.min(6,rir),warm,note:iSN>=0?(r[iSN]||'').trim():'',tags:[],skip:false})});
 return out.length?out:null}
function openFile(){const f=$('#file');f.value='';f.click()}
async function onFile(file){
 const text=await file.text();let data=null;
 try{data=JSON.parse(text)}catch(e){}
 if(data&&data.app==='lift-log'&&Array.isArray(data.docs)){
  const list=data.docs.filter(d=>d&&d.id&&d.kind&&d.id!=='active');
  const n=k=>list.filter(d=>d.kind===k).length;
  const st=list.filter(d=>d.kind==='session').map(d=>d.start).filter(Boolean);
  pending={type:'backup',list};
  sheet(`<h2>${data.source==='claude-import'?'Import from Claude':'Restore backup'}</h2>
<p><b>${n('session')} workouts</b>${st.length?` from ${dateStr(Math.min(...st))} to ${dateStr(Math.max(...st))}`:''}, ${n('routine')} routines, ${n('exercise')} custom exercises.</p>
<p><small><b>Add to my log</b> keeps everything you have and adds these (items with the same ID are replaced). <b>Replace everything</b> wipes this phone’s log first.</small></p>
<div class="row-btns"><button class="pri" data-act="mergeIn">Add to my log</button><button data-act="replaceIn">Replace everything</button></div>
<div class="row-btns" style="margin-top:8px"><button data-act="close">Cancel</button></div>`,{t:'import'});return}
 const ws=fromTable(text);
 if(ws){previewTable(ws);return}
 sheet(`<h2>Can’t read that file</h2><p>Lift log reads its own backups, files Claude makes from your notes, and CSV exports from workout apps. For free-form notes, send them to Claude and import the file you get back.</p><div class="row-btns"><button class="pri" data-act="close">OK</button></div>`)}
function previewTable(ws){
 ws=ws.filter(w=>w.x.length);let last=null;ws.forEach(w=>{if(w.start==null){w.undated=true;w.start=last??Date.now()}last=w.start});
 const unknown=[...new Set(ws.flatMap(w=>w.x.map(x=>x.e)))].filter(n=>!exByName(n));
 const sets=ws.reduce((a,w)=>a+w.x.reduce((b,x)=>b+x.s.filter(s=>!s.warm).length,0),0),ts=ws.map(w=>w.start);
 pending={type:'table',ws,unknown};
 sheet(`<h2>Import CSV</h2><p><b>${ws.length} workouts · ${sets.toLocaleString()} working sets</b><br><small>${dateStr(Math.min(...ts))} to ${dateStr(Math.max(...ts))}${ws.some(w=>w.undated)?' · some rows had no date':''}</small></p>
${unknown.length?`<p><small>${unknown.length} exercises will be added to your list under “Other” — change it later from the exercise’s ••• menu: ${esc(unknown.slice(0,12).join(', '))}${unknown.length>12?'…':''}</small></p>`:''}
<p class="lab">Most recent, to check the numbers (${settings.unit})</p><ul class="prs">${ws.slice().sort((a,b)=>b.start-a.start).slice(0,2).map(w=>`<li><b>${esc(w.name||'Workout')}</b> · ${dateStr(w.start)}<br><small>${w.x.slice(0,4).map(x=>esc(x.e)+' '+esc(x.s.filter(s=>!s.warm).map(setTxt).join(', '))).join(' · ')}</small></li>`).join('')}</ul>
<div class="row-btns"><button class="pri" data-act="tableIn">Import ${ws.length} workouts</button><button data-act="close">Cancel</button></div>`,{t:'import'})}
async function importTable(){
 const{ws,unknown}=pending,batch=uid('i_'),list=[];
 unknown.forEach(n=>{if(!exByName(n)){const id=uid('x_');const o={kind:'exercise',id,name:n,muscle:'Other',type:'c'};docs[id]=o;list.push(o)}});
 ws.forEach(w=>{list.push({kind:'session',id:uid('s_'),name:w.name||'Workout',start:w.start,end:w.start,note:w.note||'',tags:[],skip:false,imported:batch,
  exercises:w.x.map(x=>{const ex=exByName(x.e);return{exId:ex?.id||'x_'+norm(x.e),name:ex?.name||x.e,range:ex?.type==='i'?[10,15]:[6,10],mode:null,trir:null,note:x.note||'',tags:[],skip:false,deload:false,ss:null,sets:x.s}})})});
 await bulkPut(list);pending=null;closeSheet();toast(`Imported ${ws.length} workouts`);show(view)}
async function importBackup(replace){
 const list=pending.list;
 if(replace){await chain;await store.clear();const keepActive=docs.active;docs={};if(keepActive)docs.active=keepActive}
 await bulkPut(list);
 if(docs.settings)settings={...settings,...docs.settings};
 if(active)touch();pending=null;closeSheet();toast(replace?'Log replaced from backup':'Added to your log');renderWorkout();show(view)}

async function loadDocs(data,onlyNew){
 if(data?.app!=='lift-log'||!Array.isArray(data.docs))return 0;
 const list=data.docs.filter(d=>d&&d.id&&d.kind&&d.id!=='active'&&!(onlyNew&&docs[d.id]));
 await bulkPut(list);
 if(docs.settings)settings={...settings,...docs.settings,dayNames:{...settings.dayNames,...(docs.settings.dayNames||{})}};
 return list.filter(d=>d.kind==='session').length}
async function seed(){ // test copy only: the public site never ships plain history
 try{const r=await fetch('seed.json',{cache:'no-store'});if(!r.ok)return;const n=await loadDocs(await r.json());
  if(n)setTimeout(()=>toast(`Loaded ${n} workouts from your notes`),600)}catch(e){}}
/* imported history ships encrypted (seed.enc: 12-byte IV + AES-GCM ciphertext); the 43-character key is pasted once */
async function unlockHistory(code){
 const k=(code||'').trim().replace(/\s+/g,'');
 if(!/^[A-Za-z0-9_-]{43}$/.test(k)){toast('That code doesn’t look right — it’s 43 letters and numbers');return}
 let buf;try{const r=await fetch('seed.enc',{cache:'no-store'});if(!r.ok)throw 0;buf=new Uint8Array(await r.arrayBuffer())}catch(e){toast('Couldn’t download your history — check your connection');return}
 let data;try{
  const raw=Uint8Array.from(atob(k.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
  const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:buf.slice(0,12)},key,buf.slice(12));
  data=JSON.parse(new TextDecoder().decode(plain))}catch(e){toast('That code didn’t unlock it — check it and try again');return}
 const had=sessions().length,n=await loadDocs(data,had>0);
 toast(had?`Added ${n} workouts from your notes`:`Loaded ${n} workouts from your notes`);renderWorkout()}
/* ================= navigation ================= */
function show(v){view=v;
 ['workout','history','progress'].forEach(k=>{$('#v-'+k).hidden=k!==v;document.querySelector(`nav [data-tab="${k}"]`).setAttribute('aria-current',String(k===v))});
 if(v==='workout')renderWorkout();if(v==='history')renderHistory();if(v==='progress')renderProgress()}

/* ================= events ================= */
function onField(e){const t=e.target,f=t.dataset.f;if(!f)return;
 if(t.id==='pk-q')return;
 if(sheetCtx&&t.closest('#sh-box')){
  const c=sheetCtx;
  if(c.t==='ex'){active.exercises[c.i].note=t.value;touch()}
  else if(c.t==='set'){active.exercises[c.i].sets[c.j].note=t.value;touch()}
  else if(c.t==='meso'){if(f==='mname')draft.name=t.value;else if(f==='mstart'&&e.type==='change'){const[y,m,d]=t.value.split('-').map(Number);if(y)draft.start=new Date(y,m-1,d).getTime()}}
  else if(c.t==='settings'&&f==='dname'){if(e.type==='change'){settings.dayNames={...settings.dayNames,[t.dataset.d]:t.value.trim()};save('settings',{kind:'settings',...settings})}}
  else if(c.t==='wk'){
   if(f==='wname')active.name=t.value;else if(f==='wnote')active.note=t.value;
   else if(f==='wdate'&&e.type==='change'){const v=new Date(t.value).getTime();if(!isNaN(v)){active.start=v;if(!active.editing)active.began=Date.now()}}
   touch()}
  return}
 const c=t.closest('.card[data-i]');if(!c||!active)return;const ex=active.exercises[+c.dataset.i];
 const r=t.closest('.set');if(!r)return;const st=ex.sets[+r.dataset.j];
 if(f==='w'){const v=parseFloat(t.value.replace(',','.'));st.w=isNaN(v)?null:toKg(v);
  c.querySelectorAll('.set').forEach(row=>{const s2=ex.sets[+row.dataset.j];if(+row.dataset.j>+r.dataset.j&&s2.sw==null&&s2.warm===st.warm)row.querySelector('[data-f=w]').placeholder=st.w==null?'':fmtW(st.w)});
  const pl=c.querySelector('.plates');if(pl)pl.textContent=platesLine(ex)}
 else if(f==='r'){const v=parseInt(t.value,10);st.r=isNaN(v)?null:v}
 else if(f==='rir'){st.rir=t.value===''?null:+t.value}
 touch()}
document.addEventListener('input',onField);document.addEventListener('change',onField);
document.addEventListener('input',e=>{if(e.target.id==='pk-q')drawPk()});
$('#file').addEventListener('change',e=>{const f=e.target.files[0];if(f)onFile(f)});

document.addEventListener('click',e=>{
 const t=e.target.closest('[data-act],[data-tab],[data-ex],[data-m]');if(!t)return;
 if(t.dataset.tab)return show(t.dataset.tab);
 if(t.dataset.ex)return pickEx(t.dataset.ex);
 if(t.dataset.m){pkM=t.dataset.m;document.querySelectorAll('#pk-m .chip').forEach(c=>c.classList.toggle('on',c===t));return drawPk()}
 const a=t.dataset.act,id=t.dataset.id,v=t.dataset.v;
 const c=t.closest('.card[data-i]');let i=c?+c.dataset.i:-1;
 if(i<0&&sheetCtx&&'i' in sheetCtx)i=sheetCtx.i;
 const ex=active&&i>=0?active.exercises[i]:null;
 const r=t.closest('.set');const j=r?+r.dataset.j:(sheetCtx?.j??-1);
 const st=ex&&j>=0?ex.sets[j]:null;
 const reEx=()=>{replaceCard(i);openExSheet(i,true);touch()};
 switch(a){
  case 'close':if(sheetCtx?.t==='pick'&&/plan/.test(pk.mode)){openMeso();break}closeSheet();break;
  case 'settings':openSettings();break;
  case 'unit':setSettings({unit:v});openSettings(true);break;
  case 'restLen':setSettings({rest:+v});openSettings(true);break;
  case 'prog':setSettings({prog:v});openSettings(true);break;
  case 'trirDef':setSettings({trir:+v});openSettings(true);break;
  case 'backup':backup();break;
  case 'openFile':openFile();break;
  case 'csv':shareFile(`lift-log-${stamp()}.csv`,csv(),'text/csv');break;
  case 'mergeIn':importBackup(false);break;
  case 'replaceIn':sheet(`<h2>Replace everything?</h2><p>Your current log on this phone is wiped and replaced by the file. This can’t be undone.</p><div class="row-btns"><button class="danger" data-act="yesReplace">Replace</button><button data-act="close">Cancel</button></div>`,{t:'import'});break;
  case 'yesReplace':importBackup(true);break;
  case 'tableIn':importTable();break;
  case 'rmImports':sheet(`<h2>Remove imported workouts?</h2><p>All ${all('session').filter(s=>s.imported).length} imported workouts go. Workouts you logged here stay.</p><div class="row-btns"><button class="danger" data-act="yesRmImports">Remove</button><button data-act="close">Cancel</button></div>`);break;
  case 'yesRmImports':bulkDel(all('session').filter(s=>s.imported).map(s=>s.id)).then(()=>{closeSheet();toast('Imported workouts removed');show(view)});break;
  case 'erase':sheet(`<h2>Erase everything?</h2><p>Every workout, routine and setting on this phone is deleted. Back up first if you might want it back.</p><div class="row-btns"><button class="danger" data-act="yesErase">Erase</button><button data-act="close">Cancel</button></div>`);break;
  case 'yesErase':chain.then(()=>store.clear()).then(()=>{docs={};active=null;stopRest();closeSheet();toast('Erased');show('workout')});break;
  case 'startEmpty':if(newActive('Workout · '+dayName(),[]))openPicker('add');break;
  case 'startR':{const rt=docs[id];if(rt)newActive(rt.name,rt.exercises);break}
  case 'repeat':{const s=docs[id];if(s)newActive(s.name,s.exercises.map(x=>({exId:x.exId,name:x.name,range:x.range,mode:x.mode,trir:x.trir,ss:x.ss,n:x.sets.filter(y=>!y.warm).length||3})));break}
  case 'edit':editSession(id);break;
  case 'delR':sheet(`<h2>Delete routine?</h2><p>“${esc(docs[id]?.name)}” will be removed. Your workout history stays.</p><div class="row-btns"><button class="danger" data-act="yesDelR" data-id="${esc(id)}">Delete</button><button data-act="close">Cancel</button></div>`);break;
  case 'yesDelR':save(id,null);closeSheet();renderWorkout();break;
  case 'delS':sheet(`<h2>Delete this workout?</h2><p>${esc(docs[id]?.name)} on ${docs[id]?dateStr(docs[id].start):''} will be gone for good.</p><div class="row-btns"><button class="danger" data-act="yesDelS" data-id="${esc(id)}">Delete</button><button data-act="close">Cancel</button></div>`);break;
  case 'yesDelS':save(id,null);closeSheet();renderHistory();break;
  case 'toRoutine':toRoutine(id);break;
  case 'goDay':document.getElementById('h-'+id)?.scrollIntoView({behavior:'smooth',block:'start'});break;
  case 'calPrev':calMonth=new Date(calMonth.getFullYear(),calMonth.getMonth()-1,1);renderHistory();break;
  case 'calNext':calMonth=new Date(calMonth.getFullYear(),calMonth.getMonth()+1,1);renderHistory();break;
  case 'metric':progMetric=id;renderProgress();break;
  case 'pick':openPicker('add');break;
  case 'create':{const nm=$('#pk-q').value.trim();if(!nm)break;const x={kind:'exercise',id:uid('x_'),name:nm,muscle:$('#pk-mus').value,type:$('#pk-type').value};save(x.id,x);pickEx(x.id);break}
  case 'finish':flushActive();finish();break;
  case 'discard':sheet(`<h2>${active.editing?'Cancel this edit?':'Discard workout?'}</h2><p>${active.editing?'The saved workout stays as it was.':'Nothing from this session will be saved.'}</p><div class="row-btns"><button class="danger" data-act="yesDiscard">${active.editing?'Cancel edit':'Discard'}</button><button data-act="close">Keep going</button></div>`);break;
  case 'yesDiscard':endActive();closeSheet();break;
  case 'wkSheet':openWkSheet();break;
  case 'wDay':active.day=+v||null;touch();openWkSheet(true);break;
  case 'startDay':startDay(+id);break;
  case 'tryPlan':{const d=+id,p=mesoState()?.m?.plan?.[d];if(p?.length)newActive(dayLbl(d),p,d);break}
  case 'pasteKey':navigator.clipboard?.readText?.().then(t=>{$('#seedKey').value=t.trim()}).catch(()=>toast('Long-press the box and tap Paste'));break;
  case 'loadKey':unlockHistory($('#seedKey')?.value);break;
  case 'rotW':setSettings({rotateWeeks:+v});openSettings(true);break;
  case 'mesoOpen':draft=null;draftDay=nextDay();openMeso();break;
  case 'mWeeks':draft.weeks=+v;draft.rir=rirRamp(draft.weeks-(draft.deload?1:0));openMeso(true);break;
  case 'mDeload':draft.deload=!draft.deload;draft.rir=rirRamp(draft.weeks-(draft.deload?1:0));openMeso(true);break;
  case 'mDay':draftDay=+v;openMeso();break;
  case 'mRange':{const x=draft.plan[draftDay][+v],r=x.range||[8,12],k=PRESETS.findIndex(p=>p[0]===r[0]&&p[1]===r[1]);x.range=[...PRESETS[(k+1)%PRESETS.length]];openMeso(true);break}
  case 'mN':{const x=draft.plan[draftDay][+v];x.n=Math.max(1,Math.min(8,x.n+(+id)));openMeso(true);break}
  case 'mMove':{const l=draft.plan[draftDay],k=+v;if(k>0)[l[k-1],l[k]]=[l[k],l[k-1]];openMeso(true);break}
  case 'mDel':{const l=draft.plan[draftDay];l.splice(+v,1);cleanPairs(l);openMeso(true);break}
  case 'mPair':{const l=draft.plan[draftDay],x=l[+v];if(x.ss)x.ss=null;else if(l[+v+1]){const g=l[+v+1].ss||uid('g');x.ss=g;l[+v+1].ss=g}cleanPairs(l);openMeso(true);break}
  case 'mAdd':openPicker('plan',-1);break;
  case 'mSwap':openPicker('planSwap',+v);break;
  case 'mSave':saveMeso();break;
  case 'mClose':draft=null;closeSheet();break;
  case 'mEnd':sheet(`<h2>End this mesocycle?</h2><p>It moves to your past blocks. Workouts stay as they are.</p><div class="row-btns"><button class="danger" data-act="yesMEnd">End it</button><button data-act="close">Cancel</button></div>`);break;
  case 'yesMEnd':{const m=docs.meso;save('mesoArchive_'+m.start,{...m,kind:'mesoArchive',ended:Date.now()});save('meso',null);draft=null;closeSheet();renderWorkout();break}
  case 'wtag':active.tags=toggle(active.tags||[],v);touch();openWkSheet(true);break;
  case 'wSkip':active.skip=!active.skip;touch();openWkSheet(true);break;
  case 'closeWk':closeSheet();renderWorkout();break;
  // exercise card quick chips
  case 'range':{const k=PRESETS.findIndex(p=>p[0]===ex.range[0]&&p[1]===ex.range[1]);ex.range=[...PRESETS[(k+1)%PRESETS.length]];setExSet(ex.exId,{range:ex.range});applySugg(ex);replaceCard(i);touch();break}
  case 'mode':ex.mode=modeOf(ex)==='weight'?'reps':'weight';setExSet(ex.exId,{mode:ex.mode});applySugg(ex);replaceCard(i);touch();break;
  case 'trir':ex.trir=(trirOf(ex)+1)%4;setExSet(ex.exId,{trir:ex.trir});applySugg(ex);replaceCard(i);touch();break;
  case 'addSet':{const l=ex.sets.filter(s=>!s.warm).pop()||ex.sets[ex.sets.length-1];ex.sets.push(newSet({sw:l?(l.w??l.sw):null,sr:l?(l.r??l.sr):ex.range[0]}));replaceCard(i);touch();break}
  case 'rmSet':{const k=ex.sets.map(s=>s.done).lastIndexOf(false);if(ex.sets.length>1&&k>=0){ex.sets.splice(k,1);replaceCard(i);touch()}else toast('Untick a set first, or delete it from its menu');break}
  // exercise sheet
  case 'exSheet':openExSheet(i);break;
  case 'closeEx':closeSheet();replaceCard(i);break;
  case 'etag':ex.tags=toggle(ex.tags||[],v);reEx();break;
  case 'eskip':ex.skip=!ex.skip;reEx();break;
  case 'deload':ex.deload=!ex.deload;applySugg(ex);reEx();break;
  case 'eRange':ex.range=v.split('-').map(Number);setExSet(ex.exId,{range:ex.range});applySugg(ex);reEx();break;
  case 'eMode':ex.mode=v;setExSet(ex.exId,{mode:v});applySugg(ex);reEx();break;
  case 'eTrir':ex.trir=+v;setExSet(ex.exId,{trir:+v});applySugg(ex);reEx();break;
  case 'eStep':setExSet(ex.exId,{stepKg:toKg(+v)});applySugg(ex);reEx();break;
  case 'eMus':save(ex.exId,{...docs[ex.exId],muscle:v});reEx();break;
  case 'eRest':setExSet(ex.exId,{rest:+v||null});reEx();break;
  case 'ePlates':setExSet(ex.exId,{plates:!platesOn(ex.exId)});reEx();break;
  case 'eBar':setExSet(ex.exId,{barKg:toKg(+v)});reEx();break;
  case 'warmups':if(addWarmups(ex)){closeSheet();replaceCard(i);touch();toast('Warm-up sets added')}break;
  case 'ss':{const nx=active.exercises[i+1];const g=ex.ss||nx.ss||uid('g');ex.ss=g;nx.ss=g;closeSheet();renderWorkout();touch();break}
  case 'unss':{const g=ex.ss;ex.ss=null;const left=active.exercises.filter(x=>x.ss===g);if(left.length===1)left[0].ss=null;closeSheet();renderWorkout();touch();break}
  case 'swap':openPicker('swap',i);break;
  case 'pkKeep':pk.keep=v==='1';document.querySelectorAll('#pk-keep button').forEach(b=>b.classList.toggle('on',b===t));break;
  case 'exUp':case 'exDown':{const k=a==='exUp'?i-1:i+1;if(k<0||k>=active.exercises.length)break;const l=active.exercises;[l[i],l[k]]=[l[k],l[i]];
   renderWorkout();touch();openExSheet(k,true);document.querySelector(`.card[data-i="${k}"]`)?.scrollIntoView({block:'center'});break}
  case 'rmEx':if(ex.sets.some(s=>s.done)){sheet(`<h2>Remove ${esc(nameOf(ex))}?</h2><p>Its ticked sets go too.</p><div class="row-btns"><button class="danger" data-act="yesRmEx">Remove</button><button data-act="close">Cancel</button></div>`,{t:'ex',i});break}
   active.exercises.splice(i,1);closeSheet();renderWorkout();touch();break;
  case 'yesRmEx':active.exercises.splice(i,1);closeSheet();renderWorkout();touch();break;
  // set sheet
  case 'setSheet':openSetSheet(i,j);break;
  case 'sWarm':st.warm=!st.warm;applySugg(ex);replaceCard(i);openSetSheet(i,j,true);touch();break;
  case 'sSkip':st.skip=!st.skip;replaceCard(i);openSetSheet(i,j,true);touch();break;
  case 'stag':st.tags=toggle(st.tags||[],v);replaceCard(i);openSetSheet(i,j,true);touch();break;
  case 'closeSet':closeSheet();replaceCard(i);break;
  case 'sDel':if(ex.sets.length<2){toast('An exercise needs at least one set');break}ex.sets.splice(j,1);closeSheet();replaceCard(i);touch();break;
  case 'done':{st.done=!st.done;
   if(st.done){const before=ex.sets.slice(0,j).filter(s=>s.warm===st.warm&&s.w!=null).pop();
    if(st.w==null)st.w=st.sw??before?.w??null;if(st.r==null)st.r=st.sr??before?.r??null;
    if(st.w==null){st.done=false;toast('Enter a weight (0 for bodyweight)');break}
    if(st.r==null){st.done=false;toast('Enter reps first');break}
    if(!st.warm&&!active.editing){adjustAfter(ex,j);const nx=ssNext(i);if(nx>=0)toast('Superset — next: '+nameOf(active.exercises[nx]));else startRest(restFor(ex.exId))}}
   replaceCard(i);touch();break}
  case 'rest-':restEnd-=15000;tick();break;
  case 'rest+':if(restEnd<Date.now()){restEnd=Date.now();$('#rest').classList.remove('up');clearInterval(restIv);restIv=setInterval(tick,250)}restEnd+=15000;restLen=Math.max(restLen,(restEnd-Date.now())/1000);tick();break;
  case 'restSkip':stopRest();break;
 }
});
setInterval(updElapsed,1000);

/* ================= service worker & updates ================= */
let swOK=false;try{swOK='serviceWorker' in navigator&&location.protocol==='https:'&&window.top===window}catch(e){}
if(swOK){
 navigator.serviceWorker.register('sw.js').then(reg=>{
  const ask=w=>{const b=$('#upd');b.hidden=false;b.onclick=async()=>{b.disabled=true;await flushActive();w.postMessage('skip')}};
  if(reg.waiting&&navigator.serviceWorker.controller)ask(reg.waiting);
  reg.addEventListener('updatefound',()=>{const w=reg.installing;w&&w.addEventListener('statechange',()=>{if(w.state==='installed'&&navigator.serviceWorker.controller)ask(w)})});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)reg.update().catch(()=>{})});
 }).catch(()=>{});
 let reloaded=false;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!reloaded){reloaded=true;location.reload()}});
}

/* ================= boot ================= */
(async()=>{
 try{await IDB.open()}catch(e){store=LS;toast('Using fallback storage')}
 try{(await store.all()).forEach(d=>{docs[d.id]=d})}catch(e){toast('Couldn’t read saved data')}
 if(docs.settings)settings={...settings,...docs.settings,dayNames:{...settings.dayNames,...(docs.settings.dayNames||{})}};
 if(!Object.keys(docs).length)await seed();
 if(docs.active&&docs.active.exercises){active=clone(docs.active);delete active.kind;delete active.id}
 try{persisted=await navigator.storage?.persisted?.()||await navigator.storage?.persist?.()||false}catch(e){}
 show('workout');
})();
}
