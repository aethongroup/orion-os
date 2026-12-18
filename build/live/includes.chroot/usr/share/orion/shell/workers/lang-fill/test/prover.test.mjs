// The prover's script checks, against the answers that got through on 2026-12-17.
//
// Every case below is a real answer from the instruct route for gfx_fallback_note, except the two that show
// the rule does not fire on a correct one. They are here because the prover passed all four wrong ones: it
// asked whether an answer was in the wrong script altogether, never whether one word carried two.
import test from 'node:test';
import assert from 'node:assert/strict';
import { verdict, mixedScriptWords, latinFragments } from '../tools/prover.mjs';

const SOURCE = 'Fallback graphics: this session is using a basic display driver because the usual one could not start. Everything works, but animation and transparency may be reduced.';

test('a Latin fragment inside a Cyrillic word is refused', () => {
  // The Belarusian answer the prover accepted: the second word is Cyrillic г р а ф then Latin i k a.
  const answer = 'Рэзервовая графika: гэта сэсія выкарыстоўвае базавы драйвэр відэа, бо звычайны ня змог запусціцца. Усё працуе, але анімацыя і празрыстасць могуць быць паменшаныя.';
  assert.deepEqual(mixedScriptWords(answer), ['графika']);
  const v = verdict(SOURCE, answer);
  assert.equal(v.ok, false);
  assert.match(v.reason, /mixed script inside a word/);
});

test('a German word inside a Greek answer is refused', () => {
  const answer = 'Ενδεικτικές γραφικές: αυτή η συνεδρία χρησιμοποιεί einen βασικό οδηγό εμφάνισης επειδή ο συνήθης δεν μπόρεσε να εκκινήσει. Όλα λειτουργούν, αλλά η κινούμενη εικόνα και η διαφάνεια μπορεί να μειωθούν.';
  assert.deepEqual(latinFragments(answer), ['einen']);
  const v = verdict(SOURCE, answer);
  assert.equal(v.ok, false);
  assert.match(v.reason, /Latin letters left inside a non-Latin answer: einen/);
});

test('Latin letters inside a Pashto answer are refused', () => {
  const answer = 'ګرافيکونه يې ځان ته راګرځولونکي: دا sesion د يوه بنسټيز ښودونکي درایور کاروي ځکه چې عادي یې پیل نشو کړای. ټول څه کار کوي، مګر انیمیشن او شفافیت کم شوی وي.';
  const v = verdict(SOURCE, answer);
  assert.equal(v.ok, false);
  assert.match(v.reason, /Latin letters left inside a non-Latin answer: sesion/);
});

test('a correct Japanese answer carrying a Latin acronym is not refused', () => {
  const answer = 'フォールバックグラフィックス: このセッションは基本のディスプレイドライバーを使用しています。ORBIT は動作しますが、アニメーションと透過が制限される場合があります。';
  const v = verdict(SOURCE, answer);
  assert.equal(v.ok, true, v.reason);
});

test('a correct Arabic answer carrying a short Latin unit is not refused', () => {
  const answer = 'رسوميات احتياطية: تستخدم هذه الجلسة برنامج عرض أساسيًا لأن البرنامج المعتاد لم يبدأ. كل شيء يعمل، لكن الحركة والشفافية قد تقل بمقدار 5 ms.';
  const v = verdict(SOURCE, answer);
  assert.equal(v.ok, true, v.reason);
});

test('a Latin-language answer is untouched by the script rules', () => {
  // French keeps "session", which is French and also spelled as the English word, so the prover refuses it
  // for that and not for its script. The script rules must stay silent here or every French cell fails.
  const answer = 'Graphiques de secours : cette session utilise un pilote d\'affichage basique car le pilote habituel n\'a pas pu démarrer. Tout fonctionne, mais les animations et la transparence peuvent être réduites.';
  assert.deepEqual(mixedScriptWords(answer), []);
  assert.deepEqual(latinFragments(answer), []);
  const v = verdict(SOURCE, answer);
  assert.doesNotMatch(v.reason, /script/);
  const excused = verdict(SOURCE, answer, { lang: 'fr', key: 'gfx_fallback_note', allow: [{ lang: 'fr', key: 'gfx_fallback_note', token: 'session' }] });
  assert.equal(excused.ok, true, excused.reason);
});

test('a borrowed term is excused per cell, not by a word list', () => {
  const answer = 'گرافیکونه: دا sesion د یوه بنسټیز ښودونکي ډرایور کاروي.';
  const scoped = verdict(SOURCE, answer, { lang: 'ps', key: 'gfx_fallback_note', allow: [{ lang: 'ps', key: 'gfx_fallback_note', token: 'sesion' }] });
  assert.equal(scoped.ok, true, scoped.reason);
  const elsewhere = verdict(SOURCE, answer, { lang: 'ps', key: 'another_key', allow: [{ lang: 'ps', key: 'gfx_fallback_note', token: 'sesion' }] });
  assert.equal(elsewhere.ok, false);
});

test('the English source itself is still refused', () => {
  const v = verdict(SOURCE, SOURCE);
  assert.equal(v.ok, false);
});
