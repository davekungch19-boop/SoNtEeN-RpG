// เซิร์ฟเวอร์เป็นเจ้าของค่าเหล่านี้: เครื่องผู้เล่นเขียนทับไม่ได้
export const OWNED=['lv','exp','gold','gem','own','sw','am','wp','ar','scroll','b','bm','chests','boost'];
export const BOUND=[0,100,200,300,400,500,600,700,800,900,1000,2000,3000,5000,8000,12000,18000,26000,36000,50000,67000];
export const fresh=()=>({lv:1,exp:0,gold:50,gem:0,own:[],sw:'',am:'',wp:0,ar:0,scroll:0,b:{},bm:{},chests:[]});
const bounty=i=>{if(i===6)return{z:-1,n:1,gold:200000,xp:36100};const z=i<6?i:i-1;if(!(z>=0&&z<20))return null;const mid=(BOUND[z]+BOUND[z+1])/2;return{z,n:5,gold:mid*100,xp:(10+mid*6)*6}};
const need=L=>(10+L*6)*3;
const boost=s=>(s.sw==='s15'&&s.am==='a15'?10:1)*(s.boost?.until>Date.now()?s.boost.x:1);
function gain(s,xp){s.exp+=Math.round(xp*boost(s));while(s.lv<67000&&s.exp>=need(s.lv)){s.exp-=need(s.lv);s.lv++}}
// โควตาเหตุการณ์ กันการส่งรัว
function take(u,key,cap,rate){const now=Date.now(),b=(u.q||={})[key]||[cap,now],left=Math.min(cap,b[0]+(now-b[1])/1000*rate);if(left<1)return false;u.q[key]=[left-1,now];return true}
export function event(u,e,price,NEED){
  const s=u.save,z=e.z|0,pay=c=>s.gold>=c&&(s.gold-=c,true);
  if(e.k==='kill'){const lv=Math.floor(+e.lv);if(!(z>=0&&z<20&&lv>=1&&lv<=67000))return;
    if(BOUND[z]>s.lv*2+200)return; // พื้นที่สูงเกินตัวมากไป ไม่ให้รางวัล
    const boss=!!e.boss&&!e.dg;if(boss){const top=BOUND[z+1];if(lv!==top||!take(u,'boss'+z,1,1/80))return}else if(!take(u,'kill',40,4))return;
    gain(s,boss?need(lv)*2*Math.min(1,(s.lv+20)/lv):(10+Math.min(lv,s.lv+30)*6)*Math.max(.2,Math.min(1,1-(s.lv-lv-60)/150)));
    s.gold+=boss?Math.min(lv,s.lv+30)*100:5+Math.min(lv,s.lv+30)*2;if(boss)s.gem+=5;u.mats=Math.min(5000,(u.mats||0)+1);
    for(const k in s.b){const q=bounty(+k);if(!q||!(q.z<0?boss&&z===5:!boss&&!e.dg&&q.z===z))continue;const m=s.bm[k]||1;
      if(++s.b[k]>=q.n*m){s.gold+=q.gold*m;gain(s,q.xp*m);delete s.b[k];delete s.bm[k]}}}
  else if(e.k==='take'){const i=e.i|0;if(bounty(i)&&!(i in s.b)){s.b[i]=0;s.bm[i]=i===6?1:1+s.scroll}}
  else if(e.k==='cancel'){delete s.b[e.i|0];delete s.bm[e.i|0]}
  else if(e.k==='buy'){const id=String(e.id);if(/^[sa]([1-9]|1[0-4])$/.test(id)&&!s.own.includes(id)&&s.lv>=NEED[+id.slice(1)-1]&&pay(price(id)))s.own=[...s.own,id]}
  else if(e.k==='wear'){const id=String(e.id);if(s.own.includes(id))s[id[0]==='s'?'sw':'am']=id}
  else if(e.k==='off'){const id=String(e.id);if(s.sw===id)s.sw='';if(s.am===id)s.am=''}
  else if(e.k==='up'){const f=e.f==='wp'?'wp':'ar',n=s[f]+1;if(n<=15&&pay(n*n*(f==='wp'?60:50)))s[f]=n}
  else if(e.k==='scroll'){if(s.scroll<9&&pay((s.scroll+1)*5000))s.scroll++}
  else if(e.k==='potion')pay(e.mp?30:20);
  else if(e.k==='gather'){if(take(u,'gather',3,1/3))u.mats=Math.min(5000,(u.mats||0)+1)}
  else if(e.k==='sell'){const n=Math.min(u.mats||0,Math.max(0,e.n|0));u.mats=(u.mats||0)-n;s.gold+=n*8}
  else if(e.k==='chest'){if(z>=0&&z<20&&!s.chests.includes(z)){s.chests=[...s.chests,z];s.gold+=40+z*30;s.gem++}}
  else if(e.k==='main'){const i=u.main||0;if(i<3&&e.i===i){s.gold+=[60,150,1000][i];s.gem+=2;u.main=i+1}}
  else if(e.k==='wave'){const w=e.w|0;if(w>=1&&w<=100&&(w===1||w===u.wave+1)&&take(u,'wave',5,1/4)){u.wave=w;s.gem+=w}}
  else if(e.k==='die')s.gold-=Math.floor(s.gold*.1);
}
