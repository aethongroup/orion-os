/* LUCID desk control, from a request.
   One sentence, one real plan, and nothing invented in between.

   The Windows shell has an agent behind it (preload: window.aethonDesktop.agent, with state, start,
   request and onEvent). Until now the page never called it: every plan LUCID ever ran came from a
   gate handing it a task over the pipe, so the thing he saw in the videos - he types a request, LUCID
   plans it, he approves, it acts - had no path in the app at all. This file is that path.

   It reads what the person typed and answers in exactly three ways, the same three lucid-control.js
   uses on the phone:

     task    - the sentence asks the machine to do the one thing the agent has proved it can do: read
               the screen. The plan card opens with that step in front of him, and nothing runs until
               he approves it.
     refuse  - the sentence asks the machine to do something there is no step for yet. It says so on
               screen, at once, in the words below. It never becomes a chat reply that sounds like it
               might have happened.
     chat    - anything else. The caller sends it to the model as usual.

   Rules this file keeps:
     - no plan for a sentence that was not an order: "what is on my screen" is a question, and it goes
       to the model like any other question;
     - nothing runs without an approval: the plan is shown first, every time;
     - the words are the product's own, in both registers, and they say what will happen before it does;
     - a bridge that is not there is said out loud, never swallowed.
*/
(function () {
  'use strict';

  var T = {
    en: {
      planTitle: 'What LUCID will do',
      approve: 'Approve',
      deny: 'Cancel',
      running: 'Working on the approved plan.',
      approvalUnknown: 'The agent did not confirm how the plan ended.',
      refused: 'I cannot do that on the computer yet. What I can do here right now is read the screen or open a program.',
      deskOnly: 'That works in the LUCID desktop app only.',
      noBridge: 'This build of the app has no computer-control bridge, so nothing was started.',
      notRunning: 'The agent is not running, so nothing was started.',
      denied: 'Cancelled. Nothing was done.',
      permissionTitle: 'Before I do this, you decide',
      allowOnce: 'Allow once',
      allowAlways: 'Always allow this',
      permissionSent: 'Answered.'
    },
    ar: {
      planTitle: 'ما سيفعله LUCID',
      approve: 'موافق',
      deny: 'إلغاء',
      running: 'بنفّذ الخطة اللي وافقت عليها.',
      approvalUnknown: 'الوكيل ما أكدش الخطة خلصت إزاي.',
      refused: 'لا أستطيع فعل هذا على الكمبيوتر بعد. اللي أقدر أعمله هنا دلوقتي إني أقرأ الشاشة أو أفتح برنامج.',
      deskOnly: 'هذا يعمل في تطبيق LUCID على الكمبيوتر فقط.',
      noBridge: 'هذه النسخة من التطبيق لا تحتوي على جسر التحكم بالكمبيوتر، لذلك لم يبدأ شيء.',
      notRunning: 'الوكيل لا يعمل، لذلك لم يبدأ شيء.',
      denied: 'أُلغي. لم يُفعل شيء.',
      permissionTitle: 'قبل أن أفعل هذا، القرار لك',
      allowOnce: 'اسمح مرة واحدة',
      allowAlways: 'اسمح دائمًا',
      permissionSent: 'تم الرد.'
    }
  };

  /* The words this reader understands, in the person's own registers. Kept as words, not as one long
     regex, so a case can be planted for each of them in tests/lucid-desk-agent-cases.mjs. */
  /* THE WORDS ARE NORMALISED THE SAME WAY THE SENTENCE IS. Written raw, every Arabic word carrying a
     haraka, a shadda or a ta-marbuta stopped matching the sentence it was meant to catch: "الشاشة"
     normalises to "الشاشه" and "صوّر" to "صور", so the reader answered chat to "صوّر الشاشة" while the
     English case passed - a bug that only shows in the register the person actually uses. */
  var SCREEN = ['screen', 'display', 'monitor', 'شاشة', 'الشاشة', 'شاشتى', 'شاشتي'];
  var READ_VERB = ['read', 'look', 'see', 'show', 'capture', 'screenshot', 'take', 'اقرا', 'اقرأ', 'شوف',
    'بص', 'صور', 'صوّر', 'صورلي', 'وريني', 'ورينى', 'التقط'];
  /* Only verbs that cannot mean "compose something for me". "write" and "type" are deliberately NOT
     here: "write me a poem" and "اكتب رسالة لوالدتي" are requests to the model, and answering them
     with a refusal would be the app refusing to write. */
  var MACHINE_VERB = ['open', 'close', 'click', 'press', 'launch', 'install', 'delete', 'scroll',
    'minimize', 'maximize', 'uninstall', 'افتح', 'اقفل', 'اضغط', 'شغل', 'نزل', 'احذف', 'انقل', 'صغر', 'كبر'];
  /* OPENING A PROGRAM IS THE SECOND THING THE AGENT CAN ACTUALLY DO. Measured 2026-12-26: the agent's own
     planner already turns "open chrome" into an open_app step (lucid-desk-agent-src/src/planner.js), and
     this reader refused it before the agent was ever asked - so the one capability behind the card that
     existed was reading the screen, while a second one sat wired and unreachable. The reader's job is to
     route, not to keep a second list of what the agent can do; the agent's plan and its own refusal are
     authoritative, and nothing runs without the approval card either way. */
  var OPEN_VERB = ['open', 'launch', 'افتح', 'فتح', 'شغل'];
  /* The app's own nouns are not the machine's: "open a new chat" is the page's business, and sending it to
     the machine as a program name would open nothing and say so in the wrong words. */
  var APP_OWNED = ['chat', 'chats', 'conversation', 'conversations', 'message', 'messages', 'محادثه', 'محادثات', 'رساله', 'رسائل'];
  var QUESTION = ['what', 'which', 'why', 'how', 'هل', 'ايه', 'إيه', 'ليه', 'ازاي', 'إزاي', 'كام'];
  var NEGATION = ['not', 'dont', "don't", 'never', 'مش', 'لا', 'مت', 'بلاش'];

  function norm(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')   /* harakat and tatweel */
      .replace(/[إأآا]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[^\p{L}\p{N}\s?؟]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function has(list, tokens, joined) {
    for (var i = 0; i < list.length; i++) {
      var w = list[i];
      if (w.indexOf(' ') >= 0 ? joined.indexOf(' ' + w + ' ') >= 0 : tokens.indexOf(w) >= 0) return true;
    }
    return false;
  }

  /* Every list above is put through the same normaliser as the sentence, once, here. */
  [SCREEN, READ_VERB, MACHINE_VERB, OPEN_VERB, APP_OWNED, QUESTION, NEGATION].forEach(function (list) {
    for (var i = 0; i < list.length; i++) list[i] = norm(list[i]);
  });

  /* The reader. Returns one of the three answers and nothing else. */
  function classify(text) {
    var raw = String(text == null ? '' : text);
    var n = norm(raw);
    var tokens = n ? n.split(' ') : [];
    var joined = ' ' + tokens.join(' ') + ' ';
    var question = /[?\u061F]/.test(raw) || has(QUESTION, tokens, joined);
    var negation = has(NEGATION, tokens, joined);
    var screen = has(SCREEN, tokens, joined);
    var readVerb = has(READ_VERB, tokens, joined);
    var machineVerb = has(MACHINE_VERB, tokens, joined);

    if (screen && readVerb && !negation && !question) {
      return { kind: 'task', task: 'screen-read', steps: ['screenshot'], why: 'the sentence named the action and the thing' };
    }
    /* The renderer recognizes the order, not installed program names. The planner's
       scoped route matches the target against its single alias table. */
    var openVerb = has(OPEN_VERB, tokens, joined);
    if (openVerb && !negation && !question) {
      var owned = tokens.some(function (w) { return APP_OWNED.indexOf(w) >= 0; });
      if (!owned) return { kind: 'task', task: 'open-app', scope: 'open_app', why: 'open order candidate' };
    }
    if (machineVerb && !negation && !question) {
      return { kind: 'refuse', why: 'a computer order with no step behind it yet' };
    }
    return { kind: 'chat', why: 'not a computer order' };
  }

  /* ---------- doing it ---------- */

  function bridge() {
    try { return (typeof window !== 'undefined' && window.aethonDesktop && window.aethonDesktop.agent) ? window.aethonDesktop.agent : null; }
    catch (e) { return null; }
  }
  /* Present means the method exists, not that a string was found. */
  function available() {
    var b = bridge();
    return !!(b && typeof b.request === 'function');
  }
  function lang() {
    try { return (document.documentElement.lang || '').toLowerCase().indexOf('ar') === 0 ? 'ar' : 'en'; }
    catch (e) { return 'en'; }
  }
  function s(k) { return T[lang()][k] || T.en[k]; }

  function up(st) { return !!(st && (st.running === true || st.started === true || st.connected === true)); }
  /* Poll the agent's own state until it says it is up, or the tries run out. It never invents an answer:
     when the last state still says not running, the request goes out anyway and the agent's own refusal is
     what the person sees. */
  function waitUp(b, tries, every, trace) {
    var n = 0, lastErr = null;
    function one() {
      if (!b.state) return Promise.resolve(true);
      return Promise.resolve(b.state()).then(function (st) {
        if (trace) trace.state = st;
        if (up(st)) return true;
        if (++n >= tries) return false;
        return new Promise(function (r) { setTimeout(r, every); }).then(one);
      }).catch(function (e) {
        /* A state() THAT THROWS IS NOT "THE AGENT IS DOWN": it is the bridge failing, and it is kept so the
           refusal can say which. Returning false here without recording it is how four runs learned nothing. */
        lastErr = String(e && e.message || e);
        if (trace) trace.state = { threw: lastErr };
        return false;
      });
    }
    return one();
  }

  /* ASK UNTIL THE AGENT ANSWERS SOMETHING THAT IS NOT "I AM NOT RUNNING".
     Measured on run 51496124089 (1.10.148), from the trace the page now carries: state answered
     {"started":true,"connected":true,...,"lastErrorBeforeConnect":"connect ENOENT \\\\.\\pipe\\lucid-agent-v1"},
     so the page believed the agent was up and asked at once - and the request came back as the not-running
     refusal. The client's own bookkeeping says connected before the pipe accepts a command. So the page asks,
     and asks again while the only answer is that refusal, for the same twenty seconds. It never retries a plan
     it got, and it never retries a refusal the agent meant about the request. */
  function askUntilAnswered(b, text, trace, scope) {
    var n = 0, last = null;
    function one() {
      /* THE FIELD IS `instruction`, WHICH IS THE ONE THE AGENT READS. Seven Windows runs typed the sentence,
         routed it correctly, started the agent and got {result:{}} back with no plan, because this line sent
         {text:...} and agent.js onTask reads msg.instruction: an empty instruction returns early and the
         reply is a success envelope carrying nothing. The harness in the same runs sent instruction and got
         a plan (pl89622a49). One wrong key name, seven builds. */
      var payload = { instruction: String(text == null ? '' : text) };
      if (scope) payload.scope = scope;
      return Promise.resolve(b.request('task', payload, 20000)).then(function (plan) {
        last = plan;
        var notUp = !plan || plan.ok !== true || !plan.planId;
        /* RETRY ON ANY ANSWER THAT IS NOT A PLAN. Narrowing this to the error string 'agent_not_running'
           was a guess at a shape nobody had seen: run 51500790241 (1.10.149) still refused in 0.9 s, so the
           answer did not carry the field the guess looked for. A plan is the only success, so anything else
           is asked again for the same twenty seconds, and every distinct answer is kept in the trace. */
        if (!notUp || (plan && plan.event === 'result' && plan.ok === false) || ++n >= 40) return plan;
        if (trace) { trace.retries = n; (trace.answers = trace.answers || []).push(String(JSON.stringify(plan)).slice(0, 200)); }
        if (trace) trace.retries = n;
        return new Promise(function (r) { setTimeout(r, 500); }).then(one);
      }).catch(function (e) {
        last = { threw: String(e && e.message || e) };
        if (++n >= 40) return last;
        return new Promise(function (r) { setTimeout(r, 500); }).then(one);
      });
    }
    return one();
  }

  /* The whole path for one typed sentence. Returns null when the sentence is not an order, so the
     caller goes on to the model; otherwise what to show, and the plan to approve.

     It never reports a result on the agent's behalf: the plan comes back from the agent, the steps come
     back from the agent, and the summary is the agent's own sentence. */
  function run(text, onEvent) {
    var c = classify(text);
    if (c.kind === 'chat') return null;
    if (c.kind === 'refuse') return { kind: 'refuse', text: s('refused'), why: c.why };
    if (!available()) return { kind: 'refuse', text: s('deskOnly'), why: 'no computer-control bridge on this platform' };
    var b = bridge();
    return {
      kind: 'task',
      planTitle: s('planTitle'),
      approve: s('approve'),
      deny: s('deny'),
      ask: function () {
        /* WHAT THE SHELL ACTUALLY SAID, kept for the refusal. Four Windows runs ended on "the agent is not
           running" and each one cost a build to learn nothing new: the page was throwing away the state,
           the start answer and the request answer, so nobody could see which of the three was the one that
           said no. The refusal now carries them, and the win row prints it. */
        var trace = { state: null, start: null, up: null, request: null };
        /* THE AGENT HAS TO BE RUNNING BEFORE IT CAN BE ASKED. Measured 2026-12-24 on the win leg: the
           sentence routed correctly and the plan never came, because nothing had started the agent and
           the answer was "the agent is not running, so nothing was started". state() first, start() when
           it is down, and then the task - the page is the only thing that knows a person asked. */
        return Promise.resolve()
          .then(function () { return b.state ? b.state() : { running: true }; })
          .then(function (st) {
            trace.state = st;
            var up = !!(st && (st.running === true || st.started === true || st.connected === true));
            if (up || !b.start) return null;
            /* A start() THAT THROWS MUST NOT SKIP THE WAIT. Measured on run 51482377810 (1.10.146): the
               page printed the notRunning refusal half a second after the sentence, and the harness's own
               request one second later got a plan back with planId pl89622a49 - so the agent was coming up
               and the page had already given up. The chain's single catch turned a rejected start() into
               "not running" without ever polling. */
            return Promise.resolve().then(function () { return b.start(); })
              .then(function (r) { trace.start = r; return r; })
              .catch(function (e) { trace.start = { threw: String(e && e.message || e) }; return null; });
          })
          /* AND THEN WAIT FOR IT. start() returns as soon as the spawn is asked for, not when the pipe is
             connected, and the first request after it answered "The agent is not running, so nothing was
             started" on run 51476892295 even though start() had been called - the shell starts the agent on
             app ready (main.js:560) and the pipe takes a moment. Asking once is asking too early. */
          .then(function () { return waitUp(b, 40, 500, trace); })
          .then(function (u) { trace.up = u; return askUntilAnswered(b, String(text == null ? '' : text), trace, c.scope); })
          .then(function (plan) {
            trace.request = plan;
            if (plan && plan.event === 'result' && plan.ok === false) return { ok: false, text: lang() === 'ar' && plan.message_ar ? plan.message_ar : s('refused'), raw: plan };
            if (c.scope && plan && plan.planId && (!Array.isArray(plan.steps) || plan.steps.length !== 1 || plan.steps[0].kind !== c.scope)) return { ok: false, text: s('refused'), raw: plan };
            if (!plan || plan.ok !== true || !plan.planId) return { ok: false, text: s('notRunning') + ' [' + JSON.stringify(trace) + ']', raw: plan };
            return { ok: true, planId: plan.planId, steps: plan.steps || c.steps, raw: plan };
          })
          .catch(function (e) { return { ok: false, text: s('notRunning'), error: String(e && e.message || e) }; });
      },
      /* A GATED STEP IS A QUESTION, AND A QUESTION NOBODY ANSWERS IS A PLAN THAT STOPS. The agent answers
         a step that needs permission with a 'permission' event carrying requestId, title_ar, lines_ar and
         the three answers it accepts, and then waits. On run 51510092478 the approve click was followed by
         thirty seconds of nothing: the page had no way to say once, always or no. */
      answerPermission: function (requestId, decision) {
        return Promise.resolve(b.request('permission', { requestId: requestId, decision: decision }, 20000))
          .then(function (r) { return { ok: !!(r && r.ok === true), raw: r }; })
          .catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      },
      approvePlan: function (planId) {
        return Promise.resolve(b.request('approve', { planId: planId }, 20000))
          .then(function (r) { return { ok: !!(r && r.ok === true), raw: r }; })
          .catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      },
      /* A DENY THAT TELLS NOBODY IS A DENY THE AGENT NEVER HEARS. This used to return the sentence and send
         nothing, and the plan waiter behind it ran its full 300 seconds before emitting 'approval_timeout' - so a
         person who pressed "no" was told, five minutes later, that the plan had timed out. The agent already accepts
         a deny (agent.js: case 'deny' -> onPlanDecision(msg, false)); the page simply never sent one. It mirrors
         approvePlan, and tools/ci/lucid-desk-deny-selftest.mjs fails if it ever goes back to sending nothing. */
      denyPlan: function (planId) {
        return Promise.resolve(b.request('deny', { planId: planId }, 20000))
          .then(function (r) { return { ok: !!(r && r.ok === true), text: s('denied'), raw: r }; })
          .catch(function (e) { return { ok: false, text: s('denied'), error: String(e && e.message || e) }; });
      },
      onEvent: function (cb) {
        try { return b.onEvent ? b.onEvent(cb) : function () {}; } catch (e) { return function () {}; }
      },
      running: s('running')
    };
  }

  var activeApproval = null;
  function watchApproval(subscribe, planId, receive, expired, timeout) {
    if (activeApproval) activeApproval();
    var closed = false, detach, timer;
    function close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      if (activeApproval === close) activeApproval = null;
      if (typeof detach === 'function') detach();
    }
    activeApproval = close;
    timer = setTimeout(function () { close(); expired(); }, timeout == null ? 180000 : timeout);
    try {
      detach = subscribe(function (event) {
        if (closed || !event || (event.planId && event.planId !== planId)) return;
        if (event.event === 'result' || event.event === 'stopped' || event.event === 'error') close();
        receive(event);
      });
      if (closed && typeof detach === 'function') detach();
    } catch (e) { close(); throw e; }
    return close;
  }

  var api = { classify: classify, run: run, available: available, strings: s, watchApproval: watchApproval };
  if (typeof window !== 'undefined') window.LucidDesk = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
