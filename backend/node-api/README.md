# API Node VORQIX

Pacote Fastify/TypeScript do backend ativo observado. Requisitos declarados: Node `>=24 <25` e npm `>=11`. O pacote conecta PostgreSQL; a versão do schema retornada pelo runtime não coincide com a tabela de migrations observada nesta homologação.

Use os scripts definidos no `package.json` deste pacote e confirme o banco alvo antes de executar qualquer comando de migração, seed ou teste integrado. Não há `.env` nem credenciais versionadas.

- [Rotas declaradas](../../docs/API-ENDPOINTS.md)
- [Estado e evidências](../../docs/ESTADO-ATUAL.md)
- [Dados e migrações](../../docs/DADOS-E-MIGRACOES.md)

Não há procedimento de instalação limpa validado neste repositório.
