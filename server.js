const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const ROOT = path.join(__dirname, 'public');
const roomCode = crypto.randomBytes(3).toString('hex').toUpperCase();
const hostKey = crypto.randomBytes(4).toString('hex').toUpperCase();
const students = new Map(); // process memory only; cleared by reset or server restart
const events = [];
const inbox = new Map();
let active = 'market';
let startedAt = Date.now();
const clients = new Set();

function safeText(value, max=40) { return String(value ?? '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0,max); }
function json(res, status, obj) { res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Access-Control-Allow-Origin':'*'}); res.end(JSON.stringify(obj)); }
function broadcast(type, data) { const packet = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const res of clients) { try { res.write(packet); } catch {} } }
function emit(item) { events.push({...item, at: Date.now()}); if (events.length > 1200) events.shift(); broadcast('update', {type:'activity'}); }
function readBody(req) { return new Promise((resolve,reject)=>{let s=''; req.on('data',c=>{s+=c; if(s.length>200000) req.destroy();}); req.on('end',()=>{try{resolve(JSON.parse(s||'{}'));}catch{reject(new Error('Invalid JSON'));}}); req.on('error',reject);}); }
function getStudent(req) { const token = req.headers['x-session-token']; return token ? [...students.values()].find(s=>s.token===token) : null; }
function roster() { return [...students.values()].map(s=>({id:s.id, codename:s.codename, publicKey:s.publicKey, joinedAt:s.joinedAt})); }
function stateFor(s, stage=false) { return {roomCode, active, startedAt, count:students.size, roster:roster().map(({id,codename})=>({id,codename})), self:s?{id:s.id,codename:s.codename}:null, inbox:s?(inbox.get(s.id)||[]):[], events:stage?events.slice(-350):undefined}; }
function htmlMime(ext) { return ({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'})[ext] || 'application/octet-stream'; }

const server = http.createServer(async (req,res)=>{
    let url; try { url = new URL(req.url,'http://localhost'); decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end('Bad request'); }
  if (req.method==='OPTIONS') { res.writeHead(204,{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type,X-Session-Token','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}); return res.end(); }
  if (url.pathname.startsWith('/api/')) {
    try {
      if (req.method==='GET' && url.pathname==='/api/state') {
        const stage = url.searchParams.get('stage')==='1';
        return json(res,200,stateFor(getStudent(req),stage));
      }
      if (req.method==='GET' && url.pathname==='/api/stream') {
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','Access-Control-Allow-Origin':'*'}); res.write(`event: ready\ndata: ${JSON.stringify({ok:true})}\n\n`); clients.add(res); req.on('close',()=>clients.delete(res)); return;
      }
      if (req.method==='POST' && url.pathname==='/api/join') {
        const b=await readBody(req); if (safeText(b.roomCode,12).toUpperCase()!==roomCode) return json(res,403,{error:'That room code does not match. Ask the workshop host.'});
        const codename=safeText(b.codename,20); if (!/^[\p{L}\p{N}_-]{2,20}$/u.test(codename)) return json(res,400,{error:'Choose 2–20 letters, numbers, underscores or hyphens.'});
        if (students.size>=150) return json(res,409,{error:'This room has reached 150 participants.'});
        if ([...students.values()].some(s=>s.codename.toLowerCase()===codename.toLowerCase())) return json(res,409,{error:'That codename is taken. Add a number or choose another.'});
        if (!b.publicKey || !b.publicKey.n || !b.publicKey.e) return json(res,400,{error:'Secure chat key setup did not complete. Refresh and try again.'});
        const id=crypto.randomBytes(9).toString('hex'), token=crypto.randomBytes(24).toString('hex');
        const s={id,token,codename,publicKey:b.publicKey,joinedAt:Date.now()}; students.set(id,s); inbox.set(id,[]);
        emit({kind:'join',studentId:id,codename,details:`${codename} joined the café`});
        return json(res,201,{token,student:{id,codename},roomCode});
      }
      if (req.method==='POST' && url.pathname==='/api/leave') {
        const s=getStudent(req); if(s){ students.delete(s.id); inbox.delete(s.id); emit({kind:'leave',studentId:s.id,codename:s.codename,details:`${s.codename} left the café`}); }
        return json(res,200,{ok:true});
      }
      if (req.method==='POST' && url.pathname==='/api/event') {
        const s=getStudent(req); if(!s) return json(res,401,{error:'Join the room first.'}); const b=await readBody(req); const kind=safeText(b.kind,20);
        if(kind==='market') {
          if(active!=='market') return json(res,423,{error:'This café room is locked to the current mission. Wait for the host to move on.'});
          const item=safeText(b.item,40), username=safeText(b.username,20), password=typeof b.password==='string'?b.password:''; const allowed=['PixelPods Gaming Headphones','Neon Hoodie','SkyDash Sneakers','Café Gift Card'];
          if(!allowed.includes(item)) return json(res,400,{error:'Choose an item from CaféMart.'});
          if(username!==s.codename) return json(res,400,{error:'Use your café codename for this fictional sign-in.'});
          if(password.length<1 || password.length>128) return json(res,400,{error:'Enter a fictional password of 1–128 characters. Never use a real password.'});
          emit({kind:'http-login',source:'cafemart-http',studentId:s.id,codename:s.codename,username,password,details:`${s.codename} signed in over HTTP and bought ${item} — demo credentials visible in plain text`});
          return json(res,200,{ok:true,message:`${item} checked out! Your fictional login appeared in plain text on the café network.`});
        }
        if(kind==='secure-market') {
          if(active!=='market') return json(res,423,{error:'This café room is locked to the current mission. Wait for the host to move on.'});
          const item=safeText(b.item,40), ciphertext=String(b.ciphertext||''); const allowed=['PixelPods Gaming Headphones','Neon Hoodie','SkyDash Sneakers','Café Gift Card'];
          if(Object.prototype.hasOwnProperty.call(b,'password') || Object.prototype.hasOwnProperty.call(b,'username')) return json(res,400,{error:'Secure sign-in accepts only an encrypted practice payload.'});
          if(!allowed.includes(item)) return json(res,400,{error:'Choose an item from CaféMart Secure.'});
          if(ciphertext.length<10 || ciphertext.length>5000) return json(res,400,{error:'Encrypted practice login missing. Retry checkout.'});
          emit({kind:'https-packet',source:'cafemart-secure',studentId:s.id,codename:s.codename,ciphertext,details:`${s.codename} signed in to CaféMart Secure — password encrypted / hidden`});
          return json(res,200,{ok:true,message:`${item} checked out! The café observer saw scrambled login data.`});
        }
        if(kind==='secure') {
          if(active!=='secure') return json(res,423,{error:'This café room is locked to the current mission. Wait for the host to move on.'});
          const task=safeText(b.task,40); if(!['spot-lock','choose-wifi','spot-lookalike','quick-1','quick-2','quick-3','quick-4','url-1','url-2','url-3','url-4'].includes(task)) return json(res,400,{error:'Choose one of the security tasks.'});
          const payload=String(b.ciphertext||''); if(payload.length<10 || payload.length>3000) return json(res,400,{error:'Secure payload missing. Retry the task.'});
          emit({kind:'https-packet',studentId:s.id,codename:s.codename,ciphertext:payload,details:`${s.codename} completed a secure-site task — encrypted network packet`});
          return json(res,200,{ok:true,message:'Task complete. The café observer saw encrypted bytes, not your answer.'});
        }
        return json(res,400,{error:'Unknown activity.'});
      }
      if (req.method==='POST' && url.pathname==='/api/chat') {
        const s=getStudent(req); if(!s) return json(res,401,{error:'Join the room first.'}); if(active!=='chat') return json(res,423,{error:'CaféChat is locked for now. Wait for the host to move on.'}); const b=await readBody(req);
        const to=safeText(b.to,30), ciphertext=String(b.ciphertext||''); const recipient=[...students.values()].find(x=>x.codename.toLowerCase()===to.toLowerCase());
        if(!recipient || recipient.id===s.id) return json(res,400,{error:'Choose a different classmate who has joined.'});
        if(!ciphertext || ciphertext.length>5000) return json(res,400,{error:'Encrypted message is missing or too long.'});
        const packet={id:crypto.randomBytes(8).toString('hex'),from:s.codename,to:recipient.codename,ciphertext,at:Date.now()};
        inbox.get(recipient.id).push(packet); emit({kind:'chat-packet',studentId:s.id,codename:s.codename,to:recipient.codename,ciphertext,details:`Encrypted message ${s.codename} → ${recipient.codename}`});
        return json(res,200,{ok:true,message:'Encrypted and delivered. Only the selected classmate can open it in this demo.'});
      }
      if (req.method==='POST' && url.pathname==='/api/stage') {
        const b=await readBody(req); if(safeText(b.roomCode,12).toUpperCase()!==roomCode || safeText(b.hostKey,16).toUpperCase()!==hostKey) return json(res,403,{error:'Host key or room code does not match.'});
        const next=safeText(b.active,20); if(!['market','secure','chat','wrap'].includes(next)) return json(res,400,{error:'Invalid activity.'}); active=next; emit({kind:'stage',details:`Host moved the workshop to ${next}`}); broadcast('update',{type:'stage'}); return json(res,200,{ok:true,active});
      }
      if (req.method==='POST' && url.pathname==='/api/reset') {
        const b=await readBody(req); if(safeText(b.roomCode,12).toUpperCase()!==roomCode || safeText(b.hostKey,16).toUpperCase()!==hostKey) return json(res,403,{error:'Host key or room code does not match.'});
        students.clear(); inbox.clear(); events.length=0; active='market'; startedAt=Date.now(); broadcast('update',{type:'reset'}); return json(res,200,{ok:true});
      }
      return json(res,404,{error:'Not found.'});
    } catch(e) { return json(res,400,{error:e.message||'Request failed.'}); }
  }
  let pathname=decodeURIComponent(url.pathname); if(pathname==='/') pathname='/index.html'; if(pathname==='/stage') pathname='/stage.html';
  const file=path.join(ROOT,pathname.replace(/^\/+/,'')); if(!file.startsWith(ROOT)){res.writeHead(403);return res.end('Forbidden');}
  fs.readFile(file,(err,data)=>{if(err){res.writeHead(404,{'Content-Type':'text/plain'});return res.end('Not found');} res.writeHead(200,{'Content-Type':htmlMime(path.extname(file)),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(data);});
});
server.listen(PORT,HOST,()=>console.log(`Secure or Not? classroom lab running at http://${HOST}:${PORT} | ROOM CODE (project): ${roomCode} | PRIVATE HOST KEY (do not project): ${hostKey}`));
