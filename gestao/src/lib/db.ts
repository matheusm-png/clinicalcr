import { createClient, isSupabaseConfigured } from "./supabase/client";
import { facesDoJson } from "./faces";
import { datasMensais, horizonteSemFim } from "./recorrencia";
import { procedimentosDoOrcamento } from "./orcamentoAprovacao";
import {
  Paciente,
  Procedimento,
  Anamnese,
  TransacaoFinanceira,
  Agendamento,
  ItemEstoque,
  FrigobarRegistro,
  ProcedimentoCatalogo,
  Orcamento,
  OrcamentoItem,
  ContaReceber,
  Parcela,
  Clinica,
  Usuario,
  Evolucao,
  Anexo,
  CapturaLote,
  Documento,
  Profissional,
  Marcador,
  CobrancaSublocacao,
  ModeloDoc,
  Medicamento,
  ModeloAnamnese,
  Protese,
  SolicitacaoAgendamento,
  Auditoria,
  EstoqueMovimento,
} from "./types";
import { hojeISO, vencimentosMensais } from "./datas";

// ============================================================
// Fachada de dados — agora backada pelo Supabase (Postgres + RLS).
// Mantém a MESMA forma da API antiga (DB.pacientes.list/get/save/remove,
// DB.financeiro.add/update, etc.), porém TODOS os métodos são async.
// A segurança é garantida por RLS no banco, não por este cliente.
// ============================================================

const sb = () => createClient();

// Usuário logado (perfil) — usado para carimbar autor em evoluções, anexos,
// documentos e anamneses no lugar do nome fixo antigo. Retorna null no modo
// demonstração ou se não houver sessão.
export async function usuarioAtual(): Promise<{ id: string; nome: string; papel: string } | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = sb();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase
    .from("profiles")
    .select("nome, papel")
    .eq("id", user.id)
    .maybeSingle();
  return { id: user.id, nome: profile?.nome || user.email || "", papel: profile?.papel || "" };
}

// "" não é uma data válida no Postgres — normaliza para null.
const orNull = (v: unknown) => (v === "" || v === undefined ? null : v);

// ─── Mappers (snake_case no banco ↔ camelCase no app) ─────
const fromPaciente = (r: any): Paciente => ({
  id: r.id,
  nome: r.nome,
  nascimento: r.nascimento ?? "",
  cpf: r.cpf ?? "",
  tel: r.tel ?? "",
  plano: r.plano ?? "Particular",
  status: r.status,
  sexo: r.sexo ?? "",
  estadoCivil: r.estado_civil ?? "",
  rg: r.rg ?? "",
  orgaoEmissor: r.orgao_emissor ?? "",
  email: r.email ?? "",
  contatoEmergencia: r.contato_emergencia ?? "",
  telEmergencia: r.tel_emergencia ?? "",
  cep: r.cep ?? "",
  endereco: r.endereco ?? "",
  numero: r.numero ?? "",
  complemento: r.complemento ?? "",
  bairro: r.bairro ?? "",
  cidade: r.cidade ?? "",
  uf: r.uf ?? "",
  proximaRevisao: r.proxima_revisao ?? "",
  prontuario: r.prontuario ?? undefined,
  consentimentoLgpd: r.consentimento_lgpd ?? false,
  consentimentoLgpdEm: r.consentimento_lgpd_em ?? "",
  consentimentoLgpdVersao: r.consentimento_lgpd_versao ?? "",
  consentimentoWhatsapp: r.consentimento_whatsapp ?? false,
  // Só leitura aqui (toPaciente não grava): quem responde é o paciente, pelo link.
  autorizaImagem: r.autoriza_imagem ?? undefined,
  autorizaImagemEm: r.autoriza_imagem_em ?? undefined,
  excluidoEm: r.excluido_em ?? undefined,
  excluidoPor: r.excluido_por ?? undefined,
  criadoEm: r.created_at,
});
const toPaciente = (p: Paciente) => ({
  nome: p.nome,
  nascimento: orNull(p.nascimento),
  cpf: p.cpf,
  tel: p.tel,
  plano: p.plano,
  status: p.status,
  sexo: orNull(p.sexo),
  estado_civil: orNull(p.estadoCivil),
  rg: orNull(p.rg),
  orgao_emissor: orNull(p.orgaoEmissor),
  email: orNull(p.email),
  contato_emergencia: orNull(p.contatoEmergencia),
  tel_emergencia: orNull(p.telEmergencia),
  cep: orNull(p.cep),
  endereco: orNull(p.endereco),
  numero: orNull(p.numero),
  complemento: orNull(p.complemento),
  bairro: orNull(p.bairro),
  cidade: orNull(p.cidade),
  uf: orNull(p.uf),
  proxima_revisao: orNull(p.proximaRevisao),
  // Só envia a coluna quando há número atribuído. Assim o cadastro de paciente
  // continua funcionando mesmo antes da migration 0031 ser aplicada; só a
  // numeração em lote depende dela.
  ...(p.prontuario != null ? { prontuario: p.prontuario } : {}),
  consentimento_lgpd: p.consentimentoLgpd ?? false,
  consentimento_lgpd_em: orNull(p.consentimentoLgpdEm),
  consentimento_lgpd_versao: orNull(p.consentimentoLgpdVersao),
  consentimento_whatsapp: p.consentimentoWhatsapp ?? false,
});

// Campo do app → coluna do banco, para gravar SÓ o que mudou (ver
// DB.pacientes.atualizar). Gravar o cadastro inteiro "de memória" desfazia a
// correção que outra pessoa tinha acabado de fazer em outra tela.
const COLUNA_PACIENTE: Partial<Record<keyof Paciente, string>> = {
  nome: "nome", nascimento: "nascimento", cpf: "cpf", tel: "tel", plano: "plano", status: "status",
  sexo: "sexo", estadoCivil: "estado_civil", rg: "rg", orgaoEmissor: "orgao_emissor", email: "email",
  contatoEmergencia: "contato_emergencia", telEmergencia: "tel_emergencia", cep: "cep",
  endereco: "endereco", numero: "numero", complemento: "complemento", bairro: "bairro",
  cidade: "cidade", uf: "uf", proximaRevisao: "proxima_revisao", prontuario: "prontuario",
  consentimentoLgpd: "consentimento_lgpd", consentimentoLgpdEm: "consentimento_lgpd_em",
  consentimentoLgpdVersao: "consentimento_lgpd_versao", consentimentoWhatsapp: "consentimento_whatsapp",
  excluidoEm: "excluido_em", excluidoPor: "excluido_por",
};

// Só os campos de `depois` que são diferentes de `antes` (para salvar a edição
// de um formulário sem regravar o que ninguém mexeu).
export function camposAlterados(antes: Paciente, depois: Paciente): Partial<Paciente> {
  const out: Partial<Paciente> = {};
  (Object.keys(COLUNA_PACIENTE) as (keyof Paciente)[]).forEach((k) => {
    const a = antes[k] ?? "";
    const d = depois[k] ?? "";
    if (k in depois && a !== d) (out as Record<string, unknown>)[k] = depois[k];
  });
  return out;
}

const fromProcedimento = (r: any): Procedimento => ({
  id: r.id,
  pacienteId: r.paciente_id,
  dente: r.dente,
  faces: facesDoJson(r.faces),
  procedimento: r.procedimento,
  custo: Number(r.custo),
  status: r.status,
  profissionalId: r.profissional_id ?? undefined,
  obs: r.obs ?? "",
  data: r.data ?? "",
  formaPagto: r.forma_pagamento ?? "",
  pago: r.pago ?? false,
  nfEmitida: r.nf_emitida ?? false,
  retornoEm: r.retorno_em ?? "",
  retornoObs: r.retorno_obs ?? "",
  orcamentoId: r.orcamento_id ?? undefined,
  criadoEm: r.created_at,
});
const toProcedimento = (p: Procedimento) => ({
  paciente_id: p.pacienteId,
  dente: String(p.dente),
  // Só vai quando a tela informa faces (undefined = não mexe na coluna).
  ...(p.faces !== undefined ? { faces: p.faces && Object.keys(p.faces).length ? p.faces : null } : {}),
  procedimento: p.procedimento,
  custo: p.custo,
  status: p.status,
  profissional_id: p.profissionalId ?? null,
  obs: orNull(p.obs),
  data: orNull(p.data),
  forma_pagamento: orNull(p.formaPagto),
  pago: p.pago ?? false,
  nf_emitida: p.nfEmitida ?? false,
  retorno_em: orNull(p.retornoEm),
  retorno_obs: orNull(p.retornoObs),
});


// Nome "achatado" para comparação: sem acento, sem espaço duplo, minúsculo.
// A agenda aceita nome digitado livre, então o vínculo por texto precisa
// tolerar acento e espaçamento diferentes ("José  Silva" == "jose silva").
export const nomeNormalizado = (s?: string): string =>
  (s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

// Pacientes que parecem ser a mesma pessoa: mesmo nome (sem acento/espaço) ou
// mesmo CPF. Regra única para todo cadastro (manual, CSV, anamnese, ficha).
export const soDigitos = (s?: string) => (s || "").replace(/\D/g, "");
export function possiveisDuplicados(
  lista: Paciente[],
  alvo: { nome?: string; cpf?: string },
  ignorarId?: number,
): Paciente[] {
  const n = nomeNormalizado(alvo.nome);
  const cpf = soDigitos(alvo.cpf);
  if (!n && cpf.length !== 11) return [];
  return lista.filter(
    (p) =>
      p.id !== ignorarId &&
      ((n && nomeNormalizado(p.nome) === n) || (cpf.length === 11 && soDigitos(p.cpf) === cpf)),
  );
}

// Data em que o procedimento foi EXECUTADO. Usa a data informada; registros
// anteriores à migration 0032 caem para a data de digitação (created_at).
// Fonte única para relatórios, comissões e ordenação no prontuário.
export const dataProcedimento = (p: Procedimento): string | undefined =>
  p.data || p.criadoEm;

const fromAnamnese = (r: any): Anamnese => ({
  id: r.id,
  pacienteId: r.paciente_id,
  pacienteNome: r.paciente_nome ?? "",
  respostas: r.respostas ?? {},
  assinatura: r.assinatura ?? "",
  assinadaEm: r.assinada_em ?? undefined,
  data: r.data ?? "",
  status: r.status ?? "Assinado",
  criadoEm: r.created_at,
});
const toAnamnese = (a: Anamnese) => ({
  paciente_id: orNull(a.pacienteId),
  paciente_nome: orNull(a.pacienteNome),
  respostas: a.respostas ?? {},
  assinatura: orNull(a.assinatura),
  data: orNull(a.data),
  status: a.status ?? "Assinado",
});

const fromFinanceiro = (r: any): TransacaoFinanceira => ({
  id: r.id,
  tipo: r.tipo,
  descricao: r.descricao,
  valor: Number(r.valor),
  categoria: r.categoria ?? "",
  data: r.data,
  status: r.status,
  formaPagto: r.forma_pagamento ?? "",
  serieId: r.serie_id ?? undefined,
  serieParcela: r.serie_parcela ?? undefined,
  serieTotal: r.serie_total ?? undefined,
  serieSemFim: r.serie_sem_fim ?? false,
  parcelaId: r.parcela_id ?? undefined,
  parcelaConciliadaId: r.parcela_conciliada_id ?? undefined,
  criadoEm: r.created_at,
});
const toFinanceiro = (t: TransacaoFinanceira) => ({
  tipo: t.tipo,
  descricao: t.descricao,
  valor: t.valor,
  categoria: t.categoria,
  data: orNull(t.data),
  status: t.status,
  forma_pagamento: orNull(t.formaPagto),
  // Só manda as colunas de série quando há série: lançamento avulso continua
  // salvando mesmo se a migration 0035 ainda não tiver sido aplicada.
  ...(t.serieId
    ? {
        serie_id: t.serieId,
        serie_parcela: t.serieParcela ?? null,
        serie_total: t.serieTotal ?? null,
        ...(t.serieSemFim ? { serie_sem_fim: true } : {}),
      }
    : {}),
  ...(t.parcelaConciliadaId ? { parcela_conciliada_id: t.parcelaConciliadaId } : {}),
});

const fromAgendamento = (r: any): Agendamento => ({
  id: r.id,
  paciente: r.paciente,
  pacienteId: r.paciente_id ?? undefined,
  telefone: r.telefone ?? "",
  proc: r.proc ?? "",
  data: r.data,
  hora: r.hora,
  min: r.min,
  dur: r.dur,
  status: r.status,
  sublocacaoModalidade: r.sublocacao_modalidade ?? undefined,
  serieId: r.serie_id ?? undefined,
  checkinEm: r.checkin_em ?? undefined,
  checkoutEm: r.checkout_em ?? undefined,
  sublocacaoValor: r.sublocacao_valor != null ? Number(r.sublocacao_valor) : undefined,
  profissionalId: r.profissional_id ?? undefined,
  marcadorId: r.marcador_id ?? undefined,
  presenca: r.presenca ?? "agendado",
  recuperacao: r.recuperacao ?? undefined,
  cancelado: r.cancelado ?? false,
  obs: r.obs ?? "",
  criadoEm: r.created_at,
});
const toAgendamento = (a: Agendamento) => ({
  paciente: a.paciente,
  paciente_id: a.pacienteId ?? null,
  telefone: orNull(a.telefone),
  proc: a.proc,
  data: a.data,
  hora: a.hora,
  min: a.min,
  dur: a.dur,
  status: a.status,
  // Só manda as colunas novas quando é sublocação: assim consulta comum
  // continua salvando mesmo antes da migration 0039 rodar.
  ...(a.status === "sublocacao"
    ? { sublocacao_modalidade: a.sublocacaoModalidade ?? null, serie_id: a.serieId ?? null }
    : {}),
  profissional_id: a.profissionalId ?? null,
  marcador_id: a.marcadorId ?? null,
  presenca: a.presenca ?? "agendado",
  recuperacao: a.recuperacao ?? null,
  cancelado: a.cancelado ?? false,
  obs: orNull(a.obs),
});

const fromCobrancaSub = (r: any): CobrancaSublocacao => ({
  id: r.id,
  agendamentoId: r.agendamento_id ?? undefined,
  profissionalId: r.profissional_id ?? undefined,
  descricao: r.descricao ?? "Sublocação",
  valor: Number(r.valor),
  status: r.status,
  pagtoLink: r.pagto_link ?? undefined,
  pagtoOrderNsu: r.pagto_order_nsu ?? undefined,
  pagoEm: r.pago_em ?? undefined,
  formaPagamento: r.forma_pagamento ?? undefined,
  criadoEm: r.created_at,
});

const fromProfissional = (r: any): Profissional => ({
  id: r.id,
  nome: r.nome,
  especialidade: r.especialidade ?? "",
  cro: r.cro ?? "",
  cor: r.cor ?? "#0f766e",
  ativo: r.ativo,
  comissaoPercentual: r.comissao_percentual != null ? Number(r.comissao_percentual) : 0,
  tipo: r.tipo === "sublocatario" ? "sublocatario" : "clinica",
  telefone: r.telefone ?? "",
  precoHora: r.preco_hora != null ? Number(r.preco_hora) : undefined,
  precoTurno: r.preco_turno != null ? Number(r.preco_turno) : undefined,
  precoDiaria: r.preco_diaria != null ? Number(r.preco_diaria) : undefined,
  criadoEm: r.created_at,
});
const toProfissional = (p: Profissional) => ({
  nome: p.nome,
  especialidade: orNull(p.especialidade),
  cro: orNull(p.cro),
  cor: p.cor,
  ativo: p.ativo ?? true,
  comissao_percentual: p.comissaoPercentual ?? 0,
  ...(p.tipo ? { tipo: p.tipo } : {}),
  // Colunas da 0048 só para sublocatário: equipe segue salvando sem elas.
  ...(p.tipo === "sublocatario"
    ? {
        telefone: orNull(p.telefone),
        preco_hora: p.precoHora ?? null,
        preco_turno: p.precoTurno ?? null,
        preco_diaria: p.precoDiaria ?? null,
      }
    : {}),
});

const fromEstoque = (r: any): ItemEstoque => ({
  id: r.id,
  nome: r.nome,
  quantidade: r.quantidade,
  minimo: r.minimo,
  categoria: r.categoria ?? "",
  fornecedor: r.fornecedor ?? "",
  unidade: r.unidade ?? "",
  obs: r.obs ?? "",
  fabricante: r.fabricante ?? "",
  lote: r.lote ?? "",
  dataFabricacao: r.data_fabricacao ?? "",
  dataValidade: r.data_validade ?? "",
  custoUnitario: r.custo_unitario != null ? Number(r.custo_unitario) : undefined,
  criadoEm: r.created_at,
});
const toEstoque = (i: ItemEstoque) => ({
  nome: i.nome,
  quantidade: i.quantidade,
  minimo: i.minimo,
  categoria: i.categoria,
  fornecedor: i.fornecedor,
  unidade: orNull(i.unidade),
  obs: orNull(i.obs),
  fabricante: orNull(i.fabricante),
  lote: orNull(i.lote),
  data_fabricacao: orNull(i.dataFabricacao),
  data_validade: orNull(i.dataValidade),
  custo_unitario: i.custoUnitario ?? null,
});

const fromFrigobar = (r: any): FrigobarRegistro => ({
  id: r.id,
  data: r.data,
  entradaHora: r.entrada_hora ?? "",
  entradaTemp: r.entrada_temp != null ? Number(r.entrada_temp) : undefined,
  saidaHora: r.saida_hora ?? "",
  saidaTemp: r.saida_temp != null ? Number(r.saida_temp) : undefined,
  acaoCorretiva: r.acao_corretiva ?? "",
  responsavel: r.responsavel ?? "",
  obs: r.obs ?? "",
  criadoEm: r.created_at,
});
const toFrigobar = (f: FrigobarRegistro) => ({
  data: f.data,
  entrada_hora: orNull(f.entradaHora),
  entrada_temp: f.entradaTemp ?? null,
  saida_hora: orNull(f.saidaHora),
  saida_temp: f.saidaTemp ?? null,
  acao_corretiva: f.acaoCorretiva ?? "",
  responsavel: f.responsavel ?? "",
  obs: f.obs ?? "",
});

const fromCatalogo = (r: any): ProcedimentoCatalogo => ({
  id: r.id,
  nome: r.nome,
  categoria: r.categoria ?? "",
  preco: Number(r.preco),
  duracaoMin: r.duracao_min ?? undefined,
  ativo: r.ativo,
  criadoEm: r.created_at,
});
const toCatalogo = (c: ProcedimentoCatalogo) => ({
  nome: c.nome,
  categoria: orNull(c.categoria),
  preco: c.preco,
  duracao_min: c.duracaoMin ?? null,
  ativo: c.ativo ?? true,
});

const fromOrcamento = (r: any): Orcamento => ({
  id: r.id,
  pacienteId: r.paciente_id,
  status: r.status,
  desconto: Number(r.desconto),
  total: Number(r.total),
  observacoes: r.observacoes ?? "",
  aprovadoEm: r.aprovado_em ?? undefined,
  aceiteEm: r.aceite_em ?? undefined,
  aceiteAssinatura: r.aceite_assinatura ?? undefined,
  criadoEm: r.created_at,
});
const fromOrcItem = (r: any): OrcamentoItem => ({
  id: r.id,
  orcamentoId: r.orcamento_id,
  catalogoId: r.catalogo_id ?? undefined,
  descricao: r.descricao,
  dente: r.dente ?? "",
  quantidade: r.quantidade,
  valorUnitario: Number(r.valor_unitario),
});
const fromParcela = (r: any): Parcela => ({
  id: r.id,
  contaId: r.conta_id,
  numero: r.numero,
  valor: Number(r.valor),
  vencimento: r.vencimento ?? "",
  pago: r.pago,
  pagoEm: r.pago_em ?? undefined,
  formaPagamento: r.forma_pagamento ?? "",
  pagtoLink: r.pagto_link ?? undefined,
  pagtoOrderNsu: r.pagto_order_nsu ?? undefined,
  pagtoSlug: r.pagto_slug ?? undefined,
});
const fromConta = (r: any): ContaReceber => ({
  id: r.id,
  pacienteId: r.paciente_id,
  orcamentoId: r.orcamento_id ?? undefined,
  descricao: r.descricao,
  valorTotal: Number(r.valor_total),
  status: r.status,
  nfEmitida: r.nf_emitida ?? false,
  procedimentoId: r.procedimento_id ?? undefined,
  criadoEm: r.created_at,
});
const fromProtese = (r: any): Protese => ({
  id: r.id,
  pacienteId: r.paciente_id,
  tipo: r.tipo,
  dente: r.dente ?? "",
  laboratorio: r.laboratorio ?? "",
  cor: r.cor ?? "",
  material: r.material ?? "",
  valor: r.valor != null ? Number(r.valor) : 0,
  status: r.status,
  enviadoEm: r.enviado_em ?? undefined,
  previsaoRetorno: r.previsao_retorno ?? undefined,
  instaladoEm: r.instalado_em ?? undefined,
  obs: r.obs ?? "",
  criadoEm: r.created_at,
});
const fromSolicitacao = (r: any): SolicitacaoAgendamento => ({
  id: r.id,
  nome: r.nome,
  telefone: r.telefone,
  email: r.email ?? "",
  procedimento: r.procedimento ?? "",
  dataPreferida: r.data_preferida ?? undefined,
  periodo: r.periodo ?? "qualquer",
  horaPreferida: r.hora_preferida ?? undefined,
  minPreferida: r.min_preferida ?? undefined,
  obs: r.obs ?? "",
  status: r.status,
  agendamentoId: r.agendamento_id ?? undefined,
  criadoEm: r.created_at,
});
const toProtese = (p: Protese): Record<string, unknown> => ({
  paciente_id: p.pacienteId,
  tipo: p.tipo,
  dente: p.dente ?? "",
  laboratorio: p.laboratorio ?? "",
  cor: p.cor ?? "",
  material: p.material ?? "",
  valor: p.valor ?? 0,
  status: p.status,
  enviado_em: orNull(p.enviadoEm),
  previsao_retorno: orNull(p.previsaoRetorno),
  instalado_em: orNull(p.instaladoEm),
  obs: p.obs ?? "",
});

const fromAuditoria = (r: any): Auditoria => ({
  id: r.id,
  usuarioId: r.usuario_id ?? undefined,
  usuarioNome: r.usuario_nome ?? "",
  acao: r.acao,
  entidade: r.entidade,
  entidadeId: r.entidade_id ?? undefined,
  detalhe: r.detalhe ?? "",
  criadoEm: r.created_at,
});

const fromEvolucao = (r: any): Evolucao => ({
  id: r.id,
  pacienteId: r.paciente_id,
  texto: r.texto,
  autor: r.autor ?? "",
  editadoEm: r.editado_em ?? undefined,
  editadoPor: r.editado_por ?? undefined,
  historico: Array.isArray(r.historico) ? r.historico : [],
  criadoEm: r.created_at,
});

const fromDocumento = (r: any): Documento => ({
  id: r.id,
  pacienteId: r.paciente_id,
  tipo: r.tipo ?? "outro",
  titulo: r.titulo,
  conteudo: r.conteudo,
  assinatura: r.assinatura ?? "",
  autor: r.autor ?? "",
  criadoEm: r.created_at,
});
const toDocumento = (d: Documento) => ({
  paciente_id: d.pacienteId,
  tipo: d.tipo,
  titulo: d.titulo,
  conteudo: d.conteudo,
  assinatura: orNull(d.assinatura),
  autor: orNull(d.autor),
});

// ─── CRUD genérico ────────────────────────────────────────
// Aviso único quando o backend ainda não está configurado.
let _avisou = false;
function semBackend(): boolean {
  if (isSupabaseConfigured()) return false;
  if (!_avisou) {
    console.warn("[DB] Supabase não configurado — rodando sem backend. Veja supabase/SETUP.md.");
    _avisou = true;
  }
  return true;
}

// O Supabase devolve no máximo 1.000 linhas por pedido. Sem isto, passando de
// 1.000 registros os mais novos sumiam das telas e dos totais sem aviso.
// `montar` precisa criar a consulta do zero a cada página (já com a ordenação).
const PAGINA = 1000;
/* eslint-disable @typescript-eslint/no-explicit-any -- builder do supabase-js é genérico demais para tipar aqui */
async function buscarTodas(
  montar: () => any,
): Promise<{ data: any[]; error: { message: string } | null }> {
  const out: any[] = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await montar().range(de, de + PAGINA - 1);
    if (error) return { data: out, error };
    out.push(...(data ?? []));
    if (!data || data.length < PAGINA) break;
  }
  return { data: out, error: null };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

async function listTable<T>(
  table: string,
  fromRow: (r: any) => T,
  filter?: { col: string; val: unknown },
): Promise<T[]> {
  if (semBackend()) return [];
  const { data, error } = await buscarTodas(() => {
    let query = sb().from(table).select("*");
    if (filter) query = query.eq(filter.col, filter.val);
    return query.order("id", { ascending: true });
  });
  if (error) {
    console.error(`[DB] listar ${table}:`, error.message);
    return [];
  }
  return data.map(fromRow);
}

async function getTable<T>(
  table: string,
  fromRow: (r: any) => T,
  id: number | string,
): Promise<T | null> {
  if (semBackend()) return null;
  const { data, error } = await sb()
    .from(table)
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    console.error(`[DB] obter ${table}#${id}:`, error.message);
    return null;
  }
  return data ? fromRow(data) : null;
}

async function saveTable<T extends { id?: number }>(
  table: string,
  toRow: (x: T) => Record<string, unknown>,
  fromRow: (r: any) => T,
  item: T,
): Promise<T> {
  if (semBackend()) {
    throw new Error("Supabase não configurado — não é possível salvar. Veja supabase/SETUP.md.");
  }
  const row = toRow(item);
  // Tem id real → update; senão → insert (o Postgres gera o id).
  const builder = item.id
    ? sb().from(table).update(row).eq("id", item.id)
    : sb().from(table).insert(row);
  const { data, error } = await builder.select().single();
  if (error) {
    console.error(`[DB] salvar ${table}:`, error.message);
    throw error;
  }
  return fromRow(data);
}

async function removeTable(table: string, id: number | string): Promise<void> {
  if (semBackend()) return;
  const { error } = await sb().from(table).delete().eq("id", id);
  if (error) {
    console.error(`[DB] remover ${table}#${id}:`, error.message);
    throw error;
  }
}

// ─── API pública (mesma forma de antes, agora async) ──────
export const DB = {
  pacientes: {
    // Só os pacientes que NÃO estão na lixeira. `comLixeira: true` traz todos
    // (para mostrar o nome em telas de dinheiro, que continuam mostrando a cobrança).
    async list(opts?: { comLixeira?: boolean }): Promise<Paciente[]> {
      if (semBackend()) return [];
      const { data, error } = await buscarTodas(() => {
        const q = sb().from("pacientes").select("*");
        return (opts?.comLixeira ? q : q.is("excluido_em", null)).order("id", { ascending: true });
      });
      if (error) {
        console.error("[DB] listar pacientes:", error.message);
        return [];
      }
      return data.map(fromPaciente);
    },
    // Paciente na lixeira conta como "não encontrado" (não abre prontuário).
    async get(id: number | string): Promise<Paciente | null> {
      const p = await getTable<Paciente>("pacientes", fromPaciente, id);
      return p && !p.excluidoEm ? p : null;
    },
    // ── Lixeira (30 dias) ──
    async listarLixeira(): Promise<Paciente[]> {
      if (semBackend()) return [];
      const { data, error } = await buscarTodas(() =>
        sb().from("pacientes").select("*").not("excluido_em", "is", null).order("excluido_em", { ascending: false }),
      );
      if (error) {
        console.error("[DB] listar lixeira:", error.message);
        return [];
      }
      return data.map(fromPaciente);
    },
    // "Excluir": manda para a lixeira. Nada é apagado.
    async paraLixeira(id: number): Promise<void> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const u = await usuarioAtual();
      const { error } = await sb()
        .from("pacientes")
        .update({ excluido_em: new Date().toISOString(), excluido_por: u?.nome ?? null })
        .eq("id", id);
      if (error) throw error;
    },
    async restaurar(id: number): Promise<void> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const { error } = await sb().from("pacientes").update({ excluido_em: null, excluido_por: null }).eq("id", id);
      if (error) throw error;
    },
    save: (p: Paciente) => saveTable<Paciente>("pacientes", toPaciente, fromPaciente, p),
    remove: (id: number | string) => removeTable("pacientes", id),
    // Junta o duplicado `remover` no `manter` (tudo dele passa para o que fica).
    // Uma transação no banco (migration 0040): ou mescla inteiro ou nada.
    async mesclar(manter: number, remover: number): Promise<void> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const { error } = await sb().rpc("mesclar_pacientes", { p_manter: manter, p_remover: remover });
      if (error) {
        console.error("[DB] mesclar pacientes:", error.message);
        throw error;
      }
    },
    // Tem cobrança (histórico financeiro)? Então não pode ser excluído, só inativado.
    async temFinanceiro(id: number): Promise<boolean> {
      if (semBackend()) return false;
      const { count } = await sb().from("contas_receber").select("id", { count: "exact", head: true }).eq("paciente_id", id);
      return (count ?? 0) > 0;
    },
    // Grava SÓ os campos informados (o resto do cadastro fica como está no banco).
    async atualizar(id: number, patch: Partial<Paciente>): Promise<Paciente> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const completo = toPaciente({ nome: "", cpf: "", tel: "", plano: "", status: "Ativo", ...patch } as Paciente) as Record<string, unknown>;
      const row: Record<string, unknown> = {};
      (Object.keys(patch) as (keyof Paciente)[]).forEach((k) => {
        const col = COLUNA_PACIENTE[k];
        if (!col) return;
        row[col] = k === "prontuario" ? (patch.prontuario ?? null) : completo[col];
      });
      if (!Object.keys(row).length) {
        const atual = await getTable<Paciente>("pacientes", fromPaciente, id);
        if (!atual) throw new Error("Paciente não encontrado.");
        return atual;
      }
      const { data, error } = await sb().from("pacientes").update(row).eq("id", id).select().single();
      if (error) {
        console.error("[DB] atualizar paciente:", error.message);
        throw error;
      }
      return fromPaciente(data);
    },
    // Importação em lote (clinica_id é carimbado pelo default do banco).
    async importar(lista: Paciente[]): Promise<number> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      if (!lista.length) return 0;
      const rows = lista.map(toPaciente);
      const { data, error } = await sb().from("pacientes").insert(rows).select("id");
      if (error) throw error;
      return (data ?? []).length;
    },
  },

  procedimentos: {
    list: (pacienteId?: number | string) =>
      listTable<Procedimento>(
        "procedimentos",
        fromProcedimento,
        pacienteId != null ? { col: "paciente_id", val: pacienteId } : undefined,
      ),
    get: (id: number | string) => getTable<Procedimento>("procedimentos", fromProcedimento, id),
    save: (p: Procedimento) =>
      saveTable<Procedimento>("procedimentos", toProcedimento, fromProcedimento, p),
    remove: (id: number | string) => removeTable("procedimentos", id),
  },

  anamneses: {
    list: (pacienteId?: number | string) =>
      listTable<Anamnese>(
        "anamneses",
        fromAnamnese,
        pacienteId != null ? { col: "paciente_id", val: pacienteId } : undefined,
      ),
    save: (a: Anamnese) => saveTable<Anamnese>("anamneses", toAnamnese, fromAnamnese, a),
    remove: (id: number | string) => removeTable("anamneses", id),
  },

  financeiro: {
    list: () => listTable<TransacaoFinanceira>("transacoes_financeiras", fromFinanceiro),
    get: (id: number | string) =>
      getTable<TransacaoFinanceira>("transacoes_financeiras", fromFinanceiro, id),
    add: (t: TransacaoFinanceira) =>
      saveTable<TransacaoFinanceira>("transacoes_financeiras", toFinanceiro, fromFinanceiro, t),
    update: (t: TransacaoFinanceira) =>
      saveTable<TransacaoFinanceira>("transacoes_financeiras", toFinanceiro, fromFinanceiro, t),
    remove: (id: number | string) => removeTable("transacoes_financeiras", id),
    // Recorrência: grava todas as parcelas de uma vez (um insert só — ou entram
    // todas ou nenhuma).
    async addSerie(lista: TransacaoFinanceira[]): Promise<number> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      if (!lista.length) return 0;
      const { data, error } = await sb()
        .from("transacoes_financeiras")
        .insert(lista.map(toFinanceiro))
        .select("id");
      if (error) {
        console.error("[DB] salvar série:", error.message);
        throw error;
      }
      return (data ?? []).length;
    },
    // Cancela a série a partir de uma data: apaga as parcelas dessa data em
    // diante que ainda estão pendentes. As já pagas ficam (é histórico de caixa).
    // Na série sem fim, também desliga a renovação (senão ela recriaria as
    // parcelas apagadas na próxima vez que o Financeiro abrir).
    async cancelarSerie(serieId: string, aPartirDe: string): Promise<number> {
      if (semBackend()) return 0;
      const { error: flagErr } = await sb()
        .from("transacoes_financeiras")
        .update({ serie_sem_fim: false })
        .eq("serie_id", serieId)
        .eq("serie_sem_fim", true);
      if (flagErr) {
        console.error("[DB] desligar renovação da série:", flagErr.message);
        throw flagErr;
      }
      const { data, error } = await sb()
        .from("transacoes_financeiras")
        .delete()
        .eq("serie_id", serieId)
        .gte("data", aPartirDe)
        .eq("status", "pendente")
        .select("id");
      if (error) {
        console.error("[DB] cancelar série:", error.message);
        throw error;
      }
      return (data ?? []).length;
    },
    // Reajuste da série: muda valor/descrição/categoria/forma desta parcela e das
    // próximas AINDA PENDENTES (as já pagas são histórico e ficam como estão).
    // Na série sem fim a renovação copia a última parcela, então o reajuste segue.
    async atualizarSerieAPartir(
      serieId: string,
      aPartirDe: string,
      patch: Pick<TransacaoFinanceira, "valor" | "descricao" | "categoria" | "formaPagto">,
    ): Promise<number> {
      if (semBackend()) return 0;
      const { data, error } = await sb()
        .from("transacoes_financeiras")
        .update({
          valor: patch.valor,
          descricao: patch.descricao,
          categoria: patch.categoria,
          forma_pagamento: orNull(patch.formaPagto),
        })
        .eq("serie_id", serieId)
        .gte("data", aPartirDe)
        .eq("status", "pendente")
        .select("id");
      if (error) {
        console.error("[DB] reajustar série:", error.message);
        throw error;
      }
      return (data ?? []).length;
    },
    // Série sem fim: completa as parcelas até 12 meses à frente de hoje.
    // Chamado ao abrir o Financeiro (sem cron). Recebe a lista já carregada
    // e devolve quantas parcelas criou. Copia valor/descrição/categoria da
    // última parcela (se alguém corrigiu o valor dela, o reajuste segue).
    // Vence no dia da 1ª parcela (ou no último dia, em mês mais curto).
    async renovarSemFim(todas: TransacaoFinanceira[]): Promise<number> {
      if (semBackend()) return 0;
      const series = new Map<string, TransacaoFinanceira[]>();
      for (const t of todas) {
        if (!t.serieId || !t.serieSemFim) continue;
        const arr = series.get(t.serieId) ?? [];
        arr.push(t);
        series.set(t.serieId, arr);
      }
      if (!series.size) return 0;
      const ate = horizonteSemFim();
      const novas: TransacaoFinanceira[] = [];
      for (const [serieId, parcelas] of series) {
        parcelas.sort((a, b) => (a.serieParcela ?? 0) - (b.serieParcela ?? 0));
        const ultima = parcelas[parcelas.length - 1];
        if (!ultima.data || ultima.data.slice(0, 7) >= ate) continue;
        const primeira = parcelas.find((p) => p.serieParcela === 1);
        const dia = Number((primeira ?? ultima).data.slice(8, 10)) || 1;
        // Começa no mês seguinte ao da última parcela, no dia de vencimento da série.
        const [y, m] = ultima.data.split("-").map(Number);
        const idx = y * 12 + (m - 1) + 1;
        const inicio = `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
        datasMensais(inicio, { ate }).forEach((d, i) =>
          novas.push({
            tipo: ultima.tipo,
            descricao: ultima.descricao,
            valor: ultima.valor,
            categoria: ultima.categoria,
            formaPagto: ultima.formaPagto,
            data: d,
            status: "pendente",
            serieId,
            serieParcela: (ultima.serieParcela ?? parcelas.length) + i + 1,
            serieSemFim: true,
          }),
        );
      }
      if (!novas.length) return 0;
      // ignoreDuplicates: se outra tela renovou ao mesmo tempo, não duplica.
      const { data, error } = await sb()
        .from("transacoes_financeiras")
        .upsert(novas.map(toFinanceiro), { onConflict: "serie_id,serie_parcela", ignoreDuplicates: true })
        .select("id");
      if (error) {
        console.error("[DB] renovar séries sem fim:", error.message);
        return 0;
      }
      return (data ?? []).length;
    },
    // Conciliação (0042): diz que esta linha do caixa (planilha) É o pagamento
    // desta parcela da ficha — assim ele não conta duas vezes nem fica "a conciliar".
    async conciliar(transacaoId: number, parcelaId: number | null): Promise<void> {
      if (semBackend()) return;
      const { error } = await sb()
        .from("transacoes_financeiras")
        .update({ parcela_conciliada_id: parcelaId })
        .eq("id", transacaoId);
      if (error) throw error;
    },
    // Import em lote (migração). clinica_id carimbado pelo banco.
    async importar(lista: TransacaoFinanceira[]): Promise<number> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      if (!lista.length) return 0;
      const rows = lista.map(toFinanceiro);
      const { data, error } = await sb().from("transacoes_financeiras").insert(rows).select("id");
      if (error) throw error;
      return (data ?? []).length;
    },
  },

  agendamentos: {
    list: () => listTable<Agendamento>("agendamentos", fromAgendamento),
    // Só o intervalo pedido (datas 'yyyy-mm-dd', inclusive): a grade não baixa anos de histórico.
    async doPeriodo(de: string, ate: string): Promise<Agendamento[]> {
      if (semBackend()) return [];
      const { data, error } = await buscarTodas(() =>
        sb().from("agendamentos").select("*").gte("data", de).lte("data", ate).order("id", { ascending: true }),
      );
      if (error) throw new Error(error.message);
      return data.map(fromAgendamento);
    },
    // Check-in/check-out da sublocação: grava só o uso real, sem tocar no resto da reserva.
    async registrarUso(
      id: number,
      uso: { checkinEm?: string | null; checkoutEm?: string | null; dur?: number; sublocacaoValor?: number | null },
    ): Promise<void> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const patch: Record<string, unknown> = {};
      if (uso.checkinEm !== undefined) patch.checkin_em = uso.checkinEm;
      if (uso.checkoutEm !== undefined) patch.checkout_em = uso.checkoutEm;
      if (uso.dur !== undefined) patch.dur = uso.dur;
      if (uso.sublocacaoValor !== undefined) patch.sublocacao_valor = uso.sublocacaoValor;
      const { error } = await sb().from("agendamentos").update(patch).eq("id", id).eq("status", "sublocacao");
      if (error) throw error;
    },
    async contarSerieAPartir(serieId: string, data: string): Promise<number> {
      if (semBackend()) return 0;
      const { count, error } = await sb()
        .from("agendamentos")
        .select("id", { count: "exact", head: true })
        .eq("serie_id", serieId)
        .gte("data", data);
      if (error) throw new Error(error.message);
      return count ?? 0;
    },

    // Liga ao paciente os agendamentos que foram criados só com o nome digitado
    // (sem paciente_id) — caso comum: a pessoa liga e agenda ANTES de existir
    // cadastro. Sem isso o histórico de consultas dela nasce vazio para sempre.
    // Devolve quantos foram vinculados.
    async vincularPorNome(pacienteId: number, nome: string): Promise<number> {
      if (semBackend()) return 0;
      const alvo = nomeNormalizado(nome);
      if (!alvo) return 0;
      const { data, error } = await buscarTodas(() =>
        sb().from("agendamentos").select("id, paciente").is("paciente_id", null).order("id"),
      );
      if (error) return 0;
      const ids = data.filter((a) => nomeNormalizado(a.paciente) === alvo).map((a) => a.id);
      if (!ids.length) return 0;
      const { error: upErr } = await sb().from("agendamentos").update({ paciente_id: pacienteId }).in("id", ids);
      if (upErr) return 0;
      return ids.length;
    },
    get: (id: number | string) => getTable<Agendamento>("agendamentos", fromAgendamento, id),
    save: (a: Agendamento) =>
      saveTable<Agendamento>("agendamentos", toAgendamento, fromAgendamento, a),
    remove: (id: number | string) => removeTable("agendamentos", id),
    // Reservas de sala fixas (sublocação): insere a série inteira de uma vez.
    async inserirVarios(lista: Agendamento[]): Promise<number> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      if (!lista.length) return 0;
      const { data, error } = await sb().from("agendamentos").insert(lista.map(toAgendamento)).select("id");
      if (error) throw error;
      return (data ?? []).length;
    },
    // Cancela a série a partir de uma data (inclusive). Datas anteriores ficam
    // como histórico do que foi usado.
    async removerSerieAPartir(serieId: string, data: string): Promise<number> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const { data: rows, error } = await sb()
        .from("agendamentos")
        .delete()
        .eq("serie_id", serieId)
        .gte("data", data)
        .select("id");
      if (error) throw error;
      return (rows ?? []).length;
    },
    // Import em lote (migração). clinica_id carimbado pelo banco.
    async importar(lista: Agendamento[]): Promise<number> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      if (!lista.length) return 0;
      const rows = lista.map(toAgendamento);
      const { data, error } = await sb().from("agendamentos").insert(rows).select("id");
      if (error) throw error;
      return (data ?? []).length;
    },
  },

  estoque: {
    list: () => listTable<ItemEstoque>("itens_estoque", fromEstoque),
    get: (id: number | string) => getTable<ItemEstoque>("itens_estoque", fromEstoque, id),
    save: (i: ItemEstoque) => saveTable<ItemEstoque>("itens_estoque", toEstoque, fromEstoque, i),
    remove: (id: number | string) => removeTable("itens_estoque", id),
    // Entrada/saída: grava a movimentação (data, motivo, quem) e ajusta a
    // quantidade no banco, numa transação (0043). Devolve a quantidade nova.
    async movimentar(itemId: number, tipo: "entrada" | "saida", qtd: number, data: string, motivo?: string): Promise<number> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const u = await usuarioAtual();
      const { data: nova, error } = await sb().rpc("movimentar_estoque", {
        p_item: itemId, p_tipo: tipo, p_qtd: qtd, p_data: data || null, p_motivo: motivo ?? null, p_usuario: u?.nome ?? null,
      });
      if (error) throw error;
      return Number(nova);
    },
    async movimentos(itemId: number): Promise<EstoqueMovimento[]> {
      if (semBackend()) return [];
      const { data, error } = await sb()
        .from("estoque_movimentos").select("*").eq("item_id", itemId).order("id", { ascending: false }).limit(100);
      if (error) {
        console.error("[DB] movimentos do estoque:", error.message);
        return [];
      }
      return (data ?? []).map((r) => ({
        id: r.id, itemId: r.item_id, tipo: r.tipo, quantidade: r.quantidade, data: r.data,
        motivo: r.motivo ?? "", usuarioNome: r.usuario_nome ?? "", desfeito: !!r.desfeito, criadoEm: r.created_at,
      }));
    },
    async desfazerMovimento(id: number): Promise<number> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const { data, error } = await sb().rpc("desfazer_movimento_estoque", { p_mov: id });
      if (error) throw error;
      return Number(data);
    },
  },

  // Controle de temperatura do frigobar (Vigilância Sanitária).
  frigobar: {
    list: () => listTable<FrigobarRegistro>("frigobar_registros", fromFrigobar),
    save: (f: FrigobarRegistro) =>
      saveTable<FrigobarRegistro>("frigobar_registros", toFrigobar, fromFrigobar, f),
    remove: (id: number | string) => removeTable("frigobar_registros", id),
  },

  catalogo: {
    list: (apenasAtivos = false): Promise<ProcedimentoCatalogo[]> =>
      apenasAtivos
        ? listTable<ProcedimentoCatalogo>("procedimentos_catalogo", fromCatalogo, { col: "ativo", val: true })
        : listTable<ProcedimentoCatalogo>("procedimentos_catalogo", fromCatalogo),
    save: (c: ProcedimentoCatalogo) =>
      saveTable<ProcedimentoCatalogo>("procedimentos_catalogo", toCatalogo, fromCatalogo, c),
    remove: (id: number | string) => removeTable("procedimentos_catalogo", id),
    // Insert em lote (importação do catálogo padrão). O clinica_id é carimbado
    // pelo banco (DEFAULT clinica_atual()). Retorna quantos foram inseridos.
    importarMuitos: async (itens: ProcedimentoCatalogo[]): Promise<number> => {
      if (semBackend()) {
        throw new Error("Supabase não configurado — não é possível importar. Veja supabase/SETUP.md.");
      }
      if (itens.length === 0) return 0;
      const rows = itens.map(toCatalogo);
      const { data, error } = await sb().from("procedimentos_catalogo").insert(rows).select("id");
      if (error) {
        console.error("[DB] importar catálogo:", error.message);
        throw error;
      }
      return data?.length ?? 0;
    },
  },

  orcamentos: {
    list(pacienteId?: number | string): Promise<Orcamento[]> {
      return listTable<Orcamento>(
        "orcamentos",
        fromOrcamento,
        pacienteId != null ? { col: "paciente_id", val: pacienteId } : undefined,
      );
    },
    async get(id: number | string): Promise<Orcamento | null> {
      if (semBackend()) return null;
      const orc = await getTable<Orcamento>("orcamentos", fromOrcamento, id);
      if (!orc) return null;
      const { data } = await sb().from("orcamento_itens").select("*").eq("orcamento_id", id).order("id");
      orc.itens = (data ?? []).map(fromOrcItem);
      return orc;
    },
    // Salva cabeçalho + itens numa transação (RPC salvar_orcamento, 0047).
    // Se algo falha, nada muda: o orçamento não fica sem itens.
    async salvar(orc: Orcamento): Promise<Orcamento | null> {
      if (semBackend()) {
        throw new Error("Supabase não configurado — não é possível salvar.");
      }
      const cabecalho = {
        ...(orc.id ? { id: orc.id } : {}),
        paciente_id: orc.pacienteId,
        status: orc.status,
        desconto: orc.desconto,
        total: orc.total,
        observacoes: orNull(orc.observacoes) ?? "",
      };
      const itens = (orc.itens ?? []).map((it) => ({
        catalogo_id: it.catalogoId ?? null,
        descricao: it.descricao,
        dente: orNull(it.dente),
        quantidade: it.quantidade,
        valor_unitario: it.valorUnitario,
      }));
      const { data, error } = await sb().rpc("salvar_orcamento", { p_cabecalho: cabecalho, p_itens: itens });
      if (error) throw error;
      return this.get(Number(data));
    },
    // Aprova e gera procedimentos (Pendente) no prontuário, numa transação só
    // (RPC aprovar_orcamento, 0047): ou aprova com os procedimentos, ou nada.
    async aprovar(id: number | string, profissionalId?: number | null): Promise<Orcamento | null> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const orc = await this.get(id);
      if (!orc) throw new Error("Orçamento não encontrado.");
      const procs = orc.itens && orc.itens.length ? procedimentosDoOrcamento(orc, profissionalId) : [];
      const { error } = await sb().rpc("aprovar_orcamento", {
        p_id: Number(id),
        p_procedimentos: procs.map((p) => ({ ...p, orcamento_id: Number(id) })),
      });
      if (error) throw error;
      return this.get(id);
    },
    async setStatus(id: number | string, status: Orcamento["status"]): Promise<void> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const { error } = await sb().from("orcamentos").update({ status }).eq("id", id).neq("status", "aprovado");
      if (error) throw error;
    },
    // Nova versão (E1): a versão aprovada/aceita que foi substituída vira "recusado".
    // Os procedimentos já lançados por ela não mudam.
    async marcarSubstituido(id: number | string): Promise<void> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const { error } = await sb().from("orcamentos").update({ status: "recusado" }).eq("id", id);
      if (error) throw error;
    },
    remove: (id: number | string) => removeTable("orcamentos", id),
  },

  // Link /p/<token> pro paciente aceitar orçamento / assinar anamnese (0034).
  linksPaciente: {
    // Devolve o token e, se o orçamento não pôde ser marcado como "enviado",
    // um aviso (o link vale mesmo assim; a tela mostra o aviso).
    async criar(l: { pacienteId: number; orcamentoId?: number; anamneseId?: number }): Promise<{ token: string; aviso?: string }> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const { data, error } = await sb()
        .from("links_paciente")
        .insert({
          paciente_id: l.pacienteId,
          orcamento_id: l.orcamentoId ?? null,
          anamnese_id: l.anamneseId ?? null,
        })
        .select("token")
        .single();
      if (error) {
        console.error("[DB] criar link do paciente:", error.message);
        throw error;
      }
      // Orçamento que sai pro paciente deixa de ser rascunho.
      if (l.orcamentoId) {
        const { error: eStatus } = await sb()
          .from("orcamentos")
          .update({ status: "enviado" })
          .eq("id", l.orcamentoId)
          .eq("status", "rascunho");
        if (eStatus) {
          console.error("[DB] marcar orçamento como enviado:", eStatus.message);
          return { token: data.token as string, aviso: "Link criado, mas o orçamento não foi marcado como enviado." };
        }
      }
      return { token: data.token as string };
    },
  },

  contas: {
    // Lista contas a receber (com parcelas), opcionalmente por paciente.
    async list(pacienteId?: number | string): Promise<ContaReceber[]> {
      if (semBackend()) return [];
      const { data: contas, error } = await buscarTodas(() => {
        let q = sb().from("contas_receber").select("*");
        if (pacienteId != null) q = q.eq("paciente_id", pacienteId);
        return q.order("id", { ascending: false });
      });
      if (error) {
        console.error("[DB] listar contas:", error.message);
        return [];
      }
      const lista = contas.map(fromConta);
      if (lista.length === 0) return lista;
      // Parcelas: todas as da clínica de uma vez quando é a lista geral (evita
      // uma URL gigante com milhares de ids); por paciente, só as das contas dele.
      const ids = lista.map((c) => c.id!);
      const parc: Record<string, any>[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
      if (pacienteId == null) {
        const r = await buscarTodas(() => sb().from("parcelas").select("*").order("id"));
        if (r.error) console.error("[DB] listar parcelas:", r.error.message);
        parc.push(...r.data);
      } else {
        for (let i = 0; i < ids.length; i += 200) {
          const lote = ids.slice(i, i + 200);
          const r = await buscarTodas(() => sb().from("parcelas").select("*").in("conta_id", lote).order("id"));
          if (r.error) console.error("[DB] listar parcelas:", r.error.message);
          parc.push(...r.data);
        }
      }
      parc.sort((a, b) => a.numero - b.numero);
      const porConta: Record<number, Parcela[]> = {};
      parc.forEach((p) => {
        const m = fromParcela(p);
        (porConta[m.contaId!] ??= []).push(m);
      });
      lista.forEach((c) => (c.parcelas = porConta[c.id!] ?? []));
      return lista;
    },

    // Marca/desmarca a NF emitida de uma cobrança.
    async definirNf(contaId: number, emitida: boolean): Promise<void> {
      if (semBackend()) return;
      const { error } = await sb()
        .from("contas_receber")
        .update({ nf_emitida: emitida })
        .eq("id", contaId);
      if (error) throw error;
    },

    // Cria uma conta + suas parcelas.
    async criar(conta: ContaReceber, parcelas: Parcela[]): Promise<ContaReceber | null> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const { data, error } = await sb()
        .from("contas_receber")
        .insert({
          paciente_id: conta.pacienteId,
          orcamento_id: conta.orcamentoId ?? null,
          descricao: conta.descricao,
          valor_total: conta.valorTotal,
          status: conta.status ?? "aberta",
          nf_emitida: conta.nfEmitida ?? false,
          ...(conta.procedimentoId ? { procedimento_id: conta.procedimentoId } : {}),
        })
        .select()
        .single();
      if (error) throw error;
      const contaId = data.id as number;
      if (parcelas.length) {
        const rows = parcelas.map((p) => ({
          conta_id: contaId,
          numero: p.numero,
          valor: p.valor,
          vencimento: orNull(p.vencimento),
          pago: p.pago ?? false,
          pago_em: orNull(p.pagoEm),
          forma_pagamento: orNull(p.formaPagamento),
        }));
        const { error: e2 } = await sb().from("parcelas").insert(rows);
        if (e2) throw e2;
      }
      return fromConta(data);
    },

    // Mantém a cobrança de um procedimento pago igual ao procedimento: cria quando
    // vira pago, atualiza valor/data/forma/NF quando muda, apaga quando deixa de
    // ser pago. O caixa acompanha sozinho (gatilho da parcela, migration 0038).
    // Procedimento de orçamento não gera: é cobrado pelas parcelas do orçamento.
    async sincronizarDoProcedimento(p: Procedimento): Promise<void> {
      if (semBackend() || !p.id || p.orcamentoId) return;
      const { data: existente, error: e0 } = await sb()
        .from("contas_receber").select("id").eq("procedimento_id", p.id).maybeSingle();
      if (e0) throw e0;
      const devePagar = !!p.pago && (p.custo || 0) > 0 && p.status !== "Cancelado";
      const hoje = hojeISO();
      const desc = p.dente ? `${p.procedimento} - uni. ${p.dente}` : p.procedimento;
      if (!devePagar) {
        if (existente) {
          const { error } = await sb().from("contas_receber").delete().eq("id", existente.id);
          if (error) throw error;
        }
        return;
      }
      if (!existente) {
        await this.criar(
          { pacienteId: p.pacienteId, descricao: desc, valorTotal: p.custo, status: "quitada", nfEmitida: !!p.nfEmitida, procedimentoId: p.id },
          [{ numero: 1, valor: p.custo, pago: true, pagoEm: p.data || hoje, formaPagamento: p.formaPagto }],
        );
        return;
      }
      const { error: e1 } = await sb().from("contas_receber")
        .update({ descricao: desc, valor_total: p.custo, nf_emitida: !!p.nfEmitida, status: "quitada" })
        .eq("id", existente.id);
      if (e1) throw e1;
      const { data: parc } = await sb().from("parcelas").select("id").eq("conta_id", existente.id);
      if ((parc ?? []).length === 1) {
        const { error: e2 } = await sb().from("parcelas")
          .update({ valor: p.custo, pago: true, pago_em: p.data || hoje, forma_pagamento: orNull(p.formaPagto) })
          .eq("id", parc![0].id);
        if (e2) throw e2;
      }
    },

    // Cobrança gerada por este procedimento (se houver), para avisar antes de excluir.
    async doProcedimento(procedimentoId: number): Promise<{ id: number; valorTotal: number } | null> {
      if (semBackend()) return null;
      const { data } = await sb().from("contas_receber").select("id, valor_total").eq("procedimento_id", procedimentoId).maybeSingle();
      return data ? { id: data.id, valorTotal: Number(data.valor_total) } : null;
    },

    // Gera cobrança a partir de um orçamento aprovado (divide o total em N parcelas).
    async gerarDoOrcamento(
      orcamentoId: number,
      numParcelas: number,
      primeiroVencimento: string,
    ): Promise<ContaReceber | null> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const orc = await DB.orcamentos.get(orcamentoId);
      if (!orc) throw new Error("Orçamento não encontrado.");
      const n = Math.max(1, numParcelas);
      const base = Math.floor((orc.total / n) * 100) / 100;
      const parcelas: Parcela[] = [];
      const vencs = vencimentosMensais(primeiroVencimento, n);
      let acumulado = 0;
      for (let i = 1; i <= n; i++) {
        const valor = i === n ? Math.round((orc.total - acumulado) * 100) / 100 : base;
        acumulado += valor;
        parcelas.push({ numero: i, valor, vencimento: vencs[i - 1], pago: false });
      }
      return this.criar(
        {
          pacienteId: orc.pacienteId,
          orcamentoId: orc.id,
          descricao: `Tratamento (orçamento #${orc.id})`,
          valorTotal: orc.total,
          status: "aberta",
        },
        parcelas,
      );
    },

    // Marca uma parcela como paga (na data informada; padrão = hoje) e quita a
    // conta se todas estiverem pagas. O caixa acompanha pelo gatilho da 0038.
    async marcarParcela(parcelaId: number, contaId: number, formaPagamento?: string, pagoEm?: string): Promise<void> {
      if (semBackend()) return;
      const { error } = await sb()
        .from("parcelas")
        .update({ pago: true, pago_em: pagoEm || hojeISO(), forma_pagamento: orNull(formaPagamento) })
        .eq("id", parcelaId);
      if (error) throw error;
      await this.atualizarStatus(contaId);
    },

    // Desfaz a baixa: a parcela volta a "em aberto" (a linha automática do caixa sai junto).
    async desfazerBaixa(parcelaId: number, contaId: number): Promise<void> {
      if (semBackend()) return;
      const { error } = await sb()
        .from("parcelas")
        .update({ pago: false, pago_em: null, forma_pagamento: null })
        .eq("id", parcelaId);
      if (error) throw error;
      // A linha da planilha conciliada com a parcela é solta pelo banco
      // (gatilho da 0050), inclusive quando quem desfaz é a secretária.
      await this.atualizarStatus(contaId);
    },

    // Corrige uma parcela (valor, vencimento; se paga, data e forma do pagamento) e
    // recalcula o total da cobrança.
    async editarParcela(
      parcelaId: number,
      contaId: number,
      patch: { valor?: number; vencimento?: string; pagoEm?: string; formaPagamento?: string },
    ): Promise<void> {
      if (semBackend()) return;
      const row: Record<string, unknown> = {};
      if (patch.valor !== undefined) row.valor = patch.valor;
      if (patch.vencimento !== undefined) row.vencimento = orNull(patch.vencimento);
      if (patch.pagoEm !== undefined) row.pago_em = orNull(patch.pagoEm);
      if (patch.formaPagamento !== undefined) row.forma_pagamento = orNull(patch.formaPagamento);
      const { error } = await sb().from("parcelas").update(row).eq("id", parcelaId);
      if (error) throw error;
      const { data: ps, error: e2 } = await sb().from("parcelas").select("valor").eq("conta_id", contaId);
      if (e2) throw e2;
      const total = Math.round((ps ?? []).reduce((s, p) => s + Number(p.valor), 0) * 100) / 100;
      const { error: e3 } = await sb().from("contas_receber").update({ valor_total: total }).eq("id", contaId);
      if (e3) throw e3;
    },

    async editarConta(contaId: number, patch: { descricao?: string }): Promise<void> {
      if (semBackend()) return;
      const { error } = await sb().from("contas_receber").update({ descricao: patch.descricao }).eq("id", contaId);
      if (error) throw error;
    },

    // aberta/quitada conforme as parcelas (não mexe em cobrança cancelada).
    async atualizarStatus(contaId: number): Promise<void> {
      const { data: conta } = await sb().from("contas_receber").select("status").eq("id", contaId).maybeSingle();
      if (!conta || conta.status === "cancelada") return;
      const { data: pendentes, error } = await sb().from("parcelas").select("id").eq("conta_id", contaId).eq("pago", false);
      if (error) throw error;
      const status = (pendentes ?? []).length === 0 ? "quitada" : "aberta";
      if (status !== conta.status) {
        const { error: e2 } = await sb().from("contas_receber").update({ status }).eq("id", contaId);
        if (e2) throw e2;
      }
    },

    // Reabre uma cobrança cancelada (volta a aberta, ou quitada se tudo já foi pago).
    async reabrir(contaId: number): Promise<void> {
      if (semBackend()) return;
      const { error } = await sb().from("contas_receber").update({ status: "aberta" }).eq("id", contaId);
      if (error) throw error;
      await this.atualizarStatus(contaId);
    },

    // Guarda o link de pagamento InfinitePay gerado para a parcela.
    async salvarLinkParcela(parcelaId: number, link: string, orderNsu: string): Promise<void> {
      if (semBackend()) return;
      const { error } = await sb()
        .from("parcelas")
        .update({ pagto_link: link, pagto_order_nsu: orderNsu })
        .eq("id", parcelaId);
      if (error) throw error;
    },

    async cancelar(contaId: number): Promise<void> {
      if (semBackend()) return;
      const { error } = await sb().from("contas_receber").update({ status: "cancelada" }).eq("id", contaId);
      if (error) throw error;
    },

    // Cobranças não canceladas de um orçamento, com quanto já foi pago em cada.
    async ativasDoOrcamento(orcamentoId: number): Promise<{ id: number; pago: number }[]> {
      if (semBackend()) return [];
      const { data, error } = await sb()
        .from("contas_receber")
        .select("id, parcelas(valor, pago)")
        .eq("orcamento_id", orcamentoId)
        .neq("status", "cancelada");
      if (error) throw error;
      return (data ?? []).map((c: { id: number; parcelas: { valor: number; pago: boolean }[] | null }) => ({
        id: c.id,
        pago: (c.parcelas ?? []).filter((p) => p.pago).reduce((s, p) => s + Number(p.valor || 0), 0),
      }));
    },

    // Cancela várias cobranças e confere que todas mudaram (RLS pode afetar 0 linhas sem erro).
    async cancelarVarias(ids: number[]): Promise<void> {
      if (semBackend() || ids.length === 0) return;
      const { data, error } = await sb().from("contas_receber").update({ status: "cancelada" }).in("id", ids).select("id");
      if (error) throw error;
      if ((data ?? []).length !== ids.length) throw new Error("Nem todas as cobranças puderam ser canceladas.");
    },

    remove: (id: number | string) => removeTable("contas_receber", id),
  },

  clinica: {
    // Retorna a clínica do usuário logado (RLS filtra pra clinica_atual()).
    async get(): Promise<Clinica | null> {
      if (semBackend()) return null;
      const { data, error } = await sb().from("clinicas").select("*").limit(1).maybeSingle();
      if (error || !data) return null;
      return {
        id: data.id, nome: data.nome, cnpj: data.cnpj ?? "", telefone: data.telefone ?? "",
        email: data.email ?? "", cep: data.cep ?? "", endereco: data.endereco ?? "",
        numero: data.numero ?? "", bairro: data.bairro ?? "", cidade: data.cidade ?? "",
        uf: data.uf ?? "", logoUrl: data.logo_url ?? "",
        agendaHoraInicio: data.agenda_hora_inicio ?? 7, agendaHoraFim: data.agenda_hora_fim ?? 19,
        agendaAlmocoInicio: data.agenda_almoco_inicio ?? null, agendaAlmocoFim: data.agenda_almoco_fim ?? null,
        infinitepayHandle: data.infinitepay_handle ?? "",
        agendamentoOnline: data.agendamento_online ?? true,
      };
    },
    async update(c: Clinica): Promise<void> {
      if (semBackend() || !c.id) return;
      const { error } = await sb().from("clinicas").update({
        nome: c.nome, cnpj: orNull(c.cnpj), telefone: orNull(c.telefone), email: orNull(c.email),
        cep: orNull(c.cep), endereco: orNull(c.endereco), numero: orNull(c.numero),
        bairro: orNull(c.bairro), cidade: orNull(c.cidade), uf: orNull(c.uf), logo_url: orNull(c.logoUrl),
        ...(c.agendaHoraInicio != null ? { agenda_hora_inicio: c.agendaHoraInicio } : {}),
        ...(c.agendaHoraFim != null ? { agenda_hora_fim: c.agendaHoraFim } : {}),
        ...(c.agendaAlmocoInicio !== undefined ? { agenda_almoco_inicio: c.agendaAlmocoInicio } : {}),
        ...(c.agendaAlmocoFim !== undefined ? { agenda_almoco_fim: c.agendaAlmocoFim } : {}),
        ...(c.infinitepayHandle !== undefined ? { infinitepay_handle: orNull(c.infinitepayHandle) } : {}),
        ...(c.agendamentoOnline !== undefined ? { agendamento_online: c.agendamentoOnline } : {}),
      }).eq("id", c.id);
      if (error) throw error;
    },
  },

  proteses: {
    list: () =>
      listTable<Protese>("proteses", fromProtese),
    save: (p: Protese) =>
      saveTable<Protese>("proteses", toProtese, fromProtese, p),
    remove: (id: number | string) => removeTable("proteses", id),
  },

  // LGPD — log de auditoria. Leitura só p/ admin (RLS). Escritas em pacientes
  // são registradas por trigger no banco; acessos/exportações pelo app.
  auditoria: {
    async list(limite = 300): Promise<Auditoria[]> {
      if (semBackend()) return [];
      const { data, error } = await sb()
        .from("auditoria")
        .select("*")
        .order("id", { ascending: false })
        .limit(limite);
      if (error) {
        console.error("[DB] listar auditoria:", error.message);
        return [];
      }
      return (data ?? []).map(fromAuditoria);
    },
    // Registra um evento (fire-and-forget: nunca quebra o fluxo da UI).
    async registrar(acao: string, entidade: string, entidadeId?: number, detalhe?: string): Promise<void> {
      if (semBackend()) return;
      try {
        const u = await usuarioAtual();
        await sb().from("auditoria").insert({
          acao,
          entidade,
          entidade_id: entidadeId ?? null,
          detalhe: detalhe ?? null,
          usuario_nome: u?.nome ?? null,
        });
      } catch (e) {
        console.warn("[DB] registrar auditoria falhou:", e);
      }
    },
  },

  solicitacoes: {
    // Caixa de entrada do agendamento online (mais recentes primeiro).
    async list(): Promise<SolicitacaoAgendamento[]> {
      if (semBackend()) return [];
      const { data, error } = await buscarTodas(() =>
        sb().from("solicitacoes_agendamento").select("*").order("id", { ascending: false }),
      );
      if (error) {
        console.error("[DB] listar solicitações:", error.message);
        return [];
      }
      return (data ?? []).map(fromSolicitacao);
    },
    async recusar(id: number): Promise<void> {
      if (semBackend()) return;
      const { error } = await sb().from("solicitacoes_agendamento").update({ status: "recusada" }).eq("id", id);
      if (error) throw error;
    },
    // Aceita a solicitação: cria a consulta na agenda e marca a solicitação como aceita.
    async aceitar(
      sol: SolicitacaoAgendamento,
      ag: { data: string; hora: number; min: number; dur: number; proc: string; profissionalId?: number; pacienteId?: number },
    ): Promise<void> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const { data: novo, error: e1 } = await sb()
        .from("agendamentos")
        .insert({
          paciente: sol.nome,
          paciente_id: ag.pacienteId ?? null,
          telefone: sol.telefone || null,
          proc: ag.proc || sol.procedimento || "Consulta",
          data: ag.data,
          hora: ag.hora,
          min: ag.min,
          dur: ag.dur,
          status: "pendente",
          profissional_id: ag.profissionalId ?? null,
          obs: `Solicitado online${sol.telefone ? ` · ${sol.telefone}` : ""}${sol.obs ? ` · ${sol.obs}` : ""}`,
        })
        .select("id")
        .single();
      if (e1) throw e1;
      const { error: e2 } = await sb()
        .from("solicitacoes_agendamento")
        .update({ status: "aceita", agendamento_id: novo.id })
        .eq("id", sol.id!);
      if (e2) throw e2;
    },
  },

  // Cobrança do uso de sala (0049). A receita no caixa é lançada pelo gatilho
  // do banco quando vira "paga" — nunca lançar à parte.
  cobrancasSub: {
    async porAgendamentos(ids: number[]): Promise<CobrancaSublocacao[]> {
      if (semBackend() || ids.length === 0) return [];
      const out: CobrancaSublocacao[] = [];
      for (let i = 0; i < ids.length; i += 200) {
        const { data, error } = await sb()
          .from("cobrancas_sublocacao")
          .select("*")
          .in("agendamento_id", ids.slice(i, i + 200))
          .order("id");
        if (error) throw new Error(error.message);
        out.push(...(data ?? []).map(fromCobrancaSub));
      }
      return out;
    },
    // Cria a cobrança de um uso. O banco recusa uma 2ª não cancelada (23505).
    async criar(c: { agendamentoId: number; profissionalId?: number; valor: number; descricao: string }): Promise<CobrancaSublocacao> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const { data, error } = await sb()
        .from("cobrancas_sublocacao")
        .insert({
          agendamento_id: c.agendamentoId,
          profissional_id: c.profissionalId ?? null,
          valor: c.valor,
          descricao: c.descricao.slice(0, 200),
        })
        .select()
        .single();
      if (error) throw error;
      return fromCobrancaSub(data);
    },
    async marcarPaga(id: number, pagoEm: string, forma: string): Promise<void> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const { error } = await sb()
        .from("cobrancas_sublocacao")
        .update({ status: "paga", pago_em: pagoEm, forma_pagamento: forma })
        .eq("id", id)
        .neq("status", "cancelada");
      if (error) throw error;
    },
    // Desfazer pagamento (marcado por engano): volta a aberta e o gatilho tira do caixa.
    async desfazerPagamento(id: number): Promise<void> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const { error } = await sb()
        .from("cobrancas_sublocacao")
        .update({ status: "aberta", pago_em: null, forma_pagamento: null })
        .eq("id", id)
        .eq("status", "paga");
      if (error) throw error;
    },
    async cancelar(id: number): Promise<void> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const { error } = await sb()
        .from("cobrancas_sublocacao")
        .update({ status: "cancelada" })
        .eq("id", id)
        .eq("status", "aberta");
      if (error) throw error;
    },
  },

  marcadores: {
    list: () =>
      listTable<Marcador>(
        "marcadores",
        (r: any) => ({ id: r.id, nome: r.nome, cor: r.cor, ativo: r.ativo, criadoEm: r.created_at }),
      ),
    save: (m: Marcador) =>
      saveTable<Marcador>(
        "marcadores",
        (x) => ({ nome: x.nome, cor: x.cor, ativo: x.ativo ?? true }),
        (r: any) => ({ id: r.id, nome: r.nome, cor: r.cor, ativo: r.ativo, criadoEm: r.created_at }),
        m,
      ),
    remove: (id: number | string) => removeTable("marcadores", id),
  },

  modelosDocumento: {
    list: () =>
      listTable<ModeloDoc>(
        "modelos_documento",
        (r: any) => ({ id: r.id, nome: r.nome, tipo: r.tipo ?? "outro", titulo: r.titulo ?? "", conteudo: r.conteudo ?? "", ativo: r.ativo, criadoEm: r.created_at }),
      ),
    save: (m: ModeloDoc) =>
      saveTable<ModeloDoc>(
        "modelos_documento",
        (x) => ({ nome: x.nome, tipo: x.tipo || "outro", titulo: x.titulo ?? "", conteudo: x.conteudo ?? "", ativo: x.ativo ?? true }),
        (r: any) => ({ id: r.id, nome: r.nome, tipo: r.tipo ?? "outro", titulo: r.titulo ?? "", conteudo: r.conteudo ?? "", ativo: r.ativo, criadoEm: r.created_at }),
        m,
      ),
    remove: (id: number | string) => removeTable("modelos_documento", id),
  },

  medicamentos: {
    list: () =>
      listTable<Medicamento>(
        "medicamentos",
        (r: any) => ({ id: r.id, nome: r.nome, posologia: r.posologia ?? "", ativo: r.ativo, criadoEm: r.created_at }),
      ),
    save: (m: Medicamento) =>
      saveTable<Medicamento>(
        "medicamentos",
        (x) => ({ nome: x.nome, posologia: x.posologia ?? "", ativo: x.ativo ?? true }),
        (r: any) => ({ id: r.id, nome: r.nome, posologia: r.posologia ?? "", ativo: r.ativo, criadoEm: r.created_at }),
        m,
      ),
    remove: (id: number | string) => removeTable("medicamentos", id),
  },

  modelosAnamnese: {
    list: () =>
      listTable<ModeloAnamnese>(
        "modelos_anamnese",
        (r: any) => ({ id: r.id, nome: r.nome, estrutura: Array.isArray(r.estrutura) ? r.estrutura : [], ativo: r.ativo, criadoEm: r.created_at }),
      ),
    get: (id: number | string) =>
      getTable<ModeloAnamnese>(
        "modelos_anamnese",
        (r: any) => ({ id: r.id, nome: r.nome, estrutura: Array.isArray(r.estrutura) ? r.estrutura : [], ativo: r.ativo, criadoEm: r.created_at }),
        id,
      ),
    save: (m: ModeloAnamnese) =>
      saveTable<ModeloAnamnese>(
        "modelos_anamnese",
        (x) => ({ nome: x.nome, estrutura: x.estrutura ?? [], ativo: x.ativo ?? true }),
        (r: any) => ({ id: r.id, nome: r.nome, estrutura: Array.isArray(r.estrutura) ? r.estrutura : [], ativo: r.ativo, criadoEm: r.created_at }),
        m,
      ),
    remove: (id: number | string) => removeTable("modelos_anamnese", id),
  },

  evolucoes: {
    list: (pacienteId: number | string) =>
      listTable<Evolucao>("evolucoes", fromEvolucao, { col: "paciente_id", val: pacienteId }),
    save: (e: Evolucao) =>
      saveTable<Evolucao>(
        "evolucoes",
        (x) => ({ paciente_id: x.pacienteId, texto: x.texto, autor: orNull(x.autor) }),
        fromEvolucao,
        e,
      ),
    // Corrige o texto. A versão anterior vai para o histórico (gatilho da 0043).
    async editar(id: number, texto: string, editadoPor?: string): Promise<void> {
      if (semBackend()) return;
      const { error } = await sb().from("evolucoes").update({ texto, editado_por: orNull(editadoPor) }).eq("id", id);
      if (error) throw error;
    },
    remove: (id: number | string) => removeTable("evolucoes", id),
  },

  anexos: {
    list: (pacienteId: number | string) =>
      listTable<Anexo>(
        "anexos",
        (r: any) => ({
          id: r.id,
          pacienteId: r.paciente_id,
          nome: r.nome,
          path: r.path,
          tipo: r.tipo ?? "",
          tamanho: r.tamanho != null ? Number(r.tamanho) : undefined,
          categoria: r.categoria ?? "outro",
          autor: r.autor ?? "",
          criadoEm: r.created_at,
        }),
        { col: "paciente_id", val: pacienteId },
      ),

    // Sobe o arquivo pro Storage (RLS por clínica) e grava os metadados.
    // O caminho começa por `clinicaId` para casar com a policy de storage.
    async upload(
      pacienteId: number,
      clinicaId: number,
      file: File,
      categoria: Anexo["categoria"],
      autor?: string,
    ): Promise<Anexo> {
      if (semBackend()) throw new Error("Supabase não configurado — não é possível anexar.");
      const safe = file.name.replace(/[^\w.\-]+/g, "_");
      const path = `${clinicaId}/${pacienteId}/${Date.now()}-${safe}`;
      const { error: upErr } = await sb()
        .storage.from("anexos")
        .upload(path, file, { contentType: file.type || undefined, upsert: false });
      if (upErr) {
        console.error("[DB] upload anexo:", upErr.message);
        throw upErr;
      }
      try {
        return await saveTable<Anexo>(
          "anexos",
          (x) => ({
            paciente_id: x.pacienteId,
            nome: x.nome,
            path: x.path,
            tipo: orNull(x.tipo),
            tamanho: x.tamanho ?? null,
            categoria: x.categoria,
            autor: orNull(x.autor),
          }),
          (r: any) => ({
            id: r.id,
            pacienteId: r.paciente_id,
            nome: r.nome,
            path: r.path,
            tipo: r.tipo ?? "",
            tamanho: r.tamanho != null ? Number(r.tamanho) : undefined,
            categoria: r.categoria ?? "outro",
            autor: r.autor ?? "",
            criadoEm: r.created_at,
          }),
          { pacienteId, nome: file.name, path, tipo: file.type, tamanho: file.size, categoria, autor } as Anexo,
        );
      } catch (e) {
        // Falhou ao gravar metadados → não deixa arquivo órfão no Storage.
        await sb().storage.from("anexos").remove([path]);
        throw e;
      }
    },

    // Renomear / trocar a categoria (o arquivo no Storage não muda).
    async atualizar(id: number, patch: { nome?: string; categoria?: Anexo["categoria"] }): Promise<void> {
      if (semBackend()) return;
      const { error } = await sb().from("anexos").update(patch).eq("id", id);
      if (error) throw error;
    },

    // Baixa o arquivo como Blob (canvas do antes/depois: evita "taint" de CORS).
    async baixar(path: string): Promise<Blob> {
      if (semBackend()) throw new Error("Supabase não configurado.");
      const { data, error } = await sb().storage.from("anexos").download(path);
      if (error || !data) throw error ?? new Error("Arquivo não encontrado.");
      return data;
    },

    // URL temporária assinada (bucket é privado).
    async signedUrl(path: string, segundos = 3600): Promise<string | null> {
      if (semBackend()) return null;
      const { data, error } = await sb().storage.from("anexos").createSignedUrl(path, segundos);
      if (error) {
        console.error("[DB] signedUrl anexo:", error.message);
        return null;
      }
      return data.signedUrl;
    },

    // Remove o arquivo do Storage e a linha de metadados.
    async remove(id: number, path: string): Promise<void> {
      if (semBackend()) return;
      const { error } = await sb().storage.from("anexos").remove([path]);
      if (error) console.error("[DB] remover arquivo anexo:", error.message);
      await removeTable("anexos", id);
    },
  },

  // ─── Capturas: fotos de ficha enviadas pelo celular ────────
  // Sem tabela própria: vivem apenas no Storage, em
  // "{clinicaId}/capturas/{lote}/pag-N.jpg" — a 1ª pasta ser a clínica
  // satisfaz a policy de RLS do bucket "anexos". O lote é removido
  // quando a ficha é importada no computador.
  capturas: {
    // Devolve o nome da pasta do lote (usado para disparar a leitura por IA).
    async enviar(clinicaId: number, imagens: Blob[], label?: string): Promise<string> {
      if (semBackend()) throw new Error("Supabase não configurado — não é possível enviar.");
      const slug = (label || "")
        .trim().toLowerCase().normalize("NFD")
        .replace(/\p{Diacritic}/gu, "").replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "").slice(0, 40);
      const pasta = `${Date.now()}${slug ? `_${slug}` : ""}`;
      for (let i = 0; i < imagens.length; i++) {
        const path = `${clinicaId}/capturas/${pasta}/pag-${i + 1}.jpg`;
        const { error } = await sb()
          .storage.from("anexos")
          .upload(path, imagens[i], { contentType: "image/jpeg", upsert: false });
        if (error) {
          console.error("[DB] enviar captura:", error.message);
          throw error;
        }
      }
      return pasta;
    },

    // Lotes pendentes, do mais novo para o mais antigo.
    async listar(clinicaId: number): Promise<CapturaLote[]> {
      if (semBackend()) return [];
      const base = `${clinicaId}/capturas`;
      const { data: pastas, error } = await sb()
        .storage.from("anexos")
        .list(base, { sortBy: { column: "name", order: "desc" } });
      if (error || !pastas) return [];
      const lotes: CapturaLote[] = [];
      for (const p of pastas) {
        if (p.id) continue; // entradas com id são arquivos soltos; pastas vêm com id null
        const { data: arquivos } = await sb().storage.from("anexos").list(`${base}/${p.name}`);
        const todos = (arquivos ?? []).filter((a) => a.id).map((a) => `${base}/${p.name}/${a.name}`).sort();
        const paths = todos.filter((x) => /\.(jpe?g|png|webp)$/i.test(x));
        if (!paths.length) continue;
        const [ts, ...resto] = p.name.split("_");
        lotes.push({
          pasta: p.name,
          label: resto.join("_").replace(/-/g, " "),
          quando: Number(ts) ? new Date(Number(ts)).toISOString() : "",
          paths,
          todos,
          temLeitura: todos.some((x) => x.endsWith("/leitura.json")),
        });
      }
      return lotes;
    },

    // Resultado da leitura por IA gravado por /api/ai/ler-captura (ou null se ainda não leu).
    async leitura(clinicaId: number, pasta: string): Promise<Record<string, any> | null> {
      if (semBackend()) return null;
      const { data, error } = await sb()
        .storage.from("anexos")
        .download(`${clinicaId}/capturas/${pasta}/leitura.json`);
      if (error || !data) return null;
      try {
        return JSON.parse(await data.text());
      } catch {
        return null;
      }
    },

    async remover(lote: CapturaLote): Promise<void> {
      if (semBackend()) return;
      const { error } = await sb().storage.from("anexos").remove(lote.todos?.length ? lote.todos : lote.paths);
      if (error) console.error("[DB] remover captura:", error.message);
    },
  },

  profissionais: {
    list: (apenasAtivos = false): Promise<Profissional[]> =>
      apenasAtivos
        ? listTable<Profissional>("profissionais", fromProfissional, { col: "ativo", val: true })
        : listTable<Profissional>("profissionais", fromProfissional),
    save: (p: Profissional) => saveTable<Profissional>("profissionais", toProfissional, fromProfissional, p),
    remove: (id: number | string) => removeTable("profissionais", id),
  },

  documentos: {
    list: (pacienteId: number | string) =>
      listTable<Documento>("documentos", fromDocumento, { col: "paciente_id", val: pacienteId }),
    get: (id: number | string) => getTable<Documento>("documentos", fromDocumento, id),
    save: (d: Documento) => saveTable<Documento>("documentos", toDocumento, fromDocumento, d),
    remove: (id: number | string) => removeTable("documentos", id),
  },

  // Preferências do usuário logado (0045): cada um liga/desliga as suas.
  preferencias: {
    async get(): Promise<Record<string, unknown>> {
      if (semBackend()) return {};
      const u = await usuarioAtual();
      if (!u) return {};
      const { data } = await sb().from("profiles").select("preferencias").eq("id", u.id).maybeSingle();
      return (data?.preferencias as Record<string, unknown>) ?? {};
    },
    // Mescla `patch` nas preferências atuais (não apaga as outras).
    async salvar(patch: Record<string, unknown>): Promise<void> {
      if (semBackend()) return;
      const u = await usuarioAtual();
      if (!u) throw new Error("Sem sessão.");
      const atual = await DB.preferencias.get();
      const { error } = await sb().from("profiles").update({ preferencias: { ...atual, ...patch } }).eq("id", u.id);
      if (error) throw error;
    },
  },

  usuarios: {
    // Lista perfis da clínica (admin vê todos via RLS).
    async list(): Promise<Usuario[]> {
      if (semBackend()) return [];
      const { data, error } = await sb().from("profiles").select("id, nome, papel, permissoes").order("nome");
      if (error) return [];
      return (data ?? []).map((r) => ({ id: r.id, nome: r.nome ?? "", papel: r.papel, permissoes: r.permissoes ?? null }));
    },
  },

  async exportar(): Promise<string> {
    const [pacientes, procedimentos, anamneses, financeiro, agendamentos, estoque] =
      await Promise.all([
        DB.pacientes.list(),
        DB.procedimentos.list(),
        DB.anamneses.list(),
        DB.financeiro.list(),
        DB.agendamentos.list(),
        DB.estoque.list(),
      ]);
    return JSON.stringify(
      {
        _exportadoEm: new Date().toISOString(),
        pacientes,
        procedimentos,
        anamneses,
        financeiro,
        agendamentos,
        estoque,
      },
      null,
      2,
    );
  },
};
