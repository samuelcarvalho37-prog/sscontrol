# Decisões de produto

Registro consolidado em 16/12/2026 a partir das decisões do nmcs. São regras vigentes de produto; não constituem evidência de aceite técnico ou de produção. O BOB retesta as alterações nas telas.

## Vigentes

| Tema | Decisão |
| --- | --- |
| Perfis | Plataforma, TI, Gestão moldável (PCM, Técnico, Qualidade e Segurança) e Produção. Operador, Gestor e Administrador independentes não devem ser provisionados. |
| Ordem de serviço | OS é a unidade concreta de trabalho. Corretiva/manual não exige plano nem checklist publicado. |
| Checklist | Roteiro reutilizável e versionado. Publicar não cria OS nem plano; ao selecionar uma versão, a OS recebe snapshot imutável. |
| Plano | Nasce da promoção de uma OS encerrada e gera OS programadas. Não criar plano a partir de checklist. |
| Triagem | Registra equipamento parado, risco e impactos de produção, qualidade e segurança. A triagem sugere prioridade e validadores; não é checklist. |
| Configuração | Plataforma é dona de módulos, planos e catálogo estrutural de capacidades. TI ajusta imediatamente apenas o que foi liberado para a empresa. A configuração aplica escolhas; não decide o fluxo. |
| Assinatura e validação | TI define validadores/assinantes. Área exigida precisa estar ativa e ter usuário ativo em cargo assinante. A identidade do solicitante não pode validar a própria solicitação. |
| Escopo e notificações | Escopo controla o volume visível; o destinatário marcado sempre recebe e abre o item endereçado, mesmo que esteja fora do escopo. |
| Matriz | 16 recursos × ver, operar, gerenciar e sensível; 55 capacidades operacionais no catálogo aprovado. Capacidade fora do plano fica indisponível, sem toggle ativo. |
| Painel PCM | Layout operacional fixo acompanha o tema global; personalizações de formato, cor ou fundo da antiga lousa não são configuração vigente. |
| Endereçamento local | API 3333, Produção 5183, Gestão 5184, TI/Plataforma 5185 e PostgreSQL 55432. Banco de homologação `fab_control_node_test_20261027_010804`; tenant `vorqix-homologacao`. |

## Superadas

| Decisão anterior | Substituição |
| --- | --- |
| Operador, Gestor ou Administrador como perfis independentes | Estrutura atual de Plataforma, TI, Gestão moldável e Produção. Os nomes antigos podem permanecer em código de compatibilidade, mas não são perfis a recriar. |
| OS depende de plano/checklist publicado ou checklist publicado fabrica plano/OS | OS corretiva/manual pode nascer diretamente; checklist é opcional; plano é promovido de OS encerrada. |
| Publicação do motor de configurações libera o fluxo operacional | Escolhas de validação/assinatura e capacidades liberadas têm efeito imediato no TI; a publicação do motor não é gate de operação. |
| Portas locais antigas 5173/5174/5175 ou API 3334 como registro vigente | Registro fixo de homologação listado acima. Históricos de execução nessas portas não descrevem o endereçamento atual. |

## A confirmar com nmcs

- Versão semântica e tag da próxima entrega oficial.
- Procedimento canônico de instalação em máquina limpa e valores não secretos necessários por ambiente.
- Critérios de aceite operacional para itens que o BOB ainda não retestou após as alterações atuais.
