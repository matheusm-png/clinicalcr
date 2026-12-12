import Sidebar from "@/components/Sidebar";
import AssistenteFlutuante from "@/components/AssistenteFlutuante";
import ResumoDoDia from "@/components/ResumoDoDia";
import { ToastProvider } from "@/components/Toast";
import AvisoSemAcesso from "@/components/AvisoSemAcesso";

export default function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ToastProvider>
      <div style={{ display: "flex", minHeight: "100vh", width: "100%" }}>
        <Sidebar />
        <div id="main">
          {children}
        </div>
        <AssistenteFlutuante />
        <ResumoDoDia />
        <AvisoSemAcesso />
      </div>
    </ToastProvider>
  );
}
