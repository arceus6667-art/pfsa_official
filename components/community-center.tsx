"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { cloud } from "@/lib/pfsa-cloud";
import {
  mergeMessages,
  validCommunityText,
  type CommunityChannel,
  type CommunityMessage,
  type CommunityOverview,
  type CommunityReport,
  type CommunityMember,
} from "@/lib/community";
import "./community-center.css";
async function rpc<T>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const { data, error } = await cloud.rpc(name, args);
  if (error) throw Error(error.message);
  return data as T;
}
const errorText = (e: unknown) =>
  e instanceof Error
    ? e.message
    : "Unable to complete this request. Please try again.";
export function useCommunityOverview(
  userId: string | undefined,
  enabled: boolean,
  isAdmin: boolean,
  programme?: string,
) {
  const [data, setData] = useState<CommunityOverview | null>(null),
    [error, setError] = useState("");
  const generation = useRef(0),
    inFlight = useRef<Promise<void> | null>(null);
  const refresh = useCallback(async () => {
    if (!userId || !enabled) return;
    if (inFlight.current) return inFlight.current;
    const stamp = generation.current;
    const work = rpc<CommunityOverview>("pfsa_community_overview")
      .then((next) => {
        if (stamp === generation.current) {
          setData(next);
          setError("");
        }
      })
      .catch((e) => {
        if (stamp === generation.current) {
          setData(null);
          setError(errorText(e));
        }
      })
      .finally(() => {
        if (inFlight.current === work) inFlight.current = null;
      });
    inFlight.current = work;
    return work;
  }, [userId, enabled]);
  useEffect(() => {
    generation.current++;
    inFlight.current = null;
    setData(null);
    setError("");
    if (userId && enabled) void refresh();
    return () => {
      generation.current++;
    };
  }, [userId, enabled, programme, refresh]);
  const channelIds = data?.channels.map((c) => c.id).join(",") || "";
  useEffect(() => {
    if (!userId || !enabled) return;
    const sync = () => void refresh();
    const permissions = () => {
      generation.current++;
      inFlight.current = null;
      setData(null);
      void refresh();
    };
    let subscription = cloud.channel("community-overview-" + userId, {
      config: { postgres_changes_options: { wait: true } },
    });
    for (const id of channelIds.split(",").filter(Boolean))
      subscription = subscription
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "pfsa_community_messages",
            filter: "channel_id=eq." + id,
          },
          sync,
        )
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "pfsa_community_messages",
            filter: "channel_id=eq." + id,
          },
          sync,
        );
    subscription = subscription
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "pfsa_community_restrictions",
          filter: "user_id=eq." + userId,
        },
        permissions,
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "pfsa_community_restrictions",
          filter: "user_id=eq." + userId,
        },
        permissions,
      );
    if (isAdmin)
      subscription = subscription
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "pfsa_community_reports",
          },
          sync,
        )
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "pfsa_community_reports",
          },
          sync,
        );
    subscription.subscribe((status) => {
      if (status === "SUBSCRIBED") sync();
    });
    const tick = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = setInterval(tick, 15000);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
      void cloud.removeChannel(subscription);
    };
  }, [userId, enabled, isAdmin, channelIds, refresh]);
  return {
    data,
    error,
    refresh,
    totalUnread: data?.channels.reduce((n, c) => n + Number(c.unread), 0) || 0,
  };
}
type OverviewState = ReturnType<typeof useCommunityOverview>;
export function CommunityCenter({
  state,
  userId,
  isAdmin,
}: {
  state: OverviewState;
  userId: string;
  isAdmin: boolean;
}) {
  const [selected, setSelected] = useState("general"),
    [view, setView] = useState<"chat" | "reports" | "members">("chat");
  const channels = state.data?.channels || [],
    active = channels.find((c) => c.id === selected) || channels[0];
  return (
    <section className="community-center">
      <div className="community-heading">
        <div>
          <h2>{isAdmin ? "Community Management" : "Community"}</h2>
          <p>Academic discussion, questions and peer learning.</p>
        </div>
        <button onClick={() => void state.refresh()}>Refresh community</button>
      </div>
      <p className="community-disclosure">
        Authorized administrators can access community conversations for
        academic assistance and moderation. Be respectful. Do not share
        passwords, payment details or private evidence belonging to other
        people.
      </p>
      {state.error && <p role="alert">{state.error}</p>}
      {!state.data && !state.error && (
        <p role="status">Checking community access…</p>
      )}
      {state.data?.restriction && (
        <p className="community-restriction" role="status">
          <b>
            {state.data.restriction.mode === "blocked"
              ? "Community access restricted"
              : "Posting temporarily restricted"}
          </b>{" "}
          · {state.data.restriction.reason}
          {state.data.restriction.expires_at
            ? " Until " +
              new Date(state.data.restriction.expires_at).toLocaleString(
                "en-IN",
              )
            : ""}
          . Your internship workspace is unaffected. Contact Support to request
          a review.
        </p>
      )}
      {isAdmin && (
        <div
          className="community-admin-tabs"
          role="group"
          aria-label="Community management views"
        >
          <button
            aria-pressed={view === "chat"}
            onClick={() => setView("chat")}
          >
            All channels
          </button>
          <button
            aria-pressed={view === "reports"}
            onClick={() => setView("reports")}
          >
            Message reports
            {state.data?.open_reports ? " · " + state.data.open_reports : ""}
          </button>
          <button
            aria-pressed={view === "members"}
            onClick={() => setView("members")}
          >
            Account restrictions
          </button>
        </div>
      )}
      {view === "chat" && !!channels.length && (
        <div className="community-layout">
          <div
            className="community-channel-list"
            role="group"
            aria-label="Community channels"
          >
            {channels.map((c) => (
              <button
                key={c.id}
                aria-pressed={c.id === active?.id}
                onClick={() => setSelected(c.id)}
              >
                <span>{c.title}</span>
                {c.unread > 0 && (
                  <b
                    className="community-unread"
                    aria-label={c.unread + " unread messages"}
                  >
                    {c.unread > 99 ? "99+" : c.unread}
                  </b>
                )}
              </button>
            ))}
          </div>
          {active && (
            <CommunityConversation
              key={active.id}
              channel={active}
              userId={userId}
              isAdmin={isAdmin}
              muted={state.data?.restriction?.mode === "muted"}
              onRead={state.refresh}
            />
          )}
        </div>
      )}
      {isAdmin && view === "reports" && (
        <CommunityReports
          onChange={state.refresh}
          onChannel={(id) => {
            setSelected(id);
            setView("chat");
          }}
        />
      )}
      {isAdmin && view === "members" && <CommunityMembers />}
    </section>
  );
}
function CommunityConversation({
  channel,
  userId,
  isAdmin,
  muted,
  onRead,
}: {
  channel: CommunityChannel;
  userId: string;
  isAdmin: boolean;
  muted?: boolean;
  onRead: () => Promise<void>;
}) {
  const [messages, setMessages] = useState<CommunityMessage[]>([]),
    [parents, setParents] = useState<Record<number, CommunityMessage>>({}),
    [body, setBody] = useState(""),
    [reply, setReply] = useState<CommunityMessage | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [older, setOlder] = useState(true),
    [newCount, setNewCount] = useState(0),
    [historyMode, setHistoryMode] = useState(false),
    [visible, setVisible] = useState(true),
    [atBottom, setAtBottom] = useState(true),
    [reportTarget, setReportTarget] = useState<number | null>(null),
    [moderation, setModeration] = useState<CommunityMessage | null>(null);
  const viewport = useRef<HTMLDivElement>(null),
    composer = useRef<HTMLTextAreaElement>(null),
    alive = useRef(true),
    bottom = useRef(true),
    sending = useRef(false),
    requestKey = useRef<{
      body: string;
      reply: number | null;
      id: string;
    } | null>(null),
    fetching = useRef(false),
    pendingReload = useRef(false);
  const load = useCallback(
    async function load(before: number | null = null, latest = false) {
      if (fetching.current) {
        pendingReload.current = true;
        return;
      }
      fetching.current = true;
      try {
        const next = await rpc<CommunityMessage[]>("pfsa_community_history", {
          channel: channel.id,
          before_message: before,
          page_size: 30,
        });
        if (!alive.current) return;
        const replies = Array.from(
          new Set(next.flatMap((m) => (m.reply_to ? [m.reply_to] : []))),
        );
        if (replies.length) {
          const result = await cloud
            .from("pfsa_community_messages")
            .select("*")
            .eq("channel_id", channel.id)
            .in("id", replies);
          if (result.error) throw result.error;
          if (alive.current)
            setParents((p) => ({
              ...p,
              ...Object.fromEntries(
                (result.data as CommunityMessage[]).map((m) => [m.id, m]),
              ),
            }));
        }
        if (!alive.current) return;
        const priorHeight = viewport.current?.scrollHeight || 0;
        setMessages((previous) =>
          latest
            ? next.reverse()
            : before
              ? mergeMessages(previous, next, Number.MAX_SAFE_INTEGER).slice(
                  0,
                  300,
                )
              : mergeMessages(previous, next),
        );
        if (before) setHistoryMode(true);
        setOlder(next.length === 30);
        setError("");
        if (latest) {
          setHistoryMode(false);
          setNewCount(0);
          setAtBottom(true);
          bottom.current = true;
        }
        requestAnimationFrame(() => {
          if (!viewport.current) return;
          if (before)
            viewport.current.scrollTop +=
              viewport.current.scrollHeight - priorHeight;
          else if (bottom.current)
            viewport.current.scrollTop = viewport.current.scrollHeight;
        });
      } catch (e) {
        if (alive.current) {
          setError(errorText(e));
          setMessages([]);
          setParents({});
        }
      } finally {
        fetching.current = false;
        if (alive.current) {
          setLoading(false);
          if (pendingReload.current) {
            pendingReload.current = false;
            queueMicrotask(() => void load());
          }
        }
      }
    },
    [channel.id],
  );
  useEffect(() => {
    alive.current = true;
    void load(null, true);
    const subscription = cloud
      .channel("community-messages-" + channel.id + "-" + userId, {
        config: { postgres_changes_options: { wait: true } },
      })
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "pfsa_community_messages",
          filter: "channel_id=eq." + channel.id,
        },
        () => {
          if (bottom.current && document.visibilityState === "visible")
            void load();
          else setNewCount((n) => n + 1);
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "pfsa_community_messages",
          filter: "channel_id=eq." + channel.id,
        },
        (payload) => {
          const row = payload.new as CommunityMessage;
          setMessages((previous) =>
            previous.map((m) => (m.id === row.id ? row : m)),
          );
          setParents((previous) =>
            previous[row.id] ? { ...previous, [row.id]: row } : previous,
          );
        },
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED" && alive.current) void load();
      });
    const focus = () => {
      const showing = document.visibilityState === "visible";
      setVisible(showing);
      if (showing && bottom.current) void load();
    };
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      alive.current = false;
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
      void cloud.removeChannel(subscription);
    };
  }, [channel.id, userId, load]);
  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    if (
      !lastId ||
      !atBottom ||
      historyMode ||
      !visible ||
      document.visibilityState !== "visible"
    )
      return;
    void rpc("pfsa_mark_community_read", {
      channel: channel.id,
      through_message: lastId,
    })
      .then(onRead)
      .catch(() => {});
  }, [lastId, atBottom, historyMode, visible, channel.id, onRead]);
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current || muted || !validCommunityText(body)) return;
    const text = body.trim(),
      replyId = reply?.id || null;
    if (
      !requestKey.current ||
      requestKey.current.body !== text ||
      requestKey.current.reply !== replyId
    )
      requestKey.current = {
        body: text,
        reply: replyId,
        id: crypto.randomUUID(),
      };
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const sent = await rpc<CommunityMessage>("pfsa_send_community_message", {
        channel: channel.id,
        message_body: text,
        reply_message: replyId,
        client_key: requestKey.current.id,
      });
      if (!alive.current) return;
      setMessages((previous) => mergeMessages(previous, [sent]));
      setBody("");
      setReply(null);
      requestKey.current = null;
      bottom.current = true;
      setAtBottom(true);
      setNewCount(0);
      requestAnimationFrame(() => {
        if (viewport.current)
          viewport.current.scrollTop = viewport.current.scrollHeight;
        composer.current?.focus();
      });
      await onRead();
    } catch (e) {
      if (alive.current) setError(errorText(e));
    } finally {
      sending.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function action(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
      await onRead();
    } catch (e) {
      setError(errorText(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <div className="community-conversation">
      <div className="community-room-title">
        <h3>{channel.title}</h3>
        <small>History is saved · 30 messages per page</small>
      </div>
      {error && (
        <p role="alert" className="community-error">
          {error}
        </p>
      )}
      <div
        ref={viewport}
        className="community-history"
        role="log"
        aria-label={channel.title + " messages"}
        aria-live="polite"
        aria-relevant="additions text"
        onScroll={() => {
          const box = viewport.current;
          if (box) {
            const value =
              box.scrollHeight - box.scrollTop - box.clientHeight < 64;
            bottom.current = value;
            setAtBottom(value);
          }
        }}
      >
        {loading ? (
          <p role="status">Loading messages…</p>
        ) : (
          <>
            {older && messages.length > 0 && (
              <button
                className="community-older"
                onClick={() => {
                  bottom.current = false;
                  setAtBottom(false);
                  void load(messages[0].id);
                }}
              >
                Load older messages
              </button>
            )}
            {!messages.length && (
              <p className="community-empty">
                No messages yet. Ask an academic question or introduce yourself.
              </p>
            )}
            {messages.map((m) => {
              const parent = m.reply_to
                ? messages.find((x) => x.id === m.reply_to) ||
                  parents[m.reply_to]
                : null;
              return (
                <article
                  key={m.id}
                  className={
                    "community-message " +
                    (m.sender_id === userId ? "own " : "") +
                    (m.removed ? "removed" : "")
                  }
                >
                  <div className="community-message-meta">
                    <b>{m.sender_name}</b>
                    {m.sender_is_admin && (
                      <span className="community-admin-badge">
                        Administrator
                      </span>
                    )}
                    <time
                      dateTime={m.created_at}
                      title={new Date(m.created_at).toLocaleString("en-IN")}
                    >
                      {new Date(m.created_at).toLocaleString("en-IN", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                    {m.answered && (
                      <span className="community-answered">Answered</span>
                    )}
                  </div>
                  {m.reply_to && (
                    <blockquote>
                      <b>{parent?.sender_name || "Earlier message"}</b>
                      <span>
                        {parent
                          ? parent.body.slice(0, 180)
                          : "Reply to an earlier message in this channel."}
                      </span>
                    </blockquote>
                  )}
                  <p className="community-body">{m.body}</p>
                  <div className="community-message-actions">
                    {!m.removed && !muted && (
                      <button
                        disabled={busy}
                        onClick={() => {
                          setReply(m);
                          composer.current?.focus();
                        }}
                      >
                        Reply
                      </button>
                    )}
                    {!isAdmin && !m.removed && m.sender_id !== userId && (
                      <button
                        disabled={busy}
                        onClick={() => setReportTarget(m.id)}
                      >
                        Report
                      </button>
                    )}
                    {isAdmin && (
                      <button disabled={busy} onClick={() => setModeration(m)}>
                        Moderate
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </>
        )}
      </div>
      {(newCount > 0 || historyMode) && (
        <button
          className="community-latest"
          onClick={() => void load(null, true)}
        >
          {newCount
            ? `${newCount} new ${newCount === 1 ? "message" : "messages"} · View latest`
            : "Back to latest messages"}
        </button>
      )}
      {reportTarget !== null && (
        <form
          className="community-inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget,
              d = new FormData(f);
            void action(async () => {
              await rpc("pfsa_report_community_message", {
                message_id: reportTarget,
                report_reason: d.get("reason"),
              });
              setReportTarget(null);
            });
          }}
        >
          <label>
            Reason for reporting
            <textarea name="reason" required minLength={5} maxLength={1000} />
          </label>
          <button disabled={busy}>Send report to administrators</button>
          <button type="button" onClick={() => setReportTarget(null)}>
            Cancel report
          </button>
        </form>
      )}
      {moderation && (
        <form
          className="community-inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            void action(async () => {
              await rpc("pfsa_moderate_community_message", {
                message_id: moderation.id,
                moderation_action: d.get("action"),
                moderation_note: d.get("note"),
              });
              setModeration(null);
              await load();
            });
          }}
        >
          <h4>Moderate message by {moderation.sender_name}</h4>
          <label>
            Action
            <select name="action">
              <option value={moderation.removed ? "restore" : "hide"}>
                {moderation.removed
                  ? "Restore message"
                  : "Remove message from conversation"}
              </option>
              <option value={moderation.answered ? "reopen" : "answered"}>
                {moderation.answered ? "Reopen query" : "Mark query answered"}
              </option>
            </select>
          </label>
          <label>
            Moderation notes
            <input name="note" required minLength={5} maxLength={1000} />
          </label>
          <button disabled={busy}>Save moderation decision</button>
          <button type="button" onClick={() => setModeration(null)}>
            Cancel moderation
          </button>
        </form>
      )}
      <form className="community-composer" onSubmit={send}>
        {reply && (
          <div className="community-reply-preview">
            <span>
              Replying to <b>{reply.sender_name}</b>
            </span>
            <button
              type="button"
              aria-label="Cancel reply"
              onClick={() => setReply(null)}
            >
              Cancel reply
            </button>
          </div>
        )}
        <label htmlFor={"message-" + channel.id}>Message {channel.title}</label>
        <textarea
          ref={composer}
          id={"message-" + channel.id}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={4000}
          rows={3}
          disabled={busy || muted}
          placeholder={
            muted
              ? "Posting is restricted. Contact Support for a review."
              : "Write an academic question or helpful reply…"
          }
        />
        <div className="community-compose-controls">
          <small>{body.length}/4000 · Plain text only</small>
          <button disabled={busy || muted || !validCommunityText(body)}>
            {busy ? "Sending…" : "Send message"}
          </button>
        </div>
      </form>
    </div>
  );
}
function CommunityReports({
  onChange,
  onChannel,
}: {
  onChange: () => Promise<void>;
  onChannel: (id: string) => void;
}) {
  const [items, setItems] = useState<CommunityReport[]>([]),
    [status, setStatus] = useState("open"),
    [more, setMore] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const load = useCallback(
    async (before: number | null = null) => {
      try {
        const next = await rpc<CommunityReport[]>(
          "pfsa_community_report_queue",
          { queue_status: status, before_report: before, page_size: 25 },
        );
        setItems((old) => (before ? [...old, ...next] : next));
        setMore(next.length === 25);
        setError("");
      } catch (e) {
        setError(errorText(e));
      }
    },
    [status],
  );
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="community-admin-panel">
      <h3>Message reports</h3>
      <label>
        Report status
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="open">Open</option>
          <option value="resolved">Resolved</option>
          <option value="dismissed">Dismissed</option>
          <option value="all">All</option>
        </select>
      </label>
      {error && <p role="alert">{error}</p>}
      {items.map((r) => (
        <article key={r.id} className="community-report">
          <b>
            {r.sender_name} · {r.channel_id}
          </b>
          <p className="community-body">{r.message_body}</p>
          <p>
            Reported by {r.reporter_name || "Candidate"}: {r.reason}
          </p>
          <button onClick={() => onChannel(r.channel_id)}>
            Open channel to assist
          </button>
          {r.status === "open" ? (
            <form
              className="community-inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                const d = new FormData(e.currentTarget);
                setBusy(true);
                void rpc("pfsa_resolve_community_report", {
                  report_id: r.id,
                  resolution_status: d.get("status"),
                  resolution_note: d.get("note"),
                })
                  .then(async () => {
                    await load();
                    await onChange();
                  })
                  .catch((e) => setError(errorText(e)))
                  .finally(() => setBusy(false));
              }}
            >
              <label>
                Resolution
                <select name="status">
                  <option value="resolved">Resolved</option>
                  <option value="dismissed">Dismissed</option>
                </select>
              </label>
              <label>
                Resolution notes
                <textarea name="note" required minLength={5} maxLength={1000} />
              </label>
              <button disabled={busy}>Save report resolution</button>
            </form>
          ) : (
            <p>
              {r.status} · {r.resolution}
            </p>
          )}
        </article>
      ))}
      {!items.length && <p>No reports in this view.</p>}
      {more && (
        <button onClick={() => void load(items.at(-1)!.id)}>
          Load older reports
        </button>
      )}
    </div>
  );
}
function CommunityMembers() {
  const [items, setItems] = useState<CommunityMember[]>([]),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(0),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      void rpc<CommunityMember[]>("pfsa_community_admin_members", {
        search_text: search,
        page_offset: page * 25,
        page_size: 25,
      })
        .then((next) => {
          if (active) {
            setItems(next);
            setError("");
          }
        })
        .catch((e) => active && setError(errorText(e)));
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, page, revision]);
  return (
    <div className="community-admin-panel">
      <h3>Community account restrictions</h3>
      <p>
        Muting prevents posting. Blocking removes community access. These
        controls do not suspend internship access or change assignments,
        payments or completion entitlements.
      </p>
      <label>
        Find paid candidates
        <input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
          placeholder="Name, email or account ID"
          maxLength={120}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {items.map((m) => (
        <form
          className="community-member"
          key={m.user_id + revision}
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            setBusy(true);
            void rpc("pfsa_restrict_community_account", {
              candidate: m.user_id,
              restriction_mode: d.get("mode"),
              duration_hours: Number(d.get("hours")),
              restriction_reason: d.get("reason"),
            })
              .then(() => setRevision((n) => n + 1))
              .catch((e) => setError(errorText(e)))
              .finally(() => setBusy(false));
          }}
        >
          <b>{m.name}</b>
          <p>
            {m.email} · {m.programme} · Current: {m.mode}
            {m.expires_at
              ? " until " + new Date(m.expires_at).toLocaleString("en-IN")
              : ""}
          </p>
          <label>
            Community access
            <select name="mode" defaultValue={m.mode}>
              <option value="none">Unrestricted</option>
              <option value="muted">Muted — cannot post</option>
              <option value="blocked">Blocked — cannot access community</option>
            </select>
          </label>
          <label>
            Duration in hours (0 = until reviewed)
            <input
              name="hours"
              type="number"
              min={0}
              max={8760}
              defaultValue={24}
              required
            />
          </label>
          <label>
            Reason / review note
            <input name="reason" minLength={5} maxLength={1000} required />
          </label>
          <button disabled={busy}>Save community restriction</button>
        </form>
      ))}
      {!items.length && <p>No paid candidates match this search.</p>}
      <div className="community-pagination">
        <button disabled={!page || busy} onClick={() => setPage((n) => n - 1)}>
          Previous
        </button>
        <span>Page {page + 1}</span>
        <button
          disabled={items.length < 25 || busy}
          onClick={() => setPage((n) => n + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
