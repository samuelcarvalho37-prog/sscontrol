# Temas do TI e lousa PCM — homologação TOZZI

Base: `qa/homologacao-integrada-20261031`, commit `0c5d32f`.
Branch da correção: `codex/correcao-tema-escuro-homologacao`.

## Integração

Integrar os commits desta branch sobre a homologação integrada. A entrega preserva a lousa executiva do Samuel e corrige o tema das superfícies e interações do TI. Não reintroduzir o acabamento transversal `interface-polish.css` no ponto de entrada de `frontend-gestor`: os componentes do TI e do PCM possuem estilos próprios.

O tema escuro deve cobrir também diálogos que usam portal no `body`, menus, importação, diagnósticos e os estados de seleção, foco, hover e desabilitado. A mudança de tema altera as cores; não deve trocar a estrutura das telas nem suas funções.

No PCM, personalizar deve editar a lousa executiva atual, sem redirecionar para o canvas anterior. As visualizações usam somente os dados recebidos da API; ausência de preço ou de amostra não deve virar dado financeiro ou indicador inventado.

## Avisos do PCM

No TI, em Configurações de acesso, selecionar o perfil PCM e ativar **Avisos → Consultar avisos**, chave `access.get.notifications`, se esse acesso for desejado. Salvar as alterações.

Essa é a permissão efetiva de `GET /v1/notifications`. O nome legado `workflow.notifications.read` não substitui uma permissão granular desativada. Esta entrega não altera permissões persistidas automaticamente.

Sem acesso, mostrar orientação de permissão. Em falha de consulta, mostrar erro e permitir nova tentativa. Somente uma consulta autorizada e concluída sem registros pode mostrar que não há avisos. Não apresentar sucesso/vazio junto de erro.

## Banco e dados

Esta entrega não adiciona migrações, não importa planilhas e não executa seed. Os dados locais da TOZZI são reais e devem ser preservados. `git pull` atualiza código, não transporta o banco local nem os arquivos privados, as credenciais ou os cadastros do ambiente do Natan.

## Conferência visual

Conferir tema claro e escuro em Integridade, Equipes técnicas, Gestão de pessoas, Configurações de acesso, Importação e exportação, Lotes, Criar uma cópia, busca Ctrl+K, gerenciador de janelas e avisos. Testar seletores nativos, campos, hover, seleção, foco e botões desabilitados.

No PCM, alternar tema na página inicial, abrir personalização da própria lousa, alterar um indicador e recarregar para verificar persistência. Conferir filtros por período/equipamento, modos financeiros e estados dos avisos. Build e testes de componente não substituem essa conferência com uma sessão autenticada.

## Validação desta entrega

- Build de `frontend-gestor` concluído.
- Treze testes passaram: acesso à central de avisos, preferências de aparência, dados e estados vazios da lousa, cálculos existentes e separação de experiências por perfil.
- Os arquivos CSS alterados passaram pelo parser PostCSS; `git diff --check` passou.
- A revisão autenticada no Chrome identificou estados residuais na tela de permissões, corrigidos nesta entrega: rodapé, filtro por estado, seleção do perfil e switches.
- A captura da janela do Chrome falhou durante a continuação da revisão. A conferência visual completa das demais janelas e do ciclo de personalização do PCM permanece necessária; não declarar homologação visual total com base apenas no build e nos testes.
- A personalização da lousa fica salva por empresa neste navegador. Não é sincronizada entre dispositivos. Formatos percentuais são oferecidos apenas para disponibilidade; MTTR/MTBF mantêm valores e explicações reais, sem metas artificiais.

## Complemento — divisórias, tela inicial e cópias

As trilhas de alterações de permissões, os filtros da Auditoria e o hover das linhas usam divisórias e superfícies da paleta escura, sem faixas brancas. A camada absoluta de posicionamento das janelas deve permanecer transparente: um fundo opaco nessa camada encobre as boas-vindas quando há zero painéis.

Os diálogos de criar e restaurar cópias são renderizados no `body`, fora das janelas redimensionáveis, para não herdar seu recorte. O cabeçalho e as ações permanecem visíveis e o corpo possui rolagem interna. Opções, seleções e confirmações acompanham o tema. Esta correção não executa criação nem restauração de backups e não altera os dados da empresa.

A logo padrão `vorqix-logo.png` recebe tratamento monocromático e composição de tela no TI escuro, retirando visualmente o retângulo branco do PNG. A regra é restrita ao caminho da marca padrão e não altera logos personalizadas da empresa nem a apresentação no tema claro.

## Refinamento do fluxo PCM

O cabeçalho mantém a mesma estrutura em Início, Manutenção, Acompanhamento e Conta. QR, ferramentas/parâmetros, solicitações/histórico e estoque aparecem no menu Módulos adicionais conforme as permissões das funções existentes. As permissões de operações da API não são, por si só, módulos de navegação; cada função disponibilizada precisa de uma tela registrada e continua protegida no servidor.

Os avisos aparecem logo abaixo do título Visão geral da manutenção, antes dos indicadores. Personalizar lousa ativa o modo de edição no próprio painel. O usuário pode clicar em um card ou selecionar vários e abrir a edição desses indicadores; a edição não exibe os controles dos demais cards. O painel de custos oferece sua escolha de gráfico ou dados técnicos dentro de Editar painel, sem alternador permanente na lousa.

O carregamento de permissões não deve apresentar Nenhum perfil cadastrado antes da resposta da API. Respostas de consultas canceladas não atualizam a matriz nem encerram o carregamento de uma consulta mais recente. Os marcadores visíveis de redimensionamento usam traço fino, preservando a área de interação.

## Edição uniforme por lápis e formatos independentes

Após Personalizar lousa, os controles permanecem discretos: o lápis aparece no hover ou foco de teclado de cada card e painel. Em telas sem hover, ele fica visível durante a edição. O diálogo de um indicador oferece Selecionar mais cards; somente então aparecem as marcações na lousa. A edição conjunta altera formato e cores dos indicadores selecionados, sem modificar os demais.

Custos por linha e mão de obra externa têm apresentações independentes em barras, linha, pizza, rosca, tabela ou valores. Cumprimento de prazo oferece percentual, barras, pizza, rosca, tabela ou valores e pode exibir mês, ano ou ambos. Preventivas/corretivas conserva a série mensal no formato linha; os formatos alternativos comparam os totais dos dois tipos nos seis meses consultados. Atenção do PCM oferece a lista ou a contagem dos itens exibidos; não inventa séries para alertas textuais.

Preferências dos painéis são validadas e persistidas por empresa no navegador, preservando a compatibilidade com a preferência financeira anterior. Pizza/rosca sem total positivo mostram orientação e os valores registrados, sem fatias artificiais. Referências desconhecidas, valores não finitos e negativos não viram custos conhecidos. As referências das linhas e meses permanecem visíveis nas legendas/tabelas.
