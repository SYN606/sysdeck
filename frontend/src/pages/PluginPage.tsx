import { useRef } from "react";
import { useParams } from "react-router-dom";

export default function PluginPage() {
  const { pluginId } = useParams<{ pluginId: string }>();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  if (!pluginId) {
    return <div className="p-4 text-sm text-zinc-400">Extension not specified.</div>;
  }

  const sendTheme = () => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const style = getComputedStyle(document.documentElement);
    win.postMessage(
      {
        type: "sysdeck:theme",
        brand1: style.getPropertyValue("--brand-1").trim(),
        brand2: style.getPropertyValue("--brand-2").trim(),
        brandRgb: style.getPropertyValue("--brand-rgb").trim(),
        distro: document.documentElement.dataset.distro ?? "ubuntu",
      },
      window.location.origin
    );
  };

  return (
    <div className="liquid-glass h-full min-h-0 overflow-hidden rounded-2xl">
      <iframe
        ref={iframeRef}
        title={`SysDeck Extension: ${pluginId}`}
        src={`/plugins/${encodeURIComponent(pluginId)}/`}
        sandbox="allow-scripts allow-same-origin allow-forms"
        onLoad={sendTheme}
        className="h-full w-full border-0 bg-transparent"
      />
    </div>
  );
}
