const WORDS = {
  zero:'0', one:'1', two:'2', three:'3', four:'4', five:'5', six:'6', seven:'7', eight:'8', nine:'9', ten:'10', eleven:'11', twelve:'12',
  ek:'1', do:'2', teen:'3', char:'4', chaar:'4', panch:'5', paanch:'5', che:'6', chhe:'6', saat:'7', aath:'8', nau:'9', das:'10', gyarah:'11', barah:'12',
  'एक':'1', 'दो':'2', 'तीन':'3', 'चार':'4', 'पांच':'5', 'पाँच':'5', 'छह':'6', 'सात':'7', 'आठ':'8', 'नौ':'9', 'दस':'10', 'ग्यारह':'11', 'बारह':'12',
};

const DIGITS = '०१२३४५६७८९';
const MONTHS = 'january february march april may june july august september october november december'.split(' ');
const DAYS = 'sunday monday tuesday wednesday thursday friday saturday'.split(' ');

export const dateKey = (now) => new Intl.DateTimeFormat('en-CA', {
  timeZone:'Asia/Kolkata', year:'numeric', month:'2-digit', day:'2-digit',
}).format(new Date(now));

export function addDays(date, count) {
  const day = new Date(date + 'T00:00:00Z');
  day.setUTCDate(day.getUTCDate() + count);
  return day.toISOString().slice(0,10);
}
export const prettyDate = (date) => new Intl.DateTimeFormat('en-IN', {
  timeZone:'UTC', weekday:'short', day:'numeric', month:'short',
}).format(new Date(date + 'T00:00:00Z'));
export const prettyTime = (time) => {
  const [hour, minutes] = time.split(':').map(Number);
  return (hour % 12 || 12) + (minutes ? ':' + String(minutes).padStart(2,'0') : '') + (hour >= 12 ? ' PM' : ' AM');
};
export const timeAt = (date, time) => Date.parse(date + 'T' + time + ':00+05:30');
export const money = (amount) => '₹' + amount.toLocaleString('en-IN');

function asDate(year, month, day) {
  const value = [year, month, day].map((n) => String(n).padStart(2,'0')).join('-');
  const parsed = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(parsed) && new Date(parsed).toISOString().startsWith(value + 'T') ? value : 'invalid';
}

function requestedDate(t, today, question) {
  const iso = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return asDate(...iso.slice(1).map(Number));
  const dmy = t.match(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}|\d{2}))?\b/);
  if (dmy && (dmy[0].includes('/') || dmy[3] || question === 'date')) {
    let year = Number(dmy[3] || today.slice(0,4));
    if (year < 100) year += 2000;
    return asDate(year, Number(dmy[2]), Number(dmy[1]));
  }
  const month = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)(?:\s+(\d{4}))?\b/);
  if (month) {
    const index = MONTHS.findIndex((m) => m === month[2] || m.slice(0,3) === month[2] || (m === 'september' && month[2] === 'sept'));
    if (index >= 0) return asDate(Number(month[3] || today.slice(0,4)), index + 1, Number(month[1]));
  }
  const weekday = t.match(/\b(next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (weekday && /\b(?:today|tomorrow|tomm?or+ow|tomor+row|aaj|kal)\b/.test(t)) return 'ambiguous';
  if (/day after tomorrow|\bparso[n]?\b|परसों/.test(t)) return addDays(today,2);
  const todayWord = /\b(today|aaj)\b|आज/.test(t);
  const tomorrowWord = /\b(tomorrow|tomm?or+ow|tomor+row)\b/.test(t);
  if (todayWord && tomorrowWord) return 'ambiguous';
  if (todayWord) return today;
  if (tomorrowWord) return addDays(today,1);
  if (/\b(yesterday|beeta kal|kal tha|kal kiya)\b|बीता कल/.test(t)) return addDays(today,-1);
  if (/\bkal\b|कल/.test(t)) return 'kal';
  if (weekday) {
    const current = new Date(today + 'T00:00:00Z').getUTCDay();
    const distance = (DAYS.indexOf(weekday[2]) - current + 7) % 7;
    return addDays(today, weekday[1] && distance === 0 ? 7 : distance);
  }
  return null;
}

function requestedTime(text, question) {
  const matches = [...text.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?\s*m\.?|p\.?\s*m\.?)\b/g)];
  if (matches.length > 1) return 'ambiguous';
  if (matches.length) {
    const [, raw, mm, meridiem] = matches[0];
    const hour = Number(raw), minute = Number(mm || 0);
    if (hour < 1 || hour > 12 || minute > 59) return 'invalid';
    return String(hour % 12 + (meridiem[0] === 'p' ? 12 : 0)).padStart(2,'0') + ':' + String(minute).padStart(2,'0');
  }
  const clock = text.match(/\b(\d{1,2}):(\d{2})\b/);
  if (clock) return Number(clock[1]) < 24 && Number(clock[2]) < 60 ? clock[1].padStart(2,'0') + ':' + clock[2] : 'invalid';
  const bare = text.match(/(?:^\s*|\bat\s+)(\d{1,2})\s*(?:baje)?[.!?\s]*$|\b(\d{1,2})\s*baje\b|(\d{1,2})\s*बजे/);
  if (!bare || (question !== 'time' && !/\bat |baje|बजे/.test(text))) return null;
  return {'9':'09:00','11':'11:00','2':'14:00','14':'14:00'}[bare[1] ?? bare[2] ?? bare[3]] || 'invalid';
}

export function interpret(raw, today, question) {
  const normalized = raw.toLowerCase().replace(/[०-९]/g, (d) => DIGITS.indexOf(d)).replace(/’/g,"'");
  const hindi = /[\u0900-\u097f]|\b(kal|aaj|kitna|kitne|chahiye|namaste|haan|hanji|baje|karo|kijiye|badha|badal|log|chaiye|nahi|paanch)\b/.test(normalized);
  // In a group-size phrase "do log" is two. In "book kar do", do is a verb.
  const numberWords = /(?<![\p{L}\p{M}])([\p{L}\p{M}]+)(?![\p{L}\p{M}])/gu;
  const t = normalized.replace(numberWords, (word, token, offset) => {
    if (token === 'do' && !/^(\s*(?:people|persons?|friends|guests?|log|लोग)\b|\s*[.!?]*$)/u.test(normalized.slice(offset+word.length))) return word;
    if (token === 'do' && /\b(?:kar|please)\s*$/.test(normalized.slice(0,offset))) return word;
    return WORDS[word] || word;
  });
  const emergency = /\b(emergency|drowning|accident|cannot breathe|can't breathe)\b|आपातकाल/.test(t);
  const discount = /\b(discounts?|cheaper|concession|group deal|sasta)\b|छूट/.test(t);
  const safety = /\b(emergenc\w*|injur\w*|asthma|seizures?|pacemaker|surger(?:y|ies)|anaphyla\w*|diabet\w*|breathlessness|allerg(?:y|ies)|wheelchair|fracture|pregnan\w*|medical|doctor|heart|epilepsy|unsafe|health condition|disability|drowning|accident)\b|गर्भवती|चोट|बीमारी|अस्थमा/.test(t);
  const exception = discount || /\b(discount|refund|complaint|payment dispute|sasta|concession|special accommodation)\b|छूट|रिफंड|शिकायत/.test(t);
  const human = /\b(human|real person|staff|agent|front desk|call me|call ?back|speak to someone|baat kar)\b|(?:operator|insaan|इंसान).*(?:baat|बात)|स्टाफ/.test(t);
  const negated = /\b(don't|do not|never|not yet|mat karo|nahi|nahin)\b|नहीं|मत/.test(t);
  const yes = /^(?:(?:yes|yep|yeah|yup|sure|okay|ok|haan(?: ji)?|ha|ji|bilkul|हां|हाँ|ठीक है|जी)[.!\s,]*)$/u.test(t.trim())
    || /^(?:yes[, ]+)?(?:all (?:are )?(?:within (?:the )?(?:demo )?(?:age )?range|eligible)|sab eligible hain)[.!\s]*$/.test(t.trim());
  const no = /^(?:no|nope|nah|nahi|nahin|नहीं|ना)[.!\s]*$/.test(t.trim());
  const confirm = /^(?:yes[, ]+)?(?:confirm(?: (?:my |the )?(?:booking|change|reservation|cancellation))?|book (?:it|now)|go ahead|proceed|confirm kar(?:o| do| dijiye)?|book kar(?:o| do| dijiye)?|पक्का करो|बुक कर दो)[.!\s]*$/.test(t.trim());
  const cancelConfirm = /^(?:yes[, ]+)?(?:confirm (?:the )?cancellation|cancel (?:it|my booking)|cancel kar(?:o| do)?|रद्द कर दो)[.!\s]*$/.test(t.trim());
  const cancel = !negated && /\b(cancel|cancellation|radd)\b|रद्द|कैंसल/.test(t);
  const move = !negated && /\b(reschedule|rebook|move (?:it|us|my|the)|switch (?:it|us|to)|change (?:my |the )?(?:booking|time|date)|badal\w*)\b|बदल|दूसरा समय/.test(t);
  const price = /\b(price|cost|charges?|rate|kitna|fees?|how much|budget|rupees)\b|कीमत|कितना|किराया/.test(t);
  const packing = /\b(pack\w*|checklist|bring|wear|clothes|kya lana|kya pehn)\b|सामान|क्या लाना|पहन/.test(t);
  const reporting = /\b(report\w*|arrive|arrival|meet\w*|location|address|where|directions|venue|kahan|kitne baje aana)\b|कहाँ|पता|पहुँच/.test(t);
  const policy = /\b(age|ages|weight|eligible|eligibility|safety|rules|policy|year[s -]*old|underage|child|kid|umar|umr|experience|swim\w*)\b|उम्र|बच्च|नीति|तैर/.test(t);
  const status = /\b(status|reference|itinerary|my booking|my trip|schedule change|any update|still (?:on|confirmed)|river level|weather|booked|confirmed)\b|अपडेट|बुकिंग की स्थिति/.test(t);
  const enquiry = /\b(raft\w*|book\w*|availab\w*|slot\w*|departure\w*|seats?|timings?|kab|chahiye|chaiye|guest\w*|members?|people|pax|log)\b|राफ्टिंग|बुकिंग|उपलब्ध|लोग|समय/.test(t);
  const unsupported = /\b(bungee|scuba|paraglid\w*|skydiv\w*|ziplin\w*)\b|बंजी/.test(t);
  const greeting = /^(?:hi|hello|hey|namaste|नमस्ते)[.!\s]*$/i.test(t);
  const thanks = /^(?:thanks|thank you|shukriya|dhanyavaad|धन्यवाद)[.!\s]*$/i.test(t);
  const ages = [...t.matchAll(/\b(\d{1,3})\s*(?:years?\s*(?:-?\s*old)?|\s*yo\b|saal\b)|\b(\d{1,3})\s*साल/gu)].map((m) => Number(m[1] ?? m[2]));
  const explicitAge=t.match(/\b(?:aged?|age is|youngest is|oldest is)\s+(\d{1,3})\b|\b(\d{1,3})-year-old\b/);
  if (explicitAge) ages.push(Number(explicitAge[1] ?? explicitAge[2]));
  const ageException = ages.some((age) => age < 14 || age > 60);
  const partyText = t.match(/(?<![\w-])(-?\d{1,3})\s*(?:guests?|people|persons?|friends|pax|members?|adults?|log)\b|(-?\d{1,3})\s*लोग|\b(?:group of|party of|we are|we're|we have|make it|increase to|reduce to|change group to|now(?: there are)?|hum(?: ab)?|total)\s*(-?\d{1,3})(?![\d:])(?:\s|$|[.!?,])/u);
  const bareParty = question === 'party' ? t.match(/^\s*(-?\d{1,3})[.!\s]*$/) : null;
  const fromTo = /\b(?:group|party|guests|we|grew|increased|dropped|changed)\b/.test(t) ? t.match(/\bfrom\s+\d{1,3}\s+to\s+(\d{1,3})\b(?!\s*(?:am|pm)|:)/) : null;
  const party = fromTo ? Number(fromTo[1]) : partyText ? Number(partyText[1] ?? partyText[2] ?? partyText[3]) : bareParty ? Number(bareParty[1]) : null;
  const date = requestedDate(t,today,question);
  const time = !reporting ? requestedTime(t, question) : null;
  return {hindi,safety,emergency,discount,exception,human,negated,yes,no,confirm,cancelConfirm,cancel,move,price,packing,reporting,policy,status,enquiry,unsupported,greeting,thanks,ageException,party,date,time};
}


// Only a number explicitly present in the guest's words can change a party size.
export function applyInterpretation(turn, route, text) {
  if (!route?.topic || turn.yes || turn.no || turn.confirm || turn.cancelConfirm || turn.negated ||
      turn.safety || turn.ageException || turn.exception || turn.human || turn.unsupported) return turn;
  const key = {plan:'enquiry',group:'enquiry',price:'price',packing:'packing',reporting:'reporting',
    policy:'policy',safety:'safety',status:'status',discount:'discount',reschedule:'move',cancelRequest:'cancel',staff:'human'}[route.topic];
  if (!key) return turn;
  const specific = turn.packing || turn.reporting || turn.policy || turn.move || turn.cancel || turn.price || turn.status;
  // Individual review takes precedence over a general rules query. Explicit factual requests otherwise win.
  if (!specific || (key==='safety' && turn.policy)) {
    turn[key]=true;
    if (key==='discount') turn.exception=true;
  }
  if (route.topic==='group' && turn.party===null && !specific && !turn.date && !turn.time) {
    const tokens=text.toLowerCase().replace(/[०-९]/g,(digit)=>DIGITS.indexOf(digit)).match(/[\p{L}\p{M}\d]+/gu) || [];
    const source=typeof route.evidence==='string' ? route.evidence.toLowerCase().replace(/[०-९]/g,(d)=>DIGITS.indexOf(d)).trim() : '';
    if (tokens.includes(source) && (Object.hasOwn(WORDS,source) || /^\d{1,2}$/.test(source)) &&
        Number(WORDS[source] ?? source)===route.party && route.party>0 && route.party<=40) turn.party=route.party;
  }
  return turn;
}
