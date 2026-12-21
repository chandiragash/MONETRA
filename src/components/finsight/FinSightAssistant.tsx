import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Bot, Send, Sparkles, Trash2, User } from 'lucide-react';
import {
    askFinSightAssistant,
    SUGGESTED_FINSIGHT_QUESTIONS,
    type FinSightChatMessage,
} from '../../services/finsightAiService';
import type { FinSightAiContextSnapshot } from '../../utils/finsightAnalytics';

interface FinSightAssistantProps {
    context: FinSightAiContextSnapshot;
    userName: string;
}

export default function FinSightAssistant({
    context,
    userName,
}: FinSightAssistantProps) {
    const [messages, setMessages] = useState<FinSightChatMessage[]>([
        {
            id: 'welcome',
            role: 'assistant',
            text: `Hi ${userName}, I am FinSight Assistant. Ask any question about your MONETRA expenses, earned income, savings, lending, borrowing, comparisons, or affordability — every figure comes strictly from your verified Supabase records.`,
            timestamp: new Date().toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
            }),
            sourceMode: 'local-engine',
            periodCited: 'Live Verified Records',
        },
    ]);
    const [input, setInput] = useState('');
    const [sending, setSending] = useState(false);
    const [activeMode, setActiveMode] = useState<'server-ai' | 'local-engine'>('local-engine');
    const threadRef = useRef<HTMLDivElement>(null);
    const idCounterRef = useRef(1);

    const allocateId = (prefix: string) => {
        const seq = idCounterRef.current;
        idCounterRef.current += 1;
        return `${prefix}-${seq}`;
    };

    useEffect(() => {
        if (!threadRef.current) return;
        threadRef.current.scrollTop = threadRef.current.scrollHeight;
    }, [messages, sending]);

    const sendQuestion = async (rawText: string) => {
        const trimmed = rawText.trim();
        if (!trimmed || sending) return;

        const nowTime = new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
        });

        const userMsg: FinSightChatMessage = {
            id: allocateId('u'),
            role: 'user',
            text: trimmed,
            timestamp: nowTime,
        };

        const nextHistory = [...messages, userMsg];
        setMessages(nextHistory);
        setInput('');
        setSending(true);

        const result = await askFinSightAssistant(trimmed, context, nextHistory);
        setActiveMode(result.sourceMode);

        const botMsg: FinSightChatMessage = {
            id: allocateId('a'),
            role: 'assistant',
            text: result.answer,
            timestamp: new Date().toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
            }),
            sourceMode: result.sourceMode,
            periodCited: result.periodCited,
            containsEstimate: result.containsEstimate,
        };

        setMessages((prev) => [...prev, botMsg]);
        setSending(false);
    };

    const handleSubmit = (e: FormEvent) => {
        e.preventDefault();
        void sendQuestion(input);
    };

    const handleClear = () => {
        setMessages([
            {
                id: allocateId('reset'),
                role: 'assistant',
                text: 'Conversation cleared. Ask a new question about your finances anytime.',
                timestamp: new Date().toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                }),
                sourceMode: activeMode,
            },
        ]);
    };

    return (
        <div className="fs-assistant-shell dash-card fs-card">
            <div className="fs-assistant-header">
                <div className="fs-assistant-title">
                    <span className="fs-bot-avatar">
                        <Bot size={18} />
                    </span>
                    <div>
                        <h3>AI Financial Assistant</h3>
                        <p>
                            {activeMode === 'server-ai'
                                ? 'Connected to authenticated server AI + RLS-verified snapshot'
                                : 'Running MONETRA Live Data Query Engine (RLS-verified balances & records)'}
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    className="dash-btn-ghost"
                    onClick={handleClear}
                    title="Clear chat history"
                >
                    <Trash2 size={14} /> Clear
                </button>
            </div>

            {/* Suggested Prompts */}
            <div className="fs-prompt-chips" aria-label="Suggested financial questions">
                {SUGGESTED_FINSIGHT_QUESTIONS.map((q) => (
                    <button
                        key={q}
                        type="button"
                        className="fs-prompt-chip"
                        disabled={sending}
                        onClick={() => void sendQuestion(q)}
                    >
                        <Sparkles size={12} /> {q}
                    </button>
                ))}
            </div>

            {/* Messages Thread */}
            <div className="fs-chat-thread" ref={threadRef}>
                {messages.map((msg) => (
                    <div
                        key={msg.id}
                        className={`fs-chat-row ${msg.role === 'user' ? 'user' : 'assistant'}`}
                    >
                        <div className="fs-chat-icon">
                            {msg.role === 'user' ? <User size={14} /> : <Bot size={14} />}
                        </div>
                        <div className="fs-chat-bubble">
                            <div className="fs-chat-text">{msg.text}</div>
                            <div className="fs-chat-meta">
                                <span>{msg.timestamp}</span>
                                {msg.periodCited && (
                                    <span className="fs-meta-pill">Source: {msg.periodCited}</span>
                                )}
                                {msg.containsEstimate && (
                                    <span className="fs-meta-pill est">Contains Estimate</span>
                                )}
                            </div>
                        </div>
                    </div>
                ))}

                {sending && (
                    <div className="fs-chat-row assistant">
                        <div className="fs-chat-icon">
                            <Bot size={14} />
                        </div>
                        <div className="fs-chat-bubble">
                            <span className="fs-typing">Analyzing your verified financial records…</span>
                        </div>
                    </div>
                )}
            </div>

            {/* Composer */}
            <form className="fs-chat-composer" onSubmit={handleSubmit}>
                <input
                    type="text"
                    value={input}
                    maxLength={600}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="Ask e.g. 'How much did I spend this month?' or 'Can I afford ₹40,000?'"
                    disabled={sending}
                />
                <button
                    type="submit"
                    className="dash-btn-primary"
                    disabled={sending || !input.trim()}
                >
                    <Send size={14} /> Ask FinSight
                </button>
            </form>
        </div>
    );
}
