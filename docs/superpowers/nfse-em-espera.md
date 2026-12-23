# NFS-e — em espera (stand-by) desde 12/12/2026

## Onde paramos
- Entregas 1 a 4 da NFS-e pelo Emissor Nacional e o diagnóstico estão na main (PRs #38, #39, #40, #41, #42).
  - **Configurar Empresa › Configuração Fiscal › Configurar NFS-e** (regras da Receita, certificado A1, teste de conexão, diagnóstico).
  - Tela de emissão no pedido (Ações › Notas fiscais), envio pelo servidor local (assinatura XMLDSig + TLS mútuo), proteção contra nota duplicada, histórico, DANFSe com QR Code, "Resolver manualmente".
  - Diagnóstico: registros em `servidor/logs/`, relatório na aba Fiscal, botão "Copiar detalhes para o suporte".
- Plano completo: `docs/superpowers/plans/2026-11-30-nfse-nacional.md` (seção "Entrega 5" tem o que olhar no relatório).
- Pesquisa da API oficial (o que está e o que não está confirmado): `docs/superpowers/specs/2026-11-30-nfse-nacional-pesquisa.md`.
- **Nada foi testado ainda com a Receita de verdade.** Falta a entrega 5.

## Próximos passos (entrega 5 — teste real)
1. O irmão do dono (tem o certificado A1 e os dados do contador) atualiza a pasta do sistema com a main e segue `servidor/LEIA-ME.txt`, seção **"TESTANDO A NFS-e"**: preencher a aba Fiscal em **Testes**, anexar o certificado, **Testar conexão**, emitir num pedido de teste.
2. Se der erro: **Gerar relatório › Baixar .txt** (ou "Copiar detalhes para o suporte") + foto da janela preta do servidor → mandar ao dono → colar na conversa com o Claude.
3. Ajustes esperados (o que a documentação não confirma):
   - assinatura **SHA-1 × SHA-256** (erro E0714) — troca na aba Fiscal;
   - campos da resposta de sucesso do `POST /nfse` (número, chave, XML);
   - caminho da API de Testes: `/API/SefinNacional` × `/SefinNacional` (404);
   - formato do `{id}` em `/dps/{id}` (com ou sem o prefixo "DPS");
   - cadeia TLS da Receita (UNABLE_TO_GET_ISSUER_CERT_LOCALLY → raiz ICP-Brasil em `servidor/ca/`);
   - convênio do município (E0037–E0039), regime × cadastro do Simples (E0160), limites de tamanho do XSD.
4. Pendência anotada para revisar na entrega 5: tentativa em **conflito** que não foi "incerta" e recebe `existe:false` vira "não enviada" (reenvio do mesmo Id — a Receita recusa duplicado; não gera nota dupla, mas convém bloquear). (Resolvido na correção r1: conflito só sai por "Resolver manualmente" ou por consulta que confere; `existe:false` não muda mais o conflito.)
4b. **DPS agora vai no leiaute 1.02** (validada no XSD 1.02 antes de assinar). Confirmar que o endpoint de Testes/Produção usado aceita a 1.02: a Receita mantém dois endpoints paralelos (1.01 e 1.02) e o caminho/URL da 1.02 é **NÃO CONFIRMADO**. A empresa de teste do dono é Simples: o grupo IBS/CBS é opcional em 2026 (sem configuração a DPS sai sem ele).
4c. **Cancelamento e substituição** (branch `feat/nfse-cancelamento`): (a) cancelar uma nota de Testes pelo histórico do pedido (anotar o campo JSON e a resposta se falhar; E0822 = prazo do município); (b) substituir uma nota de Testes (conferir no Consulta Pública que a antiga ficou cancelada por substituição). A lista do que não está confirmado está em `pendencias-gerais.md`, seção "NFS-e — cancelamento e substituição".
5. Depois que uma nota sair autorizada em Testes e aparecer na Consulta Pública: gravar como padrão o que funcionou e só então liberar **Produção**.

## Ideias para depois (fora da entrega 5)
- ~~Cancelamento/substituição de NFS-e pelo SCTech~~ — feito na branch `feat/nfse-cancelamento` (falta o teste real).
- ~~Grupo IBS/CBS na DPS~~ — feito na branch `feat/nfse-ibscbs` (DPS 1.02; para o Simples é opcional em 2026 e obrigatório em 2027).
