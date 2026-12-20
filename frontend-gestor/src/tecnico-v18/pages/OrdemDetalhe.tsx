import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { apiTecnico } from '../api/tecnico';
import { useTecnico } from '../state/store';
import { CabecalhoPagina, CodigoAtivo, Modal, SeloTipo, Vazio, formatarDataHora } from '../components/ui';
import { ROTULO_SITUACAO, textoAssinatura } from '../types';
import type { OrdemServico } from '../types';

const PREPARACAO = ['Bloqueio e etiquetagem conferidos', 'EPI conferido para a tarefa',
  'Área isolada', 'Produção avisada'];
const PESSOAS = ['Rafael Souza', 'Ana Paula Lima', 'João Pedro Alves'];

function Cronometro({ os }: { os: OrdemServico }) {
  const [agora, setAgora] = useState(Date.now());
  useEffect(() => {
    if (os.situacao !== 'em-execucao') return;
    const t = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [os.situacao]);
  const base = os.iniciadaEm ? new Date(os.iniciadaEm).getTime() : agora;
  const seg = Math.max(0, Math.floor((agora - base) / 1000)) + (os.tempoRegistradoMin ?? 0) * 60;
  const hh = String(Math.floor(seg / 3600)).padStart(2, '0');
  const mm = String(Math.floor((seg % 3600) / 60)).padStart(2, '0');
  const ss = String(seg % 60).padStart(2, '0');
  return <span className="cronometro">{hh}:{mm}:{ss}</span>;
}

export function OrdemDetalhe({ numero }: { numero: string }) {
  const loja = useTecnico();
  const { dados, voltar } = loja;
  const os = dados?.ordens.find((o) => o.numero === numero);
  const ativo = dados?.equipamentos.find((item) => item.codigo === os?.ativoCodigo);
  const [modal, setModal] = useState<string | null>(null);
  const [preparacao, setPreparacao] = useState<string[]>([]);
  const [fotoEntrada, setFotoEntrada] = useState(false);
  const [guiaAberto, setGuiaAberto] = useState(false);
  const [parecer, setParecer] = useState('');
  const [resultado, setResultado] = useState('Funcionando');
  const [fotoApos, setFotoApos] = useState(false);
  const [buscaMaterial, setBuscaMaterial] = useState('');
  const [campo, setCampo] = useState('');
  const [campo2, setCampo2] = useState('');
  const [pessoa, setPessoa] = useState(PESSOAS[0]);

  const materiais = useMemo(() => {
    const termo = buscaMaterial.trim().toLowerCase();
    return (dados?.materiais ?? []).filter((m) => !termo
      || m.nome.toLowerCase().includes(termo) || m.codigo.toLowerCase().includes(termo));
  }, [dados, buscaMaterial]);

  if (!dados) return null;
  if (!os) return <section className="pagina"><Vazio texto="OS não encontrada." /></section>;

  const executando = os.situacao === 'em-execucao';
  const pausada = os.situacao === 'pausada';
  const fechada = os.situacao === 'concluida' || os.situacao === 'em-revisao';
  const fechar = () => { setModal(null); setCampo(''); setCampo2(''); };
  const iniciarPelaBarra = () => document.getElementById('tecnico-v18-preparacao')?.scrollIntoView({ behavior: 'smooth', block: 'center' });

  return (
    <section className="pagina">
      <CabecalhoPagina titulo="Ordem de serviço" />
      <button type="button" className="botao-voltar" onClick={voltar}><ArrowLeft size={18} strokeWidth={2} aria-hidden="true" /> Voltar</button>

      {/* Topo simples: código do ativo, o que o PCM sugeriu, o que precisa ser feito. */}
      <div className="cartao cartao-detalhe-os">
        <div className="detalhe-os-selos"><strong>{os.numero}</strong><SeloTipo tipo={os.tipo} /><span className="selo selo-emergencial"><i />{os.prioridade === 'critica' ? 'Crítica' : os.prioridade}</span>{os.criticidade === 'A' && <span className="selo selo-emergencial"><i />Equip. crítico A</span>}<span className={`selo selo-situacao-${os.situacao}`}><i />{ROTULO_SITUACAO[os.situacao]}</span></div>
        <h2>{os.titulo}</h2>
        <div className="detalhe-os-grade">
          <section className="detalhe-os-bloco"><span className="detalhe-os-kicker">Código do ativo</span><CodigoAtivo codigo={os.ativoCodigo} /><strong>{os.ativoNome}</strong><span className="texto-suave">{ativo?.setor ?? os.setor}</span><button type="button" className="link-botao" onClick={() => loja.ir('equipamento', os.ativoCodigo)}>Abrir equipamento ›</button></section>
          <section className="detalhe-os-bloco"><span className="detalhe-os-kicker">O que o PCM sugeriu</span><p>{os.pcmSugeriu}</p></section>
          <section className="detalhe-os-bloco detalhe-os-bloco-acao"><span className="detalhe-os-kicker">O que precisa ser feito</span><p>{os.precisaFazer}</p></section>
        </div>
        <dl className="detalhe-os-metadados">
          <div><dt>Prazo</dt><dd>{os.horario ? `Hoje · ${os.horario}` : os.prazo ? formatarDataHora(os.prazo) : 'Sem prazo informado'}</dd></div>
          <div><dt>Responsável</dt><dd>{os.responsavel}</dd></div>
          <div><dt>Execução</dt><dd>{executando ? 'Em andamento' : fechada ? 'Encerrada / em revisão' : 'Imediata · sem horário'}</dd></div>
          <div><dt>Permissão</dt><dd>{os.situacao === 'na-fila' ? 'Liberada para assumir' : 'Conforme estado da OS'}</dd></div>
          <div><dt>Origem</dt><dd>{os.origem}</dd></div>
          <div><dt>Especialidade</dt><dd>{os.especialidade}</dd></div>
        </dl>
        {os.ajustePedido && <p className="alerta">Ajuste pedido: {os.ajustePedido}</p>}
        {pausada && os.pausaMotivo && <p className="alerta">Pausada: {os.pausaMotivo}</p>}
      </div>

      <div className="cartao"><h2>O que foi relatado</h2><p>{os.precisaFazer || os.pcmSugeriu}</p></div>
      {os.triagem && <div className="cartao"><h2>Triagem da solicitação</h2><p>
        {[
          os.triagem.equipamentoParado && 'Equipamento parado',
          os.triagem.risco && 'Risco identificado',
          os.triagem.paraProducao && 'Impacto na produção',
          os.triagem.afetaQualidadeSeguranca && 'Impacto em qualidade ou segurança',
        ].filter(Boolean).join(' · ') || 'Sem impactos adicionais registrados.'}
      </p></div>}
      <div className="cartao"><div className="cartao-os-topo"><h2>Equipe nesta OS</h2><button type="button" className="botao botao-secundario" onClick={() => setModal('equipe')}>Chamar equipe</button></div>{os.equipe.length ? os.equipe.map((nome) => <span key={nome} className="membro-equipe">{nome}</span>) : <p className="texto-suave">{os.responsavel}</p>}</div>
      {dados.modulos.parametros && ativo?.parametros.length ? <div className="cartao"><h2>Parâmetros da máquina</h2><p className="texto-suave">{ativo.codigo} · horímetro {ativo.horimetro === undefined ? 'não informado' : `${ativo.horimetro.toLocaleString('pt-BR')} h`}</p>{ativo.parametros.map((parametro) => dados.modulos.registrarLeitura ? <button key={parametro.id} type="button" className={`parametro ${parametro.foraDaFaixa ? 'fora-da-faixa' : ''}`} onClick={() => { setCampo(parametro.id); setCampo2(parametro.valor === 'Sem leitura' ? '' : parametro.valor); setModal('leitura'); }}><span><strong>{parametro.nome}</strong><br /><span className="texto-suave">Faixa aceita: {parametro.faixa} {parametro.unidade}</span></span><span className="parametro-valor">{parametro.valor} {parametro.unidade}<small>{parametro.tendencia}</small></span></button> : <div key={parametro.id} className={`parametro ${parametro.foraDaFaixa ? 'fora-da-faixa' : ''}`}><span><strong>{parametro.nome}</strong><br /><span className="texto-suave">Faixa aceita: {parametro.faixa} {parametro.unidade}</span></span><span className="parametro-valor">{parametro.valor} {parametro.unidade}<small>{parametro.tendencia}</small></span></div>)}</div> : null}
      {dados.modulos.documentosEquipamento && ativo?.documentos.length ? <div className="cartao"><h2>Documentos</h2><p className="texto-suave">Postados pela empresa · só visualização</p>{ativo.documentos.map((doc) => <div className="linha-lista" key={doc.id}><span>{doc.nome} · {doc.tipo}</span><button type="button" className="link-botao" onClick={() => void apiTecnico.abrirDocumento(doc)}>Visualizar</button></div>)}</div> : null}

      {/* Assinatura direta, só o perfil. */}
      <div className="cartao">
        <h2>Assinatura</h2>
        <p>{textoAssinatura(os)}</p>
        {os.assinatura.registradas.map((a) => (
          <p key={`${a.nome}-${a.perfil}`} className="texto-suave">
            Assinado digitalmente · {a.nome} · {a.perfil} · {formatarDataHora(a.quando)}
          </p>
        ))}
      </div>

      {/* Guia opcional, minimizável, somente leitura. Some se o TI desabilitar. */}
      {dados.modulos.guiaComoFazer && os.guia && os.guia.length > 0 && (
        <div className="cartao" id="tecnico-v18-preparacao">
          <button type="button" className="guia-topo" onClick={() => setGuiaAberto(!guiaAberto)}>
            <strong>Como fazer este serviço</strong>
            <span>{guiaAberto ? '−' : '+'}</span>
          </button>
          {guiaAberto && (
            <ol className="guia-passos">
              {os.guia.map((passo) => <li key={passo}>{passo}</li>)}
            </ol>
          )}
        </div>
      )}

      {!executando && !fechada && (
        <div className="cartao">
          <h2>{pausada ? 'Continuar serviço' : 'Antes de iniciar'}</h2>
          {PREPARACAO.map((item) => (
            <label key={item} className="check-linha">
              <input type="checkbox" checked={preparacao.includes(item)}
                onChange={(e) => setPreparacao(e.target.checked
                  ? [...preparacao, item] : preparacao.filter((p) => p !== item))} />
              {item}
            </label>
          ))}
          <label className="check-linha">
            <input type="checkbox" checked={fotoEntrada}
              onChange={(e) => setFotoEntrada(e.target.checked)} />
            Foto na entrada · como encontrou (opcional)
          </label>
          <button type="button" className="botao botao-primario botao-largo"
            disabled={preparacao.length < PREPARACAO.length}
            onClick={() => void loja.iniciarOS(os.numero, preparacao, fotoEntrada)}>
            {pausada ? 'Continuar serviço' : 'Iniciar execução'}
          </button>
          {(os.tipo === 'preventiva' || os.tipo === 'preditiva') && (
            <button type="button" className="botao botao-secundario botao-largo"
              onClick={() => setModal('reagendar')}>
              Reagendar
            </button>
          )}
        </div>
      )}

      {(executando || pausada) && (
        <div className="cartao execucao">
          <div className="execucao-topo">
            <span>{executando ? 'Executando' : 'Pausada'}</span>
            <Cronometro os={os} />
          </div>
          <div className="acoes-execucao">
            {executando ? (
              <button type="button" className="botao botao-secundario"
                onClick={() => setModal('pausar')}>Pausar</button>
            ) : (
              <button type="button" className="botao botao-secundario"
                onClick={() => setModal(os.faltaPeca ? 'peca-chegou' : 'retomar')}>
                {os.faltaPeca ? 'Peça chegou' : 'Retomar'}
              </button>
            )}
            <button type="button" className="botao botao-secundario"
              onClick={() => setModal('equipe')}>Chamar equipe</button>
            <button type="button" className="botao botao-secundario"
              onClick={() => setModal('repassar')}>Repassar</button>
            <button type="button" className="botao botao-secundario"
              onClick={() => setModal('fim-turno')}>Fim de turno</button>
          </div>
        </div>
      )}

      {/* Evidências com nome fixo, no momento certo. */}
      <div className="cartao">
        <h2>Evidências</h2>
        {os.evidencias.map((ev) => (
          <p key={ev.id} className="linha-lista">
            <span>▣ {ev.rotulo}</span>
            <span className="texto-suave">{formatarDataHora(ev.quando)}</span>
          </p>
        ))}
        {os.evidencias.length === 0 && <Vazio texto="Nenhuma foto registrada." />}
        {executando && (
          <button type="button" className="botao botao-secundario"
            onClick={() => void loja.adicionarEvidencia(os.numero, 'durante')}>
            Foto durante o serviço
          </button>
        )}
      </div>

      {/* Materiais do almoxarifado primeiro; falta de peça só quando não acha. */}
      {(executando || pausada) && (
        <div className="cartao">
          <h2>Materiais</h2>
          {os.materiaisUsados.length > 0 && (
            <>
              <h4>Usados nesta OS</h4>
              {os.materiaisUsados.map((m) => (
                <p key={m.materialId} className="linha-lista">
                  <span>{m.codigo} · {m.nome}</span><span>{m.quantidade} {m.unidade}</span>
                </p>
              ))}
            </>
          )}
          <input className="busca" value={buscaMaterial}
            onChange={(e) => setBuscaMaterial(e.target.value)}
            placeholder="Buscar no almoxarifado: correia 20 mm, rolamento, selo" />
          <div className="lista-materiais">
            {materiais.map((m) => {
              const usado = os.materiaisUsados.find((u) => u.materialId === m.id);
              return (
                <div key={m.id} className="material-linha">
                  <span>
                    <strong>{m.nome}</strong><br />
                    <span className="texto-suave">
                      {m.codigo} · {m.local} · estoque {m.estoque} {m.unidade}
                    </span>
                  </span>
                  {usado ? (
                    <span className="quantidade">
                      <button type="button" aria-label="Diminuir"
                        onClick={() => void loja.usarMaterial(os.numero, m.id, -1)}>−</button>
                      <strong>{usado.quantidade}</strong>
                      <button type="button" aria-label="Aumentar" disabled={m.estoque <= 0}
                        onClick={() => void loja.usarMaterial(os.numero, m.id, 1)}>+</button>
                    </span>
                  ) : (
                    <button type="button" className="botao botao-secundario" disabled={m.estoque <= 0}
                      onClick={() => void loja.usarMaterial(os.numero, m.id, 1)}>
                      {m.estoque <= 0 ? 'Sem estoque' : 'Usar'}
                    </button>
                  )}
                </div>
              );
            })}
            {materiais.length === 0 && <Vazio texto="Não achei esse material no almoxarifado." />}
          </div>
          <button type="button" className="botao botao-perigo botao-largo"
            onClick={() => setModal('falta-peca')}>
            Registrar falta de peça
          </button>
        </div>
      )}

      {(executando || os.situacao === 'em-ajuste') && (
        <div className="cartao">
          <h2>Parecer</h2>
          <label className="campo"><span>Diagnóstico e parecer</span>
            <textarea rows={3} value={parecer} onChange={(e) => setParecer(e.target.value)}
              placeholder="O que foi feito" />
          </label>
          <label className="campo"><span>Resultado</span>
            <select value={resultado} onChange={(e) => setResultado(e.target.value)}>
              <option>Funcionando</option>
              <option>Funcionando com restrição</option>
              <option>Não resolvido</option>
            </select>
          </label>
          <label className="check-linha">
            <input type="checkbox" checked={fotoApos}
              onChange={(e) => setFotoApos(e.target.checked)} />
            Foto após a manutenção · como ficou
          </label>
          <button type="button" className="botao botao-primario botao-largo"
            disabled={!parecer.trim()}
            onClick={() => void loja.finalizarOS(os.numero, parecer.trim(), resultado, fotoApos)}>
            Finalizar serviço
          </button>
        </div>
      )}

      {modal === 'pausar' && (
        <Modal titulo="Pausar OS" fechar={fechar}>
          <label className="campo"><span>Justificativa</span>
            <textarea rows={2} value={campo} onChange={(e) => setCampo(e.target.value)} /></label>
          <button type="button" className="botao botao-primario" disabled={!campo.trim()}
            onClick={async () => { await loja.pausarOS(os.numero, campo.trim()); fechar(); }}>
            Pausar
          </button>
        </Modal>
      )}
      {(modal === 'retomar' || modal === 'peca-chegou') && (
        <Modal titulo={modal === 'peca-chegou' ? 'Peça chegou' : 'Retomar OS'} fechar={fechar}>
          <label className="campo"><span>Por que está retomando agora?</span>
            <textarea rows={2} value={campo} onChange={(e) => setCampo(e.target.value)}
              placeholder="Ex.: a peça chegou, vou fazer a instalação" /></label>
          <button type="button" className="botao botao-primario" disabled={!campo.trim()}
            onClick={async () => {
              if (modal === 'peca-chegou') await loja.pecaChegou(os.numero, campo.trim());
              else await loja.retomarOS(os.numero, campo.trim());
              fechar();
            }}>
            Retomar
          </button>
        </Modal>
      )}
      {modal === 'falta-peca' && (
        <Modal titulo="Registrar falta de peça" fechar={fechar}>
          <label className="campo"><span>Qual peça está faltando?</span>
            <input value={campo} onChange={(e) => setCampo(e.target.value)}
              placeholder="Ex.: rolamento R15" /></label>
          <label className="campo"><span>Previsão de chegada</span>
            <select value={campo2} onChange={(e) => setCampo2(e.target.value)}>
              <option value="">Sem previsão</option>
              <option>Hoje</option><option>Amanhã</option>
            </select></label>
          <p className="texto-suave">O PCM é notificado e a OS pausa automaticamente.</p>
          <button type="button" className="botao botao-primario" disabled={!campo.trim()}
            onClick={async () => {
              await loja.faltaPeca(os.numero, campo.trim(), campo2 || 'Sem previsão');
              fechar();
            }}>
            Registrar falta de peça
          </button>
        </Modal>
      )}
      {modal === 'equipe' && (
        <Modal titulo="Chamar equipe" fechar={fechar}>
          <label className="campo"><span>Quem entra nesta OS para ajudar?</span>
            <select value={pessoa} onChange={(e) => setPessoa(e.target.value)}>
              {PESSOAS.map((p) => <option key={p}>{p}</option>)}
            </select></label>
          <button type="button" className="botao botao-primario"
            onClick={async () => { await loja.chamarEquipe(os.numero, pessoa); fechar(); }}>
            Chamar
          </button>
        </Modal>
      )}
      {modal === 'repassar' && (
        <Modal titulo="Repassar OS" fechar={fechar}>
          <label className="campo"><span>Quem assume?</span>
            <select value={pessoa} onChange={(e) => setPessoa(e.target.value)}>
              {PESSOAS.map((p) => <option key={p}>{p}</option>)}
            </select></label>
          <label className="campo"><span>Motivo</span>
            <select value={campo} onChange={(e) => setCampo(e.target.value)}>
              <option value="">Selecione</option>
              <option>Não consigo demandar no prazo</option>
              <option>Especialidade de outro técnico</option>
              <option>Fim do meu turno</option>
            </select></label>
          <label className="campo"><span>Detalhe para o PCM e para quem assume</span>
            <textarea rows={2} value={campo2} onChange={(e) => setCampo2(e.target.value)} /></label>
          <button type="button" className="botao botao-primario" disabled={!campo}
            onClick={async () => { await loja.repassarOS(os.numero, pessoa, campo, campo2); fechar(); }}>
            Solicitar repasse
          </button>
        </Modal>
      )}
      {modal === 'fim-turno' && (
        <Modal titulo="Fim de turno" fechar={fechar}>
          <label className="campo"><span>O que foi feito</span>
            <textarea rows={2} value={campo} onChange={(e) => setCampo(e.target.value)} /></label>
          <label className="campo"><span>O que falta</span>
            <textarea rows={2} value={campo2} onChange={(e) => setCampo2(e.target.value)} /></label>
          <button type="button" className="botao botao-primario"
            disabled={!campo.trim() || !campo2.trim()}
            onClick={async () => { await loja.fimDeTurno(os.numero, campo.trim(), campo2.trim()); fechar(); }}>
            Passar para o próximo turno
          </button>
        </Modal>
      )}
      {modal === 'reagendar' && (
        <Modal titulo="Reagendar" fechar={fechar}>
          <label className="campo"><span>Nova data e hora</span>
            <input type="datetime-local" value={campo} onChange={(e) => setCampo(e.target.value)} /></label>
          <label className="campo"><span>Motivo</span>
            <textarea rows={2} value={campo2} onChange={(e) => setCampo2(e.target.value)} /></label>
          <button type="button" className="botao botao-primario" disabled={!campo}
            onClick={async () => { await loja.reagendarOS(os.numero, campo, campo2); fechar(); }}>
            Solicitar reagendamento
          </button>
        </Modal>
      )}
      {modal === 'leitura' && ativo?.parametros.find((parametro) => parametro.id === campo) && (
        <Modal titulo={`Registrar leitura · ${ativo.parametros.find((parametro) => parametro.id === campo)?.nome ?? ''}`} fechar={fechar}>
          <label className="campo"><span>Valor da leitura</span><input inputMode="decimal" value={campo2} onChange={(event) => setCampo2(event.target.value)} /></label>
          <button type="button" className="botao botao-primario" disabled={!campo2.trim()} onClick={async () => { await loja.registrarLeitura(os.ativoCodigo, campo, campo2.trim()); fechar(); }}>Registrar leitura</button>
        </Modal>
      )}
      {!executando && !fechada && <div className="detalhe-os-rodape-fixo"><button type="button" className="botao botao-primario" onClick={iniciarPelaBarra}>▷ {pausada ? 'Continuar serviço' : 'Iniciar execução'}</button></div>}
    </section>
  );
}
