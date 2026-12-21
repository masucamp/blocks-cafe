import { CircleCheck, CircleX, Coffee, Hand } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { agentApi } from 'cdk-blocks';
import { createChat, realtimeTransport, type ChatController, type ChatMessage } from '@aws-cdk-blocks/bb-agent/client';
import { BlockPage, Card, ErrorLine, RequireUser, Tip } from '../components';
import { useI18n } from '../i18n';

type Interrupt = { interruptId: string; name: string; reason?: unknown };

/**
 * The tool an approval is for. The Agent block names a tool approval `approve:<tool>:<toolUseId>`
 * and puts the tool in `reason.tool`, which its docs say to display; any other interrupt keeps its name.
 */
function toolOf(i: Interrupt): string {
  const tool = (i.reason as { tool?: unknown } | undefined)?.tool;
  return typeof tool === 'string' && tool ? tool : i.name;
}

function Chat() {
  const { t, locale } = useI18n();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [interrupts, setInterrupts] = useState<Interrupt[]>([]);
  const [activity, setActivity] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const chatRef = useRef<ChatController | null>(null);
  // The transport is created once; read the current language through a ref.
  const langRef = useRef(locale);
  langRef.current = locale;
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Streaming chunks arrive over a Realtime channel that the Agent block opens per turn.
    const transport = realtimeTransport({
      subscribe: async (channelId, handlerOrOptions) => {
        const { channel } = await agentApi.getChannel(channelId);
        return typeof handlerOrOptions === 'function' ? channel.subscribe(handlerOrOptions) : channel.subscribe(handlerOrOptions);
      },
      sendMessage: (channelId, message, conversationId) =>
        agentApi.stream(message, langRef.current, conversationId ?? undefined, channelId),
      resume: (channelId, responses, conversationId) =>
        agentApi.resume(channelId, responses, langRef.current, conversationId ?? undefined),
    });
    const chat = createChat({
      transport,
      api: {
        createConversation: () => agentApi.createConversation(),
        getConversation: (id) => agentApi.getConversation(id),
        getPendingInterrupts: (id) => agentApi.getPendingInterrupts(id),
      },
      refresh: async (channelId) => ({ ...(await agentApi.getRawDescriptor(channelId)), __blocks: 'realtime/channel' }),
      onMessagesChange: (m) => setMessages([...m]),
      onLoadingChange: (l) => {
        setLoading(l);
        if (!l) setActivity('');
      },
      onChunk: (chunk) => {
        if (chunk.type === 'tool-call') setActivity(`${chunk.toolName}(${JSON.stringify(chunk.input ?? {})})`);
      },
      onError: (message) => setError(message),
      onInterrupt: (list) => setInterrupts(list),
    });
    chatRef.current = chat;
    return () => {
      chat.destroy();
      chatRef.current = null;
    };
  }, []);

  useEffect(() => {
    void bottom.current?.scrollIntoView({ block: 'nearest' });
  }, [messages, interrupts]);

  const send = async (text: string) => {
    if (!text.trim() || !chatRef.current) return;
    setError(null);
    setInput('');
    await chatRef.current.sendMessage(text.trim());
  };

  // The chat client writes "Approved" / "Denied" in English; say it in the page's language.
  const decisionText = (m: Extract<ChatMessage, { role: 'approval' }>) => {
    const approved = m.metadata?.approved;
    if (approved === undefined) return m.content; // an answer to a custom interrupt
    const tool = m.metadata?.toolName;
    if (tool) return t(approved ? 'agent.approvedTool' : 'agent.deniedTool', { tool });
    return t(approved ? 'agent.approved' : 'agent.denied');
  };

  const decide = async (approved: boolean) => {
    // toolName and input go to the conversation history for audit (the backend sets them from the
    // pending interrupt); toolName also labels the decision in the chat.
    const decisions = interrupts.map((i) => ({
      interruptId: i.interruptId,
      approved,
      toolName: toolOf(i),
      input: (i.reason as { input?: unknown } | undefined)?.input,
    }));
    setInterrupts([]);
    await chatRef.current?.sendMessage({ interruptResponses: decisions });
  };

  return (
    <>
      <div className="chat">
        {messages.length === 0 && <p className="muted"><Coffee size={16} aria-hidden /> …</p>}
        {messages.map((m) => (
          <div key={m.id} className={`bubble ${m.role}`}>
            {m.role === 'approval' ? (
              <>
                <span className="who">{m.metadata?.approved === false ? <CircleX size={14} aria-hidden /> : <CircleCheck size={14} aria-hidden />}</span>
                <div>{decisionText(m)}</div>
              </>
            ) : (
              <>
                <span className="who">{m.role === 'user' ? t('agent.you') : t('agent.bot')}</span>
                <div>{m.content}</div>
              </>
            )}
          </div>
        ))}
        {loading && <div className="bubble assistant muted">{activity || t('agent.thinking')}</div>}
        {interrupts.map((i) => (
          <div key={i.interruptId} className="approval-prompt">
            <p><Hand size={16} aria-hidden /> {t('agent.approval', { tool: toolOf(i) })}</p>
            <pre className="json">{JSON.stringify((i.reason as { input?: unknown } | undefined)?.input ?? i.reason ?? {}, null, 2)}</pre>
            <Tip text={t('tip.agentApprove')}><button className="primary" onClick={() => decide(true)}>{t('agent.approve')}</button></Tip>
            <Tip text={t('tip.agentDeny')}><button onClick={() => decide(false)}>{t('agent.deny')}</button></Tip>
          </div>
        ))}
        <div ref={bottom} />
      </div>
      <ErrorLine error={error} />
      <div className="chips">
        <span className="muted small">{t('agent.try')}</span>
        {(['agent.s1', 'agent.s2', 'agent.s3'] as const).map((k) => (
          <Tip key={k} text={t('tip.agentSuggest')}><button className="chip" disabled={loading} onClick={() => send(t(k))}>{t(k)}</button></Tip>
        ))}
      </div>
      <form className="form-row" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
        <input className="grow" value={input} onChange={(e) => setInput(e.target.value)} placeholder={t('agent.placeholder')} />
        <Tip text={t('tip.agentSend')} align="end"><button className="primary" disabled={loading}>{t('agent.send')}</button></Tip>
        <Tip text={t('tip.agentNew')} align="end"><button type="button" className="ghost" onClick={() => { chatRef.current?.newConversation(); setMessages([]); setInterrupts([]); }}>
          {t('agent.new')}
        </button></Tip>
      </form>
    </>
  );
}

export function AgentPage() {
  return (
    <BlockPage id="agent">
      <Card title="agent.stream() → Realtime → createChat()">
        <RequireUser>
          <Chat />
        </RequireUser>
      </Card>
    </BlockPage>
  );
}
