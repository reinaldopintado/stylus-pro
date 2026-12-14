// Testes de usuário (E2E) do Stylus Pro em viewport de celular
const { chromium } = require('playwright-core');
const path = require('path');
const { iniciar, ROOT } = require('./servidor');
const PORTA = +process.env.PORTA || 8765;
const ALVO = process.env.URL ? process.env.URL.replace(/\/?$/, '/') : ''; // URL=https://... testa o site publicado
const BASE = ALVO || `http://127.0.0.1:${PORTA}/`;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const SHOTS = path.join(__dirname, 'capturas') + path.sep;
require('fs').mkdirSync(SHOTS, { recursive: true });

let page; let pass = 0, fail = 0; const fails = [], notes = [];
function ok(c, n, x) { if (c) pass++; else { fail++; fails.push(n + (x !== undefined ? ' → ' + JSON.stringify(x).slice(0, 400) : '')); } }
async function step(name, fn) { console.log('> ' + name); try { await fn(); } catch (e) { fail++; fails.push('[' + name + '] exceção: ' + e.message.split('\n').slice(0,3).join(' | ')); try { await page.screenshot({ path: SHOTS + 'ERRO-' + name.split(' ')[0] + '.png' }); } catch (_) {} try { await page.keyboard.press('Escape'); } catch (_) {} } }

(async () => {
  const srv = ALVO ? null : await iniciar(PORTA);
  console.log('Testando: ' + BASE);
  const browser = await chromium.launch({ executablePath: CHROME });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Campo_Grande', permissions: ['clipboard-read', 'clipboard-write'] });
  const wa = [];
  await ctx.route(/wa\.me|instagram\.com/, r => { wa.push(r.request().url()); r.fulfill({ body: 'ok' }); });
  page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/fonts\.g/.test(m.text())) errors.push('console: ' + m.text() + (m.location() && m.location().url ? ' [' + m.location().url.slice(0, 120) + ']' : '')); });
  ctx.on('page', p => { if (p !== page) p.close().catch(() => {}); });
  await page.clock.install({ time: new Date('2026-12-14T10:00:00-04:00') });

  const sheet = () => page.locator('#sheetwrap .sheet');
  const toastTxt = async () => (await page.locator('#toast').textContent()).trim();
  const overflow = async (label) => { const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(o <= 0, 'sem rolagem horizontal: ' + label, o); };
  const shot = (n) => page.screenshot({ path: SHOTS + n + '.png', fullPage: true });
  const tab = (t) => page.locator('#tabs button', { hasText: t }).click();
  const submit = () => sheet().locator('button[type=submit]').click();
  const sheetErr = async () => (await sheet().locator('.err').textContent()).trim();

  await page.goto(BASE);

  await step('1 boas-vindas', async () => {
    ok(await sheet().isVisible(), 'abre a tela de boas-vindas no primeiro acesso');
    ok((await sheet().textContent()).includes('Bem-vindo ao Stylus Pro'), 'título boas-vindas');
    await shot('01-boas-vindas');
    await sheet().locator('input[name=shop]').fill('Barbearia do Zé');
    await sheet().locator('input[name=owner]').fill('José Pereira');
    await sheet().getByRole('button', { name: 'Começar' }).click();
    ok(!(await page.locator('#sheetwrap').count()), 'boas-vindas fecha');
    ok((await page.locator('h1').textContent()).trim() === 'Olá, José', 'saudação com primeiro nome', await page.locator('h1').textContent());
    ok((await page.locator('.steps').textContent()).includes('0 de 4'), 'primeiros passos 0 de 4');
    await overflow('painel vazio'); await shot('02-painel-vazio');
  });

  await step('2 pacotes sugeridos', async () => {
    await tab('Pacotes');
    await page.getByRole('button', { name: /Carregar serviços, pacotes e combos sugeridos/ }).click();
    ok((await toastTxt()).includes('Sugestões carregadas'), 'toast sugestões');
    const t = await page.locator('#app').textContent();
    ok(t.includes('Pacote Mensal') && t.includes('Corte + Barba') && t.includes('Pigmentação'), 'pacote, combos e serviços aparecem');
    await overflow('pacotes'); await shot('03-pacotes');
  });

  await step('3 serviço novo e validação', async () => {
    await page.getByRole('button', { name: '＋ Novo serviço' }).click();
    await submit();
    ok((await sheetErr()).includes('nome do serviço'), 'erro serviço sem nome');
    await sheet().locator('input[name=name]').fill('Luzes');
    await sheet().locator('input[name=price]').fill('abc');
    await submit();
    ok((await sheetErr()).includes('preço válido'), 'erro preço inválido');
    await sheet().locator('input[name=price]').fill('80');
    await submit();
    ok((await page.locator('#app').textContent()).includes('Luzes'), 'serviço Luzes criado');
  });

  await step('4 pacote quantidade fixa', async () => {
    await page.getByRole('button', { name: '＋ Novo pacote mensal' }).click();
    await sheet().locator('input[name=name]').fill('Pacote 4 Cortes');
    await sheet().locator('label.pill', { hasText: 'Corte masculino' }).click();
    await sheet().locator('label.pill', { hasText: 'Quantidade fixa' }).click();
    await sheet().locator('input[name=per]').fill('1');
    await submit();
    ok((await sheetErr()).includes('2 a 12'), 'erro 1 corte no mês');
    await sheet().locator('input[name=per]').fill('4');
    const price = await sheet().locator('input[name=price]').inputValue();
    ok(price === '135,00' || /\d+,\d\d/.test(price), 'preço sugerido automático', price);
    const calc = await sheet().locator('#planCalc').textContent();
    ok(calc.includes('4 × R$ 40,00 = R$ 160,00'), 'cálculo avulso no pacote', calc);
    await submit();
    ok((await page.locator('#app').textContent()).includes('Pacote 4 Cortes'), 'pacote fixo criado');
  });

  await step('5 configurações', async () => {
    await tab('Painel');
    await page.getByRole('button', { name: 'Configurações' }).click();
    const f = page.locator('form[data-form=settings]');
    await f.locator('input[name=city]').fill('Anastácio');
    await f.locator('select[name=pixType]').selectOption('phone');
    await f.locator('input[name=pixKey]').fill('9999-9999');
    await f.locator('button[type=submit]').click();
    ok((await f.locator('.err').textContent()).includes('Celular inválido'), 'Pix celular sem DDD rejeitado');
    await f.locator('input[name=pixKey]').fill('(67) 99876-5432');
    await f.locator('input[name=ddd]').fill('6');
    await f.locator('button[type=submit]').click();
    ok((await f.locator('.err').textContent()).includes('DDD'), 'DDD inválido rejeitado');
    await f.locator('input[name=ddd]').fill('67');
    await f.locator('button[type=submit]').click();
    ok((await toastTxt()).includes('Configurações salvas'), 'configurações salvas');
    await overflow('configurações'); await shot('04-config');
    // tema escuro
    await page.locator('form[data-form=settings] select[name=theme]').selectOption('dark');
    await page.locator('form[data-form=settings] button[type=submit]').click();
    ok((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'tema escuro aplica');
    await shot('05-config-escuro');
    await page.locator('form[data-form=settings] select[name=theme]').selectOption('light');
    await page.locator('form[data-form=settings] button[type=submit]').click();
  });

  await step('6 clientes', async () => {
    await tab('Clientes');
    ok((await page.locator('#clist').textContent()).includes('ainda não cadastrou'), 'estado vazio clientes');
    await page.getByRole('button', { name: 'Novo cliente' }).click();
    await submit();
    ok((await sheetErr()).includes('nome'), 'erro cliente sem nome');
    await sheet().locator('input[name=name]').fill('Roberto Silva');
    await sheet().locator('input[name=phone]').fill('123');
    await submit();
    ok((await sheetErr()).includes('WhatsApp inválido'), 'erro whatsapp inválido');
    await sheet().locator('input[name=phone]').fill('(67) 99111-2222');
    await sheet().locator('select[name=kind]').selectOption('m');
    ok(!(await sheet().locator('.kindplan').isHidden()), 'com 2 pacotes mostra qual pacote');
    { const v = await sheet().locator('select[name=plan] option', { hasText: 'Pacote Mensal' }).getAttribute('value'); await sheet().locator('select[name=plan]').selectOption(v); await sheet().locator('select[name=plan]').dispatchEvent('change'); }
    ok((await sheet().locator('#kindInfo').textContent()).includes('vence todo dia 10'), 'info do pacote');
    await submit();
    ok((await toastTxt()).includes('Cliente salvo'), 'cliente com pacote salvo');
    // avulso com último atendimento antigo
    await page.getByRole('button', { name: 'Novo cliente' }).click();
    await sheet().locator('input[name=name]').fill('Seu João');
    await sheet().locator('input[name=phone]').fill('99333-4444');
    await sheet().locator('input[name=lastv]').fill('2026-11-01');
    await submit();
    // sem whatsapp
    await page.getByRole('button', { name: 'Novo cliente' }).click();
    await sheet().locator('input[name=name]').fill('Pedro <b>Teste</b>');
    await sheet().locator('input[name=lastv]').fill('2027-01-10');
    await submit();
    ok((await sheetErr()).includes('ainda não chegou'), 'último atendimento futuro rejeitado');
    await sheet().locator('input[name=lastv]').fill('');
    await submit();
    const list = await page.locator('#clist').innerHTML();
    ok(list.includes('Pedro &lt;b&gt;Teste&lt;/b&gt;'), 'nome com HTML é escapado (sem injeção)');
    ok((await page.locator('#clist .row').count()) === 3, '3 clientes na lista');
    await page.locator('#q').fill('joao');
    ok((await page.locator('#clist .row').count()) === 1, 'busca sem acento acha Seu João');
    await page.locator('#q').fill('');
    await page.locator('.chips button', { hasText: 'Hora de voltar' }).click();
    ok((await page.locator('#clist').textContent()).includes('Seu João'), 'filtro hora de voltar');
    await page.locator('.chips button', { hasText: 'Com pacote' }).click();
    ok((await page.locator('#clist .row').count()) === 1 && (await page.locator('#clist').textContent()).includes('Roberto'), 'filtro com pacote');
    await page.locator('.chips button', { hasText: 'Vencidos' }).click();
    ok((await page.locator('#clist .row').count()) === 0, 'nenhum vencido (vence dia 10/01? não: dez já venceu?)', await page.locator('#clist').textContent());
    await page.locator('.chips button', { hasText: 'Todos' }).click();
    await overflow('clientes'); await shot('06-clientes');
  });

  await step('7 ficha do cliente com pacote', async () => {
    await page.locator('#clist .rowbtn', { hasText: 'Roberto' }).click();
    const t = await page.locator('#app').textContent();
    ok(t.includes('Pacote Mensal') && t.includes('(67) 99111-2222'), 'ficha mostra pacote e telefone');
    ok(t.includes('R$ 160,00'), 'mensalidade do mês lançada', t.slice(0, 600));
    await page.getByRole('button', { name: 'Atendido hoje' }).click();
    ok((await toastTxt()).includes('Atendimento 1 do mês'), 'toast atendimento pacote', await toastTxt());
    await page.getByRole('button', { name: 'Atendido hoje' }).click();
    ok((await page.locator('#app').textContent()).includes('1 atendimento'), 'mesmo dia não conta 2 vezes');
    // outra data
    await page.getByRole('button', { name: 'Outra data' }).click();
    await sheet().locator('input[name=date]').fill('2026-12-20');
    await submit();
    ok((await sheetErr()).includes('ainda não chegou'), 'data futura no registro rejeitada');
    await sheet().locator('input[name=date]').fill('2026-12-07');
    await submit();
    ok((await page.locator('#app').textContent()).includes('2 atendimentos'), '2 atendimentos no mês');
    await shot('07-ficha');
    // cobrar
    await page.locator('.actions button', { hasText: 'Cobrar' }).click();
    const msg = await sheet().locator('textarea[name=msg]').inputValue();
    ok(msg.includes('R$ 160,00') && msg.includes('Pix (copia e cola)') && msg.includes('000201'), 'cobrança com Pix copia e cola', msg);
    const href = await sheet().locator('#waBtn').getAttribute('href');
    ok(href.startsWith('https://wa.me/5567991112222?text='), 'link do WhatsApp da cobrança', href.slice(0, 60));
    await sheet().locator('label.pill', { hasText: 'Firme' }).click();
    ok((await sheet().locator('textarea[name=msg]').inputValue()).includes('Peço que regularize'), 'tom firme troca o texto');
    await sheet().locator('input[name=pix]').uncheck();
    ok(!(await sheet().locator('textarea[name=msg]').inputValue()).includes('000201'), 'desmarcar Pix tira o código');
    await sheet().locator('button', { hasText: 'Copiar Pix' }).click();
    await page.waitForTimeout(200);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    ok(clip.startsWith('000201') && clip.includes('BR.GOV.BCB.PIX'), 'Copiar Pix copia o código', clip.slice(0, 40));
    await shot('08-cobrar');
    await sheet().locator('#waBtn').click();
    await page.waitForTimeout(300);
    ok(wa.some(u => u.includes('5567991112222')), 'abrir WhatsApp da cobrança');
    await page.keyboard.press('Escape');
    ok((await page.locator('#app').textContent()).includes('última cobrança 14/12'), 'registra data da última cobrança');
    // receber
    await page.locator('.actions button', { hasText: 'Receber' }).click();
    await sheet().locator('input[name=amount]').fill('200');
    await submit();
    ok((await sheetErr()).includes('maior que o saldo'), 'pagamento maior que saldo rejeitado');
    await sheet().locator('button', { hasText: 'Metade' }).click();
    ok((await sheet().locator('input[name=amount]').inputValue()) === '80,00', 'botão Metade');
    await submit();
    ok((await toastTxt()).includes('Recebido R$ 80,00'), 'pagamento parcial');
    await page.locator('.actions button', { hasText: 'Receber' }).click();
    await submit();
    ok((await toastTxt()).includes('Quitado'), 'quitação total');
    ok((await page.locator('#app').textContent()).includes('Em dia'), 'status Em dia');
    ok((await page.locator('.hist .row').first().textContent()).includes('Pagamento'), 'histórico: pagamento mais recente aparece no topo', await page.locator('.hist .row').first().textContent());
    // desfazer lançamento
    await page.locator('.hist .row', { hasText: 'Pagamento' }).first().locator('button[aria-label="Desfazer lançamento"]').click();
    await sheet().getByRole('button', { name: 'Desfazer' }).click();
    ok((await toastTxt()).includes('Lançamento desfeito'), 'desfazer pagamento');
    await overflow('ficha cliente');
  });

  await step('8 trocar e cancelar pacote', async () => {
    await page.getByRole('button', { name: 'Trocar pacote' }).click();
    ok((await sheet().textContent()).includes('já foi lançada'), 'troca vale a partir do mês seguinte');
    await sheet().locator('label.opt', { hasText: 'Pacote 4 Cortes' }).click();
    await submit();
    ok((await toastTxt()).includes('Pacote trocado'), 'pacote trocado');
    await page.getByRole('button', { name: 'Cancelar pacote' }).click();
    await sheet().getByRole('button', { name: 'Cancelar pacote' }).click();
    ok((await page.locator('#app').textContent()).includes('Cliente avulso'), 'pacote cancelado vira avulso');
    ok((await page.locator('#app').textContent()).includes('R$ 80,00'), 'saldo em aberto continua após cancelar');
  });

  await step('9 horário de trabalho', async () => {
    await tab('Agenda');
    ok((await page.locator('#app').textContent()).includes('Configure seu horário'), 'aviso configurar agenda');
    await page.getByRole('button', { name: 'Horário de trabalho', exact: true }).click();
    await submit();
    ok((await sheetErr()).includes('WhatsApp'), 'agenda exige WhatsApp');
    await sheet().locator('input[name=agWa]').fill('(67) 99876-5432');
    await sheet().locator('input[name=agStart]').fill('19:00');
    await sheet().locator('input[name=agEnd]').fill('08:00');
    await submit();
    ok((await sheetErr()).includes('depois do de abrir'), 'fechar antes de abrir rejeitado');
    await sheet().locator('input[name=agStart]').fill('08:00');
    await sheet().locator('input[name=agEnd]').fill('19:00');
    await sheet().locator('input[name=agLunch1]').fill('12:00');
    await submit();
    ok((await sheetErr()).includes('almoço'), 'almoço só com um lado rejeitado');
    await sheet().locator('input[name=agLunch2]').fill('13:00');
    await sheet().locator('input[name=appUrl]').fill('ftp://x');
    await submit();
    ok((await sheetErr()).includes('https://'), 'link público inválido rejeitado');
    await sheet().locator('input[name=appUrl]').fill('');
    await submit();
    ok((await toastTxt()).includes('Horário de trabalho salvo'), 'horário salvo');
    await overflow('agenda'); await shot('09-agenda');
  });

  await step('10 marcar horário', async () => {
    await page.locator('.cal-d[data-d="2026-12-15"]').click();
    const slots = await page.locator('.slots .slot').allTextContents();
    ok(slots.includes('08:00') && !slots.includes('12:00') && !slots.includes('12:40'), 'slots de terça sem almoço', slots);
    await page.locator('.slot', { hasText: '09:20' }).click();
    await sheet().locator('select[name=client]').selectOption({ label: 'Seu João' });
    await submit();
    ok((await sheet().textContent()).includes('Horário marcado'), 'confirmação de horário');
    ok((await sheet().locator('textarea').inputValue()).includes('Terça, 15 de dezembro às 09:20'), 'texto de confirmação', await sheet().locator('textarea').inputValue());
    await page.keyboard.press('Escape');
    ok(!(await page.locator('.slots .slot').allTextContents()).includes('09:20'), 'slot ocupado some');
    // conflito
    await page.getByRole('button', { name: 'Outro horário' }).click();
    await sheet().locator('select[name=client]').selectOption({ label: 'Roberto Silva' });
    await sheet().locator('input[name=time]').fill('09:30');
    ok((await sheet().locator('#apptWarn').textContent()).includes('já tem Seu João'), 'aviso de conflito ao digitar');
    await submit();
    ok((await sheetErr()).includes('de novo'), 'pede confirmação no conflito');
    await submit();
    ok((await sheet().textContent()).includes('Horário marcado'), 'marca mesmo assim no 2º toque');
    await page.keyboard.press('Escape');
    // novo cliente pela agenda
    await page.getByRole('button', { name: 'Outro horário' }).click();
    await sheet().locator('select[name=client]').selectOption('__new');
    ok(!(await sheet().locator('.newc').isHidden()), 'campos de novo cliente aparecem');
    await sheet().locator('input[name=time]').fill('15:00');
    await submit();
    ok((await sheetErr()).includes('nome do novo cliente'), 'novo cliente exige nome');
    await sheet().locator('input[name=nname]').fill('Lucas');
    await submit();
    await page.keyboard.press('Escape');
    ok((await page.locator('#app .appt').count()) === 3, '3 horários no dia 15');
    // folga
    await page.locator('.cal-d[data-d="2026-12-16"]').click();
    await page.getByRole('button', { name: 'Marcar folga' }).click();
    ok((await page.locator('#app').textContent()).includes('Dia de folga'), 'folga marcada');
    await page.getByRole('button', { name: 'Abrir este dia' }).click();
    ok(!(await page.locator('#app').textContent()).includes('Dia de folga'), 'folga desfeita');
    // domingo
    await page.locator('.cal-d[data-d="2026-12-20"]').click();
    ok((await page.locator('#app').textContent()).includes('não atende neste dia'), 'domingo sem atendimento');
    // navegação de mês
    await page.getByRole('button', { name: 'Próximo mês' }).click();
    ok((await page.locator('.calnav b').textContent()).includes('Janeiro 2027'), 'próximo mês vira o ano');
    await page.getByRole('button', { name: 'Mês anterior' }).click();
    await page.locator('.cal-d[data-d="2026-12-15"]').click();
    // cancelar
    await page.locator('button[aria-label^="Cancelar horário de Lucas"]').click();
    await sheet().getByRole('button', { name: 'Cancelar horário' }).click();
    ok((await page.locator('#app .appt').count()) === 2, 'cancelamento libera horário');
    await shot('10-agenda-dia');
  });

  await step('11 atendimento hoje pelo FAB', async () => {
    await tab('Painel');
    await page.locator('#fab').click();
    await sheet().locator('select[name=client]').selectOption({ label: 'Seu João' });
    ok((await sheet().locator('#attInfo').textContent()).includes('avulso'), 'info avulso');
    await sheet().locator('input[name=date]').fill('2026-12-18');
    await sheet().locator('input[name=date]').dispatchEvent('change');
    ok((await sheet().locator('#attGo').textContent()).includes('Agendar para 18/12'), 'data futura vira agendamento');
    await sheet().locator('input[name=date]').fill('2026-12-14');
    await sheet().locator('input[name=date]').dispatchEvent('change');
    await submit();
    ok((await toastTxt()).includes('Atendimento registrado'), 'atendimento pelo FAB');
    await overflow('painel'); await shot('11-painel');
  });

  await step('12 enviar horários e página do cliente', async () => {
    await tab('Agenda');
    await page.getByRole('button', { name: 'Enviar horários' }).first().click();
    ok((await sheet().textContent()).includes('horários livres'), 'contagem de horários livres');
    const msg = await sheet().locator('textarea[name=msg]').inputValue();
    ok(msg.includes('#agendar=2~'), 'mensagem tem link de agendamento');
    await sheet().locator('select[name=to]').selectOption({ label: 'Roberto Silva' });
    const href = await sheet().locator('#shWa').getAttribute('href');
    ok(href.includes('5567991112222') && decodeURIComponent(href).includes('Olá, Roberto!'), 'link troca {nome}', decodeURIComponent(href).slice(0, 80));
    await sheet().locator('.chip', { hasText: '30 dias' }).click();
    ok((await sheet().locator('.chip.on').textContent()).includes('30'), 'período 30 dias');
    await shot('12-enviar-horarios');
    ok((await sheet().textContent()).includes('toque em “Colar pedido”'), 'janela de envio explica como marcar o pedido');
    await sheet().getByRole('button', { name: 'Ver como o cliente vê' }).click();
    await page.waitForTimeout(200);
    ok((await page.locator('#app').textContent()).includes('Agendamento') && (await page.locator('#tabs').isHidden()), 'página do cliente sem menu');
    await overflow('página do cliente'); await shot('13-cliente-agenda');
    await page.locator('.cal-d.avail').first().click();
    await page.locator('.slots .slot').first().click();
    const go = page.locator('#bkGo');
    ok(!(await page.locator('#bkName').count()), 'página do cliente não pede nome');
    ok((await go.getAttribute('aria-disabled')) !== 'true' && !(await go.getAttribute('class')).includes('dis'), 'botão de confirmar já liberado');
    const bh = await go.getAttribute('href');
    ok(bh.startsWith('https://wa.me/5567998765432?text='), 'pedido vai para o WhatsApp do barbeiro', bh.slice(0, 60));
    const pedido = decodeURIComponent(bh.split('?text=')[1]);
    const mp = /^Olá! Quero agendar um horário:\n(\S+), (\d{1,2}) de (\S+) às (\d\d:\d\d)$/.exec(pedido);
    ok(!!mp, 'mensagem tem só o dia e o horário', pedido);
    ok(!/#marcar|toque aqui|https?:/.test(pedido) && !/[\u{1F300}-\u{1FAFF}]/u.test(pedido), 'mensagem sem link, nome ou emoji', pedido);
    await shot('14-cliente-escolheu');
    // barbeiro copia a mensagem e usa "Colar pedido"
    await page.getByRole('button', { name: /Voltar ao app/ }).click();
    await tab('Agenda');
    await page.getByRole('button', { name: 'Colar pedido' }).click();
    await sheet().locator('textarea[name=txt]').fill(pedido);
    await submit();
    await page.waitForTimeout(200);
    const MES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
    const esperado = '2026-' + String(MES.indexOf(mp[3]) + 1).padStart(2, '0') + '-' + mp[2].padStart(2, '0');
    ok((await sheet().locator('input[name=date]').inputValue()) === esperado && (await sheet().locator('input[name=time]').inputValue()) === mp[4], 'pedido colado traz dia e horário certos', { esperado, hora: mp[4] });
    await sheet().locator('select[name=client]').selectOption('__new');
    await sheet().locator('input[name=nname]').fill('João Pedro');
    await submit();
    ok((await sheet().textContent()).includes('Horário marcado'), 'pedido do cliente marcado');
    await page.keyboard.press('Escape');
    // links antigos com #marcar continuam funcionando
    await page.goto(BASE + '#marcar=20261216-1400-Jo%C3%A3o%20Pedro');
    await page.waitForTimeout(300);
    ok((await sheet().textContent()).includes('João Pedro') && (await sheet().textContent()).includes('pediu'), 'link #marcar antigo ainda abre o pedido');
    await page.keyboard.press('Escape');
    ok(!page.url().includes('#marcar'), 'hash #marcar limpo da URL');
  });

  await step('13 colar pedido', async () => {
    await page.getByRole('button', { name: 'Colar pedido' }).click();
    await sheet().locator('textarea[name=txt]').fill('oi tudo bem?');
    await submit();
    ok((await sheetErr()).includes('Não achei'), 'pedido sem data rejeitado');
    await sheet().locator('textarea[name=txt]').fill('Oi, aqui é o Roberto. Pode ser 17/12 às 16h?');
    await submit();
    ok((await sheet().locator('input[name=date]').inputValue()) === '2026-12-17' && (await sheet().locator('input[name=time]').inputValue()) === '16:00', 'pedido colado lido');
    await page.keyboard.press('Escape');
  });

  await step('14 link inválido e esgotado', async () => {
    await page.goto(BASE + '#agendar=lixo');
    ok((await page.locator('#app').textContent()).includes('Link inválido'), 'link inválido tratado');
    await page.goto(BASE + '#agendar=2~5567999990000~dc~14~20200101~1~QQ');
    ok((await page.locator('#app').textContent()).includes('Horários esgotados'), 'link vencido tratado');
    // tentativa de injeção pelo link
    await page.goto(BASE + '#agendar=2~"><img src=x onerror=window.__x=1>~dc~14~20261215~zz~PHNjcmlwdD54PC9zY3JpcHQ-');
    await page.waitForTimeout(200);
    ok(!(await page.evaluate(() => window.__x)), 'link adulterado não executa código');
    await page.goto(BASE + '#marcar=20270231-1000-Ana');
    await page.waitForTimeout(500);
    ok((await page.locator('#toast').textContent()).includes('data inválida'), 'link #marcar com data inexistente avisa', await page.locator('#toast').textContent());
    ok(!(await page.locator('#sheetwrap').count()), 'link #marcar inválido não abre pedido');
    await page.goto(BASE);
  });

  await step('15 combos', async () => {
    await tab('Pacotes');
    await page.getByRole('button', { name: '＋ Novo combo' }).click();
    await sheet().locator('input[name=name]').fill('Combo Natal');
    await sheet().locator('label.pill', { hasText: 'Corte masculino' }).click();
    await sheet().locator('label.pill', { hasText: 'Sobrancelha' }).click();
    ok((await sheet().locator('input[name=price]').inputValue()) === '50,00', 'preço do combo sugerido 10% off', await sheet().locator('input[name=price]').inputValue());
    await sheet().locator('input[name=until]').fill('2026-12-01');
    await submit();
    ok((await sheetErr()).includes('validade já passou'), 'validade passada rejeitada');
    await sheet().locator('input[name=until]').fill('2026-12-24');
    await submit();
    ok((await page.locator('#app').textContent()).includes('Combo Natal'), 'combo criado');
    await page.locator('article', { hasText: 'Combo Natal' }).getByRole('button', { name: 'Enviar' }).click();
    ok((await sheet().locator('textarea[name=msg]').inputValue()).includes('De ~R$ 55,00~ por *R$ 50,00*'), 'texto do combo de/por');
    await sheet().locator('.chip', { hasText: 'Todos' }).click();
    const n = await sheet().locator('#csList a.go').count();
    const nWa = await page.evaluate(() => JSON.parse(localStorage.caderninho_v1).clients.filter(c => /\d{8}/.test(String(c.phone).replace(/\D/g,''))).length); ok(n === nWa && n >= 2, 'lista de envio = clientes com WhatsApp', [n, nWa]);
    await sheet().locator('#csList a.go').first().click();
    await page.waitForTimeout(500);
    ok((await sheet().textContent()).includes('✓ enviado'), 'marca enviado');
    await page.keyboard.press('Escape');
    ok((await page.locator('#app').textContent()).includes('Enviado para 1 cliente'), 'contador de enviados no card');
    await page.locator('article', { hasText: 'Combo Natal' }).getByRole('button', { name: 'Editar combo' }).click();
    await sheet().getByRole('button', { name: 'Excluir combo' }).click();
    await sheet().getByRole('button', { name: 'Excluir' }).click();
    ok(!(await page.locator('#app').textContent()).includes('Combo Natal'), 'combo excluído');
    // excluir serviço que está em pacote
    await page.locator('.list .row', { hasText: 'Corte masculino' }).click();
    await sheet().getByRole('button', { name: 'Excluir serviço' }).click();
    ok((await toastTxt()).includes('Tire do pacote'), 'protege serviço usado em pacote');
    await page.keyboard.press('Escape');
  });

  await step('16 posts: todos os tipos', async () => {
    await tab('Posts');
    await overflow('posts'); await shot('15-posts');
    const types = ['pacote', 'combo', 'servico', 'tabela', 'agenda', 'antesdepois', 'foto', 'depoimento', 'dica', 'indique', 'data', 'aviso'];
    for (const ty of types) {
      await tab('Posts');
      await page.locator(`.tcard[data-id="${ty}"]`).click();
      await page.waitForTimeout(250);
      const info = await page.evaluate(() => { const c = document.querySelector('#pc'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let nz = 0; for (let i = 0; i < d.length; i += 4000) if (d[i] + d[i + 1] + d[i + 2] > 30) nz++; return { w: c.width, h: c.height, nz }; });
      ok(info.w === 1080 && info.nz > 10, 'arte desenhada: ' + ty, info);
      const cap = await page.locator('textarea[data-pf=cap]').inputValue();
      ok(cap.length > 40 && !/undefined|NaN/.test(cap), 'legenda ok: ' + ty);
      await overflow('post ' + ty);
      if (ty === 'pacote' || ty === 'tabela' || ty === 'antesdepois') await shot('16-post-' + ty);
    }
    // botão "Outra arte": troca só a arte; "Outra versão" troca legenda e arte
    const marca = () => page.evaluate(() => { const c = document.querySelector('#pc'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0, nz = 0; for (let i = 0; i < d.length; i += 4 * 97) { s = (s * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) % 1000000007; if (d[i] + d[i + 1] + d[i + 2] > 30) nz++; } return { s, nz }; });
    await tab('Posts');
    await page.locator('.tcard[data-id="pacote"]').click();
    await page.waitForTimeout(300);
    const artNome = async () => (await page.locator('#artName').textContent()).replace('·', '').trim();
    const LAYS = { 'Clássica': 'centro', 'Elegante': 'centro', 'Ondas': 'lateral', 'Diagonal': 'cartaz', 'Pontilhada': 'lateral', 'Raios de sol': 'centro', 'Faixas': 'cartaz', 'Losangos': 'lateral' };
    ok((await artNome()) === 'Clássica', 'arte começa na Clássica', await artNome());
    const capArte = await page.locator('textarea[data-pf=cap]').inputValue();
    const vistos = new Set([(await marca()).s]), nomesArte = [await artNome()];
    for (let i = 0; i < 7; i++) {
      await page.getByRole('button', { name: /Outra arte/ }).click();
      await page.waitForTimeout(200);
      const nm = await artNome(), mk = await marca();
      nomesArte.push(nm); vistos.add(mk.s);
      ok(mk.nz > 10, 'arte desenhada: ' + nm, mk);
      ok((await page.locator(`input[data-pf=layout][value="${LAYS[nm]}"]`).isChecked()), 'modelo acompanha a arte: ' + nm, LAYS[nm]);
    }
    ok(new Set(nomesArte).size === 8 && vistos.size === 8, '8 artes diferentes', { nomesArte, distintas: vistos.size });
    ok((await page.locator('textarea[data-pf=cap]').inputValue()) === capArte, '"Outra arte" não muda a legenda');
    ok((await toastTxt()).includes('Arte 8 de 8'), 'aviso mostra qual arte', await toastTxt());
    await page.getByRole('button', { name: /Outra arte/ }).click();
    await page.waitForTimeout(150);
    ok((await artNome()) === 'Clássica', 'depois da 8ª volta para a primeira');
    const mk0 = await marca();
    await page.getByRole('button', { name: 'Outra versão' }).click();
    await page.waitForTimeout(200);
    ok((await page.locator('textarea[data-pf=cap]').inputValue()) !== capArte && (await artNome()) === 'Elegante' && (await marca()).s !== mk0.s, '"Outra versão" troca legenda e arte');
    // a arte escolhida vale para o próximo post; todos os tipos desenham em todas as artes
    await tab('Posts');
    await page.locator('.tcard[data-id="combo"]').click();
    await page.waitForTimeout(250);
    ok((await artNome()) === 'Elegante', 'próximo post abre com a última arte usada', await artNome());
    const ruinsArte = [];
    for (const ty of types) {
      await tab('Posts');
      await page.locator(`.tcard[data-id="${ty}"]`).click();
      await page.waitForTimeout(150);
      for (let i = 0; i < 8; i++) {
        const mk = await marca();
        if (mk.nz <= 10) ruinsArte.push(ty + '/' + (await artNome()));
        await page.getByRole('button', { name: /Outra arte/ }).click();
        await page.waitForTimeout(60);
      }
    }
    ok(ruinsArte.length === 0, 'as 8 artes desenham nos 12 tipos de post', ruinsArte);
    // formatos e estilo
    await page.locator('label.pill', { hasText: 'Story 9:16' }).click(); await page.waitForTimeout(300);
    ok((await page.evaluate(() => document.querySelector('#pc').height)) === 1920, 'formato story');
    await page.locator('label.pill', { hasText: 'Quadrado' }).click(); await page.waitForTimeout(300);
    ok((await page.evaluate(() => document.querySelector('#pc').height)) === 1080, 'formato quadrado');
    await page.locator('label.pill', { hasText: 'Neon' }).click();
    await page.locator('label.pill', { hasText: 'Cartaz' }).click();
    // texto muito longo
    await page.locator('input[data-pf=title]').fill('Um título enorme para ver se a arte quebra quando o barbeiro escreve demais aqui');
    await page.locator('textarea[data-pf=body]').fill('Linha 1 bem comprida com muito texto mesmo para testar o encaixe\nLinha 2\nLinha 3\nLinha 4\nLinha 5\nLinha 6\nLinha 7\nLinha 8\nLinha 9');
    await page.waitForTimeout(200);
    await shot('17-post-texto-longo');
    // foto
    await page.locator('input[data-pf=photo]').setInputFiles({ name: 'f.png', mimeType: 'image/png', buffer: require('fs').readFileSync(path.join(ROOT, 'icon-512.png')) });
    await page.waitForTimeout(300);
    ok((await toastTxt()).includes('Foto adicionada'), 'foto de fundo');
    const before = await page.locator('textarea[data-pf=cap]').inputValue();
    await page.getByRole('button', { name: 'Outra versão' }).click();
    ok((await page.locator('textarea[data-pf=cap]').inputValue()) !== before, 'outra versão da legenda');
    await page.getByRole('button', { name: 'Copiar legenda' }).click();
    await page.waitForTimeout(150);
    ok((await page.evaluate(() => navigator.clipboard.readText())).includes('#barbearia'), 'legenda copiada');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 4000 }).catch(() => null), page.getByRole('button', { name: 'Baixar imagem' }).click()]);
    ok(dl && /post-aviso-2026-12-14\.png/.test(dl.suggestedFilename()), 'download da arte', dl && dl.suggestedFilename());
    await page.getByRole('button', { name: 'Enviar aos clientes' }).click();
    ok((await sheet().locator('#waList a.go').count()) >= 2, 'ação do dia lista clientes');
    await page.keyboard.press('Escape');
  });

  await step('17 perfil instagram e logo', async () => {
    await tab('Posts');
    await page.locator('input[name=ig]').fill('@barbearia.do_ze!!');
    await page.locator('form[data-form=igprofile] button[type=submit]').click();
    ok((await page.locator('input[name=ig]').inputValue()) === 'barbearia.do_ze', 'arroba limpo');
    await page.locator('input[data-pf=logo]').setInputFiles({ name: 'l.png', mimeType: 'image/png', buffer: require('fs').readFileSync(path.join(ROOT, 'icon-192.png')) });
    await page.waitForTimeout(400);
    ok(await page.locator('img.thumb').isVisible(), 'logo salvo e exibido');
    await page.getByRole('button', { name: 'Remover logo' }).click();
    ok(!(await page.locator('img.thumb').count()), 'logo removido');
  });

  let nReal = 0;
  await step('18 persistência e backup', async () => {
    await page.reload();
    await page.waitForTimeout(200);
    ok((await page.locator('h1').textContent()).includes('José'), 'dados persistem após recarregar');
    ok(!(await page.locator('#sheetwrap').count()), 'boas-vindas não reaparece');
    await page.getByRole('button', { name: 'Configurações' }).click();
    await page.locator('details.adv summary').click();
    await page.getByRole('button', { name: 'Copiar cópia como texto' }).click();
    await page.waitForTimeout(150);
    const bk = await page.evaluate(() => navigator.clipboard.readText());
    nReal = await page.evaluate(() => JSON.parse(localStorage.caderninho_v1).clients.length); ok(JSON.parse(bk).clients.length === nReal && nReal >= 4, 'backup tem todos os clientes', [JSON.parse(bk).clients.length, nReal]);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 4000 }).catch(() => null), page.getByRole('button', { name: 'Salvar cópia' }).click()]);
    ok(!!dl, 'salvar cópia em arquivo');
    await page.waitForTimeout(200);
    if (!(await page.locator('#restore').isVisible())) await page.locator('details.adv summary').click();
    await page.locator('#restore').fill('{"lixo":1}');
    await page.getByRole('button', { name: 'Restaurar texto colado' }).click();
    ok((await toastTxt()).includes('não é uma cópia'), 'cópia inválida rejeitada');
    await page.getByRole('button', { name: 'Apagar todos os dados' }).click();
    await sheet().getByRole('button', { name: 'Apagar tudo' }).click();
    ok((await page.locator('h1').textContent()).trim() === 'Olá', 'dados apagados');
    await page.getByRole('button', { name: 'Configurações' }).click();
    await page.locator('details.adv summary').click();
    await page.locator('#restore').fill(bk);
    await page.getByRole('button', { name: 'Restaurar texto colado' }).click();
    await sheet().getByRole('button', { name: 'Restaurar' }).click();
    ok((await toastTxt()).includes('Cópia restaurada'), 'cópia restaurada');
    ok((await page.locator('h1').textContent()).includes('José'), 'restauração recupera dados');
  });

  await step('19 dados de exemplo', async () => {
    await page.getByRole('button', { name: 'Configurações' }).click();
    await page.getByRole('button', { name: 'Carregar clientes de exemplo' }).click();
    const t = await page.locator('#app').textContent();
    ok(t.includes('Cobrar agora') && t.includes('Hora de voltar') && t.includes('Hoje na agenda'), 'painel completo com exemplos');
    await overflow('painel com exemplos'); await shot('18-painel-exemplos');
    await tab('Clientes');
    ok((await page.locator('#clist .row').count()) === nReal + 7, 'reais + 7 exemplos', await page.locator('#clist .row').count());
    await tab('Painel');
    await page.getByRole('button', { name: 'Configurações' }).click();
    await page.getByRole('button', { name: 'Remover exemplos' }).click();
    await tab('Clientes');
    ok((await page.locator('#clist .row').count()) === nReal, 'exemplos removidos, dados reais mantidos', await page.locator('#clist .row').count());
  });

  await step('20 acessibilidade básica', async () => {
    for (const v of ['Painel', 'Agenda', 'Clientes', 'Pacotes', 'Posts']) {
      await tab(v);
      const r = await page.evaluate(() => {
        const noName = [...document.querySelectorAll('button,a,input,select,textarea')].filter(e => e.offsetParent && !(e.getAttribute('aria-label') || e.textContent.trim() || e.labels && e.labels.length || e.placeholder || e.title)).map(e => e.outerHTML.slice(0, 80));
        const small = [...document.querySelectorAll('#app button, #app a, #tabs button')].filter(e => { const b = e.getBoundingClientRect(); return e.offsetParent && b.width && (b.height < 32 || b.width < 32); }).map(e => (e.getAttribute('aria-label') || e.textContent.trim()).slice(0, 25) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height));
        return { noName, small };
      });
      ok(r.noName.length === 0, 'todos os controles têm nome: ' + v, r.noName);
      if (r.small.length) notes.push('Alvos de toque < 32px em ' + v + ': ' + [...new Set(r.small)].slice(0, 6).join(' | '));
    }
  });

  ok(errors.length === 0, 'nenhum erro de JavaScript em todo o uso', errors);
  console.log(`\nE2E: ${pass} ok, ${fail} falhas`);
  fails.forEach(f => console.log('  ✗ ' + f));
  notes.forEach(n => console.log('  • ' + n));
  await browser.close();
  if (srv) srv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
