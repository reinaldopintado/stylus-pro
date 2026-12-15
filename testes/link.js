// Testes do link com o nome da barbearia (site/barbearia-do-ze). Uso: node link.js (ou URL=https://... node link.js)
const { chromium } = require('playwright-core');
const path = require('path');
const { iniciar } = require('./servidor');
const PORTA = +process.env.PORTA || 8765;
const ALVO = process.env.URL ? process.env.URL.replace(/\/?$/, '/') : '';
const BASE = ALVO || `http://stylus-pro-app.localhost:${PORTA}/`; // endereço comprido, como o do site de verdade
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
  const novo = async pc => {
    const ctx = await browser.newContext({ locale: 'pt-BR', timezoneId: 'America/Campo_Grande', permissions: ['clipboard-read', 'clipboard-write'], ...(pc ? { viewport: { width: 1366, height: 768 } } : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }) });
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(6000); return p;
  };
  const sheet = p => p.locator('#sheetwrap .sheet');
  const menu = (p, t) => p.locator('#tabs button', { hasText: t }).click();
  const config = async p => { await menu(p, 'Painel'); await p.locator('[data-view=settings]:visible').first().click(); };
  const copiar = async p => { await p.locator('[data-act=copyslug]').click(); await p.waitForTimeout(150); return p.evaluate(() => navigator.clipboard.readText()); };
  const salvar = p => p.locator('form[data-form=settings] button[type=submit]').click();
  const linkDaMensagem = async p => {
    await menu(p, 'Agenda'); await p.locator('[data-act=sharesl]').first().click();
    if (await sheet(p).locator('input[name=agWa]').count()) { await sheet(p).locator('input[name=agWa]').fill('67991112222'); await sheet(p).locator('button[type=submit]').click(); await p.locator('[data-act=sharesl]').first().click(); }
    const m = await sheet(p).locator('textarea[name=msg]').inputValue(); await p.keyboard.press('Escape'); await p.locator('#sheetwrap [data-act=closesheet]').last().click({ timeout: 500 }).catch(() => {});
    return (/https?:\/\/\S+/.exec(m) || [''])[0];
  };
  let dono, link;

  await step('1 primeiro acesso já cria o link', async () => {
    dono = await novo(); await dono.goto(BASE);
    const s = sheet(dono).locator('input[name=slug]');
    await sheet(dono).locator('input[name=shop]').pressSequentially('Barbearia do Zé & Filhos');
    ok(await s.inputValue() === 'barbearia-do-ze-e-filhos', 'link acompanha o nome, sem acento e com traços', await s.inputValue());
    await dono.screenshot({ path: SHOTS + 'link-inicio.png' });
    await s.fill(''); await s.pressSequentially('Zé do Corte!'); await sheet(dono).locator('input[name=shop]').fill('Barbearia do Zé');
    ok(await s.inputValue() === 'ze-do-corte-', 'link escolhido pelo dono não muda mais sozinho', await s.inputValue());
    await s.fill('privacidade'); await sheet(dono).locator('button[type=submit]').click();
    ok((await sheet(dono).locator('.err').textContent()).includes('já é usado'), 'nome reservado é recusado');
    await s.fill('Barbearia do Zé'); await sheet(dono).locator('button[type=submit]').click();
    ok(await dono.evaluate(() => JSON.parse(localStorage.getItem('caderninho_v1')).settings.slug) === 'barbearia-do-ze', 'link salvo');
    link = await linkDaMensagem(dono);
    ok(link.startsWith(BASE + 'barbearia-do-ze#agendar='), 'mensagem de horários usa o link da barbearia', link.slice(0, 120));
  });

  await step('2 Configurações: ver, copiar e trocar', async () => {
    await config(dono);
    ok(await copiar(dono) === BASE + 'barbearia-do-ze', 'copia o link', await copiar(dono));
    await dono.screenshot({ path: SHOTS + 'link-config.png' });
    const s = dono.locator('input[name=slug]');
    await s.fill('Navalha de Ouro'); ok(await copiar(dono) === BASE + 'navalha-de-ouro', 'copiar já vale para o nome novo');
    await s.fill('ze'); await salvar(dono);
    ok((await linkDaMensagem(dono)).startsWith(BASE + 'ze#agendar='), 'mensagem usa o link trocado');
    await config(dono); await s.fill(''); await salvar(dono);
    ok((await linkDaMensagem(dono)).startsWith(BASE + '#agendar='), 'sem nome, volta ao link simples');
    const v = await dono.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(v <= 0, 'nada vazando', v);
    ok(!dono.errs.length, 'sem erros de JS', dono.errs);
  });

  await step('3 quem já usava o app ganha o link pelo nome', async () => {
    const p = await novo(true); await p.goto(BASE);
    await sheet(p).locator('input[name=shop]').fill('Corte Fino'); await sheet(p).locator('button[type=submit]').click();
    await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('caderninho_v1')); delete d.settings.slug; localStorage.setItem('caderninho_v1', JSON.stringify(d)); });
    await p.reload(); await config(p);
    ok(await p.locator('input[name=slug]').inputValue() === 'corte-fino' && await copiar(p) === BASE + 'corte-fino', 'sugestão vem do nome da barbearia');
    await p.screenshot({ path: SHOTS + 'link-config-pc.png' });
    await p.goto(BASE + 'corte-fino');
    ok(await p.locator('#tabs').isVisible() && (await p.locator('#tabs').textContent()).includes('Corte Fino'), 'dono abre o app pelo próprio link, com os dados dele');
    await p.context().close();
  });

  await step('4 cliente abre o link recebido', async () => {
    const c = await novo(); await c.goto(link);
    ok((await c.locator('h1').textContent()) === 'Barbearia do Zé' && await c.locator('.cal-d.avail').count() > 0, 'abre a página para escolher o horário', await c.locator('h1').textContent());
    await c.goto('about:blank'); await c.goto(link.replace('#', '/#'));
    ok(await c.locator('.cal-d.avail').count() > 0 && !new URL(c.url()).pathname.endsWith('/'), 'link com barra no fim também abre', c.url().slice(0, 90));
    await c.context().close();
  });

  await step('5 link sem os horários', async () => {
    const c = await novo(); await c.goto(BASE + 'barbearia-do-ze');
    ok((await c.locator('h1').textContent()) === 'Barbearia do Ze' && await c.locator('#sheetwrap').count() === 0 && await c.locator('#tabs').isHidden(), 'cliente não cai no cadastro do dono', await c.locator('#app').textContent());
    await c.screenshot({ path: SHOTS + 'link-visita.png' });
    await c.waitForFunction(() => navigator.serviceWorker.controller); await c.waitForTimeout(500);
    await c.goto(BASE + 'barbearia-do-ze/'); ok(new URL(c.url()).pathname === '/barbearia-do-ze' && await c.locator('[data-act=imowner]').isVisible(), 'barra no fim, com o app já guardado', c.url());
    await c.context().setOffline(true); await c.goto(BASE + 'outra-barbearia');
    ok((await c.locator('h1').textContent()) === 'Outra Barbearia', 'abre sem internet'); await c.context().setOffline(false);
    await c.goto(BASE + 'barbearia-do-ze'); await c.locator('[data-act=imowner]').click();
    ok(await sheet(c).locator('input[name=slug]').inputValue() === 'barbearia-do-ze' && await sheet(c).locator('input[name=shop]').inputValue() === 'Barbearia do Ze', 'dono entra por ali com o nome já preenchido');
    await sheet(c).locator('button[type=submit]').click(); await c.waitForTimeout(150);
    ok(await c.locator('#tabs').isVisible(), 'app abre para o dono');
    const r = await c.request.get(BASE + 'privacidade.html'); ok(r.ok() && (await r.text()).includes('drive.file'), 'política de privacidade continua no lugar');
    ok(!c.errs.length, 'sem erros de JS', c.errs);
    await c.context().close();
  });

  console.log(`\nLINK: ${pass} ok, ${fail} falhas`);
  fails.forEach(f => console.log('  ✗ ' + f));
  await browser.close(); if (srv) srv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
