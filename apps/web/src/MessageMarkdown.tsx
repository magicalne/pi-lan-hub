import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";

export function MessageMarkdown({ content }: { content: string }) {
	return (
		<div className="message-markdown">
			<ReactMarkdown
				remarkPlugins={[remarkGfm]}
				rehypePlugins={[rehypeHighlight]}
				components={{
					a(props) {
						return <a {...props} target="_blank" rel="noreferrer" />;
					},
				}}
			>
				{content}
			</ReactMarkdown>
		</div>
	);
}
