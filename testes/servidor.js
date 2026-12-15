// Servidor local simples para os testes: serve a pasta do app (um nível acima) em http://127.0.0.1:<porta>/
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

function iniciar(porta) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      const arq = path.resolve(ROOT, '.' + p);
      if (!arq.startsWith(ROOT) || arq.startsWith(__dirname)) { res.writeHead(404); return res.end(); }
      fs.readFile(arq, (err, buf) => {
        if (err) {
          // como no GitHub Pages: endereço que não existe mostra o 404.html, que é uma cópia do app
          res.writeHead(404, { 'Content-Type': TYPES['.html'] });
          return res.end(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace('<html ', '<html data-rota="nome" '));
        }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(arq)] || 'application/octet-stream' });
        res.end(buf);
      });
    });
    srv.once('error', reject);
    srv.listen(porta, '127.0.0.1', () => resolve(srv));
  });
}

module.exports = { iniciar, ROOT };
