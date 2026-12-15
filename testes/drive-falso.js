// Google simulado (login e Drive) usado pelos testes de cópia e de sincronização: nada sai do computador.
// Google Drive falso, guardado na memória do teste
function driveFalso() {
  const D = { files: {}, seq: 0, rev: 0, log: [] };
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
      D.files[id] = Object.assign({ id, modifiedTime: now(), headRevisionId: 'r' + (++D.rev), content: Buffer.from(corpo(parts[1]), 'latin1') }, meta);
      return json({ id, headRevisionId: D.files[id].headRevisionId });
    }
    let mm = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
    if (mm && m === 'PATCH') {
      const f = D.files[mm[1]]; if (!f) return json({ error: 'not found' }, 404);
      const corpo = req.postDataBuffer(); if (D.antesDeGravar) await D.antesDeGravar(f);
      f.content = corpo; f.modifiedTime = now(); f.headRevisionId = 'r' + (++D.rev); return json({ id: f.id, headRevisionId: f.headRevisionId });
    }
    mm = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
    if (mm && m === 'GET' && u.searchParams.get('alt') === 'media') {
      const f = D.files[mm[1]]; if (!f) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: f.content });
    }
    if (mm && m === 'GET') {
      const f = D.files[mm[1]]; if (!f) return json({ error: 'not found' }, 404);
      return json({ id: f.id, modifiedTime: f.modifiedTime, headRevisionId: f.headRevisionId, trashed: !!f.trashed });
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

module.exports = { driveFalso, loginFalso };
