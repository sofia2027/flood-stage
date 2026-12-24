// Claude plays the people you meet, writes jobs for Nesta to hand out, and hosts the radio.
// Everything has a written fallback, so the game is whole without it.

import { $ } from './hud.js';
import { VEHICLES } from './garage.js';
import { clamp, hash, hypot, pick, dateText, clockText, times, weekday } from './util.js';

const NAMES = ['Yolanda', 'Marcus', 'Dania', 'Felix', 'Odette', 'Tomás', 'Keisha', 'Joel', 'Mireille', 'Rubén', 'Anya', 'Desmond', 'Paloma', 'Hollis', 'Camila', 'Reggie', 'Ximena', 'Walt', 'Nadège', 'Ivo', 'Beatriz', 'Curtis', 'Lourdes', 'Emeka'];
const JOBS = ['drives the number 8 bus', 'paints boat hulls', 'sells insurance nobody can afford', 'works nights as a nurse', 'plays saxophone outside the hotels', 'flew cargo planes, now retired', 'cooks on the line at a Cuban place', 'walks nine dogs a day', 'runs a crane at the port', 'studies marine biology', 'sells apartments', 'is visiting from Ohio', 'teaches salsa', 'cleans pools', 'was a deckhand on the ferry', 'photographs strangers', 'cuts keys', 'fixes air conditioning', 'reads water meters', 'runs a fruit cart'];
const NEEDS = ['has lost a small dog called Presidente', 'wants to be home before the rain', 'is owed 200 dollars by a cousin', 'saw a white Vance Meridian car photographing houses by the river', 'is sure the river smells different this week', 'is late for a first date', 'is hiding from a parking officer', 'has one umbrella and many opinions', 'thinks the player looks familiar', 'needs a ride and will not say so at first', 'is trying to give up coffee today', 'bet on the wrong team last night', 'has a spare key to a boat that is not theirs', 'wants to know if it is true about the flood'];
// what each of them says first, in the same order as NEEDS
const HELLO = ['You haven’t seen a small dog, have you? He answers to Presidente. He doesn’t, actually.', 'I’d like to be home before this gets worse.', 'If my cousin sent you, the answer is two hundred dollars.', 'You with the people photographing houses? White car, very clean shoes?', 'Tell me you smell that. The river never smelled like that.', 'I’m late for a date. How’s my collar?', 'Stand there a second. No, there. Is there a parking officer behind you?', 'I’ll tell you what’s wrong with this street. You have a minute?', 'I know you. Don’t tell me. You did my cousin’s roof.', 'Must be nice, having a car. Do you have a car?', 'Day one without coffee. Talk slowly.', 'Don’t ask me about last night’s game.', 'Hypothetically. What would you do with the key to somebody else’s boat?', 'Is it true, what they’re saying about the water?'];
const MOODS = ['dry and unhurried', 'cheerful', 'suspicious', 'tired but polite', 'theatrical', 'kind', 'impatient', 'talkative', 'deadpan', 'nosy'];
const VOICES = ['airy', 'glassy', 'buttery', 'rounded'];
// answers that mean Claude is not available in this visit
const GONE = ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'];

// One text field of an answer that is still being written.
export function field(raw, key) {
  const m = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`).exec(raw || ''); if (!m) return '';
  try { return JSON.parse(`"${m[1].replace(/\\u[0-9a-fA-F]{0,3}$/, '').replace(/[\u0000-\u001f]/g, ' ')}"`); } catch { return ''; }
}

export class Mind {
  constructor(G) { this.G = G; this.known = new Map(); this.ask = null; this.voice = null; this.off = false; this.met = false; this.news = []; this.links = []; this.wait = 0; const C = window.claude; if (C && C.use) { C.use('sample').then((s) => { this.ask = s; }).catch(() => {}); C.use('tts').then((t) => { this.voice = t; if (t && G.offerVoice) G.offerVoice(); }).catch(() => {}); } this.bind(); }
  get live() { return !!this.ask && !this.off && Date.now() > this.wait; }

  // One question to Claude, answered as data. Anything that goes wrong becomes null. It is only ever asked because the
  // player did something. There is no time limit: Claude thinks before it writes, and the first question also waits
  // while the player answers claude.ai's own question about using their account. Every wait in the game has a way out.
  async json(prompt, { signal, onText } = {}) {
    this.why = ''; if (!this.live) return null;
    try { const r = await this.ask.json(prompt, { modelTier: 'default', cache: false, signal, ...(onText ? { onText: (u) => onText(u.text) } : {}) }); this.met = true; return r; } catch (e) { const k = this.why = (e && e.code) || 'upstream_error'; if (GONE.includes(k)) this.off = true; else if (k === 'rate_limited') this.wait = Date.now() + (e.reason === 'usage_limit' ? 900000 : 60000); return null; }
  }
  // Resolves to true once the words are spoken, or to false when they could not be. The text is always on the screen.
  speak(text, voice) { if (!this.voice || !this.G.set.voice || !text) return null; try { return this.voice.speak(text.slice(0, 600), { voice, language: 'en' }).then(() => true, (e) => { if (e && (e.code === 'not_granted' || e.code === 'unavailable')) this.voice = null; return false; }); } catch { return null; } }
  hush() { this.sound('stop'); }
  hold(on) { this.sound(on ? 'pause' : 'resume'); }
  sound(what) { try { const p = this.voice && this.voice[what](); if (p && p.catch) p.catch(() => {}); } catch { /* nothing was playing */ } }

  // ---------------------------------------------------------------- what everybody knows
  world() {
    const G = this.G, P = G.world.pulse, n = P.now, day = Math.floor(G.t / 24), later = Math.round(P.q[Math.min(P.days - 1, day + 1)]), wet = P.levelAt(G.me.x, G.me.z) - G.world.heightAt(G.me.x, G.me.z);
    return [`Place: ${G.world.streetName(G.me.x, G.me.z) || 'off the street'}, ${G.hood(G.me.x, G.me.z)}, Miami.`, `Time: ${weekday(2025, day)} ${dateText(2025, day)}, ${clockText(G.t % 24)}.`, `Weather: ${n.rain > 4 ? 'heavy rain' : n.rain > 0.3 ? 'light rain' : n.cloud > 0.8 ? 'overcast and dry' : n.cloud > 0.4 ? 'some cloud' : 'clear'}, ${Math.round(P.temp ? P.temp(G.t) : 28)} °C.`, `The Miami River carries ${Math.round(n.flow)} cubic metres a second, ${times(n.ratio)} times its usual ${P.usual.toFixed(1)}.${n.gate > 0.02 ? ' The gates that keep the Everglades out of the city’s canals stand open.' : ''}${G.story && G.story.done >= 1 ? ` Tomorrow it will be about ${later}.` : ''}`, wet > 0.1 ? `The street here is under ${wet.toFixed(1)} metres of water.` : P.soaked() > 0.03 ? 'Many streets near the river are flooded.' : 'The streets are dry.', G.police.stars ? `Police are looking for the player (${G.police.stars} of 5).` : ''].filter(Boolean).join('\n');
  }
  places(n = 24) {
    if (!this.good) { const S = this.G.story, seen = new Set(); this.good = []; for (const p of this.G.world.places) { if (!p.name || p.name.length < 5 || p.name.length > 34 || seen.has(p.name) || ['city', 'neighbourhood', 'suburb', 'quarter', 'locality', 'island', 'islet', 'hamlet', 'station', 'police', 'artwork', 'helipad', 'courthouse', 'historic', 'memorial', 'fuel'].includes(p.kind)) continue; seen.add(p.name); const k = this.G.world.nearestRoad(p.x, p.z, 130, (e) => e.main && e.cls >= 3 && e.cls < 7 && !e.raised); if (k) this.good.push({ name: p.name, kind: p.kind, x: p.x, z: p.z, road: k }); } void S; }
    // near enough, and not where the street is under water
    const m = this.G.me, W = this.G.world.pulse, L = this.good.map((p) => ({ ...p, d: hypot(p.x - m.x, p.z - m.z) })).filter((p) => p.d > 250 && p.d < 5200 && W.levelAt(p.road.x, p.road.z) - p.road.y < 0.3); for (let i = L.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [L[i], L[j]] = [L[j], L[i]]; } return L.slice(0, n);
  }

  // ---------------------------------------------------------------- talking to someone
  who(a) {
    let p = this.known.get(a.n); if (p) return p; const h = (k) => hash(a.n * 17 + 3, k), of = (L, k) => L[Math.floor(h(k) * L.length)]; const cast = { Nesta: ['runs a salvage yard on the river, is 63, dry, warm underneath, calls the player Skip and gives out work', 'glassy'], Teo: ['reads the river for the county, is anxious and exact, has not slept much, and draws each river as a pulse with a small Python library', 'rounded'] }[a.friend];
    p = cast ? { name: a.friend, job: cast[0], need: 'wants the river neighbourhoods to get through this', mood: 'like an old friend of the player', voice: cast[1] } : { name: of(NAMES, 1), job: a.kind === 'beach' ? 'is at the beach on a day off' : of(JOBS, 2), need: of(NEEDS, 3), hello: of(HELLO, 3), mood: of(MOODS, 4), voice: VOICES[(a.f.looks && a.f.looks.slim ? 0 : 2) + (h(5) < 0.5 ? 0 : 1)] }; p.said = []; this.known.set(a.n, p); return p;
  }
  bind() {
    $('chat').addEventListener('submit', (e) => { e.preventDefault(); const v = $('say').value.trim(); if (v && !this.busy) { $('say').value = ''; this.reply(v); } }); $('bye').addEventListener('click', () => this.close());
    $('say').addEventListener('keydown', (e) => e.stopPropagation()); addEventListener('keydown', (e) => { if (this.a && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); this.close(); } }, true);
  }
  open(a) {
    const G = this.G, p = this.who(a); this.a = a; this.p = p; this.before = [a.mode, a.pose, a.t]; a.keptBefore = a.keep; a.keep = true; a.mode = 'listen'; G.mode = 'talk'; G.input.typing = true; G.input.unlock(); G.input.free = true; G.me.tied = true; $('who').firstChild.textContent = p.name; $('who').lastChild.textContent = a.friend ? '' : p.job; $('lines').replaceChildren(); $('by').hidden = !this.live; $('chat').hidden = false; for (const s of p.said.slice(-6)) this.line(s.me ? 'Skip' : p.name, s.t, s.me);
    const s = Math.sin(G.me.cam.yaw), c = Math.cos(G.me.cam.yaw); void s; void c; const base = Math.atan2(G.me.x - a.x, G.me.z - a.z); let side = G.world.sight(a.x, a.y + 1.5, a.z, a.x + Math.sin(base + 0.6) * 2.4, a.y + 1.5, a.z + Math.cos(base + 0.6) * 2.4) > 0.98 ? 0.6 : -0.6, t = 0; G.shot = (dt, cam) => { t += dt; cam.fov = 42; cam.updateProjectionMatrix(); cam.position.set(a.x + Math.sin(base + side) * 2.3, a.y + 1.6, a.z + Math.cos(base + side) * 2.3); cam.lookAt(a.x, a.y + 1.22, a.z); }; G.cutting = true;
    if (G.input.device !== 'touch') setTimeout(() => $('say').focus(), 30); if (!p.said.length) { const t = this.hello(a, p); this.line(p.name, t); p.said.push({ me: false, t }); a.mode = 'talk'; this.speak(t, p.voice); } this.chips(); G.hud.hint('', '');
  }
  close() { const G = this.G, a = this.a; if (!a) return; this.a = null; this.turn = (this.turn || 0) + 1; this.busy = false; if (this.ctl) this.ctl.abort(); this.hush(); $('chat').hidden = true; $('say').blur(); G.input.typing = false; G.input.free = false; G.me.tied = false; G.cutOff(); a.keep = a.keptBefore; if (a.mode === 'listen' || a.mode === 'talk') { [a.mode, a.pose, a.t] = this.before; if (a.mode === 'listen') a.mode = 'lost'; } G.input.lock(); }
  line(who, text, me) { const d = document.createElement('p'); if (me) d.className = 'me'; const b = document.createElement('b'); b.textContent = who + ' '; d.append(b, text); $('lines').append(d); $('lines').scrollTop = 1e6; return d; }
  chips() { const old = $('chips'); if (old) old.remove(); const d = document.createElement('div'); d.id = 'chips'; d.className = 'row'; for (const t of this.a.friend === 'Nesta' ? ['Got any work?', 'How’s the river?', 'Come with me'] : ['What’s the word on the river?', 'Need anything?', 'Come with me']) { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.addEventListener('click', () => this.reply(t)); d.append(b); } $('lines').after(d); }

  async reply(text) {
    const G = this.G, a = this.a, p = this.p; if (this.busy) return; const old = $('chips'); if (old) old.remove(); this.line('Skip', text, true); p.said.push({ me: true, t: text }); this.busy = true; this.hush(); a.mode = 'listen'; const turn = this.turn = (this.turn || 0) + 1, w = this.line(p.name, '…'), put = (t) => { const b = document.createElement('b'); b.textContent = p.name + ' '; w.className = ''; w.replaceChildren(b, t); $('lines').scrollTop = 1e6; }; w.className = 'wait'; let r = null, heard = '';
    if (this.live) {
      const S = G.story, places = this.places(14).map((q) => q.name);
      r = await this.json(`You are playing one passer-by in a game set in the real Miami. Stay in character. The player is Skip, who works for Nesta Caro's salvage yard on the Miami River.

WHO YOU ARE
${p.name}, who ${p.job}. Manner: ${p.mood}. On your mind: ${p.need}.${a.friend ? ` Story so far: ${['Skip has just come back to town.', 'Teo warned that somebody will open the Everglades gates and flood the city on Saturday 11 October, and the company Vance Meridian had the warning pulled.', 'They have measured the river themselves.', 'Skip won an airboat from Rafa Quiroz.', 'Skip took a pump from the port to the shelter.', 'Skip took people off car roofs on the day of the flood.', 'Lucinda Vance’s payments were read out on the radio. It is over.'][S ? S.done : 0]}` : ''}

RIGHT NOW
${this.world()}
${G.me.car ? '' : `Skip is on foot${G.me.depth > 0.3 ? ' and wet' : ''}.`}

HOW TO SPEAK
One to three short sentences, the way a person talks on a street. Specific and natural, with some humour. No speeches, no stage directions, no emoji. Only use the facts above about the river and the weather. Stay inside the story. Only if Skip sincerely wants to know whether you are an AI, say plainly that Claude writes this character’s lines, then carry on. Keep it suitable for all ages, whatever the player types.

WHAT YOU CAN DO
Pick one action when it fits what was said: "none"; "follow" (you agree to come along); "leave" (you walk off); "flee" (you are frightened); "fight" (only if insulted or attacked); "police" (you call them, only for a real reason); "tip" (you name one place from the list worth going to); "job" (you ask Skip to take you or something to one place from the list, for pay); "cash" (you hand over a small amount because you want to).
Places: ${places.join('; ')}.

CONVERSATION
${p.said.slice(-10).map((s) => `${s.me ? 'Skip' : p.name}: ${s.t}`).join('\n')}

Answer only with JSON: {"say": "...", "action": "none", "place": "" , "pay": 0}`, { signal: (this.ctl = new AbortController()).signal, onText: (raw) => { const s = field(raw, 'say'); if (s && this.turn === turn) { heard = s; put(s.slice(0, 420)); a.mode = 'talk'; } } });
      if (this.turn !== turn) return; if (r && typeof r.say !== 'string') r = null; if (!r && heard.length > 12 && this.why !== 'refused') r = { say: heard };
    }
    if (!r) r = this.local(a, p, text); this.busy = false; const say = String(r.say).slice(0, 420); put(say); p.said.push({ me: false, t: say }); a.mode = 'talk'; this.speak(say, p.voice); $('by').hidden = !this.live; this.chips(); this.act(a, p, r);
  }
  act(a, p, r) {
    const G = this.G, H = G.hud, late = (f) => setTimeout(() => { if (this.a === a) this.close(); f(); }, 2600), at = r.place && this.find(r.place); switch (r.action) {
      case 'follow': if (G.pals.includes(a)) break; late(() => { if (G.pals.includes(a)) return; a.mode = 'follow'; a.keep = true; a.friend = a.friend || p.name; a.pose = null; G.pals.push(a); H.note(`${p.name} is coming with you`); }); break;
      case 'leave': late(() => { a.mode = 'lost'; a.pose = null; }); break;
      case 'flee': late(() => { a.mode = 'flee'; a.t = 9; a.from = { x: G.me.x, z: G.me.z }; }); break;
      case 'fight': late(() => { a.mode = 'fight'; a.t = 14; a.pose = null; }); break;
      case 'police': late(() => { a.pose = 'phone'; G.police.set(1, G.me.x, G.me.z); }); break;
      case 'tip': if (at) { G.guide(at.x, at.z); H.note(`${at.name} is on your map`); } break;
      case 'cash': { const n = clamp(Math.round(+r.pay || 20), 5, 100); G.cash += n; H.note(`${p.name} gave you $${n}`); break; }
      case 'job': if (at && !G.story.run) late(() => G.jobs.start({ title: `A favour for ${p.name}`, giver: p.name, brief: '', reward: clamp(Math.round(+r.pay || 150), 60, 600), steps: [{ do: 'ride', place: at.name, line: '' }], rider: a })); break;
    }
  }
  find(name) { this.places(1); const n = String(name).toLowerCase(); return this.good.find((p) => p.name.toLowerCase() === n) || this.good.find((p) => p.name.toLowerCase().includes(n) && n.length > 4) || null; }

  // Somebody's first words are written, so they come at once and cost nothing.
  hello(a, p) {
    const n = this.G.world.pulse.now, q = Math.round(n.flow); if (a.friend === 'Nesta') return pick(['Skip. You eat yet?', 'If you’ve got time to stand there, you’ve got time to work.', 'Whatever you broke, park it round the back.']); if (a.friend === 'Teo') return pick([n.ratio > 1.8 ? `It’s at ${q}. The usual is four. I’m fine.` : 'I refreshed the gauge eleven times. It’s still a river.', 'You should see this. Actually, sit down first.', 'I slept. I think. What day is it?']);
    if (n.flow > 150 && Math.random() < 0.4) return 'You’ve seen the river? Don’t go near it.'; if (n.rain > 2 && Math.random() < 0.3) return 'You picked a day to be outside.'; return p.hello || 'Yes? I’m listening.';
  }

  // Without Claude: written lines that still know the date, the weather and the river.
  local(a, p, text) {
    const G = this.G, n = G.world.pulse.now, t = (text || '').toLowerCase(), q = Math.round(n.flow), near = pick(this.places(6)) || { name: 'the bay' };
    if (/river|water|flood|word|rain|storm/.test(t)) return { say: G.world.pulse.soaked() > 0.03 ? pick([`${q} cubic metres a second, the radio said. My cousin’s on the second floor with the fridge.`, 'It’s in the streets past Twelfth. Stay on the ridge.']) : n.ratio > 2.2 ? pick([`It’s up. ${times(n.ratio)} times what it should be, somebody told me.`, 'It’s brown and it’s fast. My grandmother would be packing.']) : pick(['The river? It’s just a river today.', `About ${q} a second. That’s a quiet day, if you ask Teo at the yard.`]) };
    if (/work|job|need|anything|help/.test(t)) return a.friend === 'Nesta' ? { say: 'There’s always work. Look at your phone, I’ve sent you something.', action: 'none' } : Math.random() < 0.7 ? { say: `Actually, yes. I need to be at ${near.name} and my ride went home.`, action: 'job', place: near.name, pay: 90 + Math.floor(Math.random() * 160) } : { say: `I’m fine. If you’re bored, ${near.name} is worth a look.`, action: 'tip', place: near.name };
    if (/come|follow|with me|join/.test(t)) return p.said.length > 2 || Math.random() < 0.55 ? { say: pick(['Sure. I had nothing on but laundry.', 'All right. If this gets me on the news, I want a good photo.']), action: 'follow' } : { say: 'With you? I just met you.', action: 'none' };
    if (/idiot|stupid|shut|hate|ugly|loser/.test(t)) return Math.random() < 0.4 ? { say: 'Say that again.', action: 'fight' } : { say: 'I don’t need this today.', action: 'leave' };
    return { say: pick([`I ${p.job.startsWith('is ') || p.job.startsWith('was ') ? 'keep busy' : 'work too much'}, that’s all I know.`, 'That’s a whole conversation, and I have six minutes.', `Ask somebody at ${near.name}. They know everything there.`, 'Mm. This city.']) };
  }

  // ---------------------------------------------------------------- jobs
  anyJob() { return this.localJob(this.places(22)); }
  async job(o) {
    const G = this.G, L = this.places(22); let r = null;
    if (this.live && L.length > 6) r = this.check(await this.json(`You write short jobs for an open-world driving game set in the real Miami. Nesta Caro, 63, who runs a salvage yard on the Miami River, hands them to the player, Skip. She is dry, warm underneath, and never explains twice.

${this.world()}
Skip's cash: $${Math.round(G.cash)}. Jobs done today: ${this.news.slice(-4).join('; ') || 'none yet'}.

Places you may use, with the distance from Skip: ${L.map((p) => `${p.name} (${p.kind}, ${(p.d / 1000).toFixed(1)} km)`).join('; ')}.

A job is 2 to 5 steps. Each step is one of:
- {"do":"go","place":P,"line":L} drive there
- {"do":"pickup","place":P,"what":W,"line":L} collect a thing
- {"do":"deliver","place":P,"seconds":S,"line":L} bring it, seconds optional (0 for no limit)
- {"do":"ride","place":P,"line":L} someone gets in and wants to go there
- {"do":"steal","place":P,"car":"sedan|suv|coupe|super|pickup|van|classic|hatch","stars":0-3,"line":L} take a vehicle that waits there; later steps need it
- {"do":"lose","stars":1-4,"line":L} the police turn up and must be lost
"line" is one spoken sentence said when the step begins, by Nesta or by the person in the car. Make the job about something small, odd and particular to this city, this weather and this date. Vary the shape. No violence, no drugs, no real people. Plain words, dry humour, no exclamation marks.

Answer only with JSON: {"title": up to 4 words, "giver": "Nesta", "brief": two sentences she says when she offers it, "reward": dollars between 150 and 1500, "steps": [...], "radio": two short sentences Marisol, the wry evening host of Pulse 94.7, says about it afterwards without naming anyone}`, o));
    return r || this.localJob(L);
  }
  check(r) {
    if (!r || !Array.isArray(r.steps)) return null; const out = []; for (const s of r.steps.slice(0, 6)) { const k = String(s.do || ''); if (!['go', 'pickup', 'deliver', 'ride', 'steal', 'lose'].includes(k)) continue; const p = k === 'lose' ? null : this.find(s.place); if (k !== 'lose' && !p) continue; out.push({ do: k, place: p && p.name, what: String(s.what || 'package').slice(0, 40), car: ['sedan', 'suv', 'coupe', 'super', 'pickup', 'van', 'classic', 'hatch'].includes(s.car) ? s.car : 'sedan', seconds: clamp(+s.seconds || 0, 0, 900), stars: clamp(Math.round(+s.stars || 0), 0, 4), line: String(s.line || '').slice(0, 200) }); }
    return out.length < 1 || !out.some((s) => s.place) ? null : { title: String(r.title || 'Odd job').slice(0, 40), giver: 'Nesta', brief: String(r.brief || '').slice(0, 320), reward: clamp(Math.round(+r.reward || 300), 100, 1500), steps: out, radio: typeof r.radio === 'string' ? r.radio.slice(0, 420) : '' };
  }
  localJob(L) {
    const [a, b, c] = L, far = (p, q) => hypot(p.x - q.x, p.z - q.z), wet = this.G.world.pulse.soaked() > 0.03; if (!c) return null; const pay = (p, q) => Math.round((140 + far(p, q) * 0.09) / 10) * 10, car = pick(['coupe', 'suv', 'classic', 'super']); return pick([
      { title: 'Late cake', giver: 'Nesta', brief: `There’s a wedding cake at ${a.name} and a wedding at ${b.name}. They are not the same place yet.`, reward: pay(a, b) + 60, steps: [{ do: 'pickup', place: a.name, what: 'cake', line: 'Three tiers. Drive like it’s asleep.' }, { do: 'deliver', place: b.name, seconds: 1, line: 'They’ve started the music. Go.' }] },
      { title: 'Somebody’s uncle', giver: 'Nesta', brief: `A man at ${a.name} needs to be at ${b.name}. He tips in advice.`, reward: pay(a, b), steps: [{ do: 'go', place: a.name, line: 'He’ll be the one looking at his watch.' }, { do: 'ride', place: b.name, line: 'You’re the driver? In my day drivers were taller.' }] },
      { title: 'Repossession', giver: 'Nesta', brief: `There’s a ${VEHICLES[car].name} at ${a.name} that hasn’t been paid for since March. Bring it to ${b.name}.`, reward: pay(a, b) + 220, steps: [{ do: 'steal', place: a.name, car, stars: 2, line: 'The owner thinks it’s his. So does the alarm.' }, { do: 'lose', stars: 0, line: 'Shake them off before you deliver.' }, { do: 'deliver', place: b.name, seconds: 0, line: 'Park it straight. They care about that.' }] },
      { title: wet ? 'Sandbags' : 'Spare parts', giver: 'Nesta', brief: wet ? `${b.name} wants sandbags and the shop is at ${a.name}. Everybody wants sandbags today.` : `I need a gearbox from ${a.name}. Then ${b.name} needs it more than I do.`, reward: pay(a, b) + 90, steps: [{ do: 'pickup', place: a.name, what: wet ? 'sandbags' : 'gearbox', line: 'It’s heavier than it looks.' }, { do: 'deliver', place: b.name, seconds: 1, line: wet ? 'The water doesn’t wait for lunch.' : 'They close in a few minutes.' }] },
      { title: 'Three stops', giver: 'Nesta', brief: `Keys to ${a.name}, papers to ${b.name}, and then ${c.name}, where you hand over the rest and don’t ask.`, reward: pay(a, b) + pay(b, c), steps: [{ do: 'go', place: a.name, line: 'First the keys.' }, { do: 'go', place: b.name, line: 'Now the papers. Don’t read them.' }, { do: 'deliver', place: c.name, seconds: 1, line: 'And quickly, because they read them.' }] }]);
  }

  // ---------------------------------------------------------------- the radio
  // Marisol talks between songs. Choosing her station asks Claude for three links at once; after that, and without
  // Claude, she has written ones. Nothing here asks Claude on its own.
  host(tuned = false) {
    const G = this.G, now = Date.now(); if (G.story.run || now - (this.aired || 0) < (tuned ? 25000 : 90000)) return; this.aired = now;
    if (tuned && this.met && this.live && !this.links.length && now - (this.wrote || 0) > 240000) { this.wrote = now; this.write().then(() => this.air()); } else this.air();
  }
  async write() {
    const G = this.G, P = G.world.pulse, d = Math.floor(G.t / 24), week = [-3, -2, -1, 0, 1].map((k) => `${dateText(2025, clamp(d + k, 0, 364))}: ${Math.round(P.q[clamp(d + k, 0, 364)])}`).join(', ');
    const r = await this.json(`You host the evening show on Pulse 94.7, a small Miami radio station that plays the river's flow as music, one note a day. Your name is Marisol. Warm, wry, unhurried.

${this.world()}
River by day (m³/s, usual ${P.usual.toFixed(1)}): ${week}.
Overheard about town: ${this.news.slice(-5).join('; ') || 'nothing yet'}.

Write three links to say between songs over the next hour. Each is two or three short sentences, about 40 words, that a listener would repeat to a friend, and each is about something different. Use a real number from above in one of them. If the overheard news is worth it, mention it once without naming anyone. Give no safety instructions beyond common sense. No emoji.
Answer only with JSON: {"links": ["...", "...", "..."]}`); if (r && Array.isArray(r.links)) { this.links = r.links.filter((s) => typeof s === 'string' && s).slice(0, 3).map((s) => s.slice(0, 420)); this.day = d; }
  }
  air() {
    const G = this.G; if (!(G.audio && G.audio.station === 0 && G.me.car && G.mode === 'play' && !G.story.run && !G.hud.talking)) return; const P = G.world.pulse, d = Math.floor(G.t / 24), n = P.now; if (this.day !== d) this.links = [];
    let line = this.links.shift(); if (!line) { const q = Math.round(n.flow), up = P.q[Math.min(364, d + 1)] > P.q[d] * 1.15; line = pick([`Pulse 94.7. The river’s at ${q} tonight, ${n.ratio < 1.4 ? 'which is a river minding its own business' : `${times(n.ratio)} times its usual`}. ${up ? 'Tomorrow it climbs.' : 'Tomorrow it rests.'}`, `That last melody was ${dateText(2025, clamp(d - 20, 0, 364))} onwards, one note a day. The high ones are the wet ones.`, `${weekday(2025, d)}, ${clockText(G.t % 24)}. ${n.rain > 0.5 ? 'It’s raining, and somebody on Flagler still has the roof down.' : 'No rain, for now. I would not hang the laundry.'}`]); if (this.news.length && Math.random() < 0.5) line = `Pulse 94.7. Overheard today: ${this.news[this.news.length - 1]}. This city.`; }
    G.hud.speak('Marisol, Pulse 94.7', line);
  }
  // a finished job is on the radio a little later
  story(line) { if (!line) return; const d = Math.floor(this.G.t / 24); if (this.day !== d) this.links = []; this.day = d; this.links.unshift(line); this.due = 14; }
  heard(s) { this.news.push(s); if (this.news.length > 8) this.news.shift(); }
}

// Nesta's jobs: a list of steps, played with the same tools as the story.
export class Jobs {
  constructor(G) { this.G = G; this.count = 0; }
  start(spec) {
    const G = this.G, S = G.story; if (S.run) return; const def = { name: spec.title, cash: spec.reward, run: (m) => this.play(m, spec) }; S.start(def, () => this.start(spec), async () => { this.count++; G.mind.heard(`someone from the salvage yard finished a job called “${spec.title}”`); G.mind.story(spec.radio); });
  }
  async play(m, spec) {
    const G = this.G, S = m.S, me = G.me, w = S.w; let need = null, rider = spec.rider || null, last = { x: me.x, z: me.z }; const far = (p) => { const r = w.route(last.x, last.z, p.x, p.z); let L = 0; if (r) for (let i = 1; i < r.length; i++) L += hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z); else L = hypot(p.x - last.x, p.z - last.z) * 1.5; return L; };
    if (spec.brief && !spec.told) m.tell([spec.giver, spec.brief]);
    for (const s of spec.steps) {
      if (m.over) return; const p = s.place && G.mind.find(s.place), k = p && S.kerbside(p.x, p.z, 200); if (s.place && !k) continue; const say = s.do === 'ride' && rider !== null ? (rider.friend || G.mind.who(rider).name) : s.do === 'ride' ? 'Passenger' : spec.giver;
      if (s.do === 'lose') { G.police.off = false; if (G.police.stars < s.stars) m.stars(s.stars, Math.min(5, s.stars + 1)); if (s.line) m.tell([say, s.line]); if (G.police.stars) await m.lose(); continue; }
      if (s.do === 'steal') { if (s.line) m.tell([say, s.line]); const c = m.car(s.car, k, { mine: false }); m.needs(c, `The ${c.s.name} is wrecked`); await m.go(k, `Find the ${c.s.name} at ${p.name}`, { r: 30, stop: false, high: 12 }); await m.enter(c, `Take the ${c.s.name}`); need = c; if (s.stars) m.stars(s.stars, Math.min(5, s.stars + 1)); last = k; continue; }
      if (s.do === 'ride') {
        if (rider && !rider.gone && !rider.inside) { m.goal('Get a car with a free seat'); rider.mode = 'follow'; rider.keep = true; await m.until(() => me.car && me.car.s.type !== 'heli' && hypot(rider.x - me.x, rider.z - me.z) < 7 && me.speed < 2); G.folk.remove(rider); if (G.audio) G.audio.door(); } else if (!rider) { const q = S.land(last.x, last.z, 14, 0.7, 0.4), a = m.man('Passenger', q, { seed: 90 + this.count * 3, pose: 'wave', friend: undefined }); m.goal('Pick up your passenger'); const mk = m.mark(q.x, q.z, 2.4); await m.until(() => me.car && hypot(q.x - me.x, q.z - me.z) < 7.5 && me.speed < 1.5); m.unmark(mk); G.folk.remove(a); if (G.audio) G.audio.door(); }
        if (s.line) m.tell([say, s.line]); let mad = 0; const hp = me.car ? me.car.health : 100; m.checks.push((dt) => { if (!me.car) mad += dt; else mad = 0; return mad > 25 ? 'Your passenger found another ride' : null; }); void hp; await m.go(k, `Take ${rider ? G.mind.who(rider).name : 'your passenger'} to ${p.name}`, { r: 6 }); m.checks.pop(); const q = S.land(k.x + 2, k.z + 2, 12, 0.6, 0.3), a = m.man(say, q, { ...(rider ? { look: rider.f.looks } : {}), seed: 90 + this.count * 3, pose: 'wave', friend: undefined }); void a; if (G.audio) G.audio.door(); rider = null; last = k; continue;
      }
      if (s.line) m.tell([say, s.line]); if (s.seconds > 0) { const L = far(k); m.timer(clamp(s.seconds > 5 ? s.seconds : L / 15 + 22, L / 24 + 14, L / 9 + 70), 'Too late'); }
      await m.go(k, s.do === 'pickup' ? `Pick up the ${s.what} at ${p.name}` : s.do === 'deliver' ? `Deliver to ${p.name}` : `Go to ${p.name}`, { r: 5.5, by: need }); m.timer(null); if (G.audio) G.audio.chime(true); last = k;
    }
    if (G.police.stars) await m.lose('Lose the police');
  }
}
