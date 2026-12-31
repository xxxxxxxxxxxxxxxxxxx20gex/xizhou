import { useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, ListChecks, Minus } from "lucide-react";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { errorMessage } from "../../shared/errors";
import { assertModelVisibleInput, MAX_MODEL_VISIBLE_INPUT_BYTES } from "../../shared/modelVisibleInput";
import type { ServerInteraction, ServerInteractionStore } from "./serverInteractionStore";
import "./UserInputDialog.css";

type InputRequest = Extract<ServerInteraction, { kind: "userInput" }>;
type Draft = { index: number; answers: { value: string; custom: boolean }[] };
const drafts = new WeakMap<InputRequest, Draft>();
const recommended = /\s*[(（](?:recommended|推荐)[）)]\s*$/i;

interface Props {
  interaction: InputRequest;
  store: ServerInteractionStore;
  count: number;
  source?: string;
}

export function UserInputDialog({ interaction, store, count, source }: Props) {
  const { questions } = interaction.params;
  const [draft, setDraft] = useState<Draft>(() => drafts.get(interaction) ?? {
    index: 0, answers: questions.map(() => ({ value: "", custom: false })),
  });
  const collapsed = store.isPostponed(interaction);
  const [error, setError] = useState("");
  const panel = useRef<HTMLDialogElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const { index, answers } = draft;
  const question = questions[index];
  const answer = answers[index];
  const multiple = questions.length > 1;
  const missing = answers.findIndex(item => !item.value.trim());
  const last = index === questions.length - 1;
  const submit = missing < 0 || (last && missing === index);
  const paged = multiple && questions.some(item => item.options?.length);

  useLayoutEffect(() => { drafts.set(interaction, draft); }, [interaction, draft]);
  useLayoutEffect(() => {
    const dialog = panel.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [collapsed]);
  useLayoutEffect(() => {
    const body = page.current;
    if (!body) return;
    const selected = body.querySelector<HTMLElement>('[aria-pressed="true"]');
    const field = body.querySelector("input");
    const target = selected ?? (field?.value || !body.querySelector("button") ? field : null) ?? body;
    target.focus({ preventScroll: true });
    if (target !== body) target.scrollIntoView({ block: "nearest" });
  }, [index, collapsed]);

  function go(next: number) {
    setDraft({ ...draft, index: (next + questions.length) % questions.length });
  }

  function choose(value: string, custom = false) {
    setError("");
    setDraft({ index, answers: answers.map((item, i) => i === index ? { value, custom } : item) });
  }

  function advance() {
    if (!submit) {
      go(last ? missing : index + 1);
      return;
    }
    try {
      const response = Object.fromEntries(questions.map((item, i) => {
        const value = answers[i].value.trim();
        assertModelVisibleInput(value, `${item.header}的回答`);
        return [item.id, { answers: [value] }];
      }));
      assertModelVisibleInput(JSON.stringify(response), "全部回答");
      store.resolveCurrent({ answers: response }, interaction);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  if (collapsed) return <button type="button" className="interaction-pending"
    onClick={() => store.focus(interaction.params.threadId, interaction.requestId)}>
    继续回答{multiple && ` · ${index + 1}/${questions.length}`}
  </button>;

  return <dialog className="question-board" ref={panel} data-paged={paged} aria-labelledby="question-title"
    onCancel={event => { event.preventDefault(); store.postpone(interaction); }}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (event.key === "Enter" && (event.target === page.current || event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        if (answer?.value.trim() && !event.repeat) advance();
        return;
      }
      if (event.target instanceof HTMLInputElement) return;
      if (multiple && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        event.preventDefault();
        go(index + (event.key === "ArrowLeft" ? -1 : 1));
      } else if (/^[1-9]$/.test(event.key)) {
        const option = question?.options?.[Number(event.key) - 1];
        if (option) {
          choose(option.label);
          page.current?.focus({ preventScroll: true });
          page.current?.querySelectorAll("button")[Number(event.key) - 1]?.scrollIntoView({ block: "nearest" });
        }
      }
    }}>
    <header>
      <ListChecks aria-hidden="true" />
      <span title={question?.header}>{source && source + " · "}{question?.header || "回答问题"}</span>
      {count > 1 && <small>待处理 {count} 项</small>}
      {multiple && <nav aria-label="切换问题">
        <CompactIconButton label="上一题" title="上一题 (←)" icon={<ChevronLeft aria-hidden="true" />} onClick={() => go(index - 1)} />
        <span aria-live="polite">{index + 1} / {questions.length}</span>
        <CompactIconButton label="下一题" title="下一题 (→)" icon={<ChevronRight aria-hidden="true" />} onClick={() => go(index + 1)} />
      </nav>}
      <CompactIconButton label="稍后回答" title="稍后回答 (Esc)" icon={<Minus aria-hidden="true" />} onClick={() => store.postpone(interaction)} />
    </header>
    <div className="question-page" key={index} ref={page} tabIndex={-1} role="group" aria-labelledby="question-title">
      <h2 id="question-title" aria-live="polite">{question?.question || "暂无问题"}</h2>
      {question?.options?.map((option, i) => {
        const selected = !answer.custom && answer.value === option.label;
        const label = option.label.replace(recommended, "") || option.label;
        return <button type="button" key={i} className="question-option" aria-pressed={selected}
          onClick={() => choose(option.label)}>
          <span className="question-index" aria-hidden="true">{selected ? <Check /> : i + 1}</span>
          <span><strong>{label}</strong>{label !== option.label && <em>推荐</em>}
            {option.description && <small>{option.description}</small>}
          </span>
        </button>;
      })}
      {question && (!question.options?.length || question.isOther) && <input
        type={question.isSecret ? "password" : "text"} aria-label={question.question}
        value={answer.custom ? answer.value : ""} autoComplete="off"
        placeholder={question.isSecret ? "输入内容（界面将隐藏）" : question.options?.length ? "其他回答…" : "输入回答"}
        maxLength={MAX_MODEL_VISIBLE_INPUT_BYTES} onChange={event => choose(event.target.value, true)} />}
    </div>
    {error && <p role="alert">{error}</p>}
    <footer>
      <button type="button" className="secondary-button" onClick={() => store.declineCurrent(interaction)}>取消请求</button>
      <button type="button" className="primary-button" disabled={!answer?.value.trim()} onClick={advance}>
        {submit ? "提交回答" : "继续"}{!submit && <ArrowRight aria-hidden="true" />}
      </button>
    </footer>
  </dialog>;
}
