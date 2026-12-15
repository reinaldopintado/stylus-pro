# Testes do Stylus Pro

Testes automáticos que abrem o app no Google Chrome, como se fosse um celular, e conferem se tudo funciona.

- `unit.js`: regras de negócio (Pix, valores, mensalidades, agenda, link de horários, legendas).
- `e2e.js`: uso completo do app, do primeiro acesso até o backup. Salva capturas de tela em `capturas/`.
- `copia.js`: cópia de segurança: arquivo, planilha do Excel, trazer os dados de volta e cópia automática no Google Drive (o Google é simulado, sem conta real). Precisa do Python com `openpyxl` para conferir a planilha.
- `entrega.js`: checagens antes de entregar ao cliente: se o app pode ser instalado, ícones, telas de vários tamanhos (celular pequeno até computador), uso sem internet e peso da página.
- `computador.js`: versão para computador: menu lateral, telas em colunas, janelas no centro, uso com mouse e teclado. Também confere que o celular continua com a barra de baixo.
- `sincronia.js`: celular e computador usados juntos com a mesma conta Google (simulada em `drive-falso.js`): mudanças ao mesmo tempo, sem internet, login vencido, horário repetido e junção de dois aparelhos que já tinham dados.
- `link.js`: link com o nome da barbearia (`/barbearia-do-ze`): criação no primeiro acesso e em Configurações, uso nas mensagens, página de quem recebe o link e abertura sem internet.
- `ativacao.js`: teste grátis de 7 dias, código de ativação, código de outro número, cancelado ou falso, e o que fica liberado sem código. Usa uma chave criada na hora; o gerador de verdade não fica neste repositório.

A data dos testes fica fixa em 14/12/2026, para o resultado ser sempre o mesmo.

## Como rodar

Precisa do Node.js e do Google Chrome instalados. Dentro desta pasta:

```
npm install
npm test
```

Para testar o site já publicado, em vez da cópia local:

```
set URL=https://stylus-pro-app.github.io/
npm test
```

No final aparece o total, por exemplo `UNIT: 98 ok, 0 falhas`. Se algo falhar, a linha com ✗ diz o que foi.

- Chrome em outro lugar: defina `CHROME_PATH` com o caminho do `chrome.exe`.
- Porta 8765 ocupada: defina `PORTA` com outro número.

## Atenção ao publicar

Esta pasta é só para testes. A publicação no GitHub Pages já envia apenas os arquivos do app, sem a pasta `testes/`.
