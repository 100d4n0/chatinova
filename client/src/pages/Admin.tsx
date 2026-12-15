import { BrandMark, ChatAvatar } from "@/components/chat/ChatAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/_core/hooks/useAuth";
import Login from "@/pages/Login";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import {
  ArrowLeft,
  Globe,
  KeyRound,
  Loader2,
  Radio,
  Search,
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

  const metrics = trpc.admin.metrics.useQuery(undefined, {
    enabled: Boolean(user?.role === "admin"),
    refetchInterval: 15000,
  });
  const usersQuery = trpc.admin.users.useQuery(undefined, {
    enabled: Boolean(user?.role === "admin"),
  });
  const channelsQuery = trpc.admin.channels.useQuery(undefined, {
    enabled: Boolean(user?.role === "admin"),
  });
  const reportsQuery = trpc.admin.reports.useQuery(undefined, {
    enabled: Boolean(user?.role === "admin"),
    refetchInterval: 15000,
  });
  const settingsQuery = trpc.admin.settings.useQuery(undefined, {
    enabled: Boolean(user?.role === "admin"),
  });
  const [mobileApiUrl, setMobileApiUrl] = useState("");
  const [smsGatewayUrl, setSmsGatewayUrl] = useState("");
  const [smsApiKey, setSmsApiKey] = useState("");
  useEffect(() => {
    if (!settingsQuery.data) return;
    setMobileApiUrl(settingsQuery.data.mobileApiUrl);
    setSmsGatewayUrl(settingsQuery.data.smsGatewayUrl);
  }, [settingsQuery.data]);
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
    } = { mobileApiUrl: mobileApiUrl.trim() };
    const gatewayChanged = smsGatewayUrl.trim() !== (current?.smsGatewayUrl ?? "");
    if (gatewayChanged || smsApiKey.trim()) {
      payload.smsGatewayUrl = smsGatewayUrl.trim();
      if (smsApiKey.trim()) payload.smsApiKey = smsApiKey.trim();
    }
    updateSettings.mutate(payload);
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

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-cyan-200/10 bg-[#071322]/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
          <BrandMark className="h-8 w-8" />
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-semibold tracking-tight">
              Painel da empresa
            </p>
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

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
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
        </section>

        <section className="glass rounded-2xl p-4 sm:p-5">
          <div className="mb-4">
            <h2 className="text-[13.5px] font-semibold">Configuração do aplicativo e SMS</h2>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Defina a URL global usada por celulares e o gateway que envia os códigos de login.
            </p>
          </div>
          {settingsQuery.isLoading ? (
            <div className="flex items-center gap-2 py-5 text-[12px] text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando configuração...
            </div>
          ) : settingsQuery.isError ? (
            <p className="rounded-xl border border-red-300/15 bg-red-400/5 p-3 text-[12px] text-red-100">
              Não foi possível carregar as configurações. Confira se a migration de configurações foi aplicada.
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
                  Deve terminar em /api/trpc. Celulares já conectados sincronizam ao abrir o app; uma instalação sem endereço inicial ainda precisa ser configurada uma vez.
                </span>
              </label>

              <div className="space-y-3">
                <label className="block space-y-1.5">
                  <span className="flex items-center gap-2 text-[11px] font-medium text-cyan-100">
                    <KeyRound className="h-3.5 w-3.5" /> URL-base do gateway SMS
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
                  <span className="text-[11px] font-medium text-cyan-100">API key do gateway</span>
                  <Input
                    type="password"
                    value={smsApiKey}
                    onChange={event => setSmsApiKey(event.target.value)}
                    placeholder={settingsQuery.data?.smsApiKeyConfigured ? "Chave configurada; deixe em branco para manter" : "Informe a API key"}
                    autoComplete="new-password"
                    disabled={!settingsQuery.data?.secretStorageReady}
                    className="h-9 border-cyan-200/10 bg-[#0e2239]/70 text-[12px]"
                  />
                  <span className="block text-[10.5px] leading-relaxed text-muted-foreground">
                    {settingsQuery.data?.smsApiKeyConfigured
                      ? `Chave ativa (${settingsQuery.data.smsApiKeySource === "admin" ? "salva no servidor" : "variável de ambiente"}); o valor nunca é exibido novamente.`
                      : "Nenhuma chave SMS configurada."}{" "}
                    A chave digitada é cifrada no servidor e não volta ao navegador.
                  </span>
                  {!settingsQuery.data?.secretStorageReady ? (
                    <span className="block text-[10.5px] text-amber-100">
                      Armazenamento seguro indisponível: configure ADMIN_SETTINGS_ENCRYPTION_KEY ou um segredo estável do servidor.
                    </span>
                  ) : null}
                </label>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    onClick={saveSettings}
                    disabled={updateSettings.isPending || settingsQuery.isLoading}
                    className="h-9 bg-cyan-400/15 text-[11.5px] text-cyan-50 hover:bg-cyan-400/25"
                  >
                    {updateSettings.isPending ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : null}
                    Salvar configurações
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => updateSettings.mutate({ mobileApiUrl: mobileApiUrl.trim(), useEnvironmentSms: true })}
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
                      <stop offset="100%" stopColor="#4CC9F0" stopOpacity={0} />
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

        <section className="glass rounded-2xl p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-[13.5px] font-semibold">Denúncias</h2>
              <p className="text-[11px] text-muted-foreground">Acesso restrito a administradores · revise os relatos recebidos</p>
            </div>
            <span className="font-mono text-[10px] text-muted-foreground">{reportsQuery.data?.length ?? 0} recentes</span>
          </div>
          <div className="space-y-2">
            {(reportsQuery.data ?? []).map(report => (
              <article key={report.id} className="rounded-xl border border-white/8 bg-white/[0.02] p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12px] font-semibold">Denúncia #{report.id}</span>
                  <span className="rounded-full border border-amber-200/15 px-2 py-0.5 text-[10px] text-amber-100">{report.reason}</span>
                  <span className="ml-auto text-[10px] text-muted-foreground">{report.status} · {new Date(report.createdAt).toLocaleString("pt-BR")}</span>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">Pessoa denunciante #{report.reporterId} · conta denunciada #{report.targetUserId}{report.conversationId ? ` · conversa #${report.conversationId}` : ""}{report.messageId ? ` · mensagem #${report.messageId}` : ""}</p>
                {report.details ? <p className="mt-2 whitespace-pre-wrap text-[12px] text-slate-200">{report.details}</p> : null}
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => setReportStatus.mutate({ reportId: report.id, status: "reviewing" })} className="h-7 text-[10px]">Em análise</Button>
                  <Button size="sm" variant="outline" onClick={() => setReportStatus.mutate({ reportId: report.id, status: "resolved" })} className="h-7 text-[10px]">Resolver</Button>
                  <Button size="sm" variant="ghost" onClick={() => setReportStatus.mutate({ reportId: report.id, status: "dismissed" })} className="h-7 text-[10px]">Descartar</Button>
                </div>
              </article>
            ))}
            {(reportsQuery.data ?? []).length === 0 ? <p className="py-5 text-center text-[12px] text-muted-foreground">Nenhuma denúncia recebida.</p> : null}
          </div>
        </section>

        <section className="glass rounded-2xl">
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
                placeholder="Buscar usuário ou telefone"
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
                    </td>
                    <td className="px-4 py-2.5 text-right">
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredUsers.length === 0 ? (
              <p className="px-4 py-8 text-center text-[12px] text-muted-foreground">
                Nenhum usuário encontrado.
              </p>
            ) : null}
          </div>
        </section>

        <section className="glass rounded-2xl p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-[13.5px] font-semibold">Canais da empresa</h2>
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
                      {channel.members} inscritos · {channel.messageCount} posts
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
      </main>
    </div>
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

function maskPhone(phone?: string | null) {
  if (!phone) return "—";
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "••••";
  return `${"•".repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}
