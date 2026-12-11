import { copyText } from './data-flight.js';
import React, {useEffect,useRef,useState} from "react";
import {request} from "./api.js";
import { sha256Hex } from "./collab.js";
import "./collab.css";
const STATE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
// 复制成功之后才写留痕；写入失败时保留同一 ID，可补记而不必再复制（服务端按 ID 去重）。
export function usePromptCopy({ adoptState, notify, onRecorded, successMessage = "口令已复制，已计入操作留痕" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  function reset() {
    setError("");
    setPending(null);
  }
  async function record(payload) {
    const result = await request("/collab/record", payload);
    adoptState(result.state);
    onRecorded?.(result.record);
    return result.record;
  }
  // inbox / loadout：「继续」口令带上的收件与装备引用；有这条留痕，对应收件即“已交代”。复制失败不写。
  async function copy({ text, kind, projectId, agent, stateId, stage, inbox, loadout }) {
    setBusy(true);
    setError("");
    try {
      try {
        await copyText(text);
      } catch {
        if (live.current)
          setError("复制失败，口令没有进入剪贴板，也没有计入留痕。可以手动选中上面的口令文本。");
        return false;
      }
      const payload = {
        id: `collab-${crypto.randomUUID()}`,
        kind,
        projectId,
        agent,
        ...(stateId && STATE_ID.test(stateId) ? { stateId } : {}),
        ...(stage ? { stage } : {}),
        ...(inbox?.length ? { inbox } : {}),
        ...(loadout?.length ? { loadout } : {}),
        promptSha256: await sha256Hex(text),
      };
      try {
        await record(payload);
        if (live.current) notify(successMessage);
        return true;
      } catch (e) {
        if (live.current) {
          setPending(payload);
          setError(`口令已复制，但留痕没有写入：${e.message}。可以补记，不需要再复制。`);
        }
        return false;
      }
    } finally {
      if (live.current) setBusy(false);
    }
  }
  async function retry() {
    if (!pending) return false;
    setBusy(true);
    try {
      await record(pending);
      if (live.current) {
        setPending(null);
        setError("");
      }
      notify("已补记操作留痕");
      return true;
    } catch (e) {
      if (live.current) setError(`补记仍未成功：${e.message}`);
      return false;
    } finally {
      if (live.current) setBusy(false);
    }
  }
  return { busy, error, pending, copy, retry, reset };
}

