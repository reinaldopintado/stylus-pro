// Checagens de entrega do Stylus Pro: instalação do PWA, ícones, telas de vários tamanhos,
// uso sem internet, peso da página e recursos externos. Uso: URL=https://... node entrega.js
const { chromium } = require('playwright-core');
const path = require('path');
const { iniciar } = require('./servidor');
const PORTA = +process.env.PORTA || 8765;
const ALVO = process.env.URL ? process.env.URL.replace(/\/?$/, '/') : '';
const BASE = ALVO || `http://127.0.0.1:${PORTA}/`;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const SHOTS = path.join(__dirname, 'capturas') + path.sep;
require('fs').mkdirSync(SHOTS, { recursive: true });

let pass = 0, fail = 0; const fails = [], notes = [];
function ok(c, n, x) { if (c) pass++; else { fail++; fails.push(n + (x !== undefined ? ' → ' + JSON.stringify(x).slice(0, 300) : '')); } }
async function step(name, fn) { console.log('> ' + name); try { await fn(); } catch (e) { fail++; fails.push('[' + name + '] exceção: ' + e.message.split('\n').slice(0, 3).join(' | ')); } }

async function primeiroAcesso(page) {
  await page.goto(BASE);
  await page.locator('#sheetwrap input[name=shop]').fill('Barbearia Teste');
  await page.locator('#sheetwrap input[name=owner]').fill('Ana Souza');
  await page.locator('#sheetwrap').getByRole('button', { name: 'Começar' }).click();
}

(async () => {
  const srv = ALVO ? null : await iniciar(PORTA);
  console.log('Testando: ' + BASE);
  const browser = await chromium.launch({ executablePath: CHROME });

  await step('1 instalação (PWA)', async () => {
    const perfil = require('fs').mkdtempSync(path.join(require('os').tmpdir(), 'stylus-perfil-'));
    const ctx = await chromium.launchPersistentContext(perfil, { executablePath: CHROME, viewport: { width: 390, height: 844 }, locale: 'pt-BR' });
    const page = ctx.pages()[0] || await ctx.newPage();
    const reqs = [];
    page.on('requestfinished', async r => { try { const s = await r.sizes(); reqs.push({ url: r.url(), bytes: s.responseBodySize }); } catch (_) {} });
    const t0 = Date.now();
    await page.goto(BASE, { waitUntil: 'load' });
    const carga = Date.now() - t0;
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForTimeout(1500);
    if (ALVO) ok(BASE.startsWith('https://'), 'site em HTTPS (exigido para instalar)');
    const cdp = await ctx.newCDPSession(page);
    const inst = await cdp.send('Page.getInstallabilityErrors');
    ok(inst.installabilityErrors.length === 0, 'Chrome aceita instalar o app', inst.installabilityErrors);
    const man = await cdp.send('Page.getAppManifest');
    ok(!man.errors.length, 'manifest sem erros', man.errors);
    const m = JSON.parse(man.data);
    ok(m.display === 'standalone' && m.name && m.short_name && m.start_url, 'manifest completo (nome, tela cheia, início)', m);
    // tamanho real dos ícones confere com o manifest
    for (const ic of m.icons) {
      const dim = await page.evaluate(async (src) => { const i = new Image(); i.src = src; await i.decode(); return i.naturalWidth + 'x' + i.naturalHeight; }, new URL(ic.src, BASE).href);
      ok(dim === ic.sizes, 'ícone ' + ic.src + ' (' + ic.purpose + ') tem ' + ic.sizes, dim);
    }
    const head = await page.evaluate(() => ({ lang: document.documentElement.lang, title: document.title, vp: !!document.querySelector('meta[name=viewport]'), apple: !!document.querySelector('link[rel=apple-touch-icon]'), theme: !!document.querySelector('meta[name=theme-color]') }));
    ok(/^pt/i.test(head.lang), 'idioma da página é português', head.lang);
    ok(head.title && head.vp && head.apple && head.theme, 'título, viewport, ícone do iPhone e cor do tema', head);
    // peso e recursos externos
    const total = reqs.reduce((a, r) => a + (r.bytes || 0), 0);
    const host = new URL(BASE).host;
    const ext = [...new Set(reqs.map(r => new URL(r.url).host).filter(h => h !== host))];
    notes.push('Primeira carga: ' + carga + ' ms, ' + (total / 1024).toFixed(0) + ' KB em ' + reqs.length + ' arquivos');
    if (ext.length) notes.push('Busca recursos de fora: ' + ext.join(', '));
    ok(total < 1.5 * 1024 * 1024, 'página leve (< 1,5 MB)', total);
    await ctx.close();
    try { require('fs').rmSync(perfil, { recursive: true, force: true }); } catch (_) {}
  });

  await step('2 telas de vários tamanhos', async () => {
    const tamanhos = [['celular pequeno', 320, 568, true], ['celular', 360, 740, true], ['celular grande', 430, 932, true], ['tablet', 768, 1024, true], ['computador', 1366, 768, false]];
    for (const [nome, w, h, mob] of tamanhos) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mob, hasTouch: mob, locale: 'pt-BR', timezoneId: 'America/Campo_Grande' });
      const page = await ctx.newPage(); const errs = [];
      page.on('pageerror', e => errs.push(e.message));
      await primeiroAcesso(page);
      await page.getByRole('button', { name: 'Configurações' }).click();
      await page.getByRole('button', { name: 'Carregar clientes de exemplo' }).click();
      const abas = await page.locator('#tabs button').allTextContents();
      const ruins = [];
      for (let i = 0; i < abas.length; i++) {
        await page.locator('#tabs button').nth(i).click();
        await page.waitForTimeout(150);
        const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (o > 0) ruins.push(abas[i].trim() + ' (+' + o + 'px)');
        // nenhum texto cortado para fora do card
        const vaza = await page.evaluate(() => [...document.querySelectorAll('#app .card, #app .row')].filter(e => e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX === 'visible').length);
        if (vaza) ruins.push(abas[i].trim() + ': ' + vaza + ' cards com conteúdo vazando');
      }
      // abre a ficha de um cliente e a folha de cobrança
      await page.locator('#tabs button', { hasText: 'Clientes' }).click();
      await page.locator('#clist .row').first().click();
      await page.waitForTimeout(200);
      const o2 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (o2 > 0) ruins.push('ficha do cliente (+' + o2 + 'px)');
      ok(ruins.length === 0, 'sem nada saindo da tela: ' + nome + ' ' + w + 'x' + h, ruins);
      ok(errs.length === 0, 'sem erros de JS: ' + nome, errs);
      await page.locator('#tabs button').first().click();
      await page.screenshot({ path: SHOTS + 'entrega-' + w + 'x' + h + '.png' });
      await ctx.close();
    }
  });

  await step('3 uso sem internet', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'pt-BR' });
    const page = await ctx.newPage(); const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await primeiroAcesso(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForTimeout(1500);
    await ctx.setOffline(true);
    await page.reload();
    ok((await page.locator('h1').textContent()).includes('Ana'), 'reabre sem internet com os dados', await page.locator('h1').textContent());
    // cadastra um cliente sem internet
    await page.locator('#tabs button', { hasText: 'Clientes' }).click();
    await page.getByRole('button', { name: /Novo cliente/ }).first().click();
    await page.locator('#sheetwrap input[name=name]').fill('Cliente Offline');
    await page.locator('#sheetwrap button[type=submit]').click();
    await page.waitForTimeout(300);
    await page.reload();
    await page.locator('#tabs button', { hasText: 'Clientes' }).click();
    ok((await page.locator('#app').textContent()).includes('Cliente Offline'), 'cadastro feito sem internet fica salvo');
    const fonte = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    notes.push('Fonte usada sem internet: ' + fonte.split(',').slice(0, 2).join(','));
    ok(errs.length === 0, 'sem erros de JS sem internet', errs);
    await page.screenshot({ path: SHOTS + 'entrega-offline.png' });
    await ctx.close();
  });

  await step('4 dois aparelhos não misturam dados', async () => {
    const a = await browser.newContext({ locale: 'pt-BR' }), b = await browser.newContext({ locale: 'pt-BR' });
    const pa = await a.newPage(), pb = await b.newPage();
    await primeiroAcesso(pa);
    await pb.goto(BASE);
    ok(await pb.locator('#sheetwrap input[name=shop]').isVisible(), 'outro aparelho começa vazio (dados ficam em cada aparelho)');
    await a.close(); await b.close();
  });

  await step('5 cópia no Google Drive pronta', async () => {
    const ctx = await browser.newContext({ locale: 'pt-BR' }); const page = await ctx.newPage();
    const html = await (await page.request.get(BASE)).text();
    const id = (html.match(/GOOGLE_CLIENT_ID='([^']*)'/) || [])[1] || '';
    ok(/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(id), 'app já vem com a chave do Google (cópia automática disponível)', id);
    const pr = await page.request.get(new URL('privacidade.html', BASE).href);
    ok(pr.ok(), 'Política de Privacidade publicada (exigida pelo Google)', pr.status());
    const txt = pr.ok() ? await pr.text() : '';
    ok(txt.includes('drive.file') && txt.includes('Uso Limitado'), 'política explica o acesso ao Drive e o uso limitado');
    await primeiroAcesso(page);
    await page.locator('#tabs button', { hasText: 'Painel' }).click();
    await page.getByRole('button', { name: 'Configurações' }).first().click();
    ok(await page.locator('.gdbox a[href="privacidade.html"]').count() === 1, 'Configurações mostram o link da política ao lado do botão do Google');
    await ctx.close();
  });

  console.log(`\nENTREGA: ${pass} ok, ${fail} falhas`);
  fails.forEach(f => console.log('  ✗ ' + f));
  notes.forEach(n => console.log('  • ' + n));
  await browser.close();
  if (srv) srv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
