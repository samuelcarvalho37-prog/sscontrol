# VORQIX — PAINEL DA PLATAFORMA · MOCKUP v7 QUE FECHA A VERSÃO 2.0 · ESPECIFICAÇÃO DE REPLICAÇÃO (mockup aprovado = fonte da verdade visual)

REGRA Nº 1 — TEMA CLARO ÚNICO
- Somente tema claro em todo o sistema. Proibido tema escuro, proibido prefers-color-scheme, proibido fundo preto vazando de outro painel.
- color-scheme: light. A função de tema continua existindo; em Configurações > Aparência, escolher Escuro mostra apenas: “Novos temas serão adicionados em breve.” Nunca aplica escuro.
- A única área escura é a lateral azul-marinho, porque o mockup manda. Todo o resto é claro.

BIBLIOTECA DE ÍCONES — LUCIDE, SÓ ELA
- Pacote: lucide-react (no mockup os SVGs do Lucide vão embutidos; mesma biblioteca, mesmos nomes, mesmo traço).
- Nenhum glifo de texto, nenhum emoji como ícone, nenhuma outra família misturada.
- Traço (strokeWidth) 2 em tudo. Tamanhos: 18px navegação lateral, 16px botões e selos, 19px ícone de módulo, 21px barra inferior do celular.
- Ícones somados depois: wallet, receipt, clock, trending-up, users, database, map-pin, eye, lock, calendar, download, globe, smartphone, fingerprint, phone, webhook, radio, tractor, sprout, mail, archive, check-check, server, wifi, link, refresh-cw, megaphone, target, calendar-clock. A lista completa e fechada vai no inventário no fim desta especificação.

TOKENS EXATOS (não inventar cor fora daqui)
- Fundo #f2f5f9 · Cartão/container de conteúdo #ffffff (branco, sempre) · Borda #e1eaf2 · Borda forte #c8d7e8 · Texto #10233b · Secundário #54687f · Fraco #7d90a9
- Azul de ação #0b5ed7 · Hover/texto #0a4cb0 · Azul suave #e7f0fd · Lateral #0b1f3a · Cartão da lateral #132c50
- Verde #0c7a4c/#e2f3ea · Âmbar #96600a/#fdf0d3 · Vermelho #c22e3a/#fde8ea · Violeta #6447c4/#efeafd · Verde-azulado #0b7285/#e0f2f5
- Raio: cartão 16px, controle 10px, selo 999px. Sombra do cartão: 0 1px 2px rgba(16,35,59,.04). Fonte Inter 400/500/600/700/800 (Google Fonts), base 14px/1.45, título de página 22px/800 com letter-spacing -0.02em, título de cartão 15px/800, subtítulo 13.5px #54687f. Números tabulares (font-variant-numeric). Código/chave em JetBrains Mono 12px. Foco visível: outline 3px rgba(11,94,215,.28).

ESTRUTURA
- Lateral fixa de 252px azul-marinho #0b1f3a, compacta, SEM barra de rolagem visível (scrollbar oculta). Marca: quadrado 34px raio 9px azul #0b5ed7 com V branco 800 + VORQIX 17px/800 letter-spacing .06em + Painel da Plataforma 11.5px #7e93b3. Cartão de ambiente #132c50 raio 12px: ponto verde 8px + Homologação · vX.Y.Z + API 2.0.0 · schema postgres-0082. Item de menu: altura mínima 40px, raio 10px, ícone 18px, texto 13.5px/600 #b9c8dd; ativo fundo rgba(255,255,255,.11), texto branco e barra de 3px #4d94f5 à esquerda; hover rgba(255,255,255,.06). Rodapé: avatar 34px azul + nome 13px/700 + cargo 11.5px.
- Grupos na direção da venda: Venda e empresas (Visão geral, Solicitações com contagem de novas + fechadas aguardando ativação, Marketing com contagem de rechamadas vencidas/de hoje, Empresas com total) · Equipe e suporte (Equipe, Chamados, Notificações) · Catálogo e dinheiro (Financeiro, Planos, Módulos e integrações com total de módulos, Permissões) · Sistema (Atualizações, Auditoria, Configurações). Contagem de alerta: fundo rgba(240,86,79,.22), texto #ffd9d6; contagem normal: fundo rgba(255,255,255,.14).
- Celular: barra inferior Início / Solicitações (com contagem) / Empresas / Mais. Chamados e o resto vivem no Mais.
- Barra superior branca translúcida rgba(255,255,255,.92) com blur, 60px, borda inferior #e1eaf2: caminho 15px/700, busca global Ctrl+K (empresa, solicitação, marketing, equipe, chamado, fatura, serviço, módulo, tratativa, tela), sino com ponto vermelho de não lidas, botão Especificação azul-marinho. Conteúdo: padding 28px 24px 96px, largura máxima 1280px. Cartão branco raio 16px, borda #e1eaf2; respiro interno 20px; cabeçalho de cartão 18px 20px 0. Botão primário azul #0b5ed7 (hover #0a4cb0), altura 40px, raio 10px, texto 13.5px/700, ícone 16px traço 2.2; botão secundário branco com borda forte. Selo (pill) raio 999px, 11.5px/700, fundo suave + texto forte da mesma família. Campo altura mínima 40px, raio 10px, foco borda azul + anel rgba(11,94,215,.16).
- Conteúdo até 1280px. Tablet ≤1080px grades em 2 colunas. Celular ≤820px: barra inferior Início/Solicitações/Empresas/Mais, tabela vira cartão, funil em 2x2, zero rolagem lateral.

FINANCEIRO E CHECKOUT (o coração da v2)
- Receita não é só mensalidade: serviço avulso (visita técnica, implantação assistida, treinamento, migração, hora de suporte, integração, auditoria) tem catálogo próprio com preço e unidade, editável e criável.
- Checkout (Nova cobrança): empresa, itens misturáveis na mesma fatura (serviço avulso / mensalidade do plano / módulo add-on), quantidade, valor unitário editável, data da visita quando o item é visita técnica, desconto %, Pix/boleto/cartão com parcelas, vencimento, observação e resumo ao vivo (subtotal, desconto, total) em cartão azul-marinho.
- Gerar fatura cria FAT-AAAA-NNNN pendente, agenda a visita, libera módulo add-on comprado, notifica o TI e entra na Auditoria.
- Faturas com filtro por situação (pendente/atrasada/paga/cancelada), detalhe com itens, marcar paga, cobrar de novo, cancelar.
- Visão geral e Financeiro mostram gráfico de 6 meses separando mensalidade (azul) de avulso (verde), KPIs de recorrente, recebido, a receber e atrasado.

CATÁLOGO DE MÓDULOS — 31 MÓDULOS, 6 CATEGORIAS (inclui VORQIX Agro)
- Operação, Manutenção planejada, Qualidade e segurança, Gestão, Integrações, Avançados.
- Cada módulo: nome, descrição operacional, chave de capacidade, quem enxerga a tela, preço de add-on mensal fora do plano, dependência (ex.: Preditivo precisa de Parâmetros; IA precisa de Triagem; Guia precisa de Checklists).
- Tela de Módulos: busca, filtro por categoria com contagens, cartões por categoria, detalhe do módulo (planos, empresas, preço editável) e Novo módulo.
- Na empresa: módulos agrupados por categoria com busca; fora do plano libera como add-on cobrado (gera fatura) ou exceção gratuita registrada; dependência faltante oferece liberar os dois juntos.
- Os 5 que faltavam continuam no catálogo: Planos preventivos, Parâmetros, Documentos, Guia de como fazer e Melhorias.

PLANOS CRIÁVEIS
- Criar plano do zero (nome, descrição de venda, preço, teste, limites, módulos por categoria, TI edita permissões), duplicar plano existente, arquivar (só sem empresa no plano) e editar tudo.
- Cartão do plano mostra receita mensal do plano, empresas, limites e módulos inclusos em selos.

CHAMADOS COM ALERTA
- Tipos: Suporte, Troca de senha/reset, Liberação de módulo, Financeiro, Incidente, Visita técnica, Acesso e permissão, Treinamento, Melhoria — filtro em pílulas com contagem por tipo + prioridade + busca.
- Principais agora no topo: críticos, troca de senha aguardando, SLA vencendo, sem resposta — clicáveis, filtram a fila.
- Cada chamado: SLA de resposta, tempo esperando, responsável (Suporte/Financeiro/Implantação/Produto), botão Alertar responsável.
- Regras de alerta ligáveis: crítico novo, reset, SLA vencendo, financeiro com fatura atrasada; canais e-mail e WhatsApp.

PERMISSÕES AUTOEXPLICATIVAS — NENHUMA TELA MORTA
- Os 4 níveis explicados em cartão próprio: Ver (só enxerga), Operar (trabalha no escopo), Gerenciar (configura para os outros), Sensível (custo, senha alheia, backup).
- Simulador de perfil (Técnico, PCM, TI, Qualidade, Segurança, Produção): a matriz marca ligado/desligado para aquele perfil.
- Cada um dos 16 recursos tem descrição em linguagem de operação e, ao tocar, abre o que cada nível libera NAQUELE recurso, com exemplo concreto. 55 capacidades operacionais; nível sem ação própria aparece como “não existe”, nunca como interruptor morto.

ATUALIZAÇÕES — PUBLICAR PUXA O QUE MUDOU
- API já está na 2.0.0; frentes na 1.4.0. A nova cara é a 2.0.0: publicar alinha frentes e API.
- Tela detecta as mudanças desde a última versão (tela nova, correção, melhoria, API) em checklist; tipo de atualização (nova versão/melhoria/correção) calcula o número; destino (todas / só homologação / homologação + teste).
- Publicar: sobe a versão no ambiente, no histórico e na saúde do sistema, notifica os TIs, entra na Auditoria. Rollback por versão anterior, testado, sem apagar dado.

CONFIGURAÇÕES COM CARA DE PAINEL ADMINISTRATIVO
- Subnavegação própria: Geral, Aparência, Conta e segurança, Equipe da Plataforma, Cobrança (Pix/boleto/cartão, vencimento, juros, régua, suspensão por atraso), Alertas e notificações, Integrações e API (chave, rotação, webhooks), Backup e dados.
- Toda configuração é interruptor ou campo de verdade, com efeito e registro na Auditoria. Nada de tela parada.

REGRAS DO PRODUTO
- Plataforma é dona de módulos, planos, preços, serviços e do catálogo de permissões. TI só ajusta o liberado.
- Cadeia: Plataforma libera (plano, add-on ou exceção) → TI concede a capacidade → tela aparece no perfil. Desligar some a tela e guarda o histórico.
- Plano básico não edita permissões. Reset do TI só via suporte aprovado, senha temporária de uso único.
- Notificação: destinatário marcado sempre recebe; escopo é filtro secundário.
- Plataforma em subdomínio próprio. Toda ação (cobrança, liberação, plano, alerta, publicação, configuração) entra na Auditoria.

SAÚDE DOS MÓDULOS E TRATIVA POR EMPRESA (o dado técnico que faltava)
- Dentro de cada empresa, aba Tratativa: travamento, erro da API e ociosidade detectados automaticamente por empresa e por módulo, antes de virar reclamação.
- Cada tratativa detalha com dado da API: rota e método (ex.: GET /v1/maintenance/operator-actions), capacidade exigida, p95 atual vs normal, % de 5xx/timeout, volume de requisições, ociosidade/fila, última resposta normal, causa provável e evidência (log resumido). Fonte real: GET /v1/admin/monitoring + telemetria por rota/tenant.
- Regras de detecção: p95 acima de 3 s por 5 min; 5xx/timeout acima de 10% em 1 h; 403 repetido por capacidade faltando; ociosidade além do esperado para o turno com operação rodando.
- Fluxo da tratativa: detectado → assumir (dono) → diagnóstico da API → chamado vinculado → avisar o TI → retestar a rota → resolver só com métrica normal. Tudo na auditoria e no centro de notificações.
- Visão geral mostra saúde dos módulos; cartão do módulo no catálogo e linha do módulo na empresa mostram tratativa aberta; empresa tem nota de saúde 0–100.

EDITAR A EMPRESA E GERENCIAR O ACESSO DO TI
- Aba Dados da empresa: nome fantasia, razão social, CNPJ vinculado, CPF do responsável, segmento, cidade, endereço, e-mail principal, telefone e TI. Tenant é identidade técnica e não muda.
- CNPJ, CPF e e-mail são sensíveis: troca exige motivo, confirmação, aviso ao e-mail antigo e registro antes/depois na auditoria. E-mail novo só recebe senha/cobrança depois de confirmar o link.
- Senha do TI: gerar aleatória manda direto para o e-mail de quem criou/administra. Não existe tela para ver a senha gerada — nem a Plataforma vê.
- TI esqueceu: ele pede pelo suporte → recebe token na notificação e no e-mail dele → informa o token → Plataforma confirma (3 tentativas, validade 30 min) → só então redefine, revoga sessões e obriga troca. Token errado não altera nada.

PERMISSÕES DENTRO DA EMPRESA
- Matriz sempre no contexto de uma empresa: plano ativo, módulos liberados, recursos bloqueados por módulo não liberado e se o TI daquele plano edita permissões.
- Célula bloqueada ≠ desligada: bloqueada é módulo fora da empresa (liberar módulo primeiro); desligada é capacidade que o TI pode ligar. Toque na célula liga/desliga para o perfil naquela empresa e notifica os destinatários.
- Cada recurso mostra rota real da API, impacto de desligar e o que cada nível libera com exemplo. Aba Permissões dentro da empresa resume o que está ativo nela.

CENTRO DE NOTIFICAÇÕES
- Notificação não é sininho fraco: é centro próprio onde cai tudo — chamado (aberto e resolvido), tratativa, token/reset, fatura, módulo liberado, teste vencendo e sistema.
- Filtros por tipo, não lidas e críticas, busca, contadores, arquivar e abrir no destino certo. Sino da barra superior é prévia do centro com o total não lido.

AUDITORIA COMPLETA
- Filtro por categoria e empresa, busca por ação/pessoa/rota, contadores e detalhe por registro: antes/depois, quem foi alertado, rota da API usada, origem e empresa.
- Registra ação, acesso consultado e alerta. Exportação CSV real. Senha nunca entra na trilha.

INTEGRAÇÕES E VORQIX AGRO
- Tela própria: API pública por empresa (chave, escopo, uso), webhooks com log de entrega e reenvio, ERP/MES, WhatsApp/e-mail, SSO, sensores/monitoramento, BI/exportação e e-mail transacional. Testar conexão e ligar/desligar com auditoria.
- VORQIX Agro é a vertical agroindustrial: fazenda/talhão/safra, frota agrícola com horímetro, insumo e OS de campo, offline no campo.
- Ativação em dois modos: Somente Agro (base mínima de equipamentos/cadastros, solicitações e turno entra junto — dá para ativar só o Agro) ou Agro + manutenção industrial completa. Ativar gera cobrança, libera módulos, notifica e audita.

DIREÇÃO — VENDA PRIMEIRO (o coração da v4)
- O que importa primeiro é venda: quanto mais solicitação de análise entra e gente circula testando, melhor. O painel abre nessa direção, não na operação.
- Quando uma pessoa fecha um plano, a primeira coisa que aparece na Plataforma é a EMPRESA QUE SOLICITOU: tela Solicitações (clientela), antes de Empresas.
- Funil com contagem e valor em R$/mês por etapa, clicável, na Visão geral e em Solicitações: Nova solicitação → Em análise (demonstração) → Proposta enviada → Fechou — ativar → Empresa ativada. Perdida com motivo registrado.
- Cada solicitação: empresa, segmento, cidade, contato, e-mail, telefone, plano de interesse com preço, usuários/equipamentos estimados, origem (site, WhatsApp, indicação, visita), intenção, próximo passo, histórico e trilha de etapas.
- Ações por etapa: agendar análise (quando, como, o que mostrar), enviar proposta, marcar que fechou, marcar perdida com motivo, registrar solicitação manual. Solicitação nova e fechamento alertam na hora no centro de notificações (tipo Vendas) e entram na auditoria (categoria Vendas e ativação).
- Visão geral lidera com o funil da clientela, conversão do mês, receita em negociação e KPIs de venda; Atenção agora começa por quem fechou e pelas solicitações novas.

ATIVAÇÃO GUIADA — FECHOU, ATIVA
- Fechou o plano → botão Ativar plano e empresa abre assistente em 3 passos: 1) plano fechado (trocável), empresa nasce ativa/implantação/teste, desconto negociado; 2) módulos da empresa: padrão do plano já marcado, personalização do jeito da empresa (ligar fora do plano = add-on cobrado na fatura; desligar padrão = exceção registrada; dependência entra junto); 3) TI e e-mail de acesso, resumo com total ao vivo e ativar.
- Ativar cria a empresa com plano e módulos configurados, gera a primeira fatura (plano + personalizações, com desconto), envia o acesso ao TI por e-mail (senha nunca aparece), marca a solicitação como ativada, notifica e audita. Cai direto na aba Módulos da empresa nova.
- Rota real: POST /v1/platform/leads, GET/PATCH /v1/platform/leads/:id, POST /v1/platform/companies a partir da solicitação.

MÓDULOS E INTEGRAÇÕES JUNTOS, GUIADOS
- Não são telas separadas: Módulos e integrações é uma tela só, com abas Catálogo de módulos | Integrações e Agro. Módulo e integração trabalham juntos porque é ali que se coloca o dado da empresa.
- Dentro da empresa, aba Módulos abre com as integrações dela (API, webhooks, sensores, Agro) e o caminho guiado de configurar com teste de conexão antes de valer. Integração que para nasce tratativa dentro da empresa.
- Configurações > Integrações e API continua existindo como visão administrativa da mesma coisa, sem duplicar regra.

TRATATIVA GUIADA — SUPORTE EFICIENTE TEM ORDEM
- Dentro da tratativa, passos numerados na ordem, sem pular: 1) Chamado aberto (primeiro cai o chamado; empresa acompanha por ele); 2) Onde o erro aconteceu, com dado da API (rota, p95, erro, causa provável — quem trabalha entra com conhecimento prévio); 3) Voltar no backup anterior; 4) Reiniciar o módulo (reset); 5) Retestar e fechar com o TI avisado.
- Backup: lista de cópias com data e integridade; restaurar é conferido e registro posterior fica em quarentena para revisão, nada apagado sem olhar. Se a empresa NÃO tem backup, o passo trava em vermelho: criar backup agora e seguir para o reset — nunca fingir que voltou no tempo.
- Reset do módulo: só processo, cache e fila daquele módulo naquela empresa, com confirmação explícita de que NÃO afeta o banco de dados da empresa (OS, documento, histórico e cadastro intactos) e não toca outro módulo nem outra empresa. Rota real: POST /v1/platform/companies/:id/modules/:moduleId/reset; backup: GET/POST /v1/admin/backups e POST /v1/admin/backups/:id/restore.
- Fechar sem tratar é proibido: resolver exige backup restaurado ou reset feito (exceção: causa é liberação de módulo, aí libera e retesta). Chamado vinculado mostra a tratativa guiada e leva direto para ela.
- Centro de notificações continua recebendo tudo: solicitação nova, plano fechado, empresa ativada, chamado, tratativa, reset de senha, fatura e sistema. Visita pedida entra como chamado tipo Visita e cai no centro.

ANÁLISE DA EMPRESA NOVA — CHAT, DOCUMENTO-BASE E PLANO PRÉ-INICIAL (o coração da v5)
- Fluxo: empresa no site clica em solicitar análise → solicitação chega na Plataforma e a equipe é avisada (centro de notificações + Atenção agora: “alguém esperando análise”) → contato pelo CHAT da própria solicitação, avisando que foi ouvida e que em instantes retornamos → pelo chat combina dia e hora da reunião/análise e pede a documentação mínima → envia o documento-base → empresa preenche → sistema analisa e indica o plano → proposta pelo chat → fechou → ativação guiada com a combinação analisada.
- E-mail é exceção: só entra se a empresa solicitar (marcador por solicitação “chat + e-mail (pediu)”). Padrão é só chat. Documento, proposta e avisos seguem essa regra.
- Registrar solicitação manual continua: quem não conseguiu pelo site pede para alguém, a Plataforma registra com o dado básico, CRIA A CONTA BÁSICA da pessoa e pede a análise/reunião. Origens: manual, WhatsApp, telefone, indicação, visita, site.
- Acompanhar dados da solicitação: contato, canal, reunião combinada, estado do documento-base, respostas (motivo, renda mensal em faixa, controle hoje, sim/não), plano indicado, chat completo e histórico. Tudo acompanhável num lugar só.
- Documento-base: modelo PADRÃO e versionado, mora em Módulos e integrações > Documento-base de análise (terceira aba, junto dos módulos que ele liga). Conteúdo: dados básicos (empresa/CNPJ, segmento/cidade, contato, para que necessita do sistema, renda/faturamento mensal em faixa, funcionários/usuários, equipamentos/plantas, como controla hoje) + perguntas SIM/NÃO agrupadas, cada “sim” mapeado para o(s) módulo(s) que liga, com o porquê em linguagem de operação.
- Atualizar o modelo gera versão nova (vN+1) com o que mudou registrado e REENVIA pelo chat para quem ainda está preenchendo; quem já devolveu mantém a versão respondida. Baixar modelo gera o arquivo do documento. Testar qualificação abre a análise com respostas de exemplo editáveis.
- Análise: respostas sim/não + usuários + equipamentos + faixa de renda → capacidade/porte da empresa (0–100) e módulos desejados (críticos sempre + “sim” + dependências). Se a combinação cabe num plano padrão dentro dos limites, indica esse plano (ex.: Profissional); se não cabe, indica PERSONALIZADO (base mais próxima + add-ons fora da base, preço somado). A indicação mostra o porquê, resposta por resposta.
- Na análise, sim/não é editável e a indicação recalcula na hora. Módulo opcional que a empresa não quer: desmarca, desativa e ela trabalha normalmente (registrado como desativado a pedido). Módulo CRÍTICO (Ordens de serviço, Solicitações e triagem, Equipamentos e QR) é o próprio sistema: desativar dispara aviso vermelho “sem isto a empresa fica sem o sistema” e barra salvar/proposta/ativação até reativar. A mesma regra vale ao desligar módulo crítico dentro de uma empresa ativa (confirmação explícita).
- Enviar proposta monta o plano pré-inicial e manda pelo chat o plano indicado com valor e módulos (e o que ficou desativado a pedido). Fechou → ativação guiada nasce com a combinação analisada, não com o padrão genérico do plano.
- Estados do documento por solicitação: não enviado → enviado/aguardando retorno → voltou preenchido (alerta no centro e na Visão geral) → analisado. Reenviar e pedir documento atualizado são ações do acompanhamento.
- IA depois: a indicação de hoje é regra determinística sobre as respostas; a IA entra sobre os mesmos dados (documento, chat, histórico) sem mudar o fluxo nem as telas.
- Rotas reais: POST /v1/platform/leads (site/manual), POST /v1/platform/leads/:id/messages (chat), GET/PUT /v1/platform/analysis-template (modelo versionado), POST /v1/platform/leads/:id/analysis-document (enviar/reenviar), POST /v1/platform/leads/:id/analysis-document/return, POST /v1/platform/leads/:id/analysis (respostas → plano pré-inicial).

EQUIPE DA PLATAFORMA — PESSOA, NÍVEL, EMPRESA E AUTHENTICATOR (o coração da v6)
- Quem trabalha com a Plataforma tem cadastro próprio. O login administrador geral fica sempre com a gente e é o único com o painel inteiro; ninguém da equipe vê tudo, justamente para não fazer nada errado sem querer.
- Cadastro da pessoa: nome + código identificador (ex.: EQ-002) vinculado ao Google Authenticator dela. A partir do código gera o e-mail temporário de acesso (eq002@acesso.vorqix.com.br). Não é e-mail pessoal e não é senha da Plataforma.
- Entrada: o computador fica reconhecido (abriu, já sabe quem é, sem digitar e-mail/senha), mas abrir o painel pede o código de 6 dígitos do Google Authenticator. Só entra com o código. Ação sensível (reset, backup, publicação, dado sensível) pede o código de novo. 3 erros seguidos travam e avisam o admin.
- Sem vincular o Authenticator, a pessoa fica 'aguardando Authenticator' e não entra. Desvincular, suspender ou revogar sessões corta a entrada na hora.
- Excluir a pessoa apaga o e-mail temporário, desvincula o Authenticator, revoga as sessões e encerra o acesso na hora. Acesso só enquanto trabalha com a gente, por confiabilidade. Empresas e fila dela ficam sem responsável até demandar outra pessoa; o histórico do trabalho continua na auditoria com o nome dela.
- Gerar novo código (suspeita de vazamento) apaga código e e-mail antigos e exige vincular o Authenticator de novo.
- Distribuição por empresa conforme a demanda: uma pessoa cuida de 1 empresa, outra de 2, outra tem capacidade para 5. Cada empresa tem uma pessoa responsável visível em Empresas, no resumo da empresa e na distribuição da tela Equipe. Empresa sem responsável alerta.
- Funções englobadas pelo nível/tipo de trabalho: N1 Atendimento e mensagens (chat das solicitações, documento-base); N2 Suporte e solicitações (chamado e tratativa guiada das empresas dela); N3 Diagnóstico e código (erro da API, log, causa, tratativa técnica); Comercial (chamadas para a empresa e proposta). O menu, as telas e os dados de cada pessoa são só os do nível dela — o resto nem aparece.
- Dado sensível tem máscara para a equipe: CNPJ, CPF, e-mail do TI, fatura, custo e chave de API fora do nível. Senha nunca aparece para ninguém. Ação fora do nível vira pedido de aprovação ao administrador geral, nunca atalho.
- Ritmo visível: solicitações/chamados respondidos na semana, resolvidas, chamadas registradas, primeira resposta, meta e fila atual de cada pessoa. Quanto mais solicitação responde, melhor — e a distribuição usa essa fila.
- Solicitação, chamado e tratativa têm pessoa responsável nomeada (não só 'Suporte'). Responder, resolver e registrar chamada conta no ritmo dela.
- Refinamento calmo: lateral agrupada em Venda e empresas · Equipe e suporte · Catálogo e dinheiro · Sistema; contagens discretas; mais respiro; menos função jogada na tela. A função continua existindo, agrupada pelo nível de quem usa.
- Rotas reais: POST /v1/platform/team, POST /v1/platform/team/:id/authenticator/enroll, POST /v1/platform/team/:id/authenticator/verify, PATCH /v1/platform/team/:id/companies, POST /v1/platform/team/:id/suspend, DELETE /v1/platform/team/:id (apaga o e-mail temporário e revoga tudo).

MARKETING E REMARKETING — QUEM DESISTIU NÃO SOME (o coração da v7, fecha a 2.0)
- Tela própria Marketing, no grupo Venda e empresas, entre Solicitações e Empresas. Ícone megaphone. Contagem na lateral = rechamadas vencidas + de hoje.
- O que é monitorado: empresa que entrou em contato e voltou atrás; fez o plano/documento e desistiu antes de fechar ou ativar; proposta na mesa sem decisão; sumiu sem responder; teste vencendo; suspensa por vencimento; cancelada (winback); cliente ativo com expansão possível. Cada caso é uma oportunidade com código MKT-NNNN, situação, motivo em linguagem de operação, valor recuperável em R$/mês, canal que ela aceita, consentimento, pessoa responsável, última interação, número de toques e próxima rechamada.
- Rechamada é ação de verdade: Registrar rechamada (canal chat/WhatsApp/ligação/e-mail-se-pediu, resultado respondeu-quer-retomar / pediu-proposta / pediu-depois / sem-resposta / não-quer-mais, próxima data, responsável, observação). Respondeu querendo retomar devolve a solicitação para Em análise (ou Proposta) SEM perder chat, documento-base nem plano indicado, e registra no histórico dela. Empresa suspensa que combina regularizar avisa o Financeiro; o acesso só volta com o pagamento.
- Enviar remarketing: mensagem pronta pela situação (desistiu, proposta parada, sumiu, teste acabando, suspensa, cancelada, expansão), personalizada com nome e empresa, editável antes de enviar. Pelo chat, a mensagem cai no chat da solicitação. E-mail só se a empresa pediu — o sistema barra o contrário.
- Agendar rechamada: hoje/amanhã/semana/mês, canal e responsável. Vencida e de hoje aparecem na Visão geral (Atenção agora, botão Rechamar), no centro de notificações (tipo Marketing e remarketing) e na fila da pessoa responsável (Atendimento N1 e Comercial; os outros níveis nem veem a tela).
- Cadência que não enche: no máximo 1 toque por semana; 3 sem resposta espaça para o mês; pediu para não chamar = não perturbar, sai da cadência na hora, fica registrado e só volta se ela procurar a gente (botão Empresa procurou: reativar).
- Funil do remarketing na tela: Identificada → Rechamada feita → Respondeu → Voltou para a análise → Fechou de novo, com contagem e R$/mês por etapa. KPIs: valor recuperável, rechamadas para agora, voltaram pelo remarketing, desistiu/voltou atrás. Filtros: Todas, Rechamar agora, Desistiu/voltou atrás, Sumiu sem responder, Teste/suspensão/winback, Expansão. Busca por empresa, código ou motivo.
- Integração com o resto: marcar solicitação como perdida cria automaticamente a oportunidade no Marketing com rechamada em um mês; cartão da solicitação perdida/proposta tem botão Rechamar (marketing); tudo entra na Auditoria (categoria Marketing e remarketing) e conta no ritmo de quem fez o toque (ligação conta como chamada).
- Rotas reais: GET/POST /v1/platform/marketing/opportunities, POST /v1/platform/marketing/opportunities/:id/touches, PATCH /v1/platform/marketing/opportunities/:id (agendar, consentimento, responsável).

ENTREGA AO CODEX — FORMATO QUE ELE LÊ MELHOR (decisão registrada)
- Melhor que Word: esta especificação em Markdown (.md) — texto puro, o Codex lê inteiro, copia token, texto e rota sem perder formatação. Botão Baixar especificação (.md) na gaveta Especificação; ou Copiar especificação e colar no prompt.
- Para ele VER a interface: guia visual em HTML (botão Baixar guia visual) — abre no navegador igual ao mockup (cores, cartões brancos, lateral azul-marinho, inventário de telas) e imprime/salva em PDF pelo navegador (Ctrl+P → Salvar como PDF) para anexar. PDF sozinho não basta: ele vê a imagem, mas não copia medida nem texto exato — por isso PDF acompanha o .md, nunca substitui.
- Prints continuam valendo como prova visual tela a tela (Visão geral, Solicitações, Marketing, Empresas, Equipe/Gerenciar equipe com níveis e Vincular Authenticator, Configurações), computador e celular, enviados junto do .md. Mockup baixável como aplicação não é o caminho: o que replica é especificação + prints + comparação tela a tela.
- Ordem de construção para o Codex: 1) tokens, fonte e Lucide; 2) estrutura (lateral, barra superior, celular); 3) telas na ordem da lateral; 4) modais e fluxos; 5) ligar na API onde existe; 6) onde a API não alcança, construir a tela igual e evoluir a API (seção seguinte). Sem inventar cor, ícone, texto ou atalho.

API QUE AINDA NÃO ALCANÇA = EVOLUÇÃO, NÃO ESTORVO (regra do dono do produto)
- O front é construído IGUAL ao mockup mesmo onde a API atual não alcança. Capacidade que falta não autoriza simplificar, esconder ou deformar a tela: a API é modificada para alcançar o sistema, no lugar certo e do jeito certo.
- Evoluções já mapeadas: catálogo da Plataforma com Planos preventivos, Parâmetros, Documentos, Guia e Melhorias como feature liberável (hoje PLANOS/PARAMETROS não existem e o TI fica com checkbox travado); capacidade própria de leitura de Melhorias para o Técnico (hoje o GET exige work-orders.manage e o painel devolve melhorias vazias); gate de Ocorrências reconhecendo as permissões agregadas de Solicitações de OS; triagem estruturada, sugestão do PCM, ganho/foto de melhoria e assinaturas pendentes no payload do Técnico; feed de planos/OS programadas elegíveis ao técnico; leituras de parâmetros com nominal/faixa/tendência autorizadas; documento com download seguro e envio por e-mail pelo técnico; resumo diário do turno; telemetria por rota/tenant para a tratativa; chat e documento-base da solicitação; equipe da Plataforma com código + Authenticator + e-mail temporário; marketing/remarketing (oportunidades, toques, consentimento, agendamento).
- Enquanto a evolução não chega, a tela mostra estado vazio honesto (nunca dado inventado) e a capacidade desligada some da lateral do perfil, guardando o histórico.

COMPARAÇÃO OBRIGATÓRIA
- Igual ao mockup: fundos, hífens, espaçamentos, selos e contagens. Divergência visual reprova, tela por tela, computador e celular.
INVENTÁRIO FECHADO — ÍCONES LUCIDE USADOS (só estes, traço 2)
- activity, archive, arrow-left, badge-check, ban, banknote, bell, blocks, book-open, building-2, calendar, calendar-check, calendar-clock, camera, chart-column, check, check-check, chevron-right, circle-check, clipboard-list, clock, copy, credit-card, database, download, eye, factory, file-text, fingerprint, flask-conical, gauge, globe, history, inbox, info, key-round, layers, layout-dashboard, layout-grid, life-buoy, lightbulb, link, lock, mail, mail-check, map-pin, megaphone, menu, message-square, minus, moon, package, panel-left, pause, pencil, phone, play, plus, radio, receipt, refresh-cw, repeat, rocket, rotate-ccw, ruler, scroll-text, search, send, server, settings, shapes, shield-alert, shield-check, smartphone, sprout, sticky-note, sun, target, timer, tractor, trending-up, triangle-alert, type, users, wallet, webhook, wifi, wrench, x

INVENTÁRIO — TELAS NA ORDEM DA LATERAL (texto exato do menu)
- Venda e empresas: Visão geral · Solicitações · Marketing · Empresas
- Equipe e suporte: Equipe · Chamados · Notificações
- Catálogo e dinheiro: Financeiro · Planos · Módulos e integrações · Permissões
- Sistema: Atualizações · Auditoria · Configurações
- Celular (barra inferior): Início · Solicitações · Empresas · Mais (Marketing, Equipe, Chamados, Centro de notificações, Financeiro, Planos, Módulos e integrações, Permissões, Atualizações, Auditoria, Configurações vivem no Mais).

INVENTÁRIO — TÍTULOS DE PÁGINA (texto exato)
- Visão geral · Solicitações — novos clientes · Marketing e remarketing · Empresas · Equipe da Plataforma · Chamados · Centro de notificações · Financeiro · Planos · Módulos e integrações · Permissões · Atualizações · Auditoria · Configurações

INVENTÁRIO — BOTÕES E AÇÕES PRINCIPAIS (texto exato)
- Solicitações (Visão geral) · Nova cobrança · Financeiro · Registrar solicitação · Documento-base v3 · Responder no chat · Enviar documento-base · Analisar e montar o plano · Marcar que fechou · Ativar plano e empresa · Rechamar (marketing)
- Marketing: Registrar oportunidade · Registrar rechamada · Enviar remarketing · Agendar rechamada · Abrir solicitação · Abrir empresa · Não perturbar · Empresa procurou: reativar
- Equipe: Gerenciar equipe · Cadastrar pessoa · Abrir cadastro · Testar entrada · Ver painel dela · Vincular Authenticator · Sugerir distribuição
- Geral: Especificação · Copiar especificação para o Codex · Baixar especificação (.md) · Baixar guia visual (HTML p/ PDF) · Publicar versão 2.0.0 · Exportar CSV · Marcar todas como lidas

INVENTÁRIO — MÓDULOS DO CATÁLOGO (31, com categoria e preço de add-on)
- Ordens de serviço · Operação · só via plano · ícone clipboard-list · maintenance.workorders.read / operate
- Solicitações e triagem · Operação · só via plano · ícone inbox · maintenance.occurrences.read / report
- Equipamentos e QR · Operação · só via plano · ícone factory · maintenance.assets.read / operate
- Passagem de turno · Operação · só via plano · ícone repeat · maintenance.handover.read / operate
- Paradas e alertas · Operação · R$ 149/mês fora do plano · ícone triangle-alert · maintenance.stops.read / operate
- Checklists e evidências · Operação · R$ 149/mês fora do plano · ícone badge-check · maintenance.checklists.read / operate
- Modo offline do técnico · Operação · R$ 199/mês fora do plano · ícone smartphone · maintenance.offline.sync
- Planos preventivos · Manutenção planejada · R$ 299/mês fora do plano · ícone calendar-check · maintenance.plans.read
- Parâmetros da máquina · Manutenção planejada · R$ 249/mês fora do plano · ícone gauge · maintenance.parameters.read / operate
- Documentos do equipamento · Manutenção planejada · R$ 149/mês fora do plano · ícone file-text · maintenance.documents.read / operate
- Guia de como fazer · Manutenção planejada · R$ 99/mês fora do plano · ícone book-open · maintenance.guides.read
- Melhorias · Manutenção planejada · R$ 99/mês fora do plano · ícone lightbulb · maintenance.improvements.read / report
- Materiais e estoque · Manutenção planejada · R$ 249/mês fora do plano · ícone package · maintenance.materials.read / operate
- Calibração e metrologia · Manutenção planejada · R$ 299/mês fora do plano · ícone ruler · maintenance.calibration.read / operate
- Fornecedores e serviços externos · Manutenção planejada · R$ 199/mês fora do plano · ícone building-2 · maintenance.external.read / operate
- Qualidade e assinaturas · Qualidade e segurança · R$ 199/mês fora do plano · ícone badge-check · maintenance.quality.sign
- Segurança · Qualidade e segurança · R$ 199/mês fora do plano · ícone shield-check · maintenance.safety.sign
- Assinatura eletrônica avançada · Qualidade e segurança · R$ 249/mês fora do plano · ícone file-text · maintenance.signature.sign
- Auditoria e integridade · Qualidade e segurança · R$ 199/mês fora do plano · ícone scroll-text · maintenance.audit.read
- Indicadores PCM · Gestão · R$ 299/mês fora do plano · ícone chart-column · maintenance.indicators.read
- Acompanhamento PCM · Gestão · R$ 249/mês fora do plano · ícone layout-dashboard · maintenance.tracking.read
- Relatórios e exportação · Gestão · R$ 149/mês fora do plano · ícone file-text · maintenance.reports.read
- Custos de manutenção · Gestão · R$ 299/mês fora do plano · ícone banknote · maintenance.costs.read
- Multiplanta e unidades · Gestão · R$ 499/mês fora do plano · ícone building-2 · maintenance.plants.read / operate
- Importação de dados · Integrações · R$ 149/mês fora do plano · ícone package · maintenance.imports.operate
- API e integrações · Integrações · R$ 399/mês fora do plano · ícone blocks · platform.api.keys
- Notificações WhatsApp e e-mail · Integrações · R$ 199/mês fora do plano · ícone bell · platform.notifications.channels
- Monitoramento preditivo · Avançados · R$ 599/mês fora do plano · ícone gauge · maintenance.predictive.read
- IA de triagem e sugestões · Avançados · R$ 499/mês fora do plano · ícone lightbulb · maintenance.ai.assist
- Utilidades e energia · Avançados · R$ 349/mês fora do plano · ícone gauge · maintenance.utilities.read
- VORQIX Agro · Avançados · R$ 899/mês fora do plano · ícone sprout · agro.operations.read / operate

INVENTÁRIO — PLANOS
- Essencial · R$ 890/mês · 15 usuários · 120 equipamentos · teste 14 dias · TI edita permissões: não
- Profissional · R$ 1.490/mês · 40 usuários · 400 equipamentos · teste 14 dias · TI edita permissões: sim
- Completo · R$ 2.490/mês · 120 usuários · 1500 equipamentos · teste 21 dias · TI edita permissões: sim

INVENTÁRIO — NÍVEIS DA EQUIPE DA PLATAFORMA
- Administrador geral · ícone shield-check · áreas: Tudo
- Nível 1 · Atendimento e mensagens · ícone message-square · áreas: Início dela, Solicitações (chat), Marketing (rechamada), Empresas dela, Chamados dela, Notificações
- Nível 2 · Suporte e solicitações · ícone life-buoy · áreas: Início dela, Empresas dela, Chamados, Notificações, Módulos (leitura)
- Nível 3 · Diagnóstico e código · ícone activity · áreas: Início dela, Empresas dela, Chamados técnicos, Notificações, Módulos e integrações, Auditoria (escopo dela)
- Comercial · Chamadas e propostas · ícone phone · áreas: Início dela, Solicitações, Marketing e remarketing, Empresas dela, Chamados comerciais, Notificações