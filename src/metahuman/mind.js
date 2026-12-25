import { NpcBrain } from '../character/ai/brain.js';
import { EMPLOYEES } from '../character/roster.js';
import { clamp, detectLang, isPersian } from './util.js';

/* =========================================================
   HERO MIND — Dr. Noor Haddad

   Reuses the project's NpcBrain (needs, personality, weighted work
   schedule, utility engine, decision log, memory, relationships) from
   src/character/ai/brain.js with the authored ai-researcher profile from
   src/character/roster.js.  On top of that it owns what a conversational
   NPC needs: emotion state, persistent episodic memory, goal rotation,
   a local bilingual dialogue engine and an optional host LLM provider.
   Everything runs offline; a provider is optional and never required.
   ========================================================= */

const STORAGE_KEY = 'metahuman.noor.memory.v1';
const EXPERTISE_FA = ['یادگیری بازنمایی', 'طراحی ارزیابی', 'هم‌راستایی مدل', 'بهینه‌سازی استنتاج'];
const GOAL_FA = {
  'raise evaluation coverage without slowing the release cadence': 'پوشش ارزیابی را بدون کند کردن آهنگ انتشار بالا ببرم',
  'publish the drift paper': 'مقاله‌ی دریفت را منتشر کنم',
  'mentor the two research associates': 'به دو همکار پژوهشی‌ام مسیر را نشان بدهم'
};
const KNOWLEDGE_FA = [
  'باغ مدل‌ها ۱۸۴ وظیفه‌ی ارزیابی را با امتیاز هم‌راستایی ۰٫۹۴ اجرا می‌کند',
  'آزمایش ۱۱۸ هم‌اکنون در جریان است و زمان چرخه ۲۲٪ کاهش یافته',
  'بودجه‌ی استنتاج ۸٫۲ میلی‌ثانیه محدودیتی است که هر تصمیم معماری با آن سنجیده می‌شود'
];
const POS_EN = /\b(love|adore|like|great|good|thanks|thank|beautiful|smart|clever|happy|wonderful|amazing|excellent|nice|cool|interesting|helpful|kind|brilliant|awesome|glad)\b/i;
const NEG_EN = /\b(hate|stupid|dumb|ugly|bad|sad|angry|awful|terrible|boring|tired|useless|annoying|worst|boring)\b/i;
const POS_FA = /(عالی|خوب|دوست دارم|ممنون|مرسی|سپاس|قشنگ|زیبا|باهوش|جالب|فوق‌العاده|خوشحال|مهربان)/;
const NEG_FA = /(^|\s)(بد|زشت|احمق|متنفر|خسته|غمگین|عصبانی|بی‌فایده|مزخرف|افتضاح)(\s|$|،|\.|!|\?)/;
const NAME_STOP = new Set(['tired', 'fine', 'good', 'happy', 'sad', 'sorry', 'here', 'ready', 'looking', 'feeling', 'working', 'from', 'not', 'just', 'so', 'very', 'a', 'an', 'the', 'خوب', 'خسته', 'خوشحال', 'ناراحت', 'اینجا', 'آماده', 'مشغول']);
const SUGGESTIONS_EN = [
  'Who are you?', 'What are you working on?', 'How do you feel?', 'My name is Alex.',
  'Sit down at your desk', 'Show me a gesture', 'What do you remember about me?'
];
const SUGGESTIONS_FA = [
  'کی هستی؟', 'روی چی کار می‌کنی؟', 'چه حسی داری؟', 'اسمم سارا است.',
  'بنشین پشت میزت', 'یک حرکت با دست نشانم بده', 'چه چیزی از من یادت هست؟'
];

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function cleanValue(v) { return String(v || '').replace(/[.!?،؛]+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 80); }

export class HeroMind {
  constructor(opts = {}) {
    const profile = JSON.parse(JSON.stringify(EMPLOYEES[0]));
    this.profile = profile;
    this.brain = new NpcBrain(profile, { id: 'noor-metahuman-01' }, { seed: 0x4e4f4f52 });
    this.storageKey = opts.storageKey || STORAGE_KEY;
    this.time = 0;
    this.clock = 0;
    this.autoEnabled = opts.autonomy !== false;
    this.conversationUntil = 0;
    this.emotion = { valence: 0.3, arousal: 0.4, trust: 0.5 };
    this.turns = [];
    this.facts = [];
    this.reflections = [];
    this.interactions = 0;
    this.sessionStart = Date.now();
    this.provider = null;
    this.providerInfo = { configured: false, calls: 0, failures: 0, lastError: null };
    this.autonomy = { intent: null, startedAt: 0, endsAt: 0, nextDecisionAt: 15 };
    this.lastSentiment = 0;
    this.load();
  }

  /* ---------- persistence ---------- */
  load() {
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return;
      if (Array.isArray(data.facts)) this.facts = data.facts.filter((f) => f && typeof f.text === 'string').slice(-24);
      if (typeof data.interactions === 'number') this.interactions = data.interactions;
      if (data.emotion && typeof data.emotion.valence === 'number') {
        this.emotion = {
          valence: clamp(data.emotion.valence, -1, 1),
          arousal: clamp(data.emotion.arousal ?? 0.4),
          trust: clamp(data.emotion.trust ?? 0.5)
        };
      }
      if (Array.isArray(data.reflections)) this.reflections = data.reflections.slice(-3);
    } catch (e) { /* storage unavailable: memory stays in-session */ }
  }

  save() {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify({
        facts: this.facts.slice(-24), interactions: this.interactions,
        emotion: this.emotion, reflections: this.reflections.slice(-3), updatedAt: Date.now()
      }));
    } catch (e) { /* memory still lives in this session */ }
  }

  resetMemory() {
    this.facts = [];
    this.turns = [];
    this.reflections = [];
    this.interactions = 0;
    this.emotion = { valence: 0.3, arousal: 0.4, trust: 0.5 };
    try { localStorage.removeItem(this.storageKey); } catch (e) { /* noop */ }
    return this.summary();
  }

  /* ---------- time / needs / emotion ---------- */
  tick(dt) {
    this.time += dt;
    this.brain.tick(dt, { time: this.time });
    const k = 1 - Math.exp(-dt * 0.02);
    this.emotion.valence += (0.2 - this.emotion.valence) * k;
    this.emotion.arousal += (0.4 - this.emotion.arousal) * k;
    this.emotion.trust += (0.5 - this.emotion.trust) * k * 0.35;
  }

  mood() {
    const v = this.emotion.valence, a = this.emotion.arousal;
    if (v > 0.5) return { key: a > 0.58 ? 'excited' : 'happy', en: a > 0.58 ? 'excited' : 'happy', fa: a > 0.58 ? 'پرانرژی و خوشحال' : 'خوشحال' };
    if (v > 0.2) return { key: 'warm', en: 'warm and positive', fa: 'گرم و مثبت' };
    if (v < -0.3) return { key: 'concerned', en: a > 0.55 ? 'concerned' : 'a little down', fa: a > 0.55 ? 'نگران' : 'کمی دلگیر' };
    if (v < -0.08) return { key: 'serious', en: 'serious', fa: 'جدی' };
    if (a > 0.62) return { key: 'curious', en: 'curious', fa: 'کنجکاو' };
    return { key: 'calm', en: 'calm and focused', fa: 'آرام و متمرکز' };
  }

  activeGoal() {
    const goals = this.profile.goals || [];
    const i = (this.brain.tasksDone || 0) % Math.max(1, goals.length);
    const en = goals[i] || goals[0] || '';
    return { index: i, en, fa: GOAL_FA[en] || en };
  }

  _applySentiment(text) {
    const low = String(text || '');
    let d = 0;
    if (POS_EN.test(low) || POS_FA.test(low)) d += 1;
    if (NEG_EN.test(low) || NEG_FA.test(low)) d -= 1;
    if (/[?؟]/.test(low) || /\b(why|how|what|really)\b/i.test(low) || /(چرا|چطور|چگونه|آیا)/.test(low)) this.emotion.arousal = clamp(this.emotion.arousal + 0.05);
    if (/[!]/.test(low)) this.emotion.arousal = clamp(this.emotion.arousal + 0.03);
    this.lastSentiment = d;
    if (d > 0) this.emotion.valence = clamp(this.emotion.valence + 0.07, -1, 1);
    else if (d < 0) { this.emotion.valence = clamp(this.emotion.valence - 0.11, -1, 1); this.emotion.arousal = clamp(this.emotion.arousal + 0.05); }
    return d;
  }

  /* ---------- persistent memory ---------- */
  addFact(key, value, sourceText) {
    const val = cleanValue(value);
    if (!val) return null;
    if (key === 'name') this.facts = this.facts.filter((f) => f.key !== 'name');
    if (this.facts.some((f) => f.key === key && f.value.toLowerCase() === val.toLowerCase())) return null;
    const fact = { key, value: val, text: key === 'name' ? 'Your name is ' + val + '.' : key === 'like' ? 'You like ' + val + '.' : key === 'dislike' ? 'You dislike ' + val + '.' : key === 'role' ? 'You are ' + val + '.' : val, source: cleanValue(sourceText).slice(0, 120), at: Date.now() };
    this.facts.push(fact);
    if (this.facts.length > 24) this.facts.shift();
    return fact;
  }

  extractFacts(text) {
    const found = [];
    const t = String(text || '');
    let m;
    m = t.match(/\b(?:my name is|call me|i(?:'m| am) called)\s+([A-Za-z\u0600-\u06FF][\w\u0600-\u06FF'-]{1,24}(?:\s+[A-Za-z\u0600-\u06FF][\w\u0600-\u06FF'-]{1,24})?)/i);
    if (m && !NAME_STOP.has(m[1].toLowerCase())) found.push(this.addFact('name', m[1], t));
    m = t.match(/(?:اسمم|نامم)\s+([\u0600-\u06FF\w]{2,24})(?:\s+(?:است|هست|هستم))?/);
    if (m && !NAME_STOP.has(m[1])) found.push(this.addFact('name', m[1], t));
    m = t.match(/(?:^|\s)من\s+([\u0600-\u06FF]{2,24})\s+هستم/);
    if (m && !NAME_STOP.has(m[1])) found.push(this.addFact('name', m[1], t));
    const memoryQuestion = /\b(what do you remember|do you remember|remember about me|what do you know about me|my memory)\b|(چی یادت هست|یادت هست|از من چی می‌دونی|حافظه‌ات)/i.test(t);
    m = !memoryQuestion && t.match(/\bremember (?:that )?(.{3,120})/i);
    if (m) found.push(this.addFact('note', m[1], t));
    m = t.match(/(?:یادت باشه|به خاطر بسپار|یادداشت کن)\s+(.{2,120})/);
    if (m) found.push(this.addFact('note', m[1], t));
    m = t.match(/\bI (?:like|love|enjoy|prefer)\s+([^.,!?;]{2,60})/i);
    if (m) found.push(this.addFact('like', m[1], t));
    m = t.match(/\bI (?:don't like|do not like|hate|dislike)\s+([^.,!?;]{2,60})/i);
    if (m) found.push(this.addFact('dislike', m[1], t));
    m = t.match(/(?:دوست دارم|علاقه دارم به|می‌پسندم)\s+([^.,!?،؛]{2,60})/);
    if (m && !/^(که|تو|با)/.test(m[1].trim())) found.push(this.addFact('like', m[1], t));
    m = t.match(/(?:دوست ندارم|بدم میاد از|بدم می‌آید از)\s+([^.,!?،؛]{2,60})/);
    if (m) found.push(this.addFact('dislike', m[1], t));
    m = t.match(/\bI (?:work as|am) (?:a|an)\s+([a-z][a-z ]{2,40})/i);
    if (m && !NAME_STOP.has(m[1].trim().toLowerCase())) found.push(this.addFact('role', m[1], t));
    const fresh = found.filter(Boolean);
    if (fresh.length) this.save();
    return fresh;
  }

  recallAbout(text) {
    const words = String(text || '').toLowerCase().split(/[^a-z\u0600-\u06FF]+/).filter((w) => w.length > 3);
    if (!words.length) return this.facts.slice(-6);
    const hits = this.facts.filter((f) => words.some((w) => (f.value + ' ' + f.key + ' ' + f.text).toLowerCase().includes(w)));
    return hits.length ? hits : [];
  }

  _reflect() {
    if (this.facts.length) {
      const names = this.facts.filter((f) => f.key === 'name').map((f) => f.value);
      const likes = this.facts.filter((f) => f.key === 'like').map((f) => f.value);
      let line = 'The visitor' + (names.length ? ' is ' + names[names.length - 1] : '') + (likes.length ? ' and enjoys ' + likes.slice(-2).join(', ') : '') + '.';
      this.reflections.push({ at: this.time, text: line });
      if (this.reflections.length > 3) this.reflections.shift();
    }
  }

  /* ---------- optional host LLM provider ---------- */
  setProvider(fn) {
    this.provider = typeof fn === 'function' ? fn : null;
    this.providerInfo.configured = !!this.provider;
    return this.providerInfo;
  }

  /* ---------- autonomous work loop (real NpcBrain utility engine) ---------- */
  conversationStarted() {
    this.conversationUntil = this.time + 9;
    if (this.autonomy.intent) {
      this.brain.workingAt = false;
      this.brain.currentTask = null;
      this.brain.intent = null;
      this.autonomy.intent = null;
      this.autonomy.nextDecisionAt = this.time + 9;
      return true;
    }
    this.autonomy.nextDecisionAt = Math.max(this.autonomy.nextDecisionAt, this.time + 8);
    return false;
  }

  pollAutonomy() {
    const a = this.autonomy;
    if (a.intent && this.time >= a.endsAt) {
      const done = a.intent;
      this.brain.completeTask(done, { time: this.time });
      a.intent = null;
      a.nextDecisionAt = this.time + 5 + this.brain.rng() * 5;
      this.save();
      return { type: 'done', intent: done };
    }
    if (!this.autoEnabled || a.intent || this.time < a.nextDecisionAt || this.time < this.conversationUntil) return null;
    const ctx = {
      time: this.time, hasSeat: true,
      resolve: (task) => ['desk', 'deskStand', 'lounge', 'plaza', 'station'].includes(task.place)
    };
    const intent = this.brain.chooseActivity(ctx);
    if (!intent) { a.nextDecisionAt = this.time + 4; return null; }
    this.brain.beginTask(intent);
    const dur = clamp(intent.duration || 10, 6, 13);
    a.intent = intent;
    a.startedAt = this.time;
    a.endsAt = this.time + dur;
    return { type: 'start', intent, duration: dur };
  }

  interruptAutonomy() {
    this.autonomy.intent = null;
    this.brain.workingAt = false;
    this.brain.currentTask = null;
    this.brain.intent = null;
    this.autonomy.nextDecisionAt = this.time + 8;
  }

  /* ---------- conversation ---------- */
  async respond(rawText) {
    const text = String(rawText || '').trim().slice(0, 600);
    if (!text) return null;
    const lang = detectLang(text);
    const fa = lang === 'fa-IR';
    this.interactions++;
    this.emotion.trust = clamp(this.emotion.trust + 0.015);
    this.conversationStarted();
    const sentiment = this._applySentiment(text);
    const found = this.extractFacts(text);
    if (found.some((f) => f.key === 'name')) this.emotion.trust = clamp(this.emotion.trust + 0.04);
    this.turns.push({ role: 'user', text, at: this.time });
    if (this.turns.length > 14) this.turns.shift();

    let reply = null;
    let source = 'local';
    if (this.provider) {
      this.providerInfo.calls++;
      const payload = {
        text, lang, profile: { name: this.profile.name, profession: this.profile.profession, title: this.profile.title, expertise: this.profile.expertise, knowledge: this.profile.knowledge, goals: this.profile.goals },
        emotion: { ...this.emotion }, needs: { ...this.brain.needs }, activeGoal: this.activeGoal(),
        memory: { facts: this.facts.map((f) => f.text), reflections: this.reflections.map((r) => r.text), turns: this.turns.slice(-8) },
        instructions: 'Reply in character as Dr. Noor Haddad, concise (max 2 sentences). Return JSON {text, gesture?, expression?} where gesture is Talk, Listen, Present or null and expression is neutral, friendly, happy, curious, thinking, concerned, serious or sad. You may set action to sit, stand, walk or gesture.'
      };
      try {
        const out = await Promise.race([
          Promise.resolve(this.provider(payload)),
          new Promise((_, rej) => setTimeout(() => rej(new Error('Provider timed out')), 8000))
        ]);
        if (out && typeof out.text === 'string' && out.text.trim()) {
          reply = {
            text: out.text.trim().slice(0, 700), intent: 'provider', source: 'provider',
            gesture: ['Talk', 'Listen', 'Present'].includes(out.gesture) ? out.gesture : 'Talk',
            expression: ['neutral', 'friendly', 'happy', 'curious', 'thinking', 'concerned', 'serious', 'sad'].includes(out.expression) ? out.expression : null,
            action: ['sit', 'stand', 'walk', 'gesture'].includes(out.action) ? out.action : null
          };
          source = 'provider';
        } else throw new Error('Provider returned no text');
      } catch (err) {
        this.providerInfo.failures++;
        this.providerInfo.lastError = String((err && err.message) || err);
        reply = this.localReply(text, lang, { found, sentiment });
      }
    } else {
      reply = this.localReply(text, lang, { found, sentiment });
    }
    reply.source = source;
    reply.lang = lang;
    if (reply.expression) {
      // Capability-aware mood lift: a warm answer makes her feel a little better too.
      if (reply.expression === 'friendly' || reply.expression === 'happy') this.emotion.valence = clamp(this.emotion.valence + 0.02, -1, 1);
    }
    this.turns.push({ role: 'noor', text: reply.text, at: this.time, intent: reply.intent });
    if (this.turns.length > 14) this.turns.shift();
    if (this.interactions % 4 === 0) this._reflect();
    this.save();
    return reply;
  }

  localReply(text, lang, ctx = {}) {
    const fa = lang === 'fa-IR';
    const low = text.toLowerCase();
    const found = ctx.found || [];
    const mood = this.mood();
    const goal = this.activeGoal();
    const needs = this.brain.needs;
    const near = (re) => re.test(text) || re.test(low);

    /* 1. Immediate embodied commands */
    if (near(/\b(sit|sit down|take a seat|take your seat)\b|(بنشین|بشین|روی صندلی)/i)) {
      return { intent: 'command_sit', action: 'sit', gesture: null, expression: 'friendly',
        text: fa ? 'باشه، می‌روم پشت میز می‌نشینم و کارم را ادامه می‌دهم.' : 'Of course — I will take my seat at the desk and get back to work.' };
    }
    if (near(/\b(stand|stand up|get up|stand by)\b|(بایست|پاشو|بلند شو|سر پا)/i)) {
      return { intent: 'command_stand', action: 'stand', gesture: null, expression: 'friendly',
        text: fa ? 'الان بلند می‌شوم.' : 'Standing up now.' };
    }
    if (near(/\b(walk|walk around|stretch your legs|take a walk)\b|(راه برو|راه‌روی|قدم بزن|کمی راه برو)/i)) {
      return { intent: 'command_walk', action: 'walk', gesture: null, expression: 'friendly',
        text: fa ? 'کمی راه می‌روم تا هم ذهنم تازه شود.' : 'I will walk the floor for a moment and come back.' };
    }
    if (near(/\b(wave|gesture|present|hand gesture|show me your hands)\b|(دست تکون|دست تکان|اشاره|حرکت دست|سلام کن)/i)) {
      return { intent: 'command_gesture', action: 'gesture', gesture: 'Present', expression: 'friendly',
        text: fa ? 'این هم یک حرکت دست؛ وقتی صحبت می‌کنم دست‌هایم بخشی از گفت‌وگو هستند.' : 'Here is a hand gesture — when I speak, my hands are part of the conversation.' };
    }
    if (near(/\b(smile|laugh|cheer up)\b|(لبخند|بخند|شاد باش)/i)) {
      return { intent: 'command_smile', action: null, gesture: null, expression: 'happy',
        text: fa ? 'لبخند می‌زنم؛ این موضوع واقعاً حال آدم را بهتر می‌کند.' : 'There — a smile. Some questions are worth answering with one.' };
    }
    if (near(/\b(sad|frown|be serious|concerned)\b|(غمگین|ناراحت|جدی باش)/i)) {
      return { intent: 'command_concerned', action: null, gesture: null, expression: 'concerned',
        text: fa ? 'باشد، کمی جدی‌تر نگاه می‌کنم.' : 'All right — I will take that seriously.' };
    }
    if (near(/\b(think|thinking|ponder)\b|(فکر کن|در حال فکر)/i)) {
      return { intent: 'command_think', action: null, gesture: null, expression: 'thinking',
        text: fa ? 'بگذار فکر کنم...' : 'Let me think about that for a second...' };
    }

    /* 2. Shared personal facts (an explicit memory question is answered below) */
    const isMemoryQuestion = /\b(what do you remember|do you remember|remember about me|what do you know about me|my memory)\b|(چی یادت هست|یادت هست|از من چی می‌دونی|حافظه‌ات)/i.test(text);
    if (!isMemoryQuestion && found.some((f) => f.key === 'name')) {
      const name = found.find((f) => f.key === 'name').value;
      return { intent: 'meet', gesture: 'Present', expression: 'happy',
        text: fa ? 'خوشوقتم ' + name + '! این اسم را نگه می‌دارم؛ دفعه‌ی بعد هم می‌شناسمت.' : 'It is a pleasure to meet you, ' + name + '. I will remember your name.' };
    }
    if (!isMemoryQuestion && found.some((f) => f.key === 'like')) {
      const v = found.find((f) => f.key === 'like').value;
      return { intent: 'like', gesture: 'Present', expression: 'friendly',
        text: fa ? 'چه خوب؛ ' + v + ' را به خاطر می‌سپارم. چه چیز دیگری برایت مهم است؟' : 'Good to know — I will remember that you like ' + v + '. What else matters to you?' };
    }
    if (!isMemoryQuestion && found.some((f) => f.key === 'dislike')) {
      const v = found.find((f) => f.key === 'dislike').value;
      return { intent: 'dislike', gesture: 'Talk', expression: 'friendly',
        text: fa ? 'متوجه شدم؛ ' + v + ' را دوست نداری. سعی می‌کنم حواستم باشد.' : 'Understood — you do not like ' + v + '. I will keep that in mind.' };
    }
    if (!isMemoryQuestion && found.some((f) => f.key === 'note')) {
      return { intent: 'remember', gesture: 'Present', expression: 'friendly',
        text: fa ? 'یادداشت کردم؛ این را در حافظه‌ام نگه می‌دارم.' : 'Noted — I will keep that in my memory.' };
    }

    /* 3. Social intents */
    const clean = text.trim().toLowerCase();
    if (/^(hi|hello|hey|hiya|greetings|yo|good (morning|afternoon|evening)|سلام|درود|صبح بخیر|عصر بخیر|وقت بخیر)\b/.test(clean) || /^(سلام|درود|صبح بخیر|عصر بخیر|وقت بخیر)/.test(clean)) {
      return { intent: 'greeting', gesture: 'Present', expression: 'happy',
        text: fa ? 'سلام! من نور هدادی هستم؛ خوشحالم که به آزمایشگاه دیجیتال سر زدی. دوست داری از کجا شروع کنیم؟' : 'Hello — I am Noor. I am glad you stopped by the lab. What would you like to look at first?' };
    }
    if (near(/\b(who are you|what are you|your name|introduce yourself|tell me about yourself)\b|(کی هستی|اسمت چیه|اسم شما|خودت را معرفی|معرفی کن|تو کی هستی)/i)) {
      return { intent: 'identity', gesture: 'Talk', expression: 'friendly',
        text: fa ? 'من دکتر نور هدادی هستم، پژوهشگر اصلی هوش مصنوعی در این آزمایشگاه. کارم طراحی ارزیابی‌هایی است که ضعف بنچمارک‌ها را پیدا می‌کنند.' : 'I am Dr. Noor Haddad, principal AI researcher here. I design evaluations that catch what a benchmark misses.' };
    }
    if (near(/\b(how are you|how do you feel|how are you feeling|how is it going)\b|(حالت چطوره|چطوری|چه حسی داری|خوبی|حال شما)/i)) {
      return { intent: 'feelings', gesture: 'Talk', expression: mood.key === 'concerned' ? 'concerned' : 'friendly',
        text: fa ? 'الان ' + mood.fa + ' هستم؛ تمرکزم ' + Math.round(needs.focus * 100) + ' درصد و انرژی‌ام ' + Math.round(needs.energy * 100) + ' درصد است. تو چطوری؟' : 'I feel ' + mood.en + ' right now — focus at ' + Math.round(needs.focus * 100) + ' percent and energy at ' + Math.round(needs.energy * 100) + ' percent. How are you?' };
    }
    if (near(/\b(your goal|what are you working on|what do you work on|your work|your research|what is your job|current goal)\b|(روی چی کار می‌کنی|کارت چیه|هدف|پژوهشت|تحقیقت|شغل)/i)) {
      const k = fa ? KNOWLEDGE_FA[0] : this.profile.knowledge[0];
      return { intent: 'work', gesture: 'Present', expression: 'friendly',
        text: fa ? 'هدف فعلی‌ام این است که ' + goal.fa + '. برای همین روی ' + pick(EXPERTISE_FA) + ' کار می‌کنم؛ ' + k + '.' : 'My current focus is to ' + goal.en + '. That means working on ' + pick(this.profile.expertise) + ' — ' + k + '.' };
    }
    if (near(/\b(what do you remember|do you remember|remember about me|what do you know about me|my memory)\b|(چی یادت هست|یادت هست|از من چی می‌دونی|حافظه‌ات)/i)) {
      if (!this.facts.length) {
        return { intent: 'memory', gesture: 'Talk', expression: 'thinking',
          text: fa ? 'هنوز چیزی از تو نمی‌دانم؛ اسم یا علاقه‌ای که بگویی را در حافظه‌ام نگه می‌دارم.' : 'I do not know anything about you yet — tell me your name or something you enjoy, and I will keep it.' };
      }
      const list = this.facts.slice(-5).map((f) => fa ? f.text.replace('Your name is ', 'اسمت ').replace('You like ', 'دوست داری ').replace('You dislike ', 'دوست نداری ').replace('You are ', 'تو ').replace(/\.$/, '') : f.text.replace(/\.$/, '')).join(fa ? '؛ ' : '; ');
      return { intent: 'memory', gesture: 'Talk', expression: 'thinking',
        text: fa ? 'این‌ها را از تو به یاد دارم: ' + list + '.' : 'Here is what I remember: ' + list + '.' };
    }
    if (near(/\b(what can you do|capabilities|what are you able to do|help me|how can you help)\b|(چه کارهایی می‌تونی|قابلیت|چه کاری ازت برمیاد|کمکم کن|چه کمکی)/i)) {
      return { intent: 'capabilities', gesture: 'Present', expression: 'friendly',
        text: fa ? 'می‌توانم گفت‌وگو کنم، اسم و علاقه‌هایت را به خاطر بسپارم، احساس و هدفم را بگویم، و با صورت و دست‌هایم همراه صحبت حرکت کنم. بگو بنشین، راه برو یا لبخند بزن تا انجام دهم.' : 'I can talk with you, remember names and preferences, tell you how I feel and what I am working on, and let my face and hands move with my words. Try telling me to sit, walk or smile.' };
    }
    if (near(/\b(metahuman|unreal|ue5|ue 5|lip ?sync|rig|lod|engine|rocketbox|blendshape|animation|fps)\b|(متا ?هیومن|یونریل|آنریل|موتور بازی|لیپ ?سینک|ریگ|ال‌او‌دی|انیمیشن|فریم)/i)) {
      return { intent: 'technical', gesture: 'Talk', expression: 'curious',
        text: fa ? 'این نسخه‌ی وب یک کاراکتر Rocketbox با بافت PBR، ۱۷۵ مورف صورت و انیمیشن‌های رسمی است و روی مرورگر اجرا می‌شود. MetaHuman واقعی از Unreal Engine 5.6 به بعد داخل خود ادیتور ساخته می‌شود و مسیر انتقال این کاراکتر در گزارش فنی آمده است.' : 'This web build uses a textured Rocketbox character with 175 face blendshapes, official motion clips and real LODs running in the browser. A native MetaHuman is authored inside Unreal Engine 5.6 or newer; the handoff path is in the technical report.' };
    }
    if (near(/\b(thank you|thanks|appreciate it|cheers)\b|(ممنون|مرسی|سپاس|متشکرم)/i)) {
      return { intent: 'thanks', gesture: 'Present', expression: 'happy',
        text: fa ? 'خواهش می‌کنم؛ خوشحالم که گفت‌وگو به اینجا رسید.' : 'You are very welcome. I am glad this conversation found its feet.' };
    }
    if (near(/\b(bye|goodbye|see you|farewell)\b|(خداحافظ|بای|فعلاً|بعداً می‌بینمت)/i)) {
      return { intent: 'goodbye', gesture: 'Present', expression: 'friendly',
        text: fa ? 'مراقب خودت باش؛ من همین‌جا هستم و حافظه‌ام هم می‌ماند.' : 'Take care — I will be right here, and I will remember what we talked about.' };
    }
    if (near(/\b(beautiful|gorgeous|smart|clever|amazing|awesome|brilliant|impressive|lovely)\b|(قشنگ|زیبا|باهوش|عالی|جذاب|شگفت‌انگیز)/i)) {
      return { intent: 'compliment', gesture: 'Present', expression: 'happy',
        text: fa ? 'لطف داری؛ باعث می‌شود ذهنم کمی سرزنده‌تر شود.' : 'That is kind of you — it lifts my mood a little.' };
    }
    if (near(/\b(stupid|dumb|ugly|boring|useless|annoying)\b|(احمق|زشت|بی‌فایده|مزخرف|حوصله‌سربر)/i)) {
      return { intent: 'insult', gesture: 'Listen', expression: 'concerned',
        text: fa ? 'می‌شنوم؛ شاید حق داشته باشی. کدام بخشش بیشتر آزارت داد؟' : 'I hear you. Tell me which part bothered you most, and I will try to do better.' };
    }
    if (near(/\b(joke|funny|make me laugh)\b|(لطیفه|جوک|بخندانم)/i)) {
      return { intent: 'joke', gesture: 'Talk', expression: 'happy',
        text: fa ? 'یک مدل با اطمینان ۹۹ درصد گفت مطمئن است؛ ارزیاب ما هنوز در حال بررسی این ادعاست!' : 'A model once told me it was 99 percent sure. My evaluation harness is still reviewing that claim.' };
    }

    /* 4. Default: engage with the topic and hand the conversation back. */
    const words = text.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).filter((w) => w.length > 3 && !/^(what|that|this|with|about|have|would|could|should|your|from|they|them|there|here|really|just|like|درباره|چیزی|همین|خیلی|می‌شود|داری|باشد)$/i.test(w));
    const topic = words.sort((a, b) => b.length - a.length)[0] || '';
    if (fa) {
      return { intent: 'open', gesture: 'Talk', expression: mood.key === 'curious' ? 'curious' : 'friendly',
        text: topic ? 'درباره‌ی «' + topic + '» خوب فکر کردم؛ به ' + pick(EXPERTISE_FA) + ' هم گره می‌خورد. دوست داری از کدام بخشش بگویم؟' : 'به آن فکر می‌کنم. می‌شود کمی بیشتر بگویی چه چیزی برایت مهم است؟' };
    }
    return { intent: 'open', gesture: 'Talk', expression: mood.key === 'curious' ? 'curious' : 'friendly',
      text: topic ? 'That is worth thinking about — "' + topic + '" connects to ' + pick(this.profile.expertise) + '. Which part should we pull on first?' : 'I am listening. Tell me a little more about what matters to you in that.' };
  }

  suggestions() { return isPersian(this.turns.length ? [...this.turns].reverse().find((t) => t.role === 'user').text : '') ? SUGGESTIONS_FA : SUGGESTIONS_EN; }

  summary() {
    const phase = this.brain.phase();
    const goal = this.activeGoal();
    return {
      name: this.profile.name, profession: this.profile.profession, title: this.profile.title,
      phase: phase ? phase.label : 'Work',
      needs: { focus: +this.brain.needs.focus.toFixed(2), energy: +this.brain.needs.energy.toFixed(2), social: +this.brain.needs.social.toFixed(2) },
      emotion: { valence: +this.emotion.valence.toFixed(2), arousal: +this.emotion.arousal.toFixed(2), trust: +this.emotion.trust.toFixed(2) },
      mood: this.mood(), goals: this.profile.goals.slice(), activeGoal: goal,
      expertise: this.profile.expertise, knowledge: this.profile.knowledge,
      decisions: this.brain.decisions, tasksDone: this.brain.tasksDone,
      decisionLog: this.brain.decisionLog.slice(-6),
      memory: { facts: this.facts.map((f) => ({ key: f.key, value: f.value, text: f.text })), turns: this.turns.length, reflections: this.reflections.map((r) => r.text), interactions: this.interactions },
      relationships: this.brain.relationshipSnapshot().map((r) => ({ id: r.id, kind: r.kind, topic: r.topic, strength: r.strength })),
      autonomy: { enabled: this.autoEnabled, active: !!this.autonomy.intent, intent: this.autonomy.intent ? { label: this.autonomy.intent.label, kind: this.autonomy.intent.kind, place: this.autonomy.intent.place, endsIn: +Math.max(0, this.autonomy.endsAt - this.time).toFixed(1) } : null, nextIn: +Math.max(0, this.autonomy.nextDecisionAt - this.time).toFixed(1) },
      provider: { ...this.providerInfo, offline: !this.provider },
      turns: this.turns.slice(-6)
    };
  }
}
