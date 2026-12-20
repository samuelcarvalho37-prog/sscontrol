# Snapshot histórico — estado observado em 14/12/2026

Este relatório é um registro datado da auditoria de 14/12/2026, não a fonte do estado atual. Perfis e portas registrados aqui foram substituídos desde então. Use [VORQIX — estrutura atual](VORQIX-ATUAL-16-12-2026.md) para a estrutura vigente. Preserve este snapshot apenas como histórico até revisão documental própria; não use seus endereços nem seus perfis para configurar o ambiente atual.

Auditoria somente leitura em 14/12/2026 no checkout `codex/correcao-tema-escuro-homologacao`, HEAD `026f30cee6c458aa5330ffb63ea913756b236a7a`. As alterações locais já existentes foram preservadas. Este registro distingue código local, execução observada e banco ativo; não certifica produção.

## Ambientes e endereços

| Frente | Endereço observado | Evidência / limite |
| --- | --- | --- |
| API Node | `http://127.0.0.1:3333` | `/health/ready` respondeu 200 com banco pronto. |
| Gestor/TI/PCM | `http://127.0.0.1:5175` | Vite ativo; tela de login TI aberta no navegador. `/plataforma` é rota do mesmo frontend. |
| PostgreSQL | porta `55432` | Banco de teste local conectado pela API; estado consultado sem escrita. |
| Demais portas | Inicialmente 5173, 5174, 3334, 5183–5186 e 5275 não estavam escutando | Observação pontual; 5173 e 5174 foram iniciadas temporariamente nesta auditoria para a matriz abaixo e encerradas ao final. |

Health reportou `app=fab-control-api`, API `2.0.0`, `release_version=1.4.0`, `schema_version=postgres-0072`. Esses campos diferem entre si e do banco, cujo último registro aplicado é 0076. `CHANGELOG.md` antigo rotulava 1.4.0 como “Em desenvolvimento”; status de release é **A CONFIRMAR COM NMCS**.

## Stack e pacotes

| Componente | Evidência atual |
| --- | --- |
| API | Fastify/TypeScript, pacote `backend/node-api` (`@vorqix/node-api` 0.1.0); `package.json` exige Node `>=24 <25`, npm `>=11`. Runtime local: Node 24.16.0 / npm 11.13.0. |
| Gestor | React 19, TypeScript ~5.7.2, Vite 6; `frontend-gestor/package.json`, versão 1.4.0. |
| Operador | React 19, TypeScript ~5.7.2, Vite 6; `frontend/package.json`, versão 1.4.0. |
| Persistência | PostgreSQL, oito schemas observados na base ativa. |

Não há `package.json` na raiz. A documentação anterior que dizia Apps Script/Google Sheets como backend atual contradiz o runtime e o código Node presentes.

## Perfis e superfícies no código

- **Plataforma:** console em `/plataforma`, componente `PlatformConsole`; login e gestão de tenants no frontend gestor.
- **TI (ADMIN):** administração de pessoas, permissões, estrutura, configurações, documentos, auditoria e suporte; menus em `AppNavigation` e áreas administrativas em `AdminWorkspace`.
- **PCM (MANAGER):** visão, manutenção, acompanhamento, solicitações, ordens, gestão e ferramentas conforme capacidades; `AppNavigation`, `PcmMaintenanceWorkspace` e `PcmTrackingWorkspace`.
- **Qualidade/Segurança:** painel, solicitações, ordens/ocorrências, validações/acompanhamento, QR e conta; `QualitySafetySidebar`.
- **Técnico:** painel, OS, solicitação conforme capacidade, histórico, QR e conta; `TechnicianSidebar`.
- **Produção:** painel, solicitação, minhas solicitações e QR; `ProductionSidebar`.
- **Operador:** home, detalhe/ação, execução de checklist, finalização, QR e configurações; rotas/componentes em `frontend/src/app/App.tsx`.

Isso comprova superfícies declaradas no código, não o funcionamento de todas as combinações de perfil, tenant e permissão. Nesta passagem, navegador confirmou apenas o login TI e a resposta de prontidão da API; homologação visual integral de perfis é **NÃO VERIFICADA**.

## API e permissões

O registro de rotas está em [API-ENDPOINTS.md](API-ENDPOINTS.md); os plugins são registrados em `backend/node-api/src/app.ts`. Foram contadas 224 declarações de rota em nove módulos: auth 6, admin 36, catalog 27, governance 20, monitoring 19, operations 66, planning 24, platform 23 e system 3. O health e bootstrap também são rotas declaradas. Os endpoints de documentação OpenAPI testados (`/docs`, `/documentation/json`, `/openapi.json`, `/v1/openapi.json`) responderam 404 no processo ativo.

Catálogos do código atual: 197 capacidades em `CAPABILITY_CATALOG`, 16 intents em `INTENT_CAPABILITIES`, 214 entradas em `PERMISSION_CATALOG`; nenhum ID duplicado nos dois catálogos inspecionados. Evidência em `backend/node-api/src/modules/auth/capability-intents.ts` e catálogo administrativo. São contagens distintas, não uma matriz de 214 permissões concedidas a cada usuário. O teste `node tools/test-startup-capabilities.mjs` passou 4/4. A proposta de reduzir ou consolidar para 64 não é estado implementado confirmado.

## Integrações observadas

- API Fastify conectada ao PostgreSQL local: confirmada por `/health/ready` e consulta somente leitura à base.
- Armazenamento local privado: implementação `LocalObjectStorage` encontrada; upload/recuperação ponta a ponta não testados nesta auditoria.
- Adaptadores e código Apps Script/Google Sheets permanecem no repositório, mas não foram identificados como transporte do runtime ativo.
- VORQIX Agro: integração **NÃO ENCONTRADA**.

## Limites desta evidência

Não foram executadas migrações, seeds, testes de integração, build ou escrita na base. O readiness e metadado `schema_version` não substituem a tabela `platform.schema_migrations`. Estado de produção e sincronização com outros checkouts **NÃO VERIFICADOS**.

## Verificação de abertura e conectividade — 14/12/2026

| Tela/frente | Porta | Resultado observado |
| --- | ---: | --- |
| Plataforma (`/plataforma`) | 5175 | HTML 200 e formulário “Console VORQIX” renderizado. Login não tentado. |
| TI (`/?tenant=vorqix-homologacao`) | 5175 | Tela “Seu espaço de administração” renderizada; aplicação injetou API `http://127.0.0.1:3333/v1`, transporte `node` e perfil `ADMIN`. |
| Operador | 5173 | Vite iniciado temporariamente com API `3333`; portal e formulário de matrícula/senha renderizados. CORS da API rejeita essa origem (403 `CORS_ORIGIN_DENIED`), então autenticação não foi testada. |
| Gestor / PCM / Qualidade / Segurança / Técnico / Produção | 5174 | Vite temporário `VITE_PORTAL_PROFILE=GESTOR`; a tela mostra “Não foi possível preparar o acesso”. CORS da API rejeita essa origem (403 `CORS_ORIGIN_DENIED`). Perfis pós-login não verificados. |
| Launcher alternativo | 5183–5186 / API 3334 | Não havia processos ativos. Não foi iniciado: exige outro `EnvironmentRoot`/banco e sua rotina também pode criar backup local. |

O launcher `scripts/start-node-homologation.ps1` declara CORS para `5173`, `5174` e `5175`, mas o processo ativo em `3333` aprovou o preflight apenas para `http://127.0.0.1:5175`; `5173` e `5174` retornaram 403 `CORS_ORIGIN_DENIED`. O código 5174 exibiu a falha de preparação do acesso, consistente com a divergência CORS. **Defeito bloqueante:** configurações de ambiente do launcher e API ativa não coincidem; a origem efetivamente permitida precisa ser alinhada em trabalho de runtime separado. Nenhum ajuste foi feito nesta tarefa de documentação.

Para `/?tenant=vorqix-homologacao`, o código em `frontend-gestor/src/services/api/config.ts` prioriza o query param em desenvolvimento e reescreve hostname local para `<tenant>.localhost`; a variável injetada `VITE_DEV_TENANT_SLUG` ainda contém `fab-control-homologacao-000000000000` como fallback. O login dos perfis não foi submetido: não havia credenciais de teste verificadas disponíveis, e nenhum seed, redefinição de senha ou alteração de conta foi executado. Portanto, telas autenticadas e endereços de API efetivamente usados após login permanecem **NÃO VERIFICADOS**.

O endpoint de redefinição do TI da plataforma está declarado no código (`POST /v1/platform/tenants/:tenantId/initial-admin/reset`), mas o fluxo não foi exercitado nesta passagem. Sucesso ou falha operacional da redefinição permanece **NÃO VERIFICADO**; não inferir autorização pelo endpoint existir.
