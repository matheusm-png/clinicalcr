export interface Paciente {
  id?: number;
  nome: string;
  nascimento?: string;
  cpf: string;
  tel: string;
  plano: string;
  status: 'Ativo' | 'Inativo';
  sexo?: string;
  estadoCivil?: string;
  rg?: string;
  orgaoEmissor?: string;
  email?: string;
  contatoEmergencia?: string;
  telEmergencia?: string;
  cep?: string;
  endereco?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
  proximaRevisao?: string; // data ISO (yyyy-mm-dd) da próxima revisão/recall
  // Número do prontuário da clínica. undefined = ainda não numerado (a tela
  // mostra "nº a definir"). Não é o id do banco — ver migration 0031.
  prontuario?: number;
  // LGPD — consentimento do titular
  consentimentoLgpd?: boolean;       // consente com o tratamento de dados
  consentimentoLgpdEm?: string;      // timestamp ISO em que consentiu
  consentimentoLgpdVersao?: string;  // versão do termo aceita (TERMO_LGPD_VERSAO)
  consentimentoWhatsapp?: boolean;   // autoriza contato por WhatsApp (gancho do S7)
  // Fotos + divulgação nas redes (rodapé da ficha). Respondida pelo paciente no
  // link /p/[token]; só leitura no app. undefined = nunca respondeu.
  autorizaImagem?: boolean;
  autorizaImagemEm?: string;
  // Lixeira (0044): preenchido = excluído, some das listas por 30 dias.
  excluidoEm?: string;
  excluidoPor?: string;
  criadoEm?: string;
}

export interface Procedimento {
  id?: number;
  pacienteId: number;
  dente: string | number;
  // Faces do dente por dente: { "16": ["M","C"] } (ver lib/faces.ts, migration 0033)
  faces?: Record<string, ("M" | "D" | "O" | "V" | "L" | "C")[]>;
  procedimento: string;
  custo: number;
  status: 'Pendente' | 'Concluído' | 'Cancelado';
  profissionalId?: number; // a quem a produção é atribuída (base da comissão)
  obs?: string;
  // Data em que o procedimento foi EXECUTADO (yyyy-mm-dd). Diferente de criadoEm,
  // que é quando foi digitado — o que importa em cadastro retroativo. Ver 0032.
  data?: string;
  // Pagamento. Salvo pago no prontuário, gera cobrança quitada (ver handleSaveProcedimento)
  formaPagto?: string;
  pago?: boolean;
  nfEmitida?: boolean;
  // Retorno combinado para este procedimento
  retornoEm?: string;
  retornoObs?: string;
  // Gerado por orçamento aprovado (0041): é cobrado pelas parcelas do orçamento.
  orcamentoId?: number;
  criadoEm?: string;
}

export interface Anamnese {
  id?: number;
  pacienteId: number;
  respostas: Record<string, any>;
  // Campos extras persistidos junto da anamnese
  pacienteNome?: string;
  assinatura?: string; // data-URL PNG da assinatura
  assinadaEm?: string; // quando o paciente assinou pelo link (migration 0034)
  data?: string;
  status?: string;
  criadoEm?: string;
}

export interface TransacaoFinanceira {
  id?: number;
  tipo: 'receita' | 'despesa';
  descricao: string;
  valor: number;
  categoria: string;
  data: string;
  status: 'pago' | 'pendente';
  formaPagto?: string;
  // Recorrência (migration 0035): parcelas geradas juntas compartilham serieId.
  serieId?: string;
  serieParcela?: number;
  serieTotal?: number; // vazio na série sem fim
  serieSemFim?: boolean; // migration 0037: renova sozinha, sempre 12 meses à frente
  parcelaId?: number; // migration 0038: gerado pelo pagamento de uma parcela de paciente
  parcelaConciliadaId?: number; // migration 0042: linha da planilha que é o pagamento desta parcela
  criadoEm?: string;
}

export interface Agendamento {
  id?: number;
  paciente: string;
  pacienteId?: number;
  telefone?: string; // contato informado no agendamento (paciente novo não tem cadastro)
  proc: string;
  data: string; // data absoluta 'yyyy-mm-dd'
  hora: number; // hora (ex: 8, 9, 10...)
  min: number;  // minutos (ex: 0, 30)
  dur: number;  // duração em minutos (ex: 30, 45, 60...)
  // 'sublocacao' = sala alugada a dentista de fora (sem paciente da clínica).
  status: 'confirmado' | 'pendente' | 'bloqueado' | 'sublocacao';
  sublocacaoModalidade?: 'hora' | 'turno' | 'diaria';
  serieId?: string; // reservas fixas semanais geradas juntas
  // Uso real da sala (0048): check-in/check-out e valor do uso (sugerido e editado).
  checkinEm?: string;
  checkoutEm?: string;
  sublocacaoValor?: number;
  profissionalId?: number;
  marcadorId?: number;
  presenca?: 'agendado' | 'compareceu' | 'faltou';
  // Funil de recuperação (faltas/desmarcações): undefined=pendente.
  recuperacao?: 'contatado' | 'remarcado' | 'recuperado';
  cancelado?: boolean; // desmarcada pelo paciente (fora da grade, vai p/ kanban)
  obs?: string;
  criadoEm?: string;
}

// Cobrança do uso de sala por um parceiro (0049). Paga → receita no caixa (gatilho).
export interface CobrancaSublocacao {
  id?: number;
  agendamentoId?: number;
  profissionalId?: number;
  descricao: string;
  valor: number;
  status: 'aberta' | 'paga' | 'cancelada';
  pagtoLink?: string;
  pagtoOrderNsu?: string;
  pagoEm?: string;
  formaPagamento?: string;
  criadoEm?: string;
}

export interface Marcador {
  id?: number;
  nome: string;
  cor: string;
  ativo?: boolean;
  criadoEm?: string;
}

export interface ModeloDoc {
  id?: number;
  nome: string;
  tipo: string; // categoria do documento (receituario|atestado|declaracao|termo|outro)
  titulo: string;
  conteudo: string;
  ativo?: boolean;
  criadoEm?: string;
}

export interface Medicamento {
  id?: number;
  nome: string;
  posologia: string;
  ativo?: boolean;
  criadoEm?: string;
}

export type TipoPergunta = "texto" | "sim_nao" | "numero";
export interface PerguntaModelo {
  texto: string;
  tipo: TipoPergunta;
}
export interface SecaoModelo {
  nome: string;
  perguntas: PerguntaModelo[];
}
export interface ModeloAnamnese {
  id?: number;
  nome: string;
  estrutura: SecaoModelo[];
  ativo?: boolean;
  criadoEm?: string;
}

export interface Profissional {
  id?: number;
  nome: string;
  especialidade?: string;
  cro?: string;
  cor: string;
  ativo: boolean;
  comissaoPercentual?: number; // % de comissão padrão (ex.: 40 = 40%)
  // 'clinica' = equipe; 'sublocatario' = dentista de fora que aluga sala.
  tipo?: 'clinica' | 'sublocatario';
  // Só sublocatário (0048): contato e tabela de preço do aluguel de sala.
  telefone?: string;
  precoHora?: number;
  precoTurno?: number;
  precoDiaria?: number;
  criadoEm?: string;
}

export interface ProcedimentoCatalogo {
  id?: number;
  nome: string;
  categoria?: string;
  preco: number;
  duracaoMin?: number;
  ativo?: boolean;
  criadoEm?: string;
}

export interface OrcamentoItem {
  id?: number;
  orcamentoId?: number;
  catalogoId?: number;
  descricao: string;
  dente?: string;
  quantidade: number;
  valorUnitario: number;
}

export interface Orcamento {
  id?: number;
  pacienteId: number;
  status: 'rascunho' | 'enviado' | 'aprovado' | 'recusado';
  desconto: number;
  total: number;
  observacoes?: string;
  aprovadoEm?: string;
  // Aceite do paciente pelo link (/p/[token], migration 0034)
  aceiteEm?: string;
  aceiteAssinatura?: string; // data-URL PNG
  criadoEm?: string;
  itens?: OrcamentoItem[];
}

export interface Evolucao {
  id?: number;
  pacienteId: number;
  texto: string;
  autor?: string;
  // Edição (0043): o banco guarda as versões anteriores sozinho.
  editadoEm?: string;
  editadoPor?: string;
  historico?: { texto: string; autor?: string; em?: string }[];
  criadoEm?: string;
}

// Movimentação de estoque (0043): entrada/saída com data, motivo e quem.
export interface EstoqueMovimento {
  id: number;
  itemId: number;
  tipo: "entrada" | "saida";
  quantidade: number;
  data: string;
  motivo?: string;
  usuarioNome?: string;
  desfeito: boolean;
  criadoEm?: string;
}

// Lote de fotos de ficha capturadas no celular (vive apenas no Storage,
// em "{clinicaId}/capturas/{pasta}/pag-N.jpg" — sem tabela própria).
export interface CapturaLote {
  pasta: string;   // nome da pasta do lote no bucket
  label: string;   // rótulo opcional (ex.: nome do paciente)
  quando: string;  // ISO de quando foi capturado
  paths: string[]; // caminhos das fotos no bucket
  temLeitura: boolean; // a IA já leu (existe leitura.json na pasta — sucesso ou erro)
  todos: string[];     // todos os arquivos da pasta (fotos + leitura.json), p/ remover
}

export interface Anexo {
  id?: number;
  pacienteId: number;
  nome: string;        // nome original do arquivo
  path: string;        // caminho no Storage
  tipo?: string;       // mime type
  tamanho?: number;    // bytes
  categoria: 'foto' | 'raio-x' | 'documento' | 'antes-depois' | 'outro';
  autor?: string;
  criadoEm?: string;
}

export interface Documento {
  id?: number;
  pacienteId: number;
  tipo: 'receituario' | 'atestado' | 'declaracao' | 'termo' | 'outro';
  titulo: string;
  conteudo: string;
  assinatura?: string; // data-URL PNG
  autor?: string;
  criadoEm?: string;
}

export interface Clinica {
  id?: number;
  nome: string;
  cnpj?: string;
  telefone?: string;
  email?: string;
  cep?: string;
  endereco?: string;
  numero?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
  logoUrl?: string;
  agendaHoraInicio?: number; // hora de abertura da agenda (default 7)
  agendaHoraFim?: number;    // hora de fechamento da agenda (default 19)
  agendaAlmocoInicio?: number | null; // início do intervalo de almoço (hora); null = sem intervalo
  agendaAlmocoFim?: number | null;    // fim do intervalo de almoço (hora)
  infinitepayHandle?: string; // InfiniteTag (sem $) p/ gerar links de pagamento (S9)
  agendamentoOnline?: boolean; // liga/desliga o agendamento online público (S8)
}

export type PeriodoPreferido = 'manha' | 'tarde' | 'qualquer';

export interface SolicitacaoAgendamento {
  id?: number;
  nome: string;
  telefone: string;
  email?: string;
  procedimento?: string;
  dataPreferida?: string;
  periodo: PeriodoPreferido;
  horaPreferida?: number;
  minPreferida?: number;
  obs?: string;
  status: 'pendente' | 'aceita' | 'recusada';
  agendamentoId?: number;
  criadoEm?: string;
}

export interface Usuario {
  id: string;
  nome?: string;
  papel: 'admin' | 'dentista' | 'secretaria';
  // Permissões granulares por módulo (C8). null = sem restrição (padrão do papel).
  permissoes?: Record<string, boolean> | null;
}

export type StatusProtese = 'solicitada' | 'laboratorio' | 'retornou' | 'instalada';

export interface Protese {
  id?: number;
  pacienteId: number;
  tipo: string;            // coroa, PPR, prótese total, faceta…
  dente?: string;          // elemento(s) dentário(s)
  laboratorio?: string;
  cor?: string;            // escala de cor (ex.: A2)
  material?: string;       // zircônia, metalocerâmica…
  valor?: number;          // custo do laboratório
  status: StatusProtese;
  enviadoEm?: string;
  previsaoRetorno?: string;
  instaladoEm?: string;
  obs?: string;
  criadoEm?: string;
}

export interface Parcela {
  id?: number;
  contaId?: number;
  numero: number;
  valor: number;
  vencimento?: string;
  pago: boolean;
  pagoEm?: string;
  formaPagamento?: string;
  // Link de pagamento InfinitePay (S9)
  pagtoLink?: string;      // URL do checkout gerado
  pagtoOrderNsu?: string;  // order_nsu enviado (= id da parcela)
  pagtoSlug?: string;      // invoice_slug confirmado pelo webhook
}

export interface ContaReceber {
  id?: number;
  pacienteId: number;
  orcamentoId?: number;
  descricao: string;
  valorTotal: number;
  status: 'aberta' | 'quitada' | 'cancelada';
  nfEmitida?: boolean; // NF emitida para este recebimento (marcador simples sim/não)
  procedimentoId?: number; // cobrança gerada por um procedimento pago (0041)
  criadoEm?: string;
  parcelas?: Parcela[];
}

export interface ItemEstoque {
  id?: number;
  nome: string;
  quantidade: number;
  minimo: number;
  categoria: string;
  fornecedor: string;
  unidade?: string;
  obs?: string;
  // Controle sanitário (Vigilância Sanitária)
  fabricante?: string;
  lote?: string;
  dataFabricacao?: string; // 'yyyy-mm-dd'
  dataValidade?: string;   // 'yyyy-mm-dd'
  custoUnitario?: number;  // R$ por unidade (0046) — base do patrimônio em estoque
  criadoEm?: string;
}

// Registro de controle de temperatura do frigobar (faixa aceitável 2–8 °C).
export interface FrigobarRegistro {
  id?: number;
  data: string;            // 'yyyy-mm-dd'
  entradaHora?: string;    // 'HH:MM'
  entradaTemp?: number;    // °C
  saidaHora?: string;      // 'HH:MM'
  saidaTemp?: number;      // °C
  acaoCorretiva?: string;  // registro da ação quando fora da faixa
  responsavel?: string;
  obs?: string;
  criadoEm?: string;
}

// LGPD — log de auditoria (quem criou/alterou/excluiu/acessou dado de paciente)
export type AcaoAuditoria = 'criacao' | 'edicao' | 'exclusao' | 'acesso' | 'exportacao';
export interface Auditoria {
  id?: number;
  usuarioId?: string;
  usuarioNome?: string;
  acao: AcaoAuditoria | string;
  entidade: string;      // 'paciente' | ...
  entidadeId?: number;
  detalhe?: string;
  criadoEm?: string;
}
