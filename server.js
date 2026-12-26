const http=require('http'),fs=require('fs'),path=require('path'),{WebSocketServer}=require('ws');
const page=path.join(__dirname,'index.html');
const adminPage=path.join(__dirname,'admin.html'),PASS=process.env.ADMIN_PASS||'';
const manual=new Set(),words=new Set();let fails=0;setInterval(()=>fails=0,600000);
const server=http.createServer((q,r)=>{r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});fs.createReadStream(q.url.startsWith('/admin')?adminPage:page).pipe(r)});
const wss=new WebSocketServer({server,maxPayload:2000});
const waiting=new Set(),reports=new Map();
const send=(c,o)=>c&&c.readyState===1&&c.send(JSON.stringify(o));
const banned=ip=>manual.has(ip)||(reports.get(ip)?.size||0)>=3;
const users=()=>[...wss.clients].filter(c=>!c.admin);
// ফোন নম্বর, ইমেইল, লিংক ও সোশ্যাল আইডি আটকায়
const contact=/([0-9০-৯][\s.-]?){8,}|\S+@\S+|https?:|www\.|\.(com|net|bd|me)\b|facebook|whatsapp|imo|telegram|instagram/i;
function leave(c){
  waiting.delete(c);
  const p=c.partner;
  if(p){c.partner=p.partner=null;send(p,{type:'left'})}
}
function find(c){
  leave(c);
  const ok=[...waiting].filter(w=>!c.blocked.has(w.ip)&&!w.blocked.has(c.ip));
  const p=ok.find(w=>w.topic===c.topic)||ok[0];
  if(!p){waiting.add(c);return send(c,{type:'waiting'})}
  waiting.delete(p);c.partner=p;p.partner=c;
  const same=c.topic&&c.topic===p.topic?c.topic:'';
  send(c,{type:'matched',same});send(p,{type:'matched',same});
}
const online=()=>users().forEach(c=>send(c,{type:'online',n:users().length}));
function stats(a){
  const ips=[...new Set([...reports.keys(),...manual])];
  send(a,{type:'stats',online:users().length,chats:users().filter(c=>c.partner).length/2,
    list:ips.map(ip=>({ip,n:reports.get(ip)?.size||0,blocked:banned(ip)})),words:[...words]});
}
function admin(c){
  c.on('message',raw=>{
    let m;try{m=JSON.parse(raw)}catch{return}
    if(!m)return;
    if(!c.ok){
      if(!PASS||fails>=10||m.pass!==PASS){fails++;return send(c,{type:'denied'})}
      c.ok=true;return stats(c);
    }
    const v=String(m.value||'').trim().slice(0,300);
    if(m.type==='block'&&v){manual.add(v);users().filter(u=>u.ip===v).forEach(u=>{leave(u);send(u,{type:'note',text:'আপনাকে ব্লক করা হয়েছে।'})})}
    if(m.type==='unblock'){manual.delete(v);reports.delete(v)}
    if(m.type==='notice'&&v)users().forEach(u=>send(u,{type:'note',text:'নোটিশ: '+v}));
    if(m.type==='addword'&&v)words.add(v.toLowerCase());
    if(m.type==='delword')words.delete(v);
    stats(c);
  });
}
wss.on('connection',(c,q)=>{
  if(q.url==='/admin-ws'){c.admin=true;return admin(c)}
  c.ip=String(q.headers['cf-connecting-ip']||q.headers['x-forwarded-for']||q.socket.remoteAddress).split(',')[0].trim();
  c.blocked=new Set();c.last=0;online();
  c.on('message',raw=>{
    let m;try{m=JSON.parse(raw)}catch{return}
    if(!m)return;
    if(banned(c.ip))return send(c,{type:'note',text:'একাধিক রিপোর্টের কারণে আপনি আপাতত চ্যাট করতে পারবেন না।'});
    if(m.type==='find'){c.topic=String(m.topic||'').slice(0,20);find(c)}
    else if(m.type==='stop')leave(c);
    else if(m.type==='typing')send(c.partner,{type:'typing'});
    else if(m.type==='report'&&c.partner){
      const ip=c.partner.ip;
      if(!reports.has(ip))reports.set(ip,new Set());
      reports.get(ip).add(c.ip);c.blocked.add(ip);find(c);
    }else if(m.type==='msg'&&c.partner){
      const text=String(m.text||'').trim().slice(0,500);
      if(!text||Date.now()-c.last<500)return;
      c.last=Date.now();
      if(contact.test(text))return send(c,{type:'note',text:'নিরাপত্তার জন্য নম্বর, লিংক বা আইডি পাঠানো যায় না।'});
      if([...words].some(w=>text.toLowerCase().includes(w)))return send(c,{type:'note',text:'এই শব্দ ব্যবহার করা যাবে না।'});
      send(c,{type:'msg',text,mine:true});send(c.partner,{type:'msg',text});
    }
  });
  c.on('close',()=>{leave(c);online()});
});
server.listen(process.env.PORT||3000);
