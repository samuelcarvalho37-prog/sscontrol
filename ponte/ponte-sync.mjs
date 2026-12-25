// Ponte BOB <-> Codex: transporte Git na branch orfa `ponte`.
// Roda SOMENTE dentro do worktree da branch ponte. Nunca toca a arvore principal.
// Uso: node ponte/ponte-sync.mjs --once   (um ciclo)
//      node ponte/ponte-sync.mjs --loop   (ciclo a cada 60s)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const raiz = process.cwd();
const loop = process.argv.includes('--loop');
const git = (...args) => execFileSync('git', args, { cwd: raiz, encoding: 'utf8' }).trim();
const gitOk = (...args) => { try { return git(...args); } catch { return null; } };
const log = m => console.log(new Date().toISOString(), m);

const EXT_BLOQUEADAS = ['.env', '.key', '.pem', '.pfx', '.p12'];
const TAM_MAX = 1024 * 1024; // 1 MB por arquivo de mensagem

function verificarSeguranca() {
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  if (branch !== 'ponte') throw new Error(`branch atual e "${branch}", nao "ponte". Abortando sem tocar em nada.`);
  // Nenhum arquivo fora de ponte/ pode estar modificado ou staged.
  const status = git('status', '--porcelain');
  for (const linha of status.split('\n').filter(Boolean)) {
    const arquivo = linha.slice(3).replace(/^"|"$/g, '');
    if (!arquivo.startsWith('ponte/')) throw new Error(`arquivo fora de ponte/ detectado: ${arquivo}. Abortando.`);
    const abs = path.join(raiz, arquivo);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      if (EXT_BLOQUEADAS.some(e => arquivo.toLowerCase().endsWith(e)))
        throw new Error(`extensao bloqueada na ponte: ${arquivo}. Abortando.`);
      if (fs.statSync(abs).size > TAM_MAX)
        throw new Error(`arquivo grande demais para a ponte: ${arquivo}. Abortando.`);
    }
  }
}

function ciclo() {
  verificarSeguranca();
  // 1) Traz o que o outro lado escreveu (mensagens sao imutaveis, pastas separadas).
  gitOk('fetch', 'origin', 'ponte');
  const pull = gitOk('pull', '--rebase', 'origin', 'ponte');
  if (pull === null) { gitOk('rebase', '--abort'); throw new Error('pull --rebase falhou; nada foi alterado.'); }
  // 2) Publica so o que esta em ponte/, com whitelist conferida de novo no staged.
  git('add', '--', 'ponte/');
  const staged = git('diff', '--cached', '--name-only').split('\n').filter(Boolean);
  const fora = staged.filter(f => !f.startsWith('ponte/'));
  if (fora.length) { gitOk('reset'); throw new Error(`staged fora de ponte/: ${fora.join(', ')}. Abortando.`); }
  if (staged.length) {
    git('commit', '-m', `ponte: ${staged.length} arquivo(s) ${new Date().toISOString()}`);
    log(`commit: ${staged.join(', ')}`);
  }
  // 3) Push com ate 3 tentativas de rebase (corrida com o outro lado).
  for (let i = 1; i <= 3; i++) {
    if (gitOk('push', 'origin', 'ponte') !== null) { log('ciclo ok'); return; }
    log(`push recusado (tentativa ${i}/3), rebase e nova tentativa`);
    if (gitOk('pull', '--rebase', 'origin', 'ponte') === null) { gitOk('rebase', '--abort'); break; }
  }
  throw new Error('push nao fechou em 3 tentativas; commit local preservado, nada perdido.');
}

let falhas = 0;
function rodar() {
  try { ciclo(); falhas = 0; }
  catch (e) {
    falhas++; log('ERRO: ' + e.message);
    if (falhas >= 3) { log('3 falhas seguidas: ponte para. Verifique e rode de novo.'); process.exit(1); }
  }
}
rodar();
if (loop) setInterval(rodar, 60000);
