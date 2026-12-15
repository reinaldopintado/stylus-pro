// Testes da versão para computador: menu lateral, telas em colunas, janelas no centro e uso com mouse e teclado.
// Também confere que o celular continua com a barra de baixo. Uso: node computador.js (ou URL=https://... node computador.js)
const { chromium } = require('playwright-core');
const path = require('path');
const { iniciar } = require('./servidor');
const PORTA = +process.env.PORTA || 8765;
const ALVO = process.env.URL ? process.env.URL.replace(/\/?$/, '/') : '';
const BASE = ALVO || `http://127.0.0.1:${PORTA}/`;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const SHOTS = path.join(__dirname, 'capturas') + path.sep;
require('fs').mkdirSync(SHOTS, { recursive: true });

let pass = 0, fail = 0; const fails = [];
function ok(c, n, x) { if (c) pass++; else { fail++; fails.push(n + (x !== undefined ? ' → ' + JSON.stringify(x).slice(0, 300) : '')); } }
async function step(name, fn) { console.log('> ' + name); try { await fn(); } catch (e) { fail++; fails.push('[' + name + '] exceção: ' + e.message.split('\n').slice(0, 3).join(' | ')); } }

(async () => {
  const srv = ALVO ? null : await iniciar(PORTA);
  console.log('Testando: ' + BASE);
  const browser = await chromium.launch({ executablePath: CHROME });
  const abrir = async (w, h, extra) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'pt-BR', timezoneId: 'America/Campo_Grande', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], ...extra });
    const page = await ctx.newPage(); page.errs = [];
    page.on('pageerror', e => page.errs.push(e.message));
    await page.clock.setFixedTime(new Date('2026-12-14T10:00:00-04:00'));
    await page.goto(BASE);
    return page;
  };
  const menu = (p, t) => p.locator('#tabs button', { hasText: t }).click();
  const caixa = (p, sel) => p.locator(sel).first().boundingBox();
  const exemplos = async p => { await p.locator('[data-act=demo]').first().click(); await p.waitForTimeout(150); };
  const vazando = p => p.evaluate(() => {
    const r = [], de = document.documentElement;
    if (de.scrollWidth > de.clientWidth) r.push('página +' + (de.scrollWidth - de.clientWidth) + 'px');
    document.querySelectorAll('#app .card,#app .row,#app .btn,#app .qa,#app .hero,#tabs button').forEach(e => { if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX === 'visible') r.push(e.className + ': ' + e.textContent.trim().slice(0, 40)); });
    return r;
  });

  for (const [w, h] of [[1024, 768], [1366, 768], [1920, 1080]]) {
    await step(`telas em ${w}x${h}`, async () => {
      const p = await abrir(w, h), t = w + 'x' + h;
      const s = await caixa(p, '.sheet');
      ok(Math.abs(s.x + s.width / 2 - w / 2) < 12 && Math.abs(s.y + s.height / 2 - h / 2) < 12, t + ': janela no centro da tela', s);
      await p.keyboard.type('Barbearia Teste'); await p.keyboard.press('Tab'); await p.keyboard.type('Ana'); await p.keyboard.press('Enter');
      await p.waitForTimeout(150);
      ok(await p.locator('#sheetwrap').count() === 0 && (await p.locator('h1').textContent()).includes('Ana'), t + ': primeiro acesso só com o teclado');
      await exemplos(p);
      const nav = await caixa(p, '#tabs'), app = await caixa(p, '#app');
      ok(nav.x === 0 && nav.height >= h - 1 && nav.width < 260 && app.x >= nav.width, t + ': menu lateral ao lado do conteúdo', { nav, app });
      ok(await p.locator('#tabs button').count() === 6, t + ': menu com as 5 telas e Configurações');
      await p.evaluate(() => document.querySelector('#toast').classList.remove('on'));
      for (const tela of ['Painel', 'Agenda', 'Clientes', 'Pacotes', 'Posts', 'Configurações']) {
        await menu(p, tela); await p.waitForTimeout(120);
        ok((await p.locator('#tabs button.on').textContent()).trim() === tela, t + ': menu marca ' + tela);
        ok(await p.locator('#fab').isVisible(), t + ': botão Atendimento em ' + tela);
        const v = await vazando(p); ok(v.length === 0, t + ': nada vazando em ' + tela, v);
        await p.screenshot({ path: SHOTS + `pc-${t}-${tela}.png`, fullPage: true });
      }
      await menu(p, 'Clientes'); await p.locator('#clist .rowbtn').first().click(); await p.waitForTimeout(120);
      let c = await p.locator('#app .col').evaluateAll(l => l.map(e => e.getBoundingClientRect()).map(b => [b.x, b.width]));
      ok(c.length === 2 && c[1][0] > c[0][0] + c[0][1], t + ': ficha do cliente em duas colunas', c);
      let v = await vazando(p); ok(v.length === 0, t + ': nada vazando na ficha', v);
      await p.screenshot({ path: SHOTS + `pc-${t}-Ficha.png`, fullPage: true });
      await menu(p, 'Posts'); await p.locator('#app .tcard').first().click(); await p.waitForTimeout(700);
      const pv = await caixa(p, '.pv'), fo = await caixa(p, '.postcols .col');
      ok(fo.x > pv.x + pv.width, t + ': prévia da arte ao lado do formulário', { pv, fo });
      v = await vazando(p); ok(v.length === 0, t + ': nada vazando no editor de post', v);
      await p.screenshot({ path: SHOTS + `pc-${t}-Post.png`, fullPage: true });
      ok(p.errs.length === 0, t + ': sem erros de JS', p.errs);
      await p.context().close();
    });
  }

  await step('uso no computador', async () => {
    const p = await abrir(1366, 768);
    await p.locator('input[name=shop]').fill('Barbearia Teste'); await p.getByRole('button', { name: 'Começar' }).click();
    await exemplos(p);
    await menu(p, 'Agenda');
    const cal = await caixa(p, '.cal'), dia = await caixa(p, '.slots');
    ok(dia.x > cal.x + cal.width, 'horários do dia ao lado do calendário');
    await p.locator('.slot').first().click(); await p.locator('#sheetwrap select[name=client]').selectOption({ index: 1 });
    await p.locator('#sheetwrap button[type=submit]').click(); await p.waitForTimeout(150);
    ok((await p.locator('#sheetwrap h2').textContent()).includes('Horário marcado'), 'marca horário');
    await p.keyboard.press('Escape'); ok(await p.locator('#sheetwrap').count() === 0, 'Esc fecha a janela');
    await p.locator('#fab').click(); ok(await p.locator('#sheetwrap form[data-form=attend]').isVisible(), 'Atendimento abre de qualquer tela');
    await p.keyboard.press('Escape');
    await menu(p, 'Posts'); await p.locator('#app .tcard').first().click(); await p.waitForTimeout(900);
    const marcaStatus = p.locator('[data-act=wastatus]'); await marcaStatus.click(); await p.waitForTimeout(400);
    const st = await p.locator('#sheetwrap').textContent();
    ok(/Baixar imagem/.test(st) && !/Segure o dedo/.test(st), 'Status: instruções para computador, sem "segure o dedo"', st.slice(0, 200));
    const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('#sheetwrap a[download]').click()]);
    ok(/\.png$/.test(dl.suggestedFilename()), 'baixa a arte pela janela', dl.suggestedFilename());
    await p.keyboard.press('Escape'); await p.locator('[data-act=postshare]').click(); await p.waitForTimeout(500);
    const cap = await p.locator('textarea[data-pf=cap]').inputValue();
    ok((await p.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, '') === cap, 'compartilhar copia a legenda');
    await p.keyboard.press('Escape');
    await menu(p, 'Configurações');
    const tx = await p.locator('#app').textContent();
    ok(tx.includes('Se trocar ou perder o computador') && !tx.includes('no iPhone'), 'textos falam em computador');
    const [bk] = await Promise.all([p.waitForEvent('download'), p.locator('[data-act=dlbackup]').click()]);
    ok(/^stylus-pro-copia-.*\.json$/.test(bk.suggestedFilename()), 'cópia em arquivo baixa direto', bk.suggestedFilename());
    await p.locator('select[name=theme]').selectOption('dark'); await p.locator('form[data-form=settings] button[type=submit]').click(); await p.waitForTimeout(150);
    for (const tela of ['Painel', 'Agenda']) { await menu(p, tela); await p.waitForTimeout(300); await p.screenshot({ path: SHOTS + `pc-escuro-${tela}.png` }); }
    // teclado: o Tab não sai da janela, e o foco volta para o botão que a abriu
    const foco = () => p.evaluate(() => { const a = document.activeElement; return { act: a.dataset.act || '', view: a.dataset.view || '', dentro: !!a.closest('#sheetwrap') }; });
    await p.locator('[data-act=agset]').first().focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(120);
    let preso = true; for (let i = 0; i < 25; i++) { await p.keyboard.press('Tab'); if (!(await foco()).dentro) preso = false; }
    for (let i = 0; i < 5; i++) { await p.keyboard.press('Shift+Tab'); if (!(await foco()).dentro) preso = false; }
    ok(preso, 'Tab fica dentro da janela aberta');
    await p.keyboard.press('Escape'); await p.waitForTimeout(60);
    ok((await foco()).act === 'agset', 'ao fechar, o foco volta para o botão que abriu', await foco());
    await p.locator('#tabs [data-view=clients]').focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(60);
    ok((await foco()).view === 'clients', 'menu não perde o foco ao trocar de tela', await foco());
    ok(p.errs.length === 0, 'uso: sem erros de JS', p.errs);
    // janela diminuída: volta ao formato de celular, sem recarregar
    await p.setViewportSize({ width: 600, height: 768 }); await p.waitForTimeout(200);
    const n = await caixa(p, '#tabs');
    ok(n.y > 600 && await p.locator('#tabs button').count() === 5, 'janela pequena volta à barra de baixo', n);
    await p.context().close();
  });

  await step('página do cliente no computador', async () => {
    const p = await abrir(1366, 768);
    await p.locator('input[name=shop]').fill('Barbearia Teste'); await p.getByRole('button', { name: 'Começar' }).click(); await exemplos(p);
    await p.locator('[data-act=sharesl]').first().click(); await p.locator('[data-act=previewbook]').click(); await p.waitForTimeout(200);
    const a = await caixa(p, '#app');
    ok(await p.locator('#tabs').isHidden() && await p.locator('#fab').isHidden() && Math.abs(a.x + a.width / 2 - 683) < 12, 'agendamento centralizado e sem menu', a);
    await p.screenshot({ path: SHOTS + 'pc-agendamento.png' });
    await p.context().close();
  });

  await step('mensagens do WhatsApp com emoji', async () => {
    // no computador o link curto (wa.me) estraga os emojis; no celular ele abre direto no aplicativo
    for (const [nome, w, h, extra, ini] of [['computador', 1366, 768, {}, 'https://api.whatsapp.com/send?phone=55'], ['janela estreita', 700, 700, {}, 'https://api.whatsapp.com/send?phone=55'], ['celular', 390, 844, { isMobile: true, hasTouch: true }, 'https://wa.me/55']]) {
      const p = await abrir(w, h, extra);
      await p.locator('input[name=shop]').fill('Barbearia Teste'); await p.getByRole('button', { name: 'Começar' }).click(); await exemplos(p);
      const l = [];
      for (const tela of ['Painel', 'Agenda', 'Clientes', 'Pacotes']) { await menu(p, tela); l.push(...await p.locator('a[href*="text="]').evaluateAll(e => e.map(x => x.href))); }
      ok(l.length > 2 && l.every(u => u.startsWith(ini)), nome + ': endereço certo do WhatsApp', [l.length, l.filter(u => !u.startsWith(ini))[0]]);
      const t = l.map(u => new URL(u).searchParams.get('text') || '');
      ok(t.every(x => x && !x.includes('\uFFFD')) && t.some(x => /\p{Extended_Pictographic}/u.test(x)), nome + ': mensagem inteira e com emoji', t[0]);
      await p.context().close();
    }
  });

  await step('celular continua igual', async () => {
    for (const [nome, w, h] of [['em pé', 390, 844], ['deitado', 932, 430]]) {
      const p = await abrir(w, h, { isMobile: true, hasTouch: true });
      await p.locator('input[name=shop]').fill('Barbearia Teste'); await p.getByRole('button', { name: 'Começar' }).click(); await exemplos(p);
      const n = await caixa(p, '#tabs');
      ok(n.y > h / 2 && await p.locator('#tabs button').count() === 5 && await p.locator('#tabs .brand').count() === 0, 'celular ' + nome + ': barra de baixo com 5 botões', n);
      await p.context().close();
    }
  });

  console.log(`\nCOMPUTADOR: ${pass} ok, ${fail} falhas`);
  fails.forEach(f => console.log('  ✗ ' + f));
  await browser.close(); if (srv) srv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
