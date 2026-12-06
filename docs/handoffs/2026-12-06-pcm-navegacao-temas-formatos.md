# Entrega PCM — navegação contextual, conta e configurações

Branch: codex/correcao-tema-escuro-homologacao
Data: 06/12/2026

## Escopo

Entrega de frontend. Nenhuma migração, seed, alteração de backend, concessão de permissão ou cópia de banco. Os cadastros reais do tenant permanecem preservados. Integrar a branch completa, incluindo as entregas anteriores; não selecionar somente arquivos de CSS.

## Organização atual

- Início: nome da empresa em verde, data/hora da atualização, filtros e indicadores. Edição dos cards altera somente representação e período; aparência segue o tema.
- Manutenção: cadastros de ativos/componentes, áreas/cargos, checklists, planos e materiais conforme autorização.
- Acompanhamento: ordens, ocorrências e solicitações já integradas, respeitando o acesso de cada tela.
- Gestão: consultas de custos, metas, recorrências, pausas e lançamentos de OS, selecionadas pelo campo Análise de manutenção. Lançamentos por OS explicam a origem do custo; linha/sistema corresponde ao agrupamento cadastrado da fábrica.
- Perfil > Minha conta: nome, matrícula, perfil, início e tempo da sessão. Conexão simplificada. Retirados versão, contrato da API e expiração do token.
- Perfil > Configurações > Personalização: escolha de tema claro ou escuro.
- Perfil > Configurações > Manutenção: orçamento de terceiros e custo-hora/vigências, com controles proporcionais e ações explícitas de salvar. A categoria permanece visível a quem consulta a gestão. Sem acesso financeiro, os formulários ficam bloqueados e explicam qual permissão solicitar. Gestão também oferece um atalho direto para esta categoria.
- Notificações: sino no cabeçalho, ao lado do perfil e da conexão, sem repetição abaixo do título.

## Módulos adicionais

A logo abre somente quando existe alguma função complementar autorizada. O menu não repete o acesso geral à Manutenção nem o estoque já disponível no contexto principal. Cada entrada tem categoria, descrição e destino específico.

Funções integradas: leitor QR (Equipamentos), parâmetros e revisão de checklists (Manutenção), solicitações fora do acompanhamento principal (Acompanhamento) e análises técnicas completas (Indicadores). Categorias vazias não aparecem. Cada novo módulo de interface precisa ser registrado com suas permissões e destino; uma permissão isolada de API não cria uma tela automaticamente.

As análises completas exigem consultas de indicadores, ações, paradas, ocorrências, ativos, componentes e contexto QR. Isso evita apresentar uma tela composta que falha na primeira consulta por falta de acesso. As dependências não são concedidas automaticamente.

O aviso de novas funções acompanha as permissões recebidas pela atualização de sessão existente, aproximadamente a cada 15 segundos enquanto a página está visível. A primeira observação estabelece a referência sem inventar uma alteração do TI. Pendências são guardadas neste navegador por servidor, tenant e usuário e retiradas quando os módulos são conferidos ou revogados. Não é histórico global de auditoria nem notificação persistida no banco entre dispositivos.

## Permissão financeira existente

O backend já associa orçamento e custo-hora à capacidade `access.patch.maintenance.material_usage.materialUsageId.cost`, apresentada como Editar custo de material consumido, na categoria Materiais. A interface segue essa associação atual. No catálogo anterior, o equivalente é `maintenance.work-orders.manage`. Esta entrega não separa nem amplia essas permissões.

## Atualização para Samuel

Em uma árvore de trabalho sem alterações pendentes:

```powershell
git fetch origin
git switch codex/correcao-tema-escuro-homologacao
git pull --ff-only origin codex/correcao-tema-escuro-homologacao
npm --prefix frontend-gestor ci
npm --prefix frontend-gestor run build
```

Um git pull não transporta os dados locais, credenciais ou arquivos de ambiente. Migrações de entregas anteriores seguem suas próprias instruções; não há migração nova nesta etapa.

## Validação

Testes automatizados: permissões dos módulos e dependências, liberação/revogação de acessos, avisos, conta, temas, configurações financeiras, destino da revisão, navegação e representação dos indicadores. Build TypeScript/Vite.

Conferência no Chrome: abertura do menu lateral, categorias, destino da análise, bloqueio do menu sem módulos elegíveis, menu de perfil, Configurações > Personalização e espaçamento da conexão. A consulta financeira de gravação não foi executada nos dados reais. A primeira abertura das análises expôs uma dependência de acesso ausente; a elegibilidade foi corrigida para exigir essas consultas.

Correção de descoberta: a ausência de módulos complementares mantém a logo inativa, conforme solicitado. Isso não remove Manutenção, Acompanhamento ou Gestão da navegação principal. As configurações financeiras não desaparecem mais por falta da permissão de edição.
