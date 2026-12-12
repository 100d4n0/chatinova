import { BrandMark } from "@/components/chat/ChatAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { setSessionToken } from "@/lib/session";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { ArrowRight, Check, Copy, KeyRound, Loader2, Lock, Mail, ShieldCheck, User } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

type Mode = "login" | "register" | "recover";

const MODES: Array<{ id: Mode; label: string }> = [
  { id: "login", label: "Entrar" },
  { id: "register", label: "Criar conta" },
  { id: "recover", label: "Recuperar" },
];

export default function Login() {
  const [mode, setMode] = useState<Mode>("login");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryInput, setRecoveryInput] = useState("");
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const utils = trpc.useUtils();

  const login = trpc.auth.login.useMutation({
    onSuccess: async data => {
      setSessionToken(data.token);
      await utils.auth.me.invalidate();
    },
    onError: error => toast.error(error.message),
  });

  const register = trpc.auth.register.useMutation({
    onSuccess: data => {
      setSessionToken(data.token);
      setRecoveryCode(data.recoveryCode);
    },
    onError: error => toast.error(error.message),
  });

  const recover = trpc.auth.recover.useMutation({
    onSuccess: data => {
      setRecoveryCode(data.recoveryCode);
      setMode("login");
      setPassword("");
      toast.success("Senha redefinida. Entre com a nova senha.");
    },
    onError: error => toast.error(error.message),
  });

  const pending = login.isPending || register.isPending || recover.isPending;

  const submit = () => {
    if (mode === "login") login.mutate({ email, password });
    else if (mode === "register") register.mutate({ name, username, email, password });
    else recover.mutate({ email, recoveryCode: recoveryInput, newPassword: password });
  };

  const copyCode = async () => {
    if (!recoveryCode) return;
    await navigator.clipboard.writeText(recoveryCode);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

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
            <p className="text-[15px] font-semibold tracking-tight">Nexo Chat</p>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-cyan-200/60">Mensageria para SaaS</p>
          </div>
        </div>

        <div className="relative max-w-md">
          <h1 className="text-balance text-[34px] font-semibold leading-[1.15] tracking-tight">
            O canal direto entre a sua empresa e quem usa o seu SaaS.
          </h1>
          <p className="mt-4 text-[14px] leading-relaxed text-slate-300/80">
            Conversas diretas com a simplicidade do WhatsApp, grupos e canais com a organização do Telegram — em um só
            lugar, com painel administrativo para o time.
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

      <div className="relative flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-[400px]">
          <div className="mb-6 flex items-center gap-2.5 lg:hidden">
            <BrandMark />
            <span className="text-[15px] font-semibold">Nexo Chat</span>
          </div>

          {recoveryCode ? (
            <div className="glass animate-rise rounded-3xl p-6">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-cyan-400/15 text-cyan-200">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <h2 className="mt-4 text-[19px] font-semibold tracking-tight">Guarde o seu código de recuperação</h2>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted-foreground">
                Ele aparece uma única vez e é a forma de redefinir a senha se você perder o acesso.
              </p>
              <div className="mt-4 flex items-center justify-between rounded-2xl border border-cyan-300/25 bg-cyan-400/5 px-4 py-3">
                <code className="font-mono text-[17px] tracking-[0.12em] text-cyan-100">{recoveryCode}</code>
                <button type="button" onClick={copyCode} className="text-cyan-200 hover:text-cyan-100" aria-label="Copiar código">
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </button>
              </div>
              <Button
                onClick={async () => {
                  setRecoveryCode(null);
                  await utils.auth.me.invalidate();
                }}
                className="mt-5 h-10 w-full rounded-xl bg-cyan-400 text-[13px] font-medium text-[#04121f] hover:bg-cyan-300"
              >
                Já guardei, continuar <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </div>
          ) : (
            <div className="glass rounded-3xl p-6">
              <h2 className="text-[21px] font-semibold tracking-tight">
                {mode === "login" ? "Bem-vindo de volta" : mode === "register" ? "Crie a sua conta" : "Recuperar acesso"}
              </h2>
              <p className="mt-1 text-[12.5px] text-muted-foreground">
                {mode === "login"
                  ? "Entre para continuar as conversas do seu time."
                  : mode === "register"
                    ? "O primeiro cadastro vira administrador da empresa."
                    : "Use o e-mail e o código de recuperação gerado no cadastro."}
              </p>

              <div className="mt-5 flex rounded-xl border border-white/8 bg-white/[0.02] p-1">
                {MODES.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setMode(item.id)}
                    className={cn(
                      "flex-1 rounded-lg py-1.5 text-[11.5px] transition",
                      mode === item.id ? "bg-cyan-400/15 text-cyan-100" : "text-muted-foreground hover:text-slate-200"
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <form
                className="mt-5 space-y-3"
                onSubmit={event => {
                  event.preventDefault();
                  submit();
                }}
              >
                {mode === "register" ? (
                  <>
                    <Field icon={<User className="h-4 w-4" />} label="Nome completo">
                      <Input
                        value={name}
                        onChange={event => setName(event.target.value)}
                        placeholder="Como o time deve te chamar"
                        autoComplete="name"
                        className="h-10 border-cyan-200/10 bg-[#0e2239]/70 pl-9 text-[13px]"
                      />
                    </Field>
                    <Field icon={<User className="h-4 w-4" />} label="Nome de usuário">
                      <Input
                        value={username}
                        onChange={event => setUsername(event.target.value.toLowerCase())}
                        placeholder="ex.: marina.prado"
                        autoComplete="username"
                        className="h-10 border-cyan-200/10 bg-[#0e2239]/70 pl-9 font-mono text-[12.5px]"
                      />
                    </Field>
                  </>
                ) : null}

                <Field icon={<Mail className="h-4 w-4" />} label="E-mail">
                  <Input
                    type="email"
                    value={email}
                    onChange={event => setEmail(event.target.value)}
                    placeholder="voce@empresa.com"
                    autoComplete="email"
                    className="h-10 border-cyan-200/10 bg-[#0e2239]/70 pl-9 text-[13px]"
                  />
                </Field>

                {mode === "recover" ? (
                  <Field icon={<KeyRound className="h-4 w-4" />} label="Código de recuperação">
                    <Input
                      value={recoveryInput}
                      onChange={event => setRecoveryInput(event.target.value.toUpperCase())}
                      placeholder="XXXX-XXXX-XXXX"
                      className="h-10 border-cyan-200/10 bg-[#0e2239]/70 pl-9 font-mono text-[13px] tracking-[0.1em]"
                    />
                  </Field>
                ) : null}

                <Field icon={<Lock className="h-4 w-4" />} label={mode === "recover" ? "Nova senha" : "Senha"}>
                  <Input
                    type="password"
                    value={password}
                    onChange={event => setPassword(event.target.value)}
                    placeholder={mode === "login" ? "Sua senha" : "Mínimo 8 caracteres com número"}
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                    className="h-10 border-cyan-200/10 bg-[#0e2239]/70 pl-9 text-[13px]"
                  />
                </Field>

                <Button
                  type="submit"
                  disabled={pending || !email || !password || (mode === "register" && (!name || !username))}
                  className="mt-2 h-10 w-full rounded-xl bg-cyan-400 text-[13px] font-medium text-[#04121f] hover:bg-cyan-300 disabled:opacity-40"
                >
                  {pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  {mode === "login" ? "Entrar" : mode === "register" ? "Criar conta" : "Redefinir senha"}
                </Button>
              </form>

              <p className="mt-4 text-center text-[11px] text-muted-foreground">
                {mode === "login" ? (
                  <>
                    Ainda não tem conta?{" "}
                    <button type="button" onClick={() => setMode("register")} className="text-cyan-200 hover:text-cyan-100">
                      Criar agora
                    </button>
                  </>
                ) : (
                  <>
                    Já tem conta?{" "}
                    <button type="button" onClick={() => setMode("login")} className="text-cyan-200 hover:text-cyan-100">
                      Entrar
                    </button>
                  </>
                )}
              </p>
            </div>
          )}

          <p className="mt-5 text-center text-[10.5px] leading-relaxed text-muted-foreground">
            Ao continuar você concorda com o uso interno da sua empresa. As mensagens ficam no banco do projeto e os
            anexos em armazenamento privado.
          </p>
        </div>
      </div>
    </div>
  );
}

function Field({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] uppercase tracking-wider text-muted-foreground">{label}</span>
      <span className="relative block">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">{icon}</span>
        {children}
      </span>
    </label>
  );
}
