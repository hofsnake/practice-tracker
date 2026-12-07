import { useCallback, useEffect, useRef, useState } from "react";
import { loadClassData, type ClassData } from "./api";
import { messageFrom } from "./errors";

export function useClassData() {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [data, setData] = useState<ClassData | null>(null);
  const [error, setError] = useState("");
  const hasData = useRef(false);

  const reload = useCallback(async () => {
    try {
      const next = await loadClassData();
      hasData.current = true;
      setData(next);
      setError("");
      setStatus("ready");
    } catch (err) {
      setError(messageFrom(err));
      setStatus(hasData.current ? "ready" : "error");
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { status, data, error, reload };
}
