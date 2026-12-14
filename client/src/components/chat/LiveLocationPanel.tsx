import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { ExternalLink, Loader2, MapPin, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Props = { conversationId: number; conversationKind: string };
type Position = { latitude: number; longitude: number; accuracyMeters: number };
type ActiveSession = { conversationId: number; sessionKey: string; expiresAt: string };
type LiveLocation = {
  userId: number;
  name: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  updatedAt: string;
  expiresAt: string;
  mine: boolean;
};

function readPosition(): Promise<Position> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Este navegador não oferece localização."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      position => resolve({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracyMeters: position.coords.accuracy,
      }),
      error => reject(new Error(error.code === error.PERMISSION_DENIED
        ? "Permita a localização no navegador para compartilhar."
        : "Não foi possível obter sua localização.")),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 5_000 },
    );
  });
}

function mapUrl(latitude: number, longitude: number) {
  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`;
}

export function LiveLocationPanel({ conversationId, conversationKind }: Props) {
  const utils = trpc.useUtils();
  const locationsQuery = trpc.chat.liveLocations.useQuery(
    { conversationId },
    { enabled: conversationKind === "direct", refetchInterval: 12_000, refetchIntervalInBackground: false },
  );
  const start = trpc.chat.startLiveLocation.useMutation();
  const heartbeat = trpc.chat.heartbeatLiveLocation.useMutation();
  const stop = trpc.chat.stopLiveLocation.useMutation();
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const currentPosition = useRef<Position | null>(null);
  const locations = (locationsQuery.data ?? []) as LiveLocation[];
  const mine = locations.find(location => location.mine);
  const mySession = activeSession?.conversationId === conversationId ? activeSession : null;
  const displayedLocations = locations.filter(location => !location.mine);

  useEffect(() => {
    if (!activeSession) return;
    let watchId: number | null = null;
    const updatePosition = (position: GeolocationPosition) => {
      currentPosition.current = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracyMeters: position.coords.accuracy,
      };
    };
    const onPositionError = () => setError("O navegador parou de fornecer sua localização. O compartilhamento ficará invisível se parar de atualizar.");
    try {
      watchId = navigator.geolocation.watchPosition(updatePosition, onPositionError, {
        enableHighAccuracy: true,
        maximumAge: 5_000,
        timeout: 20_000,
      });
    } catch {
      setError("Não foi possível acompanhar a localização neste navegador.");
    }

    const timer = window.setInterval(() => {
      if (Date.now() >= new Date(activeSession.expiresAt).getTime()) {
        void stop.mutateAsync({ conversationId: activeSession.conversationId }).catch(() => undefined);
        setActiveSession(null);
        void utils.chat.liveLocations.invalidate({ conversationId: activeSession.conversationId });
        return;
      }
      if (document.visibilityState !== "visible") return;
      const position = currentPosition.current;
      if (!position) return;
      void heartbeat.mutateAsync({ sessionKey: activeSession.sessionKey, ...position })
        .then(() => utils.chat.liveLocations.invalidate({ conversationId: activeSession.conversationId }))
        .catch(() => {
          setActiveSession(null);
          setError("O compartilhamento terminou ou perdeu autorização.");
        });
    }, 15_000);
    return () => {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      window.clearInterval(timer);
    };
  }, [activeSession, heartbeat.mutateAsync, stop.mutateAsync, utils]);

  if (conversationKind !== "direct") return null;

  const startSharing = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const position = await readPosition();
      const result = await start.mutateAsync({ conversationId, ...position });
      currentPosition.current = position;
      setActiveSession({ conversationId, sessionKey: result.sessionKey, expiresAt: result.expiresAt });
      await utils.chat.liveLocations.invalidate({ conversationId });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível iniciar o compartilhamento.");
    } finally {
      setBusy(false);
    }
  };

  const stopSharing = async () => {
    setBusy(true);
    setError("");
    try {
      await stop.mutateAsync({ conversationId });
      if (activeSession?.conversationId === conversationId) setActiveSession(null);
      await utils.chat.liveLocations.invalidate({ conversationId });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível parar o compartilhamento.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="border-b border-cyan-200/10 bg-cyan-300/[0.035] px-3 py-2 sm:px-5" aria-label="Localização ao vivo">
      <div className="flex flex-wrap items-center gap-2">
        <MapPin className="h-4 w-4 shrink-0 text-cyan-200" />
        <span className="text-xs font-semibold text-cyan-50">Localização ao vivo</span>
        {mySession || mine ? (
          <>
            <span className="text-[11px] text-emerald-200">Sua localização está sendo compartilhada nesta conversa.</span>
            <Button type="button" size="sm" variant="outline" className="ml-auto h-7 border-rose-200/20 text-[11px] text-rose-100 hover:bg-rose-400/10" onClick={() => void stopSharing()} disabled={busy}>
              {busy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Square className="mr-1 h-3 w-3" />}
              Parar
            </Button>
          </>
        ) : (
          <>
            <span className="text-[11px] text-muted-foreground">Compartilhe por até 1 hora, somente enquanto este app estiver aberto.</span>
            <Button type="button" size="sm" variant="outline" className="ml-auto h-7 border-cyan-200/20 text-[11px] text-cyan-50" onClick={() => void startSharing()} disabled={busy}>
              {busy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <MapPin className="mr-1 h-3 w-3" />}
              Compartilhar minha localização
            </Button>
          </>
        )}
      </div>
      {displayedLocations.map(location => (
        <div key={location.userId} className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 pl-6 text-[11px]">
          <span className="text-slate-100">{location.name} compartilhou a localização ao vivo.</span>
          <a href={mapUrl(location.latitude, location.longitude)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-cyan-200 underline underline-offset-2">
            Abrir mapa <ExternalLink className="h-3 w-3" />
          </a>
          <span className="text-muted-foreground">Atualizada às {new Date(location.updatedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} · termina às {new Date(location.expiresAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
        </div>
      ))}
      {error ? <p role="alert" className="mt-1 pl-6 text-[11px] text-rose-200">{error}</p> : null}
      <p className="mt-1 pl-6 text-[10px] text-muted-foreground">A outra pessoa desta conversa verá a localização exata enquanto estiver ativa. Você pode parar a qualquer momento; se o app parar de atualizar, ela some em cerca de 1 minuto. Nunca há rastreamento em segundo plano.</p>
    </section>
  );
}
