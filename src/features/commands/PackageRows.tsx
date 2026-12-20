import { useState } from "react";
import { Package } from "lucide-react";
import { errorMessage } from "../../shared/errors";
import { type PersonalPackage } from "../extensions/pluginPackages";
import { effectiveMode, modeLabels, readRules, scopeKey, writeRule, type PluginMode, type Scope } from "../extensions/pluginPolicy";

interface Props {
  packages: PersonalPackage[];
  home: string;
  scope: Scope;
  onManage: (pkg: PersonalPackage) => void;
}

export function PackageRows({ packages, home, scope, onManage }: Props) {
  const [initial] = useState(() => {
    try { return { rules: readRules(home), error: "" }; }
    catch (e) { return { rules: [], error: errorMessage(e) }; }
  });
  const [rules, setRules] = useState(initial.rules);
  const [error, setError] = useState("");
  const [target, setTarget] = useState("global");
  const scopeOptions = [
    ["global", "全局"],
    ...(scope.cwd ? [[scopeKey({ cwd:scope.cwd }), "此项目"]] : []),
    ...(scope.threadId ? [[scopeKey(scope), "此会话"]] : []),
  ];
  const key = scopeOptions.some(([value]) => value === target) ? target : "global";
  if (initial.error) return <p role="alert" className="error">{initial.error}</p>;
  return <>
    <div className="plugin-scope">
      <label>设置范围
        <select aria-label="设置范围" value={key} onChange={e => setTarget(e.target.value)}>
          {scopeOptions.map(([value,label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    {packages.map(pkg => {
      const mode = rules.find(rule => rule.name === pkg.name && rule.scope === key)?.mode;
      return <div className="skill-management-card package-row" key={pkg.name}>
        <button type="button" onClick={() => onManage(pkg)} className="skill-management-main">
          <span className="skill-management-icon"><Package aria-hidden="true" /></span>
          <span className="skill-management-copy">
            <span className="skill-management-title"><strong>{pkg.name}</strong><em className="skill-scope-badge">{pkg.version}</em></span>
            <span className="skill-management-description">当前{modeLabels[effectiveMode(rules, pkg.name, scope)]}
              {!!pkg.mcpServers?.length && " · MCP 已授权：" + pkg.mcpServers.join("、")}
              {!!pkg.skills.length && " · " + pkg.skills.join("、")}</span>
          </span>
        </button>
        <select aria-label={pkg.name + " 使用方式"} value={mode ?? (key === "global" ? "auto" : "")} onChange={e => {
          try {
            setRules(writeRule(home, pkg.name, key, (e.target.value || null) as PluginMode | null));
            setError("");
          } catch (value) { setError(errorMessage(value)); }
        }}>
          {key !== "global" && <option value="">跟随上级</option>}
          {Object.entries(modeLabels).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>;
    })}
  </>;
}
