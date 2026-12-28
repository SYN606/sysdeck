import { StreamLanguage } from "@codemirror/language";
import type { Extension } from "@uiw/react-codemirror";
import { cpp } from "@codemirror/lang-cpp";
import { css } from "@codemirror/lang-css";
import { go } from "@codemirror/lang-go";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { sql } from "@codemirror/lang-sql";
import { xml } from "@codemirror/lang-xml";
import { yaml } from "@codemirror/lang-yaml";
import { dockerFile } from "@codemirror/legacy-modes/mode/dockerfile";
import { nginx } from "@codemirror/legacy-modes/mode/nginx";
import { properties } from "@codemirror/legacy-modes/mode/properties";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { toml } from "@codemirror/legacy-modes/mode/toml";

export interface EditorLanguageInfo {
  label: string;
  extensions: Extension[];
}

export function detectEditorLanguage(filePath: string): EditorLanguageInfo {
  const base = (filePath.split("/").pop() ?? "").toLowerCase();
  const ext = base.includes(".") ? base.split(".").pop() ?? "" : "";

  if (base === "dockerfile" || base.startsWith("dockerfile.")) {
    return { label: "Dockerfile", extensions: [StreamLanguage.define(dockerFile)] };
  }
  if (base === "makefile" || base.endsWith(".mk")) {
    return { label: "Makefile", extensions: [StreamLanguage.define(shell)] };
  }
  if (base === ".bashrc" || base === ".zshrc" || base === ".profile" || base === ".bash_logout") {
    return { label: "Shell", extensions: [StreamLanguage.define(shell)] };
  }
  if (base.includes("nginx")) {
    return { label: "Nginx", extensions: [StreamLanguage.define(nginx)] };
  }

  switch (ext) {
    case "go":
      return { label: "Go", extensions: [go()] };
    case "ts":
      return { label: "TypeScript", extensions: [javascript({ typescript: true })] };
    case "tsx":
      return { label: "TSX", extensions: [javascript({ typescript: true, jsx: true })] };
    case "js":
    case "mjs":
    case "cjs":
      return { label: "JavaScript", extensions: [javascript()] };
    case "jsx":
      return { label: "JSX", extensions: [javascript({ jsx: true })] };
    case "py":
      return { label: "Python", extensions: [python()] };
    case "rs":
      return { label: "Rust", extensions: [rust()] };
    case "c":
    case "h":
    case "cpp":
    case "hpp":
    case "cc":
      return { label: "C / C++", extensions: [cpp()] };
    case "json":
    case "jsonc":
      return { label: "JSON", extensions: [json()] };
    case "yaml":
    case "yml":
      return { label: "YAML", extensions: [yaml()] };
    case "toml":
      return { label: "TOML", extensions: [StreamLanguage.define(toml)] };
    case "html":
    case "htm":
      return { label: "HTML", extensions: [html()] };
    case "css":
    case "scss":
      return { label: "CSS", extensions: [css()] };
    case "md":
    case "markdown":
      return { label: "Markdown", extensions: [markdown()] };
    case "sql":
      return { label: "SQL", extensions: [sql()] };
    case "xml":
    case "svg":
      return { label: "XML", extensions: [xml()] };
    case "sh":
    case "bash":
    case "zsh":
    case "fish":
      return { label: "Shell", extensions: [StreamLanguage.define(shell)] };
    case "ini":
    case "conf":
    case "cfg":
    case "env":
    case "service":
    case "socket":
    case "timer":
      return { label: "Config", extensions: [StreamLanguage.define(properties)] };
    default:
      return { label: "Plain Text", extensions: [] };
  }
}
