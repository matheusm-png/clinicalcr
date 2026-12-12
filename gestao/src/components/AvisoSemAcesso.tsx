"use client";

import { useEffect } from "react";
import { useToast } from "@/components/Toast";

// Mostra o aviso quando o servidor (src/proxy.ts) barrou uma tela por permissão
// e mandou para o painel com ?sem_acesso=<nome da tela>.
export default function AvisoSemAcesso() {
  const { showToast } = useToast();
  useEffect(() => {
    const url = new URL(window.location.href);
    const tela = url.searchParams.get("sem_acesso");
    if (!tela) return;
    showToast(`Você não tem acesso a ${tela}. Fale com a administração.`, "error");
    url.searchParams.delete("sem_acesso");
    window.history.replaceState(null, "", url.pathname + url.search);
  }, [showToast]);
  return null;
}
