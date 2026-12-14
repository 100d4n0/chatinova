import { BrandMark } from "@/components/chat/ChatAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { setSessionToken } from "@/lib/session";
import { trpc } from "@/lib/trpc";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Loader2,
  MessageSquareText,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

export default function Login() {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [cooldown, setCooldown] = useState(0);
  const utils = trpc.useUtils();
  const requestOtp = trpc.auth.requestOtp.useMutation({
    onSuccess: result => {
      setStep("code");
      setCode("");
      setCooldown(Math.max(0, result.retryAfterSeconds));
      toast.success("Se o número puder receber um código, enviaremos um SMS.");
    },
    onError: () =>
      toast.error(
        "Não foi possível enviar o SMS. Verifique se o serviço de envio de SMS está configurado e tente novamente."
      ),
  });
  const verifyOtp = trpc.auth.verifyOtp.useMutation({
    onSuccess: async result => {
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
    if (cooldown <= 0) return;
    const timer = window.setTimeout(
      () => setCooldown(seconds => Math.max(0, seconds - 1)),
      1000
    );
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const normalizedPhone = phone.trim();
  const validPhone = normalizedPhone.replace(/\D/g, "").length >= 10;
  const validCode = /^\d{6}$/.test(code);
  const validDisplayName = !displayName.trim() || displayName.trim().length >= 2;

  return (
    <div className="relative flex min-h-screen flex-col lg:flex-row">
      <div className="relative hidden flex-1 flex-col justify-between overflow-hidden border-r border-cyan-200/10 p-10 lg:flex">
        <div className="grid-noise absolute inset-0 opacity-60" />
        <div className="absolute -left-32 top-1/4 h-[420px] w-[420px] rounded-full border border-cyan-300/10" />
        <div className="absolute -left-20 top-1/3 h-[300px] w-[300px] rounded-full border border-cyan-300/10" />
        <div className="absolute right-[-120px] bottom-[-80px] h-[380px] w-[380px] rounded-full bg-cyan-400/5 blur-2xl" />
        <div className="relative flex items-center gap-3">
          <BrandMark className="h-11 w-11" />
          <div>
            <p className="text-[15px] font-semibold tracking-tight">
              Nexo Chat
            </p>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-cyan-200/60">
              Mensageria para SaaS
            </p>
          </div>
        </div>
        <div className="relative max-w-md">
          <h1 className="text-balance text-[34px] font-semibold leading-[1.15] tracking-tight">
            O canal direto entre a sua empresa e quem usa o seu SaaS.
          </h1>
          <p className="mt-4 text-[14px] leading-relaxed text-slate-300/80">
            Conversas diretas com a simplicidade do WhatsApp, grupos e canais
            com a organização do Telegram — em um só lugar, com painel
            administrativo para o time.
          </p>
          <ul className="mt-6 space-y-2.5 text-[12.5px] text-slate-300/80">
            {[
              "Mensagens em tempo real, áudio e anexos até 25 MB",
              "Grupos com papéis e canais de transmissão",
              "Resumo de conversas e sugestões de resposta com IA",
            ].map(item => (
              <li key={item} className="flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-cyan-400/15 text-cyan-300">
                  <Check className="h-3 w-3" />
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative font-mono text-[10px] text-muted-foreground">
          © {new Date().getFullYear()} Nexo Chat · feito para times de produto
        </p>
      </div>

      <div className="relative flex flex-1 items-center justify-center px-4 py-8 sm:px-8 sm:py-10">
        <div className="w-full max-w-[400px]">
          <div className="mb-6 flex items-center gap-2.5 lg:hidden">
            <BrandMark />
            <span className="text-[15px] font-semibold">Nexo Chat</span>
          </div>
          <section
            className="glass rounded-3xl p-5 sm:p-6"
            aria-labelledby="auth-title"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-cyan-400/15 text-cyan-200">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <h2
              id="auth-title"
              className="mt-4 text-[21px] font-semibold tracking-tight"
            >
              Acesse com seu telefone
            </h2>
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              {step === "phone"
                ? "Informe seu número para receber um código de acesso por SMS."
                : "Digite o código de 6 dígitos enviado por SMS."}
            </p>
            <div
              className="mt-5 mb-5 flex items-center gap-2"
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
                    className="h-11 border-cyan-200/10 bg-[#0e2239]/70 pl-10 text-[14px]"
                  />
                </div>
                <p
                  id="phone-help"
                  className="text-[11px] text-muted-foreground"
                >
                  Brasil: informe o DDD; o +55 será aplicado automaticamente.
                  Para outros países, comece com + e o código do país. Não
                  informaremos se o número já tem conta.
                </p>
                <Button
                  type="submit"
                  disabled={!validPhone || requestOtp.isPending}
                  className="mt-2 h-11 w-full rounded-xl bg-cyan-400 text-[13px] font-medium text-[#04121f] hover:bg-cyan-300 disabled:opacity-40"
                >
                  {requestOtp.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : null}
                  Enviar código por SMS <ArrowRight className="ml-2 h-4 w-4" />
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
                      ...(displayName.trim()
                        ? { name: displayName.trim() }
                        : {}),
                    });
                }}
              >
                <p className="text-[12px] text-slate-300">
                  Número informado: {" "}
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
                  className="h-12 border-cyan-200/10 bg-[#0e2239]/70 text-center font-mono text-xl tracking-[0.45em]"
                />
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
                  disabled={!validCode || !validDisplayName || verifyOtp.isPending}
                  className="h-11 w-full rounded-xl bg-cyan-400 text-[13px] font-medium text-[#04121f] hover:bg-cyan-300 disabled:opacity-40"
                >
                  {verifyOtp.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : null}
                  Verificar código
                </Button>
                <div className="flex items-center justify-between gap-3 pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setStep("phone");
                      setCode("");
                      setDisplayName("");
                    }}
                    className="h-9 px-2 text-[11.5px] text-cyan-100"
                  >
                    <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                    Alterar telefone
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={cooldown > 0 || requestOtp.isPending}
                    onClick={() =>
                      requestOtp.mutate({ phone: normalizedPhone })
                    }
                    className="h-9 px-2 text-[11.5px] text-cyan-100 disabled:opacity-40"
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
      </div>
    </div>
  );
}
