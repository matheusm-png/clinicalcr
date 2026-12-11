"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { podeVerModulo, type Permissoes } from "@/lib/permissoes";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";

const PAPEL_LABEL: Record<string, string> = {
  admin: "Administrador",
  dentista: "Dentista",
  secretaria: "Secretária",
};

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [isDark, setIsDark] = useState(false);
  const [userNome, setUserNome] = useState("");
  const [userPapel, setUserPapel] = useState("");
  const [userPerms, setUserPerms] = useState<Permissoes>(null);
  const gate = (key: string) => podeVerModulo(userPapel, userPerms, key);
  // Secretária não vê o caixa (decisão de 04/12/2026): Financeiro, Relatórios,
  // Conciliação e Comissões saem do menu dela. A Receber continua (dar baixa).
  const veCaixa = userPapel !== "secretaria";

  useEffect(() => {
    // Check initial theme state on client
    const theme = localStorage.getItem("lcr-theme");
    const isDarkTheme = theme === "dark" || document.documentElement.getAttribute("data-theme") === "dark";
    setIsDark(isDarkTheme);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setUserNome("Modo demonstração");
      return;
    }
    (async () => {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data: profile } = await supabase
        .from("profiles")
        .select("nome, papel, permissoes")
        .eq("id", user.id)
        .maybeSingle();
      setUserNome(profile?.nome || user.email || "");
      setUserPapel(profile?.papel || "");
      setUserPerms((profile?.permissoes as Permissoes) ?? null);
    })();
  }, []);

  const handleLogout = async () => {
    if (isSupabaseConfigured()) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    router.replace("/login");
    router.refresh();
  };

  // Fechar sidebar no mobile ao mudar de rota
  useEffect(() => {
    const sidebar = document.getElementById("sidebar");
    if (sidebar) {
      sidebar.classList.remove("open");
    }
  }, [pathname]);

  const toggleDark = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    if (nextDark) {
      document.documentElement.setAttribute("data-theme", "dark");
      localStorage.setItem("lcr-theme", "dark");
    } else {
      document.documentElement.removeAttribute("data-theme");
      localStorage.setItem("lcr-theme", "light");
    }
  };

  const fecharMenu = () => {
    document.getElementById("sidebar")?.classList.remove("open");
  };

  const isActive = (href: string) => {
    if (href === "/admin") {
      return pathname === "/admin" || pathname === "/admin/";
    }
    return pathname.startsWith(href);
  };

  return (
    <>
    <aside id="sidebar">
      <button
        className="sidebar-close-btn"
        onClick={fecharMenu}
        title="Fechar menu"
      >
        <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "20px", height: "20px" }}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
      <div className="sidebar-logo">
        <img
          src="/assets/logo-lcr.svg"
          alt="Clínica LCR"
          id="sidebar-logo-img"
          style={{ width: "110px", filter: "brightness(0) invert(1)", opacity: 0.95 }}
        />
        <div className="sidebar-subtitle">Gestão Odontológica</div>
      </div>
      <nav style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
        <ul className="sidebar-nav">
          {/* 1 — Dashboard */}
          <li>
            <Link href="/admin" className={isActive("/admin") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <rect x="3" y="3" width="7" height="7" rx="1" />
                <rect x="14" y="3" width="7" height="7" rx="1" />
                <rect x="3" y="14" width="7" height="7" rx="1" />
                <rect x="14" y="14" width="7" height="7" rx="1" />
              </svg>
              Dashboard
            </Link>
          </li>

          {/* 2 — Atendimento */}
          <li className="nav-group-label">Atendimento</li>
          {gate("agenda") && (<>
          <li>
            <Link href="/admin/agenda" className={isActive("/admin/agenda") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <rect x="3" y="4" width="18" height="18" rx="2" />
                <path d="M16 2v4M8 2v4M3 10h18" />
              </svg>
              Agenda
            </Link>
          </li>
          <li>
            <Link href="/admin/solicitacoes" className={isActive("/admin/solicitacoes") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                <path d="M8 9h8M8 13h5" />
              </svg>
              Solicitações
            </Link>
          </li>
          <li>
            <Link href="/admin/sublocacao" className={isActive("/admin/sublocacao") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <path d="M3 21V8l9-5 9 5v13" />
                <path d="M9 21v-6h6v6" />
              </svg>
              Sublocação
            </Link>
          </li>
          </>)}
          {gate("pacientes") && (<>
          <li>
            <Link href="/admin/pacientes" className={isActive("/admin/pacientes") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              Pacientes
            </Link>
          </li>
          {/* Prontuário e Anamnese são as duas faces do paciente → ficam sob ele */}
          <li className="nav-subitem">
            <Link href="/admin/prontuario" className={isActive("/admin/prontuario") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <path d="M9 12h6M9 16h6M9 8h6M5 3h14a2 2 0 0 1 2 2v16l-3-2-2 2-2-2-2 2-2-2-3 2V5a2 2 0 0 1 2-2z" />
              </svg>
              Prontuário
            </Link>
          </li>
          <li className="nav-subitem">
            <Link href="/admin/anamnese" className={isActive("/admin/anamnese") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
                <rect x="9" y="3" width="6" height="4" rx="1" />
                <path d="M9 14l2 2 4-4" />
              </svg>
              Anamnese
            </Link>
          </li>
          <li>
            <Link href="/admin/importar-ficha" className={isActive("/admin/importar-ficha") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <path d="M3 9a2 2 0 0 1 2-2h1l1-2h6l1 2h1a2 2 0 0 1 2 2v3" />
                <circle cx="11" cy="12" r="3" />
                <path d="M16 16l2 2 4-4" />
              </svg>
              Adicionar fichas
            </Link>
          </li>
          <li className="nav-subitem">
            <Link href="/admin/capturar" className={isActive("/admin/capturar") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <rect x="7" y="2" width="10" height="20" rx="2" />
                <path d="M11 18h2" />
              </svg>
              Capturar ficha
            </Link>
          </li>
          </>)}
          {gate("clinico") && (<>
          <li>
            <Link href="/admin/relacionamento" className={isActive("/admin/relacionamento") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 11l-3 3-2-2" />
              </svg>
              Recuperação
            </Link>
          </li>
          <li>
            <Link href="/admin/retornos" className={isActive("/admin/retornos") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                <path d="M3 3v5h5" />
              </svg>
              Retornos
            </Link>
          </li>
          </>)}

          {/* 3 — Gestão */}
          <li className="nav-group-label">Gestão</li>
          <li>
            <Link href="/admin/catalogo" className={isActive("/admin/catalogo") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <path d="M4 7h16M4 12h16M4 17h10" />
              </svg>
              Catálogo
            </Link>
          </li>
          {gate("financeiro") && veCaixa && (<>
          <li>
            <Link href="/admin/financeiro" className={isActive("/admin/financeiro") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
              </svg>
              Financeiro
            </Link>
          </li>
          <li>
            <Link href="/admin/relatorios" className={isActive("/admin/relatorios") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <path d="M3 3v18h18" />
                <path d="M7 14l4-4 3 3 5-6" />
              </svg>
              Relatórios
            </Link>
          </li>
          <li>
            <Link href="/admin/conciliacao" className={isActive("/admin/conciliacao") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <path d="M7 7h10M7 7l3-3M7 7l3 3M17 17H7M17 17l-3-3M17 17l-3 3" />
              </svg>
              Conciliação
            </Link>
          </li>
          </>)}
          {gate("orcamentos") && (<>
          <li>
            <Link href="/admin/orcamentos" className={isActive("/admin/orcamentos") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <path d="M9 14l2 2 4-4M5 3h14a2 2 0 0 1 2 2v16l-3-2-2 2-2-2-2 2-2-2-3 2V5a2 2 0 0 1 2-2z" />
              </svg>
              Orçamentos
            </Link>
          </li>
          <li>
            <Link href="/admin/simulador" className={isActive("/admin/simulador") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <rect x="4" y="2" width="16" height="20" rx="2" />
                <line x1="8" y1="6" x2="16" y2="6" />
                <line x1="8" y1="10" x2="8" y2="10" /><line x1="12" y1="10" x2="12" y2="10" /><line x1="16" y1="10" x2="16" y2="10" />
                <line x1="8" y1="14" x2="8" y2="14" /><line x1="12" y1="14" x2="12" y2="14" /><line x1="16" y1="14" x2="16" y2="18" />
              </svg>
              Simulador
            </Link>
          </li>
          </>)}
          {gate("financeiro") && (<>
          <li>
            <Link href="/admin/receber" className={isActive("/admin/receber") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <rect x="2" y="5" width="20" height="14" rx="2" />
                <path d="M2 10h20M6 15h4" />
              </svg>
              A Receber
            </Link>
          </li>
          {veCaixa && (
          <li>
            <Link href="/admin/comissoes" className={isActive("/admin/comissoes") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <circle cx="12" cy="12" r="9" />
                <path d="M14.5 9.5a2.5 2 0 0 0-2.5-1.5c-1.4 0-2.5.7-2.5 1.8 0 2.6 5 1.3 5 3.9 0 1.1-1.1 1.8-2.5 1.8a2.5 2 0 0 1-2.5-1.5M12 6.5v11" />
              </svg>
              Comissões
            </Link>
          </li>
          )}
          </>)}

          {/* Controle — o que a Vigilância Sanitária cobra + laboratório */}
          {(gate("estoque") || gate("proteses")) && <li className="nav-sub-label">Controle</li>}
          {gate("estoque") && (<>
          <li className="nav-subitem">
            <Link href="/admin/frigobar" className={isActive("/admin/frigobar") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <path d="M5 3h14a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" />
                <path d="M4 10h16M9 6v2M9 14v3" />
              </svg>
              Frigobar
            </Link>
          </li>
          <li className="nav-subitem">
            <Link href="/admin/estoque" className={isActive("/admin/estoque") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <path d="M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z" />
                <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
              </svg>
              Estoque
            </Link>
          </li>
          </>)}
          {gate("proteses") && (
          <li className="nav-subitem">
            <Link href="/admin/proteses" className={isActive("/admin/proteses") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <path d="M12 2c-2.5 0-4 1.5-4 4 0 1.2.4 2.3.4 4 0 4 .6 8 1.6 12 .3 1 1.7 1 2 0 1-4 1.6-8 1.6-12 0-1.7.4-2.8.4-4 0-2.5-1.5-4-4-4z" />
                <path d="M9 9c1-1 5-1 6 0" />
              </svg>
              Próteses
            </Link>
          </li>
          )}

          {/* 4, 5 e 6 — administração da clínica */}
          {userPapel === "admin" && (
            <li>
              <Link href="/admin/auditoria" className={isActive("/admin/auditoria") ? "active" : ""}>
                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                  <path d="M12 2a10 10 0 1 0 10 10" />
                  <path d="M12 7v5l3 2" />
                  <path d="M16 3l5 2-2 5" />
                </svg>
                Auditoria (LGPD)
              </Link>
            </li>
          )}
          {userPapel === "admin" && (
            <li>
              <Link href="/admin/migracao" className={isActive("/admin/migracao") ? "active" : ""}>
                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <path d="M17 8l-5-5-5 5M12 3v12" />
                </svg>
                Migração
              </Link>
            </li>
          )}
          <li>
            <Link href="/admin/config" className={isActive("/admin/config") ? "active" : ""}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: "17px", height: "17px" }}>
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
              Configurações
            </Link>
          </li>
        </ul>
      </nav>
      <div className="sidebar-footer">
        <div className="sidebar-user">
          <strong>{userNome || "Carregando..."}</strong>
          {PAPEL_LABEL[userPapel] || ""}
        </div>
        <button
          className="dark-toggle"
          onClick={handleLogout}
          title="Sair"
          style={{ marginRight: "4px" }}
        >
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
          </svg>
        </button>
        <button className="dark-toggle" onClick={toggleDark} title="Alternar tema claro/escuro">
          {isDark ? (
            <svg id="icon-sun" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="5" />
              <line x1="12" y1="1" x2="12" y2="3" />
              <line x1="12" y1="21" x2="12" y2="23" />
              <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
              <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
              <line x1="1" y1="12" x2="3" y2="12" />
              <line x1="21" y1="12" x2="23" y2="12" />
              <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
              <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
            </svg>
          ) : (
            <svg id="icon-moon" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
          )}
        </button>
      </div>
    </aside>
    <div id="sidebar-backdrop" onClick={fecharMenu} aria-hidden="true" />
    </>
  );
}
