# Arquitetura e operação

Esta página resume a estrutura atual. O fluxo, os perfis e os endereços de referência estão em [VORQIX — estrutura atual](VORQIX-ATUAL-16-12-2026.md). O aceite das alterações recentes continua com o BOB; presença de código ou endpoint não representa aceite de tela.

## Produto e perfis

VORQIX é um CMMS web para manutenção industrial. A integração com VORQIX Agro é futura e **NÃO ENCONTRADA** neste checkout.

- **Plataforma** administra empresas, planos, módulos e o catálogo estrutural de capacidades.
- **TI** administra usuários, áreas, cargos, escopos e capacidades liberadas para a empresa.
- **Gestão** é uma frente moldável por capacidades: PCM, Técnico, Qualidade e Segurança.
- **Produção** usa a frente operacional para registrar ocorrências e solicitações.

Operador, Gestor e Administrador não são perfis atuais independentes. Menções a esses nomes em interfaces, rotas ou documentos são legado; não provisionar novas contas com esses perfis.

## Componentes

```text
frontend-gestor (React, TypeScript, Vite)
  Plataforma (/plataforma), TI e Gestão (PCM, Técnico, Qualidade, Segurança)
                         │
frontend (React, TypeScript, Vite) ──┤
  Produção                │
                         ▼
backend/node-api (Fastify, TypeScript) ── PostgreSQL
```

As frentes usam a API Node. O servidor decide a autorização por tenant, sessão, capacidades e escopo; a interface também condiciona a navegação ao perfil e às capacidades disponíveis. Não inferir autorização pelo nome de uma tela ou pelo menu.

## Fluxo de manutenção

1. Produção, Qualidade ou Segurança registra ocorrência/solicitação, equipamento e triagem.
2. As áreas validadoras marcadas avaliam a revisão atual; o solicitante não valida a própria solicitação.
3. PCM decide e cria a OS corretiva/manual. A OS é a unidade concreta de trabalho e não depende de checklist publicado.
4. PCM programa ou libera a OS para a fila elegível por especialidade e setor.
5. Técnico assume, executa e registra parecer.
6. Qualidade e/ou Segurança assinam a validação final exigida; o fechamento atualiza o histórico, indicadores e auditoria.

Checklist é roteiro reutilizável, versionado e opcional. Sua publicação não cria OS nem plano; quando selecionado, a OS deve manter snapshot da revisão. Plano é promovido de uma OS encerrada e gera OS programadas. Para o estado exato de implementação e aceite, consulte a documentação atual e aguarde o reteste do BOB.

## Endereçamento local de homologação

| Serviço | Porta |
| --- | ---: |
| API | 3333 |
| Produção | 5183 |
| Gestão (PCM, Técnico, Qualidade, Segurança) | 5184 |
| TI e Plataforma | 5185 |
| PostgreSQL | 55432 |

Banco de homologação local: `fab_control_node_test_20261027_010804`. Tenant usado: `vorqix-homologacao`. A configuração de endereços fica no `.env` raiz. Não copie credenciais ou outros valores secretos para a documentação.

## Instalação do zero

**Procedimento de máquina limpa: NÃO ENCONTRADO como fluxo validado.** Há scripts de desenvolvimento e homologação no repositório, mas sua existência não comprova uma instalação reproduzível em máquina limpa nem substitui a revisão das configurações locais. Use os `package.json` de cada frente e da API como referência de dependências; não copie arquivos de ambiente, credenciais, contas ou dados de homologação.

## Evidência e limites

Rotas estão listadas em [API-ENDPOINTS.md](API-ENDPOINTS.md); tabelas e migrações são descritas em [DADOS-E-MIGRACOES.md](DADOS-E-MIGRACOES.md). O estado de funcionamento de um perfil, integração ou fluxo precisa de evidência de execução correspondente. Nenhuma aprovação de produção decorre desta documentação.
