// Testes da cópia de segurança: arquivo, planilha, restauração e cópia automática no Google Drive.
// O Google é simulado (login e Drive), para testar sem conta real. Uso: node copia.js (ou URL=https://... node copia.js)
const { chromium } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const { iniciar } = require('./servidor');
const PORTA = +process.env.PORTA || 8765;
const ALVO = process.env.URL ? process.env.URL.replace(/\/?$/, '/') : '';
const BASE = ALVO || `http://127.0.0.1:${PORTA}/`;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'stylus-copia-'));

let pass = 0, fail = 0; const fails = [];
function ok(c, n, x) { if (c) pass++; else { fail++; fails.push(n + (x !== undefined ? ' → ' + JSON.stringify(x).slice(0, 300) : '')); } }
async function step(name, fn) { console.log('> ' + name); try { await fn(); } catch (e) { fail++; fails.push('[' + name + '] exceção: ' + e.message.split('\n').slice(0, 3).join(' | ')); } }

// confere a planilha com o openpyxl (a mesma leitura que o Excel faz)
function lerPlanilha(arq) {
  const py = 'import json,sys,openpyxl\nwb=openpyxl.load_workbook(sys.argv[1])\nout={}\nfor ws in wb.worksheets:\n  out[ws.title]=[[c.value for c in r] for r in ws.iter_rows()]\nprint(json.dumps(out,ensure_ascii=True,default=str))';
  return JSON.parse(execFileSync('python', ['-I', '-c', py, arq], { encoding: 'utf8' }));
}

// Google Drive falso, guardado na memória do teste
function driveFalso() {
  const D = { files: {}, seq: 0, log: [] };
  D.handler = async (route) => {
    const req = route.request(), u = new URL(req.url()), m = req.method();
    D.log.push(m + ' ' + u.pathname + (u.searchParams.get('uploadType') ? '?' + u.searchParams.get('uploadType') : ''));
    const tk = (req.headers()['authorization'] || '').replace(/^Bearer /, '');
    if (!/^tok\d+$/.test(tk) || +tk.slice(3) < (D.validoDesde || 0)) return route.fulfill({ status: 401, body: '{}' }); // login vencido
    const json = (o, st) => route.fulfill({ status: st || 200, contentType: 'application/json', body: JSON.stringify(o) });
    const now = () => new Date().toISOString();
    if (u.pathname === '/drive/v3/about') return json({ user: { emailAddress: 'barbeiro@gmail.com' } });
    if (u.pathname === '/drive/v3/files' && m === 'GET') {
      const q = u.searchParams.get('q') || '';
      let l = Object.values(D.files).filter(f => !f.trashed);
      const tipo = /value='([^']+)'/.exec(q);
      if (tipo) l = l.filter(f => f.appProperties && f.appProperties.stylus === tipo[1]);
      else if (q.includes('folder')) l = l.filter(f => f.mimeType === 'application/vnd.google-apps.folder' && f.name === 'Stylus Pro');
      return json({ files: l.map(f => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })) });
    }
    if (u.pathname === '/drive/v3/files' && m === 'POST') {
      const meta = JSON.parse(req.postData()); const id = 'f' + (++D.seq);
      D.files[id] = Object.assign({ id, modifiedTime: now() }, meta); return json({ id });
    }
    if (u.pathname === '/upload/drive/v3/files' && m === 'POST') {
      const ct = req.headers()['content-type'] || '', bd = /boundary=(.+)$/.exec(ct)[1];
      const raw = req.postDataBuffer().toString('latin1'), parts = raw.split('--' + bd).slice(1, -1);
      const corpo = p => p.slice(p.indexOf('\r\n\r\n') + 4, p.length - 2);
      const meta = JSON.parse(Buffer.from(corpo(parts[0]), 'latin1').toString('utf8'));
      const id = 'f' + (++D.seq);
      D.files[id] = Object.assign({ id, modifiedTime: now(), content: Buffer.from(corpo(parts[1]), 'latin1') }, meta);
      return json({ id });
    }
    let mm = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
    if (mm && m === 'PATCH') {
      const f = D.files[mm[1]]; if (!f) return json({ error: 'not found' }, 404);
      f.content = req.postDataBuffer(); f.modifiedTime = now(); return json({ id: f.id });
    }
    mm = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
    if (mm && m === 'GET' && u.searchParams.get('alt') === 'media') {
      const f = D.files[mm[1]]; if (!f) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: f.content });
    }
    return route.fulfill({ status: 400, body: '{"error":"rota não simulada"}' });
  };
  D.porNome = n => Object.values(D.files).find(f => f.name === n && !f.trashed);
  return D;
}
const loginFalso = () => {
  window.STYLUS_GCID = 'teste.apps.googleusercontent.com';
  window.__auth = [];
  window.google = { accounts: { oauth2: {
    initTokenClient: cfg => ({ requestAccessToken: o => { window.__auth.push(o); setTimeout(() => cfg.callback({ access_token: 'tok' + Date.now(), expires_in: window.__exp || 3600 }), 20); } }),
    revoke: (t, cb) => cb && cb()
  } } };
};

(async () => {
  const srv = ALVO ? null : await iniciar(PORTA);
  console.log('Testando: ' + BASE);
  const browser = await chromium.launch({ executablePath: CHROME });
  const novo = async (comGoogle, D) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Campo_Grande', acceptDownloads: true });
    if (comGoogle) { await ctx.addInitScript(loginFalso); await ctx.route('https://www.googleapis.com/**', D.handler); }
    else await ctx.addInitScript(() => { window.STYLUS_GCID = ' '; }); // simula app sem chave do Google
    await ctx.route(/accounts\.google\.com/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    const page = await ctx.newPage(); const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    page.setDefaultTimeout(6000);
    return { ctx, page, errs };
  };
  const toast = p => p.locator('#toast').textContent();
  const sheet = p => p.locator('#sheetwrap .sheet');
  const comecar = async (p) => { await p.goto(BASE); await sheet(p).locator('input[name=shop]').fill('Barbearia do Zé'); await sheet(p).locator('input[name=owner]').fill('José'); await sheet(p).getByRole('button', { name: 'Começar' }).click(); };
  const cliente = async (p, nome, fone) => {
    await p.locator('#tabs button', { hasText: 'Clientes' }).click();
    await p.getByRole('button', { name: /Novo cliente/ }).first().click();
    await sheet(p).locator('input[name=name]').fill(nome);
    if (fone) await sheet(p).locator('input[name=phone]').fill(fone);
    await sheet(p).locator('button[type=submit]').click();
    await p.waitForTimeout(200);
  };
  const config = async p => { if (await p.locator('#sheetwrap').count()) await p.keyboard.press('Escape'); await p.locator('#tabs button', { hasText: 'Painel' }).click(); await p.getByRole('button', { name: 'Configurações' }).first().click(); };

  let arqCopia = '';
  await step('1 cópia em arquivo e planilha (sem Google)', async () => {
    const { ctx, page, errs } = await novo(false);
    await comecar(page);
    ok(!(await page.locator('.bkrem').count()), 'sem dados, painel não pede cópia');
    await cliente(page, 'Carlos Lima', '67991112222');
    await cliente(page, 'Ana & Cia <teste>', '');
    await page.locator('#tabs button', { hasText: 'Painel' }).click();
    ok(await page.locator('.bkrem').isVisible(), 'painel lembra de guardar uma cópia');
    ok(!(await page.locator('.bkrem button', { hasText: 'Google' }).count()), 'sem chave do Google, não oferece Drive');
    await config(page);
    ok((await page.locator('.bkst').textContent()).includes('ainda não guardou'), 'mostra que nunca fez cópia');
    ok(!(await page.locator('.gdbox').count()), 'sem chave do Google, não mostra cópia automática');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Salvar cópia' }).click()]);
    arqCopia = path.join(TMP, dl.suggestedFilename()); await dl.saveAs(arqCopia);
    ok(/^stylus-pro-copia-\d{4}-\d\d-\d\d\.json$/.test(dl.suggestedFilename()), 'nome do arquivo de cópia', dl.suggestedFilename());
    const d = JSON.parse(fs.readFileSync(arqCopia, 'utf8'));
    ok(d.clients.length === 2 && d.settings.shop === 'Barbearia do Zé', 'arquivo tem os dados', d.clients.length);
    await page.waitForTimeout(200);
    ok((await page.locator('.bkst').textContent()).includes('Última cópia: hoje'), 'status mostra a cópia de hoje', await page.locator('.bkst').textContent());
    await page.locator('#tabs button', { hasText: 'Painel' }).click();
    ok(!(await page.locator('.bkrem').count()), 'lembrete some depois da cópia');
    // planilha
    await config(page);
    const [dx] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Baixar planilha' }).click()]);
    const xl = path.join(TMP, dx.suggestedFilename()); await dx.saveAs(xl);
    const P = lerPlanilha(xl);
    ok(JSON.stringify(Object.keys(P)) === JSON.stringify(['Clientes', 'Agenda', 'Financeiro', 'Serviços e pacotes']), 'planilha abre com as 4 abas', Object.keys(P));
    ok(P.Clientes[0][0] === 'Nome' && P.Clientes.length === 3, 'aba Clientes com cabeçalho e 2 clientes', P.Clientes);
    ok(P.Clientes.some(r => r[0] === 'Ana & Cia <teste>'), 'caracteres especiais preservados');
    ok(P.Clientes.some(r => r[0] === 'Carlos Lima' && /99111-2222/.test(r[1])), 'WhatsApp formatado', P.Clientes);
    ok(P.Clientes.slice(1).every(r => typeof r[4] === 'number'), 'valores em R$ como número (somam no Excel)', P.Clientes.map(r => r[4]));
    ok(errs.length === 0, 'sem erros de JS', errs);
    await ctx.close();
  });

  await step('2 trazer os dados de volta por arquivo (celular novo)', async () => {
    const { ctx, page, errs } = await novo(false);
    await page.goto(BASE);
    await sheet(page).getByRole('button', { name: /Trazer meus dados/ }).click();
    ok((await sheet(page).textContent()).includes('De um arquivo de cópia'), 'boas-vindas oferece trazer dados');
    await page.locator('#restoreFile').setInputFiles(arqCopia);
    await page.waitForTimeout(300);
    ok((await sheet(page).textContent()).includes('2 clientes'), 'confirma quantos clientes vai trazer', await sheet(page).textContent());
    await sheet(page).getByRole('button', { name: 'Restaurar' }).click();
    await page.waitForTimeout(200);
    ok((await toast(page)).includes('Cópia restaurada'), 'cópia restaurada');
    await page.locator('#tabs button', { hasText: 'Clientes' }).click();
    ok((await page.locator('#app').textContent()).includes('Carlos Lima'), 'clientes voltaram');
    // arquivo errado
    await config(page);
    await page.getByRole('button', { name: 'Trazer meus dados de volta' }).click();
    const lixo = path.join(TMP, 'lixo.json'); fs.writeFileSync(lixo, '{"oi":1}');
    await page.locator('#restoreFile').setInputFiles(lixo);
    await page.waitForTimeout(300);
    ok((await toast(page)).includes('não é uma cópia'), 'arquivo errado é recusado', await toast(page));
    // texto colado (opção avançada) continua funcionando
    await page.locator('details.adv summary').click();
    await page.locator('#restore').fill(fs.readFileSync(arqCopia, 'utf8'));
    await page.getByRole('button', { name: 'Restaurar texto colado' }).click();
    await sheet(page).getByRole('button', { name: 'Restaurar' }).click();
    ok((await toast(page)).includes('Cópia restaurada'), 'restaurar colando o texto');
    ok(errs.length === 0, 'sem erros de JS', errs);
    await ctx.close();
  });

  const D = driveFalso();
  await step('3 ligar a cópia automática no Google Drive', async () => {
    const { ctx, page, errs } = await novo(true, D);
    await comecar(page);
    await cliente(page, 'Roberto Silva', '67992223333');
    await page.locator('#tabs button', { hasText: 'Painel' }).click();
    ok(await page.locator('.bkrem button', { hasText: 'Google Drive' }).isVisible(), 'painel oferece guardar no Google Drive');
    await config(page);
    await page.getByRole('button', { name: 'Ligar com minha conta Google' }).click();
    await page.waitForTimeout(800);
    ok((await page.evaluate(() => window.__auth[0].prompt)) === 'select_account', 'pede para escolher a conta Google');
    ok((await page.locator('.gdbox.on').textContent()).includes('barbeiro@gmail.com'), 'mostra a conta ligada', await page.locator('.gdbox').textContent());
    ok((await page.locator('.bkst').textContent()).includes('no Google Drive'), 'status: cópia no Google Drive');
    const js = D.porNome('Stylus Pro - cópia de segurança.json'), xl = D.porNome('Stylus Pro - planilha.xlsx'), pasta = D.porNome('Stylus Pro');
    ok(!!pasta && pasta.mimeType === 'application/vnd.google-apps.folder', 'cria a pasta Stylus Pro no Drive');
    ok(js && js.parents[0] === pasta.id && JSON.parse(js.content.toString('utf8')).clients.length === 1, 'cópia guardada dentro da pasta');
    ok(xl && xl.parents[0] === pasta.id, 'planilha guardada dentro da pasta');
    ok(await page.locator('a', { hasText: 'Abrir no Drive' }).getAttribute('href') === 'https://drive.google.com/drive/folders/' + pasta.id, 'botão abre a pasta no Drive');
    await page.locator('#tabs button', { hasText: 'Painel' }).click();
    ok(!(await page.locator('.bkrem').count()), 'com cópia automática, painel não lembra mais');
    // uma alteração vai sozinha para o Drive
    const antes = D.log.length;
    await cliente(page, 'Marcos Souza', '67993334444');
    await page.waitForTimeout(3500);
    const novos = D.log.slice(antes);
    ok(novos.filter(l => l.startsWith('PATCH')).length === 2, 'alteração guarda sozinha (cópia + planilha)', novos);
    ok(JSON.parse(D.porNome('Stylus Pro - cópia de segurança.json').content.toString('utf8')).clients.length === 2, 'Drive tem o cliente novo');
    const xlf = path.join(TMP, 'drive.xlsx'); fs.writeFileSync(xlf, D.porNome('Stylus Pro - planilha.xlsx').content);
    ok(lerPlanilha(xlf).Clientes.some(r => r[0] === 'Marcos Souza'), 'planilha do Drive atualizada e válida');
    ok(!(await page.locator('.cloudbar').count()), 'sem aviso enquanto o Google está conectado');
    // login vence: aviso aparece e um toque resolve
    D.validoDesde = Date.now() + 1; // o Google passa a recusar o login atual
    await page.waitForTimeout(20);
    await cliente(page, 'Paulo Reis', '');
    await page.waitForTimeout(3500);
    ok((await toast(page)).includes('Entre de novo no Google'), 'login vencido: avisa para entrar de novo', await toast(page));
    ok(await page.locator('.cloudbar').isVisible(), 'login vencido: aviso "Alterações ainda não guardadas"');
    ok(!JSON.parse(D.porNome('Stylus Pro - cópia de segurança.json').content.toString('utf8')).clients.some(c => c.name === 'Paulo Reis'), 'nada é enviado sem login válido');
    await page.locator('.cloudbar button', { hasText: 'Guardar' }).click();
    await page.waitForTimeout(900);
    ok(JSON.parse(D.porNome('Stylus Pro - cópia de segurança.json').content.toString('utf8')).clients.some(c => c.name === 'Paulo Reis'), 'um toque em Guardar envia tudo');
    ok((await page.evaluate(() => window.__auth[window.__auth.length - 1].prompt)) === '' && (await page.evaluate(() => window.__auth[window.__auth.length - 1].hint)) === 'barbeiro@gmail.com', 'Guardar reaproveita a conta, sem pedir de novo');
    ok(!(await page.locator('.cloudbar').count()), 'aviso some depois de guardar');
    // cópia apagada no Drive: o app cria de novo
    delete D.files[D.porNome('Stylus Pro - cópia de segurança.json').id];
    await cliente(page, 'Lucas Prado', '');
    await page.waitForTimeout(3500);
    const rec = D.porNome('Stylus Pro - cópia de segurança.json');
    ok(rec && JSON.parse(rec.content.toString('utf8')).clients.some(c => c.name === 'Lucas Prado'), 'se a cópia for apagada no Drive, o app cria outra');
    ok(errs.length === 0, 'sem erros de JS', errs);
    await ctx.close();
  });

  await step('4 celular novo: trazer tudo do Google Drive', async () => {
    const { ctx, page, errs } = await novo(true, D);
    await page.goto(BASE);
    await sheet(page).getByRole('button', { name: /Trazer meus dados/ }).click();
    await sheet(page).getByRole('button', { name: 'Do meu Google Drive' }).click();
    await page.waitForTimeout(900);
    ok((await toast(page)).includes('Seus dados voltaram'), 'dados trazidos do Drive', await toast(page));
    await page.locator('#tabs button', { hasText: 'Clientes' }).click();
    const t = await page.locator('#app').textContent();
    ok(['Roberto Silva', 'Marcos Souza', 'Paulo Reis', 'Lucas Prado'].every(n => t.includes(n)), 'todos os clientes no celular novo');
    await config(page);
    ok(await page.locator('.gdbox.on').isVisible(), 'cópia automática já fica ligada no celular novo');
    ok(errs.length === 0, 'sem erros de JS', errs);
    await ctx.close();
  });

  await step('5 celular com dados e cópia no Drive: pergunta qual manter', async () => {
    const { ctx, page, errs } = await novo(true, D);
    await comecar(page);
    await cliente(page, 'Só Neste Celular', '');
    await config(page);
    await page.getByRole('button', { name: 'Ligar com minha conta Google' }).click();
    await page.waitForTimeout(800);
    ok((await sheet(page).textContent()).includes('Qual você quer manter'), 'pergunta qual cópia manter');
    const antes = JSON.parse(D.porNome('Stylus Pro - cópia de segurança.json').content.toString('utf8')).clients.length;
    ok(antes === 4, 'Drive não foi sobrescrito antes da escolha', antes);
    await sheet(page).getByRole('button', { name: 'Manter os dados deste celular' }).click();
    await page.waitForTimeout(900);
    const dep = JSON.parse(D.porNome('Stylus Pro - cópia de segurança.json').content.toString('utf8')).clients.map(c => c.name);
    ok(dep.length === 1 && dep[0] === 'Só Neste Celular', 'escolheu manter: Drive recebe os dados deste celular', dep);
    ok(Object.values(D.files).filter(f => !f.trashed && f.appProperties && f.appProperties.stylus === 'backup').length === 1 && Object.values(D.files).filter(f => f.appProperties && f.appProperties.stylus === 'planilha').length === 1, 'continua com 1 cópia e 1 planilha no Drive (sem duplicar)');
    // desligar
    await page.getByRole('button', { name: 'Desligar a cópia automática' }).click();
    await sheet(page).getByRole('button', { name: 'Desligar' }).click();
    await page.waitForTimeout(200);
    ok(await page.locator('button', { hasText: 'Ligar com minha conta Google' }).isVisible(), 'cópia automática desligada');
    const nlog = D.log.length;
    await cliente(page, 'Depois de Desligar', '');
    await page.waitForTimeout(3000);
    ok(D.log.length === nlog, 'desligada, não envia mais nada');
    ok(errs.length === 0, 'sem erros de JS', errs);
    await ctx.close();
  });

  console.log(`\nCÓPIA: ${pass} ok, ${fail} falhas`);
  fails.forEach(f => console.log('  ✗ ' + f));
  await browser.close();
  if (srv) srv.close();
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {}
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
