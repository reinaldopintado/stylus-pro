// Testes de unidade das regras de negócio do Stylus Pro (rodam no navegador real)
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
const { iniciar, ROOT } = require('./servidor');
const PORTA = +process.env.PORTA || 8765;
const ALVO = process.env.URL ? process.env.URL.replace(/\/?$/, '/') : ''; // URL=https://... testa o site publicado
const BASE = ALVO || `http://127.0.0.1:${PORTA}/`;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const EXPOSE = `window.__T={mergeDocs,canonDoc,parseMoney,waNumber,phoneFmt,pixPayload,crc16,pixKeyNorm,parseReq,packBook,unpackBook,slotsPayload,bookAvail,clientDebts,clientInfo,ensureCharges,buildMsg,first,initials,addDays,diffDays,freeSlots,daySlots,usage,retDaysFor,visitInfo,makeCaption,waMsg,parseRows,b64e,b64d,monShift,nextPeriod,todayISO,money,stats,dueReturns,bookingData,getS:function(){return S},setS:function(x){S=x},defaults,loadDemo,save,suggestedCatalog};\n})();\n</script>`;

let pass = 0, fail = 0; const fails = [];
function ok(cond, name, extra) { if (cond) pass++; else { fail++; fails.push(name + (extra !== undefined ? ' → ' + JSON.stringify(extra) : '')); } }

// verificador independente do BR Code (EMV) para validar o Pix
function crcRef(s) { let c = 0xffff; for (const ch of Buffer.from(s, 'utf8')) { c ^= ch << 8; for (let j = 0; j < 8; j++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; } return c.toString(16).toUpperCase().padStart(4, '0'); }
function parseTLV(s) { const o = {}; let i = 0; while (i < s.length) { const id = s.slice(i, i + 2), len = +s.slice(i + 2, i + 4); if (!/^\d\d$/.test(s.slice(i + 2, i + 4))) throw new Error('len inválido em ' + i); o[id] = s.slice(i + 4, i + 4 + len); i += 4 + len; } if (i !== s.length) throw new Error('TLV sobrando'); return o; }

(async () => {
  const SRC = ALVO ? await (await fetch(BASE + 'index.html', { cache: 'no-store' })).text() : fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const HTML = SRC.replace(/\}\)\(\);\s*<\/script>/, EXPOSE);
  if (HTML === SRC) throw new Error('gancho não inserido');
  const srv = ALVO ? null : await iniciar(PORTA);
  console.log('Testando: ' + BASE);
  const browser = await chromium.launch({ executablePath: CHROME });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(BASE + 'unit.html', r => r.fulfill({ contentType: 'text/html', body: HTML }));
  await page.clock.install({ time: new Date('2026-12-14T10:00:00') });
  await page.goto(BASE + 'unit.html');
  const T = (fn, ...a) => page.evaluate(([f, a]) => { const fn = eval('(' + f + ')'); return fn(window.__T, ...a); }, [fn.toString(), a]);

  // ---- dinheiro ----
  const pm = await T((t) => ['40', '40,00', '1.234,56', '1.234', '1,5', 'R$ 45,90', '', 'abc', '12.5', '0,01'].map(t.parseMoney));
  ok(pm[0] === 4000, 'parseMoney 40', pm[0]);
  ok(pm[1] === 4000, 'parseMoney 40,00', pm[1]);
  ok(pm[2] === 123456, 'parseMoney 1.234,56', pm[2]);
  ok(pm[3] === 123400, 'parseMoney 1.234 (milhar)', pm[3]);
  ok(pm[4] === 150, 'parseMoney 1,5', pm[4]);
  ok(pm[5] === 4590, 'parseMoney R$ 45,90', pm[5]);
  ok(pm[6] === null || Number.isNaN(pm[6]), 'parseMoney vazio = NaN', pm[6]);
  ok(pm[8] === 1250, 'parseMoney 12.5 (ponto decimal)', pm[8]);
  ok(pm[9] === 1, 'parseMoney 0,01', pm[9]);
  ok((await T(t => t.money(123456))) === 'R$ 1.234,56', 'money formata BRL');

  // ---- telefone ----
  const ph = await T(t => ['(67) 99999-9999', '99999-9999', '5567999999999', '067999999999', '+55 11 98888-7777', '123', '(67) 3333-4444'].map(t.waNumber));
  ok(ph[0] === '5567999999999', 'waNumber com DDD', ph[0]);
  ok(ph[1] === '5567999999999', 'waNumber sem DDD usa DDD padrão', ph[1]);
  ok(ph[2] === '5567999999999', 'waNumber já com 55', ph[2]);
  ok(ph[3] === '5567999999999', 'waNumber com 0 na frente', ph[3]);
  ok(ph[4] === '5511988887777', 'waNumber +55 SP', ph[4]);
  ok(ph[5] === '', 'waNumber inválido', ph[5]);
  ok(ph[6] === '556733334444', 'waNumber fixo', ph[6]);
  ok((await T(t => t.phoneFmt('67999999999'))) === '(67) 99999-9999', 'phoneFmt');

  // ---- nomes ----
  const nm = await T(t => [t.first('Seu João'), t.first('Roberto Silva (exemplo)'), t.first('Dona Maria Souza'), t.initials('Roberto Silva'), t.initials('')]);
  ok(nm[0] === 'Seu João', 'first mantém pronome de tratamento', nm[0]);
  ok(nm[1] === 'Roberto', 'first remove parênteses', nm[1]);
  ok(nm[2] === 'Dona Maria', 'first Dona Maria', nm[2]);
  ok(nm[3] === 'RS', 'initials', nm[3]);

  // ---- CRC e Pix ----
  ok((await T(t => t.crc16('123456789'))) === '29B1', 'crc16 vetor CCITT-FALSE 123456789=29B1');
  const pixCases = [
    ['phone', '(67) 99999-9999', 'Barbearia do Zé', 'Anastácio', 16000],
    ['cpf', '123.456.789-09', 'Barbearia Ação & Cia Ltda Muito Longa Mesmo', 'São Paulo do Potengi', 4590],
    ['email', 'Ze@Barbearia.com', '', 'Campo Grande', 0],
    ['random', '123e4567-e89b-12d3-a456-426614174000', 'Zé', '', 1],
  ];
  for (const [type, key, shop, city, amt] of pixCases) {
    const p = await T((t, type, key, shop, city, amt) => { const s = t.getS(); Object.assign(s.settings, { pixType: type, pixKey: key, shop, owner: 'José', city }); return t.pixPayload(amt); }, type, key, shop, city, amt);
    let tlv; try { tlv = parseTLV(p); } catch (e) { ok(false, 'Pix TLV válido ' + type, e.message); continue; }
    ok(tlv['00'] === '01', 'Pix 00=01 ' + type);
    ok(crcRef(p.slice(0, -4)) === p.slice(-4), 'Pix CRC confere ' + type, p);
    const mai = parseTLV(tlv['26']);
    ok(/^br\.gov\.bcb\.pix$/i.test(mai['00']), 'Pix GUI ' + type);
    ok(tlv['53'] === '986' && tlv['58'] === 'BR', 'Pix moeda/país ' + type);
    ok(amt ? tlv['54'] === (amt / 100).toFixed(2) : !('54' in tlv), 'Pix valor ' + type, tlv['54']);
    ok(tlv['59'].length >= 1 && tlv['59'].length <= 25 && /^[A-Z0-9 ]+$/.test(tlv['59']), 'Pix nome ASCII ≤25 ' + type, tlv['59']);
    ok(tlv['60'].length >= 1 && tlv['60'].length <= 15, 'Pix cidade ≤15 ' + type, tlv['60']);
    if (type === 'phone') ok(mai['01'] === '+5567999999999', 'Pix chave celular +55', mai['01']);
    if (type === 'cpf') ok(mai['01'] === '12345678909', 'Pix chave CPF só dígitos', mai['01']);
    if (type === 'email') ok(mai['01'] === 'ze@barbearia.com', 'Pix e-mail minúsculo', mai['01']);
  }
  ok((await T(t => { t.getS().settings.pixKey = ''; return t.pixPayload(100); })) === '', 'Pix vazio sem chave');

  // ---- pedido colado ----
  const pr = await T(t => [
    t.parseReq('Quero agendar terça 16/12 às 14:00'),
    t.parseReq('Pode ser dia 5/1 as 9h?'),
    t.parseReq('Olá! Quero agendar um horário 😊\n📅 Terça, 16 de dezembro às 14:00\n👤 João Pedro\n\nPara marcar: http://x/#marcar=20261216-1400-Jo%C3%A3o%20Pedro'),
    t.parseReq('sem data nenhuma'),
    t.parseReq('dia 31/02 às 10:00'),
    t.parseReq('13/13 às 10:00'),
    t.parseReq('16/12/2027 14:30'),
    t.parseReq('Meu nome: Carlos\n20/12 10h30'),
  ]);
  ok(pr[0] && pr[0].date === '2026-12-16' && pr[0].time === '14:00', 'parseReq 16/12 14:00', pr[0]);
  ok(pr[1] && pr[1].date === '2027-01-05' && pr[1].time === '09:00', 'parseReq 5/1 9h vira próximo ano', pr[1]);
  ok(pr[2] && pr[2].date === '2026-12-16' && pr[2].time === '14:00' && pr[2].name === 'João Pedro', 'parseReq link #marcar com nome', pr[2]);
  ok(pr[3] === null, 'parseReq sem data = null');
  ok(pr[4] === null, 'parseReq rejeita 31/02 (data inexistente)', pr[4]);
  ok(pr[5] === null, 'parseReq rejeita mês 13');
  ok(pr[6] && pr[6].date === '2027-12-16' && pr[6].time === '14:30', 'parseReq com ano', pr[6]);
  ok(pr[7] && pr[7].name === 'Carlos' && pr[7].time === '10:30', 'parseReq Nome: e 10h30', pr[7]);
  const lp = await T(t => [t.parseReq('29/02/2028 10:00'), t.parseReq('29/02/2027 10:00'), t.parseReq('31/12 10:00'), t.parseReq('31/04 10:00')]);
  ok(lp[0] && lp[0].date === '2028-02-29', 'parseReq aceita 29/02 em ano bissexto', lp[0]);
  ok(lp[1] === null, 'parseReq rejeita 29/02 em ano comum', lp[1]);
  ok(lp[2] && lp[2].date === '2026-12-31', 'parseReq aceita 31/12', lp[2]);
  ok(lp[3] === null, 'parseReq rejeita 31/04', lp[3]);
  const ext = await T(t => [t.parseReq('Olá! Quero agendar um horário:\nTerça, 15 de dezembro às 13:20'), t.parseReq('pode ser 3 de março às 9h?'), t.parseReq('dia 20 de janeiro de 2028 10:30'), t.parseReq('31 de fevereiro às 10:00')]);
  ok(ext[0] && ext[0].date === '2026-12-15' && ext[0].time === '13:20', 'parseReq lê a mensagem nova do agendamento', ext[0]);
  ok(ext[1] && ext[1].date === '2027-03-03' && ext[1].time === '09:00', 'parseReq "3 de março" vira próximo ano', ext[1]);
  ok(ext[2] && ext[2].date === '2028-01-20' && ext[2].time === '10:30', 'parseReq mês por extenso com ano', ext[2]);
  ok(ext[3] === null, 'parseReq rejeita "31 de fevereiro"', ext[3]);
  const lk = await T(t => [t.parseReq('#marcar=20270231-1000-Ana'), t.parseReq('#marcar=20261216-2500'), t.parseReq('#marcar=20280229-0930-Ana')]);
  ok(lk[0] === null, 'link #marcar com 31/02 rejeitado', lk[0]);
  ok(lk[1] === null, 'link #marcar com 25h rejeitado', lk[1]);
  ok(lk[2] && lk[2].date === '2028-02-29' && lk[2].time === '09:30', 'link #marcar 29/02/2028 aceito', lk[2]);

  // ---- agenda e link de horários ----
  const ag = await T(t => {
    const S = t.getS(); Object.assign(S.settings, { agWa: '(67) 99999-0000', agDays: '123456', agStart: '08:00', agEnd: '19:00', agStep: 40, agLunch1: '12:00', agLunch2: '13:00', shop: 'Barbearia do Zé', city: 'Anastácio' });
    S.appts = [{ id: 'a1', clientId: 'x', date: '2026-12-15', time: '09:20', status: 'ok' }];
    const slots = t.daySlots('2026-12-15'), free = t.freeSlots('2026-12-15'), sun = t.daySlots('2026-12-13'), past = t.freeSlots('2026-12-10');
    const today = t.freeSlots('2026-12-14');
    const P = t.slotsPayload(7), packed = t.packBook(P.p), un = t.unpackBook(packed), av = t.bookAvail(un);
    return { slots, free, sun, past, today, n: P.n, packed, un, avKeys: Object.keys(av), avTue: av['2026-12-15'], listTue: (P.list.find(x => x[0] === '2026-12-15') || [])[1] };
  });
  ok(ag.slots.every(m => !(m < 780 && m + 40 > 720)), 'daySlots respeita almoço', ag.slots);
  ok(ag.slots[0] === 480 && ag.slots[ag.slots.length - 1] + 40 <= 1140, 'daySlots dentro do expediente');
  ok(!ag.free.includes(560) && ag.free.includes(520) && ag.free.includes(600), 'freeSlots tira horário ocupado (09:20 ± 40)', ag.free);
  ok(ag.sun.length === 0, 'domingo fechado');
  ok(ag.past.length === 0, 'dia passado sem horários');
  ok(ag.today.every(m => m > 600 + 30), 'hoje só horários depois de agora+30min', ag.today);
  ok(JSON.stringify(ag.avTue) === JSON.stringify(ag.listTue), 'link de horários: ida e volta preserva horários', [ag.avTue, ag.listTue]);
  ok(ag.un.s === 'Barbearia do Zé' && ag.un.c === 'Anastácio' && ag.un.w === '5567999990000', 'link preserva nome/cidade/whats', ag.un);
  ok(!ag.avKeys.includes('2026-12-13'), 'link sem domingo');

  // ---- mensalidades ----
  const ch = await T(t => {
    const S = t.defaults(); t.setS(S); S.settings.ret = 30;
    S.services = [{ id: 's1', name: 'Corte', price: 4000 }, { id: 's2', name: 'Barba', price: 3000 }];
    S.plans = [{ id: 'p1', name: 'Pacote Mensal', items: ['s1', 's2'], perMonth: 0, price: 16000 }, { id: 'p2', name: 'Pacote 4', items: ['s1'], perMonth: 4, price: 13000 }];
    S.clients = [
      { id: 'c1', name: 'Ana', phone: '67999990001', visits: [], sub: { planId: 'p1', day: 10, start: '2026-10-05', from: '2026-10', active: true } },
      { id: 'c2', name: 'Beto', phone: '67999990002', visits: ['2026-12-01', '2026-12-05', '2026-12-08', '2026-12-10', '2026-12-12'], sub: { planId: 'p2', day: 20, start: '2026-12-14', from: '2026-12', active: true } },
      { id: 'c3', name: 'Caio', phone: '', visits: ['2026-11-01'] },
    ];
    t.ensureCharges(); const n1 = S.tx.length; t.ensureCharges(); const n2 = S.tx.length;
    const debts = S.tx.filter(x => x.clientId === 'c1').map(x => [x.period, x.due, x.amount]);
    S.tx.push({ id: 'pay1', clientId: 'c1', type: 'pay', amount: 20000, date: '2026-12-14', due: '2026-12-14', ts: 1 });
    const dd = t.clientDebts('c1').map(x => x.remaining);
    const i1 = t.clientInfo(S.clients[0]), i2 = t.clientInfo(S.clients[1]);
    const u2 = t.usage(S.clients[1]);
    const msgA = t.buildMsg(S.clients[0], 'amigavel', 'overdue', true);
    const msgF = t.buildMsg(S.clients[0], 'firme', 'total', false);
    const st = t.stats();
    const v3 = t.visitInfo(S.clients[2]);
    return { n1, n2, debts, dd, i1, i2, u2, msgA, msgF, st, v3, due: t.dueReturns().map(x => x.c.id) };
  });
  ok(ch.n1 === 4 && ch.n2 === 4, 'ensureCharges gera 3 meses (Ana) + 1 (Beto) e não duplica', [ch.n1, ch.n2]);
  ok(JSON.stringify(ch.debts) === JSON.stringify([['2026-10', '2026-10-10', 16000], ['2026-11', '2026-11-10', 16000], ['2026-12', '2026-12-10', 16000]]), 'mensalidades com vencimento certo', ch.debts);
  ok(JSON.stringify(ch.dd) === JSON.stringify([0, 12000, 16000]), 'pagamento quita a mais antiga primeiro', ch.dd);
  ok(ch.i1.balance === 28000 && ch.i1.overdue === 28000 && ch.i1.late === 34, 'saldo/vencido/atraso Ana', ch.i1);
  ok(ch.i2.balance === 13000 && ch.i2.overdue === 0 && ch.i2.next === '2026-12-20', 'Beto a vencer dia 20', ch.i2);
  ok(ch.u2.used === 5 && ch.u2.extra === 1 && ch.u2.left === 0, 'uso do pacote 4: 5 vindas = 1 extra', ch.u2);
  ok(ch.msgA.text.includes('R$ 280,00') && ch.msgA.pix === '' && ch.msgA.text.includes('novembro e dezembro'), 'mensagem amigável sem chave Pix', ch.msgA.text);
  ok(/em atraso há 34 dias/.test(ch.msgF.text), 'mensagem firme', ch.msgF.text);
  ok(ch.st.total === 41000 && ch.st.over === 28000 && ch.st.overN === 1 && ch.st.recv === 20000 && ch.st.subsN === 2 && ch.st.mrr === 29000, 'stats do painel', ch.st);
  ok(ch.v3.due && ch.v3.days === 43, 'Caio 43 dias sem vir = hora de voltar', ch.v3);
  ok(ch.due.includes('c3'), 'dueReturns inclui Caio');

  // ---- virada de mês: nova mensalidade ----
  await page.clock.setFixedTime(new Date('2027-01-02T10:00:00'));
  const roll = await T(t => { t.ensureCharges(); return t.getS().tx.filter(x => x.clientId === 'c1' && x.type === 'debt').map(x => x.period); });
  ok(roll.includes('2027-01'), 'virada do ano gera mensalidade de janeiro', roll);

  // ---- legendas e mensagens de post ----
  await page.clock.setFixedTime(new Date('2026-12-14T10:00:00'));
  const cap = await T(t => {
    const S = t.getS(); S.settings.shop = 'Barbearia do Zé'; S.settings.city = 'Anastácio'; S.settings.ig = 'barbeariadoze';
    const out = [];
    ['pacote', 'combo', 'servico', 'tabela', 'agenda', 'antesdepois', 'foto', 'depoimento', 'dica', 'indique', 'data', 'aviso'].forEach(type => {
      for (let v = 0; v < 4; v++) {
        const P = { type, variant: v, f: { title: 'T', subtitle: 'S', body: 'a\nb', price: '60,00', oldPrice: '70,00', until: '2026-12-20', cta: 'C', preset: 'natal' } };
        out.push([type, v, t.makeCaption(P), t.waMsg(P)]);
      }
    });
    return out;
  });
  const bad = cap.filter(([, , c, w]) => /undefined|NaN|null/.test(c + w));
  ok(bad.length === 0, 'legendas/mensagens sem undefined/NaN', bad.map(x => x[0] + x[1]));
  ok(cap.every(([, , c]) => c.includes('#barbearia')), 'legendas com hashtags');
  ok(JSON.stringify(await T(t => t.parseRows('Corte | 40,00\nBarba 30\nSobrancelha'))) === JSON.stringify([{ n: 'Corte', p: 'R$ 40' }, { n: 'Barba', p: 'R$ 30' }, { n: 'Sobrancelha', p: '' }]), 'parseRows tabela');
  ok((await T(t => t.b64d(t.b64e('Ação & Cia 💈')))) === 'Ação & Cia 💈', 'b64 ida e volta com acentos/emoji');
  ok(JSON.stringify(await T(t => [t.monShift('2026-12', 1), t.monShift('2026-01', -1), t.nextPeriod('2026-12')])) === '["2027-01","2025-12","2027-01"]', 'troca de mês/ano');

  // ---- sincronização: juntar base, este aparelho e o Drive ----
  const sy = await T(t => {
    const cp = x => JSON.parse(JSON.stringify(x)), o = {};
    const base = t.defaults();
    base.settings.shop = 'Zé'; base.services = [{ id: 's1', name: 'Corte', price: 4000 }, { id: 's2', name: 'Barba', price: 3000 }];
    base.plans = [{ id: 'p1', name: 'Mensal', items: ['s1', 's2'], perMonth: 0, price: 16000 }];
    base.clients = [{ id: 'a', name: 'Ana', phone: '67991110000', note: '', visits: ['2026-12-01'] }, { id: 'b', name: 'Beto', phone: '', note: '', visits: [] }];
    base.tx = [{ id: 't1', clientId: 'b', type: 'pay', amount: 100, ts: 1 }]; base.blocks = ['2026-12-25'];
    const M = (f, g, b) => { const l = cp(base), r = cp(base); f(l); g(r); return t.mergeDocs(b === undefined ? base : b, l, r); }, nada = () => {};
    let m = M(l => { l.clients[0].note = 'VIP'; l.clients[0].visits.push('2026-12-10'); l.clients.push({ id: 'c', name: 'Caio', visits: [] }); }, r => { r.clients[0].phone = '67992220000'; r.clients[0].visits.push('2026-12-12'); r.clients.push({ id: 'd', name: 'Davi', visits: [] }); });
    const a = m.clients.find(c => c.id === 'a');
    o.campos = a.note === 'VIP' && a.phone === '67992220000'; o.visitas = a.visits.join(); o.novos = m.clients.map(c => c.id).sort().join('');
    m = M(l => { l.clients = l.clients.filter(c => c.id !== 'b'); l.tx = []; }, r => { r.tx.push({ id: 't2', clientId: 'b', type: 'pay', amount: 5, ts: 2 }); });
    o.excluido = m.clients.length === 1 && m.tx.length === 0;
    m = M(l => { l.clients[0].visits = []; l.blocks = []; }, r => { r.blocks.push('2026-12-31'); }); o.desfeito = m.clients[0].visits.length === 0 && m.blocks.join() === '2026-12-31';
    const deb = (id) => ({ id, clientId: 'a', type: 'debt', period: '2026-12', amount: 16000, ts: 1 });
    m = M(l => l.tx.push(deb('x1')), r => r.tx.push(deb('x2'))); o.mensal = m.tx.filter(x => x.type === 'debt').map(x => x.id).join();
    m = M(l => { l.clients[0].skip = ['2026-12']; }, r => r.tx.push(deb('x2'))); o.removida = m.tx.filter(x => x.type === 'debt').length;
    m = M(l => { l.settings.shop = 'Novo'; l.settings.theme = 'dark'; l.settings.gd = 1; }, r => { r.settings.city = 'Anastácio'; r.settings.theme = 'light'; }); o.cfg = [m.settings.shop, m.settings.city, m.settings.theme, m.settings.gd].join();
    m = M(l => { l.services = l.services.filter(x => x.id !== 's2'); l.plans[0].items = ['s1']; }, r => { r.combos.push({ id: 'k', name: 'K', items: ['s1', 's2'], price: 1, sent: {} }); }); o.servico = m.combos[0].items.join() + '|' + m.plans[0].items.join();
    // dois aparelhos independentes, primeira vez
    const l = t.defaults(), r = cp(base); l.settings.shop = 'Outro'; l.settings.ig = 'ze';
    l.services = [{ id: 'z1', name: 'corte', price: 4500 }, { id: 'z3', name: 'Luzes', price: 9000 }]; l.plans = [{ id: 'q1', name: 'MENSAL', items: ['z1'], perMonth: 0, price: 1 }];
    l.clients = [{ id: 'm', name: 'Ana Lima', phone: '(67) 99111-0000', visits: ['2026-12-03'], sub: { planId: 'q1', active: true } }, { id: 'n', name: 'Nina', phone: '', visits: [] }, { id: 'ex', name: 'Exemplo', demo: true, visits: [] }];
    l.tx = [{ id: 'y', clientId: 'm', type: 'pay', amount: 7, ts: 3 }, { id: 'ey', clientId: 'ex', type: 'pay', amount: 7, ts: 3, demo: true }]; l.appts = [{ id: 'h', clientId: 'm', date: '2026-12-20', time: '10:00', status: 'ok' }];
    m = t.mergeDocs(null, l, r); const an = m.clients.filter(c => /Ana/.test(c.name));
    o.junta = [m.clients.map(c => c.id).sort().join(''), an.length, an[0].visits.join(), an[0].sub.planId, m.services.map(x => x.name).sort().join(), m.plans.length, m.tx.map(x => x.clientId).sort().join(''), m.appts[0].clientId, m.settings.shop, m.settings.ig].join(' / ');
    // sorteio: mudanças ao acaso em dois aparelhos; nada some e os dois terminam iguais
    let seed = 7; const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n; o.sorteio = 0;
    for (let k = 0; k < 300; k++) {
      const b = t.defaults(); for (let i = 0; i < 12; i++) { b.clients.push({ id: 'c' + i, name: 'N' + i, note: '', visits: ['2026-11-0' + (1 + i % 9)] }); b.tx.push({ id: 't' + i, clientId: 'c' + i, type: 'pay', amount: i, ts: i }); }
      const A = cp(b), B = cp(b), fica = new Set(b.clients.map(c => c.id)), vis = [];
      [[A, 'A', 0], [B, 'B', 6]].forEach(([d, n, off]) => { for (let j = 0; j < 8; j++) { const id = 'c' + (off + rnd(6)), c = d.clients.find(x => x.id === id), op = rnd(4); if (op === 0) { d.clients.push({ id: n + k + j, name: n, visits: [] }); fica.add(n + k + j); } else if (c && op === 1) { d.clients = d.clients.filter(x => x !== c); d.tx = d.tx.filter(x => x.clientId !== id); fica.delete(id); } else if (c && op === 2) { c.visits.push('2026-12-' + (10 + j)); vis.push([id, '2026-12-' + (10 + j)]); } else if (c) c.note = n + j; } });
      const m1 = t.mergeDocs(b, A, B), m2 = t.mergeDocs(B, B, m1), m3 = t.mergeDocs(m1, m1, m2);
      const ids = m1.clients.map(c => c.id).sort().join(), esp = [...fica].sort().join();
      const okv = vis.every(([id, d]) => { const c = m1.clients.find(x => x.id === id); return !c || c.visits.includes(d); });
      if (ids === esp && okv && t.canonDoc(m1) === t.canonDoc(m2) && t.canonDoc(m2) === t.canonDoc(m3) && m1.tx.every(x => fica.has(x.clientId))) o.sorteio++;
    }
    // valor vazio não pode fazer os aparelhos ficarem reenviando sem parar
    const n1 = cp(base), n2 = cp(base); n1.clients[0].obs = null; o.vazio = t.canonDoc(n1) === t.canonDoc(n2);
    return o;
  });
  ok(sy.campos, 'sincronia: campos diferentes do mesmo cliente são juntados');
  ok(sy.visitas === '2026-12-01,2026-12-10,2026-12-12', 'sincronia: atendimentos dos dois aparelhos', sy.visitas);
  ok(sy.novos === 'abcd', 'sincronia: clientes novos dos dois aparelhos', sy.novos);
  ok(sy.excluido, 'sincronia: cliente excluído não volta, nem o histórico dele');
  ok(sy.desfeito, 'sincronia: atendimento e folga apagados não voltam');
  ok(sy.mensal === 'x2', 'sincronia: mensalidade lançada nos dois aparelhos vira uma só', sy.mensal);
  ok(sy.removida === 0, 'sincronia: mensalidade removida não volta pelo outro aparelho', sy.removida);
  ok(sy.cfg === 'Novo,Anastácio,dark,1', 'sincronia: configurações juntadas; aparência e login são de cada aparelho', sy.cfg);
  ok(sy.servico === 's1|s1', 'sincronia: serviço excluído sai dos combos e pacotes', sy.servico);
  ok(sy.junta === 'abn / 1 / 2026-12-01,2026-12-03 / p1 / Barba,Corte,Luzes / 1 / ab / a / Zé / ze', 'sincronia: primeira junção reconhece cliente, serviço e pacote repetidos', sy.junta);
  ok(sy.sorteio === 300, 'sincronia: 300 combinações ao acaso sem perder nada e terminando iguais', sy.sorteio);
  ok(sy.vazio, 'sincronia: campo vazio não conta como mudança');

  // ---- demo ----
  const demo = await T(t => { t.setS(t.defaults()); t.loadDemo(); const S = t.getS(); return { c: S.clients.length, pl: S.plans.length, ap: S.appts.length, tx: S.tx.length }; });
  ok(demo.c === 7 && demo.pl >= 1 && demo.ap === 4 && demo.tx > 0, 'dados de exemplo carregam', demo);

  ok(errors.length === 0, 'sem erros de JS na página', errors);
  console.log(`\nUNIT: ${pass} ok, ${fail} falhas`);
  fails.forEach(f => console.log('  ✗ ' + f));
  await browser.close();
  if (srv) srv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
