# PCM: navegação, temas e formatos de apresentação

Branch: codex/correcao-tema-escuro-homologacao

Esta entrega é de frontend. Não contém migração, seed, alteração de API ou cópia de banco de dados. Preserva os cadastros reais do tenant e as permissões do servidor.

- A logo abre um menu lateral de funções habilitadas. O diálogo não deve ser fechado pelo ciclo de verificação de efeitos do React.
- O canto direito reúne Minha conta, alternância claro/escuro e Sair no menu de perfil. A navegação principal contém Início, Manutenção, Acompanhamento e Gestão (quando autorizada).
- A página inicial mostra o nome da empresa em verde, no tamanho do título, e a data/hora da última atualização. Avisos ficam abaixo, em ícone com contador; falhas de consulta são identificadas no controle.
- Custos, metas, orçamento mensal e custo-hora ficam em Manutenção > Custos, metas e equipe, com acesso direto pela aba Gestão no cabeçalho e seções selecionáveis. Vigência define desde quando o custo-hora vale; não é cadastro de salário.
- Peças em estoque fica no menu de módulos. Os links para OS do relatório abrem o detalhe no acompanhamento.
- A edição dos cards altera somente a representação e o período disponível. Cores antigas são ignoradas na leitura das preferências; cores e fundos seguem o tema. Restaurar seleção mantém o escopo dos cards selecionados.
- Temas disponíveis nesta entrega: claro e escuro. Vintage e outras paletas não estão implementados.

## Atualização para Samuel

Integrar a branch completa, incluindo os commits anteriores, em uma árvore de trabalho sem alterações pendentes. Não substituir arquivos de ambiente ou banco de dados.

```powershell
git fetch origin
git switch codex/correcao-tema-escuro-homologacao
git pull --ff-only origin codex/correcao-tema-escuro-homologacao
npm --prefix frontend-gestor ci
npm --prefix frontend-gestor run build
```

As migrações de entregas anteriores continuam com suas próprias instruções. Um git pull não transporta os dados locais de homologação.

## Validação

Testes automatizados de representações, preferências, dados do painel e navegação. Conferência pela árvore de acessibilidade da sessão PCM confirmou os menus e a tela financeira; o clique automatizado na logo foi impedido por interação simultânea do usuário. Abertura/fechamento do menu e acabamento visual ainda requerem conferência manual nesta sessão.
