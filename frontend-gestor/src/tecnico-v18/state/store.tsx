import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { apiTecnico } from '../api/tecnico';
import type { PainelTecnico } from '../api/tecnico';
import { navegacaoTecnicoDaRota, rotaTecnicoPara, type Navegacao, type Tela } from '../routes';
import { assinaturaCompleta } from '../types';
import type { MomentoEvidencia, OrdemServico, Triagem } from '../types';

interface Loja {
  dados: PainelTecnico | null;
  carregando: boolean;
  erro: string | null;
  nav: Navegacao;
  ir: (tela: Tela, id?: string) => void;
  voltar: () => void;
  aviso: string | null;
  mostrarAviso: (texto: string) => void;
  atualizarOS: (numero: string, mudanca: Partial<OrdemServico>) => void;
  iniciarOS: (numero: string, preparacao: string[], fotoEntrada: boolean) => Promise<void>;
  pausarOS: (numero: string, motivo: string) => Promise<void>;
  retomarOS: (numero: string, motivo: string) => Promise<void>;
  finalizarOS: (numero: string, parecer: string, resultado: string, fotoApos: boolean) => Promise<void>;
  adicionarEvidencia: (numero: string, momento: MomentoEvidencia) => Promise<void>;
  usarMaterial: (numero: string, materialId: string, delta: number) => Promise<void>;
  faltaPeca: (numero: string, peca: string, previsao: string) => Promise<void>;
  pecaChegou: (numero: string, motivo: string) => Promise<void>;
  chamarEquipe: (numero: string, pessoa: string) => Promise<void>;
  repassarOS: (numero: string, pessoa: string, motivo: string, detalhe: string) => Promise<void>;
  fimDeTurno: (numero: string, feito: string, falta: string) => Promise<void>;
  reagendarOS: (numero: string, quando: string, motivo: string) => Promise<void>;
  registrarOcorrencia: (ativoCodigo: string, especialidade: string, descricao: string, triagem: Triagem) => Promise<void>;
  abrirOSDoPlano: (planoId: string) => Promise<string | undefined>;
  registrarMelhoria: (ativoCodigo: string, oQue: string, como: string, ganho?: string, foto?: File) => Promise<void>;
  registrarLeitura: (ativoCodigo: string, parametroId: string, valor: string) => Promise<void>;
  enviarDocumento: (referencia: string, email: string) => Promise<void>;
  marcarNotificacaoLida: (id: string) => void;
}

const Contexto = createContext<Loja | null>(null);

const ROTULO_EVIDENCIA: Record<MomentoEvidencia, string> = {
  entrada: 'Foto na entrada · como encontrou',
  durante: 'Foto durante o serviço',
  apos: 'Foto após a manutenção · como ficou',
};

export function ProvedorTecnico({ children }: { children: ReactNode }) {
  const [dados, setDados] = useState<PainelTecnico | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [nav, setNav] = useState<Navegacao>(() => navegacaoTecnicoDaRota(window.location.pathname));
  const [historicoNav, setHistoricoNav] = useState<Navegacao[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    apiTecnico.painel()
      .then(setDados)
      .catch((e: Error) => setErro(e.message))
      .finally(() => setCarregando(false));
  }, []);

  const mostrarAviso = useCallback((texto: string) => {
    setAviso(texto);
    window.setTimeout(() => setAviso(null), 4200);
  }, []);

  const ir = useCallback((tela: Tela, id?: string) => {
    setHistoricoNav((h) => [...h.slice(-19), nav]);
    const next = { tela, id };
    setNav(next);
    window.history.pushState({ vorqixTecnico: true }, '', `${rotaTecnicoPara(next)}${window.location.search}${window.location.hash}`);
    window.scrollTo({ top: 0 });
  }, [nav]);

  const voltar = useCallback(() => {
    const anterior = historicoNav[historicoNav.length - 1];
    if (anterior) {
      setNav(anterior);
      setHistoricoNav(historicoNav.slice(0, -1));
      window.history.replaceState({ vorqixTecnico: true }, '', `${rotaTecnicoPara(anterior)}${window.location.search}${window.location.hash}`);
    }
  }, [historicoNav]);

  useEffect(() => {
    const syncRoute = () => {
      setNav(navegacaoTecnicoDaRota(window.location.pathname));
      setHistoricoNav([]);
    };
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  const atualizarOS = useCallback((numero: string, mudanca: Partial<OrdemServico>) => {
    setDados((d) => d && ({
      ...d,
      ordens: d.ordens.map((os) => (os.numero === numero ? { ...os, ...mudanca } : os)),
    }));
  }, []);

  const osAtual = useCallback(
    (numero: string) => dados?.ordens.find((o) => o.numero === numero),
    [dados],
  );

  const loja = useMemo<Loja>(() => ({
    dados, carregando, erro, nav, ir, voltar, aviso, mostrarAviso, atualizarOS,

    async iniciarOS(numero, preparacao, fotoEntrada) {
      await apiTecnico.iniciarOS(numero, preparacao);
      const os = osAtual(numero);
      atualizarOS(numero, {
        situacao: 'em-execucao', iniciadaEm: new Date().toISOString(), pausaMotivo: undefined,
        evidencias: fotoEntrada && os
          ? [...os.evidencias, { id: `ev-${Date.now()}`, momento: 'entrada', rotulo: ROTULO_EVIDENCIA.entrada, quando: new Date().toISOString() }]
          : os?.evidencias,
      });
      mostrarAviso('Execução iniciada.');
    },

    async pausarOS(numero, motivo) {
      await apiTecnico.pausarOS(numero, motivo);
      atualizarOS(numero, { situacao: 'pausada', pausaMotivo: motivo });
      mostrarAviso('OS pausada. PCM notificado.');
    },

    async retomarOS(numero, motivo) {
      await apiTecnico.retomarOS(numero, motivo);
      atualizarOS(numero, { situacao: 'em-execucao', pausaMotivo: undefined, faltaPeca: undefined });
      mostrarAviso(`Execução retomada: ${motivo}`);
    },

    async finalizarOS(numero, parecer, resultado, fotoApos) {
      const os = osAtual(numero);
      if (fotoApos && os && !os.evidencias.some((e) => e.momento === 'apos')) {
        await apiTecnico.registrarEvidencia(numero, 'apos');
      }
      await apiTecnico.finalizarOS(numero, parecer, resultado);
      if (!os) return;
      const evidencias = fotoApos && !os.evidencias.some((e) => e.momento === 'apos')
        ? [...os.evidencias, { id: `ev-${Date.now()}`, momento: 'apos' as const, rotulo: ROTULO_EVIDENCIA.apos, quando: new Date().toISOString() }]
        : os.evidencias;
      // Finalizou, virou documento. Sem assinatura exigida: documento final.
      // Com assinatura: em revisão até completar.
      atualizarOS(numero, {
        parecer, resultado, evidencias, concluidaEm: new Date().toISOString(),
        situacao: assinaturaCompleta(os) ? 'concluida' : 'em-revisao',
        ajustePedido: undefined,
      });
      mostrarAviso(assinaturaCompleta(os)
        ? 'Serviço finalizado. Documento gerado.'
        : 'Serviço finalizado. Documento em revisão, aguardando assinatura.');
    },

    async adicionarEvidencia(numero, momento) {
      await apiTecnico.registrarEvidencia(numero, momento);
      const os = osAtual(numero);
      if (!os) return;
      atualizarOS(numero, {
        evidencias: [...os.evidencias, {
          id: `ev-${Date.now()}`, momento, rotulo: ROTULO_EVIDENCIA[momento],
          quando: new Date().toISOString(),
        }],
      });
      mostrarAviso(`${ROTULO_EVIDENCIA[momento]} registrada.`);
    },

    async usarMaterial(numero, materialId, delta) {
      const os = osAtual(numero);
      const material = dados?.materiais.find((m) => m.id === materialId);
      if (!os || !material) return;
      const atual = os.materiaisUsados.find((m) => m.materialId === materialId);
      const novaQtd = Math.max(0, (atual?.quantidade ?? 0) + delta);
      if (delta > 0 && material.estoque <= 0) return;
      await apiTecnico.usarMaterial(numero, materialId, novaQtd);
      setDados((d) => d && ({
        ...d,
        materiais: d.materiais.map((m) => (m.id === materialId ? { ...m, estoque: m.estoque - delta } : m)),
        ordens: d.ordens.map((o) => {
          if (o.numero !== numero) return o;
          const usados = novaQtd === 0
            ? o.materiaisUsados.filter((m) => m.materialId !== materialId)
            : atual
              ? o.materiaisUsados.map((m) => (m.materialId === materialId ? { ...m, quantidade: novaQtd } : m))
              : [...o.materiaisUsados, {
                  materialId, codigo: material.codigo, nome: material.nome,
                  quantidade: novaQtd, unidade: material.unidade,
                }];
          return { ...o, materiaisUsados: usados };
        }),
      }));
    },

    async faltaPeca(numero, peca, previsao) {
      await apiTecnico.registrarFaltaPeca(numero, peca, previsao);
      atualizarOS(numero, {
        situacao: 'pausada', pausaMotivo: `Falta de peça: ${peca}`,
        faltaPeca: { peca, previsao },
      });
      mostrarAviso('Falta de peça registrada. PCM notificado e OS pausada.');
    },

    async pecaChegou(numero, motivo) {
      await apiTecnico.registrarEntradaPeca(numero, motivo);
      atualizarOS(numero, { situacao: 'em-execucao', pausaMotivo: undefined, faltaPeca: undefined });
      mostrarAviso(`Peça registrada. Execução retomada: ${motivo}`);
    },

    async chamarEquipe(numero, pessoa) {
      await apiTecnico.chamarEquipe(numero, pessoa);
      const os = osAtual(numero);
      if (os && !os.equipe.includes(pessoa)) atualizarOS(numero, { equipe: [...os.equipe, pessoa] });
      mostrarAviso(`${pessoa} chamado para a equipe. PCM aprova.`);
    },

    async repassarOS(numero, pessoa, motivo, detalhe) {
      await apiTecnico.repassarOS(numero, pessoa, motivo, detalhe);
      mostrarAviso(`Repasse para ${pessoa} solicitado. Até o PCM aprovar, a OS continua sua.`);
    },

    async fimDeTurno(numero, feito, falta) {
      await apiTecnico.fimDeTurno(numero, feito, falta);
      atualizarOS(numero, { situacao: 'pausada', pausaMotivo: 'Passagem de turno' });
      mostrarAviso('Passagem de turno registrada para o próximo técnico.');
    },

    async reagendarOS(numero, quando, motivo) {
      await apiTecnico.reagendarOS(numero, quando, motivo);
      mostrarAviso(`Reagendamento para ${quando} solicitado ao PCM.`);
    },

    async registrarOcorrencia(ativoCodigo, especialidade, descricao, triagem) {
      const nova = await apiTecnico.registrarOcorrencia({ ativoCodigo, especialidade, descricao, triagem });
      const equipamento = dados?.equipamentos.find((e) => e.codigo === ativoCodigo);
      setDados((d) => d && ({
        ...d,
        ocorrencias: [{ ...nova, ativoNome: equipamento?.nome ?? '' }, ...d.ocorrencias],
      }));
      mostrarAviso(`Ocorrência ${nova.numero} registrada. Em triagem do PCM.`);
    },

    async abrirOSDoPlano(planoId) {
      const plano = dados?.planosHoje.find((p) => p.id === planoId);
      if (plano?.osNumero) return plano.osNumero;
      const os = await apiTecnico.abrirOSDoPlano(planoId);
      return os.numero;
    },

    async registrarMelhoria(ativoCodigo, oQue, como, ganho, foto) {
      const nova = await apiTecnico.registrarMelhoria({ ativoCodigo, oQueMelhorou: oQue, comoFicou: como, ganho, foto });
      const equipamento = dados?.equipamentos.find((e) => e.codigo === ativoCodigo);
      setDados((d) => d && ({
        ...d,
        melhorias: [{ ...nova, ativoNome: equipamento?.nome ?? '' }, ...d.melhorias],
      }));
      mostrarAviso('Melhoria registrada. Conta para você e virou documento.');
    },

    async registrarLeitura(ativoCodigo, parametroId, valor) {
      await apiTecnico.registrarLeitura(ativoCodigo, parametroId, valor);
      setDados((d) => d && ({
        ...d,
        equipamentos: d.equipamentos.map((e) => e.codigo !== ativoCodigo ? e : {
          ...e,
          parametros: e.parametros.map((p) => (p.id === parametroId ? { ...p, valor } : p)),
        }),
      }));
      mostrarAviso('Leitura registrada.');
    },

    async enviarDocumento(referencia, email) {
      await apiTecnico.enviarDocumentoEmail(referencia, email);
      mostrarAviso(`Documento enviado para ${email}.`);
    },

    marcarNotificacaoLida(id) {
      void apiTecnico.marcarNotificacaoLida(id);
      setDados((d) => d && ({
        ...d,
        notificacoes: d.notificacoes.map((n) => (n.id === id ? { ...n, lida: true } : n)),
      }));
    },
  }), [dados, carregando, erro, nav, ir, voltar, aviso, mostrarAviso, atualizarOS, osAtual]);

  return <Contexto.Provider value={loja}>{children}</Contexto.Provider>;
}

export function useTecnico(): Loja {
  const loja = useContext(Contexto);
  if (!loja) throw new Error('useTecnico fora do ProvedorTecnico');
  return loja;
}
