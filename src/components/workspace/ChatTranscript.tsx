"use client";
import { useEffect, useRef } from "react";
import {
  ChatMessageItem,
  type ChatMessage,
} from "@/components/chat/MessageList";
export function ChatTranscript({ messages }: { messages: ChatMessage[] }) {
  const ref = useRef<HTMLDivElement>(null),
    following = useRef(true);
  useEffect(() => {
    if (following.current && ref.current)
      ref.current.scrollTop = ref.current.scrollHeight;
  }, [messages]);
  return (
    <div
      ref={ref}
      className="chat-transcript"
      onScroll={() => {
        const el = ref.current;
        if (el)
          following.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
    >
      {!messages.length && (
        <section>
          <h2>Chat about this proposal</h2>
          <p>
            Ask about the approved proposal, its sources, or the answers and
            decisions recorded during review.
          </p>
        </section>
      )}
      {messages.map((msg, i) => (
        <ChatMessageItem
          key={msg.id || i}
          msg={msg}
          idx={i}
          isLastMessage={i === messages.length - 1}
          isRunningWorkflow={false}
        />
      ))}
    </div>
  );
}
