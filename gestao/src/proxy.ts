import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { regraDaRota, telaBloqueada, type Permissoes } from "@/lib/permissoes";

// Next 16: o antigo `middleware` foi renomeado para `proxy`.
// Aqui renovamos a sessão do Supabase a cada request e protegemos /admin.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  // Sem chaves do Supabase configuradas: app roda sem auth (modo dev/UI).
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    return response;
  }

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // IMPORTANTE: não rodar lógica entre createServerClient e getUser.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isAuthRoute = pathname === "/login";
  const isProtected = pathname === "/" || pathname.startsWith("/admin");

  // Sem sessão tentando acessar área protegida → login.
  if (!user && isProtected) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // Permissão por tela, no servidor: o menu esconde, mas o endereço digitado
  // também tem que barrar (secretária no caixa, módulo desligado, só admin).
  if (user && regraDaRota(pathname)) {
    const { data: perfil } = await supabase
      .from("profiles")
      .select("papel, permissoes")
      .eq("id", user.id)
      .maybeSingle();
    // Sem perfil legível: não dá para saber o papel → trata como o mais restrito.
    const bloqueada = telaBloqueada(pathname, perfil?.papel ?? "secretaria", (perfil?.permissoes as Permissoes) ?? null);
    if (bloqueada) {
      const url = request.nextUrl.clone();
      url.pathname = "/admin";
      url.search = `?sem_acesso=${encodeURIComponent(bloqueada)}`;
      return NextResponse.redirect(url);
    }
  }

  // Logado tentando ver /login → manda pro painel.
  if (user && isAuthRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/admin";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  // Roda em tudo, exceto estáticos/imagens/favicon.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|assets|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
