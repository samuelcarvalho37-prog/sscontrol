# Arquitetura e operação observadas

## Em poucas linhas

VORQIX é um CMMS web para manutenção industrial. Plataforma gerencia tenants e planos; TI administra uma empresa; PCM conduz programação e controle da manutenção; Produção e Qualidade podem abrir solicitações conforme acesso; Qualidade e Segurança validam quando a regra aplicável exige; Técnicos executam OS; Operador acessa o fluxo de execução próprio. Agro é uma possível integração futura, ainda **NÃO ENCONTRADA** no código.

## Arquitetura

```text
frontend-gestor (React / TypeScript / Vite)
  ├─ Plataforma: /plataforma
  ├─ TI, PCM, Qualidade, Segurança, Técnico e Produção
  └─ cliente HTTP autenticado ──> API Fastify / TypeScript
                                  └─ PostgreSQL (schemas platform, iam,
                                     cmms, maintenance, workflow, governance,
                                     audit e migration)

frontend (React / TypeScript / Vite) ──> API para a experiência Operador
```

As permissões são verificadas no servidor por capacidades; os menus também condicionam a visibilidade por perfil e acesso. A autorização efetiva depende da sessão, tenant, plano, capacidades e escopos do usuário; a implementação deve ser consultada no código, não inferida por nomes antigos de perfis.

## Fluxo de OS implementado no estado observado

O modelo atual da base ativa ainda exige `maintenance_plan_version_id` em `maintenance.work_orders`. A migration local não aplicada propõe torná-lo opcional e criar origem explícita. Portanto, a decisão de produto “corretiva sem plano” **não está comprovada como implantada** no banco ativo.

O contrato real de estados e operações está em `backend/node-api/src/modules/operations` e `planning`. A constraint ativa contém `DRAFT`, `IN_TECHNICAL_REVIEW`, `CHANGES_REQUESTED`, `APPROVED`, `RELEASED`, `IN_PROGRESS`, `BLOCKED`, `COMPLETED`, `CANCELLED`, `QUARANTINED`; `origin_type` é obrigatório e `scheduled_for` pode ser nulo. Isso não comprova sozinho toda a sequência de negócio nem cada tela.

O fluxo completo ponta a ponta (solicitação → validação → aprovação → liberação → execução → parecer → assinatura → encerramento) fica **PARCIALMENTE VERIFICADO** nesta auditoria. Não declarar fluxo integral homologado. Checklists versionados, planos e ordens são entidades distintas no código e nas tabelas, mas o comportamento de promoção de OS para plano permanece **A CONFIRMAR COM NMCS** enquanto as alterações locais não forem integradas e aplicadas.

## Como subir em instalação nova

O repositório contém scripts locais, mas uma receita independente de máquina limpa (instalação PostgreSQL, banco, roles, credenciais, migrações compatíveis e dados iniciais sem material local) está **NÃO ENCONTRADA**. Não usar o seguinte como procedimento de produção.

Referências operacionais existentes:

- `scripts/start-node-homologation.ps1` usa API 3333, frontends 5173/5174/5175 e arquivos locais protegidos sob `%LOCALAPPDATA%\FabControl`.
- `tools/windows/Start-VorqixLocal.ps1` é outro launcher: API 3334, frontends 5183–5186 e runtime preparado em `EnvironmentRoot`.
- O ambiente observado nesta sessão tinha API 3333, gestor 5175 e PostgreSQL 55432. O serviço respondeu pronto; não é uma instalação limpa reproduzível.
- Pacotes: consulte `backend/node-api/package.json`, `frontend/package.json` e `frontend-gestor/package.json`. Não existe pacote raiz.

Os dois launchers usam configurações/portas distintas. Para um setup limpo, requisitos, destino de banco e launcher canônico precisam de decisão e procedimento reproduzível revisado por NMCS. Não copie arquivos de ambiente, credenciais, dados, snapshots ou arquivos de homologação para o Git.
