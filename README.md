# AI Adventure Companion
Team TechFieast · The Saturday Rush · Bucketlistt × OkGhumo

RiverRush Adventures is a fictional rafting operator. The demo handles a guest’s enquiry, simulated booking and trip support in one conversation. The operator desk shows demo enquiries, booking commitments, notifications, approved trip information and named follow-ups.

## Run locally

Install Node.js 20 or newer if needed. Open this folder in a terminal and run:

```sh
npm start
```

Open [http://127.0.0.1:8765](http://127.0.0.1:8765) in Chrome. The local server needs no package install. Run `npm test` in another terminal. The tests start a temporary loopback server and leave demo data alone.

The local server saves each browser workspace in `.data/`. Guest profiles in that workspace share demo inventory, and each browser keeps its own workspace. Use **Operator desk → New guest** to start another conversation within the same demo inventory. Use a fresh browser profile or private window for fresh inventory. Keep the same browser profile to recover your previous conversation.

The single-file HTML and private review site use the same booking engine with browser storage. Use one browser profile for both guest and operator roles. The browser preview and the local server keep separate demo workspaces.

## Two-minute judge demo

1. In **Guest chat**, type **I want to book river rafting tommorow**. Reply **5**, then **9 AM**. The full departure yields verified alternatives and the group stays at five.
2. Reply **11 AM**, **yes** to the fictional age rule, then **yes** to the ₹4,000 quote. The booking reference, packing checklist and 10:30 AM IST reporting time appear in the same conversation. Refresh to show that the booking survived.
3. In **Operator desk → Inventory & approvals**, choose tomorrow and cancel the **11 AM** departure. Enter a fictional reason. Back in **Guest chat**, the operator notice and replacement appear. Reply **2 PM**, then **yes**. The same reference moves and the cancellation follow-up closes.
4. Ask **Can someone with asthma join?** or click **Talk to staff**. In **Operator desk → Follow-ups**, show the assigned task and send a reply back into the guest chat.

For a Hinglish input, try **Kal paanch log rafting**, then **tomorrow**, **gyarah baje**, **haan**, **haan**. The companion clarifies “kal” before using a date. Test this on a clean demo workspace if the earlier walkthrough closed 11 AM.

## Realtime voice

The local app includes an opt-in OpenAI Realtime WebRTC path with microphone consent, voice activity detection and interruptions. The server exchanges the WebRTC offer for an answer using a server-side credential. Speech transcription feeds the same booking engine as text. The Realtime model reads the engine’s answer aloud. The engine controls booking changes, prices, time, eligibility and capacity. The app saves transcripts and does not retain audio files. The speech provider processes microphone audio.

The default and the hosted preview have Realtime disabled. The Chrome demo verified the consent and fallback controls. A credentialed Realtime conversation, actual microphone latency and accent handling still need validation. Browser dictation puts its transcript in the composer for review and can read the reply with the browser's speech synthesis. Dictation availability depends on the browser.

If you have already approved usage for a suitable OpenAI API project, configure its key in the local server environment without writing it to source. For example, in macOS zsh:

```zsh
read -rs 'OPENAI_API_KEY?OpenAI API key: '
echo
export OPENAI_API_KEY ADVENTURE_ENABLE_REALTIME=1
npm start
```

Open **Voice options**, choose a speaking language, consent, and select **Start live voice**. The default model is `gpt-realtime`. Override it with `ADVENTURE_REALTIME_MODEL` if your API project uses another compatible model. Realtime calls can incur provider charges. [OpenAI Realtime WebRTC documentation](https://developers.openai.com/api/docs/guides/voice-webrtc)

## Reliability and scope

- The conversation remembers the pending question, dated departure, group, eligibility response, quote and booking reference. The parser covers the demo’s common English, Hindi and Hinglish phrases and asks for clarification on unfamiliar input.
- Inventory is date-specific in Asia/Kolkata. An offer expires after ten minutes. Confirmations revalidate the current capacity and terms. A valid booking change preserves the reference and frees the old seats in the same commit. Duplicate request IDs produce the same result.
- The local server is a single process with atomic file replacement and browser-scoped sessions. The preview uses browser storage and a cross-tab browser lock where supported. Both roles are accessible to the reviewer in one session.
- Notifications appear in the demo chat. Bookings, policies, packing instructions and revenue are simulated. Real operator accounts, role-based access, payment, phone and WhatsApp integrations are outside this demo.
- The test suite covers contextual replies, time zones, full and expired slots, group changes, eligibility, replay, cancellation, reschedule, escalation, reopening and concurrent seat claims. A Chrome walkthrough covered guest chat, operator actions, persistence and the mobile layout.
