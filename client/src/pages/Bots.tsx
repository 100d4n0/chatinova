import { useEffect, useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { Bot, Clock3, ShieldAlert, Workflow } from "lucide-react";

 type BotAccount = { id: number; name: string; username: string | null; enabled: boolean; groupPrivacy: boolean; tokenPrefix: string };
 type Schedule = { timezone: string; days: number[]; startTime: string; endTime: string; awayText: string | null; enabled: boolean } | null;
 type Policy = { id: number; conversationId: number | null; antiLink: boolean; maxMessages: number; windowSeconds: number; bannedWords: string[]; autoBan: boolean; enabled: boolean };

async function api(path: string, init?: RequestInit) {
  const response = await fetch(`/api/v1${path}`, { credentials: "include", headers: { "content-type": "application/json", ...(init?.headers ?? {}) }, ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? "Não foi possível concluir a operação");
  return data;
}

export default function Bots() {
  const [bots, setBots] = useState<BotAccount[]>([]);
  const [selected, setSelected] = useState<BotAccount | null>(null);
  const [schedule, setSchedule] = useState<Schedule>(null);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [commands, setCommands] = useState<Array<{ command: string; description: string; responseText: string | null }>>([]);
  const [flows, setFlows] = useState<Array<{ name: string; triggerType: string; triggerText: string | null; steps: unknown[] }>>([]);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [command, setCommand] = useState("");
  const [commandResponse, setCommandResponse] = useState("");
  const [awayText, setAwayText] = useState("");
  const [antiLink, setAntiLink] = useState(false);
  const [autoBan, setAutoBan] = useState(false);
  const [bannedWords, setBannedWords] = useState("");
  const [maxMessages, setMaxMessages] = useState(8);
  const [busy, setBusy] = useState(false);

  async function loadBots() {
    const result = await api("/bots");
    setBots(result.bots ?? []);
    if (!selected && result.bots?.[0]) setSelected(result.bots[0]);
  }
  async function loadBotData(bot: BotAccount) {
    const [scheduleResult, policyResult, commandResult, flowResult] = await Promise.all([
      api(`/bots/${bot.id}/schedule`), api(`/bots/${bot.id}/moderation`), api(`/bots/${bot.id}/commands`), api(`/bots/${bot.id}/flows`),
    ]);
    setSchedule(scheduleResult.schedule);
    setPolicies(policyResult.policies ?? []);
    setCommands(commandResult.commands ?? []);
    setFlows(flowResult.flows ?? []);
    setAwayText(scheduleResult.schedule?.awayText ?? "");
    const policy = policyResult.policies?.find((item: Policy) => item.conversationId === null);
    if (policy) { setAntiLink(policy.antiLink); setAutoBan(policy.autoBan); setBannedWords(policy.bannedWords.join(", ")); setMaxMessages(policy.maxMessages); }
  }
  useEffect(() => { void loadBots().catch(error => toast.error(error.message)); }, []);
  useEffect(() => { if (selected) void loadBotData(selected).catch(error => toast.error(error.message)); }, [selected]);

  async function create() {
    setBusy(true);
    try { const result = await api("/bots", { method: "POST", body: JSON.stringify({ name, username }) }); toast.success(`Bot criado. Token: ${result.token}`); setName(""); setUsername(""); await loadBots(); } catch (error) { toast.error(error instanceof Error ? error.message : "Erro"); } finally { setBusy(false); }
  }
  async function saveSchedule() {
    if (!selected) return;
    try { await api(`/bots/${selected.id}/schedule`, { method: "PUT", body: JSON.stringify({ timezone: schedule?.timezone ?? "America/Sao_Paulo", days: schedule?.days ?? [1, 2, 3, 4, 5], startTime: schedule?.startTime ?? "08:00", endTime: schedule?.endTime ?? "18:00", awayText, enabled: true }) }); toast.success("Horário salvo"); } catch (error) { toast.error(error instanceof Error ? error.message : "Erro"); }
  }
  async function saveModeration() {
    if (!selected) return;
    try { await api(`/bots/${selected.id}/moderation`, { method: "POST", body: JSON.stringify({ antiLink, autoBan, maxMessages, windowSeconds: schedule ? 10 : 10, bannedWords: bannedWords.split(",").map(word => word.trim()).filter(Boolean), enabled: true }) }); toast.success("Moderação salva"); } catch (error) { toast.error(error instanceof Error ? error.message : "Erro"); }
  }
  async function addCommand() {
    if (!selected) return;
    try { await api(`/bots/${selected.id}/commands`, { method: "POST", body: JSON.stringify({ command, description: commandResponse.slice(0, 160), responseText: commandResponse }) }); setCommand(""); setCommandResponse(""); await loadBotData(selected); toast.success("Comando adicionado"); } catch (error) { toast.error(error instanceof Error ? error.message : "Erro"); }
  }

  return <main className="min-h-dvh bg-[#071525] px-4 py-6 text-cyan-50 sm:px-8">
    <div className="mx-auto max-w-6xl">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs uppercase tracking-[0.3em] text-cyan-300/60">Nexo Chat</p><h1 className="text-3xl font-semibold">Bots e autoatendimento</h1></div><Link href="/" className="rounded-xl border border-cyan-300/20 px-4 py-2 text-sm text-cyan-100">Voltar ao chat</Link></header>
      <section className="mb-6 rounded-2xl border border-cyan-300/15 bg-[#0d2038] p-4"><h2 className="mb-3 font-medium">Criar bot</h2><div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]"><input className="rounded-xl border border-cyan-300/15 bg-[#08182b] px-3 py-2" placeholder="Nome do bot" value={name} onChange={event => setName(event.target.value)} /><input className="rounded-xl border border-cyan-300/15 bg-[#08182b] px-3 py-2" placeholder="usuario_bot" value={username} onChange={event => setUsername(event.target.value)} /><button disabled={busy || !name || !username} onClick={() => void create()} className="rounded-xl bg-cyan-400 px-4 py-2 font-semibold text-[#06203a] disabled:opacity-50">Criar</button></div></section>
      <div className="grid gap-6 lg:grid-cols-[260px_1fr]"><aside className="space-y-2 rounded-2xl border border-cyan-300/15 bg-[#0d2038] p-3"><h2 className="px-2 pb-2 text-sm text-cyan-100/60">Meus bots</h2>{bots.map(bot => <button key={bot.id} onClick={() => setSelected(bot)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left ${selected?.id === bot.id ? "bg-cyan-300/15" : "hover:bg-cyan-300/10"}`}><Bot className="h-5 w-5 text-cyan-300" /><span><strong className="block">{bot.name}</strong><small className="text-cyan-100/60">@{bot.username}</small></span></button>)}{!bots.length && <p className="px-2 text-sm text-cyan-100/50">Nenhum bot criado.</p>}</aside>
      {selected ? <section className="space-y-6"><div className="rounded-2xl border border-cyan-300/15 bg-[#0d2038] p-5"><div className="mb-4 flex items-center justify-between"><div><h2 className="text-xl font-semibold">{selected.name}</h2><p className="text-sm text-cyan-100/60">@{selected.username} · token {selected.tokenPrefix}</p></div><span className={`rounded-full px-3 py-1 text-xs ${selected.enabled ? "bg-emerald-400/15 text-emerald-200" : "bg-red-400/15 text-red-200"}`}>{selected.enabled ? "ativo" : "desativado"}</span></div><div className="grid gap-4 md:grid-cols-2"><div className="rounded-xl border border-cyan-300/10 bg-[#08182b] p-4"><div className="mb-3 flex items-center gap-2"><Clock3 className="h-4 w-4 text-cyan-300" /><h3>Horário de atendimento</h3></div><div className="grid grid-cols-2 gap-2"><input className="rounded-lg bg-[#0d2038] px-2 py-2" type="time" value={schedule?.startTime ?? "08:00"} onChange={event => setSchedule(current => ({ ...(current ?? { timezone: "America/Sao_Paulo", days: [1,2,3,4,5], endTime: "18:00", awayText: null, enabled: true }), startTime: event.target.value }))} /><input className="rounded-lg bg-[#0d2038] px-2 py-2" type="time" value={schedule?.endTime ?? "18:00"} onChange={event => setSchedule(current => ({ ...(current ?? { timezone: "America/Sao_Paulo", days: [1,2,3,4,5], startTime: "08:00", awayText: null, enabled: true }), endTime: event.target.value }))} /></div><textarea className="mt-2 min-h-20 w-full rounded-lg bg-[#0d2038] px-2 py-2" placeholder="Mensagem fora do horário" value={awayText} onChange={event => setAwayText(event.target.value)} /><button onClick={() => void saveSchedule()} className="mt-2 rounded-lg bg-cyan-400 px-3 py-2 text-sm font-semibold text-[#06203a]">Salvar horário</button></div><div className="rounded-xl border border-cyan-300/10 bg-[#08182b] p-4"><div className="mb-3 flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-amber-300" /><h3>Moderação automática</h3></div><label className="flex gap-2 py-1"><input type="checkbox" checked={antiLink} onChange={event => setAntiLink(event.target.checked)} /> bloquear links</label><label className="flex gap-2 py-1"><input type="checkbox" checked={autoBan} onChange={event => setAutoBan(event.target.checked)} /> remover infrator do grupo</label><label className="mt-2 block text-sm">Mensagens por janela<input className="mt-1 w-full rounded-lg bg-[#0d2038] px-2 py-2" type="number" min={1} value={maxMessages} onChange={event => setMaxMessages(Number(event.target.value))} /></label><input className="mt-2 w-full rounded-lg bg-[#0d2038] px-2 py-2" placeholder="palavra1, palavra2" value={bannedWords} onChange={event => setBannedWords(event.target.value)} /><button onClick={() => void saveModeration()} className="mt-2 rounded-lg bg-amber-300 px-3 py-2 text-sm font-semibold text-[#241c05]">Salvar moderação</button></div></div></div>
      <div className="rounded-2xl border border-cyan-300/15 bg-[#0d2038] p-5"><div className="mb-3 flex items-center gap-2"><Workflow className="h-4 w-4 text-cyan-300" /><h2 className="text-xl font-semibold">Comandos e fluxos</h2></div><div className="grid gap-2 md:grid-cols-[180px_1fr_auto]"><input className="rounded-lg bg-[#08182b] px-2 py-2" placeholder="/comando" value={command} onChange={event => setCommand(event.target.value)} /><input className="rounded-lg bg-[#08182b] px-2 py-2" placeholder="Resposta do bot" value={commandResponse} onChange={event => setCommandResponse(event.target.value)} /><button onClick={() => void addCommand()} className="rounded-lg bg-cyan-400 px-3 py-2 font-semibold text-[#06203a]">Adicionar</button></div><div className="mt-4 grid gap-2 md:grid-cols-2">{commands.map(item => <div key={item.command} className="rounded-lg bg-[#08182b] p-3"><strong>/{item.command}</strong><p className="text-sm text-cyan-100/65">{item.responseText}</p></div>)}{flows.map(item => <div key={item.name} className="rounded-lg bg-[#08182b] p-3"><strong>{item.name}</strong><p className="text-sm text-cyan-100/65">gatilho: {item.triggerType} {item.triggerText ?? ""} · {item.steps.length} etapas</p></div>)}</div></div></section> : <div className="rounded-2xl border border-dashed border-cyan-300/20 p-10 text-center text-cyan-100/60">Crie ou selecione um bot para gerenciar.</div>}</div>
    </div>
  </main>;
}
