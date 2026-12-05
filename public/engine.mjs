import { addDays, applyInterpretation, dateKey, interpret, money, prettyDate, prettyTime, timeAt } from './language.mjs';

export const departures = ['09:00', '11:00', '14:00'];
export const operator = 'RiverRush Adventures';
const STAFF = 'Neha · Guest support';
const QUOTE_MS = 10 * 60_000;
const labels = ['Aarav', 'Meera', 'Kabir', 'Isha'];
const welcome = 'Hi, I’m your Adventure Companion. I can check RiverRush rafting slots, book a demo trip, and help you get ready. When would you like to go?';
const lead = {operator, price:800, minAge:14, maxAge:60, revision:1, reporting:'RiverRush welcome desk · Demo Base Camp', minutes:30,
  packing:'Booking reference, a change of clothes, a towel and water.',
  rules:'Ages 14–60 for this fictional trip. The guide makes the final on-site assessment.',
  advisory:'Schedule updates are posted in this chat when the operator publishes them.'};

function addProfile(state, now) {
  const id = 'G-' + String(++state.nextGuest).padStart(2,'0');
  state.people[id] = {
    id, label:labels[(state.nextGuest-1) % labels.length] + ' · ' + id, created:now, updated:now, lang:'en', revision:0,
    question:'date', date:null, time:null, preferred:null, party:null, eligible:null, quote:null, mode:'booking', lastBooking:null,
    messages:[{id:id+'-welcome', role:'companion', body:welcome, at:now}], requests:{},
  };
  state.active = id;
}

export function createState(now = Date.now(), scope = '') {
  const state = {schema:1, version:0, scope, nextGuest:0, nextBooking:1000, nextFollowup:0, nextMessage:0,
    policy:{...lead}, inventory:{}, people:{}, bookings:{}, followups:{}, events:[]};
  addProfile(state, now);
  return state;
}

function push(state, person, role, body, now) {
  const message = {id:'M-' + ++state.nextMessage, role, body, at:now};
  person.messages.push(message);
  person.updated = now;
  return message;
}

function audit(state, person, type, detail, now) {
  state.events.unshift({person:person.id, type, detail, at:now});
}

function followup(state, person, reason, detail, now) {
  const open = Object.values(state.followups).find((f) => f.person === person.id && f.reason === reason && f.status !== 'resolved');
  if (open) return open;
  const id = 'FU-' + String(++state.nextFollowup).padStart(3,'0');
  const task = {id, person:person.id, reason, detail, at:now, status:'open', assignee:STAFF, resolution:''};
  state.followups[id] = task;
  audit(state,person,'Follow-up assigned',id + ' · ' + reason,now);
  return task;
}

function resolveDisruption(state, person, now) {
  for (const item of Object.values(state.followups)) {
    if (item.person === person.id && item.reason === 'Operator cancellation' && item.status !== 'resolved') {
      item.status = 'resolved';
      item.resolution = 'Guest selected and confirmed a replacement.';
      audit(state,person,'Follow-up resolved',item.id + ' · ' + item.resolution,now);
    }
  }
}

function bookingOf(state, person) {
  return state.bookings[person.lastBooking] || null;
}

export function slotsFor(state, date, now, own = null) {
  return departures.map((time,index) => {
    const id = date + '/' + time;
    const saved = state.inventory[id] ?? {};
    const capacity = saved.capacity ?? [0,8,12][index];
    const booked = Object.values(state.bookings)
      .filter((b) => b.slot === id && b.status === 'confirmed' && b.id !== own)
      .reduce((sum,b) => sum + b.party,0);
    const status = saved.cancelled ? 'cancelled' : timeAt(date,time) <= now ? 'departed' : 'open';
    return {id,time,date,status,capacity,booked,remaining:status === 'open' ? Math.max(0,capacity - booked) : 0};
  });
}

function durationLabel(now) {
  return new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'}).format(now).toUpperCase();
}

function prep(policy, time) {
  const at = time ? new Date(Date.parse('2000-01-01T'+time+':00Z') - policy.minutes * 60_000).toISOString().slice(11,16) : '';
  return 'Bring ' + policy.packing.replace(/^./, (s)=>s.toLowerCase()) + '\nMeet at ' + policy.reporting
    + (at ? ' at ' + prettyTime(at) + ' IST' : '') + ' (' + policy.minutes + ' minutes before departure).';
}

function copyBooking(b) {
  return b.id + ' · ' + prettyDate(b.date) + ' at ' + prettyTime(b.time) + ' IST · ' + b.party + ' guests';
}

function activatePlan(person, mode) {
  person.mode = mode;
  person.question = 'time';
  person.time = null;
  person.preferred = null;
  person.quote = null;
}

function closeDepartedChange(p, booking, now) {
  if (booking?.status !== 'confirmed' || timeAt(booking.date,booking.time) > now) return null;
  Object.assign(p, {mode:'support', quote:null, question:null, date:booking.date, time:booking.time, party:booking.party});
  return booking.id + ' has already departed. Its guest list and departure stay on record. Guest support can review an exception.';
}

function openQuote(state, p, now, prefix='') {
  const b = bookingOf(state,p);
  const say = (en,hi) => p.lang === 'hi' ? hi : en;
  if (p.mode === 'support' && b?.status === 'confirmed') return 'Your simulated booking is confirmed. ' + copyBooking(b) + '. I can help with packing, arrivals, group changes or rescheduling.';
  if (!p.date) {
    p.question='date';
    return prefix + say('Which day would you like to go? Today, tomorrow, or a specific date?', 'Aap kis din jaana chahenge? Aaj, tomorrow, ya koi specific date?');
  }
  if (p.date < dateKey(now) || p.date > addDays(dateKey(now),14)) {
    p.question='date';
    return prefix + 'The demo has bookable dates from today through ' + prettyDate(addDays(dateKey(now),14)) + ' IST. Which date works for you?';
  }
  if (!p.party) {
    p.question='party';
    return prefix + say('How many guests are joining on ' + prettyDate(p.date) + '?', prettyDate(p.date) + ' ko kitne guests honge?');
  }
  const safety = Object.values(state.followups).find((f)=>f.person===p.id && f.reason==='Safety / individual review' && f.status!=='resolved');
  if (safety) return prefix + 'Guest support is reviewing '+safety.id+'. Please wait for the guide’s reply before confirming a booking.';
  const current = slotsFor(state,p.date,now,b?.status === 'confirmed' ? b.id : null);
  const exact = current.find((s) => s.time === p.time);
  const available = current.filter((s) => s.status === 'open' && s.remaining >= p.party);
  if (!exact || exact.status !== 'open' || exact.remaining < p.party) {
    p.question = available.length ? 'time' : 'date';
    p.quote = null;
    const basis = p.time ? Number(p.time.replace(':','.')) : 0;
    const sorted = [...available].sort((a,c) => Math.abs(Number(a.time.replace(':','.'))-basis)-Math.abs(Number(c.time.replace(':','.'))-basis));
    const times = sorted.map((s) => prettyTime(s.time) + ' (' + s.remaining + ' seats)').join(' or ');
    const miss = p.time ? prettyTime(p.time) + (exact?.status === 'cancelled' ? ' was cancelled. ' : exact?.status === 'departed' ? ' has already departed. ' : exact?.remaining === 0 ? ' is full. ' : exact ? ' has ' + exact.remaining + ' seats for your group of ' + p.party + '. ' : ' is outside the published timetable. ') : '';
    if (!p.time && !available.length) return prefix + 'There’s no departure on ' + prettyDate(p.date) + ' with space for ' + p.party + '. Which other date works?';
    if (!available.length) return prefix + miss + 'There’s no departure on ' + prettyDate(p.date) + ' with room for everyone. Which other date works?';
    if (miss && !p.alternativeLogged) {
      audit(state,p,'Alternative offered',prettyDate(p.date)+' · '+times,now);
      p.alternativeLogged = true;
    }
    return prefix + miss + say(
      'For ' + p.party + ' guests on ' + prettyDate(p.date) + ', I can offer ' + times + ' IST. Which time works?',
      prettyDate(p.date) + ' ko ' + p.party + ' guests ke liye ' + times + ' IST available hain. Kaunsa time chahiye?',
    );
  }
  if (p.eligible === false) {
    p.question = 'eligibility';
    return prefix + 'I can continue if the whole group meets the fictional age rule. Is everyone in the current group age 14–60?';
  }
  if (p.eligible !== true) {
    p.question='eligibility';
    return prefix + say('I found space at ' + prettyTime(p.time) + '. Are all ' + p.party + ' guests ages 14–60 under the demo operator’s policy?',
      prettyTime(p.time) + ' par jagah hai. Kya sabhi ' + p.party + ' guests ki age 14–60 hai?');
  }
  if (b?.status === 'confirmed' && b.slot === exact.id && b.party === p.party) {
    p.mode='support'; p.quote=null; p.question=null;
    return prefix + 'That is your current simulated booking. ' + copyBooking(b) + '.';
  }
  const signature=[exact.id,p.party,state.policy.revision,b?.id].join('/');
  if (p.lastQuote !== signature) {
    audit(state,p,'Quote presented',prettyDate(p.date)+' · '+prettyTime(p.time)+' · '+p.party+' guests',now);
    p.lastQuote=signature;
  }
  p.quote={slot:exact.id, date:p.date, time:p.time, party:p.party, unit:state.policy.price,
    revision:state.policy.revision, created:now, expires:now+QUOTE_MS, booking:b?.id ?? null};
  p.question = 'confirm';
  return prefix + prettyDate(p.date) + ' at ' + prettyTime(p.time) + ' IST · ' + p.party + ' guests · '
    + money(p.quote.unit * p.party) + ' total (' + money(p.quote.unit) + ' each). Checked at ' + durationLabel(now)
    + ' IST. Seats stay available to others until confirmation. '
    + say(p.mode === 'booking' ? 'Confirm this simulated booking?' : 'Confirm this change to your simulated booking?',
      p.mode === 'booking' ? 'Demo booking confirm karein?' : 'Demo booking ka change confirm karein?');
}

function confirmQuote(state,p,now) {
  const q = p.quote, b = bookingOf(state,p);
  const departed = closeDepartedChange(p,b,now);
  if (departed) return departed;
  const slot = slotsFor(state,q.date,now,b?.status === 'confirmed' ? b.id : null).find((s) => s.id === q.slot);
  // Every mutation runs inside the storage transaction, including the final inventory check.
  if (q.expires <= now || q.revision !== state.policy.revision || q.booking !== (b?.id ?? null)) {
    p.quote = null;
    return openQuote(state,p,now,'I’ve refreshed the quote. Please review the current terms. ');
  }
  if (!slot || slot.status !== 'open' || slot.remaining < q.party) {
    p.quote = null;
    return openQuote(state,p,now,'Availability changed since I checked. ');
  }
  const wasChange = p.mode !== 'booking';
  const id = b && wasChange ? b.id : 'RR-' + ++state.nextBooking;
  const record = {id, person:p.id, slot:q.slot, date:q.date, time:q.time, party:q.party, unit:q.unit, total:q.unit*q.party,
    status:'confirmed', created:b?.id === id ? b.created : now, updated:now, source:p.alternativeLogged ? 'After alternative' : 'Requested departure'};
  state.bookings[id] = record;
  p.mode='support'; p.quote=null; p.question=null; p.lastBooking=id;
  audit(state,p,wasChange ? 'Booking changed' : 'Booking confirmed',copyBooking(record)+' · '+money(record.total),now);
  if (wasChange) resolveDisruption(state,p,now);
  const heading = wasChange ? 'Simulated booking updated.' : 'Simulated booking confirmed.';
  const body = heading + ' ' + copyBooking(record) + ' · ' + money(record.total) + ' total. No payment was collected.\n\n' + prep(state.policy,record.time);
  audit(state,p,'Guest instructions sent',id+' · '+state.policy.reporting,now);
  return body;
}

function answer(state,p,t,text,now) {
  const b = bookingOf(state,p);
  const active = b?.status === 'confirmed';
  const say = (en,hi) => p.lang === 'hi' ? hi : en;
  if (t.safety || t.exception || t.human) {
    p.quote=null;
    if (['confirm','cancel','eligibility'].includes(p.question)) p.question=null;
    const reason = t.safety ? 'Safety / individual review' : t.exception ? 'Approval requested' : 'Requested staff';
    const task = followup(state,p,reason,text,now);
    return (t.safety ? 'Individual eligibility needs a guide’s review. ' : t.discount ? 'The approved rate is '+money(state.policy.price)+' per guest. Guest support will review your discount request. ' : '')
      + (t.emergency ? 'For immediate danger, contact local emergency services now. ' : '')
      + task.id + ' is assigned to ' + task.assignee + '. Their reply will appear in this chat.';
  }
  if (t.unsupported) return 'RiverRush’s demo catalogue covers rafting. For rafting, I can check dates, capacity and the published eligibility policy.';
  if (t.ageException) {
    p.eligible=false; p.quote=null;
    p.question='eligibility';
    return 'That age is outside the published demo range of 14–60. I can check a revised eligible group or connect you with staff for an individual question.';
  }
  if (p.question === 'cancel' && !t.negated && (t.yes || t.cancelConfirm) && active) {
    if (timeAt(b.date,b.time) <= now) {
      p.question=null;
      return b.id + ' has already departed. Guest support can help with an exception.';
    }
    b.status='cancelled'; b.updated=now;
    audit(state,p,'Booking cancelled',copyBooking(b),now);
    p.mode='support'; p.question=null; p.quote=null;
    return b.id + ' was cancelled and the seats were released. I can help find a new departure if you’d like.';
  }
  if (p.question === 'cancel' && (t.no || t.negated)) {
    p.question=null; p.mode='support';
    return 'I’ve kept ' + b.id + ' as booked.';
  }
  if (t.cancel && /\b(?:policy|fees?|charge|what if|how (?:can|do|to))\b/i.test(text)) {
    return 'You can cancel an active simulated booking in this chat. The assistant will ask for confirmation before releasing seats. The demo collects no payments and applies no cancellation charges.';
  }
  if (t.cancel && (active || t.cancelConfirm || !t.status)) {
    if (active && timeAt(b.date,b.time) <= now) return b.id + ' has already departed. Guest support can help with an exception.';
    if (!active) return b ? b.id + ' is currently ' + b.status + '. I can help find a new departure.' : 'There’s no active simulated booking to cancel.';
    p.quote=null; p.question='cancel';
    return 'Cancel ' + copyBooking(b) + ' and release the seats? Please say “yes” to cancel.';
  }
  if (t.negated && (p.question === 'confirm' || p.question === 'eligibility')) {
    if (p.question === 'eligibility' && t.no) p.eligible=false;
    else { p.quote=null; p.question='time'; }
    return p.eligible === false ? 'An individual outside the published age range cannot be included in this demo booking. I can check a revised group.' : 'Nothing changed. You can pick another time whenever you’re ready.';
  }
  if (t.reporting || t.packing) {
    return (active ? 'For ' + b.id + ': ' : 'RiverRush’s general demo instructions: ') + prep(state.policy,active ? b.time : null);
  }
  if (t.policy && !(p.question === 'eligibility' && t.yes)) {
    return state.policy.rules + ' The demo policy does not list a weight, swimming or experience requirement. Staff can review individual questions.';
  }
  if (t.price && t.party === null && !t.date && !t.time) {
    const party = p.party || (active ? b.party : 0);
    if (!party) p.question='party';
    return 'The demo rate is ' + money(state.policy.price) + ' per guest.' + (party ? ' For '+party+' guests, that’s '+money(party*state.policy.price)+' total.' : ' How many guests are you planning for?');
  }
  if (t.status && !t.move && !t.confirm && !t.date && !t.time && t.party === null) {
    return (b ? copyBooking(b) + ' · ' + b.status + '. ' : 'You have no simulated booking yet. ')
      + state.policy.advisory + (b?.status === 'disrupted' ? ' Say “reschedule” to find a replacement.' : '');
  }
  if (p.question === 'clarifyTomorrow' && t.yes) t.date=addDays(dateKey(now),1);
  if (p.question === 'clarifyTomorrow' && t.no) {
    p.question='date'; return 'Which date works for you? Aap date bata sakte hain.';
  }
  if (t.date === 'kal') {
    if (t.party !== null && t.party >= 1 && t.party <= 40 && !active && p.party!==t.party) {p.party=t.party; p.eligible=null;}
    if (departures.includes(t.time) && !active) p.time=t.time;
    p.question='clarifyTomorrow'; p.quote=null;
    return '“Kal” can mean yesterday or tomorrow. Do you mean tomorrow (' + prettyDate(addDays(dateKey(now),1)) + '), or another date?';
  }
  if (t.date === 'invalid' || t.date === 'ambiguous') {
    p.question='date'; p.quote=null;
    return 'Which single date did you mean? Try today, tomorrow or YYYY-MM-DD.';
  }
  if (t.time === 'invalid' || t.time === 'ambiguous') {
    p.question='time'; p.quote=null;
    return 'Which one departure time did you mean? Try 9 AM, 11 AM or 2 PM IST.';
  }
  if (t.party !== null && (t.party < 1 || t.party > 40)) {
    p.quote=null; p.question='party';
    return 'Enter a group size from 1 to 40. Each demo departure can seat up to 12 guests.';
  }
  if (active && (t.move || t.date || t.time || t.party !== null)) {
    const departed=closeDepartedChange(p,b,now);
    if (departed) return departed;
  }
  if ((active || b?.status === 'disrupted') && p.mode === 'support' && (t.move || t.date || t.time || t.party !== null)) {
    activatePlan(p,'change');
    p.date=b.date; p.party=b.party;
    if (t.party !== null && !t.date && !t.time && active) p.time=b.time;
  }
  if (b?.status === 'cancelled' && p.mode === 'support' && (t.enquiry || t.date || t.time || t.party !== null || t.move)) {
    activatePlan(p,'booking');
    p.date=null; p.party=null; p.eligible=null; p.alternativeLogged=false;
  }
  if (p.question === 'cancel' && (t.date || t.time || t.party !== null || t.move)) p.question = null;
  const changed = t.date !== null || t.time !== null || t.party !== null;
  if (t.date && t.date !== p.date) {
    if (!t.time && p.date) p.time=null;
    p.date=t.date;
    p.preferred=null; p.alternativeLogged=false;
  }
  if (t.party !== null && t.party !== p.party) {
    p.party=t.party; p.eligible=null;
  }
  if (t.time) {
    p.preferred ??= t.time;
    p.time=t.time;
  }
  if (changed) p.quote=null;
  if (p.question === 'eligibility' && !changed && (t.yes || t.no)) {
    p.eligible=t.yes;
    if (t.no) return 'I can’t include guests outside the demo age range. Tell me the revised group size, or ask for staff to discuss the policy.';
    return openQuote(state,p,now);
  }
  if (p.question === 'confirm' && p.quote && !changed && !t.negated && (t.yes || t.confirm)) return confirmQuote(state,p,now);
  if (p.question === 'confirm' && t.no) {
    p.quote=null; p.question='time';
    return 'The quote is closed. I can check another departure or revise the group.';
  }
  if ((t.confirm || t.yes) && active && p.mode === 'support') return b.id + ' is already confirmed for ' + b.party + ' guests. I can help with changes or trip details.';
  if (changed || t.enquiry || t.move || t.greeting || t.confirm) {
    const prefix = t.price ? 'The demo rate is ' + money(state.policy.price) + ' per guest. ' : '';
    return openQuote(state,p,now,prefix);
  }
  if (t.thanks) return say('You’re welcome. I’m here if you need anything else for your trip.', 'Welcome! Trip ke liye aur help chahiye toh bataiye.');
  const next = {date:'Which date works for you?',party:'How many guests are joining?',time:'Which time would you like?',eligibility:'Are all guests ages 14–60?',confirm:'Say “yes” to accept the current quote, or tell me what you would like to change.',cancel:'Say “yes” to cancel, or “no” to keep the booking.'}[p.question];
  return say('I can help with RiverRush rafting, bookings and trip updates. ', 'Main RiverRush rafting, bookings aur trip updates mein help kar sakta hoon. ') + (next || 'What would you like to check?');
}

export function customerView(state, id = state.active, now = Date.now()) {
  const p = Object.hasOwn(state.people,id) ? state.people[id] : null;
  if (!p) throw new Error('Guest session unavailable.');
  const booking = bookingOf(state,p);
  const departureAt = booking ? timeAt(booking.date,booking.time) : null;
  const reportingAt = departureAt === null ? null : departureAt-state.policy.minutes*60_000;
  const trip = booking?.status==='confirmed' ? {
    departureAt, reportingAt, reportingTime:durationLabel(reportingAt), departed:departureAt<=now,
    reminder:now>=departureAt ? null : now>=reportingAt ? 'Check-in is due now' : departureAt-now<=24*60*60_000 ? 'Check-in within 24 hours' : null,
  } : null;
  return {
    id, label:p.label, messages:p.messages, date:p.date, time:p.time, party:p.party,
    question:p.question, quote:p.quote, mode:p.mode, booking, trip, revision:p.revision,
    displayDate:p.date && p.date >= dateKey(now) && p.date <= addDays(dateKey(now),14) ? p.date : booking?.date >= dateKey(now) ? booking.date : addDays(dateKey(now),1),
    followups:Object.values(state.followups).filter((f) => f.person === id).map(({id,status,assignee,reason})=>({id,status,assignee,reason})),
  };
}

export function snapshot(state, id=state.active, now=Date.now()) {
  const guest = customerView(state,id,now);
  return {version:state.version, guest, policy:state.policy, today:dateKey(now), tomorrow:addDays(dateKey(now),1),
    slots:slotsFor(state,guest.displayDate,now), profiles:Object.values(state.people).map(({id,label})=>({id,label})),
    operator:{
      people:Object.values(state.people).map((p) => customerView(state,p.id,now)).sort((a,b) => (b.messages.at(-1)?.at ?? 0) - (a.messages.at(-1)?.at ?? 0)),
      bookings:Object.values(state.bookings).sort((a,b)=>b.updated-a.updated),
      followups:Object.values(state.followups).reverse(),
      events:state.events,
      inventory:Object.fromEntries(Array.from({length:15},(_,i)=>addDays(dateKey(now),i)).map((date)=>[date,slotsFor(state,date,now)])),
    }};
}

function textField(value,max=700) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new Error('Enter between 1 and '+max+' characters.');
  return value.trim();
}

export function execute(state, cmd, now=Date.now(), interpretation=null) {
  const {kind} = cmd;
  if (kind === 'newGuest') {
    if (state.nextGuest >= 40) throw new Error('This demo workspace supports 40 guest profiles.');
    addProfile(state,now); state.version++;
    return {id:state.active};
  }
  const guestId = cmd.guest ?? state.active;
  const p = Object.hasOwn(state.people,guestId) ? state.people[guestId] : null;
  if (!p) throw new Error('Guest session unavailable.');
  let result = {};
  if (kind === 'message') {
    if (typeof cmd.key !== 'string' || !/^[a-zA-Z0-9_.:-]{8,100}$/.test(cmd.key)) throw new Error('Invalid message reference.');
    if (Object.hasOwn(p.requests,cmd.key)) return p.requests[cmd.key];
    if (cmd.revision !== p.revision) throw new Error('This conversation changed. Review the latest reply and try again.');
    const text = textField(cmd.text);
    if (p.messages.length > 600) throw new Error('This demo conversation has reached its message limit.');
    const t = applyInterpretation(interpret(text,dateKey(now),p.question),interpretation,text);
    if (t.hindi) p.lang='hi';
    else if (/\b(please speak english|english please|in english)\b/i.test(text)) p.lang='en';
    push(state,p,'guest',text,now);
    const before = p.lastBooking ? state.bookings[p.lastBooking]?.status : null;
    const body = answer(state,p,t,text,now);
    const message = push(state,p,'companion',body,now);
    message.interpreter=interpretation?.provider || 'Verified workflow';
    if (interpretation) {message.interpretationMs=interpretation.ms; message.tool=interpretation.topic || null;}
    const booking = bookingOf(state,p);
    const changedBooking = booking?.updated === now && (booking.status !== before || body.startsWith('Simulated booking'));
    const voiceConfirmation = changedBooking && body.startsWith('Simulated booking');
    result={id:p.id, message, lang:p.lang, voiceConfirmation};
    p.requests[cmd.key]=result; p.revision++;
  } else if (kind === 'slot') {
    const date = textField(cmd.date,10);
    const current = dateKey(now);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date<current || date>addDays(current,14) || !departures.includes(cmd.time)) throw new Error('Select a published departure.');
    const s = slotsFor(state,date,now).find((row)=>row.time===cmd.time);
    if (timeAt(date,s.time) <= now) throw new Error('This departure has already passed.');
    const edit = state.inventory[s.id] ?? {capacity:s.capacity,cancelled:false};
    if (cmd.action === 'capacity') {
      if (!Number.isInteger(cmd.capacity) || cmd.capacity<s.booked || cmd.capacity>12) throw new Error('Capacity must be between '+s.booked+' committed seats and 12.');
      edit.capacity = cmd.capacity;
    } else if (cmd.action === 'cancel' && !edit.cancelled) {
      const note = textField(cmd.note,240);
      edit.cancelled = true;
      state.inventory[s.id] = edit;
      for (const b of Object.values(state.bookings)) {
        if (b.slot !== s.id || b.status !== 'confirmed') continue;
        b.status='disrupted'; b.updated=now;
        const guest=state.people[b.person];
        activatePlan(guest,'change');
        guest.date=b.date; guest.party=b.party; guest.revision++;
        const f = followup(state,guest,'Operator cancellation',b.id+' · '+note,now);
        audit(state,guest,'Schedule notice sent',b.id+' · '+note,now);
        push(state,guest,'notice','Operator update · '+prettyDate(b.date)+' at '+prettyTime(b.time)+' IST was cancelled. '+note+'\n'+b.id+' needs a new departure. '
          + openQuote(state,guest,now) + ' Guest support is tracking '+f.id+'.',now);
      }
    } else if (cmd.action === 'restore' && edit.cancelled) {
      edit.cancelled = false;
    } else throw new Error('The departure status already changed.');
    state.inventory[s.id] = edit;
  } else if (kind === 'policy') {
    const next = {...state.policy};
    next.packing=textField(cmd.packing,200);
    next.reporting=textField(cmd.reporting,120);
    next.advisory=textField(cmd.advisory,240);
    if (!Number.isInteger(cmd.minutes) || cmd.minutes < 5 || cmd.minutes > 120) throw new Error('Lead time must be between 5 and 120 minutes.');
    next.minutes=cmd.minutes; next.revision++;
    const reportingChanged = next.reporting!==state.policy.reporting || next.minutes!==state.policy.minutes;
    const advisoryChanged = next.advisory!==state.policy.advisory;
    const packingChanged = next.packing!==state.policy.packing;
    if (!reportingChanged && !advisoryChanged && !packingChanged) return {};
    state.policy=next;
    for (const b of Object.values(state.bookings)) {
      if (b.status!=='confirmed' || timeAt(b.date,b.time)<=now) continue;
      const guest=state.people[b.person];
      const details=[advisoryChanged ? next.advisory : '', reportingChanged || packingChanged ? prep(next,b.time) : ''].filter(Boolean);
      push(state,guest,'notice','Trip update for '+copyBooking(b)+'.\n'+details.join('\n'),now);
      guest.revision++;
      audit(state,guest,'Trip update sent',b.id+' · approved information v'+next.revision,now);
    }
  } else if (kind === 'followup') {
    const task=state.followups[cmd.task];
    if (!task || task.status === 'resolved') throw new Error('This follow-up is already closed or unavailable.');
    const guest=state.people[task.person];
    if (cmd.action === 'claim') {
      if (task.status !== 'open') throw new Error('This follow-up is already in progress.');
      task.status='in progress'; audit(state,guest,'Follow-up started',task.id,now);
    } else {
      const note=textField(cmd.note,400);
      if (cmd.action === 'resolve') {
        task.status='resolved'; task.resolution=note;
        audit(state,guest,'Follow-up resolved',task.id+' · '+note,now);
      } else if (cmd.action !== 'reply') throw new Error('Unknown follow-up action.');
      if (cmd.action === 'reply' || cmd.send === true) {
        push(state,guest,'staff',note,now);
        guest.revision++;
        audit(state,guest,'Staff reply sent',task.id+' · '+note,now);
      }
    }
  } else throw new Error('Unknown action.');
  state.version++;
  return result;
}
