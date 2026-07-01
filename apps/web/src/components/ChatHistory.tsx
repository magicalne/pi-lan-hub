import type { TimelineItem } from "@pi-lan-hub/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { MessageCard } from "./MessageCard.tsx";

interface ChatHistoryProps {
	sessionKey: string | null;
	timeline: TimelineItem[];
	attached: boolean;
}

export function ChatHistory({ sessionKey, timeline, attached }: ChatHistoryProps) {
	const chatScrollRef = useRef<HTMLDivElement>(null);
	const stickToBottomRef = useRef(true);
	const [showScrollFab, setShowScrollFab] = useState(false);
	const [newMessageCount, setNewMessageCount] = useState(0);

	const lastTimelineSignature = `${timeline.length}:${timeline.at(-1)?.id ?? ""}:${timeline.at(-1)?.text ?? ""}`;

	const scrollToBottom = useCallback(() => {
		const container = chatScrollRef.current;
		if (!container) return;
		container.scrollTop = container.scrollHeight;
	}, []);

	// Reset scroll + unread state whenever the selected session changes.
	useEffect(() => {
		if (!sessionKey) return;
		stickToBottomRef.current = true;
		setShowScrollFab(false);
		setNewMessageCount(0);
		requestAnimationFrame(scrollToBottom);
	}, [scrollToBottom, sessionKey]);

	// While pinned to the bottom, keep the latest message in view as it streams.
	useEffect(() => {
		if (!sessionKey || !stickToBottomRef.current || !lastTimelineSignature) return;
		requestAnimationFrame(scrollToBottom);
	}, [lastTimelineSignature, scrollToBottom, sessionKey]);

	// Track unread messages + reveal the jump-to-latest affordance when scrolled away.
	useEffect(() => {
		void lastTimelineSignature;
		if (stickToBottomRef.current) {
			setShowScrollFab(false);
			setNewMessageCount(0);
		} else {
			setShowScrollFab(true);
			setNewMessageCount((current) => current + 1);
		}
	}, [lastTimelineSignature]);

	return (
		<div
			className="chat-history"
			ref={chatScrollRef}
			data-testid="chat-history"
			onScroll={(event) => {
				const element = event.currentTarget;
				const pinned = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
				stickToBottomRef.current = pinned;
				if (pinned) {
					setShowScrollFab(false);
					setNewMessageCount(0);
				}
			}}
		>
			{timeline.length === 0 ? (
				<div className="empty-state">
					<div className="empty-state-title">No messages yet.</div>
					<div className="empty-state-hint">
						{attached ? "Use + New prompt to get the agent working." : "Attach to send your first prompt."}
					</div>
				</div>
			) : null}
			{timeline.map((item) => (
				<MessageCard key={item.id} item={item} />
			))}
			{showScrollFab && timeline.length > 0 ? (
				<button
					type="button"
					className="scroll-fab"
					onClick={() => {
						stickToBottomRef.current = true;
						setShowScrollFab(false);
						setNewMessageCount(0);
						requestAnimationFrame(scrollToBottom);
					}}
					data-testid="scroll-to-latest"
				>
					▾ Latest{newMessageCount > 0 ? ` (${newMessageCount})` : ""}
				</button>
			) : null}
		</div>
	);
}
