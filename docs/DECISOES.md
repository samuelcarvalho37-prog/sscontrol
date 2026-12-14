# Decisões, divergências e resíduos

Registro redigido em 14/12/2026 a partir do código e de leituras do ambiente local. “Vigente” abaixo descreve apenas o estado comprovado, não uma aprovação comercial ou de produção.

## Estado comprovado e decisões a confirmar

| Tema | Situação | Evidência |
| --- | --- | --- |
| Backend atual deste runtime | Fastify/Node e PostgreSQL ativos localmente | `/health/ready`, `backend/node-api/src/app.ts`, conexão à base. Apps Script/Sheets como backend atual é texto superado em documentação antiga. |
| Release | **A CONFIRMAR COM NMCS** | API declara `release_version=1.4.0`; `CHANGELOG.md` dizia “Em desenvolvimento”; nenhuma tag Git existia antes desta auditoria. |
| OS corretiva sem plano | Produto solicitado, mas **não provado no banco ativo** | coluna `maintenance_plan_version_id` é NOT NULL; migration local `0071_os_independente_de_plano.sql` não aplicada e colide com outra migration 0071 aplicada à base. |
| Checklist versionado/snapshot, promoção OS encerrada para plano | **A CONFIRMAR COM NMCS / aplicação não verificada** | Há estruturas de checklist, plano e OS no código e banco; fluxo de ponta a ponta não foi executado nesta auditoria. |
| Capacidade da área/assinatura e regra de escopo vazio | **A CONFIRMAR COM NMCS** | Não afirmar contrato novo do ZIP como código entregue; auditoria funcional ponta a ponta não realizada. |
| VORQIX Agro | Direção futura | Nenhuma integração identificada no código. |
| Setup em máquina limpa | **NÃO ENCONTRADO** | Dois launchers locais usam topologias e portas diferentes; arquivos de segredo/runtime externo requeridos. |

## Divergências entre material antigo e evidência atual

- Documentos de arquitetura/migração descrevem Google Apps Script e Google Sheets como backend operacional; o health e o Fastify/PostgreSQL atual contradizem isso.
- README e documentação de pacotes descrevem Node como paralelo ou futuro, citam contagens antigas de migrations e endpoints parciais.
- Documentos de fluxo descrevem criação de OS dependente de plano/checklist publicado; a decisão de produto mais recente pede OS corretiva independente, mas o banco ativo ainda impõe `maintenance_plan_version_id NOT NULL`.
- Status de release, rota canônica e instalação do zero não têm fonte única atual.
- Relatórios de homologação datados registram resultados históricos, não prova de estado do HEAD ou do tenant atual.

## Mapa de implementação verificado

| Classe | Itens | Evidência / limite |
| --- | --- | --- |
| Abre localmente | Health/ready da API, raiz TI em 5175 e login Plataforma em `/plataforma` | HTTP 200 e telas observadas no navegador. Não equivale a login ou fluxo autenticado. |
| Parcial / bloqueado | Operador 5173 e Gestor/PCM/Qualidade/Segurança/Técnico/Produção 5174 | Os formulários renderizam após iniciar Vite temporariamente; API 3333 rejeita origem 5173 e 5174 com `CORS_ORIGIN_DENIED`. Sessões e dashboards não verificados. |
| Não verificado | Fluxo autenticado de todos perfis, execução integral de OS, API após login, upload de evidência ponta a ponta, instalação limpa | Faltam credenciais de teste verificadas e/ou procedimento reproduzível; nenhum seed foi executado nesta auditoria. |
| Código não confirmado como morto | Apps Script, transportes antigos, componentes e capabilities sem referência aparente | Permanecem para a limpeza posterior; presença no repositório não prova runtime e ausência de rota aparente não prova ausência de chamada dinâmica. |
| Duplicidade de permissões | Nenhum ID duplicado nos dois catálogos de código inspecionados | Não foi feita auditoria completa da relação tela ↔ capacidade nem das concessões por tenant na base; classificá-las como mortas/duplicadas seria especulação. |

A matriz de abertura e o defeito CORS estão detalhados em [Estado atual](ESTADO-ATUAL.md). A causa imediata observada é divergência entre as origens CORS declaradas no launcher `scripts/start-node-homologation.ps1` e as aceitas pelo processo API 3333. Não alterei configuração nem reiniciei a API.

## Documentos antigos relidos e consolidação

Os 58 Markdown anteriores em `docs/` e o exemplo de ambiente de um handoff misturavam: blueprint inicial Apps Script/Sheets; catálogo/dicionário desse sistema; contratos de operador planejados; arquitetura-alvo de perfis; especificações do fluxo OS/checklist/plano; handoffs de branches e de UI; relatórios locais de teste, custo, tema, backup e migração; padrões de trabalho. Os itens úteis que ainda têm evidência foram condensados em `README.md`, `ESTADO-ATUAL.md`, `ARQUITETURA-E-OPERACAO.md`, `DADOS-E-MIGRACOES.md` e `API-ENDPOINTS.md`. Resultados de datas/branches antigos não foram reapresentados como atuais. Os textos originais ficam recuperáveis pela tag `docs/archive-before-redocumentation-2026-12-14`, apontada para o HEAD anterior às remoções; não será criada pasta de legado.

## Resíduos para uma limpeza de código posterior

Nenhum código foi removido nesta passagem. Remoção exige diff e testes próprios.

| Resíduo | Evidência | Risco e ordem sugerida |
| --- | --- | --- |
| Implementação Apps Script e transporte compatível | `backend/apps-script`, adaptadores/transportes e referências a Sheets | Pode servir a importação/compatibilidade ou conter funcionalidade ainda chamada; primeiro confirmar chamadas e dados, depois remover em commit isolado. |
| Nome FabControl | `app=fab-control-api`, descrições/pastas `%LOCALAPPDATA%\FabControl`, diretório `backend/apps-script` | Renomear pode quebrar scripts, health checks, diagnósticos e caminhos de credenciais. Inventariar consumidores e migrar com compatibilidade. |
| Launchers e portas locais divergentes | `scripts/start-node-homologation.ps1` (3333, 5173–5175, PostgreSQL 55432) e `tools/windows/Start-VorqixLocal.ps1` (3334, 5183–5186, runtime separado) | Risco de apontar interface para API/base erradas. Decidir launcher canônico antes de desativar qualquer um. |
| Código sem rota/consumidor e telas sem capacidade correspondente | Não declarado como morto sem prova; há registro de 224 rotas e catálogos distintos de capacidades | Não remover por inferência nominal. Próxima etapa deve cruzar referências, rotas, capabilities, testes e bundles; começar por componentes comprovadamente sem import/rota. |

## Estado Git desta auditoria

Tag de arquivo anterior às exclusões: `docs/archive-before-redocumentation-2026-12-14` → commit `026f30cee6c458aa5330ffb63ea913756b236a7a`. A branch e os arquivos locais do usuário foram mantidos. A tag é local; nenhum push foi feito.
