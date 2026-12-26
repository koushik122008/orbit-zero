import React, { useEffect, useRef, useState } from 'react';
import {
  MessageSquare,
  Send,
  ArrowRight,
  FlaskConical,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { QUICK_QUESTIONS, runOfflineAssistantQuery } from '../services/assistantTools.js';
import { useOrbitClock } from '../services/clockContext.jsx';

function renderInlineMarkdown(text) {
  const s = String(text ?? '');
  const parts = s.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    return part;
  });
}

export default function AssistantPanel({
  catalog,
  alerts,
  selectedAlert,
  screeningState,
  whatIf,
  onNavigate,
  compact = false,
  onClose,
}) {
  const { timeMs } = useOrbitClock();
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [apiStatus, setApiStatus] = useState({
    checked: false,
    reachable: false,
    aiConfigured: false,
    aiProviderLabel: 'Offline',
    aiModel: null,
  });
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/health', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('API offline');
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        setApiStatus({
          checked: true,
          reachable: true,
          aiConfigured: Boolean(data.aiConfigured),
          aiProviderLabel: data.aiProviderLabel || 'Offline',
          aiModel: data.aiModel || null,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setApiStatus({
          checked: true,
          reachable: false,
          aiConfigured: false,
          aiProviderLabel: 'Offline',
          aiModel: null,
        });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const buildGroundedContext = () => ({
    catalogSummary: catalog
      ? {
          source: catalog.source,
          fetchedAt: catalog.fetchedAt,
          totalObjects: catalog.counts?.total ?? 0,
          satellites: catalog.counts?.satellites ?? 0,
          debris: catalog.counts?.debris ?? 0,
        }
      : null,
    screeningStatus: screeningState?.status ?? 'idle',
    runId: screeningState?.runId ?? null,
    totalAlerts: alerts?.length ?? 0,
    topAlerts: (alerts ?? []).slice(0, 8).map((a) => ({
      primaryName: a.primaryName,
      primaryId: a.primaryId,
      secondaryName: a.secondaryName,
      secondaryId: a.secondaryId,
      severity: a.severityLabel,
      missDistanceKm: Number(a.missDistanceKm?.toFixed(3)),
      relativeSpeedKmS: Number.isFinite(a.relativeSpeedKmS)
        ? Number(a.relativeSpeedKmS.toFixed(2))
        : null,
      altitudeKm: Number.isFinite(a.altitudeKm) ? Number(a.altitudeKm.toFixed(1)) : null,
      tcaUtc: new Date(a.tcaMs).toISOString(),
      probabilityStatus: a.probabilityStatus ?? 'Insufficient data',
      isSimulated: Boolean(a.isSimulated),
    })),
    selectedAlert: selectedAlert
      ? {
          primaryName: selectedAlert.primaryName,
          secondaryName: selectedAlert.secondaryName,
          missDistanceKm: selectedAlert.missDistanceKm,
          severityReason: selectedAlert.severityReason,
          isSimulated: Boolean(selectedAlert.isSimulated),
        }
      : null,
    whatIf: whatIf
      ? {
          baselineA: whatIf.scenarioA,
          scenarioB: whatIf.scenarioB,
          minSeparationAKm: whatIf.resultA?.minSeparationKm ?? null,
          minSeparationBKm: whatIf.resultB?.minSeparationKm ?? null,
          passCountA: whatIf.resultA?.passCount ?? null,
          passCountB: whatIf.resultB?.passCount ?? null,
          newPassesInB: whatIf.newPassesInB?.length ?? 0,
          deltaV: whatIf.deltaV ?? null,
        }
      : null,
  });

  const submitQuery = async (text) => {
    const q = String(text || '').trim();
    if (!q || loading) return;

    const history = messages.slice(-10).map((m) => ({
      role: m.role,
      text: m.role === 'user' ? m.text : m.answer,
    }));

    const det = runOfflineAssistantQuery(q, {
      catalog,
      alerts,
      selectedAlert,
      whatIf,
      timeMs,
      screeningState,
    });

    const msgBaseId = `${Date.now()}-${messages.length}`;
    setMessages((prev) => [
      ...prev,
      { id: `q-${msgBaseId}`, role: 'user', text: q },
    ]);
    setInput('');

    if (!apiStatus.aiConfigured) {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${msgBaseId}`,
          role: 'assistant',
          ...det,
          responderLabel: 'Local deterministic',
        },
      ]);
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/assistant/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          history,
          groundedContext: buildGroundedContext(),
          deterministicResult: det,
        }),
      });
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${msgBaseId}`,
          role: 'assistant',
          answer: data?.answer || det.answer,
          evidence: det.evidence,
          link: det.link,
          mode: data?.mode || 'offline-fallback',
          responderLabel:
            data?.mode === 'live-ai'
              ? data.providerLabel
              : 'Local fallback',
          fallbackReason: data?.fallbackReason || null,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${msgBaseId}`,
          role: 'assistant',
          ...det,
          responderLabel: 'Local fallback',
          fallbackReason: 'API server unreachable',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const quickList = compact ? QUICK_QUESTIONS.slice(0, 3) : QUICK_QUESTIONS;

  return (
    <section
      className={compact ? 'chat-panel-compact' : 'table-page assistant-page view-fade'}
      aria-label="Ask Orbit Zero chatbot"
    >
      <header className={compact ? 'chat-compact-header' : 'table-page-header'}>
        <div className="table-page-title-wrap">
          <span className={`page-emblem is-satellite ${compact ? 'is-sm' : ''}`} aria-hidden="true">
            <MessageSquare size={compact ? 15 : 18} />
          </span>
          <div>
            <div className="inline-title-row">
              <h2 className={compact ? 'chat-compact-title' : 'table-page-title'}>
                Ask Orbit Zero
              </h2>
              <span className={`table-group-pill ${apiStatus.aiConfigured ? 'is-satellite' : 'is-debris'}`}>
                {apiStatus.aiConfigured ? (
                  <>
                    <Sparkles size={10} style={{ marginRight: 3 }} aria-hidden="true" />
                    {apiStatus.aiProviderLabel}
                  </>
                ) : (
                  'Offline'
                )}
              </span>
            </div>
            {!compact && (
              <p className="table-page-subtitle">
                Normal multi-turn chat grounded in live catalog data, orbits, and screening alerts.
              </p>
            )}
          </div>
        </div>

        <div className="chat-header-actions">
          {messages.length > 0 && (
            <button
              type="button"
              className="icon-close-btn"
              onClick={() => setMessages([])}
              aria-label="Clear chat history"
              title="Clear chat"
            >
              <Trash2 size={14} />
            </button>
          )}
          {compact && onClose && (
            <button
              type="button"
              className="icon-close-btn"
              onClick={onClose}
              aria-label="Close chat pop-out"
            >
              <X size={15} />
            </button>
          )}
        </div>
      </header>

      <div className="assistant-log is-smooth">
        {messages.length === 0 ? (
          <div className="chat-welcome">
            <p className="chat-welcome-title">Hey — ask me anything about space or live orbits.</p>
            <p className="chat-welcome-sub">
              Pick a prompt below or just type naturally. Follow-ups remember context.
            </p>
            <div className="assistant-quick-row">
              {quickList.map((q) => (
                <button
                  key={q}
                  type="button"
                  className="filter-chip"
                  onClick={() => submitQuery(q)}
                  disabled={loading}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) =>
            m.role === 'user' ? (
              <div key={m.id} className="chat-bubble is-user">
                {m.text}
              </div>
            ) : (
              <article key={m.id} className="chat-bubble is-assistant">
                <p className="chat-answer">{renderInlineMarkdown(m.answer)}</p>
                <div className="chat-meta-line">
                  <span>{m.responderLabel}</span>
                  {m.evidence?.isSimulated && (
                    <span className="sim-badge is-compact">
                      <FlaskConical size={9} aria-hidden="true" /> SIMULATED
                    </span>
                  )}
                  {m.link && (
                    <button
                      type="button"
                      className="link-inline-btn"
                      onClick={() => {
                        onNavigate?.(m.link);
                        if (compact && onClose) onClose();
                      }}
                    >
                      {m.link.label} <ArrowRight size={11} />
                    </button>
                  )}
                </div>
                {m.fallbackReason && (
                  <div className="chat-evidence">Fallback: {m.fallbackReason}</div>
                )}
              </article>
            ),
          )
        )}

        {loading && (
          <div className="chat-bubble is-assistant is-typing" aria-label="Thinking">
            <span className="typing-dots">
              <i />
              <i />
              <i />
            </span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form
        className="assistant-input-bar"
        onSubmit={(e) => {
          e.preventDefault();
          submitQuery(input);
        }}
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={compact ? 'Message Orbit Zero…' : 'Ask anything about space, orbits, alerts, or follow up…'}
          aria-label="Message Orbit Zero"
          disabled={loading}
        />
        <button type="submit" className="primary-btn" disabled={loading || !input.trim()}>
          <Send size={14} />
          {compact ? '' : 'Send'}
        </button>
      </form>
    </section>
  );
}
