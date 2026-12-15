// Testes da sincronização entre aparelhos: um celular e um computador com a mesma conta Google (simulada).
// Uso: node sincronia.js (ou URL=https://... node sincronia.js)
const { chromium } = require('playwright-core');
const { iniciar } = require('./servidor');
const { driveFalso, loginFalso } = require('./drive-falso');
const PORTA = +process.env.PORTA || 8765;
const ALVO = process.env.URL ? process.env.URL.replace(/\/?$/, '/') : '';
const BASE = ALVO || `http://127.0.0.1:${PORTA}/`;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

let pass = 0, fail = 0; const fails = [];
function ok(c, n, x) { if (c) pass++; else { fail++; fails.push(n + (x !== undefined ? ' → ' + JSON.stringify(x).slice(0, 400) : '')); } }
async function step(name, fn) { console.log('> ' + name); try { await fn(); } catch (e) { fail++; fails.push('[' + name + '] exceção: ' + e.message.split('\n').slice(0, 3).join(' | ')); } }

(async () => {
  const srv = ALVO ? null : await iniciar(PORTA);
  console.log('Testando: ' + BASE);
  const browser = await chromium.launch({ executablePath: CHROME });
  const D = driveFalso(), NOME = 'Stylus Pro - cópia de segurança.json';
  const drive = () => JSON.parse(D.porNome(NOME).content.toString('utf8'));
  const aparelho = async (pc, dr) => {
    const ctx = await browser.newContext(Object.assign({ locale: 'pt-BR', timezoneId: 'America/Campo_Grande' }, pc ? { viewport: { width: 1366, height: 768 } } : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }));
    await ctx.addInitScript(loginFalso); await ctx.route('https://www.googleapis.com/**', (dr || D).handler);
    await ctx.route(/accounts\.google\.com/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(6000); return p;
  };
  const sheet = p => p.locator('#sheetwrap .sheet');
  const menu = (p, t) => p.locator('#tabs button', { hasText: t }).click();
  const comecar = async p => { await p.goto(BASE); await sheet(p).locator('input[name=shop]').fill('Barbearia do Zé'); await sheet(p).getByRole('button', { name: 'Começar' }).click(); };
  const config = async p => { await menu(p, 'Painel'); await p.locator('[data-view=settings]:visible').first().click(); };
  const cliente = async (p, nome, fone) => { await menu(p, 'Clientes'); await p.locator('.top [data-act=newclient]').click(); await sheet(p).locator('input[name=name]').fill(nome); if (fone) await sheet(p).locator('input[name=phone]').fill(fone); await sheet(p).locator('button[type=submit]').click(); await p.waitForTimeout(150); };
  const ligar = async p => { await config(p); await p.getByRole('button', { name: 'Ligar com minha conta Google' }).click(); await p.waitForTimeout(700); };
  const olhar = async p => { await p.evaluate(() => window.dispatchEvent(new Event('focus'))); await p.waitForTimeout(500); }; // voltar para o app
  const enviar = p => p.waitForTimeout(3300); // o app guarda sozinho depois de 2,5 s
  const dados = p => p.evaluate(() => JSON.parse(localStorage.getItem('caderninho_v1')));
  const nomes = async p => (await dados(p)).clients.map(c => c.name).sort().join();
  const toast = p => p.locator('#toast').textContent();

  let cel, pc;
  await step('1 celular liga, computador entra com a mesma conta', async () => {
    cel = await aparelho(false); await comecar(cel); await cliente(cel, 'Ana Lima', '67991110000'); await ligar(cel);
    ok((await cel.locator('.gdbox.on').textContent()).includes('Usar em dois aparelhos'), 'Configurações explicam como usar em dois aparelhos');
    pc = await aparelho(true); await comecar(pc); await ligar(pc);
    ok(await nomes(pc) === 'Ana Lima', 'computador recebe os dados do celular', await nomes(pc));
    await olhar(cel); await config(cel); await config(pc);
    ok(/Sincronizado com:.*Computador/.test(await cel.locator('.gdbox.on').textContent()), 'celular mostra o computador na lista', await cel.locator('.gdbox.on').textContent());
    ok(/Sincronizado com:.*Celular/.test(await pc.locator('.gdbox.on').textContent()), 'computador mostra o celular na lista', await pc.locator('.gdbox.on').textContent());
  });

  await step('2 mudanças vão e voltam', async () => {
    await cliente(pc, 'Bruno Reis', '67992220000'); await enviar(pc); await menu(cel, 'Clientes'); await olhar(cel);
    ok((await cel.locator('#clist').textContent()).includes('Bruno Reis'), 'cliente do computador aparece na tela do celular, sem recarregar');
    ok((await toast(cel)).includes('Atualizado com o outro aparelho'), 'celular avisa que chegou novidade', await toast(cel));
    // os dois mudam ao mesmo tempo, antes de sincronizar
    await cliente(cel, 'Caio Dias', ''); await cliente(pc, 'Davi Luz', '');
    await enviar(cel); await olhar(pc); await enviar(pc); await olhar(cel);
    ok(await nomes(cel) === 'Ana Lima,Bruno Reis,Caio Dias,Davi Luz' && await nomes(cel) === await nomes(pc), 'mudanças ao mesmo tempo: os dois ficam com tudo', [await nomes(cel), await nomes(pc)]);
    // excluir em um não volta pelo outro
    await menu(pc, 'Clientes'); await pc.locator('#clist .rowbtn', { hasText: 'Caio Dias' }).click(); await pc.locator('[data-act=editclient]').click(); await pc.locator('[data-act=delclient]').click(); await pc.locator('[data-act=yes]').click();
    await enviar(pc); await olhar(cel); await cliente(cel, 'Enzo Melo', ''); await enviar(cel); await olhar(pc);
    ok(await nomes(pc) === 'Ana Lima,Bruno Reis,Davi Luz,Enzo Melo' && await nomes(cel) === await nomes(pc), 'cliente excluído não volta', [await nomes(cel), await nomes(pc)]);
  });

  await step('3 sem internet em um dos aparelhos', async () => {
    await cel.context().setOffline(true); await cliente(cel, 'Fábio Sem Rede', '');
    await cliente(pc, 'Gil Online', ''); await enviar(pc);
    ok((await nomes(cel)).includes('Fábio') && !(await nomes(cel)).includes('Gil'), 'sem internet, o celular continua funcionando');
    await cel.context().setOffline(false); await cel.waitForTimeout(1500); await enviar(cel); await olhar(pc);
    ok(/Fábio.*Gil/.test(await nomes(cel)) && await nomes(cel) === await nomes(pc), 'quando a internet volta, tudo se junta', [await nomes(cel), await nomes(pc)]);
  });

  await step('4 gravação no mesmo instante (um por cima do outro)', async () => {
    // o computador grava no Drive exatamente enquanto o celular está gravando
    // a primeira gravação fica presa até a segunda terminar; aí a primeira entra por cima
    let n = 0, soltar, meio = []; const espera = new Promise(r => { soltar = r; });
    D.antesDeGravar = async f => { if (f.name !== NOME) return; n++; if (n === 1) { await espera; setImmediate(() => { meio = drive().clients.map(c => c.name); }); } else if (n === 2) setTimeout(soltar, 300); };
    await Promise.all([cliente(cel, 'Hugo Celular', ''), cliente(pc, 'Igor Computador', '')]);
    await Promise.race([espera, cel.waitForTimeout(15000)]); await cel.waitForTimeout(400); D.antesDeGravar = null;
    ok(meio.includes('Hugo Celular') !== meio.includes('Igor Computador'), 'cenário montado: uma gravação cobriu a outra', meio);
    for (const p of [cel, pc, cel, pc]) { await olhar(p); await p.waitForTimeout(300); }
    ok(/Hugo.*Igor/.test(await nomes(cel)) && await nomes(cel) === await nomes(pc), 'nada se perde: os dois acabam iguais', [await nomes(cel), await nomes(pc)]);
    ok(/Hugo.*Igor/.test(drive().clients.map(c => c.name).sort().join()), 'Drive fica com tudo');
    const g = D.log.filter(l => l.startsWith('PATCH')).length;
    for (const p of [cel, pc, cel, pc]) await olhar(p);
    ok(D.log.filter(l => l.startsWith('PATCH')).length === g, 'sem novidade, ninguém fica reenviando');
  });

  await step('5 mensalidade, horário repetido e formulário aberto', async () => {
    await menu(pc, 'Pacotes'); await pc.locator('[data-act=suggest]').click(); await enviar(pc); await olhar(cel);
    // o mesmo cliente fecha pacote nos dois aparelhos antes de sincronizar
    for (const p of [cel, pc]) { await menu(p, 'Clientes'); await p.locator('#clist .rowbtn', { hasText: 'Ana Lima' }).click(); await p.locator('[data-act=subnew]').first().click(); await sheet(p).locator('button[type=submit]').click(); await p.waitForTimeout(100); }
    await enviar(cel); await olhar(pc); await enviar(pc); await olhar(cel);
    for (const p of [cel, pc]) { const d = await dados(p), n = d.tx.filter(t => t.type === 'debt').length; ok(n === 1, 'mensalidade lançada nos dois aparelhos é cobrada uma vez só', n); }
    // dois clientes no mesmo horário
    const amanha = await pc.evaluate(() => { const d = new Date(Date.now() + 864e5); if (d.getDay() === 0) d.setDate(d.getDate() + 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); });
    const marcar = async (p, i) => { await menu(p, 'Agenda'); await p.locator(`#app [data-act=slotadd]`).last().click(); await sheet(p).locator('select[name=client]').selectOption({ index: i }); await sheet(p).locator('input[name=date]').fill(amanha); await sheet(p).locator('input[name=time]').fill('09:00'); await sheet(p).locator('button[type=submit]').click(); await p.waitForTimeout(150); await p.keyboard.press('Escape'); };
    await marcar(cel, 1); await marcar(pc, 2); await enviar(cel); await olhar(pc);
    ok((await toast(pc)).includes('dois clientes no mesmo horário'), 'avisa quando os dois marcam o mesmo horário', await toast(pc));
    await enviar(pc); await olhar(cel); await menu(cel, 'Agenda');
    if (!(await cel.locator(`.cal-d[data-d="${amanha}"]`).count())) await cel.locator('[data-act=agmon][data-k="1"]').click();
    await cel.locator(`.cal-d[data-d="${amanha}"]`).click();
    ok(await cel.locator('.appt', { hasText: 'Horário repetido' }).count() === 2, 'agenda destaca os dois horários repetidos');
    if (process.env.FOTOS) await cel.screenshot({ path: process.env.FOTOS + '/cel-repetido.png' });
    // formulário aberto não é atropelado
    await menu(cel, 'Clientes'); await cel.locator('#clist .rowbtn', { hasText: 'Davi Luz' }).click(); await cel.locator('[data-act=editclient]').click(); await sheet(cel).locator('input[name=note]').fill('corta baixo');
    await menu(pc, 'Clientes'); await pc.locator('#clist .rowbtn', { hasText: 'Davi Luz' }).click(); await pc.locator('[data-act=editclient]').click(); await sheet(pc).locator('input[name=phone]').fill('67993334444'); await sheet(pc).locator('button[type=submit]').click(); await enviar(pc);
    await olhar(cel);
    ok(await sheet(cel).locator('input[name=note]').inputValue() === 'corta baixo', 'novidade espera o formulário aberto');
    await sheet(cel).locator('button[type=submit]').click(); await enviar(cel); await cel.waitForTimeout(1500); await olhar(pc);
    for (const p of [cel, pc]) { const c = (await dados(p)).clients.find(x => x.name === 'Davi Luz'); ok(c.note === 'corta baixo' && /99333-?4444/.test(c.phone), 'anotação de um e telefone do outro no mesmo cliente', c); }
  });

  await step('6 login do Google: vence, avisa e volta com um toque', async () => {
    await pc.reload(); await pc.waitForTimeout(600);
    ok(!(await pc.locator('.cloudbar').count()) && (await pc.evaluate(() => window.__auth.length)) === 0, 'reabrir o app dentro de 1 hora não pede login');
    await pc.evaluate(() => localStorage.removeItem('stylus_tok')); await pc.reload(); await pc.waitForTimeout(600);
    ok((await pc.locator('.cloudbar').textContent()).includes('Sincronização pausada'), 'login vencido: avisa que a sincronização parou', await pc.locator('#cloudbar').textContent());
    await cliente(cel, 'João Novo', ''); await enviar(cel);
    await pc.locator('.cloudbar button', { hasText: 'Sincronizar' }).click(); await pc.waitForTimeout(800);
    ok((await nomes(pc)).includes('João Novo') && !(await pc.locator('.cloudbar').count()), 'um clique em Sincronizar traz as novidades');
  });

  await step('7 sozinho, com os dois abertos (até 20 segundos)', async () => {
    await cliente(cel, 'Kaio Automático', ''); await menu(pc, 'Clientes'); await pc.waitForTimeout(24500);
    ok((await pc.locator('#clist').textContent()).includes('Kaio Automático'), 'novidade chega sem ninguém tocar em nada');
    const g = await pc.evaluate(async () => { const l = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) l.push(r.url); return l; });
    ok(g.length > 0 && !g.some(u => u.includes('www.googleapis.com')), 'dados do Google não ficam guardados no cache do navegador', g);
    ok(!cel.errs.length && !pc.errs.length, 'sem erros de JS', [cel.errs, pc.errs]);
    if (process.env.FOTOS) {
      const f = process.env.FOTOS + '/'; await config(cel); await config(pc);
      await cel.locator('.gdbox').scrollIntoViewIfNeeded(); await cel.screenshot({ path: f + 'cel-config.png' });
      await pc.locator('.gdbox').scrollIntoViewIfNeeded(); await pc.screenshot({ path: f + 'pc-config.png' });
      for (const [p, n] of [[cel, 'cel'], [pc, 'pc']]) { await p.evaluate(() => localStorage.removeItem('stylus_tok')); await p.reload(); await p.waitForTimeout(600); await p.evaluate(() => scrollTo(0, 0)); await p.screenshot({ path: f + n + '-pausada.png' }); }
    }
  });

  await step('8 dois aparelhos que já tinham dados: juntar', async () => {
    const E = driveFalso(), a = await aparelho(false, E), b = await aparelho(true, E);
    await comecar(a); await cliente(a, 'Ana Lima', '67991110000'); await cliente(a, 'Só Celular', ''); await ligar(a);
    await comecar(b); await cliente(b, 'Ana Lima', '67991110000'); await cliente(b, 'Só Computador', ''); await ligar(b);
    if (process.env.FOTOS) await b.screenshot({ path: process.env.FOTOS + '/pc-juntar.png' });
    await sheet(b).getByRole('button', { name: /Juntar os dois/ }).click(); await b.waitForTimeout(900); await olhar(a);
    ok(await nomes(b) === 'Ana Lima,Só Celular,Só Computador' && await nomes(a) === await nomes(b), 'junta sem duplicar quem está nos dois', [await nomes(a), await nomes(b)]);
    // duas janelas no mesmo computador
    const c = await b.context().newPage(); await c.goto(BASE); await menu(b, 'Clientes'); await cliente(c, 'Outra Janela', ''); await b.waitForTimeout(400);
    ok((await b.locator('#clist').textContent()).includes('Outra Janela'), 'duas janelas no mesmo computador acompanham uma à outra');
    // desligar e apagar não afeta o outro aparelho
    await config(b); await b.locator('[data-act=wipe]').click(); await b.locator('[data-act=yes]').click(); await b.waitForTimeout(3300); await olhar(a);
    ok((await nomes(a)).includes('Só Celular') && (await dados(b)).clients.length === 0, 'apagar os dados de um aparelho não apaga os do outro', await nomes(a));
    ok(!a.errs.length && !b.errs.length, 'sem erros de JS', [a.errs, b.errs]);
  });

  console.log(`\nSINCRONIA: ${pass} ok, ${fail} falhas`);
  fails.forEach(f => console.log('  ✗ ' + f));
  await browser.close(); if (srv) srv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
