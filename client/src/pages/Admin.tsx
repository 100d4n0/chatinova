import { BrandMark, ChatAvatar } from "@/components/chat/ChatAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/_core/hooks/useAuth";
import Login from "@/pages/Login";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { Progress } from "@/components/ui/progress";
import {
  Activity,
  ArrowLeft,
  BellRing,
  ClipboardList,
  Globe,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Radio,
  ServerCog,
  Search,
  Smartphone,
  Shield,
  ShieldOff,
  Sparkles,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Link } from "wouter";

export default function Admin() {
  const { user, loading } = useAuth();
  const utils = trpc.useUtils();
  const [query, setQuery] = useState("");
  const [smsTestPhone, setSmsTestPhone] = useState("");
  const [healthResult, setHealthResult] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [reportView, setReportView] = useState<"active" | "snoozed" | "all">("active");
  const [updateType, setUpdateType] = useState<"database" | "web" | "full">("full");
  const [updateVersion, setUpdateVersion] = useState("main");

  const metrics = trpc.admin.metrics.useQuery(undefined, {
    enabled: Boolean(user?.role === "admin"),
    refetchInterval: 15000,
  });
  const usersQuery = trpc.admin.users.useQuery({ query: query.trim() || undefined }, {
    enabled: Boolean(user?.role === "admin"),
  });
  const channelsQuery = trpc.admin.channels.useQuery(undefined, {
    enabled: Boolean(user?.role === "admin"),
  });
  const reportsQuery = trpc.admin.reports.useQuery({ view: reportView }, {
    enabled: Boolean(user?.role === "admin"),
    refetchInterval: 15000,
  });
  const operationMetrics = trpc.admin.operationMetrics.useQuery(undefined, {
    enabled: Boolean(user?.role === "admin"),
    refetchInterval: 30000,
  });
  const performance = trpc.admin.performance.useQuery(undefined, {
    enabled: Boolean(user?.role === "admin"),
    refetchInterval: 15000,
  });
  const userSessions = trpc.admin.userSessions.useQuery(
    { userId: selectedUserId ?? 0 },
    { enabled: Boolean(user?.role === "admin" && selectedUserId) }
  );
  const suspensionHistory = trpc.admin.suspensionHistory.useQuery(
    { userId: selectedUserId ?? 0 },
    { enabled: Boolean(user?.role === "admin" && selectedUserId) }
  );
  const settingsQuery = trpc.admin.settings.useQuery(undefined, {
    enabled: Boolean(user?.role === "admin"),
  });
  const updateStatus = trpc.admin.updateStatus.useQuery(undefined, { enabled: Boolean(user?.role === "admin"), refetchInterval: query => query.state.data?.activeJob ? 3000 : false });
  const healthQuery = trpc.admin.health.useQuery(undefined, { enabled: Boolean(user?.role === "admin"), refetchInterval: 30000 });
  const updateHistory = trpc.admin.updateHistory.useQuery({ limit: 25 }, { enabled: Boolean(user?.role === "admin"), refetchInterval: query => query.state.data?.some(job => job.status === "queued" || job.status === "running") ? 3000 : false });
  const requestUpdate = trpc.admin.requestUpdate.useMutation({
    onSuccess: async () => { await Promise.all([updateStatus.refetch(), updateHistory.refetch()]); toast.success("Solicitação registrada; aguardando o agente local."); },
    onError: error => toast.error(error.message),
  });
  const verifyUpdates = async () => {
    try {
      const [status] = await Promise.all([updateStatus.refetch(), updateHistory.refetch(), healthQuery.refetch()]);
      if (status.data?.activeJob?.status === "queued") {
        toast.info("Servidor verificado. A atualização continua aguardando o agente local do host.");
      } else if (status.data?.activeJob?.status === "running") {
        toast.success("Agente local encontrado e atualização em execução.");
      } else {
        toast.success("Status das atualizações verificado.");
      }
    } catch {
      toast.error("Não foi possível verificar as atualizações.");
    }
  };
  const [mobileApiUrl, setMobileApiUrl] = useState("");
  const [smsGatewayUrl, setSmsGatewayUrl] = useState("");
  const [smsMessageTemplate, setSmsMessageTemplate] = useState("");
  const [smsApiKey, setSmsApiKey] = useState("");
  const testSms = trpc.admin.testSms.useMutation({
    onSuccess: () => toast.success("Solicitação de SMS aceita pelo gateway"),
    onError: error => toast.error(error.message),
  });
  const testStorage = trpc.admin.testStoryStorage.useMutation({
    onSuccess: () =>
      toast.success("Upload, leitura e limpeza privada funcionaram"),
    onError: error => toast.error(error.message),
  });
  const revokeSession = trpc.admin.revokeSession.useMutation({
    onSuccess: () => {
      void userSessions.refetch();
      toast.success("Sessão revogada");
    },
    onError: error => toast.error(error.message),
  });
  const revokeUserSessions = trpc.admin.revokeUserSessions.useMutation({
    onSuccess: () => {
      void userSessions.refetch();
      toast.success("Todas as sessões revogadas");
    },
    onError: error => toast.error(error.message),
  });
  const setSuspension = trpc.admin.setSuspension.useMutation({
    onSuccess: () => {
      void usersQuery.refetch();
      toast.success("Status da conta atualizado");
    },
    onError: error => toast.error(error.message),
  });
  useEffect(() => {
    if (!settingsQuery.data) return;
    setMobileApiUrl(settingsQuery.data.mobileApiUrl);
    setSmsGatewayUrl(settingsQuery.data.smsGatewayUrl);
    setSmsMessageTemplate(settingsQuery.data.smsMessageTemplate);
  }, [settingsQuery.data]);
  useEffect(() => {
    if (updateVersion === "main" && updateStatus.data?.latestPublishedVersion) setUpdateVersion(updateStatus.data.latestPublishedVersion);
  }, [updateStatus.data?.latestPublishedVersion, updateVersion]);
  const setRole = trpc.admin.setRole.useMutation({
    onSuccess: () => {
      usersQuery.refetch();
      metrics.refetch();
      toast.success("Permissão atualizada");
    },
    onError: error => toast.error(error.message),
  });
  const setReportStatus = trpc.admin.setReportStatus.useMutation({
    onSuccess: () => reportsQuery.refetch(),
    onError: error => toast.error(error.message),
  });
  const seedDemo = trpc.admin.seedDemo.useMutation({
    onSuccess: data => {
      utils.invalidate();
      toast.success(
        data.created
          ? "Dados de demonstração criados"
          : "Os dados de demonstração já existem"
      );
    },
    onError: error => toast.error(error.message),
  });
  const updateSettings = trpc.admin.updateSettings.useMutation({
    onSuccess: async () => {
      setSmsApiKey("");
      await settingsQuery.refetch();
      toast.success("Configurações salvas com segurança");
    },
    onError: error => toast.error(error.message),
  });

  const saveSettings = () => {
    const current = settingsQuery.data;
    const payload: {
      mobileApiUrl: string;
      smsGatewayUrl?: string;
      smsApiKey?: string;
      smsMessageTemplate: string;
    } = { mobileApiUrl: mobileApiUrl.trim(), smsMessageTemplate: smsMessageTemplate.trim() };
    const gatewayChanged =
      smsGatewayUrl.trim() !== (current?.smsGatewayUrl ?? "");
    if (gatewayChanged || smsApiKey.trim()) {
      payload.smsGatewayUrl = smsGatewayUrl.trim();
      if (smsApiKey.trim()) payload.smsApiKey = smsApiKey.trim();
    }
    updateSettings.mutate(payload);
  };

  const testMobileApi = async () => {
    setHealthResult("Testando endpoint público /api/health pelo navegador…");
    try {
      const endpoint = new URL(mobileApiUrl.trim());
      endpoint.pathname = `${endpoint.pathname.replace(/\/api\/trpc\/?$/, "").replace(/\/+$/, "")}/api/health`;
      endpoint.search = "";
      endpoint.hash = "";
      const response = await fetch(endpoint.toString(), {
        method: "GET",
        cache: "no-store",
      });
      setHealthResult(
        response.ok
          ? `API respondeu HTTP ${response.status}. Isso confirma o health endpoint, mas não a autenticação do app.`
          : `A API respondeu HTTP ${response.status}.`
      );
    } catch {
      setHealthResult(
        "Inconclusivo: o navegador não conseguiu ler a resposta (rede/CORS). O app nativo pode funcionar mesmo quando o navegador não permite CORS."
      );
    }
  };

  const sendSmsTest = () => {
    const phone = smsTestPhone.trim();
    if (!phone)
      return toast.error("Informe o telefone de teste em formato E.164");
    if (
      window.confirm(
        `Enviar um SMS REAL de teste para ${phone}? O gateway poderá cobrar essa mensagem.`
      )
    ) {
      testSms.mutate({ phone, confirmed: true });
    }
  };

  const filteredUsers = useMemo(() => {
    const term = query.trim().toLowerCase();
    const list = usersQuery.data ?? [];
    if (!term) return list;
    return list.filter(
      item =>
        (item.name ?? "").toLowerCase().includes(term) ||
        item.username.toLowerCase().includes(term) ||
        (item.phone ?? "").toLowerCase().includes(term)
    );
  }, [query, usersQuery.data]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-cyan-300" />
      </div>
    );
  }
  if (!user) return <Login />;
  if (user.role !== "admin") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
        <Shield className="h-8 w-8 text-cyan-300" />
        <h1 className="text-[18px] font-semibold">Acesso restrito</h1>
        <p className="max-w-sm text-[12.5px] text-muted-foreground">
          O painel administrativo é exclusivo para administradores da empresa.
        </p>
        <Link
          href="/"
          className="text-[12.5px] text-cyan-200 hover:text-cyan-100"
        >
          Voltar para as conversas
        </Link>
      </div>
    );
  }

  const m = metrics.data;
  const chartData = (m?.daily ?? []).map(item => ({
    label: new Date(`${item.date}T12:00:00`).toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
    }),
    mensagens: item.count,
  }));
  const activeUpdate = updateStatus.data?.activeJob ?? updateStatus.data?.latestJob;
  const activeUpdateSummary = activeUpdate?.summary ?? "Aguardando o agente local do host.";
  const activeUpdateProgress = activeUpdate?.status === "succeeded"
    ? 100
    : Math.min(99, Math.max(1, Number(activeUpdateSummary.match(/(\d{1,3})%/)?.[1] ?? (activeUpdate?.status === "running" ? 5 : 0))));

  const navigation = [
    { id: "overview", label: "Visão geral", icon: LayoutDashboard },
    { id: "health", label: "Central de saúde", icon: Activity },
    { id: "services", label: "Serviços e SMS", icon: ServerCog },
    { id: "updates", label: "Atualizações", icon: Shield },
    {
      id: "reports",
      label: "Denúncias",
      icon: ClipboardList,
      count: reportsQuery.data?.length ?? 0,
    },
    {
      id: "users",
      label: "Usuários",
      icon: Users,
      count: usersQuery.data?.length ?? 0,
    },
    { id: "channels", label: "Canais", icon: Radio },
  ];

  return (
    <div className="chat-scroll h-dvh overflow-y-auto bg-[radial-gradient(circle_at_top_right,rgba(34,211,238,0.08),transparent_32rem)]">
      <header className="sticky top-0 z-20 border-b border-cyan-200/10 bg-[#071322]/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
          <BrandMark className="h-8 w-8" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="text-[13.5px] font-semibold tracking-tight">
                Painel da empresa
              </p>
              <span className="rounded-full border border-emerald-300/20 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-medium uppercase tracking-wider text-emerald-200">
                Admin
              </span>
            </div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-cyan-200/60">
              Nexo Chat · administração
            </p>
          </div>
          <Link
            href="/"
            className="flex items-center gap-1.5 rounded-full border border-cyan-200/15 px-3 py-1.5 text-[11.5px] text-cyan-100 transition hover:border-cyan-300/40"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Conversas
          </Link>
          <ChatAvatar
            name={user.name ?? user.username}
            src={user.avatarUrl}
            size="sm"
            online
          />
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl gap-5 px-4 py-5 sm:px-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start lg:py-7">
        <aside className="space-y-3 lg:sticky lg:top-[76px]">
          <div className="glass rounded-2xl p-3">
            <p className="px-2 pb-2 text-[9px] font-semibold uppercase tracking-[0.18em] text-cyan-200/50">
              Navegação
            </p>
            <nav
              className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-1"
              aria-label="Seções administrativas"
            >
              {navigation.map(item => {
                const Icon = item.icon;
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    className="group flex items-center gap-2 rounded-xl px-2.5 py-2 text-[11px] text-muted-foreground transition hover:bg-cyan-300/10 hover:text-cyan-50"
                  >
                    <Icon className="h-3.5 w-3.5 text-cyan-200/65 transition group-hover:text-cyan-100" />
                    <span className="min-w-0 flex-1 truncate">
                      {item.label}
                    </span>
                    {item.count !== undefined ? (
                      <span className="rounded-full bg-white/5 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">
                        {item.count}
                      </span>
                    ) : null}
                  </a>
                );
              })}
            </nav>
          </div>
          <div className="hidden rounded-2xl border border-amber-200/10 bg-amber-300/[0.04] p-3 lg:block">
            <div className="flex items-center gap-2 text-amber-100">
              <Shield className="h-3.5 w-3.5" />
              <span className="text-[10px] font-semibold">Área sensível</span>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
              Suspensões, revogações e moderação ficam registradas na auditoria.
            </p>
          </div>
        </aside>

        <div className="min-w-0 space-y-5">
          <section id="overview" className="scroll-mt-24">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-200/55">
                  Centro de controle
                </p>
                <h1 className="mt-1 text-xl font-semibold tracking-tight text-cyan-50">
                  Visão geral do workspace
                </h1>
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                <BellRing className="h-3.5 w-3.5 text-cyan-200/70" />
                Atualização automática ativa
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              <MetricCard
                label="Usuários"
                value={m?.users}
                hint={`${m?.activeUsers ?? 0} ativos em 7 dias`}
                icon={<Users className="h-4 w-4" />}
              />
              <MetricCard
                label="Mensagens"
                value={m?.messages}
                hint={`${m?.messages7d ?? 0} nos últimos 7 dias`}
                icon={<Sparkles className="h-4 w-4" />}
              />
              <MetricCard
                label="Grupos"
                value={m?.groups}
                hint={`${m?.memberships ?? 0} participações`}
                icon={<Users className="h-4 w-4" />}
              />
              <MetricCard
                label="Canais"
                value={m?.channels}
                hint={`${m?.directs ?? 0} conversas diretas`}
                icon={<Radio className="h-4 w-4" />}
              />
            </div>
          </section>

          <section id="health" className="glass scroll-mt-24 rounded-2xl p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[13.5px] font-semibold">Central de saúde</h2>
                <p className="mt-1 text-[11px] text-muted-foreground">Checks server-side protegidos; segredos e detalhes de rede nunca são exibidos.</p>
              </div>
              <Button variant="outline" className="h-8 text-[11px]" onClick={() => void healthQuery.refetch()} disabled={healthQuery.isFetching}> {healthQuery.isFetching ? "Verificando…" : "Verificar agora"} </Button>
            </div>
            {healthQuery.isError ? <p className="rounded-lg border border-red-300/15 bg-red-400/5 p-3 text-[11px] text-red-100">Não foi possível consultar a central de saúde.</p> : null}
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {(healthQuery.data?.services ?? []).map(item => <HealthCard key={item.name} name={item.name} state={item.state} message={item.message} latencyMs={item.latencyMs} />)}
              {healthQuery.data?.updateAgent ? <HealthCard name="Agente de atualização" state={healthQuery.data.updateAgent.state} message={healthQuery.data.updateAgent.message} latencyMs={healthQuery.data.updateAgent.latencyMs} /> : null}
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <div className="rounded-xl border border-white/5 p-3"><span className="text-[10px] text-muted-foreground">Versão Web</span><p className="mt-1 font-mono text-[12px]">{healthQuery.data?.version.web ?? "—"}</p></div>
              <div className="rounded-xl border border-white/5 p-3"><span className="text-[10px] text-muted-foreground">Versão Mobile/WebView</span><p className="mt-1 font-mono text-[12px]">{healthQuery.data?.version.mobile ?? "—"}</p></div>
              <div className="rounded-xl border border-white/5 p-3"><span className="text-[10px] text-muted-foreground">Último backup MySQL</span><p className="mt-1 font-mono text-[11px]">{healthQuery.data?.lastBackup.modifiedAt ? new Date(healthQuery.data.lastBackup.modifiedAt).toLocaleString("pt-BR") : "Não localizado"}</p></div>
            </div>
            <p className="mt-3 text-[10px] text-muted-foreground">Última verificação: {healthQuery.data?.checkedAt ? new Date(healthQuery.data.checkedAt).toLocaleString("pt-BR") : "—"}</p>
          </section>

          <section
            id="services"
            className="glass scroll-mt-24 rounded-2xl p-4 sm:p-5"
          >
            <div className="mb-4">
              <h2 className="text-[13.5px] font-semibold">
                Configuração do aplicativo e SMS
              </h2>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Defina a URL global usada por celulares e o gateway que envia os
                códigos de login.
              </p>
            </div>
            {settingsQuery.isLoading ? (
              <div className="flex items-center gap-2 py-5 text-[12px] text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Carregando
                configuração...
              </div>
            ) : settingsQuery.isError ? (
              <p className="rounded-xl border border-red-300/15 bg-red-400/5 p-3 text-[12px] text-red-100">
                Não foi possível carregar as configurações. Confira se a
                migration de configurações foi aplicada.
              </p>
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                <label className="block space-y-1.5">
                  <span className="flex items-center gap-2 text-[11px] font-medium text-cyan-100">
                    <Globe className="h-3.5 w-3.5" /> URL da API móvel
                  </span>
                  <Input
                    type="url"
                    value={mobileApiUrl}
                    onChange={event => setMobileApiUrl(event.target.value)}
                    placeholder="https://chat.seudominio.com/api/trpc"
                    autoComplete="url"
                    className="h-9 border-cyan-200/10 bg-[#0e2239]/70 text-[12px]"
                  />
                  <span className="block text-[10.5px] leading-relaxed text-muted-foreground">
                    Deve terminar em /api/trpc. Celulares já conectados
                    sincronizam ao abrir o app; uma instalação sem endereço
                    inicial ainda precisa ser configurada uma vez.
                  </span>
                </label>

                <div className="space-y-3">
                  <label className="block space-y-1.5">
                    <span className="flex items-center gap-2 text-[11px] font-medium text-cyan-100">
                      <KeyRound className="h-3.5 w-3.5" /> URL-base do gateway
                      SMS
                    </span>
                    <Input
                      type="url"
                      value={smsGatewayUrl}
                      onChange={event => setSmsGatewayUrl(event.target.value)}
                      placeholder="https://sms.seudominio.com"
                      autoComplete="url"
                      className="h-9 border-cyan-200/10 bg-[#0e2239]/70 text-[12px]"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-[11px] font-medium text-cyan-100">
                      Mensagem do código de login
                    </span>
                    <textarea
                      value={smsMessageTemplate}
                      onChange={event => setSmsMessageTemplate(event.target.value)}
                      maxLength={320}
                      rows={3}
                      placeholder="Seu código Chatinova é {{code}}. Ele expira em 5 minutos."
                      className="w-full resize-y rounded-md border border-cyan-200/10 bg-[#0e2239]/70 px-3 py-2 text-[12px] text-white outline-none transition focus:border-cyan-200/30"
                    />
                    <span className="block text-[10.5px] leading-relaxed text-muted-foreground">
                      Use <code className="text-cyan-100">{"{{code}}"}</code> no ponto onde o código de 6 dígitos deve aparecer. Limite de 320 caracteres; a mensagem é aplicada ao SMS real de login.
                    </span>
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-[11px] font-medium text-cyan-100">
                      API key do gateway
                    </span>
                    <Input
                      type="password"
                      value={smsApiKey}
                      onChange={event => setSmsApiKey(event.target.value)}
                      placeholder={
                        settingsQuery.data?.smsApiKeyConfigured
                          ? "Chave configurada; deixe em branco para manter"
                          : "Informe a API key"
                      }
                      autoComplete="new-password"
                      disabled={!settingsQuery.data?.secretStorageReady}
                      className="h-9 border-cyan-200/10 bg-[#0e2239]/70 text-[12px]"
                    />
                    <span className="block text-[10.5px] leading-relaxed text-muted-foreground">
                      {settingsQuery.data?.smsApiKeyConfigured
                        ? `Chave ativa (${settingsQuery.data.smsApiKeySource === "admin" ? "salva no servidor" : "variável de ambiente"}); o valor nunca é exibido novamente.`
                        : "Nenhuma chave SMS configurada."}{" "}
                      A chave digitada é cifrada no servidor e não volta ao
                      navegador.
                    </span>
                    {!settingsQuery.data?.secretStorageReady ? (
                      <span className="block text-[10.5px] text-amber-100">
                        Armazenamento seguro indisponível: configure
                        ADMIN_SETTINGS_ENCRYPTION_KEY ou um segredo estável do
                        servidor.
                      </span>
                    ) : null}
                  </label>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      onClick={saveSettings}
                      disabled={
                        updateSettings.isPending || settingsQuery.isLoading
                      }
                      className="h-9 bg-cyan-400/15 text-[11.5px] text-cyan-50 hover:bg-cyan-400/25"
                    >
                      {updateSettings.isPending ? (
                        <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                      ) : null}
                      Salvar configurações
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() =>
                        updateSettings.mutate({
                          mobileApiUrl: mobileApiUrl.trim(),
                          useEnvironmentSms: true,
                        })
                      }
                      disabled={updateSettings.isPending}
                      className="h-9 border-cyan-200/15 text-[11.5px] text-cyan-100"
                    >
                      Voltar gateway ao .env
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </section>

          <section id="updates" className="glass scroll-mt-24 rounded-2xl p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[13.5px] font-semibold">Atualizações seguras</h2>
                <p className="mt-1 text-[11px] text-muted-foreground">Servidor, banco e WebView usam o mesmo servidor. Isto não atualiza nem promete um APK nativo.</p>
              </div>
              <Button variant="outline" className="h-8 text-[11px]" onClick={() => void verifyUpdates()} disabled={updateStatus.isFetching || updateHistory.isFetching || healthQuery.isFetching}>
                {updateStatus.isFetching || updateHistory.isFetching || healthQuery.isFetching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {updateStatus.isFetching || updateHistory.isFetching || healthQuery.isFetching ? "Verificando…" : "Verificar agora"}
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-white/5 p-3"><span className="text-[10px] text-muted-foreground">Versão atual</span><p className="mt-1 font-mono text-[12px]">{updateStatus.data?.currentVersion ?? "—"}</p></div>
              <div className="rounded-xl border border-cyan-200/10 bg-cyan-300/[0.04] p-3"><span className="text-[10px] text-cyan-100/70">Última atualização publicada</span><p className="mt-1 font-mono text-[12px]">{updateStatus.data?.latestPublishedVersion ?? "—"}</p></div>
              <div className="rounded-xl border border-white/5 p-3"><span className="text-[10px] text-muted-foreground">Último banco aplicado</span><p className="mt-1 font-mono text-[12px]">{updateStatus.data?.migration ? `#${updateStatus.data.migration.id}` : "Não localizado"}</p><span className="text-[9px] text-muted-foreground">{updateStatus.data?.migration?.appliedAt ? new Date(updateStatus.data.migration.appliedAt).toLocaleString("pt-BR") : "Tabela de migrations indisponível"}</span></div>
              <div className="rounded-xl border border-white/5 p-3"><span className="text-[10px] text-muted-foreground">Status</span><p className="mt-1 font-mono text-[12px]">{updateStatus.data?.activeJob?.status ?? "idle"}</p></div>
              <div className="rounded-xl border border-amber-200/10 bg-amber-300/[0.04] p-3"><span className="text-[10px] text-amber-100">Agente local</span><p className="mt-1 text-[11px]">{updateStatus.data?.agentConfigured ? "configurado no servidor" : "precisa estar ativo no host"}</p></div>
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-[140px_1fr_auto]">
              <select value={updateType} onChange={event => setUpdateType(event.target.value as typeof updateType)} className="h-9 rounded-md border border-cyan-200/10 bg-[#0e2239] px-2 text-[11px]"><option value="database">Banco</option><option value="web">Web/WebView</option><option value="full">Completa</option></select>
              <Input value={updateVersion} onChange={event => setUpdateVersion(event.target.value)} placeholder="v1.2.3 ou main" className="h-9 text-[11px]" />
              <Button disabled={requestUpdate.isPending || Boolean(updateStatus.data?.activeJob)} onClick={() => requestUpdate.mutate({ type: updateType, requestedVersion: updateVersion.trim() })} className="h-9 text-[11px]">{requestUpdate.isPending ? "Registrando…" : "Solicitar atualização"}</Button>
            </div>
            {activeUpdate ? <div className={cn("mt-3 rounded-xl border p-3", activeUpdate.status === "failed" ? "border-rose-300/20 bg-rose-300/5" : activeUpdate.status === "succeeded" ? "border-emerald-300/20 bg-emerald-300/5" : "border-cyan-300/15 bg-cyan-300/5")}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                <span className="font-medium text-cyan-50">{activeUpdate.status === "failed" ? "Atualização falhou" : activeUpdate.status === "succeeded" ? "Atualização concluída" : activeUpdate.status === "queued" ? "Aguardando o agente local" : "Atualização em andamento"}</span>
                <span className="font-mono text-cyan-100">{activeUpdateProgress}%</span>
              </div>
              <Progress value={activeUpdateProgress} className="mt-2 h-2" />
              <p className="mt-2 text-[10.5px] text-muted-foreground">{activeUpdateSummary}</p>
              {activeUpdate.status === "queued" ? <p className="mt-1 text-[10px] text-amber-100">O agente precisa estar ativo no host Windows/Linux para iniciar.</p> : null}
              {activeUpdate.status === "failed" && activeUpdate.logs ? <details className="mt-2"><summary className="cursor-pointer text-rose-200/80">Ver motivo da falha</summary><pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap text-[9px] text-rose-100">{activeUpdate.logs}</pre></details> : null}
            </div> : null}
            <div className="mt-4 space-y-2"><p className="text-[11px] font-medium">Histórico</p>{(updateHistory.data ?? []).map(job => <div key={job.id} className="rounded-lg border border-white/5 p-2 text-[10.5px]"><div className="flex flex-wrap justify-between gap-2"><span className="font-mono">{job.requestedVersion} · {job.type}</span><span className="text-cyan-100">{job.status}</span></div><p className="mt-1 text-muted-foreground">{job.summary ?? "Sem resumo"}</p>{job.logs ? <details className="mt-1"><summary className="cursor-pointer text-cyan-200/70">Logs resumidos</summary><pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap text-[9px] text-slate-300">{job.logs}</pre></details> : null}</div>)}{!updateHistory.data?.length ? <p className="text-[10.5px] text-muted-foreground">Nenhuma solicitação registrada.</p> : null}</div>
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <div className="glass rounded-2xl p-4 lg:col-span-2">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-[13.5px] font-semibold">Desempenho e alertas operacionais</h2>
                  <p className="mt-1 text-[11px] text-muted-foreground">Dados reais do banco, Redis, filesystem e histórico de operações. Valores indisponíveis não são estimados.</p>
                </div>
                <span className="text-[10px] text-muted-foreground">{performance.data?.checkedAt ? new Date(performance.data.checkedAt).toLocaleTimeString("pt-BR") : "—"}</span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                {[
                  ["Usuários online", performance.data?.usersOnline ?? "—"],
                  ["Mensagens/min", performance.data?.messagesPerMinute ?? "—"],
                  ["Erros", performance.data ? `${performance.data.errors.ratePercent.toFixed(1)}%` : "—"],
                  ["Banco", performance.data?.databaseBytes != null ? `${(performance.data.databaseBytes / 1048576).toFixed(1)} MB` : "indisponível"],
                  ["Redis", performance.data?.redis.state ?? "—"],
                ].map(([label, value]) => <div key={label} className="rounded-lg border border-white/5 p-2"><span className="text-[10px] text-muted-foreground">{label}</span><p className="mt-1 text-[12px] font-medium">{value}</p></div>)}
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-white/5 p-2 text-[10.5px]">Storage: {performance.data?.storage.usedPercent != null ? `${performance.data.storage.usedPercent.toFixed(1)}% usado` : "indisponível"}</div>
                <div className="rounded-lg border border-white/5 p-2 text-[10.5px]">Resposta média: {performance.data?.averageResponseTimeMs != null ? `${performance.data.averageResponseTimeMs} ms` : "indisponível"}</div>
                <div className="rounded-lg border border-white/5 p-2 text-[10.5px]">Filas: {performance.data?.queues.message ?? "—"}</div>
                <div className="rounded-lg border border-white/5 p-2 text-[10.5px]">WebSocket: {performance.data?.websocket.message ?? "—"}</div>
              </div>
              <div className="mt-3 space-y-1.5">{(performance.data?.alerts ?? []).map(alert => <div key={alert.id} className={cn("rounded-lg border p-2 text-[10.5px]", alert.severity === "critical" ? "border-rose-300/20 bg-rose-300/5 text-rose-100" : alert.severity === "warning" ? "border-amber-300/20 bg-amber-300/5 text-amber-100" : "border-cyan-300/15 bg-cyan-300/5 text-cyan-100")}><b>{alert.title}:</b> {alert.message}</div>)}</div>
            </div>
            <div className="glass rounded-2xl p-4">
              <div className="mb-3 flex items-center gap-2">
                <Activity className="h-4 w-4 text-cyan-200" />
                <h2 className="text-[13.5px] font-semibold">
                  Diagnósticos dos serviços
                </h2>
              </div>
              <p className="mb-3 text-[11px] text-muted-foreground">
                O teste da URL é iniciado no navegador. CORS pode tornar o
                resultado inconclusivo para clientes móveis.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  onClick={() => void testMobileApi()}
                  disabled={!mobileApiUrl.trim()}
                  className="h-8 text-[11px]"
                >
                  <Smartphone className="mr-1.5 h-3.5 w-3.5" />
                  Testar URL do app
                </Button>
                <Button
                  variant="outline"
                  onClick={() => testStorage.mutate()}
                  disabled={testStorage.isPending}
                  className="h-8 text-[11px]"
                >
                  {testStorage.isPending
                    ? "Testando storage…"
                    : "Testar storage privado"}
                </Button>
              </div>
              {healthResult ? (
                <p
                  role="status"
                  className="mt-2 rounded-lg bg-white/[0.03] p-2 text-[11px] text-slate-200"
                >
                  {healthResult}
                </p>
              ) : null}
              <div className="mt-4 border-t border-white/8 pt-3">
                <p className="mb-2 text-[11px] text-muted-foreground">
                  Teste SMS envia uma mensagem real; use somente um telefone
                  controlado por você.
                </p>
                <div className="flex gap-2">
                  <Input
                    value={smsTestPhone}
                    onChange={event => setSmsTestPhone(event.target.value)}
                    placeholder="+5511999999999"
                    className="h-8 max-w-xs text-[11px]"
                  />
                  <Button
                    onClick={sendSmsTest}
                    disabled={testSms.isPending}
                    className="h-8 text-[11px]"
                  >
                    {testSms.isPending ? "Enviando…" : "Enviar teste SMS"}
                  </Button>
                </div>
              </div>
            </div>
            <div className="glass rounded-2xl p-4">
              <h2 className="text-[13.5px] font-semibold">
                Falhas por plataforma · últimos 7 dias
              </h2>
              <p className="mb-3 text-[11px] text-muted-foreground">
                Contadores agregados; sem conteúdo, telefone, IP ou
                identificadores pessoais.
              </p>
              <div className="space-y-2">
                {Array.from(
                  new Set(
                    (operationMetrics.data ?? []).map(row => row.operation)
                  )
                ).map(operation => {
                  const rows = (operationMetrics.data ?? []).filter(
                    row => row.operation === operation
                  );
                  return (
                    <div
                      key={operation}
                      className="rounded-lg border border-white/5 p-2"
                    >
                      <p className="mb-1 text-[11px] font-medium">
                        {operation}
                      </p>
                      <div className="grid grid-cols-3 gap-2 text-[10px] text-muted-foreground">
                        {(["web", "mobile", "unknown"] as const).map(
                          platform => {
                            const subset = rows.filter(
                              row => row.platform === platform
                            );
                            return (
                              <span key={platform}>
                                {platform}:{" "}
                                <b className="text-rose-200">
                                  {subset
                                    .filter(row => row.outcome !== "success")
                                    .reduce(
                                      (sum, row) => sum + row.count,
                                      0
                                    )}{" "}
                                  falhas
                                </b>{" "}
                                /{" "}
                                {subset.reduce(
                                  (sum, row) => sum + row.count,
                                  0
                                )}{" "}
                                total
                              </span>
                            );
                          }
                        )}
                      </div>
                    </div>
                  );
                })}
                {!operationMetrics.data?.length ? (
                  <p className="py-4 text-center text-[11px] text-muted-foreground">
                    Sem métricas registradas na janela.
                  </p>
                ) : null}
              </div>
            </div>
          </section>

          <section className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
            <div className="glass rounded-2xl p-4">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-[13.5px] font-semibold">
                    Mensagens por dia
                  </h2>
                  <p className="text-[11px] text-muted-foreground">
                    Últimos 7 dias em todo o workspace
                  </p>
                </div>
                <span className="rounded-full border border-cyan-200/15 px-2 py-0.5 font-mono text-[10px] text-cyan-200/70">
                  7d
                </span>
              </div>
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chartData}
                    margin={{ top: 8, right: 8, bottom: 0, left: -18 }}
                  >
                    <defs>
                      <linearGradient id="messages" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="0%"
                          stopColor="#4CC9F0"
                          stopOpacity={0.45}
                        />
                        <stop
                          offset="100%"
                          stopColor="#4CC9F0"
                          stopOpacity={0}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(124,184,232,0.08)"
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: "#8FA3BC", fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: "#8FA3BC", fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        background: "#0c2038",
                        border: "1px solid rgba(124,184,232,0.18)",
                        borderRadius: 12,
                        fontSize: 11,
                      }}
                      labelStyle={{ color: "#8FA3BC" }}
                    />
                    <Area
                      type="monotone"
                      dataKey="mensagens"
                      stroke="#4CC9F0"
                      strokeWidth={2}
                      fill="url(#messages)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="glass rounded-2xl p-4">
              <h2 className="text-[13.5px] font-semibold">
                Conversas mais ativas
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Volume total de mensagens
              </p>
              <ul className="mt-3 space-y-2.5">
                {(m?.topConversations ?? []).map(item => {
                  const max = m?.topConversations[0]?.messages || 1;
                  return (
                    <li key={item.id}>
                      <div className="flex items-center justify-between text-[11.5px]">
                        <span className="truncate pr-2">{item.title}</span>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {item.messages}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/5">
                        <div
                          className="h-full rounded-full bg-cyan-400/70"
                          style={{
                            width: `${Math.max(6, (item.messages / max) * 100)}%`,
                          }}
                        />
                      </div>
                    </li>
                  );
                })}
                {(m?.topConversations ?? []).length === 0 ? (
                  <li className="py-6 text-center text-[12px] text-muted-foreground">
                    Sem mensagens ainda.
                  </li>
                ) : null}
              </ul>
            </div>
          </section>

          <section id="reports" className="glass scroll-mt-24 rounded-2xl p-4">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-[13.5px] font-semibold">Denúncias</h2>
                <p className="text-[11px] text-muted-foreground">
                  Acesso restrito a administradores · revise os relatos
                  recebidos
                </p>
              </div>
              <span className="font-mono text-[10px] text-muted-foreground">{reportsQuery.data?.length ?? 0} {reportView === "snoozed" ? "em espera" : "na fila"}</span>
            </div>
            <div className="mb-3 flex flex-wrap gap-2">
              {([['active', 'Fila ativa'], ['snoozed', 'Em espera'], ['all', 'Todas']] as const).map(([value, label]) => (
                <Button key={value} size="sm" variant={reportView === value ? "default" : "outline"} onClick={() => setReportView(value)} className="h-7 text-[10px]">{label}</Button>
              ))}
            </div>
            <div className="space-y-2">
              {(reportsQuery.data ?? []).map(report => (
                <AdminReportCard
                  key={report.id}
                  report={report}
                  onStatus={(reportId, status) =>
                    setReportStatus.mutate({ reportId, status })
                  }
                  onRefresh={() => void reportsQuery.refetch()}
                />
              ))}
              {(reportsQuery.data ?? []).length === 0 ? (
                <p className="py-5 text-center text-[12px] text-muted-foreground">
                  Nenhuma denúncia recebida.
                </p>
              ) : null}
            </div>
          </section>

          <section id="users" className="glass scroll-mt-24 rounded-2xl">
            <div className="flex flex-col gap-3 border-b border-white/8 p-4 sm:flex-row sm:items-center">
              <div className="flex-1">
                <h2 className="text-[13.5px] font-semibold">Usuários</h2>
                <p className="text-[11px] text-muted-foreground">
                  Promova administradores ou volte ao papel de membro
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  placeholder="Buscar nome, telefone, ID ou usuário"
                  className="h-9 border-cyan-200/10 bg-[#0e2239]/70 pl-9 text-[12.5px]"
                />
              </div>
              <Button
                onClick={() => seedDemo.mutate()}
                disabled={seedDemo.isPending}
                variant="outline"
                className="h-9 border-cyan-200/15 bg-cyan-400/5 text-[11.5px] text-cyan-100 hover:bg-cyan-400/10"
              >
                {seedDemo.isPending ? (
                  <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="mr-2 h-3.5 w-3.5" />
                )}
                Dados de demonstração
              </Button>
            </div>
            <div className="chat-scroll overflow-x-auto">
              <table className="w-full min-w-[640px] text-left">
                <thead>
                  <tr className="border-b border-white/5 text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-4 py-2 font-medium">Usuário</th>
                    <th className="px-4 py-2 font-medium">Telefone</th>
                    <th className="px-4 py-2 font-medium">Último acesso</th>
                    <th className="px-4 py-2 font-medium">Papel</th>
                    <th className="px-4 py-2 font-medium text-right">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map(item => (
                    <tr
                      key={item.id}
                      className="border-b border-white/[0.04] text-[12px] last:border-0"
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <ChatAvatar
                            name={item.name ?? item.username}
                            size="sm"
                            online={item.online}
                          />
                          <div className="min-w-0">
                            <p className="truncate font-medium">
                              {item.name ?? item.username}
                            </p>
                            <p className="font-mono text-[10px] text-muted-foreground">
                              @{item.username}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-muted-foreground">
                        {item.phoneVerifiedAt
                          ? maskPhone(item.phone)
                          : "Não verificado"}
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">
                        {item.lastSeenAt
                          ? new Date(item.lastSeenAt).toLocaleString("pt-BR", {
                              day: "2-digit",
                              month: "2-digit",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "nunca"}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[10px]",
                            item.role === "admin"
                              ? "border-cyan-300/40 bg-cyan-400/10 text-cyan-100"
                              : "border-white/10 bg-white/[0.03] text-muted-foreground"
                          )}
                        >
                          {item.role === "admin" ? "admin" : "membro"}
                        </span>
                        {item.suspendedUntil &&
                        new Date(item.suspendedUntil).getTime() > Date.now() ? (
                          <span className="ml-2 text-[10px] text-rose-200">
                            suspenso
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex flex-wrap justify-end gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setSelectedUserId(
                                selectedUserId === item.id ? null : item.id
                              )
                            }
                            className="h-7 px-2 text-[10px]"
                          >
                            Sessões
                          </Button>
                          {item.role !== "admin" ? (
                            item.suspendedUntil ? (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setSuspension.mutate({
                                    userId: item.id,
                                    hours: null,
                                    permanent: false,
                                    reason: window.prompt("Motivo da reativação (obrigatório):")?.trim() || "",
                                  })
                                }
                                className="h-7 px-2 text-[10px]"
                              >
                                Reativar
                              </Button>
                            ) : (
                              <>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Suspender ${item.name ?? item.username} por 24 horas? As sessões serão encerradas.`
                                    )
                                  )
                                    setSuspension.mutate({
                                      userId: item.id,
                                      hours: 24,
                                      permanent: false,
                                      reason: window.prompt("Motivo da suspensão (obrigatório):")?.trim() || "",
                                    });
                                }}
                                className="h-7 px-2 text-[10px] text-rose-200"
                              >
                              Suspender
                              </Button>
                            <Button size="sm" variant="outline" onClick={() => { const reason = window.prompt("Motivo da suspensão permanente (obrigatório):")?.trim() || ""; if (!reason) return; if (window.confirm("Suspender permanentemente e encerrar todas as sessões?")) setSuspension.mutate({ userId: item.id, hours: null, permanent: true, reason }); }} className="h-7 px-2 text-[10px] text-rose-200">Permanente</Button>
                              </>
                            )
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setRole.mutate({
                                userId: item.id,
                                role: item.role === "admin" ? "user" : "admin",
                              })
                            }
                            disabled={item.id === user.id}
                            className="h-7 px-2 text-[10.5px] text-cyan-200 hover:text-cyan-100"
                          >
                            {item.role === "admin" ? (
                              <ShieldOff className="mr-1 h-3 w-3" />
                            ) : (
                              <Shield className="mr-1 h-3 w-3" />
                            )}
                            {item.role === "admin"
                              ? "Tornar membro"
                              : "Tornar admin"}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {selectedUserId ? (
                <div className="m-3 rounded-xl border border-cyan-200/10 bg-white/[0.02] p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-medium">
                        Sessões ativas da conta #{selectedUserId}
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        O painel não exibe tokens, hashes, IPs ou informações de
                        dispositivo.
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={
                        revokeUserSessions.isPending ||
                        !userSessions.data?.length
                      }
                      onClick={() => {
                        if (
                          window.confirm(
                            "Encerrar todas as sessões desta conta?"
                          )
                        )
                          revokeUserSessions.mutate({ userId: selectedUserId });
                      }}
                      className="h-7 text-[10px]"
                    >
                      Revogar todas
                    </Button>
                  </div>
                  <div className="space-y-1">
                    {(userSessions.data ?? []).map(session => (
                      <div
                        key={session.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-black/10 px-2 py-1.5 text-[10px]"
                      >
                        <span>
                          Iniciada{" "}
                          {new Date(session.createdAt).toLocaleString("pt-BR")}{" "}
                          · expira{" "}
                          {new Date(session.expiresAt).toLocaleString("pt-BR")}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            if (window.confirm("Revogar esta sessão?"))
                              revokeSession.mutate({
                                userId: selectedUserId,
                                sessionId: session.id,
                              });
                          }}
                          className="h-6 text-[10px] text-rose-200"
                        >
                          Revogar
                        </Button>
                      </div>
                    ))}
                    {!userSessions.isLoading && !userSessions.data?.length ? (
                      <p className="text-[10px] text-muted-foreground">
                        Nenhuma sessão ativa.
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {filteredUsers.length === 0 ? (
                <p className="px-4 py-8 text-center text-[12px] text-muted-foreground">
                  Nenhum usuário encontrado.
                </p>
              ) : null}
            </div>
          </section>

          <section id="channels" className="glass scroll-mt-24 rounded-2xl p-4">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-[13.5px] font-semibold">
                  Canais da empresa
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  Comunicados oficiais e alcance
                </p>
              </div>
              <span className="font-mono text-[10px] text-muted-foreground">
                {channelsQuery.data?.length ?? 0} canais
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {(channelsQuery.data ?? []).map(channel => (
                <div
                  key={channel.id}
                  className="rounded-xl border border-white/8 bg-white/[0.02] p-3"
                >
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-cyan-400/10 text-cyan-200">
                      <Radio className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-medium">
                        {channel.title ?? "Canal"}
                      </p>
                      <p className="font-mono text-[10px] text-muted-foreground">
                        {channel.members} inscritos · {channel.messageCount}{" "}
                        posts
                      </p>
                    </div>
                    <code className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[9.5px] text-cyan-200/70">
                      {channel.inviteCode}
                    </code>
                  </div>
                  {channel.description ? (
                    <p className="mt-1.5 line-clamp-2 text-[11px] text-muted-foreground">
                      {channel.description}
                    </p>
                  ) : null}
                </div>
              ))}
              {(channelsQuery.data ?? []).length === 0 ? (
                <p className="col-span-2 py-6 text-center text-[12px] text-muted-foreground">
                  Nenhum canal criado ainda. Crie um na lista de conversas.
                </p>
              ) : null}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

type AdminReport = {
  id: number;
  reporterId: number;
  targetUserId: number;
  conversationId: number | null;
  messageId: number | null;
  storyId: number | null;
  reason: string;
  details: string | null;
  status: string;
  createdAt: string | Date;
};

function AdminReportCard({
  report,
  onStatus,
  onRefresh,
}: {
  report: AdminReport;
  onStatus: (
    reportId: number,
    status: "reviewing" | "snoozed" | "resolved" | "dismissed"
  ) => void;
  onRefresh: () => void;
}) {
  const context = trpc.admin.reportContext.useQuery({ reportId: report.id });
  const moderate = trpc.admin.moderateReport.useMutation({
    onSuccess: () => {
      onRefresh();
      toast.success("Ação de moderação aplicada e registrada");
    },
    onError: error => toast.error(error.message),
  });
  const runAction = (action: "warn" | "remove_content" | "suspend") => {
    const label =
      action === "warn"
        ? "Enviar aviso"
        : action === "suspend"
          ? "Suspender por 24 horas e encerrar sessões"
          : "Remover o conteúdo denunciado";
    if (!window.confirm(`${label}? Esta ação será registrada na auditoria.`))
      return;
    moderate.mutate({
      reportId: report.id,
      action,
      ...(action === "suspend"
        ? { durationHours: 24, reason: `Denúncia #${report.id}` }
        : {}),
    });
  };
  const target = context.data?.target;
  const reporter = context.data?.reporter;
  const content = context.data?.content;
  return (
    <article className="rounded-xl border border-white/8 bg-white/[0.02] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12px] font-semibold">Denúncia #{report.id}</span>
        <span className="rounded-full border border-amber-200/15 px-2 py-0.5 text-[10px] text-amber-100">
          {report.reason}
        </span>
        <span className="ml-auto text-[10px] text-muted-foreground">
          {report.status === "snoozed" ? "Em espera" : report.status === "reviewing" ? "Em análise" : report.status === "open" ? "Aberta" : report.status === "resolved" ? "Resolvida" : "Descartada"} · {new Date(report.createdAt).toLocaleString("pt-BR")}
        </span>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">
        {reporter?.name ?? `Denunciante #${report.reporterId}`} →{" "}
        {target?.name ?? `Conta #${report.targetUserId}`} (@
        {target?.username ?? "—"})
        {report.conversationId ? ` · conversa #${report.conversationId}` : ""}
        {report.messageId ? ` · mensagem #${report.messageId}` : ""}
        {report.storyId ? ` · Story #${report.storyId}` : ""}
      </p>
      {content ? (
        <div className="mt-2 rounded-lg border border-cyan-200/10 bg-black/10 p-2">
          <p className="text-[10px] uppercase text-cyan-100/70">
            Contexto: {content.type} {content.kind ? `· ${content.kind}` : ""}
            {content.deleted ? " · já removido" : ""}
          </p>
          {content.preview ? (
            <p className="mt-1 whitespace-pre-wrap break-words text-[11px] text-slate-200">
              {content.preview}
            </p>
          ) : content.type === "story" && !content.hasMedia ? (
            <p className="mt-1 text-[10px] text-muted-foreground">
              Mídia do Story indisponível ou já removida.
            </p>
          ) : null}
          {content.hasMedia && !content.deleted ? (
            <div className="mt-2 overflow-hidden rounded-lg border border-cyan-200/10 bg-[#071322]">
              {(content.mediaMime?.startsWith("image/") || content.kind === "image") ? (
                <img src={`/api/admin/reports/${report.id}/media`} alt={`Mídia denunciada na denúncia ${report.id}`} className="max-h-80 w-full object-contain" loading="lazy" />
              ) : content.mediaMime?.startsWith("video/") || content.kind === "video" ? (
                <video src={`/api/admin/reports/${report.id}/media`} controls preload="metadata" className="max-h-80 w-full bg-black object-contain" />
              ) : content.mediaMime?.startsWith("audio/") || content.kind === "audio" ? (
                <audio src={`/api/admin/reports/${report.id}/media`} controls preload="metadata" className="w-full" />
              ) : (
                <a href={`/api/admin/reports/${report.id}/media`} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-3 px-3 py-3 text-[11px] text-cyan-100 hover:bg-cyan-300/10">
                  <span className="truncate">Abrir arquivo denunciado{content.mediaName ? ` · ${content.mediaName}` : ""}</span>
                  <span className="shrink-0 rounded-full border border-cyan-200/20 px-2 py-1 text-[10px]">Abrir</span>
                </a>
              )}
            </div>
          ) : null}
        </div>
      ) : context.isLoading ? (
        <p className="mt-2 text-[10px] text-muted-foreground">
          Carregando contexto…
        </p>
      ) : null}
      {report.details ? (
        <p className="mt-2 whitespace-pre-wrap text-[12px] text-slate-200">
          Relato: {report.details}
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => onStatus(report.id, "reviewing")}
          className="h-7 text-[10px]"
        >
          Em análise
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => onStatus(report.id, "snoozed")}
          className="h-7 text-[10px] text-amber-100"
        >
          Em espera
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={moderate.isPending}
          onClick={() => runAction("warn")}
          className="h-7 text-[10px]"
        >
          Avisar usuário
        </Button>
        {report.messageId || report.storyId ? (
          <Button
            size="sm"
            variant="outline"
            disabled={moderate.isPending || Boolean(content?.deleted)}
            onClick={() => runAction("remove_content")}
            className="h-7 text-[10px] text-rose-200"
          >
            Remover conteúdo
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="outline"
          disabled={moderate.isPending}
          onClick={() => runAction("suspend")}
          className="h-7 text-[10px] text-rose-200"
        >
          Suspender 24h
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onStatus(report.id, "dismissed")}
          className="h-7 text-[10px]"
        >
          Descartar
        </Button>
      </div>
    </article>
  );
}

function MetricCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value?: number;
  hint: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="glass rounded-2xl p-4">
      <div className="flex items-center justify-between text-muted-foreground">
        <span className="text-[10.5px] uppercase tracking-wider">{label}</span>
        <span className="text-cyan-300/70">{icon}</span>
      </div>
      <p className="mt-2 font-mono text-[26px] leading-none text-cyan-50">
        {value ?? "—"}
      </p>
      <p className="mt-1.5 text-[10.5px] text-muted-foreground">{hint}</p>
    </div>
  );
}

function HealthCard({
  name,
  state,
  message,
  latencyMs,
}: {
  name: string;
  state: "online" | "offline" | "unavailable";
  message: string;
  latencyMs: number | null;
}) {
  const label = state === "online" ? "Online" : state === "offline" ? "Offline" : "Indisponível";
  const tone = state === "online" ? "border-emerald-300/20 bg-emerald-400/5 text-emerald-100" : state === "offline" ? "border-rose-300/20 bg-rose-400/5 text-rose-100" : "border-amber-300/20 bg-amber-400/5 text-amber-100";
  return <div className={`rounded-xl border p-3 ${tone}`}><div className="flex items-center justify-between gap-2"><span className="text-[11px] font-medium capitalize">{name.replace(/([A-Z])/g, " $1")}</span><span className="text-[10px] font-semibold uppercase">{label}</span></div><p className="mt-1 text-[10px] opacity-80">{message}{latencyMs !== null ? ` · ${latencyMs} ms` : ""}</p></div>;
}

function maskPhone(phone?: string | null) {
  if (!phone) return "—";
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "••••";
  return `${"•".repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}
