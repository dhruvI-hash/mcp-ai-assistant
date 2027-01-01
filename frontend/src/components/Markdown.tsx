import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Images are dropped: a remote image URL in model output could leak data. */
export default function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} disallowedElements={["img"]}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
