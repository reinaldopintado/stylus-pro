// Testes do teste grátis e do código de ativação. Usa uma chave criada na hora (a de verdade fica só no gerador, fora do projeto).
// GERADOR=caminho/gerador-de-codigos.html confere também o gerador de verdade com a chave que está no app.
const { chromium } = require('playwright-core');
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const { iniciar } = require('./servidor');
const { driveFalso, loginFalso } = require('./drive-falso');
const PORTA = +process.env.PORTA || 8765, BASE = `http://127.0.0.1:${PORTA}/`;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const SHOTS = path.join(__dirname, 'capturas') + path.sep; fs.mkdirSync(SHOTS, { recursive: true });

let pass = 0, fail = 0; const fails = [];
function ok(c, n, x) { if (c) pass++; else { fail++; fails.push(n + (x !== undefined ? ' → ' + JSON.stringify(x).slice(0, 300) : '')); } }
async function step(name, fn) { console.log('> ' + name); try { await fn(); } catch (e) { fail++; fails.push('[' + name + '] exceção: ' + e.message.split('\n').slice(0, 3).join(' | ')); } }

const par = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }), pub = par.publicKey.export({ format: 'jwk' });
const codigo = (num, chave) => { const p = Buffer.from(num + '|20261214').toString('base64url'); return 'SP1.' + p + '.' + crypto.sign('sha256', Buffer.from('stylus-pro|' + p), { key: chave || par.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url'); };
const ident = c => crypto.createHash('sha256').update(c).digest('hex').slice(0, 12);

(async () => {
  const srv = await iniciar(PORTA), browser = await chromium.launch({ executablePath: CHROME });
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/LIC_PUB=\{[^}]*\}/, `LIC_PUB={x:'${pub.x}',y:'${pub.y}'}`);
  let cancelados = [];
  const novo = async (o = {}) => {
    const ctx = await browser.newContext({ locale: 'pt-BR', timezoneId: 'America/Campo_Grande', serviceWorkers: 'block', ...(o.pc ? { viewport: { width: 1366, height: 768 } } : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }) });
    if (!o.real) await ctx.route(BASE, r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
    await ctx.route('**/cancelados.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ cancelados }) }));
    if (o.drive) { await ctx.addInitScript(loginFalso); await ctx.route('https://www.googleapis.com/**', o.drive.handler); await ctx.route(/accounts\.google\.com/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' })); }
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(6000);
    await p.clock.setFixedTime(new Date('2026-12-14T10:00:00-04:00')); await p.goto(BASE); return p;
  };
  const sheet = p => p.locator('#sheetwrap .sheet');
  const menu = (p, t) => p.locator('#tabs button', { hasText: t }).click();
  const config = async p => { await menu(p, 'Painel'); await p.locator('[data-view=settings]:visible').first().click(); };
  const comecar = async p => { await sheet(p).locator('input[name=shop]').fill('Barbearia do Zé'); await sheet(p).locator('button[type=submit]').click(); };
  const cliente = async (p, n) => { await menu(p, 'Clientes'); await p.locator('.top [data-act=newclient]').click(); await sheet(p).locator('input[name=name]').fill(n); await sheet(p).locator('button[type=submit]').click(); };
  const dia = async (p, d) => { await p.clock.setFixedTime(new Date(`2026-12-${d}T10:00:00-04:00`)); await p.reload(); await p.waitForTimeout(250); };
  const ativar = async (p, t) => { if (!await sheet(p).count()) { await config(p); await p.locator('[data-act=licopen]').click(); } await sheet(p).locator('textarea[name=code]').fill(t); await sheet(p).locator('button[type=submit]').click(); await p.waitForTimeout(300); };
  const erro = p => sheet(p).locator('.err').textContent();
  const cfg = p => p.evaluate(() => JSON.parse(localStorage.getItem('caderninho_v1')).settings);
  const texto = p => p.locator('#app').textContent();
  const bloqueado = async p => { await menu(p, 'Clientes'); await p.locator('.top [data-act=newclient]').click(); const b = await sheet(p).locator('textarea[name=code]').count() === 1; await p.locator('#sheetwrap button.x').click(); return b; };
  const BOM = codigo('5567991112222');
  let a;

  await step('1 sete dias grátis', async () => {
    a = await novo(); ok((await sheet(a).textContent()).includes('7 dias grátis'), 'primeiro acesso avisa dos 7 dias');
    await comecar(a); await cliente(a, 'Ana Lima');
    await menu(a, 'Painel'); ok(!await a.locator('.lic').count(), 'nos primeiros dias o Painel não incomoda');
    await config(a); ok((await texto(a)).includes('faltam 7 dias'), 'Configurações mostram quantos dias faltam');
    await dia(a, 18); ok((await a.locator('.lic').textContent()).includes('faltam 3 dias'), 'Painel avisa quando faltam 3 dias', await texto(a));
    await dia(a, 20); ok((await a.locator('.lic').textContent()).includes('Último dia') && !await bloqueado(a), 'último dia ainda funciona');
  });
  await step('2 teste encerrado: vê, corrige e exporta', async () => {
    await dia(a, 21); ok((await a.locator('.lic').textContent()).includes('teste grátis terminou'), 'avisa que terminou');
    const cp = new URL(await a.locator('.lic a').getAttribute('href')); ok(cp.href.startsWith('https://wa.me/5567992993654?') && cp.searchParams.get('text').includes('ativar o Stylus Pro da Barbearia do Zé'), 'Comprar abre o WhatsApp de vendas com a mensagem pronta', cp.href);
    await a.screenshot({ path: SHOTS + 'ativ-fim.png' });
    ok(await bloqueado(a), 'cliente novo pede o código');
    await a.locator('#clist .rowbtn', { hasText: 'Ana Lima' }).click(); ok((await texto(a)).includes('Ana Lima'), 'continua vendo os clientes');
    await a.locator('[data-act=editclient]').click(); await sheet(a).locator('input[name=note]').fill('VIP'); await sheet(a).locator('button[type=submit]').click(); ok((await texto(a)).includes('VIP'), 'continua corrigindo');
    await config(a); const [d] = await Promise.all([a.waitForEvent('download'), a.locator('[data-act=dlxlsx]').click()]); ok(d.suggestedFilename().endsWith('.xlsx'), 'continua baixando os dados');
    await a.evaluate(() => { location.hash = '#marcar=20261222-1000-Jo%C3%A3o'; }); await a.waitForTimeout(200); await a.evaluate(() => { location.hash = ''; }); if (await sheet(a).count()) await a.locator('#sheetwrap button.x').click();
    await config(a); await a.locator('[data-act=wipe]').click(); await a.locator('[data-act=yes]').click(); await comecar2(a);
    ok(await bloqueado(a), 'apagar os dados não dá mais 7 dias', await cfg(a));
  });
  async function comecar2(p) { await config(p); await p.locator('form[data-form=settings] input[name=shop]').fill('Outra'); await p.locator('form[data-form=settings] button[type=submit]').click(); }
  await step('3 códigos que não valem', async () => {
    await ativar(a, 'oi'); ok((await erro(a)).includes('Não achei o código'), 'texto sem código', await erro(a));
    await ativar(a, codigo('5567991112222', crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey)); ok((await erro(a)).includes('não é válido'), 'código falso', await erro(a));
    const p = BOM.split('.'); await ativar(a, [p[0], Buffer.from('5567988887777|20261214').toString('base64url'), p[2]].join('.')); ok((await erro(a)).includes('não é válido'), 'código com o número trocado');
    await ativar(a, BOM.slice(0, -10)); ok((await erro(a)).includes('não é válido'), 'código cortado');
    cancelados = [ident(BOM)]; await ativar(a, BOM); ok((await erro(a)).includes('cancelado'), 'código cancelado'); cancelados = [];
    ok(!(await cfg(a)).lic, 'nada foi gravado');
  });
  await step('4 ativar colando a mensagem inteira', async () => {
    await ativar(a, 'Olá! Aqui está o seu código:\n\n' + BOM + '\n\nPara ativar: copie'); await a.waitForTimeout(200);
    ok((await a.locator('#toast').textContent()).includes('App ativado'), 'ativa', await a.locator('#toast').textContent());
    ok((await cfg(a)).agWa === '(67) 99111-2222', 'WhatsApp da barbearia vem do código', (await cfg(a)).agWa);
    await config(a); ok((await texto(a)).includes('App ativado para (67) 99111-2222'), 'Configurações mostram ativado'); await a.screenshot({ path: SHOTS + 'ativ-ok.png' });
    await a.clock.setFixedTime(new Date('2028-03-01T10:00:00-04:00')); await a.reload(); await a.waitForTimeout(250);
    ok(!await a.locator('.lic').count(), 'continua ativado depois de um ano'); await cliente(a, 'Bruno'); ok((await texto(a)).includes('Bruno'), 'cadastra normalmente');
    await a.context().setOffline(true); ok(!await bloqueado2(a), 'funciona sem internet'); await a.context().setOffline(false);
  });
  async function bloqueado2(p) { await menu(p, 'Clientes'); await p.locator('.top [data-act=newclient]').click(); const b = await sheet(p).locator('textarea[name=code]').count() === 1; await p.locator('#sheetwrap button.x').click(); return b; }
  await step('5 trocar o WhatsApp e cancelar depois', async () => {
    await menu(a, 'Agenda'); await a.locator('[data-act=agset]').first().click(); await sheet(a).locator('input[name=agWa]').fill('6791112222'); await sheet(a).locator('button[type=submit]').click(); await a.waitForTimeout(150);
    ok(!await sheet(a).count() && !await bloqueado(a), 'mesmo número sem o 9 continua valendo');
    await menu(a, 'Agenda'); await a.locator('[data-act=agset]').first().click(); await sheet(a).locator('input[name=agWa]').fill('67988887777'); await sheet(a).locator('button[type=submit]').click();
    ok((await erro(a)).includes('vale só para'), 'avisa antes de trocar o número'); await sheet(a).locator('button[type=submit]').click(); await a.waitForTimeout(150);
    ok(await bloqueado(a), 'com outro número, pede outro código');
    await ativar(a, BOM); ok((await sheet(a).textContent()).includes('Este código é do WhatsApp'), 'pergunta antes de mudar o número'); await a.locator('[data-act=yes]').click(); await a.waitForTimeout(150); ok(!await bloqueado(a), 'volta a valer');
    cancelados = [ident(BOM)]; await a.clock.setFixedTime(new Date('2028-03-02T10:00:00-04:00')); await a.reload(); await a.waitForTimeout(500);
    ok(await bloqueado(a), 'código cancelado depois da venda deixa de valer'); await menu(a, 'Painel'); ok((await a.locator('.lic').textContent()).includes('cancelado'), 'explica o motivo'); cancelados = [];
    ok(!a.errs.length, 'sem erros de JS', a.errs);
  });
  await step('6 celular ativado libera o computador', async () => {
    const D = driveFalso(), c = await novo({ drive: D }), p = await novo({ drive: D, pc: true });
    const ligar = async x => { await config(x); await x.getByRole('button', { name: 'Ligar com minha conta Google' }).click(); await x.waitForTimeout(800); };
    await comecar(c); await cliente(c, 'Ana'); await ativar(c, BOM); await ligar(c); await comecar(p); await ligar(p);
    ok((await texto(p)).includes('Ana') || (await cfg(p)).lic === BOM, 'código chega pela sincronização'); await config(p); ok((await texto(p)).includes('App ativado para'), 'computador aparece ativado', (await texto(p)).slice(-600));
    await p.screenshot({ path: SHOTS + 'ativ-pc.png' });
    // quem junta: ativado só neste aparelho, Drive de outro sem código
    const E = driveFalso(), s = await novo({ drive: E }), t = await novo({ drive: E });
    await comecar(s); await cliente(s, 'Caio'); await ligar(s); await comecar(t); await cliente(t, 'Davi'); await ativar(t, BOM); await ligar(t); await sheet(t).getByRole('button', { name: /Juntar/ }).click(); await t.waitForTimeout(900);
    ok(!await bloqueado(t) && (await cfg(t)).lic === BOM, 'juntar dados não perde a ativação'); await s.evaluate(() => window.dispatchEvent(new Event('focus'))); await s.waitForTimeout(700); await config(s); ok((await texto(s)).includes('App ativado para'), 'o outro aparelho também fica ativado');
    ok(![c, p, s, t].some(x => x.errs.length), 'sem erros de JS', [c.errs, p.errs, s.errs, t.errs]);
  });
  if (process.env.GERADOR) await step('7 gerador de verdade com o app de verdade', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } }), g = await ctx.newPage(), errs = [], rede = []; g.on('pageerror', e => errs.push(e.message)); g.on('request', r => { if (!r.url().startsWith('file:') && !r.url().startsWith('blob:')) rede.push(r.url()); });
    const url = require('url').pathToFileURL(process.env.GERADOR).href; await g.goto(url);
    await g.locator('button[type=submit]').click(); ok((await g.locator('#err').textContent()).includes('nome'), 'pede o nome');
    await g.locator('input[name=nome]').fill('Barbearia do Zé; "Filhos"'); await g.locator('input[name=fone]').fill('123'); await g.locator('button[type=submit]').click(); ok((await g.locator('#err').textContent()).includes('DDD'), 'recusa número errado');
    await g.locator('input[name=fone]').fill('(67) 99111-2222'); await g.locator('button[type=submit]').click(); await g.locator('#res').waitFor();
    const msg = await g.locator('#msg').inputValue(); await g.screenshot({ path: SHOTS + 'gerador.png', fullPage: true });
    const z = await novo({ real: true }); await comecar(z); await ativar(z, msg); ok((await z.locator('#toast').textContent()).includes('App ativado'), 'mensagem do gerador ativa o app', await z.locator('#app').textContent().then(t => t.slice(0, 80)));
    g.on('dialog', d => d.accept()); await g.locator('[data-c="0"]').click(); const lista = JSON.parse(await g.locator('#cj').inputValue()).cancelados; ok(lista[0] === ident(/SP1\S+/.exec(msg)[0]), 'cancelamento usa a identificação que o app confere');
    const [d] = await Promise.all([g.waitForEvent('download'), g.locator('#sv').click()]), f = path.join(SHOTS, 'lista.csv'); await d.saveAs(f);
    await g.evaluate(() => localStorage.clear()); await g.reload(); await g.locator('#fl').setInputFiles(f); await g.waitForTimeout(300);
    ok((await g.locator('#t tbody').textContent()).includes('Barbearia do Zé; "Filhos"') && (await g.locator('.off').count()) === 1, 'lista salva volta inteira', await g.locator('#t').textContent()); fs.unlinkSync(f);
    ok(!rede.length && !errs.length, 'gerador não usa a internet e não dá erro', [rede, errs]);
  });

  console.log(`\nATIVAÇÃO: ${pass} ok, ${fail} falhas`); fails.forEach(f => console.log('  ✗ ' + f));
  await browser.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
