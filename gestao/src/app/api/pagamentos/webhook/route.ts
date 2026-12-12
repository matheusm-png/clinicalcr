import { NextResponse } from "next/server";
import { createAdminClient, adminConfigurado } from "@/lib/supabase/admin";
import { confirmarPagamento, type WebhookPagamento } from "@/lib/pagamentos/infinitepay";
import { hojeISO } from "@/lib/datas";

// Webhook público da InfinitePay (sem login — a InfinitePay chama esta URL).
// NUNCA confiamos só no payload: revalidamos via payment_check antes de dar
// baixa. Usa o admin client (sem sessão de usuário). Responde 200 sempre,
// para a InfinitePay não reenviar em loop; só marca pago se confirmado.
// Forma na lista única (lib/dinheiro.ts FORMAS_PAGAMENTO): o relatório por forma
// não pode rachar. A origem online fica registrada no pagto_slug.
const formaDoWebhook = (b: WebhookPagamento) => (b.capture_method === "pix" ? "PIX" : "Cartão de Crédito");

export async function POST(req: Request) {
  if (!adminConfigurado()) return NextResponse.json({ ok: false }, { status: 200 });

  let body: WebhookPagamento;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false }, { status: 200 }); }

  const orderNsu = body.order_nsu;
  if (!orderNsu) return NextResponse.json({ ok: false }, { status: 200 });

  const admin = createAdminClient();

  // Sublocação (0049): order_nsu "sub-<id>" → cobrancas_sublocacao.
  if (orderNsu.startsWith("sub-")) return baixaSublocacao(admin, orderNsu, body);

  // Localiza a parcela pelo order_nsu que enviamos (= id da parcela).
  const { data: parcela } = await admin
    .from("parcelas")
    .select("id, conta_id, pago, clinica_id")
    .eq("pagto_order_nsu", orderNsu)
    .maybeSingle();
  if (!parcela) return NextResponse.json({ ok: false }, { status: 200 });
  if (parcela.pago) return NextResponse.json({ ok: true, already: true }, { status: 200 });

  // Handle da clínica dona da parcela.
  const { data: clinica } = await admin
    .from("clinicas")
    .select("infinitepay_handle")
    .eq("id", parcela.clinica_id)
    .maybeSingle();
  const handle = clinica?.infinitepay_handle ?? "";
  if (!handle) return NextResponse.json({ ok: false }, { status: 200 });

  // Revalida server-to-server.
  const confirmado = await confirmarPagamento({
    handle,
    orderNsu,
    transactionNsu: body.transaction_nsu,
    slug: body.invoice_slug,
  });
  if (!confirmado) return NextResponse.json({ ok: false, confirmado: false }, { status: 200 });

  // Dá baixa na parcela (o gatilho 0038 lança no caixa). Falha → log; a
  // InfinitePay não reenvia (respondemos 200), então o erro tem que ficar visível no log.
  const { error: eBaixa } = await admin
    .from("parcelas")
    .update({
      pago: true,
      pago_em: hojeISO(),
      forma_pagamento: formaDoWebhook(body),
      pagto_slug: body.invoice_slug ?? null,
    })
    .eq("id", parcela.id);
  if (eBaixa) {
    console.error("[webhook] baixa da parcela", parcela.id, eBaixa.message);
    return NextResponse.json({ ok: false }, { status: 200 });
  }

  // Quita a conta se não restarem parcelas em aberto.
  const { data: pendentes, error: ePend } = await admin.from("parcelas").select("id").eq("conta_id", parcela.conta_id).eq("pago", false);
  if (ePend) console.error("[webhook] conferir parcelas em aberto:", ePend.message);
  else if ((pendentes ?? []).length === 0) {
    const { error: eQuit } = await admin.from("contas_receber").update({ status: "quitada" }).eq("id", parcela.conta_id);
    if (eQuit) console.error("[webhook] quitar conta", parcela.conta_id, eQuit.message);
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}

// Baixa da cobrança de sublocação. Revalida com a InfinitePay antes; marcar
// "paga" dispara o gatilho que lança a receita no caixa (uma vez só).
async function baixaSublocacao(admin: ReturnType<typeof createAdminClient>, orderNsu: string, body: WebhookPagamento) {
  const { data: cob } = await admin
    .from("cobrancas_sublocacao")
    .select("id, status, clinica_id")
    .eq("pagto_order_nsu", orderNsu)
    .maybeSingle();
  if (!cob) return NextResponse.json({ ok: false }, { status: 200 });
  if (cob.status === "paga") return NextResponse.json({ ok: true, already: true }, { status: 200 });
  if (cob.status === "cancelada") return NextResponse.json({ ok: false, cancelada: true }, { status: 200 });

  const { data: clinica } = await admin.from("clinicas").select("infinitepay_handle").eq("id", cob.clinica_id).maybeSingle();
  const handle = clinica?.infinitepay_handle ?? "";
  if (!handle) return NextResponse.json({ ok: false }, { status: 200 });

  const confirmado = await confirmarPagamento({ handle, orderNsu, transactionNsu: body.transaction_nsu, slug: body.invoice_slug });
  if (!confirmado) return NextResponse.json({ ok: false, confirmado: false }, { status: 200 });

  const { error } = await admin
    .from("cobrancas_sublocacao")
    .update({
      status: "paga",
      pago_em: hojeISO(),
      forma_pagamento: formaDoWebhook(body),
      pagto_slug: body.invoice_slug ?? null,
      transacao_id: body.transaction_nsu ?? null,
    })
    .eq("id", cob.id)
    .eq("status", "aberta");
  if (error) console.error("[webhook] baixa sublocação:", error.message);
  return NextResponse.json({ ok: !error }, { status: 200 });
}
