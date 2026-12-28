import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  FolderPen,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  Shield,
} from "lucide-react";
import type { PermissionProfileSummary } from "../../generated/app-server/v2/PermissionProfileSummary";
import type { ApprovalsReviewer } from "../../generated/app-server/v2/ApprovalsReviewer";
import { errorMessage } from "../../shared/errors";
import {
  getPermissionMode,
  PERMISSION_MODES,
  type ApprovalReviewerMode,
  type PermissionDisplayMode,
  type PermissionMode,
} from "./permissionModes";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import { threadButtonState } from "../../shared/threadButtonState";
import { moveMenuFocus } from "../../shared/menuNavigation";

interface Props {
  value: PermissionDisplayMode | null;
  savedMode?: PermissionDisplayMode;
  folderCount?: number;
  reviewer: ApprovalsReviewer;
  loadProfiles: () => Promise<PermissionProfileSummary[]>;
  onError: (message: string) => void;
  canReview?: boolean;
  disabled?: boolean;
  switching?: boolean;
  onChange: (mode: PermissionMode) => void;
  onReviewerChange: (reviewer: ApprovalReviewerMode) => void;
}

function PermissionIcon({ mode }: { mode: Props["value"] }) {
  if (mode === null || mode === "custom") return <Shield aria-hidden="true" />;
  if (mode === "workspace") return <FolderPen aria-hidden="true" />;
  if (mode === "read") return <ShieldCheck aria-hidden="true" />;
  return <ShieldAlert aria-hidden="true" />;
}

export function PermissionModeSelector({ value, savedMode, folderCount = 1, reviewer, disabled, switching, onChange, onReviewerChange, loadProfiles, onError, canReview = value !== "full" }: Props) {
  const [open, setOpen] = useState(false);
  const [profiles, setProfiles] = useState<PermissionProfileSummary[] | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const rootRef = useDismissiblePopover<HTMLDivElement>({ open, onClose: () => setOpen(false) });
  // The saved scope is a display hint only. Menu state always comes from Core.
  const display = value ?? savedMode ?? null;
  const label = display === null ? "权限" : display === "custom" ? "自定义权限" : getPermissionMode(display).label;
  const title = value !== null ? `权限模式：${label}`
    : savedMode ? `上次保存的权限：${label}` : "会话权限";

  useEffect(() => {
    if (!open) return;
    let active = true;
    void loadProfiles().then(items => {
      if (active) setProfiles(items);
    }).catch(error => {
      if (!active) return;
      setOpen(false);
      onError(`无法读取权限配置：${errorMessage(error)}`);
    });
    return () => { active = false; };
  }, [loadProfiles, onError, open]);

  useEffect(() => {
    // Runs after the dismissible hook has captured the trigger for focus return.
    const menu = menuRef.current;
    if (!open || !menu) return;
    const selected = menu.querySelector<HTMLButtonElement>('[role="menuitemradio"][aria-checked="true"]:not(:disabled)');
    (selected ?? menu.querySelector<HTMLButtonElement>("button:not(:disabled)") ?? menu).focus();
  }, [open, profiles, value]);

  function select(mode: PermissionMode) {
    onChange(mode);
    triggerRef.current?.focus();
    setOpen(false);
  }

  return (
    <div ref={rootRef} className="permission-selector">
      <button
        ref={triggerRef}
        className={`permission-trigger ${display === "full" ? "danger" : ""}`}
        type="button"
        {...threadButtonState(switching, disabled)}
        onClick={() => { setProfiles(null); setOpen(!open); }}
        aria-haspopup="menu"
        aria-expanded={open}
        title={title}
      >
        <span className="permission-icon"><PermissionIcon mode={display} /></span>
        <strong>{label}</strong>
        <ChevronDown className="chevron-icon" aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={menuRef}
          className="permission-menu"
          role="menu"
          tabIndex={-1}
          aria-busy={!profiles || value === null}
          aria-label="权限模式"
          onKeyDown={(event) => {
            if (event.key === "Tab") setOpen(false);
            else moveMenuFocus(event, event.currentTarget);
          }}
        >
          {PERMISSION_MODES.map((mode) => {
            const allowed = profiles?.some(profile => profile.id === mode.permissions && profile.allowed);
            return (
              <button
                key={mode.id}
                disabled={switching || disabled || value === null || !allowed}
                className={`${mode.id === value ? "active" : ""} ${mode.id === "full" ? "danger" : ""}`}
                onClick={() => select(mode.id)}
                role="menuitemradio"
                aria-checked={mode.id === value}
              >
                <span className="permission-icon"><PermissionIcon mode={mode.id} /></span>
                <span><strong>{mode.label}</strong><small>{profiles && !allowed ? "当前项目不可用"
                  : mode.id === "workspace" && folderCount > 1 ? `可写入全部 ${folderCount} 个来源目录，范围外需批准`
                  : mode.description}</small></span>
                {mode.id === value && <em><Check aria-hidden="true" /></em>}
              </button>
            );
          })}
          {value !== null && canReview && <button
            type="button"
            disabled={switching || disabled || !profiles}
            className="permission-reviewer-toggle"
            role="menuitemcheckbox"
            aria-checked={reviewer !== "user"}
            onClick={() => { onReviewerChange(reviewer === "user" ? "auto_review" : "user"); setOpen(false); triggerRef.current?.focus(); }}
          >
            <span className="permission-reviewer-icon"><ScanSearch aria-hidden="true" /></span>
            <span><strong>自动风险审查</strong><small>由 Codex 审查受保护操作，而不是每次询问你</small></span>
            <i className={reviewer !== "user" ? "active" : ""} aria-hidden="true"><b /></i>
          </button>}
        </div>
      )}
    </div>
  );
}
