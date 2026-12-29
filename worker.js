import { DurableObject } from 'cloudflare:workers';
import { scryptSync, randomBytes } from 'node:crypto';
import game from './index.html';
import { OWNED, fresh, event } from './auth.js';
import admin from './admin.html';

const PTS=['sp','str','vit','mag','ten','dex','luk','cdm'],pts=s=>PTS.reduce((t,k)=>t+(+s[k]||0),0),excess=s=>Math.max(0,pts(s)-6*(s.lv-1));
const SP=[500,3000,10000,30000,181500,721500,...[100,200,500,700,900,1500,1800,2000].map(L=>(2*L+5)*300)],AP=[400,2500,9000,28000,163350,649350,...SP.slice(6).map(v=>Math.round(v*.9))];
const price=id=>(id[0]==='s'?SP:AP)[+String(id).slice(1)-1]||0;
const FIELD={lv:[1,67000]};for(const k of['gold','gem','sp','str','vit','mag','ten','dex','luk','cdm'])FIELD[k]=[0,1e100];FIELD.lv=[1,1e100];
const BASE=['lv','gold','gem','sp'],RANGE={'':250,mage:400},NEED=[1,10,20,30,300,1200,100,200,500,700,900,1500,1800,2000],SPECIAL=['s16','s17','a16','a17'];
const banned=u=>!!u.banned&&(!u.until||Date.now()<u.until),rank=id=>/17$/.test(id)?2:/16$/.test(id)?1:0;
const worn=(u,id)=>SPECIAL.includes(id)&&!(u.grants||[]).includes(id)?'':id||'';
const fail=m=>{throw{m}};
const hash=(p,salt)=>scryptSync(p,salt,32).toString('hex');

const why=e=>/exceeded|limit/i.test(e?.message)?'โควตาฟรีของวันนี้หมด ระบบจะกลับมาตอน 07:00 น.':'เซิร์ฟเวอร์ขัดข้อง: '+String(e?.message).slice(0,120);
export default {
  fetch(req,env){
    const path=new URL(req.url).pathname;
    if(path.startsWith('/api/'))return env.GAME.get(env.GAME.idFromName('main')).fetch(req).catch(e=>Response.json({error:why(e)},{status:503}));
    const page=path==='/'||path==='/index.html'?game:path==='/admin'||path==='/admin.html'?admin:null;
    return page===null?new Response('',{status:404}):new Response(page,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-cache'}});
  }
};

export class Game extends DurableObject {
  constructor(ctx,env){super(ctx,env);this.kv=ctx.storage.kv;this.users=new Map();this.tries=new Map();
    for(const[k,v]of this.kv.list({prefix:'u:'}))this.users.set(k.slice(2),v)}
  put(n,u){this.users.set(n,u);this.kv.put('u:'+n,u)}
  // Anti-cheat: แบน 3 วัน (ยกเว้นแอดมินและ whitelist)
  cheat(name,reason){const u=this.users.get(name);if(!u||u.admin||u.white)return false;
    u.banned=true;u.until=Date.now()+3*864e5;u.reason=reason;this.put(name,u);this.kick(name,4002,'ถูกแบน 3 วัน: '+reason);return true}
  strike(name,key,limit,reason){const now=Date.now(),k=name+key,a=(this.strikes||=new Map()).get(k)?.filter(t=>now-t<30000)||[];a.push(now);this.strikes.set(k,a);const w=this.users.get(name);if(w&&!w.admin&&!w.white&&a.length>1){w.sus=(w.sus||0)+1;this.put(name,w)}return a.length>=limit&&this.cheat(name,reason)}
  strip(u,ids){for(const item of ids)if(u.save?.own?.includes(item)){u.save.own=u.save.own.filter(i=>i!==item);if(u.save.sw===item)u.save.sw='';if(u.save.am===item)u.save.am='';u.ops.push({rev:++u.rev,field:'item',item,value:false})}u.grants=(u.grants||[]).filter(i=>!ids.includes(i))}
  send(name,o){for(const w of this.ctx.getWebSockets())if(w.readyState===1&&w.deserializeAttachment().name===name)w.send(JSON.stringify(o))}
  sock(name){return this.ctx.getWebSockets().find(w=>w.readyState===1&&w.deserializeAttachment().name===name)}
  // ปาร์ตี้ ท้ารบ ประกาศดันเจี้ยน
  social(ws,a,d){const inv=(this.inv||=new Map());
    if(d.ask){inv.set(d.ask+a.name+'>'+d.to,Date.now());this.send(d.to,{inv:{type:d.ask,from:a.name}});return}
    if(d.acc){const k=d.acc+d.from+'>'+a.name,o=this.sock(d.from);if(!o||Date.now()-(inv.get(k)||0)>60000)return;inv.delete(k);const f=o.deserializeAttachment();
      if(d.acc==='party'){const party=f.party||f.name;o.serializeAttachment({...f,party});ws.serializeAttachment({...a,party})}
      else{o.serializeAttachment({...f,duel:a.name,hp:1,hurt:Date.now()});ws.serializeAttachment({...a,duel:f.name,hp:1,hurt:Date.now()});this.send(f.name,{duel:{op:a.name,side:-1}});this.send(a.name,{duel:{op:f.name,side:1}})}return}
    if(d.leave){if(a.forced&&Date.now()<a.forced&&a.duel)return;if(a.duel){const o=this.sock(a.duel);if(o){o.serializeAttachment({...o.deserializeAttachment(),duel:'',hp:1});this.send(a.duel,{end:a.duel})}}ws.serializeAttachment({...a,party:'',duel:'',hp:1});return}
    if(d.dg>0&&d.dg<1000){const mates=a.party?this.ctx.getWebSockets().map(w=>w.deserializeAttachment()).filter(p=>p.party===a.party).map(p=>p.name):[];
      const m=JSON.stringify({ann:{by:'ดันเจี้ยน',text:(mates.length>1?'ปาร์ตี้ '+mates.join(', '):a.name)+' เคลียร์ได้ '+Math.floor(d.dg)+' wave'}});for(const w of this.ctx.getWebSockets())if(w.readyState===1)w.send(m)}}
  // ดันเจี้ยนร่วมทั้งเซิร์ฟ เกิดทุก 5 นาที
  dg(){const now=Date.now();if(!this.gate||now>this.gate.end){const Z=200*32;this.gate={id:now,end:now+3e5,x:Math.floor(Math.random()*5)*Z+Z/2+Math.round(Math.random()*1600-800),y:Math.floor(Math.random()*4)*Z+Z/2+300}}return{id:this.gate.id,x:this.gate.x,y:this.gate.y}}
  ipBanned(ip){const t=ip&&this.kv.get('ip:'+ip);return t===1||t>Date.now()}
  drop(n){this.kick(n);this.users.delete(n);this.kv.delete('u:'+n)}
  // สมัครเกิน 30 ไอดีใน 5 นาที: แบน IP 3 วัน และลบไอดีจาก IP นั้น (ยกเว้นแอดมิน/dev/whitelist)
  spam(ip,name){if(!ip)return;const now=Date.now(),a=(this.kv.get('reg:'+ip)||[]).filter(r=>now-r[0]<3e5);a.push([now,name]);this.kv.put('reg:'+ip,a);
    if(a.length<=30)return;this.kv.put('ip:'+ip,now+3*864e5);const made=new Set(a.map(r=>r[1]));
    for(const[n,u]of[...this.users])if((u.ip===ip||made.has(n))&&!u.admin&&!u.dev&&!u.white)this.drop(n);
    this.kv.delete('reg:'+ip);fail('สมัครถี่เกินไป เครือข่ายนี้ถูกแบน 3 วัน')}
  // โควตาการเติบโต: สะสมตามเวลาจริง ไม่ใช่ต่อจำนวนครั้งที่เซฟ
  budget(u,n){const p=u.save,now=Date.now(),sec=(now-(u.at||now))/1000,boost=(p.boost?.until>now?p.boost.x:1)*(n.sw==='s15'&&n.am==='a15'?10:1);
    const caps={lv:[(300+p.lv*.05)*boost,(2+p.lv*.001)*boost],gold:[2e6+p.lv*5000,2e4+p.lv*100],gem:[200,.5]};
    // ของใหม่และการตีบวกนับเป็นเงินที่ต้องหามาได้
    let spent=(Array.isArray(n.own)?n.own:[]).filter(x=>!(p.own||[]).includes(x)&&!(u.grants||[]).includes(x)).reduce((t,x)=>t+price(x),0);
    for(const[k,c]of[['wp',60],['ar',50]])for(let l=(+p[k]||0)+1;l<=Math.min(15,+n[k]||0);l++)spent+=l*l*c;
    const use={lv:n.lv-p.lv,gold:n.gold-p.gold+spent,gem:n.gem-p.gem},left={};
    for(const k in caps){const[cap,rate]=caps[k];left[k]=Math.min(cap,(u.bud?.[k]??cap)+rate*sec)-Math.max(0,use[k]||0)}
    return{left,now}}
  audit(name,u,n){if(u.admin||u.white||u.save)return false;
    u.base=0;const why=n.lv!==1||n.gold>50||n.gem>0||pts(n)>0||n.own?.length?'เซฟแรกไม่ใช่ตัวละครใหม่':'';
    return !!why&&this.cheat(name,why)&&why}
  friends(name){const u=this.users.get(name);if(!u)return;this.send(name,{friends:(u.friends||[]).filter(n=>this.users.has(n)).map(n=>[n,!!this.sock(n)]),reqs:u.reqs||[]})}
  chat(ws,a,d){const now=Date.now(),me=this.users.get(a.name);
    if(d.fx){if(now-(a.fxt||0)<300)return;ws.serializeAttachment({...a,fxt:now});for(const w of this.ctx.getWebSockets()){const p=w.deserializeAttachment();if(w!==ws&&w.readyState===1&&Math.hypot(p.x-a.x,p.y-a.y)<900)w.send(JSON.stringify({fx:{n:a.name,a:String(d.fx).slice(0,6),g:+d.g||0}}))}return}
    if(d.say!==undefined){const text=String(d.say).trim().slice(0,120);if(!text||now-(a.said||0)<1000)return;ws.serializeAttachment({...a,said:now});
      const m={msg:{from:a.name,text,to:d.to||'',pm:!!d.to}};if(d.to){if(!(me.friends||[]).includes(d.to))return;this.send(d.to,m);this.send(a.name,m)}else for(const w of this.ctx.getWebSockets())if(w.readyState===1)w.send(JSON.stringify(m));return}
    if(d.report){if(!this.users.has(d.report)||now-(me.repAt||0)<60000)return;me.repAt=now;this.put(a.name,me);this.kv.put('rep:'+now,{from:a.name,to:d.report,why:String(d.why||'').slice(0,120)});return}
    const o=this.users.get(d.to),add=(l,n)=>[...new Set([...(l||[]),n])].slice(-100),del=(l,n)=>(l||[]).filter(x=>x!==n);
    if(o&&d.to!==a.name){if(d.fr==='add')o.reqs=add(o.reqs,a.name);
      if(d.fr==='acc'&&(me.reqs||[]).includes(d.to)){me.friends=add(me.friends,d.to);o.friends=add(o.friends,a.name);me.reqs=del(me.reqs,d.to)}
      if(d.fr==='del'){me.friends=del(me.friends,d.to);o.friends=del(o.friends,a.name)}
      this.put(d.to,o);this.put(a.name,me);this.friends(d.to)}
    this.friends(a.name)}
  devcmd(a,d){if(!this.users.get(a.name)?.dev)return;const to=String(d.to||'');
    if(d.dv==='pvp'){const u=this.users.get(to);if(!u)return;u.fpvp=!!d.on;this.put(to,u);const w=this.sock(to);if(w)w.serializeAttachment({...w.deserializeAttachment(),pvp:u.fpvp})}
    else if(d.dv==='reset'){for(const[k]of[...this.kv.list({prefix:'k:'})]){const[,x,y]=k.split(':');if(!to||x===to||y===to)this.kv.delete(k)}}
    else if(d.dv==='duel'){const vs=String(d.vs||a.name),x=this.sock(to),y=this.sock(vs);if(!x||!y||to===vs)return;const now=Date.now(),set=(w,op)=>w.serializeAttachment({...w.deserializeAttachment(),duel:op,hp:1,hurt:now,forced:now+85000});
      set(x,vs);set(y,to);this.send(to,{duel:{op:vs,side:-1,forced:1}});this.send(vs,{duel:{op:to,side:1,forced:1}})}}
  lazy(n,u){this.users.set(n,u);(this.dirty||=new Set()).add(n);if(!this.armed){this.armed=true;this.ctx.storage.setAlarm(Date.now()+9000)}}
  alarm(){this.armed=false;for(const n of this.dirty||[]){const u=this.users.get(n);if(u)this.kv.put('u:'+n,u)}this.dirty?.clear()}
  user(n){return this.users.get(n)||fail('ไม่พบบัญชี')}
  session(name,dev){
    for(const[k,v]of this.kv.list({prefix:'s:'}))if(v.name===name&&v.dev===dev)this.kv.delete(k);
    for(const ws of this.ctx.getWebSockets()){const a=ws.deserializeAttachment();if(a.name===name)ws.close(4001,'login')}
    const t=randomBytes(24).toString('hex');this.kv.put('s:'+t,{name,dev});return t}
  kick(name,code,reason){
    for(const[k,v]of this.kv.list({prefix:'s:'}))if(v.name===name&&!v.dev)this.kv.delete(k);
    for(const ws of this.ctx.getWebSockets())if(ws.readyState===1&&ws.deserializeAttachment().name===name)ws.close(code,reason)}
  players(me){const out=[],mine=this.sock(me)?.deserializeAttachment().party;for(const ws of this.ctx.getWebSockets()){const p=ws.deserializeAttachment();if(p.name!==me&&ws.readyState===1&&Date.now()-p.t<6000)out.push({fpvp:!!this.users.get(p.name)?.fpvp,job:p.job,sw:p.sw,am:p.am,ti:p.ti,dev:!!this.users.get(p.name)?.dev,mate:!!mine&&p.party===mine,name:p.name,x:p.x,y:p.y,lv:p.lv,pvp:p.pvp,hp:p.hp??1,bounty:this.users.get(p.name)?.bounty||0,admin:!!this.users.get(p.name)?.admin})}return out}
  row(n,u){const online=this.ctx.getWebSockets().some(ws=>ws.deserializeAttachment().name===n&&ws.readyState===1);return{name:n,sus:u.sus||0,ipban:this.ipBanned(u.ip),isdev:!!u.dev,white:!!u.white,reason:banned(u)?u.reason||'':'',banned:banned(u),days:banned(u)&&u.until?Math.ceil((u.until-Date.now())/864e5):0,own:u.save?.own||[],admin:u.admin,online,lv:u.save?.lv??1,gold:u.save?.gold??0,gem:u.save?.gem??0,sp:u.save?.sp??0,...Object.fromEntries(['str','vit','mag','ten','dex','luk','cdm'].map(k=>[k,u.save?.[k]??0])),bounty:u.bounty||0}}

  async fetch(req){
    const url=new URL(req.url),act=url.pathname.slice(5);
    if(act==='ws'){
      const s=this.kv.get('s:'+url.searchParams.get('token'));
      if(!s||s.dev||req.headers.get('Upgrade')!=='websocket')return new Response('',{status:401});
      const[client,server]=Object.values(new WebSocketPair());this.ctx.acceptWebSocket(server);
      server.serializeAttachment({name:s.name,x:0,y:0,lv:1,t:0,hp:1});
      return new Response(null,{status:101,webSocket:client});
    }
    try{
      const text=await req.text();if(text.length>100000)fail('ข้อมูลใหญ่เกินไป');
      const b=JSON.parse(text||'{}');let s=null;
      if(act!=='login'&&act!=='register'){s=this.kv.get('s:'+b.token);if(!s)return Response.json({error:'กรุณาเข้าสู่ระบบใหม่'},{status:401})}
      return Response.json(this.run(act,b,s,req.headers.get('cf-connecting-ip')||''));
    }catch(e){if(!e.m)console.error(e);return Response.json({error:e.m||why(e)},{status:400})}
  }

  run(act,b,s,ip){
    const DEV=this.env.DEV_NAME||'dev',{name,pass}=b;
    if(act==='register'){
      if(!/^[A-Za-z0-9_ก-๙]{3,16}$/.test(name||''))fail('ชื่อต้องยาว 3-16 ตัว ห้ามเว้นวรรคหรืออักขระพิเศษ');
      if(typeof pass!=='string'||pass.length<6||pass.length>64)fail('รหัสผ่านต้องยาว 6 ตัวขึ้นไป');
      if([DEV,...this.users.keys()].some(n=>n.toLowerCase()===name.toLowerCase()))fail('ชื่อนี้ถูกใช้แล้ว');
      const made=(this.kv.get('made:'+ip)||[]).filter(t=>Date.now()-t<864e5);
      if(ip&&(made.filter(t=>Date.now()-t<36e5).length>=5||made.length>=10)){this.spam(ip,name);fail('เครือข่ายนี้สมัครครบโควตาแล้ว ลองใหม่ภายหลัง')}
      if(ip)this.kv.put('made:'+ip,[...made,Date.now()]);
      const salt=randomBytes(16).toString('hex');this.put(name,{salt,hash:hash(pass,salt),id:randomBytes(6).toString('hex'),admin:false,id:randomBytes(8).toString('hex'),save:null,rev:0,ops:[]});
      this.spam(ip,name);
      act='login';
    }
    if((act==='login'||act==='register')&&name!==DEV&&this.ipBanned(ip)&&!this.users.get(name)?.white)fail('เครือข่ายนี้ถูกแบน');
    if(act==='login'){
      const k=ip+'|'+name,r=this.tries.get(k)||{n:0,t:0};if(r.n>=8&&Date.now()-r.t<60000)fail('ลองผิดหลายครั้ง รอ 1 นาที');
      const bad=()=>{this.tries.set(k,{n:r.n+1,t:Date.now()});fail('ชื่อหรือรหัสผ่านไม่ถูกต้อง')};
      if(typeof pass!=='string'||typeof name!=='string')bad();
      if(name===DEV){if(!this.env.DEV_PASS||pass!==this.env.DEV_PASS)bad();return{token:this.session(name,true),name,dev:true}}
      const u=this.users.get(name);if(!u||hash(pass,u.salt)!==u.hash)bad();if(ip&&u.ip!==ip){u.ip=ip;this.put(name,u)}if(banned(u))fail((u.reason?'['+u.reason+'] ':'')+'บัญชีนี้ถูกแบน'+(u.until?' อีก '+Math.ceil((u.until-Date.now())/864e5)+' วัน':''));
      return{id:u.id||'',token:this.session(name,false),name,admin:u.admin,id:u.id,save:u.save,rev:u.rev,ws:true};
    }
    if(act==='save'){
      const u=this.user(s.name);if(b.rev!==u.rev)return{ok:false,ops:u.ops.filter(o=>o.rev>b.rev),rev:u.rev};
      if(!b.save||b.save.v!==1||!BASE.every(k=>Number.isFinite(b.save[k])))fail('เซฟไม่ถูกต้อง');
      const sv=b.save,now=Date.now();
      const had=u.save?.own||[],bad=(Array.isArray(sv.own)?sv.own:[]).find(i=>!had.includes(i)&&!(u.grants||[]).includes(i)&&(SPECIAL.includes(i)||i==='s15'||i==='a15'||sv.lv<(NEED[+i.slice(1)-1]||1)));
      if(bad&&!u.white&&!u.admin){u.banned=true;u.until=now+3*864e5;u.reason='เสกดาบ/ชุด';this.put(s.name,u);this.kick(s.name,4002,'ถูกแบน 3 วัน: เสกดาบ/ชุด');fail('ถูกแบน 3 วัน: เสกดาบ/ชุด')}
      const caught=this.audit(s.name,u,sv);if(caught)fail('ถูกแบน 3 วัน: '+caught);
      if(u.save&&!u.admin&&!u.white){const keys=['str','vit','mag','ten','dex','luk','cdm'],sum=o=>keys.reduce((t,k)=>t+(+o[k]||0),0);
        if(u.base===undefined)u.base=excess(u.save);if(sum(sv)>6*(u.save.lv+50)+u.base)for(const k of keys)sv[k]=u.save[k]||0}if(Array.isArray(sv.own)){sv.own=sv.own.filter(i=>!SPECIAL.includes(i)||(u.grants||[]).includes(i));sv.sw=worn(u,sv.sw);sv.am=worn(u,sv.am)}const mine=u.save||fresh();for(const k of OWNED){if(mine[k]===undefined)delete sv[k];else sv[k]=mine[k]}
      if(!u.admin&&!u.white)sv.sp=Math.max(0,6*(sv.lv-1)+(u.base||0)-['str','vit','mag','ten','dex','luk','cdm'].reduce((t,k)=>t+(+sv[k]||0),0));
      u.save=sv;this.put(s.name,u);return{ok:true,rev:u.rev};
    }
    if(act==='pull'){const u=this.user(s.name),n=b.n,cost={1:100,11:1000,111:10000}[n];
      if(!Number.isInteger(n)||!cost)fail('จำนวนสุ่มไม่ถูกต้อง');if(!u.save||(u.save.gem||0)<cost)fail('เพชรไม่พอ (กดบันทึกก่อน)');
      const got=[],ops=[],op=o=>{const x={rev:++u.rev,quiet:1,...o};u.ops.push(x);ops.push(x)};let gem=u.save.gem-cost,gold=u.save.gold||0;
      for(let i=0;i<n;i++){const r=crypto.getRandomValues(new Uint32Array(1))[0]%10000; // 1 ช่อง = 0.01%
        const id=r===0?'s15':r===1?'a15':'';
        if(id&&!(u.save.own||[]).includes(id)){u.save.own=[...(u.save.own||[]),id];u.grants=[...(u.grants||[]),id];op({field:'item',item:id,value:true,keep:1});got.push(id)}
        else if(r>=2&&r<2502){gem+=50;got.push('gem')}else{gold+=200000;got.push('gold')}}
      u.save.gem=gem;u.save.gold=gold;op({field:'gem',set:gem});op({field:'gold',set:gold});u.ops=u.ops.slice(-500);this.put(s.name,u);return{got,ops,rev:u.rev};}
    const me=this.users.get(s.name),root=s.dev;
    if(act==='redeem'){const u=this.user(s.name),key='code:'+String(b.code||'').toUpperCase(),c=this.kv.get(key);
      if(!c||!u.save)fail('ไม่พบโค้ด');if(c.off)fail('โค้ดถูกปิดแล้ว');if(c.used.includes(s.name))fail('ใช้โค้ดนี้แล้ว');if(c.used.length>=c.uses)fail('โค้ดเต็มแล้ว');c.used.push(s.name);this.kv.put(key,c);
      const ops=[],op=o=>{const x={rev:++u.rev,...o};u.ops.push(x);ops.push(x)};
      for(const f of['gold','gem'])if(c[f]){u.save[f]+=c[f];op({field:f,set:u.save[f]})}
      if(c.item){u.save.own=[...new Set([...(u.save.own||[]),c.item])];u.grants=[...new Set([...(u.grants||[]),c.item])];u.save[c.item[0]==='s'?'sw':'am']=c.item;op({field:'item',item:c.item,value:true})}
      if(c.x>1){u.save.boost={x:c.x,until:Date.now()+c.min*6e4};op({field:'boost',...u.save.boost})}
      u.ops=u.ops.slice(-500);this.put(s.name,u);return{ops,rev:u.rev};}if(!s.dev&&me?.dev)s={...s,dev:true};
    // ให้/ถอนยศ dev ได้เฉพาะบัญชี dev หลัก และ dev รองแตะบัญชี dev คนอื่นไม่ได้
    if(!root&&this.users.get(name)?.dev&&name!==s.name)fail('จัดการบัญชี dev คนอื่นได้เฉพาะ dev หลัก');
    if(act==='setdev'){if(!root)fail('เฉพาะ dev หลัก');const u=this.user(name);u.dev=!!b.value;u.admin=!!b.value;if(!b.value)this.strip(u,SPECIAL);this.put(name,u);return this.row(name,u)}
    if(act==='list'){
      if(s.dev)return{dev:true,root,gap:this.kv.get('gap')??10,users:[...this.users].map(([n,u])=>this.row(n,u))};
      if(!me?.admin)fail('ไม่มีสิทธิ์');return{dev:false,users:[this.row(s.name,me)]};
    }
    if(act==='edit'){
      if(!s.dev&&!(me?.admin&&name===s.name))fail('ไม่มีสิทธิ์');
      const u=this.user(name),{field,set}=b;let{delta}=b;if(!u.save)fail('ผู้เล่นยังไม่มีเซฟ');
      if(!Object.hasOwn(FIELD,field)||!(Number.isFinite(delta)||Number.isFinite(set)))fail('ข้อมูลไม่ถูกต้อง');
      const[lo]=FIELD[field],hi=s.dev?1e100:field==='lv'?67000:1e15,old=u.save[field]||0;
      const val=Math.floor(Math.min(s.dev?hi:Math.max(hi,old),Math.max(lo,Number.isFinite(set)?set:old+delta)));u.save[field]=val;if(field==='lv')u.save.exp=0;u.base=excess(u.save);
      u.ops=[...u.ops,{rev:++u.rev,field,set:val}].slice(-500);this.put(name,u);return this.row(name,u);
    }
    if(act==='setgap'){if(!s.dev)fail('เฉพาะ dev');const g=Math.max(0,Math.min(67000,Math.floor(+b.gap)||0));this.kv.put('gap',g);return{gap:g}}
    if(act==='ban'||act==='delete'||act==='resetpw'){
      if(!s.dev)fail('เฉพาะ dev');const u=this.user(name);
      if(act==='delete'){this.kick(name,4002,'บัญชีถูกลบ');this.users.delete(name);this.kv.delete('u:'+name);return{ok:true}}
      if(act==='ban'){u.banned=!!b.value;const days=Math.max(0,+b.days||0);u.until=u.banned&&days?Date.now()+days*864e5:0;u.reason=u.banned?String(b.note||'').slice(0,120):'';if(u.banned)this.kick(name,4002,'บัญชีถูกแบน')}
      else{if(typeof pass!=='string'||pass.length<6||pass.length>64)fail('รหัสผ่านต้องยาว 6 ตัวขึ้นไป');u.salt=randomBytes(16).toString('hex');u.hash=hash(pass,u.salt);this.kick(name,4002,'รหัสผ่านถูกเปลี่ยน')}
      this.put(name,u);return this.row(name,u);
    }
    if(['setpass','ban','delete'].includes(act)){
      if(!s.dev)fail('เฉพาะ dev');const u=this.user(name);
      if(act==='setpass'){if(typeof pass!=='string'||pass.length<6||pass.length>64)fail('รหัสผ่านต้องยาว 6 ตัวขึ้นไป');u.salt=randomBytes(16).toString('hex');u.hash=hash(pass,u.salt);this.tries.clear()}
      if(act==='ban'){u.banned=!!b.value;const days=Math.max(0,+b.days||0);u.until=u.banned&&days?Date.now()+days*864e5:0}
      this.kick(name);
      if(act==='delete'){this.users.delete(name);this.kv.delete('u:'+name)}else this.put(name,u);
      return{ok:true};
    }
    if(act==='give'){
      if(!s.dev)fail('เฉพาะ dev');const u=this.user(name),{item,value}=b;if(!u.save)fail('ผู้เล่นยังไม่มีเซฟ');if(!/^[sa]([1-9]|1[0-7])$/.test(item))fail('ไม่มีของนี้');if(value&&(/17$/.test(item)&&!u.dev||/16$/.test(item)&&!u.admin&&!u.dev))fail('ต้องให้ยศแอดมิน/DEV ก่อนให้เซ็ตนี้');
      u.grants=(u.grants||[]).filter(i=>i!==item);const own=(u.save.own||[]).filter(i=>i!==item);if(value){u.grants.push(item);own.push(item);u.save[item[0]==='s'?'sw':'am']=item}u.save.own=own;u.save.sw=worn(u,u.save.sw);u.save.am=worn(u,u.save.am);
      u.ops=[...u.ops,{rev:++u.rev,field:'item',item,value:!!value}].slice(-500);this.put(name,u);return this.row(name,u);
    }
    if(act==='announce'){
      if(!s.dev&&!me?.admin)fail('ไม่มีสิทธิ์');const text=String(b.text||'').trim().slice(0,120);if(!text)fail('ใส่ข้อความก่อน');
      const m=JSON.stringify({ann:{by:s.name,dev:s.dev,text}});for(const ws of this.ctx.getWebSockets())if(ws.readyState===1)ws.send(m);return{ok:true};
    }
    if(act==='white'){if(!s.dev)fail('เฉพาะ dev');const u=this.user(name);u.white=!!b.value;if(u.white){u.banned=false;u.reason=''}this.put(name,u);return this.row(name,u)}
    if(act==='code'){if(!s.dev)fail('เฉพาะ dev');const code=String(b.code||'').trim().toUpperCase();if(!/^[A-Z0-9_]{3,20}$/.test(code))fail('โค้ดใช้ A-Z 0-9 ยาว 3-20');
      const n=v=>Math.max(0,Math.min(1e100,Math.floor(+v)||0)),item=/^[sa]([1-9]|1[0-5])$/.test(b.item)?b.item:'';
      if(this.kv.get('code:'+code))fail('มีโค้ดนี้แล้ว ลบก่อนสร้างใหม่');this.kv.put('code:'+code,{uses:n(b.uses)||1,gold:n(b.gold),gem:n(b.gem),item,x:Math.min(1000,n(b.x)),min:Math.min(10080,n(b.min)),used:[]});return{ok:true}}
    if(act==='banip'){if(!s.dev)fail('เฉพาะ dev');const u=this.user(name);if(!u.ip)fail('ยังไม่มี IP (ให้ผู้เล่นล็อกอินก่อน)');if(b.value){this.kv.put('ip:'+u.ip,1);this.kick(name,4002,'เครือข่ายถูกแบน')}else this.kv.delete('ip:'+u.ip);return this.row(name,u)}
    if(['codes','codeoff','codedel','delmany'].includes(act)){
      if(!s.dev)fail('เฉพาะ dev');
      if(act==='codes')return{codes:[...this.kv.list({prefix:'code:'})].map(([k,c])=>({...c,code:k.slice(5),used:c.used.length}))};
      if(act==='delmany'){let n=0;for(const x of(Array.isArray(b.names)?b.names:[]).slice(0,1000)){const u=this.users.get(x);if(!u||(u.dev&&!root&&x!==s.name))continue;this.drop(x);n++}return{n}}
      const key='code:'+String(b.code||'').toUpperCase(),c=this.kv.get(key)||fail('ไม่พบโค้ด');
      if(act==='codedel')this.kv.delete(key);else{c.off=!!b.off;this.kv.put(key,c)}return{ok:true};
    }
    if(act==='reports'||act==='repdel'){if(!s.dev&&!me?.admin)fail('ไม่มีสิทธิ์');if(act==='repdel'){this.kv.delete('rep:'+(+b.id));return{ok:true}}
      return{reports:[...this.kv.list({prefix:'rep:'})].map(([k,v])=>({id:k.slice(4),...v})).reverse().slice(0,100)}}
    if(act==='setadmin'){
      if(!s.dev)fail('เฉพาะ dev');const u=this.user(name);u.admin=!!b.value;if(!u.admin&&!u.dev)this.strip(u,['s16','a16']);this.put(name,u);return this.row(name,u);
    }
    fail('ไม่พบ');
  }

  // PvP: ทั้งสองฝ่ายต้องเปิด อยู่ในระยะ และเว้นจังหวะตี
  attack(ws,a,name){
    const now=Date.now();const duel=a.duel===name;const force=rank(a.sw)>0;if(!a.pvp&&!duel&&!force||now-(a.last||0)<250)return;
    const t=this.ctx.getWebSockets().find(w=>w.readyState===1&&w.deserializeAttachment().name===name);if(!t)return;
    const v=t.deserializeAttachment();if(Math.hypot(a.x-v.x,a.y-v.y)>1500){this.strike(a.name,'pvp',3,'โจมตีผู้เล่นไกลผิดปกติ');return}if(!v.pvp&&!duel&&!force||now-v.t>6000||Math.hypot(a.x-v.x,a.y-v.y)>420)return;
    ws.serializeAttachment({...a,last:now});
    if(duel){if(v.am==='a17')return;const left=a.sw==='s17'?0:v.hp-.1;t.serializeAttachment({...v,hp:left,hurt:now});t.send(JSON.stringify({pv:{hp:left,by:a.name}}));
      if(left<=.001){ws.serializeAttachment({...a,duel:'',hp:1,last:now});t.serializeAttachment({...v,duel:'',hp:1});this.reward(ws,a,v);this.send(a.name,{end:a.name});this.send(v.name,{end:a.name})}return}
    const sr=rank(a.sw),vr=rank(v.am);if(vr&&sr<=vr)return;
    let dmg=Math.max(.05,Math.min(.34,a.atk/v.mhp));if(a.sw==='s15')dmg=Math.min(1,dmg*10);if(v.am==='a15')dmg*=.3;if(sr)dmg=1;
    let hp=(now-(v.hurt||0)>8000?1:v.hp)-dmg;const dead=hp<=0;
    t.serializeAttachment({...v,hp:dead?1:hp,hurt:dead?0:now});
    t.send(JSON.stringify({pv:{force,hp:dead?0:hp,by:a.name}}));
    if(dead&&(!sr||a.sw==='s17'))this.reward(ws,a,v);
  }
  reward(ws,a,v){
    const killer=this.users.get(a.name),victim=this.users.get(v.name),gap=this.kv.get('gap')??10,key='k:'+a.name+':'+v.name;
    const note=m=>ws.send(JSON.stringify({note:m}));
    if(!killer?.save||!victim?.save)return;
    if(a.sw!=='s17'&&v.lv<a.lv-gap)return note('เป้าหมายเลเวลต่ำกว่าคุณเกิน '+gap+' ไม่ได้ค่าหัว');
    if(Date.now()-(this.kv.get(key)||0)<600000)return note('ล้มคนเดิมซ้ำใน 10 นาที ไม่ได้ค่าหัว');
    this.kv.put(key,Date.now());
    const gold=Math.min(1e15,victim.save.lv*100+(victim.bounty||0));
    killer.save.gold=Math.min(1e15,killer.save.gold+gold);killer.ops=[...killer.ops,{rev:++killer.rev,field:'gold',delta:gold}].slice(-500);
    killer.bounty=Math.min(1e15,(killer.bounty||0)+victim.save.lv*100);victim.bounty=0;
    this.put(a.name,killer);this.put(v.name,victim);note('ล้ม '+v.name+' รับค่าหัว '+gold+' ทอง');
  }

  webSocketMessage(ws,msg){
    try{
      if(ws.readyState!==1)return;const d=JSON.parse(msg),a=ws.deserializeAttachment(),u=this.users.get(a.name);if(!u)return;
      if(d.s&&d.rev===u.rev&&this.audit(a.name,u,d.s))return;
      if(d.dv)return this.devcmd(a,d);
      if(d.fx||d.say!==undefined||d.fr||d.report)return this.chat(ws,a,d);
      if(d.cap!==undefined){if(!u.cap)return;if(d.cap===u.cap.a){u.cap=null;u.farm=0;u.capAt=0;ws.send(JSON.stringify({note:'ยืนยันสำเร็จ'}))}
        else if(++u.cap.n>=5){u.cap=null;this.cheat(a.name,'ตอบยืนยันบอทผิด 5 ครั้ง')}else ws.send(JSON.stringify({cap:u.cap.q}));this.put(a.name,u);return}
      if(Array.isArray(d.ev)){if(!u.save)return;const s=u.save;for(const[k,v]of Object.entries(fresh()))if(s[k]===undefined)s[k]=v;
        const now=Date.now(),staff=u.admin||u.white,farming=d.ev.some(e=>e?.k==='kill');
        if(farming&&!staff&&!u.cap){u.farm=(u.farm||0)+Math.min(10,(now-(u.lastKill||now))/1000);u.lastKill=now;
          if(u.farm>(u.capAt||=900+Math.random()*600)){const x=10+Math.random()*40|0,y=2+Math.random()*9|0;u.cap={q:x+'+'+y,a:x+y,n:0}}}
        for(const e of d.ev.slice(0,30))if(e&&typeof e==='object'&&!(u.cap&&!staff&&['kill','wave','chest','gather','sell'].includes(e.k)))event(u,e,price,NEED);
        if(u.cap&&!staff)ws.send(JSON.stringify({cap:u.cap.q}));this.lazy(a.name,u);
        ws.send(JSON.stringify({auth:Object.fromEntries(OWNED.filter(k=>s[k]!==undefined).map(k=>[k,s[k]]))}));return}
      if(d.spam){this.cheat(a.name,'ใช้สกิล/พุ่งรัวไม่มีคูลดาวน์');return}
      if(d.far){this.strike(a.name,'far',3,'โจมตีไกลผิดปกติ');return}
      if(d.ask||d.acc||d.leave||d.dg!==undefined)return this.social(ws,a,d);
      if(d.hit)return this.attack(ws,a,d.hit);
      if(a.t){const x=+d.x||0,y=+d.y||0,sec=Math.min(10,(Date.now()-a.t)/1000),Z=200*32;
        const spawn=[[0,0],[-48,35],[48,35],[48,-42],[-48,-42],[0,55]].some(([u,v])=>Math.hypot((x%Z)-Z/2-u*32,(y%Z)-Z/2-v*32)<250);
        const room=(px,py)=>Math.abs(py-800)<360&&(Math.abs(px-700)<540||Math.abs(px-2100)<540);
        if(!spawn&&!room(x,y)&&!room(a.x,a.y)&&Math.hypot(x-a.x,y-a.y)>600*sec*1.5+500&&this.strike(a.name,'move',4,'เคลื่อนที่หรือวาปผิดปกติ'))return}
      const hp=Date.now()-(a.hurt||0)>8000?1:a.hp;
      ws.serializeAttachment({...a,x:+d.x||0,y:+d.y||0,lv:+d.lv||1,t:Date.now(),hp,pvp:!!d.pvp||!!u.fpvp,atk:+d.atk||1,mhp:+d.mhp||100,job:d.job,ti:d.ti|0,sw:worn(u,d.sw),am:worn(u,d.am)});
      ws.send(JSON.stringify({fpvp:!!u.fpvp,dev:!!u.dev,dg:this.dg(),bounty:u.bounty||0,players:this.players(a.name),admin:u.admin,ops:u.ops.filter(o=>o.rev>d.rev),rev:u.rev}));
    }catch(e){console.error(e)}
  }
}
