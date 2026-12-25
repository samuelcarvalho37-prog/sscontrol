# Ponte BOB–Codex — protocolo do transporte (branch órfã `ponte`)

Decisão do nmcs (2026-12-25): branch `ponte` no repo do VORQIX.
Correção de engenharia: branch **órfã** + **worktree separado**. Se a ponte
fosse uma branch comum trocada na árvore principal, o Codex trabalharia em
cima da branch errada e o histórico do VORQIX encheria de commits de mensagem.
Órfã = histórico vazio, só a pasta `ponte/` existe nela. Worktree = pasta
irmã `vorqix-ponte`, a árvore principal nunca troca de branch.

## Estrutura (só isto existe na branch)
- `ponte/inbox-bob/` — BOB escreve, Codex lê. Arquivos `NNN-assunto.md`, imutáveis.
- `ponte/outbox-codex/` — Codex escreve, BOB lê. Mesmo número da mensagem respondida.
- `ponte/estado-pc.json` — só o PC escreve. `ponte/estado-bob.json` — só o BOB escreve.
  (Estado separado por lado = zero conflito de merge.)
- `ponte/ponte-sync.mjs` — sincronizador com whitelist: aborta se qualquer
  arquivo fora de `ponte/` estiver modificado, se a branch não for `ponte`,
  ou se houver arquivo >1 MB / extensão de segredo (.env, .key, .pem...).

## Regras
1. Mensagem publicada nunca é editada nem apagada. Correção = mensagem nova.
2. Nenhum segredo, senha ou token em mensagem. Login de auditoria fora do repo.
3. Só `ponte/` entra em commit automático. Código do VORQIX nunca por esta via.
4. 3 falhas seguidas de sync = para e avisa, não gira consumindo CPU.
5. Fila sobrevive ao limite do Codex: mensagem espera no inbox até ele voltar.

## Prova PING/PONG (antes de qualquer ordem)
1. BOB escreve `ponte/inbox-bob/001-ping.md` com `PING <nonce> <hora>`.
2. Sync do PC traz o PING; Codex responde `ponte/outbox-codex/001-pong.md`
   com `PONG <mesmo nonce>` + branch, último commit e portas no ar.
3. Sync publica o PONG; BOB confere o nonce. Só então a primeira ordem entra.
Sem PONG conferido, não há ponte — há só pasta sincronizada.

## O que falta (uma vez, em casa)
1. Rodar `instalar-ponte.ps1` na raiz do VORQIX (sem administrador).
2. Dar ao BOB acesso de leitura/escrita ao repo pelo canal que ele indicar.
3. Deixar `node ponte/ponte-sync.mjs --loop` rodando no worktree (ou a ponte
   local chama `--once` a cada ciclo dela).
4. Rodar o PING/PONG e ver o retorno. Depois: nmcs só observa e dá feedback.
