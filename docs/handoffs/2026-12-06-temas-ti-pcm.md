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
