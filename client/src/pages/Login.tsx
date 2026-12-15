import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { setSessionToken } from "@/lib/session";
import { trpc } from "@/lib/trpc";
import {
  ArrowLeft,
  Loader2,
  MessageSquareText,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const PENDING_OTP_KEY = "nexo-pending-otp-web";

export default function Login() {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [cooldown, setCooldown] = useState(0);
  const utils = trpc.useUtils();

  const clearPendingOtp = () => {
    try {
      window.localStorage.removeItem(PENDING_OTP_KEY);
    } catch {
      // O login continua funcionando mesmo se o navegador bloquear o storage.
    }
  };

  const savePendingOtp = (nextPhone: string, cooldownUntil: number) => {
    try {
      window.localStorage.setItem(
        PENDING_OTP_KEY,
        JSON.stringify({ phone: nextPhone, cooldownUntil, createdAt: Date.now() })
      );
    } catch {
      // O contador em memória ainda funciona nesta aba.
    }
  };

  const requestOtp = trpc.auth.requestOtp.useMutation({
    onSuccess: result => {
      setStep("code");
      setCode("");
      const cooldownSeconds = Math.max(0, result.retryAfterSeconds);
      setCooldown(cooldownSeconds);
      savePendingOtp(normalizedPhone, Date.now() + cooldownSeconds * 1000);
      toast.success("Se o número puder receber um código, enviaremos um SMS.");
    },
    onError: () =>
      toast.error(
        "Não foi possível enviar o SMS. Verifique se o serviço de envio de SMS está configurado e tente novamente."
      ),
  });
  const verifyOtp = trpc.auth.verifyOtp.useMutation({
    onSuccess: async result => {
      clearPendingOtp();
      setSessionToken(result.token);
      if (result.needsName)
        toast.info("Seu telefone será exibido até você escolher um nome.");
      await utils.auth.me.invalidate();
    },
    onError: error =>
      toast.error(
        error.message ||
          "Não foi possível verificar o código. Confira os números e tente novamente."
      ),
  });

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PENDING_OTP_KEY);
      if (raw) {
        const pending = JSON.parse(raw) as {
          phone?: unknown;
          cooldownUntil?: unknown;
          createdAt?: unknown;
        };
        if (
          typeof pending.phone === "string" &&
          typeof pending.cooldownUntil === "number" &&
          typeof pending.createdAt === "number" &&
          Date.now() - pending.createdAt <= 10 * 60 * 1000
        ) {
          setPhone(pending.phone);
          setStep("code");
          setCooldown(Math.max(0, Math.ceil((pending.cooldownUntil - Date.now()) / 1000)));
        } else {
          clearPendingOtp();
        }
      }
    } catch {
      // Storage indisponível: iniciar normalmente na tela de telefone.
    }
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => {
      try {
        const raw = window.localStorage.getItem(PENDING_OTP_KEY);
        const pending = raw ? (JSON.parse(raw) as { cooldownUntil?: unknown }) : null;
        if (pending && typeof pending.cooldownUntil === "number") {
          setCooldown(Math.max(0, Math.ceil((pending.cooldownUntil - Date.now()) / 1000)));
          return;
        }
      } catch {
        // Usa a contagem local abaixo se o storage não estiver disponível.
      }
      setCooldown(seconds => Math.max(0, seconds - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const normalizedPhone = phone.trim();
  const validPhone = normalizedPhone.replace(/\D/g, "").length >= 10;
  const validCode = /^\d{6}$/.test(code);
  const validDisplayName =
    !displayName.trim() || displayName.trim().length >= 2;

  return (
    <main className="flex h-dvh items-center justify-center overflow-y-auto px-4 py-8 sm:px-8">
      <div className="w-full max-w-[400px] shrink-0">
        <section
          className="glass rounded-[24px] p-5 shadow-[0_24px_70px_rgba(0,0,0,0.24)] sm:p-6"
          aria-labelledby="auth-title"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-cyan-400/15 text-cyan-200">
            <ShieldCheck aria-hidden="true" className="h-5 w-5" />
          </span>
          <h1
            id="auth-title"
            className="mt-4 text-[21px] font-semibold tracking-tight"
          >
            Acesse com seu telefone
          </h1>
          <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
            {step === "phone"
              ? "Informe seu número para receber um código de acesso por SMS."
              : "Digite o código de 6 dígitos enviado por SMS."}
          </p>
          <div
            className="mb-5 mt-5 flex items-center gap-2"
            aria-label={`Etapa ${step === "phone" ? "1 de 2" : "2 de 2"}`}
          >
            <span className="h-1.5 flex-1 rounded-full bg-cyan-300" />
            <span
              className={`h-1.5 flex-1 rounded-full ${step === "code" ? "bg-cyan-300" : "bg-white/10"}`}
            />
          </div>
          {step === "phone" ? (
            <form
              className="space-y-3"
              onSubmit={event => {
                event.preventDefault();
                if (validPhone) requestOtp.mutate({ phone: normalizedPhone });
              }}
            >
              <label
                htmlFor="phone"
                className="block text-[11px] uppercase tracking-wider text-muted-foreground"
              >
                Número de telefone
              </label>
              <div className="relative">
                <MessageSquareText
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  id="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  autoFocus
                  value={phone}
                  onChange={event => setPhone(event.target.value)}
                  placeholder="(11) 99999-9999"
                  aria-describedby="phone-help"
                  className="h-11 border-cyan-200/10 bg-[#0e2239]/70 pl-10 text-[14px] focus-visible:ring-2 focus-visible:ring-cyan-300/70"
                />
              </div>
              <p
                id="phone-help"
                className="text-[11px] leading-[1.45] text-muted-foreground"
              >
                Brasil: informe o DDD; o +55 será aplicado automaticamente. Para
                outros países, comece com + e o código do país. Não informaremos
                se o número já tem conta.
              </p>
              <Button
                type="submit"
                disabled={!validPhone || requestOtp.isPending}
                className="mt-2 h-11 w-full rounded-xl bg-cyan-500 text-[13px] font-medium text-[#04121f] hover:bg-cyan-400 disabled:opacity-40"
              >
                {requestOtp.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : null}
                Enviar código por SMS
              </Button>
            </form>
          ) : (
            <form
              className="space-y-3"
              onSubmit={event => {
                event.preventDefault();
                if (validCode)
                  verifyOtp.mutate({
                    phone: normalizedPhone,
                    code,
                    ...(displayName.trim() ? { name: displayName.trim() } : {}),
                  });
              }}
            >
              <p className="text-[12px] text-slate-300">
                Número informado:{" "}
                <span className="font-medium text-cyan-100">
                  {normalizedPhone}
                </span>
              </p>
              <div>
                <label
                  htmlFor="display-name"
                  className="block text-[11px] uppercase tracking-wider text-muted-foreground"
                >
                  Nome para aparecer (opcional)
                </label>
                <Input
                  id="display-name"
                  type="text"
                  autoComplete="name"
                  value={displayName}
                  onChange={event => setDisplayName(event.target.value)}
                  placeholder="Seu nome"
                  maxLength={80}
                  aria-describedby="display-name-help"
                  className="mt-1 h-10 border-cyan-200/10 bg-[#0e2239]/70 text-[13px]"
                />
                <p
                  id="display-name-help"
                  className="mt-1 text-[11px] text-muted-foreground"
                >
                  {displayName.trim().length === 1
                    ? "O nome precisa ter pelo menos 2 caracteres."
                    : "Se deixar em branco, seu telefone será exibido até você escolher um nome."}
                </p>
              </div>
              <div>
                <label
                  htmlFor="otp-code"
                  className="block text-[11px] uppercase tracking-wider text-muted-foreground"
                >
                  Código de verificação
                </label>
                <Input
                  id="otp-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  value={code}
                  onChange={event =>
                    setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="000000"
                  maxLength={6}
                  pattern="[0-9]{6}"
                  aria-describedby="code-help"
                  className="mt-1 h-12 border-cyan-200/10 bg-[#0e2239]/70 text-center font-mono text-xl tracking-[0.45em] focus-visible:ring-2 focus-visible:ring-cyan-300/70"
                />
              </div>
              <p
                id="code-help"
                className="text-[11px] text-muted-foreground"
                aria-live="polite"
              >
                {cooldown > 0
                  ? `Você poderá pedir outro código em ${cooldown} s.`
                  : "Se o SMS não chegou, você pode solicitar outro código."}
              </p>
              <Button
                type="submit"
                disabled={
                  !validCode || !validDisplayName || verifyOtp.isPending
                }
                className="h-11 w-full rounded-xl bg-cyan-500 text-[13px] font-medium text-[#04121f] hover:bg-cyan-400 disabled:opacity-40"
              >
                {verifyOtp.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : null}
                Verificar código
              </Button>
              <div className="flex items-center justify-between gap-2 pt-1">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setStep("phone");
                    setCode("");
                    setDisplayName("");
                    clearPendingOtp();
                  }}
                  className="h-9 px-1.5 text-[11.5px] text-cyan-100"
                >
                  <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                  Alterar telefone
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={cooldown > 0 || requestOtp.isPending}
                  onClick={() => requestOtp.mutate({ phone: normalizedPhone })}
                  className="h-9 px-1.5 text-[11.5px] text-cyan-100 disabled:opacity-40"
                >
                  {requestOtp.isPending ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  Reenviar código
                </Button>
              </div>
            </form>
          )}
        </section>
        <p className="mt-5 text-center text-[10.5px] leading-relaxed text-muted-foreground">
          Ao continuar você concorda com o uso interno da sua empresa. As
          mensagens ficam no banco do projeto e os anexos em armazenamento
          privado.
        </p>
      </div>
    </main>
  );
}
