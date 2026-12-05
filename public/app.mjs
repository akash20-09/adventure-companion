import { addDays, money, prettyDate, prettyTime } from './language.mjs';
import { createState, execute, snapshot } from './engine.mjs';
import { browserSpeak, dictation, dictationAvailable, realtimeAvailable, realtimeConnect } from './voice.mjs';

const $ = (id) => document.getElementById(id);
const safe = (value='') => String(value ?? '').replace(/[&<>"']/g,(ch)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const icons = {
  waves:'<path d="M2 7c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2M2 12c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2M2 17c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2"/>',
  message:'<path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.6-3.2A7.5 7.5 0 1 1 20 11.5Z"/>',
  grid:'<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
  headphones:'<path d="M4 13v-1a8 8 0 0 1 16 0v1m-16 0h2a1 1 0 0 1 1 1v4H5a1 1 0 0 1-1-1zm16 0h-2a1 1 0 0 0-1 1v4h2a1 1 0 0 0 1-1z"/>',
  mic:'<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1m-7 8v3m-3 0h6"/>',
  send:'<path d="m4 12 15-7-5 15-3.5-6.5L4 12Zm6.5 1.5L19 5"/>',
  ticket:'<path d="M4 7h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4V7Zm10 0v2m0 3v2m0 3v2"/>',
  calendar:'<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M8 4v4m8-4v4M4 11h16m-12 4h2m4 0h2"/>',
};
for (const element of document.querySelectorAll('[data-icon]')) {
  element.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[element.dataset.icon]+'</svg>';
}

const serverMode=document.querySelector('meta[name="runtime"]').content==='server';
const stateKey='techfieast-adventure-v2';
let persistent=true, browserState, active, view, displayMessages='', busy=false, refreshing=false;
let section='inbox', selectedGuest, inventoryDate, dialogAction, cueSignature='', slotSignature='';
let voice, voiceConnection, dictationStop, dictationLocale;
const messageKey=()=>globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const roles={guest:'You',companion:'Companion',notice:'Operator update',staff:'Neha · Guest support'};
const timeLabel=(at)=>new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'}).format(at).toUpperCase();
const labelDate=(date)=> date ? prettyDate(date) : '—';
const labelTime=(time)=>time ? prettyTime(time) : '—';

try { active=sessionStorage.getItem(stateKey+'-guest') || undefined; } catch { /* File preview can run with storage restricted. */ }
function selectGuest(id) {
  active=id;
  try { sessionStorage.setItem(stateKey+'-guest',id); } catch { /* Session remains selected in memory. */ }
}

function getBrowser() {
  if (!persistent) return browserState ??= createState(Date.now(),messageKey());
  try {
    const raw=localStorage.getItem(stateKey);
    if (raw) {
      const saved=JSON.parse(raw);
      if (saved.schema===1) return browserState=saved;
    }
    browserState=createState(Date.now(),messageKey());
    localStorage.setItem(stateKey,JSON.stringify(browserState));
  } catch {
    persistent=false;
    browserState ??= createState(Date.now(),messageKey());
  }
  return browserState;
}

async function webRequest(path, cmd) {
  const r=await fetch(path,cmd?{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(cmd),signal:AbortSignal.timeout(8000),
  }:{signal:AbortSignal.timeout(8000)});
  const payload=await r.json();
  if (!r.ok) throw new Error(payload.error || 'Couldn’t complete the request.');
  return payload;
}

function localSnapshot(state, id=active) {
  return {...snapshot(state,state.people[id] ? id : state.active),voiceEnabled:false};
}

async function refresh() {
  if (busy || refreshing || $('operator-dialog').open || document.activeElement?.closest('.approved-form')) return;
  refreshing=true;
  try {
    if (serverMode) {
      try { view=await webRequest('/api/state'+(active?'?guest='+encodeURIComponent(active):'')); }
      catch (error) {
        if (!active || !/session unavailable/i.test(error.message)) throw error;
        view=await webRequest('/api/state');
      }
    } else view=localSnapshot(getBrowser());
    selectGuest(view.guest.id);
    render();
  } catch (error) {
    showError(error.message);
  } finally { refreshing=false; }
}

async function apply(cmd) {
  if (busy) throw new Error('Please wait for the last action to finish.');
  busy=true;
  const priorRefresh=refreshing;
  setControls();
  if (priorRefresh) {
    // A read already in flight may finish before we publish the committed update.
    while (refreshing) await new Promise((resolve)=>setTimeout(resolve,20));
  }
  try {
    if (serverMode) {
      const saved=await webRequest('/api/action',cmd);
      view=saved.state;
      selectGuest(view.guest.id);
      return saved.result;
    }
    const transaction=()=>{
      const state=structuredClone(getBrowser());
      const result=execute(state,cmd);
      if (persistent) localStorage.setItem(stateKey,JSON.stringify(state));
      browserState=state;
      view=localSnapshot(state,result.id || active);
      selectGuest(view.guest.id);
      return result;
    };
    return navigator.locks ? await navigator.locks.request(stateKey,transaction) : transaction();
  } finally {
    busy=false; render();
  }
}

const currentTab=()=>location.hash==='#operator' ? 'operator' : 'customer';
function showError(message, area=currentTab()) {
  const target=$(area+'-error');
  target.textContent=message || '';
  target.hidden=!message;
}
function setControls() {
  for (const button of document.querySelectorAll('.composer button[type="submit"],#suggestions button,#staff-link,#add-guest')) button.disabled=busy || !view;
}
function updateVoice(message) {
  if (typeof message==='string') {
    $('voice-status').textContent=message;
    $('voice-status').hidden=!message;
  }
  const running=Boolean(voice || voiceConnection || dictationStop);
  const button=$('voice-button');
  button.setAttribute('aria-pressed',String(running));
  button.setAttribute('aria-label',running?'Stop microphone':'Voice options');
  button.title=running?'Stop microphone':'Voice options';
  $('voice-label').textContent=voice?'Live voice connected':voiceConnection?'Connecting voice':dictationStop?'Browser dictation':view?.voiceEnabled?'Live voice available':'Text ready';
}

function render() {
  const tab=currentTab();
  $('customer-page').hidden=tab!=='customer';
  $('operator-page').hidden=tab!=='operator';
  for (const link of document.querySelectorAll('[data-tab]')) {
    if (link.dataset.tab===tab) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  if (!view) return;
  if (tab==='customer') renderCustomer();
  else renderOperator();
  setControls(); updateVoice();
}

function chips(guest) {
  if (guest.question==='cancel') return [['Keep booking','no'],['Cancel booking','yes']];
  if (guest.question==='eligibility') return [['Yes, everyone is 14–60','yes'],['No','no'],['Eligibility policy','What is the age policy?']];
  if (guest.question==='confirm' && guest.quote) return [[guest.mode==='booking'?'Confirm booking':'Confirm change','yes'],['Pick another time','no']];
  if (guest.question==='party') return [['5 guests','5'],['8 guests','8']];
  if (guest.question==='time') return view.slots.filter((s)=>s.status==='open' && (s.remaining>=guest.party || s.id===guest.booking?.slot)).map((s)=>[prettyTime(s.time),prettyTime(s.time)]);
  if (guest.booking?.status==='confirmed' && guest.mode==='support') return [['What to pack','What should I bring?'],['Reporting time','When should I arrive?'],['Reschedule','Reschedule my booking'],['Cancel booking','I want to cancel']];
  if (guest.booking?.status==='disrupted' && !guest.question) return [['Find a new departure','Reschedule my booking'],['Trip update','What is my booking status?']];
  if (guest.question==='date' && guest.messages.length>1) return [['Today','Today'],['Tomorrow','Tomorrow']];
  return [['Rafting tomorrow','I want to book rafting tomorrow'],['Check a full slot','5 guests tomorrow at 9 AM'],['Eligibility','What is the age policy?']];
}

function renderCustomer() {
  const g=view.guest, b=g.booking, tripConfirmed=b?.status==='confirmed';
  const messages=$('messages');
  const signature=g.id+':'+g.messages.at(-1)?.id;
  if (displayMessages!==signature) {
    const atBottom=messages.scrollHeight-messages.scrollTop-messages.clientHeight < 65 || !displayMessages.startsWith(g.id+':');
    messages.innerHTML=g.messages.map((m)=>'<article class="chat-message '+safe(m.role)+'"><div class="message-meta">'+roles[m.role]
      +'<span class="message-time">'+timeLabel(m.at)+'</span></div><div class="bubble">'+safe(m.body)+'</div></article>').join('');
    displayMessages=signature;
    if (atBottom || busy) messages.scrollTop=messages.scrollHeight;
  }
  const nextChips=JSON.stringify(chips(g));
  if (cueSignature!==nextChips) {
    cueSignature=nextChips;
    $('suggestions').innerHTML=chips(g).map(([label,text])=>'<button type="button" data-say="'+safe(text)+'">'+safe(label)+'</button>').join('');
  }
  $('chat-mode').textContent=tripConfirmed?'Your trip support · '+b.id:b?.status==='disrupted'?'Schedule change · replacement needed':'Fictional rafting operator';
  $('storage-label').textContent=serverMode?'Saved on this demo server':persistent?'Saved in this browser':'Saved for this open tab';
  $('phase').textContent=tripConfirmed?'Confirmed':b?.status==='disrupted'?'Needs reschedule':b?.status==='cancelled' && g.mode==='support'?'Cancelled':'Planning';
  $('phase').className='tag'+(b?.status==='disrupted'?' warn':'');
  const liveTerms=tripConfirmed && g.mode==='support';
  const rows=[['Activity','River rafting'],['Date',labelDate(liveTerms?b.date:g.date)],['Guests',(liveTerms?b.party:g.party) || '—'],
    ['Departure',labelTime(liveTerms?b.time:g.time)],['Demo total',liveTerms?money(b.total):g.party?money(g.party*view.policy.price):money(view.policy.price)+' / guest']];
  if (b) rows.push(['Booking reference',b.id]);
  const note=tripConfirmed && g.mode==='support' ? 'Meet '+view.policy.minutes+' minutes before departure at the '+view.policy.reporting+'.' :
    b?.status==='disrupted' ? 'Pick an available time to replace your cancelled departure.' : g.quote ? 'Seats are allocated when you confirm.' : '';
  $('trip-body').innerHTML='<dl class="detail-list">'+rows.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+safe(v)+'</dd></div>').join('')+'</dl>'
    +(note?'<p class="trip-note">'+safe(note)+'</p>':'');
  $('departure-date').textContent=(g.displayDate===view.tomorrow?'Tomorrow · ':g.displayDate===view.today?'Today · ':'')+labelDate(g.displayDate)+' · IST';
  const nextSlots=JSON.stringify(view.slots);
  if (slotSignature===nextSlots) return;
  slotSignature=nextSlots;
  $('customer-slots').innerHTML=view.slots.map((s)=>{
    const open=s.status==='open' && s.remaining>0;
    const status=s.status==='open' ? (open?s.remaining+' seats':'Full') : s.status==='cancelled'?'Cancelled':'Departed';
    return '<button class="slot-choice" type="button" data-time="'+safe(s.time)+'" '+(open?'':'disabled')+' aria-label="'+labelTime(s.time)+', '+status+'"><span>'+labelTime(s.time)
      +'</span><span class="tag '+(open?'':s.status==='departed'?'neutral':'warn')+'">'+status+'</span></button>';
  }).join('');
}

function rowStatus(text, warn=false) { return '<span class="tag'+(warn?' warn':'')+'">'+safe(text)+'</span>'; }
const button=(label,data,style='outline')=>'<button type="button" class="button small '+style+'" '+data+'>'+safe(label)+'</button>';
const guestName=(id)=>view.profiles.find((p)=>p.id===id)?.label || id;
const card=(title,body)=>'<section class="panel op-card"><h2>'+title+'</h2>'+body+'</section>';
const statusOf=(g)=>g.booking?.status==='confirmed'?'Confirmed':g.booking?.status==='disrupted'?'Reschedule needed':g.quote?'Quote ready':g.booking?.status==='cancelled'?'Cancelled':'Enquiry';

function renderOperator() {
  const {people,bookings,followups,events,inventory}=view.operator;
  const confirmed=bookings.filter((b)=>b.status==='confirmed');
  const enquiries=people.filter((g)=>g.messages.some((m)=>m.role==='guest'));
  const items=[['Enquiries',enquiries.length],['Confirmed bookings',confirmed.length],['Open follow-ups',followups.filter((x)=>x.status!=='resolved').length],
    ['Confirmed value · demo',money(confirmed.reduce((t,b)=>t+b.total,0))]];
  $('metrics').innerHTML=items.map(([label,value])=>'<div class="panel metric"><span>'+label+'</span><strong>'+value+'</strong></div>').join('');
  $('guest-profiles').innerHTML=view.profiles.map((p)=>'<option value="'+safe(p.id)+'" '+(p.id===active?'selected':'')+'>'+safe(p.label)+'</option>').join('');
  for (const tab of document.querySelectorAll('[data-section]')) tab.setAttribute('aria-pressed',String(tab.dataset.section===section));
  const surface=$('operator-content');
  if (section==='inbox') {
    let selected=enquiries.find((g)=>g.id===selectedGuest) || enquiries[0];
    selectedGuest=selected?.id;
    const list=enquiries.map((g)=>'<button type="button" class="op-guest" data-view-guest="'+safe(g.id)+'" aria-pressed="'+(g.id===selectedGuest)+'"><div class="row-title"><strong>'
      +safe(g.label)+'</strong>'+rowStatus(statusOf(g),g.booking?.status==='disrupted')+'</div><small>'+safe(g.messages.filter((m)=>m.role==='guest').at(-1)?.body)+'</small></button>').join('');
    const thread=selected?'<div class="row-title"><p>'+safe(selected.label)+'</p>'+rowStatus(statusOf(selected))+'</div><p class="subtle">'
      +labelDate(selected.date)+' · '+(selected.party ?? '—')+' guests · '+labelTime(selected.time)+'</p><div class="operator-thread">'
      +selected.messages.map((m)=>'<div class="op-row"><strong>'+safe(m.role==='guest'?'Guest':roles[m.role])+'</strong> <span class="subtle">'+timeLabel(m.at)+'</span><p>'+safe(m.body)+'</p></div>').join('')
      +'</div>':'<p class="subtle">The conversation will appear after a guest sends their first message.</p>';
    surface.innerHTML='<div class="operator-grid">'+card('Guest enquiries',list || '<p class="subtle">No enquiries yet.</p>')+card('Conversation',thread)+'</div>';
    const inspector=surface.querySelector('.operator-thread');
    if (inspector) inspector.scrollTop=inspector.scrollHeight;
  } else if (section==='bookings') {
    const commitments=bookings.map((b)=>'<div class="op-row"><div class="row-title"><strong>'+safe(b.id)+' · '+safe(guestName(b.person))+'</strong>'+rowStatus(b.status,b.status==='disrupted')+'</div>'
      +'<p class="subtle">'+labelDate(b.date)+' · '+labelTime(b.time)+' · '+b.party+' guests · '+money(b.total)+'</p></div>').join('');
    const trail=events.map((event)=>'<div class="op-row"><div class="row-title"><strong>'+safe(event.type)+'</strong><span class="subtle">'+timeLabel(event.at)+'</span></div>'
      +'<p>'+safe(event.detail)+'</p><span class="subtle">'+safe(guestName(event.person))+'</span></div>').join('');
    surface.innerHTML='<div class="operator-grid">'+card('Simulated commitments',commitments || '<p class="subtle">Confirmed and changed reservations will appear here.</p>')
      +card('Activity log',trail || '<p class="subtle">Quotes, bookings and guest notifications will appear here.</p>')+'</div>';
  } else if (section==='tasks') {
    const tasks=followups.map((f)=>{
      const attr=' data-task="'+safe(f.id)+'" ';
      const actions=f.status==='resolved'?'': '<div class="button-group">'+(f.status==='open'?button('Start follow-up',attr+'data-task-action="claim"'):'')
        +button('Reply to guest',attr+'data-task-action="reply"')+button('Resolve',attr+'data-task-action="resolve"')+'</div>';
      return '<div class="op-row"><div class="row-title"><strong>'+safe(f.id)+' · '+safe(f.reason)+'</strong>'+rowStatus(f.status,f.status!=='resolved')+'</div><p>'
        +safe(guestName(f.person))+' · '+safe(f.assignee)+'</p><p class="subtle">'+safe(f.detail)+'</p>'+(f.resolution?'<p class="subtle">Resolution · '+safe(f.resolution)+'</p>':'')+actions+'</div>';
    }).join('');
    surface.innerHTML=card('Assigned follow-ups',tasks || '<p class="subtle">Staff requests, exceptions and cancelled departure follow-ups appear here.</p>');
  } else {
    inventoryDate=inventoryDate in inventory?inventoryDate:view.guest.displayDate;
    inventoryDate=inventoryDate in inventory?inventoryDate:view.tomorrow;
    const options=Object.keys(inventory).map((d)=>'<option value="'+d+'" '+(d===inventoryDate?'selected':'')+'>'+labelDate(d)+'</option>').join('');
    const rows=inventory[inventoryDate].map((s)=>{
      const attr=' data-slot="'+safe(s.time)+'" ';
      return '<div class="op-row"><div class="row-title"><strong>'+labelTime(s.time)+' IST</strong>'+rowStatus(s.status==='open'?s.remaining+' seats open':s.status,s.status==='cancelled')+'</div>'
        +'<p class="subtle">'+s.booked+' booked · '+s.capacity+' demo capacity</p>'
        +(s.status==='departed'?'':'<div class="button-group">'+button('Set capacity',attr+'data-slot-action="capacity"')
          +button(s.status==='cancelled'?'Reopen departure':'Cancel departure',attr+'data-slot-action="'+(s.status==='cancelled'?'restore':'cancel')+'"',s.status==='cancelled'?'outline':'danger')+'</div>')+'</div>';
    }).join('');
    const p=view.policy;
    surface.innerHTML='<div class="operator-grid">'+card('Manage departures','<label class="dialog-label" for="inventory-date">Departure date</label><select id="inventory-date">'+options+'</select>'+rows)
      +card('Operator-approved information','<p class="subtle">Revision '+p.revision+' · '+safe(p.rules)+' · '+money(p.price)+' per guest</p>'
        +'<form class="approved-form" id="approved-form"><label>Packing checklist<textarea name="packing" rows="2" required maxlength="200">'+safe(p.packing)+'</textarea></label>'
        +'<label>Reporting point<input name="reporting" value="'+safe(p.reporting)+'" required maxlength="120"></label><label>Minutes before departure'
        +'<input name="minutes" type="number" min="5" max="120" required value="'+p.minutes+'"></label><label>Schedule advisory<textarea name="advisory" rows="2" required maxlength="240">'+safe(p.advisory)
        +'</textarea></label><button class="button primary" type="submit">Approve and save</button></form>')+'</div>';
  }
}

async function sendMessage(text, expected, fromVoice=false) {
  if (!view || !text.trim()) return null;
  showError('');
  const guest=expected?.guest ?? view.guest.id;
  const revision=expected?.revision ?? view.guest.revision;
  if (guest!==view.guest.id) return null;
  try {
    const result=await apply({kind:'message',guest,revision,text:text.trim(),key:messageKey()});
    if (!fromVoice && voice) voice.speak(result.message?.body,result.lang);
    if (!fromVoice && !voice && dictationLocale) browserSpeak(result.message?.body,dictationLocale);
    return result;
  } catch (error) {
    showError(error.message,'customer');
    await refresh();
    return null;
  }
}

$('chat-form').addEventListener('submit',async (event)=>{
  event.preventDefault();
  const input=$('chat-input'), text=input.value;
  const result=await sendMessage(text);
  if (result && input.value===text) input.value='';
  if (currentTab()==='customer') input.focus({preventScroll:true});
});
$('suggestions').addEventListener('click',(event)=>{
  const chip=event.target.closest('[data-say]');
  if (chip) sendMessage(chip.dataset.say);
});
$('staff-link').addEventListener('click',()=>sendMessage('I’d like to talk to staff'));
$('customer-slots').addEventListener('click',(event)=>{
  const button=event.target.closest('[data-time]');
  if (!button || !view || busy) return;
  const time=prettyTime(button.dataset.time);
  const date=view.guest.displayDate;
  sendMessage(view.guest.date===date ? time : date+' at '+time);
});

function openAction(action,title,copy,label,value='', submit='Save') {
  const input=$('operator-action-input');
  dialogAction=action;
  $('operator-dialog-title').textContent=title;
  $('operator-dialog-copy').textContent=copy;
  $('operator-action-label').textContent=label;
  $('operator-action-submit').textContent=submit;
  input.type=action.action==='capacity'?'number':'text';
  input.min='0'; input.max='12';
  input.maxLength=action.action==='cancel'?240:400;
  input.value=value;
  $('operator-send').checked=false;
  $('operator-send-label').hidden=action.action!=='resolve';
  $('dialog-error').hidden=true;
  $('operator-dialog').showModal();
}

$('operator-dialog-close').addEventListener('click',()=>$('operator-dialog').close());
$('operator-action').addEventListener('submit',async (event)=>{
  event.preventDefault();
  const value=$('operator-action-input').value;
  const submitted={...dialogAction,guest:active,note:value,send:$('operator-send').checked};
  if (submitted.action==='capacity') submitted.capacity=Number(value);
  $('operator-action-submit').disabled=true;
  try { await apply(submitted); $('operator-dialog').close(); }
  catch (error) { $('dialog-error').textContent=error.message; $('dialog-error').hidden=false; }
  finally { $('operator-action-submit').disabled=false; }
});

async function operatorAction(cmd) {
  showError('','operator');
  try { await apply({...cmd,guest:active}); }
  catch (error) { showError(error.message,'operator'); await refresh(); }
}
document.querySelector('.operator-tabs').addEventListener('click',(event)=>{
  const tab=event.target.closest('[data-section]');
  if (!tab) return;
  section=tab.dataset.section; render();
  document.querySelector('[data-section="'+section+'"]').focus({preventScroll:true});
});
$('guest-profiles').addEventListener('change',async (event)=>{
  stopVoice();
  selectGuest(event.target.value);
  await refresh();
  $('guest-profiles').focus({preventScroll:true});
});
$('add-guest').addEventListener('click',async ()=>{
  if (voice || voiceConnection || dictationStop) stopVoice();
  await operatorAction({kind:'newGuest'});
});
$('operator-content').addEventListener('change',(event)=>{
  if (event.target.id==='inventory-date') {
    inventoryDate=event.target.value; render(); $('inventory-date')?.focus({preventScroll:true});
  }
});
$('operator-content').addEventListener('submit',async (event)=>{
  if (event.target.id!=='approved-form') return;
  event.preventDefault();
  const values=Object.fromEntries(new FormData(event.target));
  values.minutes=Number(values.minutes);
  await operatorAction({kind:'policy',...values});
});
$('operator-content').addEventListener('click',(event)=>{
  const row=event.target.closest('[data-view-guest],[data-task-action],[data-slot-action]');
  if (!row || busy) return;
  const {viewGuest,task,taskAction,slot,slotAction}=row.dataset;
  if (viewGuest) { selectedGuest=viewGuest; render(); return; }
  if (task) {
    const command={kind:'followup',task,action:taskAction};
    if (taskAction==='claim') return operatorAction(command);
    if (taskAction==='reply') openAction(command,'Reply in guest chat','The message appears as Neha · Guest support.','Guest message','','Send reply');
    else openAction(command,'Resolve '+task,'Record the outcome for this assigned follow-up.','Resolution note','','Resolve follow-up');
    return;
  }
  const command={kind:'slot',date:inventoryDate,time:slot,action:slotAction};
  const departure=view.operator.inventory[inventoryDate].find((x)=>x.time===slot);
  if (slotAction==='capacity') openAction(command,'Set demo capacity',labelDate(inventoryDate)+' · '+labelTime(slot)+'. Existing confirmed bookings keep their seats.','Total seats',String(departure.capacity));
  else if (slotAction==='cancel') openAction(command,'Cancel '+labelTime(slot)+' departure',departure.booked
    ? 'This sends a notice to affected guests and opens a rescheduling follow-up.'
    : 'This closes the slot and removes it from availability for new bookings.','Guest-facing reason','','Cancel departure');
  else operatorAction(command);
});

function stopVoice() {
  voiceConnection?.abort();
  voice?.close();
  dictationStop?.();
  voiceConnection=null; voice=null; dictationStop=null; dictationLocale=null;
  globalThis.speechSynthesis?.cancel();
  updateVoice('Microphone stopped.');
}
$('voice-button').addEventListener('click',()=>{
  if (voice || voiceConnection || dictationStop) return stopVoice();
  $('voice-consent').checked=false;
  $('live-voice').disabled=true;
  $('browser-voice').disabled=true;
  $('voice-explainer').textContent=view?.voiceEnabled && realtimeAvailable
    ? 'Live voice supports back-and-forth conversation and interruptions. Use browser dictation if you prefer to review your words before sending.'
    : 'Use browser dictation when supported, or type in the chat. OpenAI Realtime is unavailable in this preview.';
  $('voice-dialog').showModal();
});
$('voice-consent').addEventListener('change',()=>{
  const canUse=$('voice-consent').checked;
  $('live-voice').disabled=!(canUse && view?.voiceEnabled && realtimeAvailable);
  $('browser-voice').disabled=!(canUse && dictationAvailable);
});
$('browser-voice').addEventListener('click',()=>{
  if (!$('voice-consent').checked || !dictationAvailable) return;
  const locale=$('voice-language').value==='hi-IN'?'hi-IN':'en-IN';
  $('voice-dialog').close();
  try {
    globalThis.speechSynthesis?.cancel();
    dictationLocale=locale;
    dictationStop=dictation({locale,onStatus:updateVoice,onText:(text)=>{
      $('chat-input').value=text; $('chat-input').focus();
      updateVoice('Review the transcript and press Send. Replies can be read aloud by your browser.');
    },onClose:()=>{dictationStop=null;updateVoice();}});
    updateVoice('Starting browser dictation…');
  } catch {
    updateVoice('Browser dictation is unavailable. You can keep typing.');
  }
});
$('live-voice').addEventListener('click',async ()=>{
  if (!$('voice-consent').checked || !view?.voiceEnabled || !realtimeAvailable) return;
  $('voice-dialog').close();
  const connection=new AbortController();
  voiceConnection=connection;
  updateVoice('Connecting to OpenAI Realtime…');
  try {
    const connected=await realtimeConnect({
      audio:$('voice-audio'),locale:$('voice-language').value,signal:connection.signal,
      onText:(text,expected)=>sendMessage(text,expected,true),
      onSpeechStart:()=>({guest:view.guest.id,revision:view.guest.revision}),
      onStatus:updateVoice,onClose:(message)=>{voice=null;voiceConnection=null;updateVoice(message);},
    });
    if (connection.signal.aborted) return connected.close();
    voice=connected;
    voiceConnection=null;
    updateVoice('Live voice connected. Speak naturally. You can interrupt while it’s talking.');
  } catch (error) {
    if (!connection.signal.aborted) updateVoice(error.name==='NotAllowedError'?'Microphone access was declined. You can keep typing.':error.message);
  }
});
window.addEventListener('hashchange',()=>{
  if (currentTab()==='operator' && (voice || voiceConnection || dictationStop || dictationLocale)) stopVoice();
  render();
});
window.addEventListener('pagehide',()=>{
  if (voice || voiceConnection || dictationStop || dictationLocale) stopVoice();
});
window.addEventListener('storage',(event)=>{if (event.key===stateKey && !serverMode) refresh();});
document.addEventListener('visibilitychange',()=>{ if (!document.hidden) refresh(); });
setInterval(()=>{ if (!document.hidden && currentTab()==='customer') refresh(); },3500);
refresh();
