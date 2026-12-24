import { ExternalLink, RefreshCw, Smartphone, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";

interface MobilePreviewPanelProps {
  onClose: () => void;
}

export function MobilePreviewPanel({ onClose }: MobilePreviewPanelProps) {
  const [reloadKey, setReloadKey] = useState(0);
  const previewUrl = useMemo(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("preview", "android");
    url.hash = "";
    return url.toString();
  }, []);

  return (
    <aside className="flex h-full w-full shrink-0 flex-col border-l border-cyan-200/10 bg-[#04101d] lg:w-[352px]" aria-label="Pré-visualização Android">
      <div className="flex items-center gap-2 border-b border-cyan-200/10 px-3 py-2.5">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-400/10 text-cyan-200">
          <Smartphone className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold text-cyan-50">Prévia Android/WebView</p>
          <p className="text-[9.5px] text-muted-foreground">A mesma interface carregada pelo aplicativo</p>
        </div>
        <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-cyan-50" onClick={() => setReloadKey(value => value + 1)} title="Recarregar prévia">
          <RefreshCw className="h-3.5 w-3.5" />
        </Button>
        <a href={previewUrl} target="_blank" rel="noreferrer" title="Abrir prévia em nova aba" className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-white/5 hover:text-cyan-50">
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
        <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-cyan-50" onClick={onClose} title="Fechar prévia">
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[radial-gradient(circle_at_center,rgba(34,211,238,0.09),transparent_60%)] p-4">
        <div className="relative h-[min(690px,calc(100dvh-150px))] w-[min(320px,100%)] min-h-[500px] rounded-[2.25rem] border-[7px] border-[#172d42] bg-black p-1 shadow-[0_20px_60px_rgba(0,0,0,0.45)]">
          <div className="pointer-events-none absolute left-1/2 top-0 z-10 h-5 w-28 -translate-x-1/2 rounded-b-2xl bg-[#172d42]" />
          <iframe
            key={reloadKey}
            title="Prévia do aplicativo Android Chatinova"
            src={previewUrl}
            className="h-full w-full rounded-[1.75rem] border-0 bg-[#061424]"
            allow="camera; microphone; geolocation; autoplay; fullscreen"
          />
        </div>
      </div>

      <div className="border-t border-cyan-200/10 px-3 py-2 text-[9.5px] leading-relaxed text-muted-foreground">
        Esta é uma prévia real da WebView. Telas nativas e a versão do APK só mudam com uma nova compilação Android.
      </div>
    </aside>
  );
}
