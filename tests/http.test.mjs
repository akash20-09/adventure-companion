import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const entry=fileURLToPath(new URL('../server.mjs',import.meta.url));
async function launch(dir) {
  const proc=spawn(process.execPath,[entry],{
    env:{...process.env,PORT:'0',ADVENTURE_DATA_DIR:dir,ADVENTURE_ENABLE_REALTIME:'0'},stdio:['ignore','pipe','pipe'],
  });
  const url=await new Promise((resolve,reject)=>{
    proc.stdout.on('data',(buffer)=>{
      const match=buffer.toString().match(/http:\/\/127\.0\.0\.1:\d+/);
      if (match) resolve(match[0]);
    });
    proc.stderr.on('data',(buffer)=>reject(new Error(buffer.toString())));
    proc.once('error',reject);
    proc.once('exit',(code)=>reject(new Error('Server exited '+code)));
  });
  return {proc,url};
}

test('HTTP workflow survives restart, rejects cross-origin calls, and serializes concurrent final-seat claims',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'riverrush-http-'));
  let running;
  async function stop() {
    if (!running || running.proc.exitCode!==null || running.proc.signalCode!==null) return;
    const closed=once(running.proc,'exit');
    running.proc.kill(); await closed;
  }
  try {
    running=await launch(dir);
    const base=running.url;
    const initial=await fetch(base+'/api/state');
    assert.equal(initial.status,200);
    const cookie=initial.headers.get('set-cookie').split(';')[0];
    assert.match(initial.headers.get('set-cookie'),/HttpOnly.*SameSite=Strict/);
    let view=await initial.json();
    const first=view.guest.id;
    let sequence=0;
    async function call(cmd,origin=running.url) {
      const res=await fetch(running.url+'/api/action',{
        method:'POST',headers:{'Content-Type':'application/json',Origin:origin,Cookie:cookie},body:JSON.stringify(cmd),
      });
      return {code:res.status,data:await res.json()};
    }
    function message(text,g=view.guest) {
      return {kind:'message',guest:g.id,revision:g.revision,text,key:'test-http-'+(++sequence)};
    }
    async function accept(cmd) {
      const {code,data}=await call(cmd);
      assert.equal(code,200,data.error);
      view=data.state;
    }
    async function quote() {
      for (const text of ['tomorrow','8','11 AM','yes']) await accept(message(text));
      return view.guest;
    }
    const one=await quote();
    await accept({kind:'newGuest'});
    const two=await quote();
    assert.notEqual(one.id,two.id);
    assert.equal((await call(message('yes',one),'https://unrelated.invalid')).code,403);
    const claims=await Promise.all([call(message('yes',one)),call(message('yes',two))]);
    assert.deepEqual(claims.map((row)=>row.code),[200,200]);
    const responses=claims.map((row)=>row.data.result.message.body);
    assert.equal(responses.filter((s)=>s.includes('Simulated booking confirmed.')).length,1);
    assert.equal(responses.filter((s)=>s.includes('Availability changed')).length,1);
    const owner=claims.find((r)=>r.data.state.guest.booking)?.data.state.guest.id;
    const foreign=await (await fetch(base+'/api/state')).json();
    assert.equal(foreign.operator.bookings.length,0);
    await stop();
    running=await launch(dir);
    const reopen=await fetch(running.url+'/api/state?guest='+owner,{headers:{Cookie:cookie}});
    const saved=await reopen.json();
    assert.equal(saved.operator.bookings.length,1);
    assert.equal(saved.guest.booking.party,8);
    assert.match(saved.guest.messages.at(-1).body,/10:30 AM/);
    assert.equal((await fetch(running.url+'/api/state?guest='+first,{headers:{Cookie:cookie}})).status,200);
    const voice=await fetch(running.url+'/api/voice',{method:'POST',headers:{'Content-Type':'application/json',Origin:running.url,Cookie:cookie},body:JSON.stringify({consent:true,sdp:'v=0'})});
    assert.equal(voice.status,503);
    assert.equal(saved.voiceEnabled,false);
  } finally {
    await stop();
    await rm(dir,{force:true,recursive:true});
  }
});
