@AGENTS.md

# 🚦 COMECE AQUI — estado do projeto e plano de sprints (atualizado 07/12/2026)

App de gestão da Clínica LCR (Next.js 16 + Supabase + Vercel). Cliente: Dra. Lara/"Mila" (irmã do Matheus, dona da clínica). O Matheus (dono do pedido) está **lançando as fichas antigas uma a uma** e os dois discutiam números que não batiam; por isso houve uma **auditoria completa** (04/12/2026) e um plano de sprints aprovado. **Sprints 0–5 estão feitas e publicadas (a 5 foi publicada em 11/12/2026 SEM teste nas telas — só as RPCs foram testadas no banco). A Sprint 6 foi publicada inteira em 11/12/2026 (partes 1 e 2), também sem teste nas telas e sem cobrança real (InfiniteTag não cadastrada). A Sprint 8 foi publicada em 11/12/2026 (itens 1–7; o 8 depende da Mila e o 9 fica para quando o volume crescer). Próximo: Sprint 7, quando chegar o material da Mila/cunhado, e o resto da 8.**

> Relatório completo (problemas, evidências, dados reais): `../DOCS/AUDITORIA-SISTEMA-2026-12-04.md` (seção 7 = sprints). Perguntas pendentes da Mila: `../DOCS/SPRINT0-CONFERENCIA-MILA.md`. **`DOCS/` não vai pro git** (só existe nesta máquina); por isso o essencial está repetido aqui.

## Placar

| Sprint | Tema | Estado | Commit (main) |
|---|---|---|---|
| 0 | Limpar dados atuais | ✅ parte técnica feita; resto depende da Mila | — |
| 1 | Cadastro retroativo sem estragar dados | ✅ publicada | `ce7ec34` |
| 2 | Dinheiro confiável + sem limite de 1.000 + conciliação | ✅ publicada (falta só taxas/comissão, ver "Pendências") | `ead82dd` |
| 3 | Poder corrigir tudo (editar/desfazer) | ✅ publicada | `b55b99b` |
| 4 | Pedidos rápidos (alerta de saúde, lixeira, resumo do dia, patrimônio) | ✅ publicada | `cf1d567` |
| 5 | Agenda e Orçamento prontos para uso | ✅ publicada (sem teste nas telas; migration 0047 aplicada) | ver `git log` |
| 6 | Sublocação completa (check-in/out, cobrança, QR) | ✅ publicada (0048 + 0049; sem teste nas telas nem cobrança real) | ver `git log` |
| 7 | Antes/depois e receituário próprio | ✅ publicada 18/12 (7A completo; 7B: papel timbrado + quem assina; sem modelos/medicamentos do cunhado, que não existem) | `1622ba9` |
| 8 | Robustez e acabamentos | 🟡 itens 1–7 publicados (0050; sem teste nas telas); falta 8 (comissão por vigência, depende da Mila) e 9 (escala) | ver `git log` |

## O que já existe (não refazer)

- **`lib/dinheiro.ts` = regra ÚNICA de "quanto entrou"** (Financeiro, Dashboard, Relatórios, A Receber, ficha usam). Caixa (`transacoes_financeiras`) vale de 2026 em diante; parcelas pagas antes de 2026 = "histórico das fichas"; parcela paga em 2026 sem par no caixa = "a conciliar" (fora dos totais). `FORMAS_PAGAMENTO` é lista única. **Nunca some parcela + caixa por conta própria.**
- **`lib/datas.ts`**: `hojeISO()` (fuso de Brasília, também no servidor), `ymd`, `diaDe`, `vencimentosMensais`. **Nunca use `toISOString()` para data** (às 21h vira amanhã) nem `new Date("yyyy-mm-dd")` (vira o dia anterior).
- **`lib/db.ts`**: listas paginadas (`buscarTodas`, sem corte de 1.000). `DB.pacientes.atualizar(id, patch)` grava **só campos alterados** — não use `save` com o paciente inteiro em edição. `DB.pacientes.list()` não traz quem está na lixeira (`list({comLixeira:true})` traz; telas de dinheiro usam). `DB.pacientes.mesclar`, `paraLixeira`, `restaurar`, `remove` (apagar de vez; o banco recusa se tem cobrança).
- **Procedimento pago ↔ cobrança ↔ caixa** andam juntos: `DB.contas.sincronizarDoProcedimento` (cria/atualiza/apaga a cobrança; `contas_receber.procedimento_id`). Procedimento de orçamento tem `procedimentos.orcamento_id` e **não** gera cobrança própria.
- **Conciliação** ficha × planilha: `/admin/conciliacao` (`transacoes_financeiras.parcela_conciliada_id`).
- **A Receber**: baixa com data, corrigir parcela, desfazer pagamento, reabrir cobrança. **Financeiro**: editar, marcar pago, reajustar série. **Evolução**: editar com histórico (gatilho no banco). **Estoque**: movimentação grava data/motivo/quem + desfazer (`movimentar_estoque` RPC) + custo unitário e patrimônio. **Profissional**: inativar, não apagar.
- **Prontuário**: nunca abre outro paciente se não achar o pedido; alerta de saúde no topo (`lib/alertasSaude.ts`, `components/AlertaSaude.tsx`); data da ficha na aba Anamnese.
- **Lixeira de paciente** (30 dias; cron `/api/cron/manter-banco` chama `limpar_lixeira_pacientes`). **Resumo do dia** (`components/ResumoDoDia.tsx`, `lib/resumoDoDia.ts`) com liga/desliga **por usuário** (`profiles.preferencias`).
- **Secretária NÃO vê o caixa** (decisão do Matheus): menu e páginas Financeiro/Relatórios/Conciliação/Comissões escondidos (`components/SemAcessoCaixa.tsx`, `useVeCaixa`). A Receber continua liberado pra ela.
- Migrations aplicadas no banco: até **0046**. (0040 mesclar, 0041 cobrança↔procedimento, 0042 conciliação, 0043 edição com histórico/estoque, 0044 lixeira, 0045 preferências + proteção do perfil, 0046 custo do estoque.)

## ✅ SPRINT 5 — Agenda e Orçamento (publicada 11/12/2026; roteiro de teste nas telas ainda pendente)

**Objetivo / pronto quando:** a clínica usar agenda e orçamento por uma semana sem nenhum nome ou valor errado. **Contexto:** agenda e orçamentos estão **vazios no banco** (0 registros) — nada quebrou ainda; corrigir **antes** de começarem a usar. Migration provável: **0047**.

### Agenda (`src/app/admin/agenda/page.tsx`, `lib/db.ts` → `DB.agendamentos`)
1. **P1 — nome vem do cadastro.** `agendamentos.paciente` é uma **cópia em texto** do nome: renomear o paciente não atualiza a agenda. A grade, o modal, a Recuperação (`admin/relacionamento`) e o histórico devem mostrar o nome pelo `paciente_id` (cadastro); o texto só vale para paciente **sem cadastro** (campo `telefone` já existe para esse caso).
2. **P2 — editar consulta nunca desliga o vínculo.** `handleSave` refaz o vínculo com `patients.find(p => nomeNormalizado(p.nome) === alvo)`: paciente renomeado → não acha → **perde o `paciente_id`**; homônimos → liga ao primeiro. Trocar por **escolha em lista** (busca por nome/CPF/telefone, `datalist` hoje) com aviso de homônimo; ao **editar**, manter o `pacienteId` existente. Idem `relacionamento/page.tsx` (`pacienteDe` casa por `p.nome === a.paciente`) e `DB.agendamentos.vincularPorNome` (só liga quem não tem vínculo e sem ambiguidade).
3. **A1 — várias consultas no mesmo horário aparecem todas.** `renderCelula` usa `visiveis.find(...)` e mostra **só a primeira** por meia hora. Mostrar todas (lado a lado/empilhadas) ou "+N" clicável.
4. **A2 — aviso de conflito** de consulta (mesmo profissional ou mesma cadeira/`marcadorId`). Hoje `conflitos()` só alerta contra **sublocação/bloqueio** (flag `soSublocacao`); reaproveitar a função para consulta × consulta, com `confirm` "Salvar assim".
5. **A3 — consulta longa ocupa o bloco inteiro** (60 min hoje só aparece na célula de início; o resto parece livre). Altura do bloco proporcional a `dur`.
6. **Escala:** `loadData` baixa **todos** os agendamentos. Buscar só o intervalo visível (semana ± 1) com filtro `data` no banco (novo `DB.agendamentos.doPeriodo(de, ate)`); o mini-calendário/navegação recarrega ao trocar de semana. (Paginação já evita corte, mas tende a ficar lento com anos de histórico.)
7. **Solicitação online aceita** (`DB.solicitacoes.aceitar`) insere o agendamento **sem `paciente_id`**: ligar ao paciente existente (casar por telefone dígitos/CPF/nome; se ambíguo, perguntar na tela de Solicitações).
8. **A4:** aba "Consultas" do prontuário → "Ir para a Agenda" deve abrir na semana/data da consulta (`?data=yyyy-mm-dd`).

### Orçamento (`src/app/admin/orcamentos/page.tsx`, `DB.orcamentos`, `lib/orcamentoAprovacao.ts`)
1. **E1 — aprovado/aceito não pode ser editado como rascunho.** `salvar()` grava sempre `status: "rascunho"`; abrir+salvar um aprovado o volta a rascunho e, ao aprovar de novo, **gera os procedimentos duplicados**. Decisão sugerida: aprovado fica **somente leitura** com botão "Criar nova versão" (cópia em rascunho, sem tocar nos procedimentos já gerados; a versão antiga fica "substituído"). Se o link do paciente já foi enviado/aceito, não deixar alterar o que ele assinou.
2. **E2 — "Gerar cobrança" só uma vez.** O botão fica visível depois de gerar e cada clique cria **outra** cobrança (`DB.contas.gerarDoOrcamento`). Esconder e mostrar "cobrança gerada" + link para A Receber; garantir no banco: **índice único parcial** `contas_receber(orcamento_id) where orcamento_id is not null and status <> 'cancelada'` (hoje não há duplicadas).
3. **Botão "Recusar"** (o funil do Dashboard sempre mostra 0). `DB.orcamentos.setStatus` existe e **não checa erro**.
4. **`DB.orcamentos.salvar` não é atômico:** apaga os itens e reinsere; se a inserção falhar, o orçamento fica **sem itens**. Fazer por **RPC** (`salvar_orcamento(cabecalho jsonb, itens jsonb)` numa transação) — padrão igual a `mesclar_pacientes` (0040).
5. **`DB.orcamentos.aprovar`** marca "aprovado" **antes** de inserir os procedimentos e **não checa o erro** do insert → pode ficar aprovado sem procedimentos. Fazer por RPC (`aprovar_orcamento(id, profissional_id)`: valida status, insere procedimentos, marca aprovado — tudo ou nada). `procedimentosDoOrcamento` já aplica o **desconto %** e grava `orcamento_id`. O aceite pelo link (`api/p/[token]/route.ts`) reaproveita a mesma função.
6. Aba "Orçamentos" do prontuário: coluna **Itens** sempre "—" (a lista não carrega itens); "Ver em A Receber" leva `?id=` que A Receber ignora (filtrar por paciente).

**Decisões da Sprint 5:** nova versão de orçamento aprovado marca a antiga como `recusado` (sem status novo) e a aprovação da nova relança procedimentos (apagar repetidos no prontuário). Aceite pelo link (`api/p/[token]`) segue sem RPC (rollback manual). Agenda carrega semana ±1 (`DB.agendamentos.doPeriodo`).

**Teste nas telas feito em 12/12/2026** (agenda, orçamento, sublocação, odontograma em massa, editar perfil, auditoria) com dados ZZ, apagados no fim. Achados: catálogo de procedimentos **vazio** no banco (importar o padrão antes de usar orçamento); cobrança de orçamento substituído/excluído ficava aberta → corrigido: nova versão, Recusar e Excluir **cancelam a cobrança sem pagamento** do orçamento; com pagamento ela fica e aparece um aviso para ajustar em A Receber (`DB.contas.ativasDoOrcamento`/`cancelarVarias`).

### Como testar a Sprint 5 (roteiro)
Crie dados **"ZZ"** (paciente "ZZ Teste"): renomear o paciente e reabrir a consulta (nome muda, vínculo permanece); duas consultas no mesmo horário (ambas visíveis; aviso de conflito); aprovar → tentar editar → nova versão (procedimentos não duplicam); gerar cobrança 2× (2ª recusada); recusar; salvar orçamento com falha simulada (itens preservados). **Apague tudo no final.**

## 🗺️ SPRINT 6 — Sublocação completa

**Origem:** pedido da Mila (viu num sistema de teste do cunhado e "amou"). **Hoje:** a sublocação é só **reserva de sala na agenda** (migration 0039: `agendamentos.status='sublocacao'`, `sublocacao_modalidade` hora/turno/diaria, `serie_id` p/ reserva fixa semanal; dentista de fora = `profissionais.tipo='sublocatario'`; **sala = `marcadores`**; helpers `faixaModalidade`, `conflitos` em `agenda/page.tsx`). Falta cobrar. **Depende da Sprint 5** (agenda arrumada). Migration provável: **0048**.

**Página nova `/admin/sublocacao`** (item no menu, perto de Agenda) com 4 abas:
1. **Panorama da semana** — grade salas (marcadores) × dias com quem ocupa cada turno; navegação por semana; clique abre a reserva.
2. **Reservas e uso do dia** — lista de hoje com estado: *aguardando · em uso · finalizado · cobrado · pago*. Botões por linha: **Check-in**, **Check-out**, **Cobrar**, **WhatsApp**, **Marcar como pago**.
3. **Profissionais parceiros** — cadastro dos `sublocatario` com **telefone** (hoje `profissionais` não tem: nova coluna), **preço por hora, turno e diária** (novas colunas `preco_hora/preco_turno/preco_diaria`).
4. **Histórico de faturamento** — por parceiro e mês: horas/diárias usadas, valor cobrado, pago, em aberto; exportar CSV/PDF (padrão `window.print`).

**Fluxo:**
- **Check-in** grava `agendamentos.checkin_em` (nova coluna) e a agenda mostra o bloco **"● em uso"**. Pode ser feito **sem reserva prévia**: cria a reserva na hora (início = agora, sala escolhida, `dur` provisório).
- **Check-out** grava `checkout_em`, ajusta `dur` ao tempo real e abre pop-up com o **valor sugerido** = tabela do parceiro × tempo de uso (modalidade hora: arredonda conforme regra abaixo; turno/diária: valor fixo; passou da janela reservada → horas extras a preço/hora). **Valor editável** antes de cobrar.
- **Cobrar:** cria registro em **nova tabela `cobrancas_sublocacao`** (`id, clinica_id, agendamento_id, profissional_id, valor, status aberta|paga|cancelada, pagto_link, pagto_order_nsu ("sub-<id>"), pagto_slug, pago_em, forma_pagamento, transacao_id`), gera link **InfinitePay** (`lib/pagamentos/infinitepay.ts` → `criarLink`; copiar o padrão de `api/pagamentos/link/route.ts`) e mostra **QR code** do link (adicionar dependência `qrcode` + `@types/qrcode`, gerar no cliente; o QR leva à página de checkout, onde o parceiro escolhe Pix ou cartão). **Webhook** (`api/pagamentos/webhook/route.ts`) passa a reconhecer `order_nsu` com prefixo `sub-` e dar baixa na `cobrancas_sublocacao` (revalidando via `payment_check`, como hoje).
- **WhatsApp:** `wa.me/55<telefone>?text=` com valor + link (padrão de `enviarLinkWhatsApp` em `receber/page.tsx`).
- **Marcar como pago** (manual) ou pelo webhook → **lança a receita no caixa**: `transacoes_financeiras` tipo `receita`, categoria **"Sublocação"** (já existe no Financeiro), data = dia do pagamento, forma de pagamento, descrição "Sublocação — Dr. X · sala · dd/mm". **Não somar por fora:** o caixa é a fonte (regra de `lib/dinheiro.ts`).

**Depende da Mila / decisões a confirmar:** tabela de preços (hora/turno/diária; igual p/ todos ou por parceiro); **regra de arredondamento** do tempo (minuto a minuto, meia hora ou hora cheia); **InfiniteTag** em Configurações › Minha Clínica (sem ela o link sai em **modo demonstração**, `mock: true`); o que significa a forma **"Descontado"** na planilha; **secretária:** sugerimos que faça check-in/check-out/cobrar mas **não veja a aba Histórico de faturamento nem edite preços** (confirmar com o Matheus).

**Parte 1 — publicada 11/12/2026 (sem teste nas telas):** migration **0048** (`profissionais.telefone/preco_hora/preco_turno/preco_diaria`; `agendamentos.checkin_em/checkout_em/sublocacao_valor`). Página `/admin/sublocacao` com abas Reservas de hoje (check-in, check-in sem reserva, check-out com valor sugerido editável, desfazer check-in), Panorama da semana e Profissionais parceiros. Valor sugerido em `lib/sublocacao.ts`. `DB.agendamentos.registrarUso` grava só o uso. Agenda mostra "● em uso"/"✓".
**Decisões do Matheus (11/12):** arredondamento em **meia hora para cima** (mínimo 30 min) até a Mila decidir; **secretária não edita preço e não vê o Histórico de faturamento** (`papel === "secretaria"`); entrega em 2 partes.
**Parte 2 — publicada 11/12/2026 (sem teste nas telas):** migration **0049** — tabela `cobrancas_sublocacao` (uma não cancelada por agendamento, índice único parcial), gatilho `cobranca_sub_gera_caixa` (SECURITY DEFINER) lança/atualiza/apaga a receita no caixa (categoria "Sublocação", coluna `transacoes_financeiras.cobranca_sublocacao_id`). `DB.cobrancasSub` (criar, marcarPaga, desfazerPagamento, cancelar). `api/pagamentos/link` aceita `{cobrancaSubId}` (order_nsu `sub-<id>`); o webhook desvia `sub-` para `baixaSublocacao`. Tela: Cobrar (link + QR via `qrcode`), WhatsApp, Marcar como pago, Cancelar, Desfazer pagamento (não p/ secretária), quadro "Dias anteriores sem pagamento" (60 dias) e aba Histórico de faturamento (CSV + imprimir; oculta p/ secretária). Testado no banco com secretária simulada (transação desfeita).
**Falta para "pronto" de verdade:** InfiniteTag em Configurações (sem ela o link é demonstração), teste real de pagamento/webhook, roteiro nas telas, resposta da Mila sobre preços/arredondamento e sobre a forma "Descontado".

**Pronto quando:** uma reserva percorre check-in → check-out → valor sugerido → cobrar (link+QR) → pago → receita aparece no Financeiro e no Dashboard uma única vez; testado com webhook simulado (modo demonstração). Teste real de cobrança só com a InfiniteTag cadastrada.

## 🗺️ SPRINT 7 — Antes/depois e receituário próprio

**Depende de material:** foto/PDF do **receituário de papel** que a clínica usa; **modelos de receituário e atestado** e **catálogo de medicamentos** do sistema do cunhado (pedir exportação/prints). Migration provável: **0049**.

### 7A — Antes e depois (aba Arquivos do prontuário)
- **Onde:** botão "Antes e depois" em `components/AnexosTab.tsx`; componente novo `components/AntesDepois.tsx`. Nova categoria **"antes-depois"** em `CATEGORIAS` (a coluna `anexos.categoria` é texto livre, **sem constraint** — não precisa de migration).
- **Fluxo:** escolher 2 fotos do paciente (categoria foto, por data) **ou** enviar novas (use `comprimirImagem` de `lib/imagem.ts`; ela já converte HEIC) → **alinhar** (zoom/arrastar cada foto num quadro de mesmo enquadramento) → escolher layout (lado a lado, empilhado) e **ver também como slider** (arrastar para comparar) → rótulos **"Antes"/"Depois"** com as datas (padrão = data do anexo, editável) → opcional **logo** da clínica (`clinicas.logo_url`) → **exportar** imagem (1080×1080 quadrado ou 1080×1350 retrato) por `canvas.toBlob`. O re-encode do canvas **remove o EXIF** (localização, etc.).
- **Carregar as fotos sem "taint" de CORS:** baixar o arquivo com `storage.download(path)` (Blob → `URL.createObjectURL`), não usar a URL assinada direto no canvas. Criar `DB.anexos.baixar(path)`.
- **Salvar no prontuário** como anexo `categoria: "antes-depois"` (`DB.anexos.upload` com o Blob) e botão **baixar**.
- **Regra de divulgação (CFO 196/2019 — termo de consentimento assinado):** o app já guarda `pacientes.autoriza_imagem` (resposta do paciente no link `/p/[token]`). **Exportar "para redes sociais" fica bloqueado se `autorizaImagem !== true`**, com o motivo na tela e atalho para enviar o link de assinatura (`EnviarLinkPacienteModal`); **salvar no prontuário/uso clínico** continua liberado. Registrar em `DB.auditoria.registrar("exportacao", "paciente", id, "antes/depois")`. Sem preço/promoção na imagem. **Confirmar com CFO/advogado** o efeito da LGPD antes de a clínica postar.
- **Testar:** gerar duas imagens de teste no navegador (canvas), montar, exportar e conferir dimensões; paciente "ZZ" sem autorização → exportação bloqueada; com autorização → libera.

**7A publicado em 18/12/2026 (testado nas telas com paciente ZZ, apagado; falta testar exportação com paciente autorizado e foto HEIC/celular):** `components/AntesDepois.tsx` (botão "Antes e depois" na aba Arquivos; `AnexosTab` recebe `paciente`), `DB.anexos.baixar`, categoria `antes-depois` no tipo `Anexo`. Escolher foto do paciente ou enviar nova (vira anexo "Foto", convertida por `comprimirImagem`), arrastar + zoom por foto, lado a lado / empilhado / comparar (divisória), rótulo com data editável, logo `/assets/logo-lcr.png`, 1080×1080 ou 1080×1350, tela cheia, salvar no prontuário, baixar (uso clínico, livre) e exportar p/ redes (só com `autorizaImagem === true`; senão atalho p/ o link). Exportações vão para `auditoria`.

### 7B — Receituário no modelo da clínica (`components/DocumentosTab.tsx`, `lib/documentos/modelos.ts`, `lib/receituario/medicamentos.ts`)
- **Hoje:** `MODELOS` (receituário, atestado, declaração, termo, em branco) geram texto; `montarHtmlImpressao` imprime A4 com cabeçalho simples (nome/endereço da clínica) e assinatura desenhada; modelos próprios em `modelos_documento` com placeholders `{{paciente}} {{cpf}} {{cidade}} {{data}} {{dataExtenso}} {{clinica}}` (`aplicarPlaceholders`); medicamentos: base em código (15) + `medicamentos` (nome, posologia, ativo).
- **Reproduzir o papel que a clínica usa:** receituário com o **layout idêntico** (cabeçalho/logo, bloco do paciente, corpo, profissional + **CRO**, carimbo/assinatura, rodapé, tamanho A4/A5, 1 ou 2 vias). Criar `montarHtmlReceituario` separado de `montarHtmlImpressao`. **Precisa da foto/PDF do papel** — não adivinhar o layout.
- **Profissional que prescreve:** seletor no documento (hoje `autor` = usuário logado); nova coluna `documentos.profissional_id`; imprime nome + CRO (`profissionais.cro`). Novos placeholders `{{profissional}}`, `{{cro}}`.
- **Modelos prontos de receituário e atestado** (os que a Mila curtiu no sistema do cunhado): importar como linhas de `modelos_documento` (tela Config › Documentos já lista/edita). **Texto clínico vem do cunhado/Dra. Lara — não inventar**; ela revisa antes de ligar.
- **Catálogo de medicamentos da clínica:** importar a lista dele (nome + posologia, categoria se houver) para `medicamentos` — tela de **importar CSV** em Config › Documentos (reaproveitar o leitor de CSV de `admin/migracao`/`pacientes`), **sem duplicar** (nome normalizado, `nomeNormalizado` de `lib/db.ts`). Opcional: coluna `medicamentos.categoria` para agrupar na lista de inserção. **A Dra. Lara revisa posologias** antes de usar.
- **Pronto quando:** o receituário impresso fica igual ao de papel, com nome/CRO do profissional certo; modelos e catálogo importados aparecem no editor; ela consegue **editar o texto e imprimir** um receituário/atestado em ≤ 3 cliques.

## 🗺️ SPRINT 8 — Robustez e acabamentos

1. **Permissões por módulo valendo por endereço.** `lib/permissoes.ts` (`MODULOS`, `podeVerModulo`) só esconde o menu (`Sidebar`); digitando `/admin/financeiro` a pessoa entra. Aplicar no servidor em `src/proxy.ts` (mapa rota → módulo; secretária: bloquear `/admin/financeiro`, `/relatorios`, `/conciliacao`, `/comissoes`; `permissoes[mod] === false` → redirecionar com aviso). O RLS do caixa já bloqueia a secretária por papel; avaliar `pode_modulo(key)` no RLS para tabelas sensíveis (fase 2).
2. **Varredura de "erros engolidos".** Escritas sem checar `error` (achadas por `grep "^\s*await sb()" lib/db.ts`): `salvar` orçamento (delete de itens), `aprovar` (insert de procedimentos), `setStatus`, `linksPaciente.criar` (status "enviado"), `desfazerBaixa` (soltar conciliação), `anexos.remove` (storage); e `api/pagamentos/link` (update da parcela) e `api/pagamentos/webhook` (updates sem checar). Toda falha deve aparecer na tela; nunca "sucesso" falso. (Itens de orçamento saem na Sprint 5.)
3. **Bug no pagamento online:** `api/pagamentos/link/route.ts` seleciona `pacientes.telefone`, mas a coluna é **`tel`** → nome/telefone do cliente não vão para o checkout. Corrigir. E o webhook grava forma **"Pix (InfinitePay)" / "Cartão (InfinitePay)"**, fora da lista única `FORMAS_PAGAMENTO` (o relatório por forma racha): padronizar (sugestão: `PIX` / `Cartão de Crédito`, mantendo o `pagto_slug` como origem).
4. **Ações em sequência que param no meio** (numeração de prontuários em `pacientes/page.tsx`, status em massa do odontograma): relatar "X de Y feitos" e permitir continuar.
5. **Odontograma — status em massa** (`aplicarStatusMassa` em `prontuario/page.tsx`) age em procedimentos que **contêm** o dente: uma prótese 14–16 muda ao selecionar só o 15. Aplicar só se **todos** os dentes do procedimento estiverem selecionados; senão perguntar "aplicar ao procedimento inteiro (14–16)?".
6. **Busca de paciente** (`pacientes/page.tsx`): telefone e CPF por **dígitos** (ignorar máscara), nome sem acento/maiúscula (`nomeNormalizado`).
7. **Editar Perfil do prontuário** só edita 5 campos: reaproveitar o formulário completo da tela Pacientes (extrair componente) em vez de duplicar.
8. **Comissão:** mudar o % do profissional **recalcula todo o histórico**; guardar o % vigente no momento (ex.: em cada procedimento concluído ou tabela de vigência). **Alinhar com o trabalho de taxas/comissão** (depende das respostas da Mila).
9. **Escala (continuação do F5):** Dashboard/Relatórios/Comissões ainda baixam tabelas inteiras (paginadas) e somam no navegador; passar a filtrar por período no banco (e/ou views/RPC de totais) quando o volume crescer.
10. Dívida de lint existente (`any` em `lib/db.ts`, regras do React Compiler): **não aumentar**; limpar só se sobrar tempo.

**Feito em 11/12/2026 (itens 1–7):** permissões por endereço em `src/proxy.ts` usando `telaBloqueada()`/`regraDaRota()` de `lib/permissoes.ts` (manda para `/admin?sem_acesso=<tela>`, aviso em `components/AvisoSemAcesso.tsx`; toda tela nova de `/admin` precisa entrar no mapa `ROTAS`). Migration **0050**: desfazer a baixa de uma parcela solta a conciliação no banco (antes, com a secretária, o update no caixa dava 0 linhas sem erro). `linksPaciente.criar` devolve `{token, aviso}`. O webhook usa as formas `PIX` e `Cartão de Crédito`. O status em massa do odontograma só muda o procedimento se todos os dentes estiverem marcados; senão pergunta. Numeração de prontuários e status em massa mostram "X de Y" e continuam de onde pararam. A busca de pacientes ignora acento e máscara. "Editar Perfil" do prontuário abre `/admin/pacientes?editar=ID&voltar=prontuario`.
**Lição de teste (RLS):** ao simular a secretária em SQL, crie os dados com `clinica_id` explícito; senão o update dela afeta 0 linhas e o teste parece falhar.

**Pronto quando:** secretária não consegue abrir telas de caixa nem por endereço; nenhuma escrita no banco falha em silêncio; pagamento online leva nome/telefone e entra na lista única de formas.

## 💬 Respostas da Mila (16/12/2026) e o que já virou código (publicado em 18/12/2026, commit 1622ba9)

- **Sublocação:** R$ 50/h, R$ 200 turno, R$ 400 diária, **igual para todos** → `PRECO_PADRAO` em `lib/sublocacao.ts` (preço no cadastro do parceiro, se houver, tem prioridade). **Tempo exato, minuto a minuto, mínimo 1 h** (extra de turno/diária também por minuto). Hoje **não há sublocatários**.
- **InfiniteTag:** `$lcamilamm` (ainda NÃO cadastrada em Configurações › Minha Clínica). Ela comentou "precisamos mudar o CEP" (não ficou claro de quê: InfinitePay, papel timbrado ou cadastro).
- **Receituário:** papel timbrado 150×210 mm em 2 versões (Dra. Lara com CRO-BA 15247 no topo; Clínica só logo) → `public/assets/receituario/*.jpg` + `montarHtmlTimbrado` em `lib/documentos/modelos.ts`; "Imprimir" na aba Documentos pergunta papel, quem assina (nome+CRO de `profissionais`) e "só o texto" (bloco já impresso). **Não há lista de medicamentos do cunhado** (a dele foi gerada por IA) — manter a base atual; ela pediu para "pegar o que o Vinícius fez" (não temos acesso).
- **Antes/depois:** é para controle/mostrar ao paciente → **salvar/ver/exportar para uso clínico sem autorização**; só **postar em rede social** exige `autoriza_imagem`.
- **Catálogo do orçamento:** ela vai lançar os preços; o valor do item continua editável no orçamento (já é).
- **Caixa:** continuam na planilha até o sistema entrar em uso.
- **Taxas (InfinitePay, plano 1 dia útil, maquininha):** Visa/Master débito 1,37%, 1x 3,15%, 2x 5,39%, 3x 6,12%, 4x 6,85%, 5x 7,57%, 6x 8,28%, 7x 8,99%, 8x 9,69%, 9x 10,38%, 10x 11,06%, 11x 11,74%, 12x 12,40%. Elo/Amex débito 2,58%, 1x 4,91%, 2x 6,47%, 3x 7,20%, 4x 7,92%, 5x 8,63%, 6x 9,33%, 7x 10,03%, 8x 10,72%, 9x 11,41%, 10x 12,08%, 11x 12,75%, 12x 13,41%. **PIX 0%. Imposto 6% só quando emite NF.**
- **Comissão:** ela acha complicado o sistema calcular; prefere lançar **só o que a clínica recebeu**. Welington já repassa o líquido (tira material e % dele); Talita: recebe na máquina, tira imposto + taxa (+ laboratório às vezes) e divide; Paloma: idem. **Talita, Welington e Paloma ainda atendem sob demanda** (não é só a Dra. Lara). Paga quando o paciente paga. Planilha 2026: **profissionais = líquido, Dra. Lara = bruto**. "Descontado" = repasse do Welington abatido do aluguel de sublocação que ele devia. → **Não implementar cálculo de comissão sem decidir com o Matheus.**
- **Dados que ela já corrigiu:** Alécio 11/08 (planilha corrigida; 18/08 são 2 procedimentos 80+150, no sistema separados), endereço do Alécio (bairro Edson José, nº 35), alergia da Carla (corrigida), Carla 610 (líquido do Welington, estava em 06/10, corrigido). Bárbara: planilha líquida × sistema bruto ("veja com a IA o melhor"). Carla 2022/2024 e Cinthia: pagos de verdade. Dirceu R$ 50 em dinheiro, faltou na planilha.
- **Conciliação:** muitos sem relação → botão **"Não é este"** (descarta a sugestão; guardado em `profiles.preferencias.conciliacao_nao_e`, por usuário; "Rever descartadas" devolve).

## ⏸️ Pendências que dependem da Mila (não inventar)

- **Taxas e comissão (resto da Sprint 2):** lançar valor **bruto**, calcular taxa da maquininha + imposto da NF → **líquido** → comissão do profissional (% do líquido); no caixa a receita entra bruta e taxa/imposto viram despesas automáticas; repasse vira conta a pagar. **Aguarda respostas** (seção 7 de `SPRINT0-CONFERENCIA-MILA.md`): taxas por forma/parcelas, % da NF, ordem dos descontos, % de cada profissional (Talita, Welington, Paloma **saíram em 09/11/2026**; hoje só a Dra. Lara atende), se a planilha está bruta ou líquida.
- **Caixa de 11/11/2026 em diante está vazio** no app (o último lançamento é de 10/11): eles ainda não retomaram. **Não lançar nada por conta própria.**
- **Dados atuais serão provavelmente refeitos do zero** quando o sistema estiver 100% ("não precisa apagar os que já tem"). Há 29 pagamentos de ficha (R$ 4.430) esperando conciliação pela Mila; 11 parcelas (R$ 1.740) e 3 procedimentos pagos sem cobrança (R$ 899,60) para ela conferir. **Não "corrigir" esses dados sem pedir.**
- Endereço do Alécio ("Rua D, Edson José" — o "Edson José" é bairro?). Linha do caixa do Dirceu (R$ 50, 17/09) a confirmar.
- Possível ponto de dado: ficha da Carla Lauise diz alérgica a Paracetamol **e** usa Paracetamol (provável erro de preenchimento no papel).

## 🧰 Regras de ouro (como trabalhar aqui)

**Caminho:** `/Users/matheusmoitinh0/Documents/PROJETOS 2026/CLINICA LCR/gestao` — o usuário é **`matheusmoitinh0`** (sem "o" depois do "h"); já houve `cd` falhando por erro de digitação.

**Branch e deploy (importante — o site na raiz NÃO pode mudar):**
- Trabalhe na branch `site-reestruturacao` e faça commit só de `gestao/`. **Nunca** faça merge dessa branch na `main` (ela tem a reestruturação do site que a Dra. Lara **não aprovou**). A `main` recebe **só `gestao/`**, assim (sem trocar de branch):
  ```bash
  cd "/Users/matheusmoitinh0/Documents/PROJETOS 2026/CLINICA LCR"
  G="$(git rev-parse --git-dir)"; rm -f "$G/index-main-tmp"; export GIT_INDEX_FILE="$G/index-main-tmp"
  git read-tree main && git rm -r -q -f --cached gestao && git read-tree --prefix=gestao/ HEAD:gestao
  T=$(git write-tree); C=$(git log -1 --format=%B HEAD | git commit-tree "$T" -p main)
  unset GIT_INDEX_FILE; rm -f "$G/index-main-tmp"; git update-ref refs/heads/main "$C" "$(git rev-parse main)"
  git diff --stat origin/main main -- . ':!gestao'   # TEM que sair vazio
  git diff --stat main HEAD -- gestao                 # TEM que sair vazio
  git push origin main && git push origin site-reestruturacao
  ```
- **O push NÃO publica.** Deploy é manual: `cd gestao && npx vercel@latest deploy --prod --yes`. Depois confira: `curl -s https://app.clinicalcr.com.br/api/p/00000000-0000-0000-0000-000000000000` → `{"error":"Link inválido."}` e um chunk novo em `/_next/static/chunks/…` (veja `grep -rl "<função nova>" .next/static/chunks` depois de um `next build`).
- **Só faça commit/deploy quando o Matheus pedir** ("Commit e deploy"). Termine mensagens de commit com a linha `Co-Authored-By` indicada no contexto da sessão.

**Banco (Supabase):**
- O app local (`npm run dev`) usa **o mesmo banco de produção**. Tudo que você testar é dado real: crie só dados com prefixo **"ZZ"** e **apague no final**; confira as contagens (pacientes 14, cobranças 72, caixa 669 no fim da Sprint 4).
- Acesso por SQL: Management API com o token de `gestao/.env.local` (`SUPABASE_ACCESS_TOKEN`, `NEXT_PUBLIC_SUPABASE_URL` → ref do projeto): `POST https://api.supabase.com/v1/projects/<ref>/database/query` com `{"query": "..."}`. **Leitura:** embrulhe em `BEGIN READ ONLY; …; COMMIT;`. **Teste de função/gatilho:** `BEGIN; …; ROLLBACK;`. **Escrita real / migration:** só com o OK do Matheus, **com backup do que muda antes** (em `DOCS/backups-sprint0/`, fora do git, tem dado de paciente). Para simular outro usuário num teste: `set local role authenticated; set local request.jwt.claims='{"sub":"<uuid>","role":"authenticated"}'`.
- Migrations ficam em `supabase/migrations/00NN_*.sql` (próxima: **0047**). Escreva idempotente (`if not exists`) e aplique via Management API.
- O plano grátis do Supabase **pausa após ~7 dias sem uso**; se "nada salva", confira o status antes de diagnosticar.

**Testar no navegador:** `preview_start` com `{name: "gestao"}` (porta 3000). O navegador do Claude **perde o login** com o tempo: peça ao Matheus para entrar em `http://localhost:3000/login` — **você nunca digita senha**. Páginas demoram ~5–7 s para carregar os dados: espere antes de ler. Edite campos de formulário via `form_input`/setter nativo (inputs React); `confirm()` do app (`useToast`) é **assíncrono — sempre `await`**.

**Qualidade antes de dizer "pronto":** `./node_modules/.bin/tsc --noEmit -p .` limpo; `next build` compilando; **lint não pode ter MAIS erros que antes** (base: `lib/db.ts` tem ~33 `no-explicit-any` antigos — compare com `git show HEAD:gestao/<arquivo> | eslint --stdin --stdin-filename <arquivo>`); teste de verdade no navegador e confira o resultado **no banco**. Relate o que **não** foi testado.

**Regras do Matheus (valem sempre):** responder em português, direto. **Nunca apagar/sobrescrever o que ele já editou/lançou** sem perguntar. Dados de paciente = LGPD (nada de logs/commit com dado real). Anamnese segue **a ordem da ficha de papel** em todas as telas. Número de prontuário **não** é atribuído ainda (segurado de propósito). Não inventar dado clínico/financeiro. Site público (raiz do repo) fica intacto.

## Mapa rápido do código

`src/app/admin/<tela>/page.tsx` (cada tela) · `src/lib/db.ts` (**toda** a camada de dados) · `src/lib/types.ts` · `src/lib/dinheiro.ts` · `src/lib/datas.ts` · `src/lib/alertasSaude.ts` · `src/lib/resumoDoDia.ts` · `src/lib/orcamentoAprovacao.ts` · `src/lib/pagamentos/` (InfinitePay) · `src/components/` (Sidebar, Toast/confirm, Odontograma, EvolucoesTab, AnexosTab, DocumentosTab, AlertaSaude, ResumoDoDia, SemAcessoCaixa) · `src/app/api/` (ai, p/[token], pagamentos, cron, usuarios) · `supabase/migrations/`.
