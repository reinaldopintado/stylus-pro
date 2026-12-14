# Testes do Stylus Pro

Testes automáticos que abrem o app no Google Chrome, como se fosse um celular, e conferem se tudo funciona.

- `unit.js`: regras de negócio (Pix, valores, mensalidades, agenda, link de horários, legendas).
- `e2e.js`: uso completo do app, do primeiro acesso até o backup. Salva capturas de tela em `capturas/`.

A data dos testes fica fixa em 14/12/2026, para o resultado ser sempre o mesmo.

## Como rodar

Precisa do Node.js e do Google Chrome instalados. Dentro desta pasta:

```
npm install
npm test
```

No final aparece o total, por exemplo `UNIT: 98 ok, 0 falhas`. Se algo falhar, a linha com ✗ diz o que foi.

- Chrome em outro lugar: defina `CHROME_PATH` com o caminho do `chrome.exe`.
- Porta 8765 ocupada: defina `PORTA` com outro número.

## Atenção ao publicar

Esta pasta é só para testes. Não envie `testes/` para o servidor onde o app fica publicado.
