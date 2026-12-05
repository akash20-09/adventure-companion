import test from 'node:test';
import assert from 'node:assert/strict';
import {createState,execute,snapshot,slotsFor} from '../public/engine.mjs';
import {dateKey,interpret} from '../public/language.mjs';

const morning=Date.parse('2026-12-05T02:30:00Z');
const tomorrow='2026-12-06';
function desk(now=morning) {
  return {state:createState(now),now,sequence:0};
}
function send(d,text,at=d.now,guest=d.state.active) {
  return execute(d.state,{kind:'message',text,guest,key:'test-message-'+(++d.sequence),revision:d.state.people[guest].revision},at).message.body;
}
function run(d,texts,guest=d.state.active) {
  return texts.map((text)=>send(d,text,d.now,guest));
}
function person(d) { return d.state.people[d.state.active]; }
const action=(d,cmd)=>execute(d.state,cmd,d.now);
const booked=(d)=>Object.values(d.state.bookings);
const open=(d)=>Object.values(d.state.followups).filter((f)=>f.status!=='resolved');
function quote(d,n=5, time='11 AM') { return run(d,['Book rafting tomorrow',String(n),time,'yes']).at(-1); }
function book(d,n=5,time='11 AM') { quote(d,n,time); return send(d,'yes'); }

test('reported typo and one-word replies recreate the intended conversation',()=>{
  const d=desk();
  const replies=run(d,['i want to book river rafting tommorow','5','11 AM','yes','yes']);
  assert.match(replies[0],/How many guests/);
  assert.match(replies[1],/For 5 guests/);
  assert.match(replies[2],/ages 14–60/);
  assert.match(replies[3],/Confirm this simulated booking/);
  assert.match(replies[4],/confirmed.*5 guests/s);
  assert.match(replies[4],/10:30 AM IST/);
  assert.equal(open(d).length,0);
  assert.equal(booked(d)[0].date,tomorrow);
});

test('the price question and an early departure preference both accept short context replies',()=>{
  const d=desk();
  assert.match(send(d,'How much does it cost?'),/How many guests/);
  assert.match(send(d,'5'),/Which day/);
  assert.equal(person(d).party,5);
  assert.match(send(d,'11 AM'),/Which day/);
  assert.match(send(d,'Tomorrow'),/Are all 5 guests/);
  assert.equal(person(d).time,'11:00');
});

test('today and tomorrow have independent dated inventory and IST rollover',()=>{
  const d=desk();
  run(d,['today','8','11 AM','yes','yes']);
  assert.equal(slotsFor(d.state,'2026-12-05',d.now)[1].remaining,0);
  assert.equal(slotsFor(d.state,tomorrow,d.now)[1].remaining,8);
  assert.equal(dateKey('2026-12-05T18:29:59Z'),'2026-12-05');
  assert.equal(dateKey('2026-12-05T18:30:00Z'),tomorrow);
});

test('ambiguous Hindi kal clarifies date and keeps group, written Hindi and Hinglish short replies work',()=>{
  const d=desk();
  assert.match(send(d,'कल पाँच लोग राफ्टिंग'),/can mean yesterday or tomorrow/);
  assert.match(send(d,'tomorrow'),/5 guests/);
  assert.match(send(d,'ग्यारह बजे'),/age 14–60/);
  assert.match(send(d,'हाँ'),/Demo booking confirm/);
  assert.match(send(d,'haan'),/confirmed/);
});

test('invalid and past dates, contradictory date and time, and late same-day slots fail closed',()=>{
  const d=desk(Date.parse('2026-12-05T13:30:00Z'));
  assert.match(send(d,'book rafting tomorrow or today'),/single date/);
  assert.match(send(d,'book 2026-02-30'),/single date/);
  assert.match(send(d,'5 people today at 11 AM'),/already departed/);
  assert.match(send(d,'11 AM or 2 PM'),/one departure/);
  assert.match(send(d,'yesterday'),/bookable dates/);
  assert.equal(booked(d).length,0);
});

test('full slots offer same-day alternatives without allocating seats',()=>{
  const d=desk();
  const reply=send(d,'5 guests tomorrow at 9 AM');
  assert.match(reply,/9 AM is full.*11 AM.*2 PM/s);
  assert.equal(booked(d).length,0);
  assert.equal(open(d).length,0);
  assert.equal(d.state.events[0].type,'Alternative offered');
});

test('group increase after quote rechecks capacity and requires fresh eligibility and confirmation',()=>{
  const d=desk();
  quote(d,6);
  assert.match(send(d,'Our group grew from six to nine'),/has 8 seats.*2 PM/);
  assert.equal(person(d).quote,null);
  assert.match(send(d,'2 PM'),/all 9 guests/);
  assert.match(send(d,'yes'),/₹7,200/);
  assert.match(send(d,'yes'),/confirmed/);
  assert.equal(booked(d)[0].party,9);
});

test('operator capacity reduction between quote and commit returns a new choice',()=>{
  const d=desk();
  quote(d);
  action(d,{kind:'slot',date:tomorrow,time:'11:00',action:'capacity',capacity:4});
  assert.match(send(d,'yes'),/Availability changed.*4 seats.*2 PM/s);
  assert.equal(booked(d).length,0);
});

test('two guest sessions requesting the last seats cannot overbook',()=>{
  const d=desk();
  const first=d.state.active;
  quote(d,8);
  action(d,{kind:'newGuest'});
  const second=d.state.active;
  quote(d,8);
  assert.match(send(d,'yes',d.now,first),/confirmed/);
  assert.match(send(d,'yes',d.now,second),/Availability changed/);
  assert.equal(booked(d).length,1);
  assert.equal(slotsFor(d.state,tomorrow,d.now)[1].remaining,0);
});

test('stale revision and duplicate message replay have no duplicate messages or commitments',()=>{
  const d=desk();
  quote(d);
  const cmd={kind:'message',text:'yes',key:'once-key-123',revision:person(d).revision};
  const first=action(d,cmd);
  const count=person(d).messages.length;
  assert.deepEqual(action(d,cmd),first);
  assert.equal(person(d).messages.length,count);
  assert.throws(()=>action(d,{...cmd,key:'stale-key-123'}),/conversation changed/);
  assert.match(send(d,'yes'),/already confirmed/);
  assert.equal(booked(d).length,1);
});

test('negative and unexpected replies never convert a quote or open routine follow-ups',()=>{
  const d=desk();
  assert.match(send(d,'sdjhbcibw'),/RiverRush/);
  quote(d);
  for (const text of ['maybe','is it confirmed?','yes, but don’t book','would it be confirmed?']) send(d,text);
  assert.equal(booked(d).length,0);
  assert.equal(open(d).length,0);
});

test('eligibility refusal and safety exception are distinct; unresolved safety prevents a quote',()=>{
  const d=desk();
  run(d,['book tomorrow','5','11 AM']);
  assert.match(send(d,'One guest is a 12 year old'),/outside the published/);
  assert.match(send(d,'no'),/outside the demo age range/);
  assert.equal(open(d).length,0);
  assert.match(send(d,'I have asthma'),/assig(ned|ning) to Neha/i);
  assert.match(send(d,'11 AM'),/reviewing FU-/);
  assert.equal(booked(d).length,0);
});

test('a cancellation clears seats only after clear confirmation and permits a new booking',()=>{
  const d=desk();
  book(d);
  assert.match(send(d,'What is your cancellation policy?'),/applies no cancellation charges/);
  assert.equal(booked(d)[0].status,'confirmed');
  assert.match(send(d,'Cancel my booking'),/Please say/);
  assert.match(send(d,'no'),/kept/);
  assert.equal(slotsFor(d.state,tomorrow,d.now)[1].remaining,3);
  run(d,['cancel my booking','yes']);
  assert.equal(slotsFor(d.state,tomorrow,d.now)[1].remaining,8);
  assert.match(book(d,6),/confirmed/);
  assert.deepEqual(booked(d).map((b)=>b.status),['cancelled','confirmed']);
});

test('reschedule and group edit preserve one booking reference and release old inventory atomically',()=>{
  const d=desk();
  book(d);
  const id=booked(d)[0].id;
  assert.match(send(d,'make it 7 people'),/all 7 guests/);
  run(d,['yes','yes']);
  assert.equal(booked(d)[0].party,7);
  assert.match(send(d,'Reschedule my booking'),/Which time works/);
  assert.match(send(d,'2 PM'),/Confirm this change/);
  assert.match(send(d,'yes'),/updated/);
  assert.equal(booked(d).length,1);
  assert.equal(booked(d)[0].id,id);
  assert.deepEqual(slotsFor(d.state,tomorrow,d.now).map((s)=>s.remaining),[0,8,5]);
});

test('operator cancellation notifies a booked guest and self-service reschedule closes its task',()=>{
  const d=desk();
  book(d);
  const id=booked(d)[0].id;
  action(d,{kind:'slot',date:tomorrow,time:'11:00',action:'cancel',note:'Guide cancelled this simulated departure.'});
  assert.equal(booked(d)[0].status,'disrupted');
  assert.match(person(d).messages.at(-1).body,/Guide cancelled.*2 PM/s);
  assert.equal(open(d).length,1);
  run(d,['2 PM','yes']);
  assert.equal(booked(d)[0].status,'confirmed');
  assert.equal(booked(d)[0].id,id);
  assert.equal(open(d).length,0);
  assert.equal(d.state.events.filter((e)=>e.type==='Schedule notice sent').length,1);
});

test('guest conversation, booking and operator evidence survive serialization and reopen',()=>{
  const d=desk(); book(d);
  const reloaded=JSON.parse(JSON.stringify(d.state));
  const mirror={...d,state:reloaded};
  assert.match(send(mirror,'What should I bring?'),/RR-1001.*towel.*10:30 AM/s);
  const record=snapshot(reloaded,reloaded.active,d.now);
  assert.equal(record.guest.booking.party,5);
  assert.equal(record.operator.bookings.length,1);
  assert.ok(record.operator.events.some((e)=>e.type==='Guest instructions sent'));
});

test('explicit staff request is assigned, deduplicated, replied to and closed',()=>{
  const d=desk();
  run(d,['talk to staff','can a real person help?']);
  assert.equal(open(d).length,1);
  const task=open(d)[0].id;
  action(d,{kind:'followup',task,action:'claim'});
  assert.equal(open(d)[0].status,'in progress');
  action(d,{kind:'followup',task,action:'reply',note:'We have reviewed your demo enquiry.'});
  assert.equal(person(d).messages.at(-1).role,'staff');
  action(d,{kind:'followup',task,action:'resolve',note:'Answered in chat.'});
  assert.equal(open(d).length,0);
});

test('expired quotes and updated operator-approved information require fresh acceptance',()=>{
  const d=desk();
  quote(d);
  assert.match(send(d,'yes',d.now+10*60_000),/refreshed the quote/);
  assert.equal(booked(d).length,0);
  d.now+=10*60_000;
  action(d,{kind:'policy',packing:'A dry bag and towel.',reporting:'Demo North Desk',minutes:45,advisory:'A schedule notice will appear here.'});
  assert.match(send(d,'yes'),/refreshed the quote/);
  assert.match(send(d,'yes'),/dry bag and towel.*Demo North Desk at 10:15 AM/s);
});

test('plain negative number and age/time never become a party size',()=>{
  assert.equal(interpret('-5 people',tomorrow,'party').party,-5);
  assert.equal(interpret('11 AM',tomorrow,'party').party,null);
  assert.equal(interpret('12 years old',tomorrow,'party').party,null);
});

test('discount handoff closes pending consent and fresh terms can be accepted',()=>{
  const d=desk();
  quote(d);
  assert.match(send(d,'Any discount?'),/FU-001/);
  send(d,'yes');
  assert.equal(booked(d).length,0);
  assert.equal(person(d).quote,null);
  assert.match(send(d,'11 AM'),/₹4,000/);
  assert.match(send(d,'yes'),/confirmed/);
});

test('a departed booking cannot be moved, including a change already quoted',()=>{
  const d=desk();
  book(d);
  d.now=Date.parse(tomorrow+'T10:59:00+05:30');
  assert.match(send(d,'move my booking to 2 PM'),/Confirm this change/);
  d.now+=60_000;
  assert.match(send(d,'yes'),/already departed/);
  assert.match(send(d,'move my booking to 2 PM'),/already departed/);
  assert.equal(booked(d)[0].time,'11:00');
  assert.equal(slotsFor(d.state,tomorrow,d.now)[2].remaining,12);
});

test('kal clarification accepts haan and retains group and departure',()=>{
  const d=desk();
  assert.match(send(d,'kal paanch log gyarah baje'),/tomorrow/);
  assert.match(send(d,'haan'),/14–60/);
  assert.equal(person(d).date,tomorrow);
  assert.equal(person(d).party,5);
  assert.equal(person(d).time,'11:00');
});

test('a health curveball and stated age cannot authorize a booking',()=>{
  const d=desk(); quote(d);
  assert.match(send(d,'Our youngest is 11'),/outside the published/);
  assert.equal(person(d).eligible,false);
  assert.match(send(d,'Can I join with a pacemaker?'),/guide’s review/);
  send(d,'yes');
  assert.equal(booked(d).length,0);
});

test('approved reporting changes notify confirmed guests once and update their reminder',()=>{
  const d=desk(); book(d);
  const cmd={kind:'policy',packing:d.state.policy.packing,reporting:'North jetty',minutes:45,advisory:d.state.policy.advisory};
  action(d,cmd); action(d,cmd);
  assert.equal(person(d).messages.filter((m)=>m.role==='notice').length,1);
  assert.match(person(d).messages.at(-1).body,/North jetty at 10:15 AM/);
  const trip=snapshot(d.state,undefined,Date.parse(tomorrow+'T10:16:00+05:30')).guest.trip;
  assert.equal(trip.reminder,'Check-in is due now');
});
