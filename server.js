const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const PORT=process.env.PORT||3000,DB=path.join(process.env.DATA_DIR||__dirname,'db.json');
const DEV=process.env.DEV_NAME||'dev',DEV_PASS=process.env.DEV_PASS||'';
let db={users:Object.create(null)};
if(fs.existsSync(DB)){const d=JSON.parse(fs.readFileSync(DB,'utf8'));Object.assign(db.users,d.users)}
let dirty=false;
function flush(){if(!dirty)return;dirty=false;fs.writeFileSync(DB+'.tmp',JSON.stringify(db));fs.renameSync(DB+'.tmp',DB)}
setInterval(flush,2000);for(const s of['SIGINT','SIGTERM'])process.on(s,()=>{flush();process.exit()});
const sessions=new Map(),online=new Map(),tries=new Map();
const hash=(p,salt)=>crypto.scryptSync(p,salt,32).toString('hex');
function session(name,dev){for(const[k,v]of sessions)if(v.name===name&&v.dev===dev)sessions.delete(k);const t=crypto.randomBytes(24).toString('hex');sessions.set(t,{name,dev});return t}
const FIELD={lv:[1,100000],gold:[0,1e12],gem:[0,1e9],sp:[0,1e9]};
const fail=m=>{throw{m}};
const isOnline=n=>Date.now()-(online.get(n)?.t||0)<5000;
const row=(n,u)=>({name:n,admin:u.admin,online:isOnline(n),lv:u.save?.lv??1,gold:u.save?.gold??0,gem:u.save?.gem??0,sp:u.save?.sp??0});
const after=(u,rev)=>u.ops.filter(o=>o.rev>rev);
const api={
register({name,pass}){if(!/^[A-Za-z0-9_ก-๙]{3,16}$/.test(name||''))fail('ชื่อต้องยาว 3-16 ตัว ห้ามเว้นวรรคหรืออักขระพิเศษ');if(typeof pass!=='string'||pass.length<6||pass.length>64)fail('รหัสผ่านต้องยาว 6 ตัวขึ้นไป');if(name.toLowerCase()===DEV.toLowerCase()||Object.keys(db.users).some(n=>n.toLowerCase()===name.toLowerCase()))fail('ชื่อนี้ถูกใช้แล้ว');
const salt=crypto.randomBytes(16).toString('hex');db.users[name]={salt,hash:hash(pass,salt),admin:false,save:null,rev:0,ops:[]};dirty=true;return api.login({name,pass})},
login({name,pass},ip){const k=ip+'|'+name,r=tries.get(k)||{n:0,t:0};if(r.n>=8&&Date.now()-r.t<60000)fail('ลองผิดหลายครั้ง รอ 1 นาที');
const bad=()=>{tries.set(k,{n:r.n+1,t:Date.now()});fail('ชื่อหรือรหัสผ่านไม่ถูกต้อง')};if(typeof pass!=='string'||typeof name!=='string')bad();
if(name===DEV){if(!DEV_PASS||pass!==DEV_PASS)bad();tries.delete(k);return{token:session(name,true),name,dev:true}}
const u=db.users[name];if(!u||hash(pass,u.salt)!==u.hash)bad();tries.delete(k);return{token:session(name,false),name,admin:u.admin,save:u.save,rev:u.rev}},
save({save,rev},ip,s){const u=db.users[s.name]||fail('ไม่พบบัญชี');if(rev!==u.rev)return{ok:false,ops:after(u,rev),rev:u.rev};
if(!save||save.v!==1||!Object.keys(FIELD).every(k=>Number.isFinite(save[k])))fail('เซฟไม่ถูกต้อง');u.save=save;dirty=true;return{ok:true,rev:u.rev}},
sync({x,y,lv,rev},ip,s){const u=db.users[s.name]||fail('ไม่พบบัญชี');online.set(s.name,{t:Date.now(),x:+x||0,y:+y||0,lv:+lv||1});
const players=[];for(const[n,p]of online)if(n!==s.name&&isOnline(n)&&db.users[n])players.push({name:n,x:p.x,y:p.y,lv:p.lv,admin:db.users[n].admin});return{players,admin:u.admin,ops:after(u,rev),rev:u.rev}},
list(b,ip,s){if(s.dev)return{dev:true,users:Object.entries(db.users).map(([n,u])=>row(n,u))};const u=db.users[s.name];if(!u?.admin)fail('ไม่มีสิทธิ์');return{dev:false,users:[row(s.name,u)]}},
edit({name,field,delta},ip,s){const me=db.users[s.name];if(!s.dev&&!(me?.admin&&name===s.name))fail('ไม่มีสิทธิ์');
const u=db.users[name];if(!u?.save)fail('ผู้เล่นยังไม่มีเซฟ');if(!Object.hasOwn(FIELD,field)||!Number.isInteger(delta))fail('ข้อมูลไม่ถูกต้อง');
const[a,b]=FIELD[field];u.save[field]=Math.min(b,Math.max(a,u.save[field]+delta));if(field==='lv')u.save.exp=0;u.ops.push({rev:++u.rev,field,delta});u.ops=u.ops.slice(-500);dirty=true;return row(name,u)},
setadmin({name,value},ip,s){if(!s.dev)fail('เฉพาะ dev');const u=db.users[name]||fail('ไม่พบบัญชี');u.admin=!!value;dirty=true;return row(name,u)}};
const PAGES={'/':'index.html','/index.html':'index.html','/admin':'admin.html','/admin.html':'admin.html'};
http.createServer((req,res)=>{const url=req.url.split('?')[0];
const send=(c,o)=>{res.writeHead(c,{'content-type':'application/json'});res.end(JSON.stringify(o))};
if(req.method==='GET'){const f=PAGES[url];if(!f){res.writeHead(404);return res.end()}res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-cache'});return fs.createReadStream(path.join(__dirname,f)).pipe(res)}
const act=url.replace('/api/','');let body='';req.on('data',d=>{body+=d;if(body.length>100000)req.destroy()});
req.on('end',()=>{try{if(!Object.hasOwn(api,act))return send(404,{error:'ไม่พบ'});const b=JSON.parse(body||'{}');
const ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress||'')+'';let s=null;
if(act!=='login'&&act!=='register'){s=sessions.get(b.token);if(!s)return send(401,{error:'กรุณาเข้าสู่ระบบใหม่'})}
send(200,api[act](b,ip,s))}catch(e){if(!e.m)console.error(e);send(400,{error:e.m||'คำขอไม่ถูกต้อง'})}})
}).listen(PORT,()=>console.log('SONTEEN RPG พอร์ต '+PORT+(DEV_PASS?'':' (ยังไม่ได้ตั้ง DEV_PASS)')));
