# VORQIX

CMMS web para manutenção industrial. Neste checkout, a plataforma administra empresas e planos; o perfil TI administra a empresa; PCM coordena manutenção; Qualidade e Segurança acompanham e validam; Produção solicita serviços; Técnicos executam OS; Operador usa o portal de execução.

## Documentação vigente

- [Estado atual e evidências](docs/ESTADO-ATUAL.md)
- [Arquitetura, fluxo e operação local](docs/ARQUITETURA-E-OPERACAO.md)
- [Dados, permissões e migrações](docs/DADOS-E-MIGRACOES.md)
- [Rotas da API](docs/API-ENDPOINTS.md)
- [Decisões, divergências e resíduos](docs/DECISOES.md)

O VORQIX Agro é uma direção futura; integração correspondente não foi encontrada neste código.

## Requisitos observados

- Node.js `>=24 <25`, npm `>=11` para a API Node.
- PostgreSQL usado pelo runtime local. A instalação limpa, com banco e credenciais desde zero, não está documentada nem verificada neste checkout.
- Aplicações React, TypeScript e Vite em `frontend` e `frontend-gestor`.

Consulte os manifestos de cada pacote e os scripts locais antes de iniciar. Não reutilize credenciais ou bancos de outra instalação. Endereços e divergências observados estão em [Estado atual](docs/ESTADO-ATUAL.md).
