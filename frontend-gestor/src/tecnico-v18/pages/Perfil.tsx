import { useState } from 'react';
import { useTecnico } from '../state/store';
import { apiTecnico } from '../api/tecnico';

// Perfil pela engrenagem: nome e cargo, sem foto. Turno é programação do PCM.
export function Perfil() {
  const { dados, mostrarAviso } = useTecnico();
  const [aba, setAba] = useState<'perfil' | 'preferencias' | 'seguranca'>('perfil');
  const [fotoWifi, setFotoWifi] = useState(true);
  const [sincronizacao, setSincronizacao] = useState(true);
  if (!dados) return null;
  const { perfil } = dados;
  const minhas = dados.ordens.filter((o) => ['na-fila', 'em-execucao', 'pausada'].includes(o.situacao));

  const salvar = (wifi: boolean, sinc: boolean) => {
    setFotoWifi(wifi);
    setSincronizacao(sinc);
    void apiTecnico.salvarPreferencias({ fotoSoWifi: wifi, sincronizacao: sinc });
  };

  return (
    <section className="pagina">
      <div className="cartao perfil-topo">
        <h1>{perfil.nome}</h1>
        <p className="subtitulo">
          {perfil.cargo} · matrícula {perfil.matricula} · {perfil.especialidade} · {perfil.setor}
        </p>
        <p>Turno: <strong>{perfil.turno}</strong> · {perfil.escala} · programado pelo PCM</p>
      </div>

      <div className="abas">
        {([['perfil', 'Perfil'], ['preferencias', 'Preferências'], ['seguranca', 'Segurança']] as const)
          .map(([chave, rotulo]) => (
            <button key={chave} type="button" className={aba === chave ? 'ativo' : ''}
              onClick={() => setAba(chave)}>{rotulo}</button>
          ))}
      </div>

      {aba === 'perfil' && (
        <>
          <div className="cartao">
            <h2>Meu trabalho</h2>
            <p>{minhas.length} OS com você agora.</p>
            {minhas.map((os) => (
              <p key={os.id} className="linha-lista">
                <span>{os.numero} · {os.titulo}</span>
                <span className="texto-suave">{os.ativoCodigo}</span>
              </p>
            ))}
          </div>
          <div className="cartao">
            <h2>Acesso e escopo ativo</h2>
            <div className="filtros">
              {perfil.escopoAtivo.map((item) => <span key={item} className="chip">{item}</span>)}
            </div>
          </div>
        </>
      )}

      {aba === 'preferencias' && (
        <div className="cartao">
          <h2>Preferências</h2>
          <div className="linha-lista">
            <span>Tema<br /><span className="texto-suave">Claro</span></span>
            <button type="button" className="botao botao-secundario"
              onClick={() => mostrarAviso('Novos temas serão adicionados em breve.')}>
              Trocar tema
            </button>
          </div>
          <label className="check-linha">
            <input type="checkbox" checked={fotoWifi}
              onChange={(e) => salvar(e.target.checked, sincronizacao)} />
            Enviar foto só com Wi-Fi
          </label>
          <label className="check-linha">
            <input type="checkbox" checked={sincronizacao}
              onChange={(e) => salvar(fotoWifi, e.target.checked)} />
            Sincronização automática
          </label>
        </div>
      )}

      {aba === 'seguranca' && (
        <div className="cartao">
          <h2>Acesso</h2>
          <div className="linha-lista">
            <span>Senha<br /><span className="texto-suave">Última troca há 42 dias</span></span>
            <button type="button" className="botao botao-secundario"
              onClick={() => mostrarAviso('Troca de senha pelo fluxo da frente Gestão.')}>
              Alterar
            </button>
          </div>
          <div className="linha-lista">
            <span>PIN de assinatura<br />
              <span className="texto-suave">Confirma pareceres e passagens de turno</span></span>
            <button type="button" className="botao botao-secundario"
              onClick={() => mostrarAviso('Definição de PIN pelo fluxo da frente Gestão.')}>
              Definir
            </button>
          </div>
          <h2>Aparelhos conectados</h2>
          <p className="linha-lista">
            <span>Este aparelho<br /><span className="texto-suave">Sessão atual</span></span>
            <span className="selo">Atual</span>
          </p>
          <button type="button" className="botao botao-secundario"
            onClick={() => mostrarAviso('Suporte do TI pelo canal da empresa.')}>
            Solicitar suporte ao TI
          </button>
        </div>
      )}
    </section>
  );
}
