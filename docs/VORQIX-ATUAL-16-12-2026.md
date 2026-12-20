# VORQIX — estrutura atual

Atualizado em 16/12/2026. Este documento descreve a estrutura de perfis e o fluxo de produto vigente no checkout. Presença de rota ou código não significa aceite no navegador; o BOB ainda precisa retestar as alterações recentes.

## Produto e perfis

VORQIX é um CMMS para manutenção industrial. A integração com VORQIX Agro é futura e não está implementada neste checkout.

| Perfil atual | Responsabilidade |
| --- | --- |
| Plataforma | Administra tenants, planos, módulos e o catálogo estrutural de capacidades. |
| TI | Administra a empresa, usuários, áreas, cargos, permissões concedidas pelo plano e suporte à Plataforma. |
| PCM | Organiza a manutenção, triagem, ordens de serviço, programação, liberação e acompanhamento. |
| Técnico | Recebe ordens compatíveis com especialidade e setor, executa e registra parecer. |
| Qualidade | Solicita ou acompanha trabalho, valida ocorrências/OS quando designada e registra assinatura exigida. |
| Segurança | Solicita ou acompanha trabalho, valida ocorrências/OS quando designada e registra assinatura exigida. |
| Produção | Registra ocorrências e solicitações relativas aos equipamentos do seu escopo. |

PCM, Técnico, Qualidade e Segurança usam a frente de Gestão com módulos moldados pelas capacidades da conta. Produção usa a frente operacional. Os nomes Operador, Gestor e Administrador como perfis independentes são legados e não devem ser recriados; códigos internos antigos ainda existem e estão listados como resíduos para remoção planejada.

O contrato de permissões aprovado pelo nmcs é apresentado como matriz de 16 recursos por quatro ações (ver, operar, gerenciar e sensível), com 55 capacidades operacionais. Plataforma libera o plano/catálogo e TI ajusta o que foi liberado. Alterações recentes da matriz foram aprovadas pelo BOB; não ampliar a matriz nem reintroduzir toggles sem efeito.

## Fluxo de trabalho

1. Produção, Qualidade ou Segurança registra uma solicitação/ocorrência com equipamento e triagem.
2. Os validadores marcados analisam a revisão atual; quem abriu o pedido não pode validar a própria solicitação.
3. PCM decide e cria a OS corretiva/manual, sem exigir plano ou checklist publicado.
4. PCM programa ou libera a OS. A fila técnica considera especialidade e setor elegíveis.
5. O Técnico assume, executa e registra o parecer.
6. Qualidade e/ou Segurança assinam a validação final exigida. O fechamento alimenta histórico, indicadores e auditoria.

Checklist é roteiro reutilizável versionado; a publicação não cria OS nem plano. Quando selecionado para uma OS, o roteiro deve ser congelado como snapshot. Plano de manutenção é promovido a partir de OS encerrada e gera OS programadas.

O código local contém verificações de assinatura por área, elegibilidade e escopo. Nesta rodada foram ajustados o encaminhamento de demandas para áreas validadoras a partir da designação sem exigir código armazenado mágico, a prioridade herdada e normalizada da ocorrência na conversão em OS e a contagem de solicitações críticas no PCM para reconhecer valores legados acentuados. A migration `0083_user_technical_assignment_role_area.sql` foi criada, mas **não aplicada**. O front também recebeu ajustes na navegação fixa de Produção e nas superfícies escuras neutras para Qualidade/Segurança e TI. **Aceite no navegador pendente**; não inferir que o fluxo completo foi aprovado.

O dashboard PCM ativo usa `PcmFixedDashboard`; a aplicação usa tokens de tema para cartões compartilhados e não aplica aparência salva do PCM. A visão executiva também não tem estado nem controles de edição de formato. Os arquivos `PcmDashboardCanvas`, `PcmPointAppearanceEditor` e `PcmExecutiveCustomizer` ainda permanecem como código residual; o canvas continua fornecendo tipos compartilhados, portanto sua remoção exige separar esses tipos primeiro. Nenhuma preferência antiga da lousa deve ser tratada como configuração vigente.

O contexto do assinante agora pode obter a área técnica pelo cargo ativo quando a atribuição não traz `technical_area_id`; sem área resolvível por vínculo explícito, a atribuição continua inelegível. Isso não altera dados de homologação. A migration `0083_user_technical_assignment_role_area.sql` continua criada e não aplicada.

## Arquitetura e endereçamento local

- API: Fastify/TypeScript em `backend/node-api`, servida nesta homologação na porta 3333.
- Gestão e TI/Plataforma: React/TypeScript/Vite em `frontend-gestor`, portas 5184 e 5185.
- Produção: React/TypeScript/Vite em `frontend`, porta 5183.
- PostgreSQL: porta 55432, banco local `fab_control_node_test_20261027_010804`.
- Tenant usado nesta homologação: `vorqix-homologacao`.
- A fonte de endereçamento é `.env` na raiz; não copie segredos para documentação. O launcher `tools/windows/Start-VorqixPhase0.ps1` inicializa/verifica as frentes e `scripts/restart-node-api-preserve-data.ps1` reinicia a API sem executar seed nem alterar credenciais.

## Limites desta atualização

Não foram executados testes, build, integração com banco, seed ou migrações. O runtime foi reiniciado para carregar alterações locais; isso não prova o fluxo funcional. A homologação do BOB continua sendo o gate de aceite.

### Fontes do código

- `backend/node-api/src/app.ts` e `backend/node-api/src/modules/operations/`
- `frontend-gestor/src/app/App.tsx` e `frontend-gestor/src/portal.ts`
- `frontend/src/app/App.tsx`
- `.env` (endereços locais; valores secretos omitidos)
