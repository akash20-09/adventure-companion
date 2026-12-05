import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, openSync, writeFileSync, readFileSync, fsyncSync, closeSync, renameSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createState, execute, snapshot } from './public/engine.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const data = resolve(process.env.ADVENTURE_DATA_DIR || join(root,'.data'));
const apiKey = process.env.OPENAI_API_KEY;
const voiceEnabled = process.env.ADVENTURE_ENABLE_REALTIME === '1' && Boolean(apiKey);
const port = Number(process.env.PORT || 8765);
const staticFiles = {
  '/':['index.html','text/html; charset=utf-8'], '/app.mjs':['app.mjs','text/javascript; charset=utf-8'],
  '/engine.mjs':['engine.mjs','text/javascript; charset=utf-8'], '/language.mjs':['language.mjs','text/javascript; charset=utf-8'],
  '/voice.mjs':['voice.mjs','text/javascript; charset=utf-8'], '/style.css':['style.css','text/css; charset=utf-8'],
  '/river.jpg':['river.jpg','image/jpeg'],
};
const CSP = "default-src 'self'; img-src 'self' data:; connect-src 'self'; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'";
let lastCall = 0;
mkdirSync(data,{recursive:true,mode:0o700});

function save(file,state) {
  const temporary = file + '.' + randomBytes(8).toString('hex') + '.tmp';
  try {
    const fd = openSync(temporary,'wx',0o600);
    try { writeFileSync(fd,JSON.stringify(state)); fsyncSync(fd); }
    finally { closeSync(fd); }
    renameSync(temporary,file);
  } finally {
    rmSync(temporary,{force:true});
  }
}

function json(res, status, value) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(value));
}

async function body(req, limit) {
  const chunks = [];
  let size = 0, exceeded = false;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) exceeded = true;
    if (!exceeded) chunks.push(chunk);
  }
  if (exceeded) throw new Error('Request is too large.');
  return Buffer.concat(chunks).toString('utf8');
}

function session(req, res) {
  const saved = req.headers.cookie?.match(/(?:^|;\s*)river_session=([a-f0-9]{48})(?:;|$)/)?.[1];
  if (saved && existsSync(join(data,saved+'.json'))) return saved;
  const token = randomBytes(24).toString('hex');
  save(join(data,token+'.json'),createState(Date.now(),randomBytes(12).toString('hex')));
  res.setHeader('Set-Cookie','river_session='+token+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000');
  return token;
}

async function connectVoice(payload,res) {
  if (!voiceEnabled) return json(res,503,{error:'Realtime voice is disabled. Browser speech and text are available.'});
  if (payload.consent !== true || typeof payload.sdp !== 'string' || !payload.sdp.startsWith('v=0')) return json(res,400,{error:'Microphone consent and a valid voice offer are required.'});
  if (Date.now()-lastCall < 2500) return json(res,429,{error:'Wait a moment before reconnecting to voice.'});
  lastCall=Date.now();
  const form = new FormData();
  form.set('sdp',payload.sdp);
  form.set('session',JSON.stringify({
    type:'realtime', model:process.env.ADVENTURE_REALTIME_MODEL || 'gpt-realtime', output_modalities:['audio'],
    instructions:'Read only the authoritative reply I explicitly give you. Speak naturally and preserve quantities, dates, references, eligibility boundaries and status. Never call tools, infer availability, offer new facts or carry out booking actions.',
    audio:{input:{transcription:{model:'gpt-4o-mini-transcribe',
      prompt:'Multilingual Hindi, Hinglish or English from an Indian speaker enquiring about RiverRush Adventures rafting. Keep numbers and times faithful. Transcribe without translating.'},
      noise_reduction:{type:'near_field'},
      turn_detection:{type:'server_vad',threshold:0.55,prefix_padding_ms:300,silence_duration_ms:500,create_response:false,interrupt_response:true}},
    output:{voice:'marin'}},
  }));
  try {
    const provider = await fetch('https://api.openai.com/v1/realtime/calls',{
      method:'POST', headers:{Authorization:'Bearer '+apiKey},body:form,signal:AbortSignal.timeout(10000),
    });
    if (!provider.ok) return json(res,502,{error:'The Realtime provider could not start this call. Continue with text or browser speech.'});
    res.writeHead(200,{'Content-Type':'application/sdp'});
    res.end(await provider.text());
  } catch {
    if (!res.headersSent) json(res,502,{error:'Realtime voice could not connect. Continue with text or browser speech.'});
    else res.end();
  }
}

const server=createServer(async (req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',CSP);
  const listeningPort = server.address().port;
  const allowed = new Set(['127.0.0.1:'+listeningPort,'localhost:'+listeningPort]);
  if (!allowed.has(req.headers.host)) return json(res,403,{error:'This demo server is available on this computer only.'});
  const origin='http://'+req.headers.host;
  const url=new URL(req.url,origin);
  const path=url.pathname;
  if (req.method === 'GET' && Object.hasOwn(staticFiles,path)) {
    const [name,type]=staticFiles[path];
    const file=readFileSync(join(root,'public',name));
    res.writeHead(200,{'Content-Type':type});
    return res.end(path==='/' ? file.toString().replace('name="runtime" content="browser"','name="runtime" content="server"') : file);
  }
  if (req.method === 'POST' && (req.headers.origin !== origin || !req.headers['content-type']?.startsWith('application/json'))) {
    return json(res,403,{error:'Open the demo in your browser to make changes.'});
  }
  try {
    if (req.method === 'GET' && path === '/api/state') {
      const token=session(req,res);
      const state=JSON.parse(readFileSync(join(data,token+'.json'),'utf8'));
      return json(res,200,{...snapshot(state,url.searchParams.get('guest') || state.active),voiceEnabled});
    }
    if (req.method === 'POST' && (path === '/api/action' || path === '/api/voice')) {
      const cmd=JSON.parse(await body(req, path === '/api/voice' ? 70000 : 5000));
      if (!cmd || typeof cmd !== 'object' || Array.isArray(cmd)) throw new Error('Invalid request.');
      const token=session(req,res);
      if (path === '/api/voice') return await connectVoice(cmd,res);
      // A synchronous read/validate/replace commit prevents concurrent requests from reserving the same seats.
      const file=join(data,token+'.json');
      const state=JSON.parse(readFileSync(file,'utf8'));
      const now=Date.now();
      const version=state.version;
      const result=execute(state,cmd,now);
      if (state.version !== version) save(file,state);
      return json(res,200,{result,state:{...snapshot(state,result.id || cmd.guest || state.active,now),voiceEnabled}});
    }
    return json(res,404,{error:'Page unavailable.'});
  } catch (error) {
    const storageError=error && ('code' in error);
    if (storageError) console.error('Demo storage request failed:',error.code);
    if (!res.headersSent) json(res,storageError?500:400,{error:storageError?'Demo storage could not commit the change.':error.message});
  }
});
server.requestTimeout=15000;
server.on('error',(error)=>{
  console.error('Could not start the local demo server:',error.code || error.message);
  process.exitCode=1;
});
server.listen(port,'127.0.0.1',()=>console.log('Adventure Companion: http://127.0.0.1:'+server.address().port+' · Realtime '+(voiceEnabled?'configured':'off')));
