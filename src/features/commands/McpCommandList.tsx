import { useEffect, useState } from "react";
import { Plug } from "lucide-react";
import { errorMessage } from "../../shared/errors";
import { useComposerMenu } from "../composer/useComposerMenu";
import type { EnabledMcpList } from "../extensions/mcpConfig";
import "./CommandPanels.css";

interface Props {
  home: string;
  threadId?: string;
  revision: number;
  load: (home: string, threadId?: string) => Promise<EnabledMcpList>;
}

export function McpCommandList({ home, threadId, revision, load }: Props) {
  const menu = useComposerMenu();
  const [result, setResult] = useState<EnabledMcpList>();
  useEffect(() => { menu.current?.focus({ preventScroll: true }); }, [menu]);
  useEffect(() => {
    let active = true;
    setResult(undefined);
    void load(home, threadId).then(list => {
      if (active) setResult(list);
    }).catch(error => {
      if (active) setResult({ servers: [], error: errorMessage(error) });
    });
    return () => { active = false; };
  }, [load, home, threadId, revision]);

  return <div ref={menu} className="agent-command-panel composer-command-menu mcp-command-list"
    role="region" aria-label="可用 MCP 服务" tabIndex={0}>
    {result?.error && <p role="alert">{result.error}</p>}
    {!result && <p role="status">正在读取 MCP 服务…</p>}
    {result && !result.error && !result.servers.length && <p role="status">暂无可用的 MCP 服务</p>}
    {!!result?.servers.length && <ul>{result.servers.map(server =>
      <li key={JSON.stringify([server.name, server.source])} title={server.name + " · " + server.source}>
        <Plug aria-hidden="true" />
        <strong>{server.name}</strong>
        <small>{server.source}</small>
        <span>{server.mode === "auto" ? "按需" : "已启用"}</span>
      </li>
    )}</ul>}
  </div>;
}
