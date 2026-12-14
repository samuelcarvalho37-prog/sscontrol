# PostgreSQL VORQIX

As migrations versionadas ficam em `migrations/`. O runtime observado usa PostgreSQL; a tabela aplicada da homologação diverge dos arquivos locais nas versões 0070 e 0071 e o health reporta schema `postgres-0072` embora a tabela indique 0076.

Não execute migrations para alinhar essa divergência sem reconciliação aprovada. Consulte [Dados e migrações](../../docs/DADOS-E-MIGRACOES.md) e [Decisões](../../docs/DECISOES.md). A lista de arquivos do repositório não é uma prova do estado aplicado em cada ambiente.
