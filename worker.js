import { DurableObject } from 'cloudflare:workers';
import { scryptSync, randomBytes } from 'node:crypto';
import game from './index.html';
import admin from './admin.html';

const FIELD={lv:[1,100000],gold:[0,1e12],gem:[0,1e9],sp:[0,1e9]};
const fail=m=>{throw{m}};
const hash=(p,salt)=>scryptSync(p,salt,32).toString('hex');

export default {
  fetch(req,env){
    const path=new URL(req.url).pathname;
    if(path.startsWith('/api/'))return env.GAME.get(env.GAME.idFromName('main')).fetch(req);
    const page=path==='/'||path==='/index.html'?game:path==='/admin'||path==='/admin.html'?admin:null;
    return page===null?new Response('',{status:404}):new Response(page,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-cache'}});
  }
};

export class Game extends DurableObject {
  constructor(ctx,env){super(ctx,env);this.kv=ctx.storage.kv;this.users=new Map();this.tries=new Map();
    for(const[k,v]of this.kv.list({prefix:'u:'}))this.users.set(k.slice(2),v)}
  put(n,u){this.users.set(n,u);this.kv.put('u:'+n,u)}
  user(n){return this.users.get(n)||fail('ไม่พบบัญชี')}
  session(name,dev){
    for(const[k,v]of this.kv.list({prefix:'s:'}))if(v.name===name&&v.dev===dev)this.kv.delete(k);
    for(const ws of this.ctx.getWebSockets()){const a=ws.deserializeAttachment();if(a.name===name)ws.close(4001,'login')}
    const t=randomBytes(24).toString('hex');this.kv.put('s:'+t,{name,dev});return t}
  players(me){const out=[];for(const ws of this.ctx.getWebSockets()){const p=ws.deserializeAttachment();if(p.name!==me&&ws.readyState===1&&Date.now()-p.t<6000)out.push({name:p.name,x:p.x,y:p.y,lv:p.lv,admin:!!this.users.get(p.name)?.admin})}return out}
  row(n,u){const online=this.ctx.getWebSockets().some(ws=>ws.deserializeAttachment().name===n&&ws.readyState===1);return{name:n,admin:u.admin,online,lv:u.save?.lv??1,gold:u.save?.gold??0,gem:u.save?.gem??0,sp:u.save?.sp??0}}

  async fetch(req){
    const url=new URL(req.url),act=url.pathname.slice(5);
    if(act==='ws'){
      const s=this.kv.get('s:'+url.searchParams.get('token'));
      if(!s||s.dev||req.headers.get('Upgrade')!=='websocket')return new Response('',{status:401});
      const[client,server]=Object.values(new WebSocketPair());this.ctx.acceptWebSocket(server);
      server.serializeAttachment({name:s.name,x:0,y:0,lv:1,t:0});
      return new Response(null,{status:101,webSocket:client});
    }
    try{
      const text=await req.text();if(text.length>100000)fail('ข้อมูลใหญ่เกินไป');
      const b=JSON.parse(text||'{}');let s=null;
      if(act!=='login'&&act!=='register'){s=this.kv.get('s:'+b.token);if(!s)return Response.json({error:'กรุณาเข้าสู่ระบบใหม่'},{status:401})}
      return Response.json(this.run(act,b,s,req.headers.get('cf-connecting-ip')||''));
    }catch(e){if(!e.m)console.error(e);return Response.json({error:e.m||'คำขอไม่ถูกต้อง'},{status:400})}
  }

  run(act,b,s,ip){
    const DEV=this.env.DEV_NAME||'dev',{name,pass}=b;
    if(act==='register'){
      if(!/^[A-Za-z0-9_ก-๙]{3,16}$/.test(name||''))fail('ชื่อต้องยาว 3-16 ตัว ห้ามเว้นวรรคหรืออักขระพิเศษ');
      if(typeof pass!=='string'||pass.length<6||pass.length>64)fail('รหัสผ่านต้องยาว 6 ตัวขึ้นไป');
      if([DEV,...this.users.keys()].some(n=>n.toLowerCase()===name.toLowerCase()))fail('ชื่อนี้ถูกใช้แล้ว');
      const salt=randomBytes(16).toString('hex');this.put(name,{salt,hash:hash(pass,salt),admin:false,save:null,rev:0,ops:[]});
      act='login';
    }
    if(act==='login'){
      const k=ip+'|'+name,r=this.tries.get(k)||{n:0,t:0};if(r.n>=8&&Date.now()-r.t<60000)fail('ลองผิดหลายครั้ง รอ 1 นาที');
      const bad=()=>{this.tries.set(k,{n:r.n+1,t:Date.now()});fail('ชื่อหรือรหัสผ่านไม่ถูกต้อง')};
      if(typeof pass!=='string'||typeof name!=='string')bad();
      if(name===DEV){if(!this.env.DEV_PASS||pass!==this.env.DEV_PASS)bad();return{token:this.session(name,true),name,dev:true}}
      const u=this.users.get(name);if(!u||hash(pass,u.salt)!==u.hash)bad();
      return{token:this.session(name,false),name,admin:u.admin,save:u.save,rev:u.rev,ws:true};
    }
    if(act==='save'){
      const u=this.user(s.name);if(b.rev!==u.rev)return{ok:false,ops:u.ops.filter(o=>o.rev>b.rev),rev:u.rev};
      if(!b.save||b.save.v!==1||!Object.keys(FIELD).every(k=>Number.isFinite(b.save[k])))fail('เซฟไม่ถูกต้อง');
      u.save=b.save;this.put(s.name,u);return{ok:true,rev:u.rev};
    }
    const me=this.users.get(s.name);
    if(act==='list'){
      if(s.dev)return{dev:true,users:[...this.users].map(([n,u])=>this.row(n,u))};
      if(!me?.admin)fail('ไม่มีสิทธิ์');return{dev:false,users:[this.row(s.name,me)]};
    }
    if(act==='edit'){
      if(!s.dev&&!(me?.admin&&name===s.name))fail('ไม่มีสิทธิ์');
      const u=this.user(name),{field,delta}=b;if(!u.save)fail('ผู้เล่นยังไม่มีเซฟ');
      if(!Object.hasOwn(FIELD,field)||!Number.isInteger(delta))fail('ข้อมูลไม่ถูกต้อง');
      const[lo,hi]=FIELD[field];u.save[field]=Math.min(hi,Math.max(lo,u.save[field]+delta));if(field==='lv')u.save.exp=0;
      u.ops=[...u.ops,{rev:++u.rev,field,delta}].slice(-500);this.put(name,u);return this.row(name,u);
    }
    if(act==='setadmin'){
      if(!s.dev)fail('เฉพาะ dev');const u=this.user(name);u.admin=!!b.value;this.put(name,u);return this.row(name,u);
    }
    fail('ไม่พบ');
  }

  webSocketMessage(ws,msg){
    try{
      if(ws.readyState!==1)return;const d=JSON.parse(msg),a=ws.deserializeAttachment(),u=this.users.get(a.name);if(!u)return;
      ws.serializeAttachment({name:a.name,x:+d.x||0,y:+d.y||0,lv:+d.lv||1,t:Date.now()});
      ws.send(JSON.stringify({players:this.players(a.name),admin:u.admin,ops:u.ops.filter(o=>o.rev>d.rev),rev:u.rev}));
    }catch(e){console.error(e)}
  }
}
