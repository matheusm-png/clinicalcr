// C8 — Permissões granulares por usuário (nível de UX/navegação).
// Modelo seguro: SEM configuração (permissoes null) o acesso é total (igual hoje);
// só bloqueia módulos marcados explicitamente como false. Admin nunca é restringido.
// Obs.: isto controla visibilidade/UX; o isolamento por clínica continua no RLS.

export type Permissoes = Record<string, boolean> | null | undefined;

export const MODULOS: { key: string; label: string; desc: string }[] = [
  { key: "agenda", label: "Agenda", desc: "Agenda e solicitações online" },
  { key: "pacientes", label: "Pacientes e prontuário", desc: "Cadastro, prontuário e anamnese" },
  { key: "clinico", label: "Relacionamento", desc: "Retornos e recuperação de pacientes" },
  { key: "proteses", label: "Próteses", desc: "Controle protético" },
  { key: "orcamentos", label: "Orçamentos", desc: "Orçamentos e simulador" },
  { key: "financeiro", label: "Financeiro", desc: "A receber, financeiro, relatórios e comissões" },
  { key: "estoque", label: "Estoque", desc: "Estoque e controle do frigobar" },
];

// Um usuário pode ver o módulo? Admin sempre pode; sem config libera; só false bloqueia.
export function podeVerModulo(papel: string, perms: Permissoes, key: string): boolean {
  if (papel === "admin") return true;
  if (!perms) return true;
  return perms[key] !== false;
}

// Rota → o que ela exige. Vale no servidor (src/proxy.ts), não só no menu:
// digitar o endereço não fura a permissão. A ordem importa só para prefixos.
type Regra = { modulo?: string; semSecretaria?: boolean; soAdmin?: boolean; nome: string };
const ROTAS: [string, Regra][] = [
  ["/admin/agenda", { modulo: "agenda", nome: "Agenda" }],
  ["/admin/solicitacoes", { modulo: "agenda", nome: "Solicitações" }],
  ["/admin/sublocacao", { modulo: "agenda", nome: "Sublocação" }],
  ["/admin/pacientes", { modulo: "pacientes", nome: "Pacientes" }],
  ["/admin/prontuario", { modulo: "pacientes", nome: "Prontuário" }],
  ["/admin/anamnese", { modulo: "pacientes", nome: "Anamnese" }],
  ["/admin/importar-ficha", { modulo: "pacientes", nome: "Importar ficha" }],
  ["/admin/capturar", { modulo: "pacientes", nome: "Capturar" }],
  ["/admin/relacionamento", { modulo: "clinico", nome: "Relacionamento" }],
  ["/admin/retornos", { modulo: "clinico", nome: "Retornos" }],
  ["/admin/orcamentos", { modulo: "orcamentos", nome: "Orçamentos" }],
  ["/admin/simulador", { modulo: "orcamentos", nome: "Simulador" }],
  ["/admin/receber", { modulo: "financeiro", nome: "A Receber" }],
  ["/admin/financeiro", { modulo: "financeiro", semSecretaria: true, nome: "Financeiro" }],
  ["/admin/relatorios", { modulo: "financeiro", semSecretaria: true, nome: "Relatórios" }],
  ["/admin/conciliacao", { modulo: "financeiro", semSecretaria: true, nome: "Conciliação" }],
  ["/admin/comissoes", { modulo: "financeiro", semSecretaria: true, nome: "Comissões" }],
  ["/admin/frigobar", { modulo: "estoque", nome: "Frigobar" }],
  ["/admin/estoque", { modulo: "estoque", nome: "Estoque" }],
  ["/admin/proteses", { modulo: "proteses", nome: "Próteses" }],
  ["/admin/auditoria", { soAdmin: true, nome: "Auditoria" }],
  ["/admin/migracao", { soAdmin: true, nome: "Migração" }],
];

export function regraDaRota(pathname: string): Regra | null {
  for (const [prefixo, regra] of ROTAS) {
    if (pathname === prefixo || pathname.startsWith(prefixo + "/")) return regra;
  }
  return null;
}

// Devolve o nome da tela bloqueada, ou null se pode abrir.
export function telaBloqueada(pathname: string, papel: string, perms: Permissoes): string | null {
  const r = regraDaRota(pathname);
  if (!r) return null;
  if (r.soAdmin && papel !== "admin") return r.nome;
  if (r.semSecretaria && papel === "secretaria") return r.nome;
  if (r.modulo && !podeVerModulo(papel, perms, r.modulo)) return r.nome;
  return null;
}
