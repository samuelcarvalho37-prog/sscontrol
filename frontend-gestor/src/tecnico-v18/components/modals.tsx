import { useState } from 'react';
import { QrCode } from 'lucide-react';
import { useTecnico } from '../state/store';
import { Modal, formatarAtraso } from './ui';
import type { OrdemServico, Triagem } from '../types';

/** OS atrasadas: popup só com as atrasadas. Tocar abre a OS; tocar fora ou no X fecha. */
export function ModalAtrasadas({ fechar }: { fechar: () => void }) {
  const { dados, ir } = useTecnico();
  const atrasadas = (dados?.ordens ?? []).filter((o) => o.atrasadaMin && o.situacao !== 'concluida');
  return (
    <Modal titulo="OS atrasadas" fechar={fechar}>
      {atrasadas.map((os) => (
        <button key={os.id} type="button" className="linha-lista"
          onClick={() => { fechar(); ir('ordem', os.numero); }}>
          <span><strong>{os.numero}</strong> · {os.titulo}</span>
          <span className="texto-vermelho">atrasada há {formatarAtraso(os.atrasadaMin ?? 0)}</span>
        </button>
      ))}
      {atrasadas.length === 0 && <p className="vazio">Nenhuma OS atrasada.</p>}
    </Modal>
  );
}

/** Passagem de turno: quem passou, o que foi feito, o que falta. Ver OS. Sem aceitar. */
export function ModalPassagem({ fechar }: { fechar: () => void }) {
  const { dados, ir } = useTecnico();
  const passagem = dados?.passagem;
  if (!passagem) return null;
  return (
    <Modal titulo="Passagem de turno" fechar={fechar}>
      <p>{passagem.deQuem} passou este trabalho para você.</p>
      <h4>O que foi feito</h4>
      <p>{passagem.feito}</p>
      <h4>O que falta</h4>
      <p>{passagem.falta}</p>
      <button type="button" className="botao botao-primario"
        onClick={() => { fechar(); ir('ordem', passagem.osNumero); }}>
        Ver OS
      </button>
    </Modal>
  );
}

/** QR: ler ou digitar o código quando não consegue ler. */
export function ModalQr({ fechar }: { fechar: () => void }) {
  const { dados, ir, mostrarAviso } = useTecnico();
  const [codigo, setCodigo] = useState('');
  const abrir = (valor: string) => {
    const equipamento = dados?.equipamentos.find(
      (e) => e.codigo.toLowerCase() === valor.trim().toLowerCase());
    if (!equipamento) { mostrarAviso('Código não encontrado. Confira e tente de novo.'); return; }
    fechar();
    ir('equipamento', equipamento.codigo);
  };
  return (
    <Modal titulo="Ler QR Code" fechar={fechar}>
      <div className="qr-area" aria-hidden="true"><QrCode size={64} strokeWidth={2} /></div>
      <p className="texto-suave">Aponte para o QR do equipamento.</p>
      <label className="campo">
        <span>Não conseguiu ler? Digite o código</span>
        <input value={codigo} onChange={(e) => setCodigo(e.target.value)}
          placeholder="Ex.: TAM-001" autoCapitalize="characters" />
      </label>
      <button type="button" className="botao botao-primario" onClick={() => abrir(codigo)}>
        Abrir equipamento
      </button>
      <div className="atalhos">
        {(dados?.equipamentos ?? []).slice(0, 4).map((e) => (
          <button key={e.codigo} type="button" className="chip" onClick={() => abrir(e.codigo)}>
            {e.codigo}
          </button>
        ))}
      </div>
    </Modal>
  );
}

const PERGUNTAS_TRIAGEM: { chave: keyof Triagem; rotulo: string }[] = [
  { chave: 'equipamentoParado', rotulo: 'Equipamento parado?' },
  { chave: 'risco', rotulo: 'Tem risco?' },
  { chave: 'paraProducao', rotulo: 'Para a produção?' },
  { chave: 'afetaQualidadeSeguranca', rotulo: 'Afeta qualidade ou segurança?' },
];

/** Registrar ocorrência: equipamento, especialidade, o que está acontecendo, foto, triagem. */
export function ModalOcorrencia({ ativoInicial, fechar }: {
  ativoInicial?: string; fechar: () => void;
}) {
  const { dados, registrarOcorrencia } = useTecnico();
  const [ativo, setAtivo] = useState(ativoInicial ?? dados?.equipamentos[0]?.codigo ?? '');
  const [especialidade, setEspecialidade] = useState('Mecânica');
  const [descricao, setDescricao] = useState('');
  const [triagem, setTriagem] = useState<Triagem>({
    equipamentoParado: false, risco: false, paraProducao: false, afetaQualidadeSeguranca: false,
  });
  return (
    <Modal titulo="Registrar ocorrência" fechar={fechar}>
      <label className="campo"><span>Equipamento</span>
        <select value={ativo} onChange={(e) => setAtivo(e.target.value)}>
          {(dados?.equipamentos ?? []).map((e) => (
            <option key={e.codigo} value={e.codigo}>{e.codigo} · {e.nome}</option>
          ))}
        </select>
      </label>
      <label className="campo"><span>Especialidade</span>
        <select value={especialidade} onChange={(e) => setEspecialidade(e.target.value)}>
          <option>Mecânica</option><option>Elétrica</option><option>Instrumentação</option>
        </select>
      </label>
      <label className="campo"><span>O que está acontecendo</span>
        <textarea value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={3} />
      </label>
      <div className="triagem">
        {PERGUNTAS_TRIAGEM.map(({ chave, rotulo }) => (
          <div key={chave} className="triagem-linha">
            <span>{rotulo}</span>
            <span className="sim-nao">
              <button type="button" className={triagem[chave] ? 'ativo' : ''}
                onClick={() => setTriagem({ ...triagem, [chave]: true })}>Sim</button>
              <button type="button" className={!triagem[chave] ? 'ativo' : ''}
                onClick={() => setTriagem({ ...triagem, [chave]: false })}>Não</button>
            </span>
          </div>
        ))}
      </div>
      <button type="button" className="botao botao-secundario">Anexar foto</button>
      <button type="button" className="botao botao-primario" disabled={!descricao.trim()}
        onClick={async () => {
          await registrarOcorrencia(ativo, especialidade, descricao.trim(), triagem);
          fechar();
        }}>
        Registrar
      </button>
    </Modal>
  );
}

/** Documento: ficha legível, assinaturas nomeadas, compartilhar por e-mail. */
export function ModalDocumento({ os, fechar }: { os: OrdemServico; fechar: () => void }) {
  const { enviarDocumento } = useTecnico();
  const [email, setEmail] = useState('');
  const [mostrarEmail, setMostrarEmail] = useState(false);
  return (
    <Modal titulo={`Documento · ${os.numero}`} fechar={fechar}>
      <div className="documento">
        <p className="documento-selo">
          {os.situacao === 'em-revisao' ? 'Em revisão' : 'Concluída'} · ordem de serviço
        </p>
        <h3>{os.titulo}</h3>
        <dl>
          <div><dt>Equipamento</dt><dd>{os.ativoCodigo} · {os.ativoNome}</dd></div>
          <div><dt>Setor</dt><dd>{os.setor}</dd></div>
          <div><dt>Responsável</dt><dd>{os.responsavel}</dd></div>
          <div><dt>O que o PCM sugeriu</dt><dd>{os.pcmSugeriu}</dd></div>
          <div><dt>O que precisava ser feito</dt><dd>{os.precisaFazer}</dd></div>
          {os.parecer && <div><dt>Parecer</dt><dd>{os.parecer}</dd></div>}
          {os.resultado && <div><dt>Resultado</dt><dd>{os.resultado}</dd></div>}
          {os.materiaisUsados.length > 0 && (
            <div><dt>Materiais usados</dt>
              <dd>{os.materiaisUsados.map((m) => `${m.nome} × ${m.quantidade}`).join(', ')}</dd></div>
          )}
        </dl>
        <div className="assinaturas-doc">
          <p><strong>Assinado digitalmente</strong> · {os.responsavel} · Técnico</p>
          {os.assinatura.registradas.map((a) => (
            <p key={`${a.nome}-${a.perfil}`}>
              <strong>Assinado digitalmente</strong> · {a.nome} · {a.perfil} ·{' '}
              {new Date(a.quando).toLocaleString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
            </p>
          ))}
        </div>
      </div>
      {!mostrarEmail ? (
        <button type="button" className="botao botao-primario" onClick={() => setMostrarEmail(true)}>
          Enviar por e-mail
        </button>
      ) : (
        <>
          <label className="campo"><span>E-mail de quem vai receber</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)}
              placeholder="nome@empresa.com" />
          </label>
          <p className="texto-suave">
            Assunto: VORQIX · Documento de ordem de serviço {os.numero} — {os.titulo}
          </p>
          <button type="button" className="botao botao-primario" disabled={!email.includes('@')}
            onClick={async () => { await enviarDocumento(os.numero, email); fechar(); }}>
            Enviar documento
          </button>
        </>
      )}
    </Modal>
  );
}
